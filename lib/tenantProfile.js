// lib/tenantProfile.js
// ISOMORPHIC (no fs, no env). The tenant profile is the application record itself — the
// KV app:{RL} document generate.js writes. This module is the single place that knows how
// to go between that stored shape and the flat FORM shape the apply page edits:
//
//   formFromApplication(app)           stored record  → flat form (prefill / edit)
//   buildApplicationFromForm(app, f)   flat form      → stored record (update), keeping
//                                      identity fields (RL number, ownerToken, createdAt,
//                                      apartment/listing facts, revoked state) untouched, and
//                                      the age answers exactly as stored (storedAge below)
//
// Used by: /my-application (view + edit), /apply/[token] (prefill from a saved profile),
// /api/application/manage (update). Form keys are the exact keys generate.js expects —
// never rename them.

// Same application schema the homepage form + generate.js use. Do not rename keys.
export const EMPTY_FORM = {
  email: '',
  apartmentAddress: '', apartmentDescription: '',
  fullName: '', age: '', dateOfBirth: '', phone: '', ageConfirmed: false, // age and dateOfBirth are form only, never stored
  // The tenant profile asks for the name in two parts (db/030-listing-feedback.sql). They live in
  // the profile's facts beside fullName, which withName below rebuilds from them on every save, so
  // the three never disagree. An application asks for the same two (the apply form) and keeps them
  // beside its full name, which stays first name, one space, last name (nameFromForm below).
  firstName: '', lastName: '',
  jobTitle: '', employer: '', yearsAtJob: '', annualIncome: '',
  // annualIncome is GROSS (before tax). employmentType: '' | full-time | part-time | contract |
  // self-employed. businessName only when self-employed. netIncome = after-tax figure;
  // netIncomeSource 'estimated' (lib/taxEstimate) or 'stated' (tenant overwrote it).
  employmentType: '', businessName: '', netIncome: '', netIncomeSource: 'estimated',
  previousAddress: '', yearsAtPrevious: '', previousLandlordName: '', previousLandlordContact: '',
  currentRent: '',
  moveInDate: '',
  // The months of rent the applicant offers to pay upfront: '' for no answer, '0' for None (an
  // explicit no), or 1 to 12 (the form offers PREPAY_CHOICES). Their own answer on this application: never required, never read by Fit,
  // and never kept in a profile's facts (the profile's own offer is lib/profilePersonal.js).
  prepayMonths: '',
  numberOfOccupants: '1', smoker: 'no',
  hasCoApplicant: false,
  coApplicantName: '', coApplicantAge: '', coApplicantEmployer: '', coApplicantJobTitle: '',
  // The co tenant's name in two parts, beside coApplicantName, which is rebuilt from them.
  coApplicantFirstName: '', coApplicantLastName: '',
  coApplicantIncome: '', coApplicantRelationship: '',
  pets: '',
  reference1Name: '', reference1Relationship: '', reference1Contact: '',
  reference2Name: '', reference2Relationship: '', reference2Contact: '',
  // ── Tenancy Profile: structured capture (UI-side). generate.js whitelists its stored
  // record, so these DO NOT persist as-is — each is serialized into one of the whitelisted
  // keys above before submit (contact → previousLandlordContact, tenure → yearsAtPrevious,
  // pet details → pets). rentalStatus is a UI controller (drives which fields show). ──
  rentalStatus: 'current', // 'current' | 'previous' | 'none'
  prevLandlordEmail: '', prevLandlordPhone: '',
  tenureYears: '', tenureMonths: '',
  hasPets: false, petType: 'cat', petCount: '1', petSize: '', petSpayedNeutered: false, petTrained: false, petNotes: '',
};

