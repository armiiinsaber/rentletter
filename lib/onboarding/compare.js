// lib/onboarding/compare.js  The comparison card a new realtor sees after answering what they
// screen tenants with today (components/onboarding/ScreeningStep.js). THIS FILE IS THE ONLY SOURCE
// of the card: every row and every claim on it is written here and nowhere else.
//
// The rules, held by cardFor below and by tests/compareRules.test.mjs:
//   1. A competitor's card is shown only when its entry says verified: true. Every entry ships
//      with verified: false, and the owner alone fills an entry in and verifies it.
//   2. A verified entry still shows nothing unless it has a checkedOn date (YYYY-MM-DD), at least
//      one row, and a source URL (https) for every claim it makes about the other tool.
//   3. A row says plainly what each side does. No number that is not on the source page, and no
//      row that only says one side is better.
//   4. Where the other tool offers something Rentletter does not, the entry says so in
//      theyOffer, one plain line each with its own source, and the card shows it.
//   5. Paper and email, and Something else, get the card about what Rentletter does (OWN_CARD),
//      which names no other tool.
//
// The shape of an entry:
//   name        the tool's name as it writes it
//   verified    false until the owner has checked every row against its source
//   checkedOn   the day the sources were last read, 'YYYY-MM-DD', or null
//   rows        [{ topic, rentletter, them, source }]
//                 topic       what the row is about, a few words
//                 rentletter  what Rentletter does, one plain sentence
//                 them        what the other tool does, one plain sentence
//                 source      the https page that says so
//   theyOffer   [{ line, source }]  what the other tool offers that Rentletter does not

// What Rentletter does, said once. The competitor rows may reuse these sentences.
export const RENTLETTER_DOES = Object.freeze([
  Object.freeze({ topic: 'The application', line: 'A tenant builds one profile and applies to your listing with it.' }),
  Object.freeze({ topic: 'Documents', line: 'The documents a tenant uploads are read and matched against the application.' }),
  Object.freeze({ topic: 'The shortlist', line: 'Applicants are ranked against the criteria you set for the listing.' }),
  Object.freeze({ topic: 'The landlord', line: 'You send the landlord a report under your own brand.' }),
  Object.freeze({ topic: 'Credit reports', line: 'A tenant uploads their own credit report, and the file is checked for signs of editing.' }),
  Object.freeze({ topic: 'Phone checks', line: 'With the tenant’s consent, Rentletter phones the employer and the previous landlord for you.' }),
]);

const entry = (name) => ({ name, verified: false, checkedOn: null, rows: [], theyOffer: [] });

export const COMPETITORS = {
  singlekey: entry('SingleKey'),
  frontlobby: entry('FrontLobby'),
  certn: entry('Certn'),
  naborly: entry('naborly'),
  proptx_verify: entry('PropTx Verify'),
  bureau_direct: entry('Equifax or TransUnion directly'),
};

// The answers that name no other tool.
export const OWN_KEYS = Object.freeze(['paper_email', 'other']);
export const OWN_CARD = Object.freeze({ kind: 'own', title: 'What Rentletter does', rows: RENTLETTER_DOES });

// An entry no realtor can ever pick, for the walk that needs a verified one
// (tests/routes/screeningWebkit.test.mjs). It exists only where COMPARE_TEST_ENTRY=1, which no
// deployment sets, and it names an invented tool with an invented source.
export const TEST_KEY = 'test_tool';
export const TEST_ENTRY = Object.freeze({
  name: 'Test Tool', verified: true, checkedOn: '2026-12-14',
  rows: Object.freeze([Object.freeze({ topic: 'Documents', rentletter: RENTLETTER_DOES[1].line, them: 'Test Tool stores the documents a tenant uploads.', source: 'https://example.com/test-tool/documents' })]),
  theyOffer: Object.freeze([Object.freeze({ line: 'Test Tool offers a test feature that Rentletter does not.', source: 'https://example.com/test-tool/feature' })]),
});
export const testEntryOn = () => process.env.COMPARE_TEST_ENTRY === '1';

const HTTPS = /^https:\/\/[^\s]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const said = (s) => typeof s === 'string' && s.trim().length > 0;

// Why an entry may not be shown, or null when it may. Used by the card and by the tests.
export function entryProblem(e) {
  if (!e || typeof e !== 'object') return 'no entry';
  if (e.verified !== true) return 'not verified';
  if (!DAY.test(String(e.checkedOn || '')) || Number.isNaN(Date.parse(e.checkedOn))) return 'no checked on date';
  if (!Array.isArray(e.rows) || e.rows.length === 0) return 'no rows';
  for (const r of e.rows) {
    if (!r || !said(r.topic) || !said(r.rentletter) || !said(r.them)) return 'a row is missing a side';
    if (!HTTPS.test(String(r.source || ''))) return 'a claim has no source';
  }
  for (const t of Array.isArray(e.theyOffer) ? e.theyOffer : []) {
    if (!t || !said(t.line) || !HTTPS.test(String(t.source || ''))) return 'a claim has no source';
  }
  return null;
}

// The card for an answer, or null: the realtor then goes straight to the dashboard.
//   { kind: 'own', title, rows: [{ topic, line }] }
//   { kind: 'compare', name, checkedOn, rows: [{ topic, rentletter, them, source }], theyOffer: [{ line, source }] }
export function cardFor(tool, { entries = COMPETITORS, test = testEntryOn() } = {}) {
  if (OWN_KEYS.includes(tool)) return OWN_CARD;
  const e = tool === TEST_KEY ? (test ? TEST_ENTRY : null) : entries[tool];
  if (entryProblem(e)) return null;
  return {
    kind: 'compare', name: e.name, checkedOn: e.checkedOn,
    rows: e.rows.map((r) => ({ topic: r.topic, rentletter: r.rentletter, them: r.them, source: r.source })),
    theyOffer: (e.theyOffer || []).map((t) => ({ line: t.line, source: t.source })),
  };
}
