// What a finished Rentletter check gives the landlord's report, and the rule on how it is said
// (lib/verification/questions.js, lib/reportSnapshot.js, lib/reportText.js,
// lib/landlordReportPdf.js, pages/r/[token].js, components/verification):
//   plain facts only, under the heading Confirmed by Rentletter
//   never an amount of income, the kind of income or the type of a document
//   never the colour, the icon or the place of the realtor's own Employer confirmed, nor of any
//     verified label, and never the word verified
//   a report that was sent keeps the check exactly as it was when it was sent
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes, fakeCtx } from './helpers/fakeStack.mjs';
import { verificationRules, verificationTables } from './helpers/fakeVerification.mjs';
import { tables, USER } from './routes/fixture.mjs';

const Q = await import('../lib/verification/questions.js');
const { buildSnapshot, forLandlordPage } = await import('../lib/reportSnapshot.js');
const { reportText } = await import('../lib/reportText.js');
const { reportLines, buildLandlordReportPdf } = await import('../lib/landlordReportPdf.js');
const { loadReportContext } = await import('../lib/listingReportData.js');
const { giveConsent, withdrawConsent } = await import('../lib/verification/consent.js');
const { grantCredits } = await import('../lib/verification/credits.js');
const { requestCheck, saveAnswers, setPhone, addAttempt, finishCheck } = await import('../lib/verification/checks.js');
const sendReport = (await import('../pages/api/listings/send-report.js')).default;
const page = await import('../pages/r/[token].js');
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/[^\n]*/g, '$1'); // without its comments

const answers = (map) => Object.entries(map).map(([question, answer]) => ({ question, answer, party: Q.questionOf(question).party }));
const FULL = { works_there_now: 'yes', start_date: 'March 2023', role_title: 'Shift supervisor', hours: 'full_time', rented_from: '2021', rented_to: '2024', paid_on_time: 'yes', proper_notice: 'yes', rent_again: 'yes', open_dispute: 'None' };

test('the facts: the prompt\'s own two lines, word for word, and what each answer adds', () => {
  const facts = (map, status = 'done') => Q.confirmedFacts({ status, answers: answers(map) });
  assert.deepEqual(facts({ works_there_now: 'yes', start_date: 'March 2023' }), ['Currently employed there, since March 2023']);
  assert.deepEqual(facts({ rented_from: '2021', rented_to: '2024', paid_on_time: 'yes' }), ['Rented 2021 to 2024, paid on time']);
  assert.deepEqual(facts(FULL), ['Currently employed there, since March 2023, full time', 'Rented 2021 to 2024, paid on time, proper notice given, would rent to them again']);
  assert.deepEqual(facts({ works_there_now: 'yes', hours: 'part_time' }), ['Currently employed there, part time']);
  assert.deepEqual(facts({ works_there_now: 'no', start_date: 'March 2023' }), ['The employer said they do not work there now']);
  assert.deepEqual(facts({ works_there_now: 'declined', hours: 'full_time' }), [], 'an employer who would not say gives no line');
  assert.deepEqual(facts({ rented_from: '2022', rented_to: 'now', paid_on_time: 'no', rent_again: 'no', open_dispute: 'Unpaid last month' }), ['Renting since 2022, rent was not always on time, would not rent to them again, an open dispute was mentioned']);
  assert.deepEqual(facts({}), []);
  // Only a check that is done says anything.
  for (const status of ['requested', 'in_progress', 'could_not_complete', 'withdrawn']) assert.deepEqual(facts(FULL, status), [], status);
  assert.equal(Q.CONFIRMED_HEADING, 'Confirmed by Rentletter');
});

