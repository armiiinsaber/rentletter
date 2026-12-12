// lib/reportSnapshot.js  PURE. The frozen landlord report.
//   buildSnapshot({ listing, applicants, profile, now }) -> payload
//     listing: address, rent, bedrooms with the dens, and when db/030 has run the availability,
//     the square footage and the parking (unitFacts); the five criteria as set; realtor: name, brokerage, phone,
//     email, logo url, the signature line; applicants (active only, scoreExact order) with rank,
//     first and last name, Fit score and label, the four numbers, landlord reference on file,
//     confirmations (dates and the realtor's name), the reason line, the fact sentence and the
//     credit row (lib/creditShared.js: the label and plain facts, or "No credit report shared");
//     counts; generatedAt. linkId rides along for the realtor's side and is stripped before the page.
//   forLandlordPage(payload) -> the same without linkId, and without the kind of income an older
//     snapshot froze in a party's income line.
//   confirmedSummary(confirmations, province) -> "Confirmed by Sarah: employer, previous landlord · Sep 2"
//   answerLine(answer) -> "wants to meet" | "not for me"
//   shortDate(iso, province) -> "Sep 5"
// Every date here reads on the listing's own clock (lib/dates.js): the listing's province is its
// realtor's, frozen as realtor.province, and unknown reads as Ontario.
import { compareFit, fitReason, parseYears, capOf } from './fitScore.js';
import { prepayLine, PREPAY_LABEL } from './profilePersonal.js';
import { isWithdrawn, isSetAside } from './listingApplicantsVocabulary.js';
import { signingName } from './reportSignature.js';
import { formatUnit, formatSqft } from './unitType.js';
import { parkingLabel, availabilityLabel, todayIso, LISTING_TIME_ZONE } from './unitRules.js';
import { notShared } from './referredCopy.js';
import { reportSentence } from './reportSentence.js';
import { displayAddress, displayLabel } from './listingAddress.js';
import { creditLines } from './creditShared.js';
import { landlordPartyFacts, landlordFacts } from './parties.js';
import { referenceCount } from './referredCopy.js';
import { formatListingDate, SHORT_DATE } from './dates.js';
import { snapshotCheck } from './verification/questions.js';

export const SNAPSHOT_VERSION = 1;
export const SNAPSHOT_DAYS = 90;

export function confirmedSummary(confirmations, province = null) {
  const c = confirmations && typeof confirmations === 'object' ? confirmations : {};
  const LABELS = [['id', 'ID'], ['employer', 'employer'], ['landlord', 'previous landlord'], ['landlord_reference', 'previous landlord (by email)'], ['reference', 'a reference']];
  const present = LABELS.filter(([k]) => c[k] && typeof c[k] === 'object');
  if (!present.length) return null;
  const by = present.map(([k]) => (k === 'landlord_reference' ? null : c[k].by)).find(Boolean) || present.map(([k]) => c[k].by).find((b) => b && b !== 'reference') || 'the realtor';
  const latest = present.map(([k]) => c[k].at).filter(Boolean).sort().pop();
  const when = latest ? formatListingDate(latest, province, SHORT_DATE) || null : null;
  return `Confirmed by ${by}: ${present.map(([, l]) => l).join(', ')}${when ? ` · ${when}` : ''}`;
}

// One line under the footer, on the page and the PDF. Nothing more.
export const FIT_LINE = 'Fit out of 5, over what was assessed: ability to pay this rent now, how far each fact is confirmed, and what a previous landlord reported. What is missing is left out, never counted against.';

