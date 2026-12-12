// /api/verification/credits  GET. The signed in realtor's own credits for Rentletter checks:
// { ready, balance, granted, used, pilotEndsAt }. ready is false where db/036 has not run, and
// the dashboard then shows nothing of it. A read: the rows are the caller's own, by
// profile_id === user.id (lib/verification/credits.js creditSummary).
import { requireRealtor } from '../../../lib/realtorAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { creditSummary } from '../../../lib/verification/credits';
import { logServerError } from '../../../lib/serverLog';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const ctx = await requireRealtor(req, res); if (!ctx) return;
  try {
    return res.status(200).json(await creditSummary(getSupabaseAdminClient(), ctx.user.id));
  } catch (e) {
    logServerError('[verification/credits]', e, { userId: ctx.user.id });
    return res.status(200).json({ ready: false, balance: 0, granted: 0, used: 0, pilotEndsAt: null });
  }
}
