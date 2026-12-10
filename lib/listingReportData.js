// lib/listingReportData.js
// Server-only: authorize + load the data needed for a landlord report (PDF / text /
// email). The serverClient enforces realtor RLS (owns the listing + profile); the
// adminClient (service-role) reads application bodies (owner_token already stripped
// by fetchListingApplicants).
//
// MODEL: no culling. Everyone is RANKED vs the landlord's criteria by scorecard
// overall (best-fit-first). Withdrawn applicants are excluded. Set-aside applicants
// (de-prioritized with an OHRC-safe reason) sort below the active list.
import { fetchListingApplicants, attachDocVerifications } from './supabaseBridge';
import { employerRowStatus } from './employerName.js';
import { compareFit } from './fitScore';
import { authorizeApplicant } from './applicantAnalysis';
import { activeReport } from './docVerifications';
import { isWithdrawn, isSetAside } from './listingApplicantsVocabulary';
import { isCreditKind, creditLines } from './creditShared';
import { shareForApplicant } from './profileShares.js';
import { readForLandlordReport, readAboutEnglish } from './profileShareStore.js';
import { formatListingDate, LONG_DATE } from './dates.js';


// Fit first on the exact score (lib/fitScore.js compareFit); an applicant without a Fit (no rent
// share) sorts after every scored one; a tie goes to the earlier applicant.

// Derive a LANDLORD SAFE document summary from the realtor side doc_verifications jsonb.
// Landlord-safe means: only VERIFIED screenable facts (income/employment) + whether documents
// were analyzed, and the credit row the applicant shared as plain text (lib/creditShared.js). It DELIBERATELY EXCLUDES everything realtor-only: raw
// documents (held for the realtor only, never on a report), any 'mismatch'/'close' comparison, and any cross-reference
// 'discrepancy'. Never touches OHRC-protected data.
export function landlordVerification(docVerifications) {
  // Normalize the old bare-array OR new {active,archived} shape → the current (active) report.
  const latest = activeReport(docVerifications);
  const docs = latest && Array.isArray(latest.documents) ? latest.documents : [];
  // "Verified" requires THIS applicant's own doc_verifications to contain at least one
  // genuinely ANALYZED document — a recognized supporting document, not an empty run and not
  // only unrecognized/junk uploads. No documents → never "verified".
  // A credit report is shown, never verification: it does not count as an analyzed document.
  const analyzed = docs.filter((d) => d && d.unrecognized !== true && !isCreditKind(d));
  const credit = creditLines(latest);
  if (!latest || analyzed.length === 0) return { verified: false, reason: 'no_documents', message: 'Stated, no documents provided', credit };

  // Name-match GATE: verified requires the document name to actually belong to this applicant.
  // A mismatch (or an unclear name) → NOT verified (the analysis is still saved — Option B).
  // Older runs (before the name-match safeguard) have no nameMatch → treated as pass-through.
  if (latest.nameMatch === 'mismatch') return { verified: false, reason: 'name_mismatch', message: 'Check docs, the document name does not match the applicant', credit };
  if (latest.nameMatch === 'unclear') return { verified: false, reason: 'name_unclear', message: 'Check docs, the document name could not be confirmed against the applicant', credit };

  const comparisons = Array.isArray(latest.comparisons) ? latest.comparisons : [];
  // ONLY status 'match' counts as verified for the landlord. 'close'/'mismatch' (discrepancies)
  // are realtor-side only and are intentionally never read here.
  const matchOf = (re) => comparisons.find((c) => re.test(String(c.field || '')) && c.status === 'match');
  const incomeM = matchOf(/income/i);
  // The employer status is recomputed from the stored row at read time (lib/employerName.js).
  const employerRow = comparisons.find((c) => c && /employer/i.test(String(c.field || '')));
  const employerM = employerRowStatus(employerRow) === 'match' ? employerRow : null;

  return {
    verified: true,
    incomeVerified: !!incomeM,
    incomeFigure: incomeM ? (incomeM.found || incomeM.stated || null) : null,
    employmentVerified: !!employerM,
    employerName: employerM ? (employerM.found || employerM.stated || null) : null,
    credit,
  };
}

