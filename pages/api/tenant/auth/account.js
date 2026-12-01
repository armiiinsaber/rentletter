// /api/tenant/auth/account  POST { action } (the tenant's session). The account's own settings:
//   change-password { current, next }   the current password is checked first; the new one
//                                       follows the same rules as at sign up. Every other session
//                                       ends; this device stays signed in.
//   sign-out-everywhere                 every session of this profile ends, on every device,
//                                       this one included.
// The change of email stays where it was (pages/api/tenant/profile.js request-email-change, with
// the confirmation at the new address), and so does Sign out. Rate limited per email and per IP.
import { changePassword, signOutEverywhere, openTenantSession, COPY } from '../../../../lib/tenantAccount';
import { checkAuthLimit, TOO_MANY } from '../../../../lib/authLimits';
import { sessionProfile, rateLimited, clientIp, sessionCookie, endAllSessions, getProfileById } from '../../../../lib/tenantProfileStore';
import { addCookie } from '../../../../lib/tenantAccount';
import { getSupabaseServerClient, isSupabaseConfigured } from '../../../../lib/supabase/server';
import { logServerError } from '../../../../lib/serverLog';

export function createHandler({ limited = rateLimited } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const p = await sessionProfile(req);
    if (!p) return res.status(401).json({ error: 'Not signed in.', code: 'no_session' });
    if (!p.authUserId) return res.status(400).json({ error: 'This profile has no password yet.' });
    const limit = await checkAuthLimit(limited, 'account', { email: p.email, ip: clientIp(req) });
    if (!limit.ok) return res.status(429).json({ error: TOO_MANY });
    const { action } = req.body || {};
    try {
      if (action === 'change-password') {
        const r = await changePassword(p, typeof req.body?.current === 'string' ? req.body.current : '', typeof req.body?.next === 'string' ? req.body.next : '');
        if (!r.ok) return res.status(r.reason === 'error' ? 503 : 400).json({ error: r.message, code: r.reason });
        // Every session opened with the old password ends; this device gets a new one.
        await endAllSessions(p.id);
        await openTenantSession(res, await getProfileById(p.id), { proved: false });
        return res.status(200).json({ ok: true });
      }
      if (action === 'sign-out-everywhere') {
        await signOutEverywhere(p, { supabase: isSupabaseConfigured() ? getSupabaseServerClient(req, res) : null });
        addCookie(res, sessionCookie('', { clear: true }));
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown action.' });
    } catch (e) {
      logServerError('[tenant/auth/account]', e, { action });
      return res.status(503).json({ error: COPY.failed });
    }
  };
}
export default createHandler();
