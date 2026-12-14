// POST /api/onboarding/tour  The realtor finished or skipped the first run tour: the mark is
// kept on their own account, so the tour is offered once across devices
// (profiles.tour_seen_at, db/039-pilot-onboarding.sql). Replaying the tour from the menu writes
// nothing. Where the file has not run there is no tour, and this says so.
import { withRealtor } from '../../../lib/realtorRoute';
import { onboardingAbsent } from '../../../lib/onboarding/store';

export default withRealtor(async ({ user, admin }, req, res) => {
  const { data, error } = await admin.from('profiles').update({ tour_seen_at: new Date().toISOString() }).eq('id', user.id).select('id, tour_seen_at');
  if (error) { if (onboardingAbsent(error)) return res.status(503).json({ error: 'Not available yet.', code: 'migration_missing' }); throw error; }
  const row = Array.isArray(data) ? data[0] : data;
  return res.status(200).json({ ok: true, seenAt: (row && row.tour_seen_at) || null });
}, { label: '[onboarding/tour]' });
