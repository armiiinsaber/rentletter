// The tenant's consent for a Rentletter check (lib/verification/consent.js, tenant.js;
// pages/api/verification/consent.js, ask-consent.js; pages/api/tenant/profile.js): the words and
// their version, optional on the form, stored with its version, its moment and its application,
// withdrawn with a refund and a notice to the realtor, and asked for once in 24 hours. Then the
// founder office's routes, which only the founder's own session opens, and Trent's two ids.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from './helpers/fakeStack.mjs';
import { verificationRules, verificationTables } from './helpers/fakeVerification.mjs';
import { tables, USER } from './routes/fixture.mjs';

const K = await import('../lib/verification/consent.js');
const Q = await import('../lib/verification/questions.js');
const { grantCredits, creditSummary } = await import('../lib/verification/credits.js');
const { requestCheck } = await import('../lib/verification/checks.js');
const { createAdminSession } = await import('../lib/adminAuth.js');
const consentRoute = (await import('../pages/api/verification/consent.js')).default;
const askRoute = (await import('../pages/api/verification/ask-consent.js')).default;
const requestRoute = (await import('../pages/api/verification/request.js')).default;
const officeRoute = (await import('../pages/api/verification/office.js')).default;
const readyRoute = (await import('../pages/api/verification/ready.js')).default;
const noticesRoute = (await import('../pages/api/verification/notices.js')).default;
const R = await import('../lib/trent/rules.js');
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const RL = 'RL-2026-TEST-A1A1'; const TOKEN = 'o'.repeat(32);
const EMAIL = tables().applications.find((a) => a.id === 'A1').email; // the address the tenant applied with

const world = () => ({ ...tables(), ...verificationTables() });
const up = ({ t = world(), env = {} } = {}) => {
  const s = installFakeStack({ tables: t, user: USER, env: { VERIFICATION_EMAIL_TO: 'office@example.com', ...env } });
  s.db.rules.push(verificationRules());
  s.kv.values[`app:${RL}`] = { applicationNumber: RL, ownerToken: TOKEN, email: EMAIL, tenant: { fullName: 'Applicant A1A1' } };
  return s;
};
const post = async (handler, body, extra = {}) => { const res = fakeRes(); await handler(fakeReq({ body, ...extra }), res); return res; };
const tenant = (action, over = {}) => post(consentRoute, { applicationNumber: RL, ownerToken: TOKEN, action, ...over });

