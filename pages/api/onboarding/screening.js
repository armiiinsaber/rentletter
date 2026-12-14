// /api/onboarding/screening  The one optional question after sign up.
//   GET   { ready, choices }: whether the question may be asked at all (db/039 has run) and the
//         choices, in order. The test only entry is among them only where COMPARE_TEST_ENTRY=1.
//   POST  { tool, other }: the answer is kept on the realtor's own account, and the card to show
//         comes back, or null: a tool whose entry is not verified shows no card
//         (lib/onboarding/compare.js). The card is built on the server from that file alone.
import { withRealtor } from '../../../lib/realtorRoute';
import { requireRealtor } from '../../../lib/realtorAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { onboardingAbsent } from '../../../lib/onboarding/store';
import { SCREENING_TOOLS, cleanScreening } from '../../../lib/onboarding/screening';
import { cardFor, TEST_KEY, TEST_ENTRY, testEntryOn } from '../../../lib/onboarding/compare';

const save = withRealtor(async ({ user, admin }, req, res) => {
  const body = req.body || {};
  // The test only entry is kept as something else, in its own words: the column takes the listed keys alone.
  const test = body.tool === TEST_KEY && testEntryOn();
  const c = cleanScreening(test ? { tool: 'other', other: TEST_ENTRY.name } : body);
  if (c.error) return res.status(400).json({ error: c.error });
  const { error } = await admin.from('profiles').update({ ...c.value, screening_answered_at: new Date().toISOString() }).eq('id', user.id);
  if (error) { if (onboardingAbsent(error)) return res.status(503).json({ error: 'Not available yet.', code: 'migration_missing' }); throw error; }
  return res.status(200).json({ ok: true, card: cardFor(test ? TEST_KEY : c.value.screening_tool) });
}, { label: '[onboarding/screening]' });

export default async function handler(req, res) {
  if (req.method !== 'GET') return save(req, res);
  res.setHeader('Cache-Control', 'no-store');
  const ctx = await requireRealtor(req, res); if (!ctx) return;
  let ready = false;
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { error } = await getSupabaseAdminClient().from('profiles').select('id, screening_tool').eq('id', ctx.user.id).maybeSingle();
    ready = !error; if (error && !onboardingAbsent(error)) ready = false;
  }
  const choices = [...SCREENING_TOOLS.map((t) => ({ key: t.key, label: t.label })), ...(testEntryOn() ? [{ key: TEST_KEY, label: TEST_ENTRY.name }] : [])];
  return res.status(200).json({ ready, choices: ready ? choices : [] });
}
