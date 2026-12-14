// lib/pipelinePrefill.js  PURE. The invited person's stored application → the apply form.
// Surviving fields only: nothing about occupants, household or any field the form no longer
// has is read from the row. The apartment fields stay blank: they come from the invite.
import { EMPTY_FORM, splitFullName } from './tenantProfile.js';
import { ageConfirmedOf } from './applicationMap.js';
import { notShared } from './referredCopy.js';

const s = (v) => (v == null ? '' : String(v));

export function rowToForm(row) {
  const a = row || {};
  const f = { ...EMPTY_FORM };
  f.email = s(a.email);
  f.fullName = s(a.full_name); f.phone = s(a.phone);
  // The applications row holds the one name: the form's two fields open on it split at its last
  // space, for the person to put right before they send (lib/tenantProfile.js splitFullName).
  Object.assign(f, splitFullName(f.fullName));
  // True only when the stored row says so explicitly (lib/applicationMap.js ageConfirmedOf); a
  // null or absent answer leaves the age step open. On a referred copy the answer was not shared.
  f.ageConfirmed = notShared(a, 'age_confirmed') ? false : ageConfirmedOf(a);
  f.jobTitle = s(a.job_title); f.employer = s(a.employer); f.yearsAtJob = s(a.years_at_job); f.annualIncome = s(a.annual_income);
  f.employmentType = ['full-time', 'part-time', 'contract', 'self-employed'].includes(a.employment_type) ? a.employment_type : '';
  f.businessName = s(a.business_name); f.netIncome = s(a.net_income); f.netIncomeSource = a.net_income_source === 'stated' ? 'stated' : 'estimated';
  f.previousAddress = s(a.prev_address); f.yearsAtPrevious = s(a.years_at_previous);
  f.previousLandlordName = s(a.prev_landlord_name); f.previousLandlordContact = s(a.prev_landlord_contact);
  f.currentRent = s(a.current_rent);
  f.rentalStatus = (f.previousAddress || f.previousLandlordName || f.yearsAtPrevious) ? 'current' : 'none';
  for (const part of f.previousLandlordContact.split(' · ').map((x) => x.trim()).filter(Boolean)) {
    if (/@/.test(part)) f.prevLandlordEmail = part; else if (/\d{3}/.test(part)) f.prevLandlordPhone = part;
  }
  const yrs = parseFloat(f.yearsAtPrevious);
  if (Number.isFinite(yrs) && yrs > 0) { const whole = Math.floor(yrs), months = Math.round((yrs - whole) * 12); f.tenureYears = String(Math.min(whole, 10)); f.tenureMonths = months > 0 && months < 12 ? String(months) : ''; }
  f.moveInDate = /^\d{4}-\d{2}-\d{2}$/.test(s(a.move_in_date)) ? s(a.move_in_date) : '';
  const co = a.co_applicant && typeof a.co_applicant === 'object' ? a.co_applicant : null;
  // Name, employer, job title and income only: age and relationship are never read back.
  if (co) { f.hasCoApplicant = true; f.coApplicantName = s(co.name); Object.assign(f, (({ firstName, lastName }) => ({ coApplicantFirstName: firstName, coApplicantLastName: lastName }))(co.firstName || co.lastName ? { firstName: s(co.firstName), lastName: s(co.lastName) } : splitFullName(co.name))); f.coApplicantJobTitle = s(co.jobTitle); f.coApplicantEmployer = s(co.employer); f.coApplicantIncome = s(co.annualIncome ?? co.annual_income); }
  f.pets = s(a.pets); f.hasPets = !!f.pets;
  const refs = Array.isArray(a.references) ? a.references : [];
  if (refs[0]) { f.reference1Name = s(refs[0].name); f.reference1Relationship = s(refs[0].relationship); f.reference1Contact = s(refs[0].contact); }
  if (refs[1]) { f.reference2Name = s(refs[1].name); f.reference2Relationship = s(refs[1].relationship); f.reference2Contact = s(refs[1].contact); }
  return f;
}

