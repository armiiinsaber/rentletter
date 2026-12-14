// A pilot link's grant (lib/pilot, db/039-pilot-onboarding.sql through tests/helpers/fakePilot.mjs;
// the real file is proved on a real Postgres by scripts/verify-migrations.mjs): one sign up, one
// grant in the credit ledger made by system with its link and its expiry, once an account a link,
// inside the link's limit and its switch; the founder's email; what the realtor is told; the
// founder's list with its New marks; and a database from before the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from './helpers/fakeStack.mjs';
import { verificationRules, verificationTables } from './helpers/fakeVerification.mjs';
import { installPilot } from './helpers/fakePilot.mjs';
import { tables, USER, OTHER } from './routes/fixture.mjs';

const L = await import('../lib/pilot/links.js');
const R = await import('../lib/pilot/redeem.js');
const C = await import('../lib/verification/credits.js');
const M = await import('../lib/verification/metrics.js');
const { pilotSignupEmail } = await import('../lib/pilot/emails.js');
const DAY = 86400000;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const up = ({ on = true } = {}) => { const s = installFakeStack({ tables: { ...tables(), ...verificationTables() }, user: USER }); s.db.rules.push(verificationRules()); s.pilot = installPilot(s, { on }); return s; };
const person = (s, id, email, name = null) => { s.db.tables.profiles.push({ id, email, full_name: name, plan: 'trial', created_at: new Date().toISOString() }); return id; };
const make = async (s, over = {}) => (await L.createLink(s.db, { company: 'Dash', ...over })).body.link;

test('a link: the defaults are 100 credits, 90 days and 5 sign ups, and what the founder types is held to whole numbers', async () => {
  const s = up();
  try {
    assert.deepEqual({ ...L.LINK_DEFAULTS }, { credits: 100, days: 90, maxSignups: 5 });
    const link = await make(s);
    assert.match(link.code, /^dash-[a-z2-9]{4}$/); assert.equal(link.url, `https://rentletter.ca/pilot/${link.code}`);
    assert.deepEqual([link.company, link.credits, link.days, link.maxSignups, link.active, link.taken], ['Dash', 100, 90, 5, true, 0]);
    const own = await make(s, { company: '  North   Shore ', credits: '25', days: '30', maxSignups: '2' });
    assert.deepEqual([own.company, own.credits, own.days, own.maxSignups], ['North Shore', 25, 30, 2]);
    for (const bad of [{ company: '' }, { company: 'x'.repeat(81) }, { credits: 0 }, { credits: 2.5 }, { credits: 10001 }, { days: 0 }, { days: 3651 }, { maxSignups: 0 }, { maxSignups: 'many' }]) assert.equal((await L.createLink(s.db, { company: 'Dash', ...bad })).status, 400, JSON.stringify(bad));
    assert.equal(new Set(s.db.tables.pilot_links.map((l) => l.code)).size, 2, 'two links, two codes');
  } finally { s.restore(); }
});

test('a sign up with a valid code is granted the link\'s credits through the ledger, made by system, with the link and its expiry', async () => {
  const s = up();
  try {
    const link = await make(s);
    const t0 = Date.now();
    const r = await R.redeemPilot(s.db, { code: link.code, profileId: USER.id });
    assert.equal(r.status, 'granted'); assert.equal(r.credits, 100); assert.equal(r.days, 90); assert.equal(r.company, 'Dash');
    const rows = s.db.tables.credit_ledger;
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].profile_id, rows[0].delta, rows[0].reason, rows[0].actor, rows[0].pilot_link_id, rows[0].note], [USER.id, 100, 'grant', 'system', link.id, `Pilot link ${link.code}`]);
    assert.ok(Math.abs(new Date(rows[0].expires_at).getTime() - (t0 + 90 * DAY)) < 5000, 'the grant ends when the pilot does');
    const sum = await C.creditSummary(s.db, USER.id);
    assert.deepEqual([sum.ready, sum.balance, sum.granted, sum.used], [true, 100, 100, 0], 'the realtor has 100 credits');
    assert.equal(sum.pilotEndsAt, rows[0].expires_at);
    assert.deepEqual(s.db.tables.pilot_signups.map((x) => [x.link_id, x.profile_id, x.grant_id]), [[link.id, USER.id, rows[0].id]]);
    // A founder's own grant beside it stays as it always was: no link.
    await C.grantCredits(s.db, { profileId: USER.id, amount: 5 });
    assert.deepEqual(s.db.tables.credit_ledger.map((x) => [x.actor, x.pilot_link_id]), [['system', link.id], ['founder', null]]);
    // The ledger is still append only.
    assert.match((await s.db.from('credit_ledger').update({ pilot_link_id: null }).eq('id', rows[0].id)).error.message, /append only/);
    assert.match((await s.db.from('credit_ledger').delete().eq('id', rows[0].id)).error.message, /append only/);
  } finally { s.restore(); }
});

