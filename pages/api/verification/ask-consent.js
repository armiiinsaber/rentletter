// /api/verification/ask-consent  POST { linkId }. The tenant has not consented, so the realtor
// asks: one email to the tenant with a link back to the consent box for that application
// (pages/my-application.js). A realtor write: session and entitlement through lib/realtorRoute.js withRealtor, then
// the explicit ownership check (lib/ownApplicant.js).
//
// One email an application in 24 hours, whoever asks: a second ask inside the day answers 429
// and sends nothing. Opening the link changes nothing; the tenant ticks the box, or does not.
// The link carries the tenant's own key to their application, as the confirmation email they
// got on applying does; it goes to the tenant's address only and is never handed to the realtor.
import { Resend } from 'resend';
import { withRealtor } from '../../../lib/realtorRoute';
import { ownedApplicant, realtorName } from '../../../lib/ownApplicant';
import { kvGet, kvIncr, kvExpire, kvTtl, kvCommand } from '../../../lib/kv';
import { activeConsent } from '../../../lib/verification/consent';
import { consentAskEmail, VERIFICATION_FROM } from '../../../lib/verification/emails';
import { logServerError } from '../../../lib/serverLog';

const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://rentletter.ca').replace(/\/+$/, '');
const DAY = 86400;
const ASK_AGAIN_LINE = 'You asked in the last 24 hours. You can ask again tomorrow.';

export default withRealtor(async ({ user, gate, admin }, req, res) => {
  const { linkId } = req.body || {};
  if (!linkId) return res.status(400).json({ error: 'linkId is required.' });
  const own = await ownedApplicant(admin, linkId, user.id);
  if (!own) return res.status(own === null ? 404 : 403).json({ error: own === null ? 'Applicant not found.' : 'Not your applicant.' });
  const { junction, listing } = own;
  const consent = await activeConsent(admin, junction.application_id);
  if (consent && consent.absent) return res.status(503).json({ error: 'Not available yet.', code: 'migration_missing' });
  if (consent) return res.status(200).json({ ok: true, state: 'consented' });
  const { data: app, error } = await admin.from('applications').select('id, application_number, full_name, email').eq('id', junction.application_id).maybeSingle();
  if (error) throw error;
  if (!app || !app.email) return res.status(400).json({ error: 'No email on file for this applicant.' });
  // The tenant's own key to the application lives with the application, not in the database row.
  const stored = await kvGet(`app:${app.application_number}`);
  if (!stored || !stored.ownerToken || stored.revoked) return res.status(400).json({ error: 'This application can no longer be opened by its tenant.' });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'Email is not set up.' });
  // One email an application in 24 hours, counted from the ask itself: the first ask sets a mark
  // that lasts a day, and any ask while it stands sends nothing. Without the counter no email
  // goes at all: a tenant is never written to twice because a limit could not be read.
  const mark = `consent-ask:${app.id}`;
  const asked = await kvIncr(mark);
  if (asked === null) return res.status(503).json({ error: 'That did not go through. Try again in a minute.' });
  if (asked === 1 || (await kvTtl(mark)) === -1) await kvExpire(mark, DAY);
  if (asked > 1) return res.status(429).json({ error: ASK_AGAIN_LINE, code: 'asked' });
  try {
    const applicationUrl = `${siteBase()}/my-application?consent=${encodeURIComponent(app.application_number)}&token=${encodeURIComponent(stored.ownerToken)}`;
    const mail = consentAskEmail({ realtorName: realtorName(gate.profile, user), listingName: listing.name || listing.address || '', applicationUrl });
    const out = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: VERIFICATION_FROM, to: app.email, subject: mail.subject, html: mail.html, text: mail.text });
    if (out && out.error) throw new Error(out.error.message || 'send failed');
  } catch (e) {
    logServerError('[verification/ask-consent] email', e, { linkId: junction.id });
    await kvCommand(['del', mark]); // nothing was sent, so the day is not used up
    return res.status(502).json({ error: 'The email did not send. Try again.' });
  }
  return res.status(200).json({ ok: true, state: 'asked' });
}, { label: '[verification/ask-consent]' });
