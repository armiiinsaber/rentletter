// The credit ledger (lib/verification/credits.js, db/036-verification.sql): grant, spend, refund,
// expiry and no double spend. Three ways:
//   the pure sum the realtor's screens use (balanceOf, pilotEnd, the lines)
//   the real file on a real Postgres (PGlite, as scripts/verify-migrations.mjs runs it): the
//     database's own balance agrees with the pure sum at every step, and refuses what it must
//   the routes over the fake stack (tests/helpers/fakeVerification.mjs): one request, one credit,
//     for a second tap and for two tabs at once
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from './helpers/fakeStack.mjs';
import { verificationRules, verificationTables } from './helpers/fakeVerification.mjs';
import { tables, USER, OTHER } from './routes/fixture.mjs';

const C = await import('../lib/verification/credits.js');
const M = await import('../lib/verification/metrics.js');
const { giveConsent } = await import('../lib/verification/consent.js');
const requestRoute = (await import('../pages/api/verification/request.js')).default;
const creditsRoute = (await import('../pages/api/verification/credits.js')).default;
const DAY = 86400000;
const NOW = Date.parse('2026-12-12T15:00:00Z');
const at = (d) => new Date(NOW + d * DAY).toISOString();
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the balance is the sum of the rows whose grant has not expired: grant, spend, refund, expiry', () => {
  const g1 = { id: 'g1', reason: 'grant', delta: 100, expires_at: at(90), created_at: at(0) };
  assert.equal(C.balanceOf([], NOW), 0);
  assert.equal(C.balanceOf([g1], NOW), 100, 'a grant');
  const spend = (id, grant) => ({ id, reason: 'check_requested', delta: -1, grant_id: grant, expires_at: null });
  const refund = (id, grant) => ({ id, reason: 'refund', delta: 1, grant_id: grant, expires_at: null });
  assert.equal(C.balanceOf([g1, spend('s1', 'g1'), spend('s2', 'g1')], NOW), 98, 'two checks');
  assert.equal(C.balanceOf([g1, spend('s1', 'g1'), spend('s2', 'g1'), refund('r1', 'g1')], NOW), 99, 'one refunded');
  // The day the grant ends, what was left of it goes with it: zero, never less.
  const rows = [g1, spend('s1', 'g1'), spend('s2', 'g1'), refund('r1', 'g1')];
  assert.equal(C.balanceOf(rows, NOW + 89 * DAY), 99);
  assert.equal(C.balanceOf(rows, NOW + 91 * DAY), 0, 'expired: nothing left, and the spent credits do not count against anything');
  // A second grant with no end stands on its own.
  const g2 = { id: 'g2', reason: 'grant', delta: 5, expires_at: null, created_at: at(1) };
  assert.equal(C.balanceOf([...rows, g2, spend('s3', 'g2')], NOW + 91 * DAY), 4);
  assert.equal(C.balanceOf([...rows, g2, spend('s3', 'g2')], NOW), 103);
  // The pilot's end: the latest end among the grants that still hold a credit.
  assert.equal(C.pilotEnd(rows, NOW), at(90));
  assert.equal(C.pilotEnd(rows, NOW + 91 * DAY), null, 'an expired grant is no pilot');
  assert.equal(C.pilotEnd([g2], NOW), null, 'a grant with no end has no end date');
  const used = { id: 'g3', reason: 'grant', delta: 1, expires_at: at(200), created_at: at(0) };
  assert.equal(C.pilotEnd([g1, used, spend('s9', 'g3')], NOW), at(90), 'a grant with nothing left does not move the date');
});

test('what the realtor reads: the balance and the pilot end in plain words, and what the confirm sheet says', () => {
  assert.equal(C.creditLine({ ready: true, granted: 0, balance: 0 }), null, 'never granted a credit: no line at all');
  assert.equal(C.creditLine({ ready: true, granted: 100, balance: 99, pilotEndsAt: '2027-03-12T15:00:00Z' }, 'ON'), '99 Rentletter checks left. Your pilot ends March 12, 2027.');
  assert.equal(C.creditLine({ ready: true, granted: 100, balance: 1, pilotEndsAt: null }), '1 Rentletter check left.');
  assert.equal(C.creditLine({ ready: true, granted: 100, balance: 0, pilotEndsAt: null }), 'No Rentletter checks left.');
  // The date is the realtor's province's, whatever the machine's clock: 05:30 UTC on the 13th is still the 12th in Vancouver.
  assert.match(C.creditLine({ ready: true, granted: 1, balance: 1, pilotEndsAt: '2027-03-13T05:30:00Z' }, 'BC'), /ends March 12, 2027\.$/);
  assert.equal(C.remainingLine(99), 'This uses 1 credit. You have 99 now and 98 after.');
  assert.equal(C.remainingLine(1), 'This uses 1 credit. You have 1 now and 0 after.');
  assert.deepEqual({ ...C.PILOT }, { credits: 100, days: 90, label: '90 day pilot, 100 credits' });
  for (const line of [C.creditLine({ granted: 1, balance: 3, pilotEndsAt: at(3) }), C.remainingLine(4), C.PILOT.label]) assert.doesNotMatch(line, /[—–]| - |Ontario and BC/, line);
});

