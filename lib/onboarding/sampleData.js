// lib/onboarding/sampleData.js  The sample listing a new realtor account starts with: one
// listing and three applicants who tell a story. The first looks strongest on paper and ranks
// first, and the credit report they uploaded looks edited. The second ranks a little lower, with
// a clean credit report and a finished Rentletter check. The third is a weaker, honest
// application with gaps. The edit check never moves the ranking: the realtor sees it and decides.
// Synthetic from end to end: the people, the
// employers, the bureau, the street and the phone numbers (the 555 01 range, kept for fiction)
// are invented, and no applicant has an email address, so nothing can be sent to one.
// Pure: sampleListing and sampleApplicants return plain rows for lib/onboarding/sample.js to
// write, and sampleCheck the finished Rentletter check the second applicant shows.
//
// Nothing here asks or holds a date of birth, the kind of an income, or anything else the listing
// form may not screen on.
import { PARTIES, PHONE_SOURCES, CHECK_STATUS, answerRows, attemptsSummary, confirmedFacts } from '../verification/questions.js';
import { normalizeProvince } from '../provinces.js';
import { LEGACY_LISTING_STATUS, DECISION_STATUS, DECISION_PRIORITY } from '../application-state.js';

export const SAMPLE_TAG = 'Sample';
export const SAMPLE_LISTING_NAME = 'Sample listing';
const DAY = 86400000;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const money = (n) => `$${Number(n).toLocaleString('en-CA')}`;
const CITY = { ON: ['Toronto', 'ON', 'M5V 1A1'], BC: ['Vancouver', 'BC', 'V6B 1A1'] };
const cityOf = (province) => CITY[normalizeProvince(province)] || CITY.ON;

export function sampleListing(profile, now = Date.now()) {
  const [city] = cityOf(profile && profile.province);
  return {
    profile_id: profile.id, name: SAMPLE_LISTING_NAME, address: `12 Example Street, Unit 3, ${city}`, monthly_rent: 2400, bedrooms: '2',
    allows_pets: 'any', allows_smoking: 'no', parking_included: 'no', landlord_name: null, landlord_email: null,
    pref_rent_to_income_max_pct: 35, status: LEGACY_LISTING_STATUS.ACTIVE, invite_token: null, invite_url: null, is_sample: true,
    created_at: new Date(now).toISOString(),
  };
}

// The three people, in the order they rank. docs: the files made for each (lib/onboarding/sampleFiles.js).
const PEOPLE = [
  {
    key: 'strong', name: 'Jordan Sample', phone: '416 555 0142', employer: 'Sample Health Centre', jobTitle: 'Registered Nurse', years: '5', startDate: 'March 2021', annual: 96000,
    prevAddress: '48 Placeholder Avenue, Unit 9', yearsPrev: '4', prevLandlord: 'A. Example', prevContact: '416 555 0171', occupants: '2', pets: 'None',
    docs: ['letter', 'stub', 'creditEdited'], income: 'match', employerRow: 'match', applied: 3,
  },
  {
    key: 'middle', name: 'Casey Example', phone: '416 555 0156', employer: 'Example Analytics', jobTitle: 'Data Analyst', years: '2', startDate: 'June 2024', annual: 78000,
    prevAddress: '7 Sample Crescent', yearsPrev: '2', prevLandlord: 'B. Sample', prevContact: '416 555 0172', occupants: '1', pets: 'One cat',
    docs: ['letter', 'stub', 'credit'], income: 'match', employerRow: 'match', applied: 2,
  },
  {
    key: 'light', name: 'Riley Placeholder', phone: '416 555 0163', employer: 'Placeholder Cafe', jobTitle: 'Shift Supervisor', years: '0.5', startDate: 'June 2026', annual: 52000,
    prevAddress: '301 Example Road', yearsPrev: '1', prevLandlord: '', prevContact: '', occupants: '1', pets: 'None',
    docs: ['stub'], income: 'not_found', employerRow: 'not_found', applied: 1,
  },
];
export const SAMPLE_KEYS = Object.freeze(PEOPLE.map((p) => p.key));
const EDITED_SCORE = 781;

