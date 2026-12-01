// /api/tenant/auth/reset-request  POST { email }. Forgot password: a reset link by email, when
// the email has an account. The answer is the same whether it has one or not, and whether the
// request was rate limited or not (per email and per IP, lib/authLimits.js).
import { requestReset } from '../../../../lib/tenantAccount';
import { checkAuthLimit } from '../../../../lib/authLimits';
import { rateLimited, clientIp, isEmail, normalizeEmail } from '../../../../lib/tenantProfileStore';

export const RESET_SENT = { ok: true, message: 'If that email has an account, we sent a link to set a new password. It works once and expires in 30 minutes.' };

export function createHandler({ limited = rateLimited, request = requestReset } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const email = normalizeEmail(req.body?.email);
    if (!isEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    const limit = await checkAuthLimit(limited, 'reset', { email, ip: clientIp(req) });
    if (!limit.ok) return res.status(200).json(RESET_SENT);
    try { await request(email); } catch (e) { console.error('[tenant/auth/reset-request] failed', e?.message || e); } // never the token, never the email
    return res.status(200).json(RESET_SENT);
  };
}
export default createHandler();