test('one grant an account a link: a second redeem, two tabs at once and a row written past the function all end at one grant', async () => {
  const s = up();
  try {
    const link = await make(s);
    const [a, b] = await Promise.all([R.redeemPilot(s.db, { code: link.code, profileId: USER.id }), R.redeemPilot(s.db, { code: link.code, profileId: USER.id })]);
    assert.deepEqual([a.status, b.status].sort(), ['already', 'granted']);
    const again = await R.redeemPilot(s.db, { code: `  ${link.code.toUpperCase()} `, profileId: USER.id });
    assert.equal(again.status, 'already'); assert.equal(again.grant_id, s.db.tables.credit_ledger[0].id);
    assert.equal(s.db.tables.credit_ledger.length, 1); assert.equal(s.db.tables.pilot_signups.length, 1);
    assert.equal((await C.creditSummary(s.db, USER.id)).balance, 100);
    const direct = await s.db.from('credit_ledger').insert({ profile_id: USER.id, delta: 100, reason: 'grant', actor: 'system', expires_at: new Date(Date.now() + DAY).toISOString(), pilot_link_id: link.id });
    assert.match(direct.error.message, /credit_ledger_one_grant_per_pilot_link/, 'the ledger itself refuses a second grant for the same account and link');
    assert.match((await s.db.from('credit_ledger').insert({ profile_id: OTHER.id, delta: 100, reason: 'grant', actor: 'founder', expires_at: new Date(Date.now() + DAY).toISOString(), pilot_link_id: link.id })).error.message, /credit_ledger_pilot_shape/, 'a grant that names a link is made by system');
    assert.match((await s.db.from('pilot_signups').insert({ link_id: link.id, profile_id: USER.id })).error.message, /pilot_signups_one_per_account/);
    // A second link is a second grant: one each.
    const second = await make(s, { company: 'North Shore', credits: 25, days: 30 });
    assert.equal((await R.redeemPilot(s.db, { code: second.code, profileId: USER.id })).status, 'granted');
    assert.equal((await C.creditSummary(s.db, USER.id)).balance, 125);
  } finally { s.restore(); }
});

test('the sign up limit, and a link switched off: no grant, the account still stands, and one plain line', async () => {
  const s = up();
  try {
    const link = await make(s, { maxSignups: 2 });
    const third = person(s, 'realtor-3', 'third@mail.ca'); const fourth = person(s, 'realtor-4', 'fourth@mail.ca');
    assert.equal((await R.redeemPilot(s.db, { code: link.code, profileId: USER.id })).status, 'granted');
    assert.equal((await R.redeemPilot(s.db, { code: link.code, profileId: OTHER.id })).status, 'granted');
    const full = await R.redeemPilot(s.db, { code: link.code, profileId: third });
    assert.equal(full.status, 'full'); assert.equal((await C.creditSummary(s.db, third)).balance, 0);
    assert.match((await s.db.from('pilot_signups').insert({ link_id: link.id, profile_id: third })).error.message, /the link is full/, 'the limit holds for any writer');
    assert.equal((await L.linkForPage(s.db, link.code)).state, 'inactive', 'the page of a full link says it is no longer active');
    // Switched off.
    const off = await make(s, { company: 'North Shore' });
    assert.equal((await L.setActive(s.db, off.id, false)).body.active, false);
    assert.equal((await R.redeemPilot(s.db, { code: off.code, profileId: fourth })).status, 'off');
    assert.match((await s.db.from('pilot_signups').insert({ link_id: off.id, profile_id: fourth })).error.message, /switched off/);
    assert.equal((await L.linkForPage(s.db, off.code)).state, 'inactive');
    assert.equal((await R.redeemPilot(s.db, { code: 'nobody-2222', profileId: fourth })).status, 'unknown');
    assert.equal((await L.linkForPage(s.db, 'nobody-2222')).state, 'inactive'); assert.equal((await L.linkForPage(s.db, 'not a code')).state, 'inactive');
    assert.equal(s.db.tables.credit_ledger.filter((x) => x.profile_id === third || x.profile_id === fourth).length, 0, 'nothing was granted to either');
    assert.ok(s.db.tables.profiles.some((p) => p.id === third) && s.db.tables.profiles.some((p) => p.id === fourth), 'both accounts are there as any other');
    // What the realtor reads: one plain line for all three, and nothing for a second visit.
    for (const status of ['unknown', 'off', 'full']) assert.deepEqual(R.pilotNotice({ status }), { status: 'inactive', line: 'That pilot link is no longer active. Your account is ready to use.' });
    assert.deepEqual(R.pilotNotice({ status: 'granted', company: 'Dash', credits: 100, days: 90, grant_id: 'x', link_id: 'y' }), { status: 'granted', company: 'Dash', credits: 100, days: 90 });
    for (const status of ['already', 'absent', 'error', 'not_found']) assert.equal(R.pilotNotice({ status }), null, status);
    assert.doesNotMatch(R.INACTIVE_LINE, /[—–]| - |Ontario|\bBC\b/);
    // Switched on again, the place is there.
    await L.setActive(s.db, off.id, true);
    assert.equal((await R.redeemPilot(s.db, { code: off.code, profileId: fourth })).status, 'granted');
    assert.deepEqual((await L.linkForPage(s.db, off.code)), { state: 'active', code: off.code, company: 'North Shore', credits: 100, days: 90 });
  } finally { s.restore(); }
});

