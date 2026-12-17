// The source check through its routes, over the fake stack (tests/helpers/fakeSourceCheck.mjs
// holds the database's rules and stands in for the web): when it runs, that the realtor never
// waits for it, the limits a check and a day hold, that a failure never blocks the Rentletter
// check, who may read what, and that nothing of it reaches a landlord. No test reaches a host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from '../helpers/fakeStack.mjs';
import { verificationRules, verificationTables } from '../helpers/fakeVerification.mjs';
import { sourceCheckRules, sourceCheckTables, webAnswer, answerWith } from '../helpers/fakeSourceCheck.mjs';
import { tables, USER, OTHER } from './fixture.mjs';

const { grantCredits } = await import('../../lib/verification/credits.js');
const { giveConsent } = await import('../../lib/verification/consent.js');
const { setPhone, saveAnswers, finishCheck } = await import('../../lib/verification/checks.js');
const { createAdminSession, ADMIN_COOKIE } = await import('../../lib/adminAuth.js');
const requestRoute = (await import('../../pages/api/verification/request.js')).default;
const officeRoute = (await import('../../pages/api/sourceCheck/office.js')).default;
const findingsRoute = (await import('../../pages/api/sourceCheck/findings.js')).default;
const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = [{ url: 'https://registry.example/employer-a1a1', title: 'Employer A1A1' }, { url: 'https://employer-a1a1.example/contact', title: 'Contact us' }];
const FOUND = [
  { party: 'employer', kind: 'registered', confidence: 'found', source_url: PAGES[0].url, registered: '2014' },
  { party: 'employer', kind: 'website', confidence: 'found', source_url: PAGES[1].url },
  { party: 'employer', kind: 'phone', confidence: 'found', source_url: PAGES[1].url, phone: '416 555 0100' },
];

// A realtor with credits, two applicants who consented, db/036 and (unless told) db/041 in place.
async function world({ user = USER, on = true, table = true, cap = null } = {}) {
  const t = { ...tables(), ...verificationTables(), ...(table ? sourceCheckTables() : {}) };
  const s = installFakeStack({ tables: t, user, env: { ADMIN_PASSWORD: 'office-password-for-tests', SOURCE_CHECK_ENABLED: on ? '1' : null, SOURCE_CHECK_DAILY_CAP: cap } });
  s.db.rules.push(verificationRules(), sourceCheckRules());
  await grantCredits(s.db, { profileId: USER.id, amount: 10 });
  await giveConsent(s.db, 'A1'); await giveConsent(s.db, 'A2');
  s.asked = answerWith(s, () => webAnswer({ pages: PAGES, findings: FOUND, searches: 3 }));
  s.office = `${ADMIN_COOKIE}=${encodeURIComponent(await createAdminSession())}`;
  return s;
}
const done = (s) => { s.restore(); delete process.env.SOURCE_CHECK_ENABLED; delete process.env.SOURCE_CHECK_DAILY_CAP; };
const as = (s, user) => { const o = installFakeStack({ tables: s.db.tables, user, kv: s.kv, env: { ADMIN_PASSWORD: 'office-password-for-tests' } }); o.db.rules.push(verificationRules(), sourceCheckRules()); return o; };
const call = async (route, { method = 'GET', body = null, query = {}, cookie = '' } = {}) => { const res = fakeRes(); await route(fakeReq({ method, body, query, headers: cookie ? { cookie } : {} }), res); return res; };
const request = (linkId) => call(requestRoute, { method: 'POST', body: { linkId } });
const runs = (s) => s.db.tables.source_check_runs || [];
// The run goes on after the request was answered: wait for the state, never for a time.
const settled = async (s, count) => { for (let i = 0; i < 400; i += 1) { if (runs(s).length >= count && !runs(s).some((r) => r.status === 'running')) return; await sleep(5); } throw new Error(`the run did not settle: ${JSON.stringify(runs(s).map((r) => r.status))}`); };
const founder = (s, id) => call(officeRoute, { query: { id }, cookie: s.office });
const again = (s, id) => call(officeRoute, { method: 'POST', body: { action: 'run', id }, cookie: s.office });
const finish = async (s, id) => { await setPhone(s.db, id, { party: 'employer', phone: '416 555 0100', source: 'independent' }); await saveAnswers(s.db, id, { works_there_now: 'yes' }); return finishCheck(s.db, id, { result: 'done' }); };