// The math under the four numbers: one row per rule in force, from the criteria Fit computed
// (lib/fitScore.js). The rent share cap is always in force (40 when unset). No income floor exists.
export function criteriaRows(fit, listing, confirmations, who) {
  if (!fit || fit.score == null) return [];
  const l = listing || {};
  const list = Array.isArray(fit.criteria) ? fit.criteria : [];
  const find = (key) => list.find((c) => c && c.key === key) || null;
  const rows = [];
  const share = find('pref_rent_to_income_max_pct');
  const cap = share && share.rule != null ? share.rule : capOf(l);
  const ratio = share && share.value != null ? share.value : fit.ratio;
  if (ratio != null) rows.push({ key: 'rentShare', status: share ? share.status : (ratio <= cap ? 'met' : 'missed'), text: `Rent share ${Math.round(ratio)}% · your max ${cap}%` });
  const ref = find('pref_requires_landlord_reference');
  if (ref) rows.push({ key: 'landlordReference', status: ref.status, text: `Landlord reference · ${ref.status === 'met' ? 'on file' : 'not on file'}` });
  const emp = find('pref_requires_employer_verification');
  if (emp) {
    const confirmed = emp.how === 'confirmed' || (emp.how == null && fit.evidence && fit.evidence.employerConfirmed);
    const by = confirmations && confirmations.employer && confirmations.employer.by ? confirmations.employer.by : who;
    rows.push({ key: 'employer', status: emp.status, text: `Employer · ${confirmed ? `confirmed by ${by}` : emp.status === 'met' ? 'matched on documents' : 'not confirmed'}` });
  }
  return rows;
}

// The footer's criteria line: the rules in force, a null cap reading 40.
export function criteriaLine(l) {
  return [
    `max ${capOf(l)}% rent share`,
    l?.pref_requires_landlord_reference ? 'landlord reference' : null,
    l?.pref_requires_employer_verification ? 'employer verification' : null,
  ].filter(Boolean).join(' · ');
}

const splitName = (full) => { const w = String(full || '').trim().split(/\s+/).filter(Boolean); return { firstName: w[0] || 'Applicant', lastName: w.slice(1).join(' ') }; };
// The realtor's own confirmations read "You" on the dashboard; the landlord sees the realtor's name.
// The realtor's own confirmations read "You" on the dashboard, and an emailed reference answer is
// recorded by 'reference'; the landlord sees the realtor's display name for both, so one page
// never shows two names for one realtor.
const pickConf = (c, who) => { const out = {}; for (const k of ['id', 'employer', 'landlord', 'landlord_reference', 'reference']) if (c && c[k] && typeof c[k] === 'object') out[k] = { at: c[k].at || null, by: c[k].by === 'You' || c[k].by === 'reference' || !c[k].by ? who : c[k].by }; return out; };

// About me in another language (lib/listingReportData.js attachTenantWords): the English version
// the tenant approved (english) and the name of the language they wrote in (language), frozen with
// the report beside their own words; an English version they did not approve has no text there,
// so none is frozen. Words written in English carry neither, exactly as before, and so does a
// report frozen before this: the page and the PDF then show the original alone.
// The offer to prepay rent is one line, the application's answer first (applications.prepay_months,
// db/030): the months the applicant chose on this application. Where the application holds no
// answer (null), the offer on the tenant's profile fills in, when the tenant shares it for a
// landlord report. Where the applicant chose None (0), nothing shows: the profile never fills in. The
// words are the same either way, and always the tenant's own offer. A referred copy never carries
// the answer given to another realtor's listing (lib/referredCopy.js).
function tenantWords(w0, app) {
  const own = app && !notShared(app, 'prepay_months') ? app.prepay_months : null;
  const applied = prepayLine(own);
  const declined = own != null && own !== '' && Number(own) === 0;
  if (!w0 && !applied) return null;
  const w = w0 || {};
  const about = w.about ? String(w.about).slice(0, 700) : null;
  const offer = applied || (declined ? null : prepayLine(w.prepayMonths));
  const e = about && w.aboutEnglish ? w.aboutEnglish : null;
  const english = e && e.text ? String(e.text).slice(0, 900) : null;
  const language = e && e.language ? String(e.language).slice(0, 40) : null;
  return about || offer ? { about, ...(english ? { english } : {}), ...(language ? { language } : {}), offer, offerLabel: offer ? PREPAY_LABEL : null } : null;
}

