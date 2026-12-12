// The edit check on a credit report a tenant uploads (lib/documentCheck, pages/api/documents,
// pages/api/upload/analyze-file.js, db/037-document-checks.sql), on synthetic reports made by
// tests/fixtures/creditReports/build.mjs. Nobody's report is used.
//   each fixture gives its result and its reasons;
//   a weak signal says could_not_check, never looks_edited;
//   the age and a name or address that differs are notes, and never change the result;
//   the answer holds no text, name, date or figure of the file;
//   the upload route checks a kept credit report from the bytes it holds and stores the answer
//   alone, nothing where db/037 has not run, and nothing for a file that is not a credit report;
//   the realtor reads their own applicant's checks and nobody else's;
//   Ask for a fresh download sends the tenant one email an application in 24 hours, only when
//   the latest result allows it; a new upload is checked again and both results are read;
//   and Trent presses neither button.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from './helpers/fakeStack.mjs';
import { tables, USER, OTHER } from './routes/fixture.mjs';
import { KINDS, PERSON, TODAY, fixturePath, makeReport } from './fixtures/creditReports/build.mjs';

const { checkCreditReport, LIMITS } = await import('../lib/documentCheck/check.js');
const RULES = await import('../lib/documentCheck/rules.js');
const STORE = await import('../lib/documentCheck/store.js');
const { pdfDate, countUpdates, familyOf } = await import('../lib/documentCheck/pdf.js');
const { mintRequest } = await import('../lib/docRequest.js');
const tenantAnalyze = (await import('../pages/api/upload/analyze-file.js')).default;
const tenantFinalize = (await import('../pages/api/upload/finalize.js')).default;
const removeFile = (await import('../pages/api/upload/remove-file.js')).default;
const checksRoute = (await import('../pages/api/documents/checks.js')).default;
const askRoute = (await import('../pages/api/documents/ask-fresh.js')).default;
const TRENT = await import('../lib/trent/rules.js');
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const { RESULT } = RULES;
const fixture = (kind) => readFileSync(fixturePath(kind));
const check = (kind, more = {}) => checkCreditReport({ bytes: fixture(kind), mime: 'application/pdf', applicant: PERSON, now: TODAY, ...more });
const PASSED = ['made_once', 'one_set_of_fonts', 'nothing_over_text'];

// What each fixture must give: [result, reasons, ageDays, mismatch].
const EXPECTED = {
  clean: [RESULT.NONE, PASSED, 11, null],
  resaved: [RESULT.EDITED, ['saved_again'], 11, null],
  font: [RESULT.EDITED, ['different_font'], 11, null],
  coverup: [RESULT.EDITED, ['covered'], 11, null],
  image: [RESULT.UNCHECKED, ['picture_page'], null, null],
  name: [RESULT.NONE, PASSED, 11, 'name'],
  old: [RESULT.NONE, PASSED, 45, null],
  'later-only': [RESULT.UNCHECKED, ['history_unclear'], 11, null],
  'update-only': [RESULT.UNCHECKED, ['history_unclear'], 11, null],
  'few-figures': [RESULT.UNCHECKED, ['font_unclear'], 11, null],
};

test('every fixture is listed, and each gives its result, its reasons and its notes', async () => {
  assert.deepEqual(Object.keys(EXPECTED).sort(), [...KINDS].sort());
  for (const kind of KINDS) {
    const [result, reasons, ageDays, mismatch] = EXPECTED[kind];
    assert.deepEqual(await check(kind), { result, reasons, ageDays, mismatch, version: RULES.CHECK_VERSION }, kind);
  }
});

test('the three results in the words asked for, each with plain reasons', async () => {
  assert.deepEqual(RULES.RESULT_LINES, { no_signs: 'No signs of editing found', looks_edited: 'Looks edited, ask for a fresh download', could_not_check: "Couldn't check this file" });
  assert.equal(RULES.CHECK_LABEL, 'Checked for edits'); assert.equal(RULES.FRESH_LABEL, 'Ask for a fresh download');
  const view = async (kind) => RULES.checkView({ id: 'c', checked_at: TODAY.toISOString(), ...(await check(kind)), age_days: (await check(kind)).ageDays });
  assert.deepEqual((await view('resaved')).reasons, ['Saved again after it was made']);
  assert.deepEqual((await view('font')).reasons, ['One number uses a different font']);
  assert.deepEqual((await view('coverup')).reasons, ['Something is drawn over part of the text']);
  assert.deepEqual((await view('image')).reasons, ['A page is only a picture, with no text to read']);
  assert.deepEqual((await view('clean')).reasons, ['Made once and not saved again', 'The numbers share the fonts of the page', 'Nothing is drawn over the text']);
  assert.equal((await view('clean')).line, 'No signs of editing found'); assert.equal((await view('resaved')).line, 'Looks edited, ask for a fresh download'); assert.equal((await view('image')).line, "Couldn't check this file");
  for (const kind of KINDS) assert.ok((await view(kind)).reasons.length >= 1, `${kind} has a reason`);
});

