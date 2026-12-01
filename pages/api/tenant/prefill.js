// /api/tenant/prefill — GET (session cookie). The signed-in tenant's durable facts, shaped as
// the apply form, for "apply in seconds". Listing fields are blank by construction; the offer
// to pay rent upfront is the profile's own, when it holds one. An account that has not confirmed
// its email is refused: 403, code unconfirmed, and nothing of its draft.
import { sessionProfile, cleanFacts, getPersonal } from '../../../lib/tenantProfileStore';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const p = await sessionProfile(req);
  if (!p) return res.status(401).json({ error: 'Not signed in.' });
  // An account whose email is not confirmed yet does not apply with its profile
  // (lib/tenantAccount.js): its draft fills no application, as it shares nothing.
  if (p.draft) return res.status(403).json({ error: 'Confirm your email first. We sent you a link when you signed up.', code: 'unconfirmed' });
  if (!p.facts) return res.status(404).json({ error: 'No saved details yet.' });
  const form = cleanFacts(p.facts);
  form.email = p.email;
  // The apply form's question about paying rent upfront starts from the offer on the profile, the
  // tenant's own (db/022); they can change it or take it away before they submit.
  try { const mine = await getPersonal(p.id); if (mine && mine.available && mine.prepayMonths != null) form.prepayMonths = String(mine.prepayMonths); } catch (e) { /* the question starts empty */ }
  const last = p.applications?.[0] || null;
  return res.status(200).json({ ok: true, form, email: p.email, lastListingAddress: last?.listingAddress || null, lastApplicationNumber: last?.applicationNumber || null });
}