// The document report of one person, in the shape lib/documentAuthority.js produces and
// listing_applicants.doc_verifications.active holds.
function report(p, at) {
  const stubGross = Math.round((p.annual / 24) * 100) / 100;
  const docs = {
    letter: { filename: 'employment-letter.pdf', documentType: 'employment letter', extracted: { applicantName: p.name, employer: p.employer, employmentType: 'Full time, permanent', jobTitle: p.jobTitle, startDate: p.startDate, annualSalaryPrinted: p.annual, documentDate: day(at - 6 * DAY) }, notes: 'Sample document.' },
    stub: { filename: 'pay-stub.pdf', documentType: 'pay stub', extracted: { applicantName: p.name, employer: p.employer, periodStart: day(at - 20 * DAY), periodEnd: day(at - 6 * DAY), payDate: day(at - 4 * DAY), grossForPeriod: p.income === 'close' ? Math.round(stubGross * 0.9 * 100) / 100 : stubGross, hours: 86.67, payFrequency: null, documentDate: day(at - 4 * DAY) }, notes: 'Sample document.' },
    credit: { filename: 'credit-report.pdf', documentType: 'credit report', extracted: { applicantName: p.name, provider: 'Sample Bureau', reportDate: day(at - 9 * DAY), creditScore: 712, scoreScale: '300 to 900', openAccounts: 4, collections: 0, bankruptcyOrProposal: false, latePayments: [], addressMatches: true }, notes: 'Sample document.' },
  };
  // The report that looks edited reads better than the clean one: that is the story.
  docs.creditEdited = { ...docs.credit, extracted: { ...docs.credit.extracted, creditScore: EDITED_SCORE } };
  const documents = p.docs.map((k) => docs[k]);
  const found = p.income === 'match' ? `${money(p.annual)} a year on the letter, pay stubs annualize to ${money(p.annual)} (letter and pay stubs agree)` : p.income === 'close' ? `pay stubs annualize to ${money(Math.round(p.annual * 0.9))}` : null;
  const comparisons = [
    p.employerRow === 'match' ? { field: 'Employer', stated: p.employer, found: p.employer, status: 'match', source: p.docs.includes('letter') ? 'employment letter' : 'pay stub', alsoSeen: [] } : { field: 'Employer', stated: p.employer, found: null, status: 'not_found' },
    p.income === 'match' ? { field: 'Income', stated: money(p.annual), found, annual: p.annual, basis: 'letter and pay stubs agree', explanation: found, confidence: 'high', status: 'match' }
      : p.income === 'close' ? { field: 'Income', stated: money(p.annual), found, status: 'close' } : { field: 'Income', stated: money(p.annual), found: null, status: 'not_found' },
  ];
  const summary = p.income === 'match' ? `Read ${documents.length} documents. Employer and Income match the application. Document name matches the applicant.`
    : p.income === 'close' ? `Read ${documents.length} documents. Employer matches the application. The pay stub annualizes a little below the stated income.`
      : 'Read 1 document. The pay stub could not be matched to the application.';
  return {
    analyzedAt: new Date(at).toISOString(), documentCount: documents.length, documents, nameMatch: 'match', applicantName: p.name,
    crossReference: [{ field: 'Applicant name', status: 'consistent', detail: `Name matches across ${documents.length} ${documents.length === 1 ? 'document' : 'documents'}.` }],
    comparisons, overallSummary: summary, confidence: p.income === 'match' ? 'high' : 'medium', source: 'tenant',
  };
}

// -> [{ key, application, link, report, files: [{ kind, name, make }] }], strongest first.
// application and link are rows without ids; make names the file maker and its input.
export function sampleApplicants(profile, { now = Date.now(), numbers }) {
  const [city, prov, postal] = cityOf(profile && profile.province);
  return PEOPLE.map((p, i) => {
    const address = `${p.prevAddress}, ${city}, ${prov} ${postal}`;
    const appliedAt = now - p.applied * DAY;
    const r = report(p, appliedAt + 3600000);
    const stub = r.documents.find((d) => d.documentType === 'pay stub');
    const make = {
      letter: { kind: 'employment letter', maker: 'employmentLetter', input: { name: p.name, employer: p.employer, jobTitle: p.jobTitle, startDate: p.startDate, annual: p.annual, date: day(appliedAt - 6 * DAY) } },
      stub: stub ? { kind: 'pay stub', maker: 'payStub', input: { name: p.name, employer: p.employer, periodStart: stub.extracted.periodStart, periodEnd: stub.extracted.periodEnd, payDate: stub.extracted.payDate, gross: stub.extracted.grossForPeriod } } : null,
      credit: { kind: 'credit report', maker: 'creditReport', input: { name: p.name, address, reportDate: day(appliedAt - 9 * DAY), score: '712', edited: false } },
      creditEdited: { kind: 'credit report', maker: 'creditReport', input: { name: p.name, address, reportDate: day(appliedAt - 9 * DAY), score: String(EDITED_SCORE), edited: true } },
    };
    return {
      key: p.key,
      application: {
        application_number: numbers[i], full_name: p.name, email: null, phone: p.phone, job_title: p.jobTitle, employer: p.employer, years_at_job: p.years, annual_income: p.annual,
        prev_address: address, years_at_previous: p.yearsPrev, prev_landlord_name: p.prevLandlord || null, prev_landlord_contact: p.prevContact || null,
        move_in_date: day(now + 30 * DAY), number_of_occupants: p.occupants, smoker: 'no', pets: p.pets, references: [], co_applicant: null,
        owner_token: null, revoked: false, is_sample: true, created_at: new Date(appliedAt).toISOString(),
      },
      link: {
        decision_status: DECISION_STATUS.NONE, decision_priority: DECISION_PRIORITY.NORMAL, decision_notes: '', added_via: 'invite', created_at: new Date(appliedAt).toISOString(),
        doc_verifications: { active: r, archived: [] }, docs_submitted_at: new Date(appliedAt + 3600000).toISOString(), confirmations: {},
      },
      report: r,
      files: p.docs.map((k) => make[k]).filter(Boolean),
    };
  });
}

