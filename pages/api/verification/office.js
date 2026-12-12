// /api/verification/office  The founder office's side of Rentletter checks. Every request is
// refused without the founder's own session (lib/adminAuth.js requireAdmin): no realtor and no
// tenant reaches this route, and the answers and attempts of a check are written nowhere else.
//
//   GET  ?view=queue              the open requests, oldest first, with how long each has waited
//   GET  ?view=check&id=          one request: the contacts the tenant gave, the numbers with
//                                 their source, the attempts and the answers so far
//   GET  ?view=metrics            the pilot's numbers for each realtor, and across all of them
//   POST { action: 'grant', profileId, amount, days?, note? }     credits for a realtor
//   POST { action: 'phone', id, party, phone, source }            a number and where it came from
//   POST { action: 'attempt', id, party, outcome, note? }         one call: how it ended
//   POST { action: 'answers', id, answers: { question: answer } } what was said
//   POST { action: 'finish', id, result, reason? }                done, or could not complete
//
// Finishing tells the realtor (the bell and an email); a check that could not complete is
// refunded by the database. Where db/036 has not run a GET answers { ready: false } and a POST
// 503 { code: 'migration_missing' }. No income amount is asked, recorded or shown, and nothing of
// a call itself is kept.
import { requireAdmin, audit } from '../../../lib/adminAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { openChecks, checkDetail, setPhone, addAttempt, saveAnswers, finishCheck } from '../../../lib/verification/checks';
import { grantCredits, PILOT } from '../../../lib/verification/credits';
import { loadPilotMetrics } from '../../../lib/verification/metrics';
import { notifyRealtor } from '../../../lib/verification/notify';
import { VERIFICATION_MIGRATION } from '../../../lib/verification/store';
import { QUESTIONS, SCRIPTS, PHONE_SOURCES, OUTCOMES } from '../../../lib/verification/questions';
import { logServerError } from '../../../lib/serverLog';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow'); res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAdmin(req, res))) return;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Database not configured.' });
  try {
    const admin = getSupabaseAdminClient();
    if (req.method === 'GET') {
      const view = String(req.query.view || 'queue');
      if (view === 'queue') return res.status(200).json({ migration: VERIFICATION_MIGRATION, ...(await openChecks(admin)) });
      if (view === 'metrics') return res.status(200).json({ migration: VERIFICATION_MIGRATION, pilot: PILOT, ...(await loadPilotMetrics(admin)) });
      if (view === 'check') {
        const id = String(req.query.id || '');
        if (!ID.test(id)) return res.status(400).json({ error: 'Bad id.' });
        const r = await checkDetail(admin, id);
        return res.status(r.status).json(r.status === 200 ? { ...r.body, questions: QUESTIONS, scripts: SCRIPTS, sources: PHONE_SOURCES, outcomes: OUTCOMES } : r.body);
      }
      return res.status(400).json({ error: 'Unknown view.' });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body || {};
    if (b.action === 'grant') {
      const profileId = String(b.profileId || '');
      if (!UUID.test(profileId) && !ID.test(profileId)) return res.status(400).json({ error: 'Bad id.' });
      const r = await grantCredits(admin, { profileId, amount: b.amount, days: b.days, note: b.note });
      if (r.status === 200) await audit(req, 'credits_grant', { profileId, amount: Number(b.amount), days: b.days == null || b.days === '' ? null : Number(b.days) });
      return res.status(r.status).json(r.body);
    }
    const id = String(b.id || '');
    if (!ID.test(id)) return res.status(400).json({ error: 'Bad id.' });
    if (b.action === 'phone') { const r = await setPhone(admin, id, { party: b.party, phone: b.phone, source: b.source }); return res.status(r.status).json(r.body); }
    if (b.action === 'attempt') { const r = await addAttempt(admin, id, { party: b.party, outcome: b.outcome, note: b.note }); return res.status(r.status).json(r.body); }
    if (b.action === 'answers') { const r = await saveAnswers(admin, id, b.answers); return res.status(r.status).json(r.body); }
    if (b.action === 'finish') {
      const r = await finishCheck(admin, id, { result: b.result, reason: b.reason });
      if (r.status === 200) { await audit(req, 'check_finish', { id, result: b.result }); await notifyRealtor(admin, r.check); }
      return res.status(r.status).json(r.body);
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    logServerError('[verification/office]', e, { action: req.body?.action, view: req.query?.view });
    return res.status(500).json({ error: 'That did not save.' });
  }
}