// ── The name in two parts ───────────────────────────────────────────────────────────────
// A full name split at its last space: everything before it is the first name, the last word the
// last name, and a name of one word is the first name whole. Runs of spaces count as one. This is
// the split db/030 makes in SQL, word for word.
const tidyName = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
export function splitFullName(full) {
  const t = tidyName(full);
  const at = t.lastIndexOf(' ');
  return at < 0 ? { firstName: t, lastName: '' } : { firstName: t.slice(0, at), lastName: t.slice(at + 1) };
}
// "First Last" from the two parts; either may be empty.
export const joinName = (first, last) => [tidyName(first), tidyName(last)].filter(Boolean).join(' ');
// The longest each part may be. Together with the space between them they fit the 120 characters a
// full name has always been cut to.
export const NAME_MAX = Object.freeze({ first: 60, last: 59, full: 120 });
const clipName = (v, max) => tidyName(v).slice(0, max).trim();
// THE NAME A FORM SENT, for a record that keeps it (an application, a co applicant, a guarantor, a
// co tenant): the two parts as typed, tidied and cut to NAME_MAX, and the full name built from
// them as first name, one space, last name. Any letters pass: an accent, an apostrophe, a hyphen
// and a last name of several words are kept as typed.
//   parts: false   the form sent neither part (a page from before the two fields, a route called
//                  with the one name): the full name is the one it sent, untouched, and no part is
//                  stored.
//   kept           the full name the record already holds. When the two parts make that same name
//                  it is kept exactly as stored, so a save never rewrites a stored name.
// first, last and full name the form's own keys: firstName, lastName and fullName unless named.
export function nameFromForm(form, { first = 'firstName', last = 'lastName', full = 'fullName', kept = null } = {}) {
  const f = form && typeof form === 'object' ? form : {};
  const firstName = clipName(f[first], NAME_MAX.first); const lastName = clipName(f[last], NAME_MAX.last);
  if (!firstName && !lastName) return { fullName: f[full] == null ? '' : f[full], firstName: '', lastName: '', parts: false };
  const joined = joinName(firstName, lastName);
  return { fullName: kept != null && tidyName(kept) === joined ? kept : joined, firstName, lastName, parts: true };
}
// A form opened on a record: the two parts as stored, or, for a record that holds only a full
// name, that name split at its last space. Nothing is stored by this; the split is saved when the
// person saves the form.
export function namePartsOf(stored) {
  const r = stored && typeof stored === 'object' ? stored : {};
  const firstName = tidyName(r.firstName); const lastName = tidyName(r.lastName);
  return firstName || lastName ? { firstName, lastName } : splitFullName(r.fullName);
}
// What is wrong with the two parts a form is about to send, by field, or {} when both are there.
export function namePartErrors(form, { first = 'firstName', last = 'lastName', firstLine = 'First name is required.', lastLine = 'Last name is required.' } = {}) {
  const f = form || {}; const e = {};
  if (!tidyName(f[first])) e[first] = firstLine;
  if (!tidyName(f[last])) e[last] = lastLine;
  return e;
}
// THE ONE PLACE the three are kept in step. Facts that carry a first or a last name (the profile's
// own form) get their full name rebuilt from the two; facts that carry neither (an application's
// answers, a profile from before db/030) get the two split from the full name, which stays as it
// was typed. Everything else in the facts is untouched. Called on every profile save and read
// (lib/tenantProfileStore.js saveProfile, cleanFacts, clientProfile).
// before: the facts the profile held until now, when a save is being judged. A save that sends the
// two parts as they were and a full name that is new (a page opened before the two fields existed
// sends the parts back unread) changed the full name, so the parts are split from it; any other
// save is read as above.
export function withName(facts, before = null) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return facts;
  const first = tidyName(facts.firstName); const last = tidyName(facts.lastName);
  if (before && typeof before === 'object' && (first || last)) {
    const was = withName(before);
    const full = tidyName(facts.fullName);
    if (first === was.firstName && last === was.lastName && full && full !== tidyName(was.fullName)) return { ...facts, ...splitFullName(full) };
  }
  if (first || last) return { ...facts, firstName: first, lastName: last, fullName: joinName(first, last) };
  return { ...facts, ...splitFullName(facts.fullName) };
}

