// /api/verification/ready  GET. Whether the consent line for a Rentletter check is offered:
// { ready: true } once db/036-verification.sql has run, { ready: false } before it, and whenever
// the answer cannot be had. Public and holds nothing about anyone: the apply form asks it before
// drawing the box (components/verification/ConsentBox.js).
import { isSupabaseConfigured } from '../../../lib/supabase/server';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { verificationReady } from '../../../lib/verification/store';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(200).json({ ready: false });
  try {
    return res.status(200).json({ ready: await verificationReady(getSupabaseAdminClient()) });
  } catch (e) {
    return res.status(200).json({ ready: false });
  }
}
