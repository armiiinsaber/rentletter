// /api/tenant/auth/sign-up  POST { firstName, lastName, email, password }. A tenant's account:
// the login (made on the server, marked tenant only as it is made), the draft it builds on, the
// confirmation email, and the session, so the tenant lands on the profile signed in
// (lib/tenantAccount.js signUpTenant). Rate limited per email and per IP before anything else,
// the answer for an email that already has an account included.
import { signUpTenant, openTenantSession, COPY, PASSWORD_MIN } from '../../../../lib/tenantAccount';
import { checkAuthLimit, TOO_MANY } from '../../../../lib/authLimits';
import { rateLimited, clientIp, isEmail, normalizeEmail } from '../../../../lib/tenantProfileStore';
import { logServerError } from '../../../../lib/serverLog';

export function createHandler({ limited = rateLimited, signUp = signUpTenant } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const email = normalizeEmail(req.body?.email);
    const firstName = String(req.body?.firstName || '').trim();
    const lastName = String(req.body?.lastName || '').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const limit = await checkAuthLimit(limited, 'signUp', { email: isEmail(email) ? email : null, ip: clientIp(req) });
    if (!limit.ok) return res.status(429).json({ error: TOO_MANY });
    if (!firstName) return res.status(400).json({ error: 'Add your first name.', field: 'firstName' });
    if (!lastName) return res.status(400).json({ error: 'Add your last name.', field: 'lastName' });
    if (!isEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.', field: 'email' });
    if (password.length < PASSWORD_MIN) return res.status(400).json({ error: COPY.tooShort, field: 'password' });
    try {
      const r = await signUp({ firstName, lastName, email, password });
      if (!r.ok) return res.status(r.reason === 'exists' ? 409 : r.reason === 'password' ? 400 : 503).json({ error: r.message, code: r.reason, ...(r.reason === 'password' ? { field: 'password' } : {}) });
      await openTenantSession(res, r.profile, { proved: false });
      return res.status(200).json({ ok: true, next: '/my-application' });
    } catch (e) {
      logServerError('[tenant/auth/sign-up]', e, {});
      return res.status(503).json({ error: COPY.failed });
    }
  };
}
export default createHandler();
