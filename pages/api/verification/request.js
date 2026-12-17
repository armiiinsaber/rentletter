// /api/verification/request  POST { linkId }. A realtor asks for a Rentletter check on one of
// their applicants. A realtor write: session and entitlement through lib/realtorRoute.js
// withRealtor, the explicit ownership check (lib/ownApplicant.js), then the one request
// (lib/verification/checks.js requestCheck), which the database decides under a lock on the
// realtor's own row: one request, one check, one credit. A second tap, or a second tab, is
// answered with the check the first one made and spends nothing.
//
// Answers 200 { ok, state: 'requested' | 'already', balance }, 409 { code: 'no_consent' } when the
// tenant has not consented or withdrew, 402 is the entitlement's own, 409 { code: 'no_credit' }
// with zero credits, and 503 { code: 'migration_missing' } where db/036 has not run. A new
// request emails the founder office (lib/verification/notify.js).
//
// A new request also starts the source check (lib/sourceCheck/start.js), after the answer has
// been sent and never before it: the realtor does not wait for it, and nothing it does can fail
// the request. Only a request that spent its credit starts one, so never a sample, never an
// applicant without a check and never a second tap. With SOURCE_CHECK_ENABLED off it is not
// started at all.
import { withRealtor } from '../../../lib/realtorRoute';
import { ownedApplicant } from '../../../lib/ownApplicant';
import { requestCheck } from '../../../lib/verification/checks';
import { creditSummary } from '../../../lib/verification/credits';
import { notifyFounder } from '../../../lib/verification/notify';
import { invalidateSignals } from '../../../lib/signalsCache';
import { isSampleListing, sampleRefusal } from '../../../lib/onboarding/sampleData';
import { runInBackground } from '../../../lib/sourceCheck/start';

// The source check runs on after the answer, for 60 seconds at most; the route allows for it.
export const config = { maxDuration: 90 };

export default withRealtor(async ({ user, admin }, req, res) => {
  const { linkId } = req.body || {};
  if (!linkId) return res.status(400).json({ error: 'linkId is required.' });
  const own = await ownedApplicant(admin, linkId, user.id);
  if (!own) return res.status(own === null ? 404 : 403).json({ error: own === null ? 'Applicant not found.' : 'Not your applicant.' });
  const { junction, listing } = own;
  // A sample applicant (lib/onboarding) is never checked: refused here, before any credit moves.
  // The whole row is read, so before db/039 the mark is simply not there.
  const { data: whole } = await admin.from('listings').select('*').eq('id', listing.id).eq('profile_id', user.id).maybeSingle();
  if (isSampleListing(whole)) { const no = sampleRefusal('check'); return res.status(no.status).json(no.body); }
  const r = await requestCheck(admin, { profileId: user.id, linkId: junction.id });
  if (r.status === 'absent') return res.status(503).json({ error: 'Not available yet.', code: 'migration_missing' });
  if (r.status === 'not_found') return res.status(404).json({ error: 'Applicant not found.' });
  if (r.status === 'no_consent') return res.status(409).json({ error: 'The tenant has not consented to a Rentletter check.', code: 'no_consent' });
  if (r.status === 'no_credit') return res.status(409).json({ error: 'You have no credits left.', code: 'no_credit' });
  if (r.status === 'requested') {
    invalidateSignals(user.id);
    await notifyFounder(admin, { id: r.checkId, profile_id: user.id, application_id: junction.application_id, listing_id: listing.id });
  }
  const summary = await creditSummary(admin, user.id);
  res.status(200).json({ ok: true, state: r.status, checkId: r.checkId, balance: summary.balance });
  if (r.status === 'requested') runInBackground(admin, r.checkId);
  return undefined;
}, { label: '[verification/request]' });