test('switched off: a request starts nothing, the model is never asked, and neither screen is told anything', async () => {
  const s = await world({ on: false });
  try {
    const r = await request('J1');
    assert.deepEqual([r.code, r.body.state], [200, 'requested']);
    await sleep(40);
    assert.equal(runs(s).length, 0, 'no run'); assert.equal(s.asked.length, 0, 'no request to the model, so no cost');
    assert.equal(s.db.queries.filter((q) => /source_check/.test(q.table)).length, 0, 'the table and its function are not even read');
    const f = await founder(s, r.body.checkId);
    assert.deepEqual([f.code, f.body], [200, { on: false }]);
    assert.equal((await again(s, r.body.checkId)).code, 404, 'Run again is not there');
    assert.deepEqual((await call(findingsRoute, { query: { linkId: 'J1' } })).body, { on: false });
    assert.equal(runs(s).length, 0); assert.equal(s.asked.length, 0);
  } finally { done(s); }
});

test('switched on: the request is answered first, the run goes on behind it, and only a request that spent its credit starts one', async () => {
  const s = await world();
  try {
    // The web is held until the request has answered.
    let release = null; const gate = new Promise((resolve) => { release = resolve; });
    s.asked = answerWith(s, async () => { await gate; return webAnswer({ pages: PAGES, findings: FOUND, searches: 3 }); });
    const r = await request('J1');
    assert.deepEqual([r.code, r.ended, r.body.state, r.body.balance], [200, true, 'requested', 9], 'answered while the run has not finished');
    for (let i = 0; i < 200 && !runs(s).length; i += 1) await sleep(5);
    assert.deepEqual(runs(s).map((x) => [x.check_id, x.run_number, x.status]), [[r.body.checkId, 1, 'running']]);
    assert.equal(s.db.tables.verification_checks[0].status, 'requested', 'the check itself is untouched');
    release(); await settled(s, 1);
    const row = runs(s)[0];
    assert.deepEqual([row.status, row.searches, row.model, row.findings.length, row.sources], ['done', 3, 'claude-sonnet-5-5', 4, PAGES.map((p) => p.url)]);
    assert.ok(row.finished_at);
    // What is stored: the employer and the landlord, never the tenant.
    assert.doesNotMatch(JSON.stringify(row), /Applicant A1A1|a1@example|416 555 0111|owner_token|OWNERTO|92000/i);
    assert.deepEqual(row.findings.map((f) => f.statement), ['A registered business by this name was found, registered about 2014.', 'A public website for this business was found.', 'A public phone number for this business was found: 416 555 0100.', 'Private landlord, not researched']);
    assert.equal(s.asked.length, 1);
    assert.doesNotMatch(JSON.stringify(s.asked[0]), /Applicant A1A1|A\. Owner|a1@example|416 555 0111/, 'the tenant and the private landlord are not in what was sent');
    // A second tap gets the same check back and starts nothing.
    const twice = await request('J1'); await sleep(40);
    assert.deepEqual([twice.body.state, runs(s).length, s.asked.length], ['already', 1, 1]);
    // No consent, no credit spent, no run.
    const none = await request('J4'); await sleep(40);
    assert.deepEqual([none.code, none.body.code, runs(s).length], [409, 'no_consent', 1]);
  } finally { done(s); }
});

test('the founder\'s panel: the findings, the public number, and Run again once', async () => {
  const s = await world();
  try {
    const r = await request('J1'); await settled(s, 1);
    const id = r.body.checkId;
    assert.equal((await call(officeRoute, { query: { id } })).code, 401, 'no founder session: refused');
    assert.equal((await call(officeRoute, { method: 'POST', body: { action: 'run', id } })).code, 401);
    const v = (await founder(s, id)).body;
    assert.deepEqual([v.on, v.state, v.line, v.canRun, v.again], [true, 'done', '', true, true]);
    assert.deepEqual(v.numbers, [{ party: 'employer', phone: '416 555 0100', confidence: 'found', url: PAGES[1].url, host: 'employer-a1a1.example' }]);
    assert.deepEqual(v.findings.map((f) => [f.kind, f.confidence, f.host]), [['registered', 'found', 'registry.example'], ['website', 'found', 'employer-a1a1.example'], ['phone', 'found', 'employer-a1a1.example'], ['not_researched', null, null]]);
    // Run again: one more, and then no more.
    const second = (await again(s, id)).body;
    assert.deepEqual([runs(s).map((x) => [x.run_number, x.status]), second.canRun, s.asked.length], [[[1, 'done'], [2, 'done']], false, 2]);
    const third = await again(s, id);
    assert.deepEqual([third.code, third.body.canRun, runs(s).length, s.asked.length], [200, false, 2, 2], 'a third run is refused by the database and nothing is asked');
    assert.equal((await call(officeRoute, { method: 'POST', body: { action: 'delete', id }, cookie: s.office })).code, 400);
    assert.equal((await call(officeRoute, { query: { id: 'no such; id' }, cookie: s.office })).code, 400);
    // A finished run never changes.
    const { error } = await s.db.from('source_check_runs').update({ status: 'done', findings: [{ statement: 'rewritten' }] }).eq('id', runs(s)[0].id);
    assert.match(error.message, /a finished run never changes/);
  } finally { done(s); }
});