test('never an amount of income, the kind of income or a document: not asked, not recorded, not shown', () => {
  // The questions: none about pay, and the role is never part of a landlord's fact.
  const keys = Q.PARTIES.flatMap((p) => Q.QUESTIONS[p].map((q) => q.key));
  assert.deepEqual(keys, ['works_there_now', 'start_date', 'role_title', 'hours', 'rented_from', 'rented_to', 'paid_on_time', 'proper_notice', 'rent_again', 'open_dispute']);
  const asked = JSON.stringify([Q.QUESTIONS, Q.SCRIPTS]);
  assert.doesNotMatch(asked, /income|salary|wage|earn|how much|pay stub|paystub|T4|document|bank/i, 'no question and no script asks about money or documents');
  assert.match(Q.SCRIPTS.employer.opening, /I will not ask anything about pay\./);
  // An amount typed into an employer's answer is refused, however it is written.
  for (const v of ['$85,000', 'Clerk at 85k', '70000 dollars', '85,000 a year', 'CAD 90000']) { assert.ok(Q.hasAmount(v), v); assert.ok(Q.cleanAnswer('role_title', v).error, v); }
  for (const v of ['Shift supervisor', 'March 2023', 'Level 3 analyst', 'Since 2021']) assert.equal(Q.hasAmount(v), false, v);
  // An amount that reached an answer some other way never reaches a fact.
  assert.deepEqual(Q.confirmedFacts({ status: 'done', answers: answers({ works_there_now: 'yes', start_date: '2023, at $85,000' }) }), ['Currently employed there']);
  assert.equal(Q.snapshotCheck({ status: 'done', facts: ['Currently employed there, paid $85,000'], finishedAt: 'x' }), null, 'nor a snapshot');
  // Whatever the answers, a fact is built from these words alone, and the role title is not among them.
  const every = Q.confirmedFacts({ status: 'done', answers: answers({ ...FULL, role_title: 'Senior Payroll Analyst' }) }).join(' ');
  assert.doesNotMatch(every, /Payroll|Analyst|income|salary|\$|\d{5}|employment letter|pay stub|document/i);
});

const world = () => ({ ...tables(), ...verificationTables() });
async function doneCheck(s, link = 'J1', app = 'A1', map = FULL) {
  await giveConsent(s.db, app);
  const made = await requestCheck(s.db, { profileId: USER.id, linkId: link });
  await setPhone(s.db, made.checkId, { party: 'employer', phone: '416 555 0100', source: 'independent' });
  await setPhone(s.db, made.checkId, { party: 'landlord', phone: '416 555 0188', source: 'applicant' });
  await addAttempt(s.db, made.checkId, { party: 'employer', outcome: 'voicemail', note: 'Left a message' });
  await addAttempt(s.db, made.checkId, { party: 'employer', outcome: 'reached' });
  await saveAnswers(s.db, made.checkId, map);
  await finishCheck(s.db, made.checkId, { result: 'done' });
  return made.checkId;
}
async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, isEvalSupported: false, useSystemFonts: false }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages; p++) { const c = await (await doc.getPage(p)).getTextContent(); text += `${c.items.map((i) => i.str).join(' ')}\n`; }
  await doc.destroy();
  return text;
}