// ── The offer to pay rent upfront, on an application ─────────────────────────────────────
// The choices the apply form offers, the words it asks with, and the answer as stored: a whole
// number of months from 1 to 12, 0 for None (the applicant said no, so the offer on their profile
// never stands in for it), or null for no answer. The words beside it and the line a realtor and
// a landlord read are the profile offer's own (lib/profilePersonal.js PREPAY_NOTE, prepayLine).
export const PREPAY_QUESTION = 'Months of rent you can pay upfront';
export const PREPAY_CHOICES = Object.freeze([1, 2, 3, 4, 5, 6, 12]);
export function applicationPrepay(raw) {
  if (raw === '' || raw == null || raw === false) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 12 ? n : null;
}

// ── Pets: structured answers ⇄ the stored free-text `pets` string ───────────────────────
export const PET_SIZE_LABELS = { small: 'small (under 25 lb)', medium: 'medium (25 to 60 lb)', large: 'large (60+ lb)' };
export function serializePets(f) {
  if (!f.hasPets) return '';
  const plural = f.petCount !== '1';
  const count = f.petCount === '3+' ? '3 or more' : f.petCount;
  const type = f.petType === 'catdog'
    ? (plural ? 'cats & dogs' : 'cat & dog')
    : `${{ cat: 'cat', dog: 'dog', other: 'pet' }[f.petType] || 'pet'}${plural ? 's' : ''}`;
  const traits = [
    f.petSize ? PET_SIZE_LABELS[f.petSize] : null,
    f.petSpayedNeutered ? 'spayed/neutered' : null,
    f.petTrained ? 'house-trained' : null,
  ].filter(Boolean).join(', ');
  const note = String(f.petNotes || '').trim();
  return `${count} ${type}${traits ? `, ${traits}` : ''}${note ? `. ${note}` : ''}`;
}
// Best-effort inverse of serializePets (we control the format). Anything we can't place
// lands in petNotes so nothing the tenant wrote is lost.
export function parsePets(str) {
  const s = String(str || '').trim();
  if (!s) return { hasPets: false, petType: 'cat', petCount: '1', petSize: '', petSpayedNeutered: false, petTrained: false, petNotes: '' };
  const out = { hasPets: true, petType: 'other', petCount: '1', petSize: '', petSpayedNeutered: false, petTrained: false, petNotes: '' };
  const m = s.match(/^(1|2|3 or more)\s+(cats? & dogs?|cat & dog|cats?|dogs?|pets?)(?:\s+ · \s+([^.]*))?(?:\.\s*(.*))?$/s);
  if (!m) { out.petNotes = s; return out; }
  out.petCount = m[1] === '3 or more' ? '3+' : m[1];
  const t = m[2];
  out.petType = /&/.test(t) ? 'catdog' : /^cat/.test(t) ? 'cat' : /^dog/.test(t) ? 'dog' : 'other';
  const traits = String(m[3] || '').split(',').map((x) => x.trim());
  for (const tr of traits) {
    const size = Object.keys(PET_SIZE_LABELS).find((k) => PET_SIZE_LABELS[k] === tr);
    if (size) out.petSize = size;
    else if (tr === 'spayed/neutered') out.petSpayedNeutered = true;
    else if (tr === 'house-trained') out.petTrained = true;
  }
  out.petNotes = String(m[4] || '').trim();
  return out;
}

