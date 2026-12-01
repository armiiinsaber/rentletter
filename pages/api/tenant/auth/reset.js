// /api/tenant/auth/reset  POST { t, password }. The reset link's action: the new password is
// set, the link is spent, every session opened with the old password ends, and the tenant is
// signed in. The link went to the account's address, so an account not confirmed until now is
// confirmed by it (lib/tenantAccount.js resetWithLink). Rate limited per IP.
import { resetWithLink, openTenantSession, accountsConfigured, COPY } from '../../../../lib/tenantAccount';
import { checkAuthLimit, TOO_MANY } from '../../../../lib/authLimits';
import { rateLimited, clientIp } from '../../../../lib/tenantProfileStore';
import { logServerError } from '../../../../lib/serverLog';

export function createHandler({ limited = rateLimited, reset = resetWithLink } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!accountsConfigured()) return res.status(503).json({ error: COPY.unavailable });
    const limit = await checkAuthLimit(limited, 'reset', { email: null, ip: clientIp(req) });
    if (!limit.ok) return res.status(429).json({ error: TOO_MANY });
    try {
      const r = await reset(String(req.body?.t || ''), typeof req.body?.password === 'string' ? req.body.password : '');
      if (!r.ok) return res.status(r.reason === 'expired' ? 410 : r.reason === 'password' ? 400 : 503).json({ error: r.message, code: r.reason });
      await openTenantSession(res, r.profile, { proved: true });
      return res.status(200).json({ ok: true, next: '/my-application' });
    } catch (e) {
      logServerError('[tenant/auth/reset]', e, {});
      return res.status(503).json({ error: COPY.failed });
    }
  };
}
export default createHandler();
