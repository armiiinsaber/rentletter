// /api/sourceCheck/findings  GET ?linkId=. The source check of one applicant, for the owning
// realtor: { on, show, findings, called } (lib/sourceCheck/read.js realtorView). A read: the
// session, then the explicit ownership check (lib/ownApplicant.js), so one realtor never reads
// another's findings. show is true only once that realtor's own Rentletter check is done and a
// run of its source check finished with findings.
// Where the switch is off the answer is { on: false } before anything is read. Whenever the
// read fails the answer is the same: the applicant's card never breaks over it.
import { requireRealtor } from '../../../lib/realtorAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { ownedApplicant } from '../../../lib/ownApplicant';
import { sourceCheckOn } from '../../../lib/sourceCheck/config';
import { realtorView } from '../../../lib/sourceCheck/read';
import { logServerError } from '../../../lib/serverLog';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const ctx = await requireRealtor(req, res); if (!ctx) return;
  if (!sourceCheckOn()) return res.status(200).json({ on: false });
  const linkId = typeof req.query.linkId === 'string' ? req.query.linkId : '';
  if (!linkId) return res.status(400).json({ error: 'linkId is required.' });
  try {
    const admin = getSupabaseAdminClient();
    const own = await ownedApplicant(admin, linkId, ctx.user.id);
    if (!own) return res.status(own === null ? 404 : 403).json({ error: own === null ? 'Applicant not found.' : 'Not your applicant.' });
    return res.status(200).json(await realtorView(admin, { linkId: own.junction.id, profileId: ctx.user.id }));
  } catch (e) {
    logServerError('[sourceCheck/findings]', e, { userId: ctx.user.id });
    return res.status(200).json({ on: false });
  }
}