test('the realtor sees every answer, where each number came from and the attempts; the landlord sees plain facts under Confirmed by Rentletter, on the page, in the PDF and in the text, with no income of the check\'s', async () => {
  const s = installFakeStack({ tables: world(), user: USER }); s.db.rules.push(verificationRules());
  try {
    await grantCredits(s.db, { profileId: USER.id, amount: 5, days: 90 });
    await doneCheck(s);
    const ctx = await loadReportContext(s.db, s.db, 'L1', USER.id);
    const a1 = ctx.active.find((a) => a.linkId === 'J1');
    // 7a: the realtor's copy
    const c = a1.rentletter.check;
    assert.equal(c.status, 'done');
    const [employer, landlord] = c.parties;
    assert.deepEqual(employer.answers.map((x) => [x.label, x.answer]), [['Works there now', 'Yes'], ['Start date', 'March 2023'], ['Role', 'Shift supervisor'], ['Full time or part time', 'Full time']]);
    assert.deepEqual(landlord.answers.map((x) => x.answer), ['2021', '2024', 'Yes', 'Yes', 'Yes', 'None']);
    assert.deepEqual([employer.phoneSource, landlord.phoneSource], ['Found independently', 'From the applicant'], 'the source of each number');
    assert.deepEqual([employer.attempts, landlord.attempts], ['2 calls: voicemail, then reached', ''], 'the attempts in summary');
    assert.doesNotMatch(JSON.stringify(c), /416 555|Left a message/, 'the numbers themselves and the founder\'s notes stay in the office');
    // 7b: the snapshot, the page, the text and the PDF
    const payload = buildSnapshot({ listing: ctx.listing, applicants: ctx.active, profile: ctx.profile });
    const row = payload.applicants.find((a) => a.linkId === 'J1');
    assert.deepEqual(Object.keys(row.rentletter).sort(), ['facts', 'finishedAt']);
    assert.deepEqual(row.rentletter.facts, ['Currently employed there, since March 2023, full time', 'Rented 2021 to 2024, paid on time, proper notice given, would rent to them again']);
    for (const other of payload.applicants.filter((a) => a.linkId !== 'J1')) assert.equal(other.rentletter, null, 'an applicant with no finished check has nothing');
    const shown = forLandlordPage(payload).applicants.find((a) => a.rank === row.rank);
    assert.deepEqual(shown.rentletter, row.rentletter, 'the landlord\'s page receives the same facts');
    const text = reportText(payload);
    assert.ok(text.includes('   Confirmed by Rentletter: Currently employed there, since March 2023, full time. Rented 2021 to 2024, paid on time, proper notice given, would rent to them again.'));
    assert.equal(text.split('Confirmed by Rentletter').length - 1, 1, 'once, for the one applicant');
    const block = reportLines(payload).blocks.find((b) => b.rank === String(row.rank));
    assert.deepEqual(block.rentletter, ['Confirmed by Rentletter', ...row.rentletter.facts]);
    const pdf = await pdfText(await buildLandlordReportPdf({ payload }));
    assert.match(pdf, /C O N F I R M E D\s+B Y\s+R E N T L E T T E R/, 'the heading, in the small tracked capitals of the PDF\'s labels'); assert.ok(pdf.includes('Currently employed there, since March 2023, full time'));
    // No income, no kind of income and no document comes from the check: taking the check away
    // removes nothing but its own lines, and those lines hold none of them.
    const without = buildSnapshot({ listing: ctx.listing, applicants: ctx.active.map((a) => ({ ...a, application: a.application, rentletter: undefined })), profile: ctx.profile });
    const own = [row.rentletter.facts.join('\n'), block.rentletter.join('\n'), text.split('\n').find((l) => l.includes('Confirmed by Rentletter'))].join('\n');
    assert.doesNotMatch(own, /\$|\d{5,}|income|salary|employment|self.employed|pension|pay stub|\bletter\b|\bT4\b|document|Shift supervisor/i);
    assert.equal(reportText(without).split('\n').length, text.split('\n').length - 1, 'the check adds one line to the text and changes no other');
    assert.deepEqual(reportText(without).split('\n'), text.split('\n').filter((l) => !l.includes('Confirmed by Rentletter')));
  } finally { s.restore(); }
});