test('the page step: the cookie\'s code is redeemed once and cleared, the code an account carried is used on its first load alone, and the founder gets one email', async () => {
  const s = up();
  const was = [process.env.VERIFICATION_EMAIL_TO, process.env.KPI_EMAIL_TO];
  try {
    process.env.VERIFICATION_EMAIL_TO = 'office@founder.test'; delete process.env.KPI_EMAIL_TO;
    const link = await make(s);
    s.db.tables.profiles[0].full_name = 'Sarah Chen';
    const req = fakeReq({ cookies: { [R.PILOT_COOKIE]: encodeURIComponent(link.code) } }); const res = fakeRes(); res.getHeader = (k) => res.headers[k];
    assert.equal(R.readPilotCookie(req), link.code);
    const told = await R.redeemForPage(s.db, req, res, { id: USER.id, user_metadata: {} });
    assert.deepEqual(told, { status: 'granted', company: 'Dash', credits: 100, days: 90 });
    assert.match(String(res.headers['Set-Cookie']), /rl_pilot=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0/, 'the cookie is cleared');
    assert.equal(s.resend.sent.length, 1, 'one email');
    const mail = s.resend.sent[0];
    assert.equal(mail.to, 'office@founder.test'); assert.equal(mail.subject, 'Sarah Chen signed up through the Dash pilot link');
    assert.match(mail.text, /Granted: 100 credits, 90 days\. 1 of 5 places on this link are taken\./); assert.match(mail.text, /\/admin\/checks/);
    // The same link again (the cookie set once more): nothing new, and no second email.
    assert.equal(await R.redeemForPage(s.db, fakeReq({ cookies: { [R.PILOT_COOKIE]: link.code } }), Object.assign(fakeRes(), { getHeader: () => undefined }), { id: USER.id }), null);
    assert.equal(s.resend.sent.length, 1); assert.equal(s.db.tables.credit_ledger.length, 1);
    // Carried in the account's own details: used when the page says this is the first load, and only then.
    const carried = { id: OTHER.id, user_metadata: { pilot_code: link.code.toUpperCase() } };
    assert.equal(R.codeOfUser(carried), link.code);
    const quiet = Object.assign(fakeRes(), { getHeader: () => undefined });
    assert.equal(await R.redeemForPage(s.db, fakeReq(), quiet, carried), null, 'an ordinary load reads nothing of it');
    assert.equal(s.db.tables.credit_ledger.length, 1);
    assert.equal((await R.redeemForPage(s.db, fakeReq(), quiet, carried, { carried: true })).status, 'granted');
    assert.equal(quiet.headers['Set-Cookie'], undefined, 'no cookie to clear');
    assert.equal(s.resend.sent.length, 2);
    // With VERIFICATION_EMAIL_TO unset the email goes to KPI_EMAIL_TO; with neither, nowhere.
    delete process.env.VERIFICATION_EMAIL_TO; process.env.KPI_EMAIL_TO = 'kpi@founder.test';
    const p3 = person(s, 'realtor-3', 'third@mail.ca');
    await R.redeemForPage(s.db, fakeReq({ cookies: { [R.PILOT_COOKIE]: link.code } }), Object.assign(fakeRes(), { getHeader: () => undefined }), { id: p3 });
    assert.equal(s.resend.sent[2].to, 'kpi@founder.test'); assert.match(s.resend.sent[2].subject, /^third@mail\.ca signed up/);
    delete process.env.KPI_EMAIL_TO;
    const p4 = person(s, 'realtor-4', 'fourth@mail.ca');
    assert.equal((await R.redeemForPage(s.db, fakeReq({ cookies: { [R.PILOT_COOKIE]: link.code } }), Object.assign(fakeRes(), { getHeader: () => undefined }), { id: p4 })).status, 'granted', 'the grant does not wait on an email');
    assert.equal(s.resend.sent.length, 3);
    // A cookie that is not a code is no code.
    assert.equal(R.readPilotCookie(fakeReq({ cookies: { [R.PILOT_COOKIE]: 'DROP TABLE' } })), null); assert.equal(R.readPilotCookie(fakeReq({ cookies: { [R.PILOT_COOKIE]: '%E0%A4%A' } })), null);
    // The address is never written in the code.
    for (const f of ['lib/pilot/redeem.js', 'lib/pilot/emails.js', 'lib/pilot/links.js']) assert.doesNotMatch(read(f).replace(/hello@rentletter\.ca/g, ''), /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, `${f} names no address`);
    const m = pilotSignupEmail({ realtorName: null, company: 'A & B <Homes>', credits: 1, days: 1, taken: 1, max: 5, linksUrl: 'https://rentletter.ca/admin/checks' });
    assert.match(m.html, /A &amp; B &lt;Homes&gt;/); assert.doesNotMatch(`${m.subject} ${m.text}`, /[—–]| - |Ontario|\bBC\b/);
  } finally { [process.env.VERIFICATION_EMAIL_TO, process.env.KPI_EMAIL_TO] = was; for (const k of ['VERIFICATION_EMAIL_TO', 'KPI_EMAIL_TO']) if (process.env[k] === 'undefined' || process.env[k] == null) delete process.env[k]; s.restore(); }
});