export function buildSnapshot({ listing, applicants, profile, now = new Date() } = {}) {
  const l = listing || {};
  // A second application from the same person (lib/duplicates.js duplicateOf) is folded: the landlord sees one row.
  const active = (applicants || []).filter((a) => a && !isWithdrawn(a) && !isSetAside(a) && !a.duplicateOf).sort(compareFit);
  const p0 = profile || {};
  const who = signingName(p0, 'Your realtor');
  // The listing's province is its realtor's: the same value frozen below as realtor.province, which
  // the page and the PDF read their dates in, so the frozen line and the live ones agree.
  const province = p0.province || null;
  const rows = active.map((a, i) => {
    const app = a.application || {};
    const fit = app.fit || null;
    const prevFit = i > 0 ? (active[i - 1].application || {}).fit || null : null;
    const years = parseYears(app.years_at_job);
    const ratio = fit && fit.ratio != null ? fit.ratio : (app.rent_to_income_ratio != null ? Number(app.rent_to_income_ratio) : null);
    const landlordReference = !!(app.prev_landlord_name && String(app.prev_landlord_name).trim());
    const { firstName, lastName } = splitName(app.full_name);
    return {
      rank: i + 1, firstName, lastName, name: `${firstName}${lastName ? ` ${lastName}` : ''}`,
      // Fit v2 (docs/fit-v2.md): the number, the label, the pillars assessed and the basis, frozen
      // with the report. A snapshot already sent keeps whatever it froze; nothing here recomputes.
      fit: fit ? { score: fit.score, label: fit.label, model: fit.model || null, assessed: fit.assessed ?? null, of: fit.of ?? null, notAssessed: Array.isArray(fit.notAssessed) ? fit.notAssessed : [], basis: fit.basis || null, incomplete: fit.incomplete ? fit.incomplete.line : null, pillars: Array.isArray(fit.pillars) ? fit.pillars.map((p) => ({ name: p.name, label: p.label, assessed: !!p.assessed, value: p.assessed ? p.value : null })) : [] } : null,
      jobTitle: app.job_title || null, employer: app.employer || null,
      // The primary's income alone (docs/fit-v2.md): a co applicant or guarantor has their own line under parties. incomeJoint stays in the shape, always false.
      numbers: { annualIncome: fit && fit.incomeUsed ? fit.incomeUsed : (Number(app.annual_income) || null), incomeJoint: false, rentSharePct: ratio, yearsAtJob: years || null, references: referenceCount(app) }, // null on a referred copy whose references were not shared: unknown, never 0
      landlordReference,
      confirmations: pickConf(a.confirmations, who),
      confirmedLine: confirmedSummary(pickConf(a.confirmations, who), province),
      criteria: criteriaRows(fit, l, pickConf(a.confirmations, who), who),
      reason: i > 0 ? fitReason(fit, prevFit) : null,
      sentence: reportSentence({ jobTitle: app.job_title, employer: app.employer, yearsAtJob: years, rentSharePct: ratio, landlordReference }),
      credit: creditLines(a.docVerifications),
      // The people on the application (lib/parties.js): role, standing and plain facts. The amount
      // of income shown, never scored, and never its kind: landlordPartyFacts leaves the kind out,
      // and no other field of a party is copied here. No email, no token.
      parties: (Array.isArray(a.parties) ? a.parties : []).map((p) => ({ role: p.role, roleLabel: p.roleLabel, name: p.name, status: p.status, statusLabel: p.statusLabel, facts: landlordPartyFacts(p, a.confirmations) })),
      // What the tenant chose to say (lib/listingReportData.js attachTenantWords): their own
      // words and their own offer to prepay rent. Shown, never scored; never a photo. Null when
      // the tenant added neither, shares no profile with this realtor, or switched it off.
      tenant: tenantWords(a.tenantWords, app),
      // What a finished Rentletter check found (lib/verification/questions.js snapshotCheck): the
      // plain facts and the day it finished, frozen here exactly as they are at this send. Null
      // with no finished check. Never an amount of income, its kind or a document.
      rentletter: snapshotCheck(a.rentletter && a.rentletter.check),
      linkId: a.linkId || null,
    };
  });
  const p = profile || {};
  const name = signingName(p, 'Your realtor');
  const brokerage = String(p.brokerage || '').slice(0, 120) || null;
  const phone = String(p.phone || '').slice(0, 40) || null;
  return {
    version: SNAPSHOT_VERSION,
    generatedAt: new Date(now).toISOString(),
    listing: {
      address: displayAddress(l) || null, name: displayLabel(l) || null, rent: l.monthly_rent != null ? Number(l.monthly_rent) : null, bedrooms: l.bedrooms || null, bedroomsLabel: formatUnit(l.bedrooms, l.dens) || null,
      // db/030: when the unit is available (as of the day the report is made, in Toronto), its square
      // footage and its parking, as short facts beside the rent and the bedrooms. A listing read
      // before db/030 has none of them, and a report frozen before this has no such key.
      ...('dens' in l ? { unitFacts: [availabilityLabel(l, todayIso(now, LISTING_TIME_ZONE)) || null, formatSqft(l.square_feet) || null, parkingLabel(l.parking_included, l.parking_details)].filter(Boolean) } : {}),
      // The realtor's short description, for the pasted text (lib/reportText.js). Only when there is one.
      ...('dens' in l && String(l.description || '').trim() ? { description: String(l.description).trim().slice(0, 300) } : {}),
      criteria: { maxRentSharePct: capOf(l), landlordReference: !!l.pref_requires_landlord_reference, employerVerification: !!l.pref_requires_employer_verification },
      criteriaLine: criteriaLine(l),
      fitLine: FIT_LINE,
      landlordName: l.landlord_name || null,
    },
    realtor: { name, brokerage, phone, email: p.email || null, logoUrl: p.logo_url || null, signature: [name, brokerage, phone].filter(Boolean).join(' · '), province: p.province || null, brandColor: p.brand_color || null, brandPalette: p.brand_palette && typeof p.brand_palette === 'object' ? p.brand_palette : null, brandFonts: p.brand_fonts && typeof p.brand_fonts === 'object' ? p.brand_fonts : null },
    applicants: rows,
    counts: { applicants: rows.length, verified: rows.filter((r) => r.fit && r.fit.label === 'verified').length },
  };
}

