// /api/verification/notices  GET. What the signed in realtor's bell says about their own
// Rentletter checks: { items } in the shape of the action list (lib/verification/notices.js), one
// for each check that finished in the last 30 days. A read: the checks are the caller's own, by
// profile_id === user.id. Empty where db/036 has not run, and whenever the read fails: the bell
// never breaks over it.
import { requireRealtor } from '../../../lib/realtorAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { checkNotices } from '../../../lib/verification/notices';
import { logServerError } from '../../../lib/serverLog';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const ctx = await requireRealtor(req, res); if (!ctx) return;
  try {
    return res.status(200).json({ items: await checkNotices(getSupabaseAdminClient(), ctx.user.id) });
  } catch (e) {
    logServerError('[verification/notices]', e, { userId: ctx.user.id });
    return res.status(200).json({ items: [] });
  }
}