test('the founder\'s list: sign ups per link, the newest first, each new until that link\'s details are opened; and which link a realtor came from', async () => {
  const s = up();
  try {
    const dash = await make(s); const north = await make(s, { company: 'North Shore' });
    s.db.tables.profiles[0].full_name = 'Sarah Chen';
    await R.redeemPilot(s.db, { code: dash.code, profileId: USER.id });
    s.db.tables.pilot_signups[0].created_at = new Date(Date.now() - 3 * DAY).toISOString();
    await R.redeemPilot(s.db, { code: dash.code, profileId: OTHER.id });
    s.db.tables.pilot_signups[1].created_at = new Date(Date.now() - DAY).toISOString();
    let list = (await L.listLinks(s.db)).links;
    let d = list.find((l) => l.id === dash.id);
    assert.deepEqual([d.taken, d.fresh, d.full], [2, 2, false]);
    assert.deepEqual(d.signups.map((x) => [x.name, x.fresh]), [['Other Realtor', true], ['Sarah Chen', true]], 'the newest first, both new');
    assert.deepEqual([list.find((l) => l.id === north.id).taken, list.find((l) => l.id === north.id).fresh], [0, 0]);
    // The founder opens the link's details: none is new after that.
    assert.equal((await L.markSeen(s.db, dash.id)).status, 200);
    d = (await L.listLinks(s.db)).links.find((l) => l.id === dash.id);
    assert.deepEqual([d.fresh, d.signups.map((x) => x.fresh)], [0, [false, false]]);
    // A later sign up is new again, and it alone.
    const p3 = person(s, 'realtor-3', 'third@mail.ca', 'Third Realtor');
    await R.redeemPilot(s.db, { code: dash.code, profileId: p3 });
    s.db.tables.pilot_signups[2].created_at = new Date(Date.now() + 60000).toISOString();
    d = (await L.listLinks(s.db)).links.find((l) => l.id === dash.id);
    assert.deepEqual(d.signups.map((x) => [x.name, x.fresh]), [['Third Realtor', true], ['Other Realtor', false], ['Sarah Chen', false]]);
    assert.equal((await L.markSeen(s.db, 'no-such-link')).status, 404); assert.equal((await L.setActive(s.db, 'no-such-link', false)).status, 404);
    // Pilot metrics name the link each realtor came from, and what they said they screen with.
    s.db.tables.profiles[0].screening_tool = 'certn';
    await R.redeemPilot(s.db, { code: north.code, profileId: USER.id });
    assert.deepEqual(await L.linkOfRealtor(s.db), { [USER.id]: 'Dash, North Shore', [OTHER.id]: 'Dash', [p3]: 'Dash' });
    const metrics = await M.loadPilotMetrics(s.db);
    const mine = metrics.realtors.find((r) => r.id === USER.id);
    assert.deepEqual([mine.pilotLink, mine.screening, mine.granted], ['Dash, North Shore', 'Certn', 200]);
    assert.equal(metrics.realtors.find((r) => r.id === OTHER.id).screening, null);
    const ui = read('pages/admin/checks.js');
    assert.match(ui, /<th>Pilot link<\/th><th>Screens with today<\/th>/); assert.match(ui, /<PilotLinks realtors=\{realtors\}/);
    const links = read('components/onboarding/PilotLinks.js');
    assert.match(links, /<button type="button" className="ad-btn secondary sm" onClick=\{copy\} data-pilot-copy=""/, 'the link is copied with a real button');
    assert.match(links, /data-pilot-switch="">\{l\.active \? 'Switch off' : 'Switch on'\}<\/button>/);
    assert.match(read('pages/api/pilot/links.js'), /if \(!\(await requireAdmin\(req, res\)\)\) return;/, 'the founder\'s own session, and nobody else');
    assert.match(read('pages/api/pilot/sample.js'), /if \(!\(await requireAdmin\(req, res\)\)\) return;/);
  } finally { s.restore(); }
});

