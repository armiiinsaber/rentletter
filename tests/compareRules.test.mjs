// The comparison card's rules (lib/onboarding/compare.js): the card comes from that file alone, a
// competitor's card shows only when its entry is verified and whole, every entry ships unverified,
// and the answers that name no tool get the card about Rentletter. Also the screening question's
// choices (lib/onboarding/screening.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const X = await import('../lib/onboarding/compare.js');
const Q = await import('../lib/onboarding/screening.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const good = () => ({ name: 'Some Tool', verified: true, checkedOn: '2026-12-01', rows: [{ topic: 'Documents', rentletter: 'Rentletter reads them.', them: 'Some Tool stores them.', source: 'https://example.com/a' }], theyOffer: [{ line: 'Some Tool offers a thing.', source: 'https://example.com/b' }] });

test('every entry ships with verified false, so no competitor card shows today', () => {
  const keys = Object.keys(X.COMPETITORS);
  assert.deepEqual(keys, ['singlekey', 'frontlobby', 'certn', 'naborly', 'proptx_verify', 'bureau_direct']);
  for (const k of keys) {
    assert.equal(X.COMPETITORS[k].verified, false, `${k} ships unverified`);
    assert.equal(X.cardFor(k, { test: false }), null, `${k}: no card, straight to the dashboard`);
    assert.equal(X.cardFor(k, { test: true }), null, `${k}: the test flag changes nothing for a real tool`);
    assert.deepEqual(X.COMPETITORS[k].rows, [], `${k}: no claim about it is written yet`);
  }
  assert.doesNotMatch(read('lib/onboarding/compare.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n').replace(/TEST_ENTRY = Object\.freeze\(\{[\s\S]*?\n\}\);/, ''), /verified: true/, 'the file says verified: true nowhere but in the test only entry');
});

test('unverified never shows: verified must be exactly true, with a date, a row and a source for every claim', () => {
  const show = (e) => X.cardFor('x', { entries: { x: e }, test: false });
  assert.ok(show(good()), 'a whole, verified entry shows');
  for (const [what, change] of [
    ['verified false', (e) => { e.verified = false; }], ['verified a word', (e) => { e.verified = 'true'; }], ['verified 1', (e) => { e.verified = 1; }], ['verified missing', (e) => { delete e.verified; }],
    ['no checked on date', (e) => { e.checkedOn = null; }], ['a date that is not one', (e) => { e.checkedOn = '2026-13-45'; }], ['a date in other words', (e) => { e.checkedOn = 'December 2026'; }],
    ['no rows', (e) => { e.rows = []; }], ['a row with no source', (e) => { delete e.rows[0].source; }], ['a source that is not https', (e) => { e.rows[0].source = 'http://example.com/a'; }], ['a source that is not a link', (e) => { e.rows[0].source = 'their site'; }],
    ['a row that does not say what the other tool does', (e) => { e.rows[0].them = ' '; }], ['a row that does not say what Rentletter does', (e) => { e.rows[0].rentletter = ''; }],
    ['an offer with no source', (e) => { e.theyOffer[0].source = ''; }], ['an offer with no words', (e) => { e.theyOffer[0].line = ''; }],
  ]) { const e = good(); change(e); assert.equal(show(e), null, what); assert.ok(X.entryProblem(e), what); }
  assert.equal(show(undefined), null); assert.equal(X.cardFor('no_such_tool'), null);
  assert.equal(X.entryProblem(good()), null);
});

test('a card shows both sides plainly, with the source of each claim and what the other tool offers that Rentletter does not', () => {
  const card = X.cardFor('x', { entries: { x: good() } });
  assert.deepEqual(card, { kind: 'compare', name: 'Some Tool', checkedOn: '2026-12-01', rows: [{ topic: 'Documents', rentletter: 'Rentletter reads them.', them: 'Some Tool stores them.', source: 'https://example.com/a' }], theyOffer: [{ line: 'Some Tool offers a thing.', source: 'https://example.com/b' }] });
  const ui = read('components/onboarding/ScreeningStep.js');
  assert.match(ui, /data-compare-they=""/, 'the card has a place for what the other tool offers');
  assert.match(ui, /href=\{r\.source\} target="_blank" rel="noopener noreferrer" data-inline-link=""/, 'each claim links its source, a page to read');
  assert.match(ui, /data-compare-done="">Go to my dashboard<\/button>/, 'the card ends with one real button');
  assert.doesNotMatch(ui, /SingleKey|FrontLobby|Certn|naborly|PropTx|Equifax|TransUnion/, 'the card names no tool of its own: every name comes from the data file');
});

test('Paper and email and Something else get the card about Rentletter, with no other tool named', () => {
  for (const k of ['paper_email', 'other']) {
    const card = X.cardFor(k);
    assert.equal(card.kind, 'own'); assert.equal(card.title, 'What Rentletter does');
    assert.ok(card.rows.length >= 4);
    assert.doesNotMatch(JSON.stringify(card), /SingleKey|FrontLobby|Certn|naborly|PropTx|Equifax|TransUnion|Test Tool/i);
  }
  // What Rentletter says of itself: plain, no number, no hype, nobody called verified.
  for (const r of X.RENTLETTER_DOES) {
    assert.doesNotMatch(r.line, /\d/, `no number: ${r.line}`);
    assert.doesNotMatch(r.line, /faster|better|best|supercharge|win more|verified|background check|guarantee|instant/i, r.line);
    assert.doesNotMatch(r.line, /Ontario|British Columbia|\bBC\b/);
  }
});

test('the test only entry exists only where the flag is set, and is not a tool anybody uses', () => {
  assert.equal(X.cardFor(X.TEST_KEY, { test: false }), null);
  assert.equal(X.cardFor(X.TEST_KEY, { test: true }).name, 'Test Tool');
  const was = process.env.COMPARE_TEST_ENTRY;
  try { delete process.env.COMPARE_TEST_ENTRY; assert.equal(X.testEntryOn(), false); assert.equal(X.cardFor(X.TEST_KEY), null); process.env.COMPARE_TEST_ENTRY = '1'; assert.equal(X.testEntryOn(), true); }
  finally { if (was == null) delete process.env.COMPARE_TEST_ENTRY; else process.env.COMPARE_TEST_ENTRY = was; }
  assert.ok(!(X.TEST_KEY in X.COMPETITORS)); assert.ok(!Q.SCREENING_TOOLS.some((t) => t.key === X.TEST_KEY));
  assert.match(X.TEST_ENTRY.rows[0].source, /^https:\/\/example\.com\//);
  for (const f of ['vercel.json', 'next.config.js', 'package.json']) assert.doesNotMatch(read(f), /COMPARE_TEST_ENTRY/, `${f} never sets the flag`);
});

test('the question: the eight choices in order, Skip apart, and what an answer may be', () => {
  assert.equal(Q.SCREENING_QUESTION, 'What do you use to screen tenants today?');
  assert.deepEqual(Q.SCREENING_TOOLS.map((t) => t.label), ['SingleKey', 'FrontLobby', 'Certn', 'naborly', 'PropTx Verify', 'Equifax or TransUnion directly', 'Paper and email', 'Something else']);
  const sql = read('db/039-pilot-onboarding.sql');
  assert.ok(sql.includes(`screening_tool IN (${Q.SCREENING_TOOLS.map((t) => `'${t.key}'`).join(', ')})`), 'db/039 takes exactly these keys');
  assert.deepEqual(Q.cleanScreening({ tool: 'certn', other: 'ignored' }).value, { screening_tool: 'certn', screening_tool_other: null });
  assert.deepEqual(Q.cleanScreening({ tool: 'other', other: '  A   spreadsheet ' }).value, { screening_tool: 'other', screening_tool_other: 'A spreadsheet' });
  assert.equal(Q.cleanScreening({ tool: 'other', other: 'x'.repeat(500) }).value.screening_tool_other.length, Q.OTHER_MAX);
  assert.deepEqual(Q.cleanScreening({ tool: 'other' }).value, { screening_tool: 'other', screening_tool_other: null });
  for (const bad of [{}, { tool: 'skip' }, { tool: 'test_tool' }, { tool: 'SingleKey' }]) assert.ok(Q.cleanScreening(bad).error);
  assert.equal(Q.screeningShown({ screening_tool: 'certn' }), 'Certn'); assert.equal(Q.screeningShown({ screening_tool: 'other', screening_tool_other: 'A spreadsheet' }), 'Something else: A spreadsheet'); assert.equal(Q.screeningShown({}), null);
  // Asked of a new account once: never of one from before the file, never after an answer or a skip, never before the file.
  assert.equal(Q.screeningDue({ screening_answered_at: null, tour_seen_at: null }), true);
  assert.equal(Q.screeningDue({ screening_answered_at: null, tour_seen_at: '2026-12-01T00:00:00Z' }), false);
  assert.equal(Q.screeningDue({ screening_answered_at: '2026-12-01T00:00:00Z', tour_seen_at: null }), false);
  assert.equal(Q.screeningDue({ id: 'p' }), false); assert.equal(Q.screeningDue(null), false);
  const ui = read('components/onboarding/ScreeningStep.js');
  assert.match(ui, /<button key=\{c\.key\} type="button" className=\{`sq-choice/, 'each choice is a real button');
  assert.match(ui, /className="sq-skip" onClick=\{skip\}[^>]*data-screening-skip="">Skip<\/button>/, 'and so is Skip');
});
