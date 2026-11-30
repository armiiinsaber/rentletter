// lib/applicationMap.js
// Map a KV app:{RL} record (shape produced by generate.js) to a row in the
// Supabase `applications` table. Column names must match the Stage 1 schema.
// Server-side only (used by the bridge routes).
function intOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
}
function strOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  return String(v);
}

export function kvAppToRow(app) {
  const t = app.tenant || {};
  const e = app.employment || {};
  const r = app.rental || {};
  const ap = app.apartment || {};
  const m = app.move || {};
  const h = app.household || {};
  const l = app.lifestyle || {};
  const smoker = ['no', 'yes', 'outdoor'].includes(h.smoker) ? h.smoker : 'no';
  // 1 to 12 months, 0 for None, or null for no answer (lib/tenantProfile.js applicationPrepay, the same rule).
  const months = Number(app.offer && app.offer.prepayMonths);
  const prepay = app.offer && app.offer.prepayMonths != null && app.offer.prepayMonths !== '' && Number.isInteger(months) && months >= 0 && months <= 12 ? months : null;

  return {
    application_number: app.applicationNumber,
    email: app.email || null,
    // tenant
    full_name: t.fullName || null,
    // age and date_of_birth: the columns stay, nothing writes them since the age of majority
    // check keeps only its answer, age_confirmed (db/age-confirmed.sql, an optional column below).
    age_confirmed: t.ageConfirmed === true,
    phone: t.phone || null,
    // employment
    job_title: e.jobTitle || null,
    employer: e.employer || null,
    years_at_job: strOrNull(e.yearsAtJob),
    annual_income: intOrNull(e.annualIncome),
    monthly_income: intOrNull(e.monthlyIncome),
    // rental history
    prev_address: r.previousAddress || null,
    years_at_previous: strOrNull(r.yearsAtPrevious),
    prev_landlord_name: r.previousLandlordName || null,
    prev_landlord_contact: r.previousLandlordContact || null,
    current_rent: intOrNull(r.currentRent),
    // unit of interest
    apartment_address: ap.address || null,
    apartment_description: ap.description || null,
    estimated_rent: intOrNull(ap.estimatedRent),
    rent_to_income_ratio: intOrNull(ap.rentToIncomeRatio),
    // move
    move_in_date: m.moveInDate || null,
    reason_for_moving: null, // removed from every form; the column stays, always null
    // household
    number_of_occupants: strOrNull(h.numberOfOccupants), // the count only, never scored; occupants_details was dropped (db/007-drop-other-occupants.sql)
    smoker,
    ev_parking_needed: null, // removed from every form; the column stays, always null
    // lifestyle / vehicle
    personality: null, // the field was removed from every form; the column stays, always null
    pets: l.pets || null,
    vehicle_make_model: null, // removed from every form; the column stays, always null
    vehicle_year: null,
    // nested
    co_applicant: app.coApplicant || null,
    references: Array.isArray(app.references) ? app.references : [],
    scorecard: null, // the scorecard is no longer computed (lib/deriveScorecard.js keeps only the ratio); always null
    disclosures: null, // removed from every form; the column stays, always null
    // the cover letter is no longer generated; the column stays, always null
    cover_letter: null,
    owner_token: app.ownerToken || null,
    revoked: !!app.revoked,
    // tenant-side profile edits (db/profile-edits.sql) — see OPTIONAL_COLUMNS below
    profile_updated_at: app.updatedAt || null,
    profile_revision: Number(app.profileRevision) || 0,
    // employment type / business name / after-tax income (db/employment-income.sql)
    employment_type: e.employmentType || null,
    business_name: e.businessName || null,
    net_income: intOrNull(e.netIncome),
    net_income_source: e.netIncome ? (e.netIncomeSource === 'stated' ? 'stated' : 'estimated') : null,
    // The applicant's own offer to pay rent upfront (db/030-listing-feedback.sql). The column goes
    // with the row only when an offer was made, so a database from before db/030, where the apply
    // form does not ask, is never sent a column it does not have.
    ...(prepay != null ? { prepay_months: prepay } : {}),
    // realtor→realtor referral provenance (db/referrals.sql). Facts + document read SUMMARY only.
    referral_meta: app.referral ? {
      id: app.referral.id, fromName: app.referral.fromName, fromBrokerage: app.referral.fromBrokerage, approvedAt: app.referral.approvedAt,
      note: app.referral.note, factsSource: app.referral.factsSource, verification: app.referral.verification || null,
    } : null,
  };
}

// Columns added by later migrations. If the DB doesn't have them yet, the bridge retries the
// write without them so the tenant/mirror path never breaks on an un-run migration.
export const OPTIONAL_COLUMNS = ['profile_updated_at', 'profile_revision', 'employment_type', 'business_name', 'net_income', 'net_income_source', 'referral_meta', 'age_confirmed', 'prepay_months'];

// The age of majority answer as read from a row. True only when the row says so explicitly: the
// age_confirmed column is true, or the column is absent from the row (db/age-confirmed.sql not
// run) and the old scorecard key is true. Null means unknown, and unknown is not confirmed: a
// null column, an absent column with no scorecard answer, and any false all read false, so the
// applicant confirms it again on their next visit (lib/applyAge.js). The date is never stored.
export function ageConfirmedOf(row) {
  const a = row || {};
  if ('age_confirmed' in a) return a.age_confirmed === true;
  return !!(a.scorecard && typeof a.scorecard === 'object' && a.scorecard.ageConfirmed === true);
}
