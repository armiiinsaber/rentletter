// lib/verification/notify.js  SERVER ONLY. Who is told what about a Rentletter check:
//   the realtor   when a check is done, could not complete, or the tenant withdrew: one event on
//                 the bell (lib/events.js) and one email
//   the founder   when a check is requested: one email, to the address in VERIFICATION_EMAIL_TO
//                 (KPI_EMAIL_TO when that is unset), which is never written in the code; with
//                 neither set the email is skipped
// Nothing here throws into the path that called it: a notice that fails is logged and the check
// stands as it is.
import { Resend } from 'resend';
import { recordEvent } from '../events.js';
import { invalidateSignals } from '../signalsCache.js';
import { logServerError } from '../serverLog.js';
import { VERIFICATION_FROM, checkRequestedEmail, checkDoneEmail, checkIncompleteEmail, checkWithdrawnEmail } from './emails.js';

const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://rentletter.ca').replace(/\/+$/, '');
export const EVENT_OF = Object.freeze({ done: 'verification_done', could_not_complete: 'verification_incomplete', withdrawn: 'verification_withdrawn' });
const MAIL_OF = { done: checkDoneEmail, could_not_complete: checkIncompleteEmail, withdrawn: checkWithdrawnEmail };

async function send(to, mail, label, context) {
  if (!process.env.RESEND_API_KEY || !to) return false;
  try {
    const out = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: VERIFICATION_FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
    if (out && out.error) throw new Error(out.error.message || 'send failed');
    return true;
  } catch (e) { logServerError(label, e, context); return false; }
}

async function context(admin, check) {
  const one = async (table, cols, id) => { if (!id) return null; const { data } = await admin.from(table).select(cols).eq('id', id).maybeSingle(); return data || null; };
  const [app, profile, listing] = await Promise.all([
    one('applications', 'id, full_name', check.application_id),
    one('profiles', 'id, full_name, email', check.profile_id),
    one('listings', 'id, name, address', check.listing_id),
  ]);
  return { applicantName: (app && app.full_name) || null, realtorName: (profile && (profile.full_name || profile.email)) || null, realtorEmail: (profile && profile.email) || null, listingName: (listing && (listing.name || listing.address)) || null };
}

// A finished check (done, could_not_complete or withdrawn): the bell and the email.
export async function notifyRealtor(admin, check) {
  try {
    const type = EVENT_OF[check.status];
    if (!type) return false;
    const c = await context(admin, check);
    await recordEvent(admin, { profileId: check.profile_id, listingId: check.listing_id || null, applicationId: check.application_id, type, payload: { applicantName: c.applicantName, listingName: c.listingName, linkId: check.link_id || null, checkId: check.id, reason: check.status === 'could_not_complete' ? check.reason : null } });
    invalidateSignals(check.profile_id);
    const listingUrl = check.listing_id ? `${siteBase()}/listing/${check.listing_id}${check.link_id ? `#applicant-${check.link_id}` : ''}` : `${siteBase()}/dashboard`;
    await send(c.realtorEmail, MAIL_OF[check.status]({ applicantName: c.applicantName, listingName: c.listingName, reason: check.reason, listingUrl }), '[verification] realtor email', { checkId: check.id });
    return true;
  } catch (e) { logServerError('[verification] realtor notice', e, { checkId: check && check.id }); return false; }
}

// A new request: the founder's email.
export async function notifyFounder(admin, check) {
  try {
    const to = String(process.env.VERIFICATION_EMAIL_TO || process.env.KPI_EMAIL_TO || '').trim();
    if (!to) return false;
    const c = await context(admin, check);
    return await send(to, checkRequestedEmail({ realtorName: c.realtorName, applicantName: c.applicantName, listingName: c.listingName, queueUrl: `${siteBase()}/admin/checks` }), '[verification] founder email', { checkId: check.id });
  } catch (e) { logServerError('[verification] founder notice', e, { checkId: check && check.id }); return false; }
}
