// /api/listings/report-pdf?listingId=...
// Realtor-authenticated, white-label landlord report PDF download. Authorizes
// listing ownership via RLS, reads the shortlist (service-role, owner_token
// stripped), and streams a branded PDF. GET so it can be opened/downloaded directly.
import { getSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase/server';
import { recordEvent } from '../../../lib/events';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { loadReportContext } from '../../../lib/listingReportData';
import { buildLandlordReportPdf } from '../../../lib/landlordReportPdf';
import { buildSnapshot } from '../../../lib/reportSnapshot';
import { logServerError } from '../../../lib/serverLog';
import { requireEntitlement } from '../../../lib/requireEntitlement';
import { displayLabel } from '../../../lib/listingAddress';
import { realtorUser } from '../../../lib/realtorSession';
import { formatListingDate, listingProvince, ISO_DAY } from '../../../lib/dates';
import { isSampleListing, sampleRefusal } from '../../../lib/onboarding/sampleData';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'Service temporarily unavailable.' });
  }

  const supabase = getSupabaseServerClient(req, res);
  const user = await realtorUser(supabase);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });
  // Write path: needs an unlocked plan (lib/entitlements.js) → 402 otherwise.
  if (!(await requireEntitlement(req, res, supabase, user))) return;

  const listingId = String(req.query.listingId || '');
  if (!listingId) return res.status(400).json({ error: 'listingId required.' });

  try {
    const admin = getSupabaseAdminClient();
    const ctx = await loadReportContext(supabase, admin, listingId, user.id);
    if (!ctx) return res.status(404).json({ error: 'Listing not found.' });
    // The sample listing (lib/onboarding) is never sent or shared: refused here, before anything else is done.
    if (isSampleListing(ctx.listing)) { const no = sampleRefusal('send'); return res.status(no.status).json(no.body); }
    if (ctx.active.length === 0) {
      return res.status(400).json({ error: 'No applicants to present yet.' });
    }
    // The same payload a send would freeze, rendered without storing it.
    // The province the report freezes, and so the clock every date on it reads in, is the listing's
    // own where its address was picked, and the realtor's otherwise (lib/dates.js listingProvince).
    const payload = buildSnapshot({ listing: ctx.listing, applicants: ctx.active, profile: { ...ctx.profile, email: ctx.profile?.email || user.email, province: listingProvince(ctx.listing, ctx.profile) } });
    const bytes = await buildLandlordReportPdf({ payload });
    const slug = String(displayLabel(ctx.listing, 'listing')).replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
    // Named for the day it was made, on the listing's clock (lib/dates.js), as its Prepared line reads.
    const filename = `shortlist-${slug}-${formatListingDate(payload.generatedAt, payload.realtor && payload.realtor.province, ISO_DAY)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', bytes.length);
    await recordEvent(admin, { profileId: user.id, listingId: ctx.listing.id, type: 'report_generated', payload: { listingName: ctx.listing.name || ctx.listing.address || null, format: 'pdf' } });
    return res.status(200).send(Buffer.from(bytes));
  } catch (e) {
    logServerError('[listings/report-pdf]', e, { listingId });
    return res.status(500).json({ error: 'Failed to generate PDF.', code: 'report_failed' });
  }
}