test('before db/039 has run nothing crashes: no link, no grant, the page is not there, and the server says so once', async () => {
  const s = up({ on: false });
  const warned = []; const warn = console.warn; console.warn = (...a) => warned.push(a.join(' '));
  try {
    assert.deepEqual(await L.listLinks(s.db), { ready: false, links: [] });
    assert.equal((await L.createLink(s.db, { company: 'Dash' })).status, 503);
    assert.equal((await L.linkForPage(s.db, 'dash-7k2q')).state, 'absent', 'the page answers not found');
    assert.equal((await R.redeemPilot(s.db, { code: 'dash-7k2q', profileId: USER.id })).status, 'absent');
    assert.equal(R.pilotNotice({ status: 'absent' }), null, 'and the realtor is told nothing');
    assert.deepEqual(await L.linkOfRealtor(s.db), {});
    await C.grantCredits(s.db, { profileId: USER.id, amount: 5 });
    const metrics = await M.loadPilotMetrics(s.db);
    assert.equal(metrics.ready, true); assert.equal(metrics.realtors[0].pilotLink, null); assert.equal(metrics.realtors[0].granted, 5);
    assert.equal(s.db.tables.credit_ledger.length, 1); assert.ok(!('pilot_link_id' in s.db.tables.credit_ledger[0]));
    assert.equal(warned.filter((w) => /\[pilot\] tables not set up \(run db\/039-pilot-onboarding\.sql\)/.test(w)).length, 1, 'one clear line, not one a request');
    assert.match(read('pages/pilot/[code].js'), /if \(link\.state === 'absent'\) return \{ notFound: true \};/);
  } finally { console.warn = warn; s.restore(); }
});

test('the pilot page: the company, one plain line from the link\'s own numbers, one button that carries the code', () => {
  const page = read('pages/pilot/[code].js');
  assert.match(page, /data-pilot-start="" style=\{\{ \.\.\.BUTTON, background: C\.redFill, color: C\.onRed \}\}>Start your pilot<\/a>/);
  assert.match(page, /href=\{`\/signup\?pilot=\$\{encodeURIComponent\(code\)\}`\}/, 'the code is carried along to sign up');
  assert.match(page, /setPilotCookie\(res, link\.code\);/);
  assert.match(page, /export const pilotLine = \(credits, days\) => `\$\{credits\} Rentletter \$\{credits === 1 \? 'check' : 'checks'\} to use over \$\{days\} \$\{days === 1 \? 'day' : 'days'\}\.`;/);
  assert.match(read('pages/signup.js'), /\.\.\.\(pilotCode \? \{ pilot_code: pilotCode \} : \{\}\)/);
  const words = page.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(words, /Ontario|British Columbia|\bBC\b/, 'no province in its copy');
  assert.doesNotMatch(page, /[—–]/); assert.doesNotMatch(words, /textDecoration: 'underline'/);
  assert.match(page, /This pilot link is no longer active\./);
});
