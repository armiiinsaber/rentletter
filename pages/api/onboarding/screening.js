// POST /api/onboarding/screening  The one optional question a new realtor is asked before their
// dashboard (components/onboarding/ScreeningStep.js).
//   { tool, other }   the answer is kept on the realtor's own account, and the card to show comes
//                     back, or null: a tool whose entry is not verified shows no card
//                     (lib/onboarding/compare.js). The card is built here, from that file alone.
//   { skip: true }    that the question was put, and nothing else, so it is not put again
import { withRealtor } from '../../../lib/realtorRoute';
import { onboardingAbsent } from '../../../lib/onboarding/store';
import { cleanScreening } from '../../../lib/onboarding/screening';
import { cardFor, TEST_KEY, TEST_ENTRY, testEntryOn } from '../../../lib/onboarding/compare';

export default withRealtor(async ({ user, admin }, req, res) => {
  const body = req.body || {};
  const at = new Date().toISOString();
  const keep = async (values) => {
    const { error } = await admin.from('profiles').update({ ...values, screening_answered_at: at }).eq('id', user.id);
    if (error) { if (onboardingAbsent(error)) return res.status(503).json({ error: 'Not available yet.', code: 'migration_missing' }); throw error; }
    return null;
  };
  if (body.skip === true) return (await keep({})) || res.status(200).json({ ok: true, card: null });
  // The test only entry is kept as something else, in its own words: the column takes the listed keys alone.
  const test = body.tool === TEST_KEY && testEntryOn();
  const c = cleanScreening(test ? { tool: 'other', other: TEST_ENTRY.name } : body);
  if (c.error) return res.status(400).json({ error: c.error });
  return (await keep(c.value)) || res.status(200).json({ ok: true, card: cardFor(test ? TEST_KEY : c.value.screening_tool) });
}, { label: '[onboarding/screening]' });
