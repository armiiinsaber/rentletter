// /api/sourceCheck/office  The founder office's side of the source check. Every request is
// refused without the founder's own session (lib/adminAuth.js requireAdmin): no realtor and no
// tenant reaches this route.
//
//   GET  ?id=                     the source check of one Rentletter check, for the call screen:
//                                 its state in one line, each finding with its page, the public
//                                 numbers found, and whether one more run may be asked for
//   POST { action: 'run', id }    Run again: one more run of that check, waited for here. The
//                                 database allows a check two runs in all and holds the daily
//                                 cap (db/041-source-check.sql start_source_check)
//
// Where the switch is off (SOURCE_CHECK_ENABLED is not "1") a GET answers { on: false } before
// anything is read and a POST answers 404, so nothing runs and nothing is spent. Where db/041
// has not run the answers are the same. Using a number is not here: it is the check's own phone
// field, saved through /api/verification/office as any number is.
import { requireAdmin, audit } from '../../../lib/adminAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { sourceCheckOn } from '../../../lib/sourceCheck/config';
import { founderView } from '../../../lib/sourceCheck/read';
import { runSourceCheck } from '../../../lib/sourceCheck/start';
import { logServerError } from '../../../lib/serverLog';

// A run is 60 seconds at most; the route allows for it.
export const config = { maxDuration: 90 };
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow'); res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAdmin(req, res))) return;
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!sourceCheckOn()) return req.method === 'GET' ? res.status(200).json({ on: false }) : res.status(404).json({ error: 'Not found.' });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Database not configured.' });
  const id = String((req.method === 'GET' ? req.query.id : req.body && req.body.id) || '');
  if (!ID.test(id)) return res.status(400).json({ error: 'Bad id.' });
  try {
    const admin = getSupabaseAdminClient();
    if (req.method === 'POST') {
      if (!req.body || req.body.action !== 'run') return res.status(400).json({ error: 'Unknown action.' });
      const r = await runSourceCheck(admin, id, { again: true });
      await audit(req, 'source_check_run', { id, status: r.status });
    }
    return res.status(200).json(await founderView(admin, id));
  } catch (e) {
    logServerError('[sourceCheck/office]', e, { method: req.method });
    return res.status(200).json({ on: false });
  }
}