test('a sent report keeps the check exactly as it was when sent: a later check, a withdrawal or a new answer changes nothing in it', async () => {
  const s = installFakeStack({ tables: world(), user: USER }); s.db.rules.push(verificationRules());
  try {
    await grantCredits(s.db, { profileId: USER.id, amount: 5, days: 90 });
    await doneCheck(s);
    const res = fakeRes(); await sendReport(fakeReq({ body: { listingId: 'L1' } }), res);
    assert.equal(res.code, 200);
    const stored = s.db.tables.report_snapshots.at(-1);
    const frozen = JSON.stringify(stored.payload);
    const kept = stored.payload.applicants.find((a) => a.rentletter);
    assert.deepEqual(kept.rentletter.facts, ['Currently employed there, since March 2023, full time', 'Rented 2021 to 2024, paid on time, proper notice given, would rent to them again']);
    // Afterwards: a second check on the same applicant with other answers, then the consent withdrawn.
    await doneCheck(s, 'J1', 'A1', { works_there_now: 'no', rented_from: '2019', rented_to: '2020', paid_on_time: 'no' });
    await withdrawConsent(s.db, 'A1');
    assert.equal(JSON.stringify(s.db.tables.report_snapshots.at(-1).payload), frozen, 'the stored report is byte for byte what was sent');
    const r = await page.getServerSideProps(fakeCtx({ params: { token: stored.token } }));
    const onPage = r.props.payload.applicants.find((a) => a.rentletter);
    assert.deepEqual(onPage.rentletter, kept.rentletter, 'and the landlord\'s page shows it as sent');
    // A report sent now carries the newer check.
    const ctx = await loadReportContext(s.db, s.db, 'L1', USER.id);
    const now = buildSnapshot({ listing: ctx.listing, applicants: ctx.active, profile: ctx.profile }).applicants.find((a) => a.linkId === 'J1');
    assert.deepEqual(now.rentletter.facts, ['The employer said they do not work there now', 'Rented 2019 to 2020, rent was not always on time']);
    // A report frozen before there were checks has no such key, and every surface reads it as before.
    const old = JSON.parse(frozen); for (const a of old.applicants) delete a.rentletter;
    assert.doesNotMatch(reportText(old), /Confirmed by Rentletter/);
    assert.ok(reportLines(old).blocks.every((b) => b.rentletter.length === 0));
  } finally { s.restore(); }
});