test('the real file on a real Postgres: grant, spend, refund, expiry, and no double spend, with the balance agreeing at every step', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  try {
    await db.exec(read('scripts/verify-migrations.baseline.sql'));
    await db.exec(read('db/036-verification.sql'));
    const q = async (sql, p) => (await db.query(sql, p)).rows;
    const refused = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
    const P = '11111111-0000-4000-8000-000000000001';
    await db.query("INSERT INTO profiles (id, email) VALUES ($1, 'a@example.com')", [P]);
    const [l] = await q('INSERT INTO listings (profile_id) VALUES ($1) RETURNING id', [P]);
    const links = [];
    for (const n of [1, 2, 3]) {
      const [a] = await q('INSERT INTO applications (application_number) VALUES ($1) RETURNING id', [`RL-2026-LEDG-000${n}`]);
      const [j] = await q('INSERT INTO listing_applicants (listing_id, application_id) VALUES ($1, $2) RETURNING id', [l.id, a.id]);
      await db.query("INSERT INTO verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1')", [a.id]);
      links.push(j.id);
    }
    const request = async (link) => (await q('SELECT request_verification_check($1, $2) AS r', [P, link]))[0].r;
    // The database's balance and the pure sum over the same rows, side by side.
    const both = async () => {
      const sql = (await q('SELECT credit_balance($1) AS b', [P]))[0].b;
      const rows = await q('SELECT id, delta, reason, grant_id, expires_at, created_at FROM credit_ledger WHERE profile_id = $1', [P]);
      assert.equal(C.balanceOf(rows), sql, 'lib/verification/credits.js balanceOf and public.credit_balance agree');
      return sql;
    };
    assert.equal(await both(), 0);
    assert.equal((await request(links[0])).status, 'no_credit', 'zero credits: nothing is requested');
    // grant
    await db.query("INSERT INTO credit_ledger (profile_id, delta, reason, actor, expires_at) VALUES ($1, 2, 'grant', 'founder', now() + interval '90 days')", [P]);
    assert.equal(await both(), 2);
    // spend, and no double spend: the second request is the first check
    const one = await request(links[0]);
    assert.equal(one.status, 'requested'); assert.equal(await both(), 1);
    const two = await request(links[0]);
    assert.deepEqual(two, { status: 'already', check_id: one.check_id }); assert.equal(await both(), 1, 'the second request spent nothing');
    assert.equal((await q('SELECT count(*)::int AS n FROM verification_checks'))[0].n, 1);
    assert.match(await refused("INSERT INTO credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) SELECT profile_id, -1, 'check_requested', 'realtor', grant_id, check_id FROM credit_ledger WHERE reason = 'check_requested'"), /credit_ledger_one_spend_per_check/, 'one credit a check, by the database');
    // the last credit, then none
    assert.equal((await request(links[1])).status, 'requested'); assert.equal(await both(), 0);
    assert.equal((await request(links[2])).status, 'no_credit'); assert.equal(await both(), 0);
    // refund: could not complete gives the credit back, once
    await db.query("UPDATE verification_checks SET status = 'could_not_complete', reason = 'No one answered.' WHERE id = $1", [one.check_id]);
    assert.equal(await both(), 1);
    assert.match(await refused("INSERT INTO credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) SELECT profile_id, 1, 'refund', 'founder', grant_id, check_id FROM credit_ledger WHERE reason = 'refund'"), /credit_ledger_one_refund_per_check/);
    // the ledger never changes
    for (const sql of ['UPDATE credit_ledger SET delta = 99', 'DELETE FROM credit_ledger', 'TRUNCATE credit_ledger']) assert.match(await refused(sql), /append only/, sql);
    assert.deepEqual((await q('SELECT reason, delta FROM credit_ledger ORDER BY created_at, id')).map((r) => `${r.reason}:${r.delta}`), ['grant:2', 'check_requested:-1', 'check_requested:-1', 'refund:1']);
    // expiry: the grant runs out, and the balance is zero
    await db.exec("SET session_replication_role = replica; UPDATE credit_ledger SET created_at = now() - interval '100 days', expires_at = now() - interval '1 day' WHERE reason = 'grant'; SET session_replication_role = origin;");
    assert.equal(await both(), 0, 'expired');
    assert.equal((await request(links[2])).status, 'no_credit', 'nothing is spent on an expired grant');
  } finally { await db.close(); }
});