test('a weak or unclear signal says could_not_check, never looks_edited', async () => {
  for (const kind of ['later-only', 'update-only', 'few-figures', 'image']) assert.equal((await check(kind)).result, RESULT.UNCHECKED, kind);
  // A photo or a scan sent as a picture, a file that is not a PDF at all, an empty one.
  for (const [bytes, mime, reason] of [[Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'image/jpeg', 'photo'], [Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png', 'photo'], [Buffer.from('this is not a pdf'), 'application/pdf', 'not_opened'], [Buffer.alloc(0), 'application/pdf', 'not_opened']]) {
    const out = await checkCreditReport({ bytes, mime, applicant: PERSON, now: TODAY });
    assert.equal(out.result, RESULT.UNCHECKED, mime); assert.deepEqual(out.reasons, [reason]);
  }
  // The rule itself: unclear signals alone never add up to looks_edited, however many there are.
  const unclear = RULES.REASON_CODES.filter((c) => RULES.REASONS[c].strength === 'unclear');
  assert.deepEqual(RULES.resolve(unclear), { result: RESULT.UNCHECKED, reasons: unclear });
  assert.deepEqual(RULES.resolve([]), { result: RESULT.NONE, reasons: PASSED });
  assert.deepEqual(RULES.resolve(['history_unclear', 'saved_again', 'photo']), { result: RESULT.EDITED, reasons: ['saved_again'] }, 'a clear one is listed alone');
  assert.deepEqual(RULES.resolve(['made up']), { result: RESULT.NONE, reasons: PASSED }, 'an unknown code is nothing');
  // A file too long to read whole: what was read is weighed, and no signs is never said of it.
  const long = await checkCreditReport({ bytes: fixture('clean'), mime: 'application/pdf', applicant: PERSON, now: TODAY, limits: { maxPages: 0, budgetMs: 6000 } });
  assert.deepEqual([long.result, long.reasons], [RESULT.UNCHECKED, ['no_text', 'too_long']]);
  const { READ_LIMITS } = await import('../lib/documentCheck/pdf.js');
  assert.ok(READ_LIMITS.maxPages >= 40 && READ_LIMITS.budgetMs <= 8000, 'an upload never waits long on its check');
  // The thresholds the check states.
  assert.ok(LIMITS.compareWith >= 8 && LIMITS.compareWithFew >= 3 && LIMITS.coverShare >= 0.6);
});

test('the file history: saved again needs a later date together with a later save or an editor', async () => {
  const day = '2026-11-20';
  // A report printed to a file once, by a tool an editor also uses: made once, nothing to say.
  assert.equal((await checkCreditReport({ bytes: await makeReport('clean', { date: day }), mime: 'application/pdf', applicant: PERSON, now: TODAY })).result, RESULT.NONE);
  assert.equal(countUpdates(fixture('clean')), 0); assert.equal(countUpdates(fixture('resaved')), 1); assert.equal(countUpdates(fixture('update-only')), 1);
  // A file made for fast web view starts with two end of file markers and was saved once.
  assert.equal(countUpdates(Buffer.from('%PDF-1.7\n1 0 obj\n<< /Linearized 1 >>\nendobj\n%%EOF\nrest\n%%EOF\n')), 0);
  assert.equal(pdfDate('D:20261120140500Z').toISOString(), '2026-11-20T14:05:00.000Z');
  assert.equal(pdfDate("D:20261120090500-05'00'").toISOString(), '2026-11-20T14:05:00.000Z');
  assert.equal(pdfDate('yesterday'), null);
});

test('mixed text: a bold cut of the page own face is not another face, and a headline figure is not a lone number', () => {
  assert.equal(familyOf('ABCDEF+Helvetica-Bold'), familyOf('Helvetica')); assert.equal(familyOf('Times-Roman'), 'times'); assert.notEqual(familyOf('Times-Roman'), familyOf('Helvetica'));
  assert.match(src('lib/documentCheck/check.js'), /Math\.abs\(run\.size - usual\) \/ usual > LIMITS\.sizeWithin\) continue;/);
});

test('the age and a name or address that differs are notes: on their own they never make a file look edited', async () => {
  for (const kind of ['name', 'old']) assert.equal((await check(kind)).result, RESULT.NONE, kind);
  assert.equal(RULES.ageNote(45), 'Report is 45 days old'); assert.equal(RULES.ageNote(30), null); assert.equal(RULES.ageNote(31), 'Report is 31 days old'); assert.equal(RULES.ageNote(null), null);
  assert.equal(RULES.mismatchNote('name'), 'Name differs from the application'); assert.equal(RULES.mismatchNote('address'), 'Address differs from the application'); assert.equal(RULES.mismatchNote('name_address'), 'Name and address differ from the application'); assert.equal(RULES.mismatchNote(null), null);
  // Both at once, on a clean file: still no signs, with the two notes beside it.
  const both = await checkCreditReport({ bytes: await makeReport('old', { name: 'Casey Otherperson', address: '99 Elsewhere Road, Vancouver' }), mime: 'application/pdf', applicant: PERSON, now: TODAY });
  assert.deepEqual([both.result, both.ageDays, both.mismatch], [RESULT.NONE, 45, 'name_address']);
  const seen = RULES.checkView({ result: both.result, reasons: both.reasons, age_days: both.ageDays, mismatch: both.mismatch });
  assert.deepEqual(seen.notes, ['Report is 45 days old', 'Name and address differ from the application']); assert.equal(seen.line, 'No signs of editing found');
  // The button: for a file that looks edited, or a report past 30 days, and for nothing else.
  assert.equal(seen.canAskFresh, true, 'past 30 days');
  assert.equal(RULES.canAskFresh({ result: RESULT.EDITED, ageDays: 2 }), true); assert.equal(RULES.canAskFresh({ result: RESULT.NONE, ageDays: 30 }), false); assert.equal(RULES.canAskFresh({ result: RESULT.UNCHECKED, ageDays: null }), false); assert.equal(RULES.canAskFresh({ result: RESULT.NONE, ageDays: 11, mismatch: 'name' }), false);
  // What the upload own document read found wins over the file own labelled lines.
  const read = await check('clean', { read: { name: 'Casey Otherperson', reportDate: '2026-10-01', addressMatches: false } });
  assert.deepEqual([read.result, read.ageDays, read.mismatch], [RESULT.NONE, 61, 'name_address']);
  // A photo keeps its notes: the read knows the date though the file has no history.
  const photo = await checkCreditReport({ bytes: Buffer.from([0xff, 0xd8, 0xff]), mime: 'image/jpeg', applicant: PERSON, read: { name: PERSON.name, reportDate: '2026-10-17', addressMatches: null }, now: TODAY });
  assert.deepEqual([photo.result, photo.ageDays, photo.mismatch], [RESULT.UNCHECKED, 45, null]);
});

test('the answer holds the result, coded reasons, a count of days and which of the two differed: nothing of the file', async () => {
  for (const kind of KINDS) {
    const out = await check(kind);
    assert.deepEqual(Object.keys(out).sort(), ['ageDays', 'mismatch', 'reasons', 'result', 'version']);
    for (const r of out.reasons) assert.ok(RULES.REASON_CODES.includes(r), r);
    const text = JSON.stringify(out);
    for (const word of ['Jordan', 'Sample', 'Example Street', '712', '798', '548', '3,210', '2026-', 'Acrobat', 'Report Writer']) assert.equal(text.includes(word), false, `${kind}: ${word}`);
  }
  // The row the store writes carries only the table own columns.
  const row = STORE.checkRow({ profileId: 'p', applicationId: 'a', linkId: 'l', documentId: 'd', check: { result: RESULT.EDITED, reasons: ['saved_again', 'Score 712', 'not a code'], ageDays: 45.9, mismatch: 'Casey Otherperson', version: 1, text: 'Jordan Sample', bytes: 'x' } });
  assert.deepEqual(row, { profile_id: 'p', application_id: 'a', link_id: 'l', document_id: 'd', result: 'looks_edited', reasons: ['saved_again'], age_days: 45, mismatch: null, check_version: 1 });
  assert.equal(STORE.checkRow({ profileId: 'p', applicationId: 'a', linkId: 'l', documentId: 'd', check: { result: 'edited' } }), null);
  // One library reads the file, and nothing in the check asks a model or leaves the server.
  for (const f of ['lib/documentCheck/check.js', 'lib/documentCheck/pdf.js', 'lib/documentCheck/run.js', 'lib/documentCheck/store.js']) assert.doesNotMatch(src(f), /anthropic|fetch\(|https?:\/\/|writeFile|storage\./i, f);
  assert.match(src('lib/documentCheck/pdf.js'), /import\('pdfjs-dist\/legacy\/build\/pdf\.mjs'\)/);
  assert.doesNotMatch(src('lib/documentCheck/pdf.js') + src('lib/documentCheck/check.js'), /from 'pdf-lib'|require\(/);
});

// ── the upload route, the realtor's read and the ask ──────────────────────────────────────────
const call = async (handler, body) => { const res = fakeRes(); await handler(fakeReq({ body }), res); return res; };
const get = async (handler, query) => { const res = fakeRes(); await handler(fakeReq({ method: 'GET', query }), res); return res; };
const asFile = (name, bytes) => ({ name, type: 'application/pdf', data: Buffer.from(bytes).toString('base64') });
const world = (more = {}) => ({ ...tables(), document_checks: [], ...more });
const MINT = { listingId: 'L1', linkId: 'J4', applicationId: 'A4', tenantName: 'Applicant D4D4', listingName: '210 Carlaw Ave, Unit 4', address: '210 Carlaw Ave, Unit 4, Toronto', realtorName: 'Sarah Chen', brokerage: 'Demo Realty', askCreditReport: true };
const upload = async (token, name, kind, index = 0) => call(tenantAnalyze, { token, index, total: 1, expect: 'credit report', file: asFile(name, await makeReport(kind, { today: new Date() })) });

test('the tenant upload: a kept credit report is checked from the bytes the request holds, and only the answer is stored', async () => {
  const s = installFakeStack({ tables: world(), user: USER });
  try {
    const minted = await mintRequest(MINT);
    const kept = await upload(minted.token, 'credit (Applicant D4D4).pdf', 'resaved');
    assert.equal(kept.code, 200, JSON.stringify(kept.body));
    const doc = s.db.tables.applicant_documents.find((d) => d.listing_applicant_id === 'J4');
    assert.equal(s.db.tables.document_checks.length, 1);
    const row = s.db.tables.document_checks[0];
    assert.deepEqual({ ...row, id: null, created_at: null, checked_at: null }, { id: null, created_at: null, checked_at: null, profile_id: USER.id, application_id: 'A4', link_id: 'J4', document_id: doc.id, result: 'looks_edited', reasons: ['saved_again'], age_days: 10, mismatch: 'address', check_version: RULES.CHECK_VERSION }); // the fake model's report prints another address than the application's
    assert.ok(!Number.isNaN(Date.parse(row.checked_at)));
    // One copy of the file, the one already held for the realtor: the check stored no second one.
    assert.equal(s.db.storageCalls.filter((c) => c[0] === 'upload').length, 1);
    assert.equal(JSON.stringify(s.db.tables.document_checks).includes('JVBER'), false, 'no bytes in the row');
    // A pay stub is not checked, and the answer to the tenant says nothing of the check.
    const stub = await call(tenantAnalyze, { token: minted.token, index: 1, total: 2, file: asFile('stub (Applicant D4D4).pdf', await makeReport('resaved')) });
    assert.equal(stub.code, 200); assert.equal(s.db.tables.document_checks.length, 1, 'only a credit report is checked');
    assert.deepEqual(Object.keys(kept.body).sort(), ['documentType', 'filename', 'index', 'ok', 'staged'], 'the tenant is told nothing of the check');
    assert.equal((await call(tenantFinalize, { token: minted.token })).code, 200);

    // The realtor reads it, in words.
    const read = await get(checksRoute, { linkId: 'J4' });
    assert.equal(read.code, 200); assert.equal(read.body.ready, true); assert.equal(read.body.checks.length, 1);
    assert.deepEqual({ ...read.body.checks[0], id: null, at: null }, { id: null, at: null, result: 'looks_edited', line: 'Looks edited, ask for a fresh download', reasons: ['Saved again after it was made'], notes: ['Address differs from the application'], canAskFresh: true, version: RULES.CHECK_VERSION });
    assert.equal(JSON.stringify(read.body).includes(doc.id), false, 'the held file own id stays on the server');
  } finally { s.restore(); }
});

test('a photo is kept and says could_not_check; a report past 30 days carries its note; a removed file takes its check with it', async () => {
  const s = installFakeStack({ tables: world(), user: USER });
  try {
    const minted = await mintRequest(MINT);
    const photo = await call(tenantAnalyze, { token: minted.token, index: 0, total: 1, expect: 'credit report', file: { name: 'credit aged (Applicant D4D4).jpg', type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(7)]).toString('base64') } });
    assert.equal(photo.code, 200, JSON.stringify(photo.body));
    const row = s.db.tables.document_checks[0];
    assert.deepEqual([row.result, row.reasons, row.age_days], ['could_not_check', ['photo'], 45]);
    const read = await get(checksRoute, { linkId: 'J4' });
    assert.deepEqual([read.body.checks[0].line, read.body.checks[0].reasons, read.body.checks[0].notes, read.body.checks[0].canAskFresh], ["Couldn't check this file", ['This is a photo or a scan, not the file the bureau made'], ['Report is 45 days old', 'Address differs from the application'], true]);
    // The tenant takes the file back before sending: the realtor is shown nothing of it.
    const gone = await call(removeFile, { token: minted.token, index: 0, name: 'credit aged (Applicant D4D4).jpg' });
    assert.equal(gone.code, 200, JSON.stringify(gone.body));
    assert.deepEqual((await get(checksRoute, { linkId: 'J4' })).body, { ready: true, checks: [] });
  } finally { s.restore(); }
});

test('before db/037 has run nothing is checked, nothing shows, the upload still works and the server says so once', async () => {
  const s = installFakeStack({ tables: tables(), user: USER }); // no document_checks table
  const warned = []; const real = console.warn; console.warn = (...a) => warned.push(a.join(' '));
  try {
    const minted = await mintRequest(MINT);
    const kept = await upload(minted.token, 'credit (Applicant D4D4).pdf', 'resaved');
    assert.equal(kept.code, 200, JSON.stringify(kept.body));
    assert.equal(s.db.tables.applicant_documents.filter((d) => d.listing_applicant_id === 'J4').length, 1, 'the file is held as before');
    assert.deepEqual((await get(checksRoute, { linkId: 'J4' })).body, { ready: false, checks: [] });
    const ask = await call(askRoute, { linkId: 'J4' });
    assert.equal(ask.code, 503); assert.equal(ask.body.code, 'migration_missing'); assert.equal(s.resend.sent.length, 0);
    await upload(minted.token, 'credit two (Applicant D4D4).pdf', 'clean', 1);
    const lines = warned.filter((w) => /document checks/.test(w));
    assert.ok(lines.length <= 1, `said at most once in this process (${lines.length})`);
    assert.match(src('lib/documentCheck/store.js'), /if \(absent && !absentLogged\) \{ absentLogged = true; console\.warn\(`\[document checks\] table not set up \(run \$\{DOCUMENT_CHECKS_MIGRATION\}\)/);
    assert.equal(STORE.DOCUMENT_CHECKS_MIGRATION, 'db/037-document-checks.sql');
  } finally { console.warn = real; s.restore(); }
});

test("the realtor reads their own applicant's checks: not another realtor's, not signed out, and a tenant only login is refused", async () => {
  const t = world();
  t.document_checks.push({ id: 'c1', profile_id: USER.id, application_id: 'A1', link_id: 'J1', document_id: 'd1', result: 'no_signs', reasons: ['made_once'], age_days: 3, mismatch: null, check_version: 1, checked_at: '2026-12-01T10:00:00Z' }, { id: 'c9', profile_id: OTHER.id, application_id: 'A6', link_id: 'J9', document_id: 'd9', result: 'looks_edited', reasons: ['covered'], age_days: 2, mismatch: null, check_version: 1, checked_at: '2026-12-01T11:00:00Z' });
  let s = installFakeStack({ tables: t, user: USER });
  try {
    assert.equal((await get(checksRoute, { linkId: 'J1' })).body.checks.length, 1);
    const theirs = await get(checksRoute, { linkId: 'J9' });
    assert.equal(theirs.code, 403); assert.equal(theirs.body.checks, undefined);
    assert.equal((await call(askRoute, { linkId: 'J9' })).code, 403);
    assert.equal((await get(checksRoute, { linkId: 'nope' })).code, 404); assert.equal((await get(checksRoute, {})).code, 400);
    assert.equal((await call(checksRoute, { linkId: 'J1' })).code, 405, 'a read only');
  } finally { s.restore(); }
  s = installFakeStack({ tables: t, user: null });
  try { assert.equal((await get(checksRoute, { linkId: 'J1' })).code, 401); assert.equal((await call(askRoute, { linkId: 'J1' })).code, 401); } finally { s.restore(); }
  s = installFakeStack({ tables: t, user: { id: 'tenant-only', email: 't@example.com', app_metadata: { account_kind: 'tenant' } } });
  try { assert.equal((await get(checksRoute, { linkId: 'J1' })).code, 401); assert.equal((await call(askRoute, { linkId: 'J1' })).code, 401); } finally { s.restore(); }
  // A locked realtor is stopped at the entitlement, before anything is sent.
  s = installFakeStack({ tables: world({ ...tables({ plan: 'trial_expired' }), document_checks: t.document_checks }), user: USER, env: { BILLING_OFF: '0' } });
  try { const locked = await call(askRoute, { linkId: 'J1' }); assert.equal(locked.code, 402); assert.equal(s.resend.sent.length, 0); } finally { s.restore(); delete process.env.BILLING_OFF; }
});

test('Ask for a fresh download: one plain email to the tenant, once in 24 hours an application, and a new upload shows beside the first', async () => {
  const s = installFakeStack({ tables: world(), user: USER });
  try {
    const first = await mintRequest(MINT);
    assert.equal((await upload(first.token, 'credit (Applicant D4D4).pdf', 'coverup')).code, 200);
    assert.equal((await call(tenantFinalize, { token: first.token })).code, 200);
    const ask = await call(askRoute, { linkId: 'J4' });
    assert.equal(ask.code, 200, JSON.stringify(ask.body)); assert.deepEqual(ask.body, { ok: true, state: 'asked' });
    assert.equal(s.resend.sent.length, 1);
    const mail = s.resend.sent[0];
    assert.equal(mail.to, s.db.tables.applications.find((a) => a.id === 'A4').email.toLowerCase()); assert.equal(mail.from, 'Rentletter <hello@rentletter.ca>'); assert.equal(mail.reply_to, USER.email);
    assert.equal(mail.subject, 'Sarah Chen asked for a new copy of your credit report');
    assert.match(mail.text, /download your report from their site/); assert.match(mail.text, /Upload my documents: https:\/\/rentletter\.ca\/upload\/[a-f0-9]{32}/);
    // Plain, and without a word about what was found or why.
    for (const body of [mail.subject, mail.text, mail.html.replace(/<[^>]+>/g, ' ')]) assert.doesNotMatch(body, /\bedit(ed|s|ing)?\b|looks|sign of|tamper|alter|chang|suspic|problem|wrong|issue|drawn|font|\bcheck/i, body.slice(0, 80));
    // The link in it is a new one, the tenant's alone: it is not in the answer to the realtor.
    const token = mail.text.match(/upload\/([a-f0-9]{32})/)[1];
    assert.notEqual(token, first.token); assert.equal(JSON.stringify(ask.body).includes(token), false);
    // Again inside the day: nothing is sent.
    const again = await call(askRoute, { linkId: 'J4' });
    assert.equal(again.code, 429); assert.equal(again.body.code, 'asked'); assert.equal(s.resend.sent.length, 1);
    assert.equal(s.kv.ttl('fresh-ask:A4') > 86000 && s.kv.ttl('fresh-ask:A4') <= 86400, true, 'the mark lasts a day from the ask');
    // The tenant uploads a fresh one through the new link: it is checked again, and both are read.
    assert.equal((await upload(token, 'credit new (Applicant D4D4).pdf', 'clean')).code, 200);
    assert.equal((await call(tenantFinalize, { token })).code, 200);
    const read = await get(checksRoute, { linkId: 'J4' });
    assert.deepEqual(read.body.checks.map((c) => c.line), ['Looks edited, ask for a fresh download', 'No signs of editing found']);
    assert.deepEqual(read.body.checks.map((c) => c.canAskFresh), [true, false]);
    // The latest says no signs, so there is nothing to ask for, even after the day.
    s.kv.clock.advance(86401);
    const none = await call(askRoute, { linkId: 'J4' });
    assert.equal(none.code, 409); assert.equal(s.resend.sent.length, 1);
  } finally { s.restore(); }
});

test('a day later the realtor may ask again, and an email that did not send does not use the day up', async () => {
  const s = installFakeStack({ tables: world(), user: USER });
  try {
    const first = await mintRequest(MINT);
    await upload(first.token, 'credit (Applicant D4D4).pdf', 'font'); await call(tenantFinalize, { token: first.token });
    const send = s.resend.emails.send;
    s.resend.emails.send = async () => { throw new Error('the mailer is down'); };
    const errors = console.error; console.error = () => {};
    let failed; try { failed = await call(askRoute, { linkId: 'J4' }); } finally { console.error = errors; s.resend.emails.send = send; }
    assert.equal(failed.code, 502); assert.equal(failed.body.error, 'The email did not send. Try again.');
    assert.equal(s.kv.values['fresh-ask:A4'], undefined, 'the mark is taken back');
    assert.equal((await call(askRoute, { linkId: 'J4' })).code, 200, 'so the same day still has its one email');
    assert.equal((await call(askRoute, { linkId: 'J4' })).code, 429);
    s.kv.clock.advance(86401);
    assert.equal((await call(askRoute, { linkId: 'J4' })).code, 200, 'the next day');
    assert.equal(s.resend.sent.length, 2);
  } finally { s.restore(); }
});

test('the realtor sees it as Checked for edits, apart from every verified label, and nothing of it reaches the landlord', () => {
  const ui = src('components/documentCheck/EditCheck.js');
  assert.match(ui, /eyebrow: CHECK_LABEL,/); assert.match(ui, /ask: FRESH_LABEL,/);
  assert.match(ui, /<button type="button" data-trent="listing\.askFresh" data-edit-ask="" className="ds-btn ds-btn-line"/, 'a real button');
  assert.match(ui, /<button type="button" data-trent="listing\.confirmFresh" data-edit-confirm=""/, 'and a confirm step');
  // No tick, no icon, no red, no ink instrument surface, none of the verified labels' marks.
  assert.doesNotMatch(ui.replace(/^\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, ''), /C\.red|redFill|redText|onRed|C\.inst|Icon|Tick|✓|data-verified|data-rentletter|CONFIRMED_HEADING|Employer confirmed/);
  const view = src('components/dashboard/ListingView.js');
  assert.match(view, /import EditCheck from '\.\.\/documentCheck\/EditCheck';/); assert.match(view, /<EditCheck applicant=\{a\} \/>/);
  assert.ok(view.indexOf('<EditCheck applicant={a} />') > view.indexOf('<RentletterCheck applicant={a}'), 'under the Rentletter check, in its own place');
  // The landlord: the report page, the PDF, the pasted text and the snapshot never read a check.
  for (const f of ['lib/reportSnapshot.js', 'lib/listingReportData.js', 'lib/reportText.js', 'lib/parties.js', 'components/dashboard/SendReportSheet.js', 'components/dashboard/sendReport.js', 'pages/api/listings/send-report.js', 'pages/api/listings/report-pdf.js', 'pages/api/listings/report-text.js', 'pages/api/report/pdf.js']) assert.doesNotMatch(src(f), /documentCheck|document_checks|Checked for edits|EditCheck/, f);
  // The upload route asks for the check after the file is held, for the applicant own upload.
  const route = src('pages/api/upload/analyze-file.js');
  assert.match(route, /if \(documentId && !rec\.partyId\) await checkUpload\(admin, \{ bytes: Buffer\.from\(data, 'base64'\), mime, document: run\.documents\[0\], application, profileId: listing\.profile_id, linkId: rec\.linkId, documentId \}\);/);
});

test('Trent presses neither button of the edit check', () => {
  for (const id of ['listing.askFresh', 'listing.confirmFresh']) {
    assert.ok(TRENT.NEVER_PRESS.includes(id), id); assert.equal(TRENT.neverPressed(id), true);
    const screen = { route: '/listing/L1', title: 'Listing', step: '', fields: [], actions: [{ id, label: 'Ask for a fresh download', confirm: false }] };
    assert.equal(JSON.stringify(TRENT.cleanSnapshot(screen)).includes(id), false, `${id} never leaves the page`);
    for (const tool of ['press', 'needsTap', 'highlight', 'fill']) {
      const out = TRENT.checkCalls([{ tool, id, value: 'x' }], screen);
      assert.equal((out.calls || []).length, 0, `${tool} ${id} is dropped`);
    }
  }
});