test('the daily cap: past it nothing is asked, the row says Not run, daily limit, and the check is worked as today', async () => {
  const s = await world({ cap: '1' });
  try {
    const first = await request('J1'); await settled(s, 1);
    const second = await request('J2');
    for (let i = 0; i < 200 && runs(s).length < 2; i += 1) await sleep(5);
    assert.deepEqual(runs(s).map((x) => [x.run_number, x.status]), [[1, 'done'], [0, 'daily_limit']]);
    assert.equal(s.asked.length, 1, 'the second check asked the model nothing');
    const v = (await founder(s, second.body.checkId)).body;
    assert.deepEqual([v.state, v.line, v.findings, v.numbers], ['daily_limit', 'Not run, daily limit', [], []]);
    // Run again on the first is held by the same cap; the second can still be finished by phone.
    const held = (await again(s, first.body.checkId)).body;
    assert.deepEqual([held.state, runs(s).filter((x) => x.run_number > 0).length, s.asked.length], ['done', 1, 1]);
    assert.equal((await finish(s, second.body.checkId)).status, 200, 'the check is finished all the same');
  } finally { done(s); }
});

test('a failure never blocks the check: the request answers, the run says it did not complete, and the check is finished by phone', async () => {
  const s = await world();
  try {
    s.asked = answerWith(s, () => { throw Object.assign(new Error('overloaded'), { status: 529 }); });
    const r = await request('J1');
    assert.deepEqual([r.code, r.body.state], [200, 'requested']);
    await settled(s, 1);
    assert.deepEqual(runs(s).map((x) => [x.status, x.findings, x.sources]), [['failed', [], []]]);
    const v = (await founder(s, r.body.checkId)).body;
    assert.deepEqual([v.state, v.line, v.canRun, v.again], ['failed', "Source check didn't complete", true, true]);
    // An answer that is not the shape fails the same way; then both runs are used.
    s.asked = answerWith(s, () => webAnswer({ pages: PAGES, text: 'The employer looks fine to me.' }));
    assert.deepEqual([(await again(s, r.body.checkId)).body.state, runs(s).map((x) => x.status)], ['failed', ['failed', 'failed']]);
    assert.equal((await finish(s, r.body.checkId)).status, 200);
    // The realtor, with the check done and no run that completed: nothing to show.
    assert.deepEqual((await call(findingsRoute, { query: { linkId: 'J1' } })).body, { on: true, show: false });
    // A run the server was stopped under: still marked running after three minutes, it reads as not completed.
    const t = await request('J2'); await settled(s, 3);
    const { stateOf } = await import('../../lib/sourceCheck/read.js');
    const stuck = { run_number: 1, status: 'running', started_at: new Date(Date.now() - 4 * 60000).toISOString() };
    assert.equal(stateOf([stuck]).state, 'failed'); assert.equal(stateOf([{ ...stuck, started_at: new Date().toISOString() }]).state, 'running');
    assert.ok(t.body.checkId);
  } finally { done(s); }
});

