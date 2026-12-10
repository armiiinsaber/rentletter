// /api/applicants/verify-confirm-pdf
// Realtor authenticated. Stage 2 SINGLE APPLICANT document summary as a white label
// PDF for the landlord. Owner-only + strict two-key (linkId + applicationId) — same guards as
// analyze-documents. Reads the applicant's OWN doc_verifications (no re-analysis); shows the
// verified facts or a clear "Not verified …" line (e.g. document-name mismatch). owner_token
// never exposed.
import { getSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase/server';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { loadApplicantVerification } from '../../../lib/listingReportData';
import { buildVerificationPdf } from '../../../lib/landlordReportPdf';
import { loadPairingFonts } from '../../../lib/pdfFonts';
import { logServerError } from '../../../lib/serverLog';
import { requireEntitlement } from '../../../lib/requireEntitlement';
import { realtorUser } from '../../../lib/realtorSession';
import { formatListingDate, listingProvince, ISO_DAY } from '../../../lib/dates';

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

  const { listingId, linkId, applicationId } = req.body || {};
  if (!listingId || !linkId) return res.status(400).json({ error: 'Missing applicant reference.' });

  let fontPairingForLog = null;
  try {
    const admin = getSupabaseAdminClient();
    const loaded = await loadApplicantVerification(supabase, admin, listingId, linkId, applicationId, user.id);
    if (loaded.error) return res.status(loaded.status || 400).json({ error: loaded.error });

    fontPairingForLog = loaded.profile?.brand_fonts?.id || null;
    const fonts = loadPairingFonts(loaded.profile?.brand_fonts);
    // One moment for the Prepared line and the file's name, both on the listing's clock (lib/dates.js):
    // the listing's own province where its address was picked, the realtor's otherwise. The summary
    // reads the province from the profile it is handed, so the human rights code its footer names is
    // that province's too, the one the unit is in.
    const now = new Date();
    const province = listingProvince(loaded.listing, loaded.profile);
    const bytes = await buildVerificationPdf({
      profile: { ...(loaded.profile || {}), province },
      listing: loaded.listing,
      applicantName: loaded.applicantName,
      verification: loaded.verification,
      fonts,
      now,
    });

    const slug = String(loaded.applicantName || 'applicant').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="documents-${slug}-${formatListingDate(now, province, ISO_DAY)}.pdf"`);
    res.setHeader('Content-Length', bytes.length);
    return res.status(200).send(Buffer.from(bytes));
  } catch (e) {
    logServerError('[verify-confirm-pdf]', e, { listingId, linkId, fontPairing: fontPairingForLog });
    return res.status(500).json({ error: 'Could not generate the document summary PDF.', code: 'report_failed' });
  }
}
