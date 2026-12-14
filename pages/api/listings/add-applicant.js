// /api/listings/add-applicant
// Realtor-authenticated "add by RL number" path. The realtor pastes an existing
// RL onto one of their listings. We authorize ownership of the listing (RLS via
// the realtor's session), read app:{RL} from KV, mirror it into Supabase
// `applications` (service-role), and link it via `listing_applicants`
// (added_via ADDED_VIA.LOOKUP). Mirrors lookup.js semantics (rejects revoked apps).
import { getSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase/server';
import { invalidateSignals } from '../../../lib/signalsCache';
import { recordForListing } from '../../../lib/events';
import { ADDED_VIA } from '../../../lib/listingApplicantsVocabulary';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { kvGet } from '../../../lib/kv';
import { upsertApplication, linkApplicantToListing } from '../../../lib/supabaseBridge';
import { requireEntitlement } from '../../../lib/requireEntitlement';
import { isApplicationNumber } from '../../../lib/applicationIds';
import { archivedById, ARCHIVED_REFUSAL } from '../../../lib/listingArchive';
import { realtorUser } from '../../../lib/realtorSession';
import { isSampleListing, sampleRefusal } from '../../../lib/onboarding/sampleData';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'Service temporarily unavailable.' });
  }

  const supabase = getSupabaseServerClient(req, res);
  const user = await realtorUser(supabase);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });
  // Write path: needs an unlocked plan (lib/entitlements.js) → 402 otherwise.
  if (!(await requireEntitlement(req, res, supabase, user))) return;

  const { listingId, applicationNumber } = req.body || {};
  if (!listingId) return res.status(400).json({ error: 'listingId required.' });
  const appNum = String(applicationNumber || '').trim().toUpperCase();
  if (!isApplicationNumber(appNum)) {
    return res.status(400).json({ error: 'Invalid application number. Expected RL-YYYY-XXXX-XXXX.' });
  }

  // Authorize: the realtor must own this listing (RLS — only the owner can read it).
  const { data: listing, error: listErr } = await supabase
    .from('listings')
    .select('*')
    .eq('id', listingId)
    .maybeSingle();
  if (listErr || !listing) return res.status(404).json({ error: 'Listing not found.' });
  // The sample listing (lib/onboarding) never holds a real application: refused here, before anything is read or written.
  if (isSampleListing(listing)) { const no = sampleRefusal('add'); return res.status(no.status).json(no.body); }
  // An archived listing takes no applications (lib/listingArchive.js), from its own realtor too:
  // restore it first. Asked only after the ownership read above, and before anything is written.
  if (await archivedById(getSupabaseAdminClient(), listing.id)) return res.status(ARCHIVED_REFUSAL.status).json(ARCHIVED_REFUSAL.body);

  const app = await kvGet(`app:${appNum}`);
  if (!app) return res.status(404).json({ error: 'Application not found. Check the number and try again.' });
  if (app.revoked) return res.status(410).json({ error: 'This application has been revoked by the tenant.' });

  try {
    const admin = getSupabaseAdminClient();
    const applicationId = await upsertApplication(admin, app);
    await linkApplicantToListing(admin, listing.id, applicationId, ADDED_VIA.LOOKUP);
    await recordForListing(admin, listing.id, 'applicant_applied', { applicationId, payload: { via: 'lookup' } });
    invalidateSignals(user.id); return res.status(200).json({ ok: true, applicationNumber: appNum });
  } catch (e) {
    console.error('[listings/add-applicant] error:', e?.message || e);
    return res.status(500).json({ error: 'Could not add applicant.' });
  }
}