// The finished Rentletter check the second sample applicant shows, as a realtor reads one
// (the shape lib/verification/checks.js checkForRealtor gives, built here from the same pure
// parts so a page may hold it; tests/sampleListing.test.mjs holds the two equal). It is never a row: a check in the database always
// spends a credit, and the sample never does (db/039-pilot-onboarding.sql refuses one outright).
export const SAMPLE_CHECK_ID = 'sample-check';
const CHECKED = PEOPLE[1];
export function sampleCheck(now = Date.now()) {
  const check = { id: SAMPLE_CHECK_ID, status: 'done', reason: null, employer_phone_source: 'independent', landlord_phone_source: 'applicant', requested_at: new Date(now - 2 * DAY).toISOString(), finished_at: new Date(now - DAY).toISOString() };
  const say = (party, question, answer) => ({ check_id: SAMPLE_CHECK_ID, party, question, answer });
  const answers = [
    say('employer', 'works_there_now', 'yes'), say('employer', 'start_date', CHECKED.startDate), say('employer', 'role_title', CHECKED.jobTitle), say('employer', 'hours', 'full_time'),
    say('landlord', 'rented_from', '2024'), say('landlord', 'rented_to', 'now'), say('landlord', 'paid_on_time', 'yes'), say('landlord', 'proper_notice', 'yes'), say('landlord', 'rent_again', 'yes'), say('landlord', 'open_dispute', 'None'),
  ];
  const attempts = [{ check_id: SAMPLE_CHECK_ID, party: 'employer', outcome: 'reached', attempted_at: check.finished_at }, { check_id: SAMPLE_CHECK_ID, party: 'landlord', outcome: 'reached', attempted_at: check.finished_at }];
  return {
    id: check.id, status: check.status, statusLabel: CHECK_STATUS[check.status], line: '', requestedAt: check.requested_at, finishedAt: check.finished_at,
    parties: PARTIES.map((party) => ({ party, phoneSource: PHONE_SOURCES[check[`${party}_phone_source`]], answers: answerRows(party, answers), attempts: attemptsSummary(party, attempts) })),
    facts: confirmedFacts({ ...check, answers }),
  };
}

// What a sample's send, share and request buttons say in place of acting.
export const SAMPLE_LINES = Object.freeze({
  send: 'This is the sample listing, so its report is not sent to anyone. Create a listing of your own to send one.',
  share: 'This is the sample listing, so it has no apply link to share. Create a listing of your own to get one.',
  check: 'This is a sample applicant, so no check is requested and no credit is used.',
  fresh: 'This is a sample applicant, so nobody is emailed.',
  leased: 'This is the sample listing, so it is not marked as leased.',
  add: 'This is the sample listing, so a real application is not added to it.',
});
export const isSampleListing = (listing) => !!listing && listing.is_sample === true;
// What a server route answers for the sample, before anything is sent, made or spent: 409 with
// the plain line for what was asked (SAMPLE_LINES) and the code sample.
export const sampleRefusal = (kind) => ({ status: 409, body: { error: SAMPLE_LINES[kind] || SAMPLE_LINES.send, code: 'sample' } });
export const isSampleApplicant = (applicant) => !!applicant && !!applicant.application && applicant.application.is_sample === true;
// The applicant whose credit report looks edited: the first, by name.
export const SAMPLE_EDITED_NAME = PEOPLE[0].name;
// The applicant who shows the finished sample check: the second, by name.
export const SAMPLE_CHECK_NAME = CHECKED.name;
// The sample applicants the tour may open, by the step that asks (lib/onboarding/tour.js).
export const SAMPLE_TOUR_NAMES = Object.freeze({ edited: SAMPLE_EDITED_NAME, checked: SAMPLE_CHECK_NAME });
