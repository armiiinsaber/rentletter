// /api/documents/checks  GET ?linkId=. The edit checks on the credit reports one applicant
// uploaded, for the owning realtor: { ready, checks } with each check in words (the result, its
// reasons, the notes on age and on a name or address that differs, and whether a fresh download
// may be asked for; lib/documentCheck/rules.js checkView), oldest first, so a second upload shows
// beside the first. A read: the session, then the explicit ownership check (lib/ownApplicant.js).
// ready is false where db/037-document-checks.sql has not run, and whenever the read fails: the
// applicant's card never breaks over it. Nothing of the file is here: a row holds none.
import { requireRealtor } from '../../../lib/realtorAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { ownedApplicant } from '../../../lib/ownApplicant';
import { listChecks } from '../../../lib/documentCheck/store';
import { checkView } from '../../../lib/documentCheck/rules';
import { logServerError } from '../../../lib/serverLog';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const ctx = await requireRealtor(req, res); if (!ctx) return;
  const linkId = typeof req.query.linkId === 'string' ? req.query.linkId : '';
  if (!linkId) return res.status(400).json({ error: 'linkId is required.' });
  try {
    const admin = getSupabaseAdminClient();
    const own = await ownedApplicant(admin, linkId, ctx.user.id);
    if (!own) return res.status(own === null ? 404 : 403).json({ error: own === null ? 'Applicant not found.' : 'Not your applicant.' });
    const { ready, rows } = await listChecks(admin, own.junction.id, ctx.user.id);
    return res.status(200).json({ ready, checks: rows.map(checkView).filter(Boolean) });
  } catch (e) {
    logServerError('[documents/checks]', e, { userId: ctx.user.id });
    return res.status(200).json({ ready: false, checks: [] });
  }
}