const world = () => ({ ...tables(), ...verificationTables() });
const up = (t = world(), user = USER) => { const s = installFakeStack({ tables: t, user }); s.db.rules.push(verificationRules()); return s; };
const post = async (handler, body) => { const res = fakeRes(); await handler(fakeReq({ body }), res); return res; };

test('the founder grants: a whole number, an optional end, one row that is never changed', async () => {
  const s = up();
  try {
    assert.equal((await C.grantCredits(s.db, { profileId: USER.id, amount: 0 })).status, 400);
    assert.equal((await C.grantCredits(s.db, { profileId: USER.id, amount: 2.5 })).status, 400);
    assert.equal((await C.grantCredits(s.db, { profileId: USER.id, amount: 10001 })).status, 400);
    assert.equal((await C.grantCredits(s.db, { profileId: USER.id, amount: 5, days: 0 })).status, 400);
    assert.equal((await C.grantCredits(s.db, { profileId: 'nobody', amount: 5 })).status, 404);
    const t0 = Date.now();
    const r = await C.grantCredits(s.db, { profileId: USER.id, amount: C.PILOT.credits, days: C.PILOT.days }, t0);
    assert.equal(r.status, 200);
    const row = s.db.tables.credit_ledger[0];
    assert.deepEqual([row.profile_id, row.delta, row.reason, row.actor], [USER.id, 100, 'grant', 'founder']);
    assert.equal(new Date(row.expires_at).getTime(), t0 + 90 * DAY, 'the pilot ends 90 days from the grant');
    await C.grantCredits(s.db, { profileId: USER.id, amount: 3 });
    assert.equal(s.db.tables.credit_ledger[1].expires_at, null, 'a grant with no end');
    const sum = await C.creditSummary(s.db, USER.id);
    assert.deepEqual([sum.ready, sum.balance, sum.granted, sum.used], [true, 103, 103, 0]);
    assert.equal((await C.creditSummary(s.db, OTHER.id)).balance, 0, 'another realtor has none of it');
    const u = await s.db.from('credit_ledger').update({ delta: 1 }).eq('id', row.id); assert.match(u.error.message, /append only/);
    const d = await s.db.from('credit_ledger').delete().eq('id', row.id); assert.match(d.error.message, /append only/);
  } finally { s.restore(); }
});

test('the request route: one request is one credit, for a second tap and for two tabs at once; zero credits and another realtor are refused', async () => {
  const s = up();
  try {
    await giveConsent(s.db, 'A1'); await giveConsent(s.db, 'A2');
    // zero credits
    let r = await post(requestRoute, { linkId: 'J1' });
    assert.equal(r.code, 409); assert.equal(r.body.code, 'no_credit');
    assert.equal(s.db.tables.verification_checks.length, 0);
    await C.grantCredits(s.db, { profileId: USER.id, amount: 2, days: 90 });
    // two tabs at once
    const [a, b] = await Promise.all([post(requestRoute, { linkId: 'J1' }), post(requestRoute, { linkId: 'J1' })]);
    assert.deepEqual([a.code, b.code], [200, 200]);
    assert.deepEqual([a.body.state, b.body.state].sort(), ['already', 'requested'], 'one of the two made the check, the other found it');
    assert.equal(a.body.checkId, b.body.checkId);
    // a second tap
    r = await post(requestRoute, { linkId: 'J1' });
    assert.equal(r.body.state, 'already'); assert.equal(r.body.balance, 1);
    assert.equal(s.db.tables.verification_checks.length, 1, 'one check');
    assert.equal(s.db.tables.credit_ledger.filter((x) => x.reason === 'check_requested').length, 1, 'one credit');
    // the realtor's own balance
    const res = fakeRes(); await creditsRoute(fakeReq({ method: 'GET' }), res);
    assert.deepEqual([res.body.ready, res.body.balance, res.body.used], [true, 1, 1]);
    // not this realtor's applicant, and an applicant that does not exist
    assert.equal((await post(requestRoute, { linkId: 'J9' })).code, 403);
    assert.equal((await post(requestRoute, { linkId: 'nope' })).code, 404);
    assert.equal((await post(requestRoute, {})).code, 400);
    assert.equal(s.db.tables.credit_ledger.filter((x) => x.reason === 'check_requested').length, 1);
    // the last credit, then none
    assert.equal((await post(requestRoute, { linkId: 'J2' })).body.state, 'requested');
    await giveConsent(s.db, 'A3');
    r = await post(requestRoute, { linkId: 'J3' });
    assert.equal(r.code, 409); assert.equal(r.body.code, 'no_credit'); assert.equal(r.body.error, 'You have no credits left.');
  } finally { s.restore(); }
});

