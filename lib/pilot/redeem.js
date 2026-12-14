// lib/pilot/redeem.js  SERVER ONLY. A pilot code from /pilot/<code> to its grant:
//   the rl_pilot cookie   set by the page (HttpOnly, 30 days), read and cleared here
//   redeemPilot           one call of redeem_pilot_link (db/039-pilot-onboarding.sql): the
//                         database decides, under a lock, whether this account takes the link,
//                         and makes the grant in the credit ledger itself. A second call for the
//                         same account finds the first.
//   tellFounder           one email for a new sign up, to VERIFICATION_EMAIL_TO (KPI_EMAIL_TO
//                         when that is unset), which is never written in the code
// Nothing here throws into the page that called it: a sign up always goes on.
import { Resend } from 'resend';
import { logServerError } from '../serverLog.js';
import { pilotAbsent } from './store.js';
import { isPilotCode, normalizePilotCode } from './code.js';
import { PILOT_FROM, pilotSignupEmail } from './emails.js';

export const PILOT_COOKIE = 'rl_pilot';
const THIRTY_DAYS = 30 * 24 * 3600;
const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://rentletter.ca').replace(/\/+$/, '');

const append = (res, cookie) => { const prev = res.getHeader('Set-Cookie'); const list = Array.isArray(prev) ? prev : prev ? [prev] : []; res.setHeader('Set-Cookie', [...list, cookie]); };
export function setPilotCookie(res, code) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  append(res, `${PILOT_COOKIE}=${encodeURIComponent(code)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${THIRTY_DAYS}${secure}`);
}
export const clearPilotCookie = (res) => append(res, `${PILOT_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
export function readPilotCookie(req) {
  const v = req && req.cookies ? req.cookies[PILOT_COOKIE] : null;
  let c = '';
  try { c = normalizePilotCode(v ? decodeURIComponent(v) : ''); } catch (e) { c = ''; }
  return isPilotCode(c) ? c : null;
}
// The code a new account carried through sign up in its own details (pages/signup.js), for a
// sign up confirmed on another device, where the cookie is not.
export function codeOfUser(user) {
  const c = normalizePilotCode(user && user.user_metadata ? user.user_metadata.pilot_code : '');
  return isPilotCode(c) ? c : null;
}

// What the realtor is told. granted: the pilot started. inactive: one plain line, and the
// account is as any other. Anything else says nothing.
export const INACTIVE_LINE = 'That pilot link is no longer active. Your account is ready to use.';
export function pilotNotice(result) {
  if (!result) return null;
  if (result.status === 'granted') return { status: 'granted', company: result.company || null, credits: result.credits, days: result.days };
  if (result.status === 'unknown' || result.status === 'off' || result.status === 'full') return { status: 'inactive', line: INACTIVE_LINE };
  return null;
}

export async function redeemPilot(admin, { code, profileId }) {
  const c = normalizePilotCode(code);
  if (!isPilotCode(c) || !profileId) return { status: 'unknown' };
  try {
    const { data, error } = await admin.rpc('redeem_pilot_link', { p_code: c, p_profile_id: profileId });
    if (error) { if (pilotAbsent(error)) return { status: 'absent' }; logServerError('[pilot] redeem', error, { profileId }); return { status: 'error' }; }
    return data && typeof data === 'object' && data.status ? data : { status: 'error' };
  } catch (e) { if (pilotAbsent(e)) return { status: 'absent' }; logServerError('[pilot] redeem', e, { profileId }); return { status: 'error' }; }
}

export async function tellFounder(admin, result, profileId) {
  try {
    const to = String(process.env.VERIFICATION_EMAIL_TO || process.env.KPI_EMAIL_TO || '').trim();
    if (!to || !process.env.RESEND_API_KEY || !result || result.status !== 'granted') return false;
    const [who, link, taken] = await Promise.all([
      admin.from('profiles').select('id, full_name, email').eq('id', profileId).maybeSingle(),
      admin.from('pilot_links').select('id, max_signups').eq('id', result.link_id).maybeSingle(),
      admin.from('pilot_signups').select('id').eq('link_id', result.link_id),
    ]);
    const mail = pilotSignupEmail({
      realtorName: (who.data && (who.data.full_name || who.data.email)) || null, company: result.company, credits: result.credits, days: result.days,
      taken: (taken.data || []).length, max: link.data ? link.data.max_signups : NaN, linksUrl: `${siteBase()}/admin/checks`,
    });
    const out = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: PILOT_FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
    if (out && out.error) throw new Error(out.error.message || 'send failed');
    return true;
  } catch (e) { logServerError('[pilot] founder email', e, { profileId }); return false; }
}

// The whole step for a page: the cookie's code, or the one the account carried, redeemed once,
// the cookie cleared, the founder told. Returns what to tell the realtor, or null.
export async function redeemForPage(admin, req, res, user, { carried = false } = {}) {
  const fromCookie = readPilotCookie(req);
  const code = fromCookie || (carried ? codeOfUser(user) : null);
  if (!code || !user || !user.id) return null;
  const result = await redeemPilot(admin, { code, profileId: user.id });
  if (fromCookie) clearPilotCookie(res);
  if (result.status === 'granted') await tellFounder(admin, result, user.id);
  return pilotNotice(result);
}
