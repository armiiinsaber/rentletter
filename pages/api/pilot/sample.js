// POST /api/pilot/sample  { profileId }  The founder office adds the sample listing for one
// realtor who has none: an account from before db/039-pilot-onboarding.sql, or one that removed
// its own. Open only to the founder's own session (requireAdmin).
import { requireAdmin, audit } from '../../../lib/adminAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { logServerError } from '../../../lib/serverLog';
import { addSample } from '../../../lib/onboarding/sample';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAdmin(req, res))) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Not configured.' });
  const profileId = String((req.body && req.body.profileId) || '');
  if (!UUID.test(profileId) && !ID.test(profileId)) return res.status(400).json({ error: 'Bad id.' });
  try {
    const r = await addSample(getSupabaseAdminClient(), profileId);
    if (r.status === 200) await audit(req, 'sample_add', { profileId });
    return res.status(r.status).json(r.body);
  } catch (e) {
    logServerError('[pilot/sample]', e, { profileId });
    return res.status(500).json({ error: 'That did not save.' });
  }
}
