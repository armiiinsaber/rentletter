// /api/documents/ask-fresh  POST { linkId }. The realtor asks the tenant for a fresh download of
// their credit report: one plain email to the tenant with a new upload link
// (lib/documentCheck/emails.js, lib/docRequest.js mintRequest). A realtor write: session and
// entitlement through lib/realtorRoute.js withRealtor, then the explicit ownership check
// (lib/ownApplicant.js).
//
// Offered only when the latest check on this applicant says the file looks edited or the report
// is past 30 days (lib/documentCheck/rules.js canAskFresh); asked for anything else it answers
// 409 and sends nothing. One email an application in 24 hours, whoever asks: a second ask inside
// the day answers 429 and sends nothing. The email says what to do and never what was found.
// The upload link goes to the tenant's address only and is never handed back to the realtor here.
import { Resend } from 'resend';
import { withRealtor } from '../../../lib/realtorRoute';
import { ownedApplicant, realtorName } from '../../../lib/ownApplicant';
import { kvIncr, kvExpire, kvTtl, kvCommand } from '../../../lib/kv';
import { kvReady, mintRequest, uploadUrl } from '../../../lib/docRequest';
import { listChecks } from '../../../lib/documentCheck/store';
import { checkView } from '../../../lib/documentCheck/rules';
import { freshDownloadEmail, FRESH_FROM } from '../../../lib/documentCheck/emails';
import { logServerError } from '../../../lib/serverLog';

const DAY = 86400;
export const ASKED_LINE = 'You asked in the last 24 hours. You can ask again tomorrow.';

export default withRealtor(async ({ user, gate, admin }, req, res) => {
  const { linkId } = req.body || {};
  if (!linkId) return res.status(400).json({ error: 'linkId is required.' });
  const own = await ownedApplicant(admin, linkId, user.id);
  if (!own) return res.status(own === null ? 404 : 403).json({ error: own === null ? 'Applicant not found.' : 'Not your applicant.' });
  const { junction, listing } = own;
  const { ready, rows } = await listChecks(admin, junction.id, user.id);
  if (!ready) return res.status(503).json({ error: 'Not available yet.', code: 'migration_missing' });
  const latest = checkView(rows[rows.length - 1]);
  if (!latest || !latest.canAskFresh) return res.status(409).json({ error: 'There is nothing to ask for on this applicant.' });
  const { data: app, error } = await admin.from('applications').select('id, full_name, email').eq('id', junction.application_id).maybeSingle();
  if (error) throw error;
  if (!app || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(app.email || '').trim())) return res.status(400).json({ error: 'No email on file for this applicant.' });
  if (!process.env.RESEND_API_KEY || !kvReady()) return res.status(503).json({ error: 'Email is not set up.' });
  // One email an application in 24 hours, counted from the ask itself: the first ask sets a mark
  // that lasts a day, and any ask while it stands sends nothing. Without the counter no email
  // goes at all: a tenant is never written to twice because a limit could not be read.
  const mark = `fresh-ask:${app.id}`;
  const asked = await kvIncr(mark);
  if (asked === null) return res.status(503).json({ error: 'That did not go through. Try again in a minute.' });
  if (asked === 1 || (await kvTtl(mark)) === -1) await kvExpire(mark, DAY);
  if (asked > 1) return res.status(429).json({ error: ASKED_LINE, code: 'asked' });
  try {
    const who = realtorName(gate.profile, user);
    const listingName = String(listing.name || listing.address || '').slice(0, 120);
    // A new link each time: the one the tenant used before answers that its documents are in.
    const minted = await mintRequest({ listingId: listing.id, linkId: junction.id, applicationId: junction.application_id, tenantName: String(app.full_name || '').slice(0, 120), listingName, address: String(listing.address || '').slice(0, 160), realtorName: who, brokerage: String(gate.profile?.brokerage || '').slice(0, 160), askCreditReport: true }, { renew: true });
    const mail = freshDownloadEmail({ realtorName: who, listingName, uploadUrl: uploadUrl(minted.token) });
    const out = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: FRESH_FROM, to: String(app.email).trim().toLowerCase(), reply_to: user.email, subject: mail.subject, html: mail.html, text: mail.text });
    if (out && out.error) throw new Error(out.error.message || 'send failed');
  } catch (e) {
    logServerError('[documents/ask-fresh] email', e, { linkId: junction.id });
    await kvCommand(['del', mark]); // nothing was sent, so the day is not used up
    return res.status(502).json({ error: 'The email did not send. Try again.' });
  }
  return res.status(200).json({ ok: true, state: 'asked' });
}, { label: '[documents/ask-fresh]' });