test('the realtor reads the findings only once their own check is done, and never another realtor\'s', async () => {
  const s = await world();
  try {
    const r = await request('J1'); await settled(s, 1);
    assert.deepEqual((await call(findingsRoute, { query: { linkId: 'J1' } })).body, { on: true, show: false }, 'not before the founder marks the check done');
    assert.equal((await finish(s, r.body.checkId)).status, 200);
    const mine = (await call(findingsRoute, { query: { linkId: 'J1' } })).body;
    assert.deepEqual([mine.on, mine.show], [true, true]);
    assert.deepEqual(mine.findings.map((f) => f.statement), runs(s)[0].findings.map((f) => f.statement));
    assert.deepEqual(mine.called, [{ party: 'employer', label: 'Employer', phone: '416 555 0100', source: 'Found independently' }, { party: 'landlord', label: 'Previous landlord', phone: '', source: '' }]);
    assert.doesNotMatch(JSON.stringify(mine), /owner_token|strength|score|annual_income|92000/i);
    assert.deepEqual((await call(findingsRoute, { query: { linkId: 'J2' } })).body, { on: true, show: false }, 'an applicant with no check shows nothing');
    assert.equal((await call(findingsRoute, { method: 'POST', query: { linkId: 'J1' } })).code, 405);
    assert.equal((await call(findingsRoute, {})).code, 400);
    // The other realtor: refused by ownership for J1, and their own applicant shows nothing of it.
    const o = as(s, OTHER);
    try {
      const theirs = await call(findingsRoute, { query: { linkId: 'J1' } });
      assert.deepEqual([theirs.code, theirs.body], [403, { error: 'Not your applicant.' }]);
      assert.deepEqual((await call(findingsRoute, { query: { linkId: 'J9' } })).body, { on: true, show: false });
      assert.equal((await call(findingsRoute, { query: { linkId: 'J404' } })).code, 404);
    } finally { o.restore(); }
    // Nobody signed in.
    const out = as(s, null);
    try { assert.equal((await call(findingsRoute, { query: { linkId: 'J1' } })).code, 401); } finally { out.restore(); }
  } finally { done(s); }
});

test('before db/041 has run: the request works, nothing shows, and the server says so once', async () => {
  const s = await world({ table: false });
  const said = []; const warn = console.warn; console.warn = (...a) => { said.push(a.join(' ')); };
  try {
    const r = await request('J1');
    assert.deepEqual([r.code, r.body.state], [200, 'requested']);
    await sleep(60);
    assert.equal(s.asked.length, 0, 'nothing is asked of the model');
    assert.deepEqual((await founder(s, r.body.checkId)).body, { on: false });
    assert.equal((await finish(s, r.body.checkId)).status, 200);
    assert.deepEqual((await call(findingsRoute, { query: { linkId: 'J1' } })).body, { on: false });
    await request('J2'); await sleep(60);
    assert.ok(said.filter((l) => /\[source check\] table not set up \(run db\/041-source-check\.sql\)/.test(l)).length <= 1, 'one line at most');
  } finally { console.warn = warn; done(s); }
});

test('nothing of it reaches a landlord, a rank or Trent: the report, the PDF, the pasted text, the snapshot and Fit never read it', () => {
  for (const p of ['lib/reportText.js', 'lib/reportSnapshot.js', 'lib/landlordReportPdf.js', 'lib/parties.js', 'pages/r/[token].js', 'lib/fitScore.js', 'lib/deriveScorecard.js', 'lib/applicantState.js', 'lib/applicantSynthesis.js', 'lib/verification/questions.js', 'lib/verification/checks.js', 'lib/trent/rules.js', 'lib/trent/registry.js']) {
    assert.doesNotMatch(src(p), /sourceCheck|source_check|Source check/, `${p} never reads the source check`);
  }
  // The request route starts it after its answer, for a request that spent its credit alone.
  const route = src('pages/api/verification/request.js');
  assert.ok(route.indexOf('res.status(200).json({ ok: true, state: r.status') < route.indexOf("if (r.status === 'requested') runInBackground(admin, r.checkId);"), 'after the answer');
  assert.ok(route.indexOf('isSampleListing(whole)') < route.indexOf('requestCheck(admin'), 'a sample is refused before anything');
  // The realtor's item has no button and carries no Trent id; the founder's buttons are real ones.
  const item = src('components/sourceCheck/SourceCheckItem.js');
  assert.doesNotMatch(item, /<button|data-trent|onClick/);
  const panel = src('components/sourceCheck/SourceCheckPanel.js');
  assert.match(panel, /<button type="button" className="ad-btn secondary sm" data-source-use=\{n\.party\}/); assert.match(panel, /<button type="button" className="ad-btn secondary sm" data-source-run=""/);
  assert.doesNotMatch(panel, /data-trent/);
  // It is the last item of the section, drawn by the section itself.
  const section = src('components/verification/VerificationSection.js');
  assert.match(section, /\{children\}\n\s+\{\/\*[^\n]*\*\/\}\n\s+\{sample \? null : <SourceCheckItem linkId=\{linkId\} \/>\}\n\s+<\/section>/);
  assert.match(section, /export const VERIFICATION_LAST = 'sourceCheck';/);
});