test('before db/036 has run nothing crashes: the routes answer that it is not there, and the server says so once', async () => {
  const s = installFakeStack({ tables: tables(), user: USER });
  const warned = []; const warn = console.warn; console.warn = (...a) => warned.push(a.join(' '));
  try {
    const sum = await C.creditSummary(s.db, USER.id);
    assert.deepEqual([sum.ready, sum.balance], [false, 0]);
    const r = await post(requestRoute, { linkId: 'J1' });
    assert.equal(r.code, 503); assert.equal(r.body.code, 'migration_missing');
    const res = fakeRes(); await creditsRoute(fakeReq({ method: 'GET' }), res);
    assert.equal(res.code, 200); assert.equal(res.body.ready, false);
    assert.equal((await M.loadPilotMetrics(s.db)).ready, false);
    const { fetchListingApplicants, attachDocVerifications } = await import('../lib/supabaseBridge.js');
    const list = await attachDocVerifications(s.db, 'L1', await fetchListingApplicants(s.db, 'L1'));
    assert.equal(list.length, 5); assert.ok(list.every((x) => x.rentletter === undefined), 'no applicant carries anything of a check');
    assert.ok(warned.filter((w) => /\[verification\] tables not set up \(run db\/036-verification\.sql\)/.test(w)).length <= 1, 'one clear line, not one a request');
  } finally { console.warn = warn; s.restore(); }
});

test('the pilot numbers: for each realtor and across all of them', () => {
  const ledger = [
    { id: 'g1', profile_id: 'r1', reason: 'grant', delta: 100, expires_at: at(90), created_at: at(0) },
    { id: 's1', profile_id: 'r1', reason: 'check_requested', delta: -1, grant_id: 'g1' },
    { id: 's2', profile_id: 'r1', reason: 'check_requested', delta: -1, grant_id: 'g1' },
    { id: 's3', profile_id: 'r1', reason: 'check_requested', delta: -1, grant_id: 'g1' },
    { id: 'f1', profile_id: 'r1', reason: 'refund', delta: 1, grant_id: 'g1' },
    { id: 'g2', profile_id: 'r2', reason: 'grant', delta: 10, expires_at: null, created_at: at(0) },
  ];
  const checks = [
    { profile_id: 'r1', status: 'done', requested_at: at(0), finished_at: new Date(NOW + 2 * 3600000).toISOString() },
    { profile_id: 'r1', status: 'done', requested_at: at(0), finished_at: new Date(NOW + 4 * 3600000).toISOString() },
    { profile_id: 'r1', status: 'could_not_complete', requested_at: at(0), finished_at: at(1) },
  ];
  const m = M.pilotMetrics({ ledger, checks, profiles: [{ id: 'r1', full_name: 'Sarah Chen' }, { id: 'r2', email: 'b@example.com' }] }, NOW);
  assert.deepEqual(m.realtors.map((r) => [r.name, r.granted, r.used, r.done, r.incomplete, r.avgWords, r.pilotEndsAt, r.balance]), [['b@example.com', 10, 0, 0, 0, '', null, 10], ['Sarah Chen', 100, 2, 2, 1, '3 hours', at(90), 98]]);
  assert.deepEqual([m.totals.granted, m.totals.used, m.totals.done, m.totals.incomplete, m.totals.avgWords, m.totals.balance], [110, 2, 2, 1, '3 hours', 108]);
  assert.equal(M.spanWords(20000), 'Under a minute'); assert.equal(M.spanWords(3 * DAY), '3 days'); assert.equal(M.spanWords(null), '');
});
