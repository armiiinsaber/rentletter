// POST /api/onboarding/sample  Remove sample listing, after the page's own confirm step: the
// sample's files, its listing, its applicants and their applications go, and the account reads
// removed, so the sample never comes back on its own (lib/onboarding/sample.js removeSample,
// which removes rows of this realtor that carry is_sample and nothing else).
import { withRealtor } from '../../../lib/realtorRoute';
import { removeSample } from '../../../lib/onboarding/sample';
import { invalidateSignals } from '../../../lib/signalsCache';

export default withRealtor(async ({ user, admin }, req, res) => {
  if (!req.body || req.body.action !== 'remove') return res.status(400).json({ error: 'Nothing to do.' });
  const r = await removeSample(admin, user.id);
  if (r.status === 200) invalidateSignals(user.id);
  return res.status(r.status).json(r.body);
}, { label: '[onboarding/sample]' });