// One-line plain-text version (used by the Stage-2 confirmation). Neutral wording. For a
// not-verified applicant it uses the reason message (e.g. name mismatch), else the default.
export function verificationText(v) {
  if (!v || !v.verified) return v?.message || 'Stated, no documents provided';
  const parts = ['Docs match'];
  // No bracket after it: the figure's own words name the document it was read from (an employment
  // letter, pay stubs, a T4), which says where the income comes from (lib/landlordReportPdf.js says the same).
  if (v.incomeVerified) parts.push('income matched documents');
  if (v.employmentVerified) parts.push('employer matched documents');
  if (v.credit && v.credit.shared) parts.push(`${v.credit.label}, ${v.credit.lines.join(', ')}`);
  return parts.join(' · ');
}

// ── STAGE 2: single-applicant verification ──────────────────────────────────────────────────
// Authorize + load ONE applicant's landlord-safe verification (owner-only, strict two-key:
// linkId AND application_id). Returns { listing, profile, applicantName, verification } or
// { status, error }. Reads the applicant's OWN doc_verifications (from their junction row).
export async function loadApplicantVerification(serverClient, adminClient, listingId, linkId, applicationId, userId) {
  const ctx = await authorizeApplicant(serverClient, adminClient, listingId, linkId);
  if (!ctx) return { status: 404, error: 'Applicant not found.' };
  if (applicationId != null && String(ctx.junction.application_id) !== String(applicationId)) {
    return { status: 409, error: 'Applicant reference mismatch, please reload the page and try again.' };
  }
  const { data: profile } = await serverClient.from('profiles').select('*').eq('id', userId).maybeSingle();
  return {
    listing: ctx.listing,
    profile: profile || { id: userId },
    applicantName: ctx.application?.full_name || 'Applicant',
    verification: landlordVerification(ctx.junction.doc_verifications),
  };
}

// Deterministic iMessage-friendly copy-text for the Stage-2 confirmation (no AI): leader dots
// and a plain rule line of underscores, no words in it. Shows verified facts, or the not-verified
// reason line (e.g. name mismatch). The income line says that it matched and never names the
// document it was read from, as the PDF does not (lib/landlordReportPdf.js buildVerificationPdf).
// The day it was prepared reads on the listing's own clock (lib/dates.js): province is the
// listing's, its realtor's, and without one it reads as Ontario.
export function verificationConfirmText({ realtorName, brokerage, phone, unitName, applicantName, verification, province = null, now = new Date() }) {
  const v = verification || { verified: false };
  const RULE = '_'.repeat(28);
  const leader = (label, val) => `   ${label} ${'.'.repeat(Math.max(2, 14 - label.length))} ${val}`;
  const out = [];
  out.push('WHAT THE DOCUMENTS SAY');
  out.push(String(applicantName || 'Applicant').toUpperCase());
  const sub = [unitName ? `For ${unitName}` : null, `Prepared ${formatListingDate(now, province, LONG_DATE)}`].filter(Boolean).join('  ·  ');
  if (sub) out.push(sub);
  out.push(''); out.push(RULE); out.push('');
  if (v.verified) {
    out.push('Docs match');
    if (v.incomeVerified) out.push(leader('Income', 'matched documents'));
    if (v.employmentVerified) out.push(leader('Employer', 'matched documents'));
    if (v.credit && v.credit.shared) out.push(leader('Credit', `${v.credit.label}, ${v.credit.lines.join(', ')}`));
    if (!v.incomeVerified && !v.employmentVerified && !(v.credit && v.credit.shared)) out.push('   Supporting documents reviewed.');
  } else {
    out.push(v.message || 'Stated, no documents provided');
    out.push(v.reason === 'name_mismatch'
      ? 'The name on the supplied documents does not match this applicant.'
      : v.reason === 'name_unclear'
        ? 'The document name could not be confirmed against this applicant.'
        : 'No supporting documents have been reviewed for this applicant.');
  }
  out.push(''); out.push(RULE); out.push('');
  out.push('These facts come from documents supplied to the realtor and read through Rentletter; documents are not retained.');
  const sig = [realtorName, brokerage, phone].filter(Boolean).join(' · ');
  if (sig) out.push(sig);
  return out.join('\n');
}

