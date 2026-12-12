// /api/auth/sign-in  POST { email, password, door }. The one sign in, for both doors: the
// realtor's page (door 'realtor', pages/signin.js) and the tenant's (door 'tenant', the tenant
// sign in page, the tenant profile's entry and the apply page). One login per email
// (lib/tenantAccount.js):
//
//   a realtor's login              the realtor's session cookies, exactly the ones the browser
//                                  client wrote before (lib/realtorSession.js openRealtorSession)
//   a tenant only login            the tenant's own session cookie, never a realtor's. At the
//                                  realtor door it is told so, with the address to write to
//   a login that is both           both sessions, and the side of the door it signed in at: the
//                                  tenant's door opens the tenant profile, the realtor's door the
//                                  dashboard. Nothing asks a second time; inside the app one
//                                  button moves between the two (pages/api/auth/switch.js)
//
// Answers { ok, next } with the page to go to. A wrong password and an email with no account get
// the same answer, the same status and the same work: "Email or password is not right." Rate
// limited per email and per IP before anything is checked (lib/authLimits.js).
import { signIn, openTenantSession, COPY } from '../../../lib/tenantAccount';
import { openRealtorSession } from '../../../lib/realtorSession';
import { checkAuthLimit, TOO_MANY } from '../../../lib/authLimits';
import { rateLimited, clientIp, isEmail, normalizeEmail } from '../../../lib/tenantProfileStore';
import { isSupabaseConfigured } from '../../../lib/supabase/server';
import { logServerError } from '../../../lib/serverLog';

export function createHandler({ limited = rateLimited, enter = signIn } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!isSupabaseConfigured()) return res.status(503).json({ error: 'Sign in is temporarily unavailable.' });
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const door = req.body?.door === 'tenant' ? 'tenant' : 'realtor';
    const limit = await checkAuthLimit(limited, 'signIn', { email: isEmail(email) ? email : null, ip: clientIp(req) });
    if (!limit.ok) return res.status(429).json({ error: TOO_MANY });
    if (!isEmail(email) || !password) return res.status(401).json({ error: COPY.wrong });
    try {
      const r = await enter({ email, password, door });
      if (!r.ok) {
        if (r.reason === 'confirm_first') return res.status(401).json({ error: COPY.confirmFirst, code: 'confirm_first' });
        if (r.reason === 'failed') return res.status(503).json({ error: COPY.failed });
        return res.status(401).json({ error: COPY.wrong });
      }
      // A tenant only login at the realtor's door: the password was right, so it may be told.
      if (door === 'realtor' && !r.realtor) { await r.close(); return res.status(403).json({ error: COPY.tenantAtRealtorDoor, code: 'tenant_only' }); }
      if (r.realtor) {
        const opened = await openRealtorSession(req, res, r.realtor.session);
        if (!opened) return res.status(503).json({ error: COPY.failed });
      } else await r.close();
      if (r.tenant) await openTenantSession(res, r.tenant, { proved: false });
      // The door decides. A realtor at the tenant's door with no profile to open (accounts not set
      // up yet) goes to the one place there is.
      const next = door === 'tenant' && r.tenant ? '/my-application' : r.realtor ? '/dashboard' : '/my-application';
      return res.status(200).json({ ok: true, next, realtor: !!r.realtor, tenant: !!r.tenant });
    } catch (e) {
      logServerError('[auth/sign-in]', e, {});
      return res.status(503).json({ error: COPY.failed });
    }
  };
}
export default createHandler();
