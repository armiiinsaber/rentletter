// lib/sourceCheck/subjects.js  Who a source check may look up, decided before anything is
// searched. Pure: no database, no network.
//
// Only two subjects exist: the employer and the previous landlord the tenant named. The tenant
// is never one. What is decided here, from the application alone:
//   the employer   researched by its name, with the role and the listing's area as context.
//                  Not researched when no employer was named, or when the name is the
//                  applicant's own (a person working under their own name): looking that up
//                  would be looking up the tenant.
//   the landlord   researched only when the name reads as a business (a company word in it).
//                  A private individual is never searched for: the name is not sent anywhere,
//                  and the one line kept is "Private landlord, not researched".
// The applicant's name is used here to make that one comparison and never leaves this file.
import { NOT_RESEARCHED } from './words.js';

const clean = (value, max = 120) => String(value == null ? '' : value).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// A word that makes a name a business, as a word of its own.
const BUSINESS = /\b(inc|incorporated|ltd|limited|corp|corporation|company|llc|llp|lp|properties|property|management|mgmt|realty|real estate|rentals?|housing|homes|apartments?|residences?|residential|developments?|holdings|group|investments?|capital|reit|trust|partners|associates|enterprises|services|cooperative|co op|society|foundation|association|university|college|brokerage|towers?|suites|living|communities)\b/i;
export const looksLikeBusiness = (name) => BUSINESS.test(clean(name).replace(/[.,]/g, ' ').replace(/-/g, ' '));

const words = (text) => clean(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 2);
// Whether an employer's name is the applicant's own: it holds their last name as a word and
// either their first name too, or they said they work for themselves.
export function isApplicantsOwnName(employerName, applicantName, employmentType = '') {
  const mine = words(applicantName); const theirs = new Set(words(employerName));
  if (mine.length < 2 || !theirs.size) return false;
  const first = mine[0]; const last = mine[mine.length - 1];
  if (!theirs.has(last)) return false;
  return theirs.has(first) || /self/i.test(String(employmentType || ''));
}

// A phone number as ten digits (North America, with or without the leading 1), or ''. An
// extension is left off: a business's public line is what is compared.
export function phoneDigits(value) {
  const text = String(value == null ? '' : value).replace(/\b(?:x|ext\.?)\s*\d{1,6}\s*$/i, '');
  let d = text.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  if (d.length !== 10 || /^[01]/.test(d) || /^[01]/.test(d.slice(3)) || /^(900|976)/.test(d)) return '';
  return d;
}
export const phoneWords = (digits) => (digits && digits.length === 10 ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : '');
// The first phone number in a line the tenant typed ("ruth@mail.ca, 416-555-0188"), or ''.
export function phoneIn(contact) {
  const m = /(\+?\d[\d\s().-]{6,}\d)/.exec(String(contact || ''));
  return m ? phoneDigits(m[1]) : '';
}

// application: the row's own columns. listing: the listing applied to (for the area).
// -> { employer: { research, name, role, area, givenPhone, note? },
//      landlord: { research, name, address, givenPhone, note? } }
// note is the reason code (lib/sourceCheck/words.js NOT_RESEARCHED) when research is false.
export function subjectsOf(application, listing = null) {
  const a = application || {}; const l = listing || {};
  const area = clean([l.city, l.province].filter(Boolean).join(', ') || l.address || '', 160);
  const employerName = clean(a.employer || a.business_name);
  const employer = { research: false, name: employerName, role: clean(a.job_title, 80), area, givenPhone: '' };
  if (!employerName) employer.note = 'no_employer';
  else if (isApplicantsOwnName(employerName, a.full_name, a.employment_type)) employer.note = 'own_name';
  else employer.research = true;

  const landlordName = clean(a.prev_landlord_name);
  const landlord = { research: false, name: landlordName, address: clean(a.prev_address, 200), givenPhone: phoneIn(a.prev_landlord_contact) };
  if (!landlordName) landlord.note = 'no_landlord';
  else if (!looksLikeBusiness(landlordName) || isApplicantsOwnName(landlordName, a.full_name)) landlord.note = 'private_landlord';
  else landlord.research = true;
  return { employer, landlord };
}

// The lines kept for a subject that was not researched: one each, and nothing else.
export function notResearchedFindings(subjects) {
  const out = [];
  for (const party of ['employer', 'landlord']) {
    const s = subjects && subjects[party];
    if (s && !s.research && NOT_RESEARCHED[s.note]) out.push({ party, kind: 'not_researched', confidence: null, statement: NOT_RESEARCHED[s.note], url: null, host: null, phone: null });
  }
  return out;
}