// Returns { active, setAside }, each best fit first; withdrawn excluded (withdrawn_at rule).
export function rankApplicants(list) {
  const active = [];
  const setAside = [];
  for (const a of list || []) {
    if (isWithdrawn(a)) continue;
    (isSetAside(a) ? setAside : active).push(a);
  }
  active.sort(compareFit);
  setAside.sort(compareFit);
  return { active, setAside };
}

// What a tenant chose to say on a landlord report (db/022-full-tenant-profile.sql): their own
// words and their offer to prepay rent, never their photo. For each applicant on the report
// whose tenant shares their profile with THIS realtor for THIS listing and has not switched the
// report off, read through the one share reader (lib/profileShareStore.js readForLandlordReport,
// which writes the tenant's log first). It lands on a.tenantWords, beside the application and
// never in it: Fit was computed before this runs and reads the application alone. Words written in
// another language carry the English the tenant approved and the language's name (aboutEnglish:
// { text, language } | null, text null until approved).
// Never throws: a report without the words is still the report.
export async function attachTenantWords(adminClient, { listing, profile, userId, applicants }) {
  const viewer = { id: userId, label: [String(profile?.full_name || '').trim() || 'A realtor', String(profile?.brokerage || '').trim()].filter(Boolean).join(', ') };
  for (const a of applicants || []) {
    try {
      const appId = a && a.application ? a.application.id : null; if (!appId) continue;
      let app = await adminClient.from('applications').select('prefill_profile_id, tenant_profile_id').eq('id', appId).maybeSingle();
      if (app.error) app = await adminClient.from('applications').select('tenant_profile_id').eq('id', appId).maybeSingle();
      const tenantProfileId = app.data ? (app.data.prefill_profile_id || app.data.tenant_profile_id || null) : null;
      if (!tenantProfileId) continue;
      const found = await shareForApplicant(adminClient, { recipientProfileId: userId, listingId: listing.id, tenantProfileId });
      if (!found.share) continue;
      const read = await readForLandlordReport(adminClient, { share: found.share, viewer });
      if (!read.ok) continue;
      // About me in another language (db/026-about-me-translation.sql): the English version only
      // once the tenant approved it, and the name of the language they wrote in, read by the share
      // reader's own read after the share check and the log above. An English version the tenant
      // has not approved comes back with no text, so it never reaches the report.
      const aboutEnglish = read.about ? await readAboutEnglish(adminClient, found.share.tenant_profile_id, read.about).catch(() => null) : null;
      a.tenantWords = { about: read.about || null, aboutEnglish, prepayMonths: read.prepayMonths ?? null };
    } catch (e) { /* the report goes without them */ }
  }
  return applicants;
}

// Returns { listing, profile, active, setAside } or null if the realtor doesn't own
// the listing (RLS returns no row).
export async function loadReportContext(serverClient, adminClient, listingId, userId) {
  const { data: listing } = await serverClient
    .from('listings').select('*').eq('id', listingId).maybeSingle();
  if (!listing) return null;
  const { data: profile } = await serverClient
    .from('profiles').select('*').eq('id', userId).maybeSingle();
  const applicants = await fetchListingApplicants(adminClient, listing.id);
  // The document report is attached so Fit (which reads it) is computed for the report's
  // ranking. The GROUP shortlist still prints no per applicant verification detail; the
  // single applicant confirmation is a separate path (loadApplicantVerification).
  await attachDocVerifications(adminClient, listing.id, applicants, 'report');
  const { active, setAside } = rankApplicants(applicants);
  // After the ranking, and only for the applicants the landlord will see.
  await attachTenantWords(adminClient, { listing, profile, userId, applicants: active });
  return { listing, profile: profile || { id: userId }, active, setAside };
}
