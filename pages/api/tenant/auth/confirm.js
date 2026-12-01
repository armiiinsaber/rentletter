// /api/tenant/auth/confirm  The confirmation link's action. GET writes nothing: it sends the
// tenant to /my-application/confirm?t=…&k=account, which reads the token and shows one button.
// POST (the button) uses the single use token: the login is marked confirmed, its draft becomes
// the email's profile or the email's existing profile is taken over (lib/tenantAccount.js
// confirmAccount), and the tenant lands in the profile signed in. Mail scanners follow GETs and
// never POST a form, so a scanned link confirms nothing.
import { confirmWithLink, openTenantSession, accountsConfigured } from '../../../../lib/tenantAccount';
import { logServerError } from '../../../../lib/serverLog';

export function createHandler({ ready = accountsConfigured, confirm = confirmWithLink, open = openTenantSession } = {}) {
  return async function handler(req, res) {
    const t = String((req.method === 'POST' ? req.body?.t : req.query?.t) || '');
    if (req.method === 'GET') return res.redirect(302, `/my-application/confirm?t=${encodeURIComponent(t)}&k=account`);
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!ready()) return res.redirect(303, '/my-application?account=unavailable');
    try {
      const r = await confirm(t);
      if (!r.ok) return res.redirect(303, '/my-application?account=expired');
      await open(res, r.profile, { proved: true });
      return res.redirect(303, '/my-application?account=confirmed');
    } catch (e) {
      logServerError('[tenant/auth/confirm]', e, {});
      return res.redirect(303, '/my-application?account=error');
    }
  };
}
export default createHandler();