// The page's copy of the payload: the realtor side mapping (linkId) never reaches the landlord,
// and neither does the kind of income. A report frozen before the kind was left out still holds
// it in a party's income line; the stored payload is not changed, the copy the page receives has
// the line without it (lib/parties.js landlordFacts).
export function forLandlordPage(payload) {
  if (!payload) return null;
  return { ...payload, applicants: (payload.applicants || []).map(({ linkId, ...rest }) => (Array.isArray(rest.parties) ? { ...rest, parties: rest.parties.map((p) => (p && Array.isArray(p.facts) ? { ...p, facts: landlordFacts(p.facts) } : p)) } : rest)) };
}

export const answerLine = (answer) => (answer === 'meet' ? 'wants to meet' : answer === 'pass' ? 'not for me' : null);
export const shortDate = (iso, province = null) => (iso ? formatListingDate(iso, province, SHORT_DATE) : '');

// The one line under Landlord for the latest snapshot: when it went, how often it was opened, how
// many said they want to meet. The day it went reads on the listing's clock: province is the
// listing's, and without one it reads as Ontario.
// As pills (components/ui.js StatusPills) on the listing page; sentLine is the same facts as text.
export function sentPills(meta, province = null) {
  if (!meta || !meta.sentAt) return null;
  const answers = meta.answers && typeof meta.answers === 'object' ? Object.values(meta.answers) : [];
  const meets = answers.filter((a) => a && a.answer === 'meet').length;
  const opened = Number(meta.openedCount) || 0;
  return [`Sent ${shortDate(meta.sentAt, province)}`, `opened ${opened} time${opened === 1 ? '' : 's'}`, `${meets} ${meets === 1 ? 'wants' : 'want'} to meet`];
}
export function sentLine(meta, province = null) {
  const p = sentPills(meta, province);
  return p ? p.join(' · ') : null;
}
// The longer form, with the landlord's name and the answer count.
export function snapshotLine(meta, province = null) {
  if (!meta || !meta.sentAt) return null;
  const answers = meta.answers && typeof meta.answers === 'object' ? Object.keys(meta.answers).length : 0;
  const opened = Number(meta.openedCount) || 0;
  return `Sent to ${meta.sentToName || 'the landlord'} · ${shortDate(meta.sentAt, province)} · opened ${opened} time${opened === 1 ? '' : 's'} · ${answers} answer${answers === 1 ? '' : 's'}`;
}
