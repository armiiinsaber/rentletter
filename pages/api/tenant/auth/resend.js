// /api/tenant/auth/resend  POST (the tenant's session). The confirmation email, sent again to an
// account that is not confirmed yet. Rate limited per email and per IP. An account that is
// already confirmed is told so and nothing is sent.
import { sendConfirmation, COPY } from '../../../../lib/tenantAccount';
import { checkAuthLimit, TOO_MANY } from '../../../../lib/authLimits';
import { sessionProfile, rateLimited, clientIp } from '../../../../lib/tenantProfileStore';
import { logServerError } from '../../../../lib/serverLog';

export function createHandler({ limited = rateLimited, send = sendConfirmation } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const p = await sessionProfile(req);
    if (!p) return res.status(401).json({ error: 'Not signed in.', code: 'no_session' });
    if (!p.draft) return res.status(200).json({ ok: true, confirmed: true });
    const limit = await checkAuthLimit(limited, 'resend', { email: p.email, ip: clientIp(req) });
    if (!limit.ok) return res.status(429).json({ error: TOO_MANY });
    try { await send(p); return res.status(200).json({ ok: true }); }
    catch (e) { logServerError('[tenant/auth/resend]', e, {}); return res.status(503).json({ error: COPY.failed }); }
  };
}
export default createHandler();