test('the words and their version: plain, about the employer and the previous landlord, optional, and versioned', () => {
  assert.match(K.CONSENT_VERSION, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  assert.ok(K.isConsentVersion(K.CONSENT_VERSION)); for (const v of ['latest', '1', '', null, '2026-12-12']) assert.equal(K.isConsentVersion(v), false, String(v));
  assert.match(K.CONSENT_TEXT, /^Rentletter may contact the employer and the previous landlord I listed, to confirm the facts in this application\./);
  assert.match(K.CONSENT_TEXT, /optional/); assert.match(K.CONSENT_TEXT, /withdraw/);
  for (const line of [K.CONSENT_TEXT, K.WITHDRAW_TEXT, K.WITHDRAWN_TEXT]) { assert.doesNotMatch(line, /[—–]| - |Ontario and BC|verif/i, line); assert.ok(line.length < 260, line); }
  assert.deepEqual(K.consentStamp(false), null); assert.deepEqual(K.consentStamp('true'), null, 'only a real tick');
  assert.deepEqual(K.consentStamp(true, '2026-12-12T15:00:00Z'), { version: K.CONSENT_VERSION, at: '2026-12-12T15:00:00.000Z' });
});

test('on the form the box starts unticked, applying never depends on it, and the application carries the tick', () => {
  const page = src('pages/apply/[token].js');
  assert.match(page, /const \[verificationConsent, setVerificationConsent\] = useState\(false\);/, 'unticked by default');
  assert.match(page, /\{last && consentReady && !invite\?\.sandbox \? <ConsentBox checked=\{verificationConsent\} onChange=\{setVerificationConsent\}/, 'on the last step, above Submit');
  assert.doesNotMatch(page, /if \(!verificationConsent\)|verificationConsent\s*\|\|\s*setError|disabled=\{[^}]*verificationConsent/, 'nothing about submitting reads the box');
  assert.match(page, /verificationConsent: consentReady && !invite\?\.sandbox && verificationConsent === true \? true : undefined/, 'sent only when ticked');
  const box = src('components/verification/ConsentBox.js');
  assert.match(box, /<input type="checkbox" data-verification-consent-box="" checked=\{!!checked\}/); assert.match(box, /\{noWidow\(CONSENT_TEXT\)\}/);
  const gen = src('pages/api/generate.js');
  assert.match(gen, /verificationConsent: consentStamp\(verificationConsent === true\),/);
  // Nothing in the submission's own checks names the consent.
  const validation = gen.slice(gen.indexOf('} = formData;'), gen.indexOf('const applicationData') > 0 ? gen.indexOf('const applicationData') : gen.indexOf('ownerToken: newOwnerToken()'));
  assert.doesNotMatch(validation, /verificationConsent/, 'no check of the submission reads it');
});

test('the consent is stored with its version, its moment and its application; given once; read back; and the owner token is the only way in', async () => {
  const s = up();
  try {
    assert.equal((await tenant('state', { ownerToken: 'x'.repeat(32) })).code, 401);
    assert.equal((await tenant('give', { ownerToken: '' })).code, 400);
    assert.equal((await post(consentRoute, { applicationNumber: 'RL-2026-TEST-B9B9', ownerToken: TOKEN, action: 'state' })).code, 404);
    let r = await tenant('state');
    assert.deepEqual([r.code, r.body.ready, r.body.given, r.body.text, r.body.currentVersion], [200, true, false, K.CONSENT_TEXT, K.CONSENT_VERSION]);
    // sync with nothing ticked on the form: no consent
    r = await tenant('sync'); assert.equal(r.body.given, false); assert.equal(s.db.tables.verification_consents.length, 0);
    // the form's own stamp: the version shown then, and that moment
    s.kv.values[`app:${RL}`].verificationConsent = { version: '2026-12-12.1', at: '2026-12-12T15:04:05.000Z' };
    r = await tenant('sync');
    assert.deepEqual([r.body.given, r.body.version, r.body.at], [true, '2026-12-12.1', '2026-12-12T15:04:05.000Z']);
    const row = s.db.tables.verification_consents[0];
    assert.deepEqual([row.application_id, row.consent_version, row.consented_at, row.withdrawn_at], ['A1', '2026-12-12.1', '2026-12-12T15:04:05.000Z', null]);
    // given once: a second sync and a give make no second row
    await tenant('sync'); await tenant('give');
    assert.equal(s.db.tables.verification_consents.length, 1);
    const direct = await s.db.from('verification_consents').insert({ application_id: 'A1', consent_version: K.CONSENT_VERSION });
    assert.equal(direct.error.code, '23505', 'one consent in force an application');
    const rewrite = await s.db.from('verification_consents').update({ consent_version: '2030-01-01.1' }).eq('id', row.id);
    assert.match(rewrite.error.message, /never rewritten/);
  } finally { s.restore(); }
});

test('withdrawing stops a check that has not finished, refunds its credit and tells the realtor; a finished check stays on record', async () => {
  const s = up();
  try {
    await tenant('give');
    await grantCredits(s.db, { profileId: USER.id, amount: 3, days: 90 });
    // one finished check, then one open
    const first = await requestCheck(s.db, { profileId: USER.id, linkId: 'J1' });
    await s.db.from('verification_answers').insert({ check_id: first.checkId, party: 'employer', question: 'works_there_now', answer: 'yes' });
    await s.db.from('verification_checks').update({ status: 'done', finished_at: new Date().toISOString() }).eq('id', first.checkId);
    const open = await requestCheck(s.db, { profileId: USER.id, linkId: 'J1' });
    assert.equal(open.status, 'requested'); assert.equal((await creditSummary(s.db, USER.id)).balance, 1);
    s.resend.sent.length = 0;
    const r = await tenant('withdraw');
    assert.deepEqual([r.code, r.body.given, !!r.body.endedAt], [200, false, true]);
    const checks = Object.fromEntries(s.db.tables.verification_checks.map((c) => [c.id, c.status]));
    assert.equal(checks[open.checkId], 'withdrawn', 'the open check stopped');
    assert.equal(checks[first.checkId], 'done', 'the finished check stays on record');
    assert.equal((await creditSummary(s.db, USER.id)).balance, 2, 'the open check\'s credit came back, and only that one');
    const refunds = s.db.tables.credit_ledger.filter((x) => x.reason === 'refund');
    assert.deepEqual(refunds.map((x) => [x.check_id, x.actor, x.delta]), [[open.checkId, 'tenant', 1]]);
    // the realtor is told, in plain words: the bell and one email
    const told = s.db.tables.events.filter((e) => e.type === 'verification_withdrawn');
    assert.equal(told.length, 1); assert.deepEqual([told[0].profile_id, told[0].listing_id, told[0].payload.applicantName], [USER.id, 'L1', 'Applicant A1A1']);
    const mail = s.resend.sent.filter((m) => m.to === USER.email);
    assert.equal(mail.length, 1); assert.equal(mail[0].subject, 'Applicant A1A1 withdrew consent for the Rentletter check');
    assert.match(mail[0].text, /withdrew consent, so Rentletter stopped the check/); assert.match(mail[0].text, /Your credit was returned\./);
    assert.equal(Q.WITHDRAWN_LINE, 'The tenant withdrew consent, so the check stopped. Your credit was returned.');
    // withdrawn stays withdrawn; a new request is refused; the tenant may consent again, as a new row
    assert.equal((await tenant('withdraw')).body.given, false);
    assert.equal(s.db.tables.credit_ledger.filter((x) => x.reason === 'refund').length, 1, 'no second refund');
    const again = await post(requestRoute, { linkId: 'J1' });
    assert.equal(again.code, 409); assert.equal(again.body.code, 'no_consent');
    assert.equal((await tenant('give')).body.given, true);
    assert.equal(s.db.tables.verification_consents.length, 2);
    assert.ok(s.db.tables.verification_consents[0].withdrawn_at, 'the withdrawn row is kept');
  } finally { s.restore(); }
});

test('the tenant withdraws from their profile: only an application on that profile, through the tenant\'s own session', async () => {
  const route = src('pages/api/tenant/profile.js');
  assert.match(route, /if \(action === 'withdraw-consent'\) \{[\s\S]*?\(p\.applications \|\| \[\]\)\.some\(\(a\) => a && a\.applicationNumber === appNum\)\) return res\.status\(404\)[\s\S]*?await withdrawForApplication\(appNum\);/);
  assert.ok(route.indexOf('const p = await sessionProfile(req);') < route.indexOf("action === 'withdraw-consent'"), 'after the session check');
  const page = src('pages/my-application.js');
  assert.match(page, /\{a\.consent && a\.consent\.ready && a\.consent\.given \? <ConsentWithdraw compact at=\{a\.consent\.at\} onWithdraw=\{\(\) => withdrawConsent\(a\.applicationNumber\)\} \/> : null\}/);
  const w = src('components/verification/ConsentWithdraw.js');
  assert.match(w, /<button type="button" data-destructive="" data-consent-withdraw="" className="mp-link"[\s\S]{0,160}?>Withdraw consent<\/button>/, 'a real button');
  assert.match(w, /\{asking \? \(\s*<div className="mp-actions" data-consent-confirm="">\s*<p className="mp-p"[^>]*>\{noWidow\(WITHDRAW_TEXT\)\}<\/p>\s*<button type="button" data-destructive="" data-consent-withdraw-confirm="" className="mp-btn"/, 'a confirm step');
  assert.doesNotMatch(w, /\bconfirm\(/, 'never the browser\'s own confirm');
});

test('no consent: the realtor asks, the tenant gets one email with a link back to the box, and a second ask inside 24 hours sends nothing', async () => {
  const s = up();
  try {
    const none = await post(requestRoute, { linkId: 'J1' });
    assert.equal(none.code, 409); assert.equal(none.body.code, 'no_consent'); assert.equal(none.body.error, 'The tenant has not consented to a Rentletter check.');
    let r = await post(askRoute, { linkId: 'J1' });
    assert.deepEqual([r.code, r.body.state], [200, 'asked']);
    const mail = s.resend.sent.filter((m) => m.to === EMAIL);
    assert.equal(mail.length, 1);
    assert.equal(mail[0].subject, 'Sarah Chen asked for a Rentletter check');
    assert.ok(mail[0].text.includes(`/my-application?consent=${RL}&token=${TOKEN}`), 'a link back to the tenant\'s own application');
    assert.ok(mail[0].text.includes(K.CONSENT_TEXT), 'the words the tenant would agree to');
    assert.match(mail[0].text, /Ticking the box is your choice/);
    assert.ok(!JSON.stringify(r.body).includes(TOKEN), 'the tenant\'s key never reaches the realtor');
    // again at once, and 23 hours later: nothing sent
    r = await post(askRoute, { linkId: 'J1' }); assert.equal(r.code, 429); assert.equal(r.body.error, 'You asked in the last 24 hours. You can ask again tomorrow.');
    s.kv.clock.advance(23 * 3600);
    assert.equal((await post(askRoute, { linkId: 'J1' })).code, 429);
    assert.equal(s.resend.sent.filter((m) => m.to === EMAIL).length, 1, 'one email in 24 hours');
    // after 24 hours: once more
    s.kv.clock.advance(3600 + 60);
    assert.equal((await post(askRoute, { linkId: 'J1' })).code, 200);
    assert.equal(s.resend.sent.filter((m) => m.to === EMAIL).length, 2);
    // another realtor's applicant, and an applicant who already consented
    assert.equal((await post(askRoute, { linkId: 'J9' })).code, 403);
    await tenant('give');
    s.kv.clock.advance(2 * 86400);
    r = await post(askRoute, { linkId: 'J1' }); assert.deepEqual([r.code, r.body.state], [200, 'consented']);
    assert.equal(s.resend.sent.filter((m) => m.to === EMAIL).length, 2, 'nobody is asked for a consent they gave');
  } finally { s.restore(); }
});

test('a new request emails the founder; the office routes open only to the founder\'s session; the founder works the check to done', async () => {
  process.env.ADMIN_PASSWORD = 'made-up-for-this-test-only';
  const s = up();
  try {
    await tenant('give'); await grantCredits(s.db, { profileId: USER.id, amount: 2, days: 90 });
    const made = await post(requestRoute, { linkId: 'J1' });
    assert.equal(made.body.state, 'requested');
    const toOffice = s.resend.sent.filter((m) => m.to === 'office@example.com');
    assert.equal(toOffice.length, 1); assert.equal(toOffice[0].subject, 'New Rentletter check: Applicant A1A1'); assert.match(toOffice[0].text, /\/admin\/checks/);
    await post(requestRoute, { linkId: 'J1' });
    assert.equal(s.resend.sent.filter((m) => m.to === 'office@example.com').length, 1, 'a second tap sends no second email');
    const id = made.body.checkId;
    // Without the founder's session: refused, whatever is asked, and the realtor's own session is not it.
    for (const req of [fakeReq({ method: 'GET', query: { view: 'queue' } }), fakeReq({ body: { action: 'finish', id, result: 'done' } }), fakeReq({ body: { action: 'grant', profileId: USER.id, amount: 100 } }), fakeReq({ body: { action: 'answers', id, answers: { works_there_now: 'yes' } } })]) {
      const res = fakeRes(); await officeRoute(req, res); assert.equal(res.code, 401);
    }
    assert.equal(s.db.tables.verification_answers.length, 0); assert.equal(s.db.tables.credit_ledger.filter((x) => x.reason === 'grant').length, 1);
    const cookie = `rl_admin=${encodeURIComponent(await createAdminSession())}`;
    const office = async (body) => post(officeRoute, body, { headers: { cookie } });
    const get = async (query) => { const res = fakeRes(); await officeRoute(fakeReq({ method: 'GET', query, headers: { cookie } }), res); return res; };
    // the queue: oldest first, with how long each has waited, and nothing of the applicant but a name
    const q = await get({ view: 'queue' });
    assert.equal(q.body.checks.length, 1); assert.deepEqual(Object.keys(q.body.checks[0]).sort(), ['applicantName', 'id', 'listingName', 'realtorName', 'requestedAt', 'status', 'statusLabel', 'waited']);
    assert.match(q.body.checks[0].waited, /^(1 minute|\d+ minutes)$/);
    // the request's screen: the contacts the tenant gave, never an income
    const d = await get({ view: 'check', id });
    assert.equal(d.body.employer.name, 'Employer A1A1'); assert.equal(d.body.landlord.name, 'A. Owner');
    assert.doesNotMatch(JSON.stringify(d.body), /92000|annual_income|net_income|income/i, 'no income reaches the founder\'s screen');
    assert.deepEqual(Object.keys(d.body.questions.employer.map((x) => x.key)).length, 4);
    // the number and where it came from; an attempt; the answers; an amount is refused everywhere
    assert.equal((await office({ action: 'phone', id, party: 'employer', phone: '416 555 0100' })).code, 400, 'a number needs its source');
    assert.equal((await office({ action: 'phone', id, party: 'employer', phone: '416 555 0100', source: 'independent' })).code, 200);
    assert.equal((await office({ action: 'phone', id, party: 'landlord', phone: '416-555-0188', source: 'applicant' })).code, 200);
    assert.equal(s.db.tables.verification_checks[0].status, 'in_progress', 'the first thing done marks it in progress');
    assert.equal((await office({ action: 'attempt', id, party: 'employer', outcome: 'recorded' })).code, 400);
    assert.equal((await office({ action: 'attempt', id, party: 'employer', outcome: 'reached', note: 'Said the pay is $85,000' })).code, 400);
    assert.equal((await office({ action: 'attempt', id, party: 'employer', outcome: 'voicemail', note: 'Left a message' })).code, 200);
    assert.equal((await office({ action: 'attempt', id, party: 'employer', outcome: 'reached' })).code, 200);
    assert.equal((await office({ action: 'answers', id, answers: { income: '85000' } })).code, 400, 'no income question');
    assert.equal((await office({ action: 'answers', id, answers: { role_title: 'Clerk, 85k' } })).code, 400);
    assert.equal((await office({ action: 'finish', id, result: 'done' })).code, 400, 'done needs an answer');
    assert.equal((await office({ action: 'answers', id, answers: { works_there_now: 'yes', start_date: 'March 2023', role_title: 'Clerk', hours: 'full_time', rented_from: '2021', rented_to: '2024', paid_on_time: 'yes' } })).code, 200);
    assert.equal((await office({ action: 'finish', id, result: 'could_not_complete' })).code, 400, 'could not complete needs its line');
    s.resend.sent.length = 0;
    assert.equal((await office({ action: 'finish', id, result: 'done' })).code, 200);
    // the realtor: the bell and an email, and the notice in the Next list
    assert.equal(s.db.tables.events.filter((e) => e.type === 'verification_done').length, 1);
    assert.deepEqual(s.resend.sent.map((m) => [m.to, m.subject]), [[USER.email, 'Rentletter check done: Applicant A1A1']]);
    const notices = fakeRes(); await noticesRoute(fakeReq({ method: 'GET' }), notices);
    assert.deepEqual(notices.body.items.map((i) => [i.key, i.kind, i.title, i.listingId, i.linkId]), [[`rentletter_check:${id}`, 'rentletter_check', 'Rentletter check done', 'L1', 'J1']]);
    // finished: nothing changes any more
    assert.equal((await office({ action: 'answers', id, answers: { hours: 'part_time' } })).code, 409);
    assert.equal((await office({ action: 'attempt', id, party: 'landlord', outcome: 'reached' })).code, 409);
    assert.equal((await office({ action: 'finish', id, result: 'could_not_complete', reason: 'Changed my mind' })).code, 409);
    // could not complete: the credit comes back by itself and the realtor reads why in one line
    await post(consentRoute, { applicationNumber: RL, ownerToken: TOKEN, action: 'give' });
    const second = await post(requestRoute, { linkId: 'J1' });
    assert.equal(second.body.balance, 0);
    assert.equal((await office({ action: 'finish', id: second.body.checkId, result: 'could_not_complete', reason: 'Neither number answered after three calls' })).code, 200);
    assert.equal((await creditSummary(s.db, USER.id)).balance, 1, 'refunded');
    const { fetchListingApplicants, attachDocVerifications } = await import('../lib/supabaseBridge.js');
    const a1 = (await attachDocVerifications(s.db, 'L1', await fetchListingApplicants(s.db, 'L1'))).find((a) => a.linkId === 'J1');
    assert.equal(a1.rentletter.check.status, 'could_not_complete');
    assert.equal(a1.rentletter.check.line, 'Could not complete: Neither number answered after three calls. Your credit was returned.');
    // the founder grants, with the preset's numbers
    const g = await office({ action: 'grant', profileId: USER.id, amount: 100, days: 90 });
    assert.equal(g.code, 200); assert.equal((await creditSummary(s.db, USER.id)).balance, 101);
    const m = await get({ view: 'metrics' });
    assert.deepEqual([m.body.ready, m.body.realtors.length, m.body.totals.done, m.body.totals.incomplete, m.body.totals.granted], [true, 1, 1, 1, 102]);
  } finally { s.restore(); }
});

test('before db/036 has run: the consent line is not offered, and nothing crashes', async () => {
  const s = installFakeStack({ tables: tables(), user: USER });
  s.kv.values[`app:${RL}`] = { applicationNumber: RL, ownerToken: TOKEN, email: EMAIL, verificationConsent: { version: '2026-12-12.1', at: '2026-12-12T15:00:00Z' } };
  try {
    const res = fakeRes(); await readyRoute(fakeReq({ method: 'GET' }), res);
    assert.deepEqual(res.body, { ready: false });
    assert.equal((await tenant('state')).body.ready, false);
    assert.equal((await tenant('sync')).code, 200, 'the sync after applying answers quietly');
    assert.equal((await tenant('give')).code, 503);
    assert.equal((await post(askRoute, { linkId: 'J1' })).code, 503);
    process.env.ADMIN_PASSWORD = 'made-up-for-this-test-only';
    const cookie = `rl_admin=${encodeURIComponent(await createAdminSession())}`;
    const q = fakeRes(); await officeRoute(fakeReq({ method: 'GET', query: { view: 'queue' }, headers: { cookie } }), q);
    assert.deepEqual([q.code, q.body.ready, q.body.migration], [200, false, 'db/036-verification.sql']);
    const n = fakeRes(); await noticesRoute(fakeReq({ method: 'GET' }), n); assert.deepEqual(n.body, { items: [] });
  } finally { s.restore(); }
});

test('Trent never presses Request Rentletter check or its confirm: both ids are dropped by the checks the server and the browser run', () => {
  // The four of the checks, first and in order, then Remove sample listing and the tour's own buttons (pilot-onboarding).
  assert.deepEqual([...R.NEVER_PRESS], ['listing.requestCheck', 'listing.confirmCheck', 'listing.askFresh', 'listing.confirmFresh', 'dash.removeSample', 'dash.tourStart', 'dash.tourNext', 'dash.tourCreate', 'dash.tourSkip']);
  const ui = src('components/verification/RentletterCheck.js');
  assert.match(ui, /data-trent="listing\.requestCheck" data-rentletter-request=""/); assert.match(ui, /data-trent="listing\.confirmCheck" data-rentletter-confirm=""/);
  // Even a page that registered them, as plain actions or as confirm actions, sends neither.
  const screen = { route: '/listing/L1', title: 'Listing', step: '', fields: [], actions: [{ id: 'listing.requestCheck', label: 'Request Rentletter check', confirm: false, run() {} }, { id: 'listing.confirmCheck', label: 'Use 1 credit', confirm: true }, { id: 'listing.continue', label: 'Continue', confirm: false }] };
  const snap = R.cleanSnapshot(screen);
  assert.deepEqual(snap.actions.map((a) => a.id), ['listing.continue']);
  // And a call for one is dropped: never a press, never a ring for a tap, never a pointer.
  for (const id of R.NEVER_PRESS) for (const tool of ['press', 'needsTap', 'highlight', 'fill']) {
    const forged = { ...snap, actions: [...snap.actions, { id, label: 'x', confirm: tool === 'needsTap' }] };
    const out = R.checkCalls(forged, [{ tool, id, value: 'x' }]);
    assert.deepEqual(out.calls, [], `${tool} ${id}`); assert.equal(out.dropped[0].why, R.DROPPED.yours);
  }
  assert.deepEqual(R.checkCalls(snap, [{ tool: 'press', id: 'listing.continue' }]).calls, [{ tool: 'press', id: 'listing.continue' }], 'the rest of the screen is as it was');
  // Both checks are the one function: the server's route and the browser's shell call checkCalls.
  assert.match(src('pages/api/trent.js'), /checkCalls\(/); assert.match(src('components/trent/Trent.js'), /checkCalls\(/);
});