test('Confirmed by Rentletter is never said or drawn as the realtor\'s own confirmation, or as verified', () => {
  // The word: nothing a realtor, a landlord or a tenant reads about a check says verified.
  const said = [Q.CONFIRMED_HEADING, ...Object.values(Q.CHECK_STATUS), Q.WITHDRAWN_LINE, Q.incompleteLine('x'), ...Q.confirmedFacts({ status: 'done', answers: answers(FULL) }), Q.rentletterText({ facts: ['a'] })];
  for (const line of said) assert.doesNotMatch(line, /verif/i, line);
  for (const p of ['components/verification/ConfirmedByRentletter.js', 'components/verification/RentletterCheck.js', 'components/verification/ConsentBox.js', 'components/verification/ConsentCard.js', 'components/verification/ConsentWithdraw.js', 'lib/verification/emails.js', 'lib/verification/notices.js', 'lib/verification/questions.js']) {
    const strings = [...code(p).matchAll(/'([^'\n]{3,})'|`([^`]{3,})`|>([^<>{}\n]{3,})</g)].map((m) => m[1] || m[2] || m[3]).join('\n');
    assert.doesNotMatch(strings, /\bverif(y|ied|ies|ication)\b(?![./])/i, `${p}: no copy says verified`);
  }
  const eventTypes = src('lib/eventTypes.js');
  for (const t of ['verification_done', 'verification_incomplete', 'verification_withdrawn']) assert.doesNotMatch(eventTypes.split(`case '${t}':`)[1].split('\n')[0], /verif/i, `${t}: the bell's line`);

  // The colour and the icon: the landlord's block and the realtor's block carry no tick, no icon
  // and no red; they sit on the ink instrument surface.
  for (const p of ['components/verification/ConfirmedByRentletter.js']) {
    const c = code(p);
    assert.doesNotMatch(c, /Icon|C\.red|C\.redFill|C\.redText|redBright|TickMeter|StatusPills|name="check"/, `${p}: no tick, no icon, no red`);
    assert.match(c, /background: C\.inst,/); assert.match(c, /color: C\.instText/);
  }
  const ui = code('components/verification/RentletterCheck.js');
  const result = ui.slice(ui.indexOf('export function CheckResult'), ui.indexOf('export default function RentletterCheck'));
  assert.doesNotMatch(result, /Icon|C\.red|redBright|TickMeter|StatusPills|name="check"/, 'the realtor\'s result block: no tick, no icon, no red');
  assert.match(result, /background: C\.inst,/);
  // The realtor's own Employer confirmed, for comparison: a red tick inside the checklist's own button.
  const checklist = code('components/dashboard/ScreeningChecklist.js');
  assert.match(checklist, /<Icon name="check" size=\{14\} color=\{C\.red\} strokeWidth=\{2\.5\} \/><span>\{row\.done \|\| 'Confirmed'\}/);
  assert.doesNotMatch(checklist, /Rentletter check|CONFIRMED_HEADING|rentletter/i, 'the checklist holds nothing of a Rentletter check');

  // The place, on the landlord's page: the realtor's confirmed line sits above the numbers; the
  // rules with their red ticks come next; Confirmed by Rentletter is a block of its own after both.
  const r = code('pages/r/[token].js');
  const at = (needle) => { const i = r.indexOf(needle); assert.ok(i > 0, needle); return i; };
  assert.ok(at('{a.confirmedLine ?') < at('className="num rl-nums"'), 'the realtor\'s line is above the numbers');
  assert.ok(at('aria-label="Against the criteria"') < at('<ConfirmedByRentletter rentletter={a.rentletter} province={province} />'), 'ours is under the rules');
  assert.ok(at('<ConfirmedByRentletter') > at('data-verified-meaning'), 'and nowhere near what verified means');
  assert.equal(r.split('<ConfirmedByRentletter').length - 1, 1);
  // On the realtor's page: under the screening checklist, never inside it or on the collapsed card.
  const lv = code('components/dashboard/ListingView.js');
  assert.ok(lv.indexOf('<ScreeningChecklist applicant={a}') < lv.indexOf('<RentletterCheck applicant={a}') && lv.indexOf('<RentletterCheck applicant={a}') < lv.indexOf('<ApplicantDocIntel'), 'between the checklist and the documents');
  assert.equal(lv.split('<RentletterCheck').length - 1, 1);
  // In the PDF: the realtor's confirmed line carries the tick; ours is drawn after everything else in the block, with none.
  const pdf = code('lib/landlordReportPdf.js');
  const ours = pdf.slice(pdf.indexOf('if ((b.rentletter || []).length) {\n      y -= 6 + 8;'), pdf.indexOf('y -= 14; hair(y);'));
  assert.ok(ours.length > 50 && !/tick\(|RED|drawCircle/.test(ours), 'no tick and no red in the PDF\'s block');
  assert.match(pdf, /if \(b\.confirmed\) \{ wrapWidth\(b\.confirmed[\s\S]{0,80}tick\(M, y \+ 1\)/, 'the tick stays the realtor\'s');
  assert.ok(pdf.indexOf('if (b.confirmed) {') < pdf.indexOf('if ((b.rentletter || []).length) {\n      y -= 6 + 8;'));
  // A check never makes an applicant verified: Fit and the report's verified count never read it.
  for (const p of ['lib/fitScore.js', 'lib/deriveScorecard.js', 'lib/applicantState.js', 'lib/applicantSynthesis.js', 'lib/stateLabels.js', 'lib/listingStateLine.js']) assert.doesNotMatch(src(p), /\.rentletter\b|verification\/(checks|questions|credits|consent)/, `${p} never reads a Rentletter check`);
});

test('the Verification section: one heading over the Rentletter check, Document matching and Checked for edits, in that order, each keeping its own place', () => {
  const V = src('components/verification/VerificationSection.js');
  assert.match(V, /export const VERIFICATION_ORDER = Object\.freeze\(\['rentletter', 'matching', 'edits'\]\);/);
  assert.match(V, /heading: 'Verification',/); assert.match(V, /matching: 'Document matching',/);
  assert.match(V, /<h3 id=\{id\} data-verification-heading=""/, 'one heading, a real one');
  // The section only groups: no tick, no icon, no red, no ink surface and no verified label of its own.
  assert.doesNotMatch(code('components/verification/VerificationSection.js'), /C\.red|redFill|redText|onRed|C\.inst|inkFill|Icon|Tick|✓|data-verified|Employer confirmed|CONFIRMED_HEADING/);
  // On the realtor's page: after the screening checklist, where the realtor's own Employer confirmed
  // lives, and holding the three items in order and nothing of the checklist.
  const lv = code('components/dashboard/ListingView.js');
  const open = lv.indexOf('<VerificationSection linkId={a.linkId}'); const close = lv.indexOf('</VerificationSection>');
  assert.ok(open > 0 && close > open); assert.equal(lv.split('<VerificationSection').length - 1, 1);
  assert.ok(lv.indexOf('<ScreeningChecklist applicant={a}') < open, 'the realtor\'s own checks stay above it');
  const inside = lv.slice(open, close);
  const order = ['<RentletterCheck applicant={a}', '<ApplicantDocIntel', '<EditCheck applicant={a} />'].map((n) => inside.indexOf(n));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], `in order: ${order.join(', ')}`);
  assert.ok(inside.indexOf('data-sample-check') < inside.indexOf('<ApplicantDocIntel'), 'the sample\'s finished check sits in the first place too');
  assert.doesNotMatch(inside, /ScreeningChecklist|Employer confirmed|data-verified|SharedProfile|prescreen/, 'nothing else is in it');
  // Each item marks its own place, and each keeps its own label.
  assert.match(src('components/verification/RentletterCheck.js'), /data-verification-item="rentletter"/);
  assert.match(src('components/dashboard/ApplicantDocIntel.js'), /<div data-verification-item="matching"[^>]*>\n\s*<VerificationLabel>\{VERIFICATION_COPY\.matching\}<\/VerificationLabel>/);
  assert.equal((src('components/documentCheck/EditCheck.js').match(/<div data-edit-(idle=""|check=\{latest\.result\} data-edit-count=\{checks\.length\}) data-verification-item="edits"/g) || []).length, 2, 'with a result and without one');
  // An item that has not run: one plain line of what it is and how it starts, and a real button where there is an action.
  const idle = [...V.slice(V.indexOf('idle: Object.freeze({')).matchAll(/^\s+(rentletter|matching): '((?:[^'\\]|\\.)*)',$/gm)].map((m) => m[2]);
  assert.equal(idle.length, 2);
  const edits = (src('components/documentCheck/EditCheck.js').match(/^\s+idle: '((?:[^'\\]|\\.)*)',$/m) || [])[1];
  assert.ok(edits, 'Checked for edits holds its own line');
  for (const line of [...idle, edits]) {
    assert.ok(line.length <= 140, line);
    assert.doesNotMatch(line, /\b(AI|fake\w*|fraud\w*|forg\w*|verif\w*)\b/i, line); assert.doesNotMatch(line, /[–—]|\w - \w/, line); assert.doesNotMatch(line, /Ontario|British Columbia|\bBC\b/, line);
    assert.doesNotMatch(line, /\$|\bsalary\b|\bincome\b|pay stub/i, line);
  }
  assert.match(src('components/verification/RentletterCheck.js'), /\{!check \? <VerificationIdle kind="rentletter" \/> : null\}/);
  assert.match(src('components/dashboard/ApplicantDocIntel.js'), /<button type="button" data-matching-add="" className="ds-btn ds-btn-line" onClick=\{\(\) => setOpen\(true\)\}>\{VERIFICATION_COPY\.addDocuments\}<\/button>/, 'Add documents is a real button');
  assert.match(src('components/documentCheck/EditCheck.js'), /<p data-verification-idle="edits"/);
  // The Rentletter result is still headed Confirmed by Rentletter, and the section's own heading is never put on it.
  assert.equal(Q.CONFIRMED_HEADING, 'Confirmed by Rentletter');
  assert.doesNotMatch(code('components/verification/ConfirmedByRentletter.js'), /VERIFICATION_COPY|Verification\b(?!Section)/);
});