// ── Helpers ─────────────────────────────────────────────────────────────────────────────
const s = (v) => (v === null || v === undefined ? '' : String(v));
// generate.js stores moveInDate as a display string ("March 1, 2026") — or 'as soon as
// possible'. Turn it back into yyyy-mm-dd for the date input; unparseable → ''.
export function isoFromStoredDate(v) {
  const str = s(v).trim();
  if (!str || /^as soon/i.test(str)) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function ageFromDob(dob) {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age;
}

// ── Stored record → flat form ───────────────────────────────────────────────────────────
export function formFromApplication(app) {
  const a = app || {};
  const t = a.tenant || {}, e = a.employment || {}, r = a.rental || {}, ap = a.apartment || {};
  const m = a.move || {}, h = a.household || {}, l = a.lifestyle || {}, co = a.coApplicant || null;
  const refs = Array.isArray(a.references) ? a.references : [];
  const f = { ...EMPTY_FORM };

  f.email = s(a.email);
  f.apartmentAddress = s(ap.address); f.apartmentDescription = s(ap.description);
  f.fullName = s(t.fullName); f.phone = s(t.phone);
  Object.assign(f, namePartsOf(t)); // the two parts as stored, or split from a name stored whole
  f.prepayMonths = applicationPrepay(a.offer && a.offer.prepayMonths) == null ? '' : String(applicationPrepay(a.offer.prepayMonths));
  f.ageConfirmed = t.ageConfirmed === true; // the date of birth is never read back
  f.jobTitle = s(e.jobTitle); f.employer = s(e.employer); f.yearsAtJob = s(e.yearsAtJob); f.annualIncome = s(e.annualIncome);
  f.employmentType = ['full-time', 'part-time', 'contract', 'self-employed'].includes(e.employmentType) ? e.employmentType : '';
  f.businessName = s(e.businessName); f.netIncome = s(e.netIncome); f.netIncomeSource = e.netIncomeSource === 'stated' ? 'stated' : 'estimated';

  f.previousAddress = s(r.previousAddress); f.yearsAtPrevious = s(r.yearsAtPrevious);
  f.previousLandlordName = s(r.previousLandlordName); f.previousLandlordContact = s(r.previousLandlordContact);
  f.currentRent = s(r.currentRent);
  f.rentalStatus = (f.previousAddress || f.previousLandlordName || f.yearsAtPrevious) ? 'current' : 'none';
  // contact was stored as "email · phone" (either may be absent)
  for (const part of f.previousLandlordContact.split(' · ').map((x) => x.trim()).filter(Boolean)) {
    if (/@/.test(part)) f.prevLandlordEmail = part; else if (/\d{3}/.test(part)) f.prevLandlordPhone = part;
  }
  const yrs = parseFloat(f.yearsAtPrevious);
  if (Number.isFinite(yrs) && yrs > 0) {
    const whole = Math.floor(yrs), months = Math.round((yrs - whole) * 12);
    f.tenureYears = String(Math.min(whole, 10));
    f.tenureMonths = months > 0 && months < 12 ? String(months) : '';
  }

  f.moveInDate = isoFromStoredDate(m.moveInDate);
  f.numberOfOccupants = s(h.numberOfOccupants) || '1'; // the count only: who they are was dropped (family status is a protected ground)
  f.smoker = ['no', 'yes', 'outdoor'].includes(h.smoker) ? h.smoker : 'no';

  if (co) {
    f.hasCoApplicant = true;
    f.coApplicantName = s(co.name); // age and relationship are never read back
    { const n = namePartsOf({ fullName: co.name, firstName: co.firstName, lastName: co.lastName }); f.coApplicantFirstName = n.firstName; f.coApplicantLastName = n.lastName; }
    f.coApplicantJobTitle = s(co.jobTitle); f.coApplicantEmployer = s(co.employer); f.coApplicantIncome = s(co.annualIncome);
  }
  f.pets = s(l.pets);
  Object.assign(f, parsePets(f.pets));
  if (refs[0]) { f.reference1Name = s(refs[0].name); f.reference1Relationship = s(refs[0].relationship); f.reference1Contact = s(refs[0].contact); }
  if (refs[1]) { f.reference2Name = s(refs[1].name); f.reference2Relationship = s(refs[1].relationship); f.reference2Contact = s(refs[1].contact); }
  return f;
}

// The facts a tenant may edit through `update` (everything they typed). Listing facts
// (apartment.*) and identity fields are NOT in this list and are never overwritten.
export const EDITABLE_FORM_KEYS = Object.keys(EMPTY_FORM).filter((k) => !['apartmentAddress', 'apartmentDescription'].includes(k));

// The age answers as stored: the age confirmation and the s. 4 answer (lib/applyAge.js). They are
// set only at submit, by the server's rule (pages/api/generate.js); an edit copies them exactly as
// the record holds them, whatever the form says, so an edit can never turn a not confirmed record
// into a yes, or add, change or drop the s. 4 answer. A key the record does not hold stays absent.
export function storedAge(existing) {
  const t = (existing && existing.tenant && typeof existing.tenant === 'object') ? existing.tenant : {};
  const out = {};
  if ('ageConfirmed' in t) out.ageConfirmed = t.ageConfirmed;
  if ('withdrawnFromParentalControl' in t) out.withdrawnFromParentalControl = t.withdrawnFromParentalControl;
  return out;
}

// ── Flat form → stored record (mirrors generate.js's applicationData block exactly) ─────
// Returns a NEW record. Preserves: applicationNumber, createdAt, ownerToken, revoked(At),
// apartment, coverLetter. Recomputes: monthlyIncome, rentToIncomeRatio. scorecard is written null.
// Stamps: updatedAt, profileRevision. Throws Error(message) on invalid required input.
export function buildApplicationFromForm(existing, rawForm) {
  const f = { ...EMPTY_FORM };
  for (const k of EDITABLE_FORM_KEYS) if (rawForm && rawForm[k] !== undefined) f[k] = rawForm[k];
  const str = (v, max = 500) => { const x = s(v).trim(); return x ? x.slice(0, max) : null; };
  const int = (v) => { const n = parseInt(String(v).replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : null; };

  // The name: the two parts the form sent beside the full name they make. A stored name the parts
  // still spell is kept exactly as it was (nameFromForm above).
  const name = nameFromForm(f, { kept: existing && existing.tenant ? existing.tenant.fullName : null });
  const fullName = str(name.fullName, NAME_MAX.full), jobTitle = str(f.jobTitle, 120), employer = str(f.employer, 160);
  const coName = nameFromForm(f, { first: 'coApplicantFirstName', last: 'coApplicantLastName', full: 'coApplicantName', kept: existing && existing.coApplicant ? existing.coApplicant.name : null });
  const annualIncomeNum = int(f.annualIncome) || 0;
  if (!fullName || !jobTitle || !employer || !annualIncomeNum) throw new Error('Full name, job title, employer and annual income are required.');
  const email = str(f.email, 200);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('A valid email is required.');

  const monthlyIncome = Math.round(annualIncomeNum / 12);
  const ap = existing?.apartment || {};
  const estimatedRent = int(ap.estimatedRent) || null; // the rent the application arrived under (pages/api/generate.js), never parsed from text
  const rentToIncomeRatio = estimatedRent && monthlyIncome ? Math.round((estimatedRent / monthlyIncome) * 100) : null;

  const hasCo = !!f.hasCoApplicant;
  const coIncome = hasCo ? (int(f.coApplicantIncome) || 0) : 0;
  const householdAnnualIncome = annualIncomeNum + coIncome;
  const householdMonthlyIncome = Math.round(householdAnnualIncome / 12);
  const householdRentToIncomeRatio = estimatedRent && householdMonthlyIncome ? Math.round((estimatedRent / householdMonthlyIncome) * 100) : null;

  const rentalNone = f.rentalStatus === 'none';
  const previousAddress = rentalNone ? null : str(f.previousAddress, 200);
  const yearsAtPrevious = rentalNone ? null : str(f.yearsAtPrevious, 10);
  const previousLandlordName = rentalNone ? null : str(f.previousLandlordName, 120);
  const previousLandlordContact = rentalNone ? null : str(f.previousLandlordContact, 200);
  const references = [
    ...(str(f.reference1Name, 120) ? [{ name: str(f.reference1Name, 120), relationship: str(f.reference1Relationship, 120), contact: str(f.reference1Contact, 160) }] : []),
    ...(str(f.reference2Name, 120) ? [{ name: str(f.reference2Name, 120), relationship: str(f.reference2Relationship, 120), contact: str(f.reference2Contact, 160) }] : []),
  ];
  const moveInDate = /^\d{4}-\d{2}-\d{2}$/.test(s(f.moveInDate))
    ? new Date(`${f.moveInDate}T00:00:00`).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })
    : (existing?.move?.moveInDate || 'as soon as possible');

  // The scorecard is no longer computed (Fit is the number); the key is written null.
  void householdAnnualIncome; void householdRentToIncomeRatio;
  const scorecard = null;

  const next = {
    ...existing,
    email,
    // The age answers exactly as stored (storedAge above): never read from the form. The s. 4
    // answer is never shown to a realtor.
    tenant: { fullName, ...storedAge(existing), phone: str(f.phone, 40) },
    employment: {
      jobTitle, employer, yearsAtJob: str(f.yearsAtJob, 10), annualIncome: annualIncomeNum, monthlyIncome,
      employmentType: ['full-time', 'part-time', 'contract', 'self-employed'].includes(f.employmentType) ? f.employmentType : null,
      businessName: f.employmentType === 'self-employed' ? str(f.businessName, 160) : null,
      netIncome: int(f.netIncome) || null,
      netIncomeSource: f.netIncomeSource === 'stated' ? 'stated' : 'estimated',
    },
    rental: { previousAddress, yearsAtPrevious, previousLandlordName, previousLandlordContact, currentRent: rentalNone ? null : int(f.currentRent) },
    apartment: { ...ap, estimatedRent: estimatedRent ?? ap.estimatedRent ?? null, rentToIncomeRatio },
    move: { moveInDate, reasonForMoving: null }, // reason removed from every form, written null
    // The applicant's own offer to pay rent upfront (db/030): the months, or null for none.
    offer: { prepayMonths: applicationPrepay(f.prepayMonths) },
    household: {
      numberOfOccupants: str(f.numberOfOccupants, 4) || '1',
      smoker: ['no', 'yes', 'outdoor'].includes(f.smoker) ? f.smoker : 'no',
      evParkingNeeded: null, // removed from every form, written null
    },
    coApplicant: hasCo ? {
      name: str(coName.fullName, NAME_MAX.full), ...(coName.parts ? { firstName: coName.firstName, lastName: coName.lastName } : {}), age: null, relationship: null, // never written: a protected ground and a family status proxy
      jobTitle: str(f.coApplicantJobTitle, 120), employer: str(f.coApplicantEmployer, 160), annualIncome: int(f.coApplicantIncome),
    } : null,
    lifestyle: { personality: null, pets: str(f.hasPets ? serializePets(f) : '', 300) },
    vehicle: null, // removed from every form, written null
    references,
    disclosures: null, // removed from every form, written null
    scorecard,
    updatedAt: new Date().toISOString(),
    profileRevision: (Number(existing?.profileRevision) || 0) + 1,
  };
  // The name's two parts, beside the full name they make, when the form sent them.
  if (name.parts) next.tenant = { ...next.tenant, firstName: name.firstName, lastName: name.lastName };
  return next;
}

// What the tenant-side `view` returns — everything they wrote, never ownerToken, never the
// realtor-only scorecard or cover letter.
export function publicProfile(app) {
  const a = app || {};
  return {
    email: a.email || null,
    tenant: a.tenant || {},
    employment: a.employment || {},
    rental: a.rental || {},
    apartment: a.apartment || {},
    move: a.move || {},
    offer: { prepayMonths: applicationPrepay(a.offer && a.offer.prepayMonths) },
    household: a.household || {},
    coApplicant: a.coApplicant || null,
    lifestyle: a.lifestyle || {},
    vehicle: null, // no longer collected or shown
    references: Array.isArray(a.references) ? a.references : [],
    disclosures: null, // no longer collected or shown
  };
}
