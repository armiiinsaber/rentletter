// Tenant accounts (lib/tenantAccount.js, lib/authLimits.js, lib/realtorSession.js,
// lib/tenantProfileStore.js, pages/api/auth/sign-in.js, pages/api/tenant/auth/*,
// db/031-tenant-accounts.sql), on the fake stack with the fake auth (tests/helpers/fakeAuth.mjs):
//   · the rate limits of every door, per email and per IP, counted before the work;
//   · no answer says whether an email has an account: a wrong password and an unknown email are
//     the same answer, and so are a reset or a link asked for a known and an unknown email;
//   · the password rules: 10 characters, the bundled common passwords, the auth server's refusal;
//   · a tenant sign up makes a tenant only login: no realtor profile, no trial, no founder slot,
//     before and after it confirms; a realtor sign up still gets all three;
//   · an account that is not confirmed builds on a draft nothing finds by its email, shares
//     nothing, and never takes a profile over; confirming does, and loses nothing;
//   · one login per email: the realtor, the tenant, both, and the tenant at the realtor's door;
//   · a tenant only session is refused by every realtor route, and no route or page reads a
//     Supabase session except through the shared check;
//   · forgot password, a new password, sign out everywhere, the change of email;
//   · before db/031 has run there are no accounts and everything is as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
const { installFakeStack, fakeReq, fakeRes } = await import('../helpers/fakeStack.mjs');
const { SESSION_COOKIE } = await import('../helpers/fakeAuth.mjs');
const { tables, USER } = await import('./fixture.mjs');
const { ROOT, walk } = await import('../helpers/stateRoutes.mjs');
const S = await import('../../lib/tenantProfileStore.js');
const A = await import('../../lib/tenantAccount.js');
const L = await import('../../lib/authLimits.js');
const RS = await import('../../lib/realtorSession.js');
const { overrideFeature } = await import('../../lib/features.js');
const { COMMON_PASSWORDS, isCommonPassword } = await import('../../lib/commonPasswords.js');
const signInRoute = await import('../../pages/api/auth/sign-in.js');
const switchRoute = await import('../../pages/api/auth/switch.js');
const choosePage = await import('../../pages/choose.js');
const signUpRoute = await import('../../pages/api/tenant/auth/sign-up.js');
const confirmRoute = (await import('../../pages/api/tenant/auth/confirm.js')).default;
const resendRoute = (await import('../../pages/api/tenant/auth/resend.js')).default;
const resetRequestRoute = await import('../../pages/api/tenant/auth/reset-request.js');
const resetRoute = (await import('../../pages/api/tenant/auth/reset.js')).default;
const accountRoute = (await import('../../pages/api/tenant/auth/account.js')).default;
const profileRoute = (await import('../../pages/api/tenant/profile.js')).default;
const sharesRoute = (await import('../../pages/api/tenant/shares.js')).default;
const requestLink = (await import('../../pages/api/tenant/request-link.js')).default;
const prefillRoute = (await import('../../pages/api/tenant/prefill.js')).default;
const prefillTicketRoute = (await import('../../pages/api/tenant/prefill-ticket.js')).default;
const verifyLink = (await import('../../pages/api/tenant/verify.js')).default;
const verifyEmailChange = (await import('../../pages/api/tenant/verify-email-change.js')).default;

const REALTOR_PASSWORD = 'harbour-view-2026';
const GOOD = 'river-stone-41';
const src = (p) => readFileSync(join(ROOT, p), 'utf8');
function up({ before031 = false, users = [{ id: USER.id, email: USER.email, password: REALTOR_PASSWORD }] } = {}) {
  const t = tables();
  for (const name of ['tenant_profiles', 'tenant_profile_documents', 'tenant_profile_checks', 'profile_access_log', 'profile_shares']) if (!t[name]) t[name] = [];
  return installFakeStack({ tables: t, user: null, auth: { users }, absentColumns: before031 ? ['auth_user_id', 'draft', 'sessions_valid_after'] : [], env: { NEXT_PUBLIC_SITE_URL: 'https://rentletter.test' } });
}
// The cookies an answer set, as a browser would send them back.
const cookiesOf = (res) => { const out = {}; const h = res.headers['Set-Cookie']; for (const line of h == null ? [] : Array.isArray(h) ? h : [h]) { const [pair] = String(line).split(';'); const i = pair.indexOf('='); const v = pair.slice(i + 1); if (v) out[pair.slice(0, i)] = decodeURIComponent(v); else delete out[pair.slice(0, i)]; } return out; };
const rawCookies = (res) => { const h = res.headers['Set-Cookie']; return h == null ? [] : Array.isArray(h) ? h : [h]; };
const req = ({ cookies = {}, ...rest } = {}) => fakeReq({ ...rest, cookies, headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ') } });
const call = async (handler, opts) => { const res = fakeRes(); res.getHeader = (k) => res.headers[k]; await handler(req(opts), res); return res; };
const signUp = (body, ip) => call(signUpRoute.default, { body, ip });
const signIn = (body, cookies, ip) => call(signInRoute.default, { body, cookies, ip });
const person = (n = 1) => ({ firstName: 'Maya', lastName: 'Okafor', email: `maya${n}@example.com`, password: GOOD });
const linkIn = (stack, to, pattern) => { const m = [...stack.resend.sent].reverse().find((x) => String(x.to).toLowerCase() === to && pattern.test(x.html)); return m ? decodeURIComponent(m.html.match(pattern)[1]) : null; };
const confirmToken = (stack, to) => linkIn(stack, to, /confirm\?t=([A-Za-z0-9_%-]+)&(?:amp;)?k=account/);
const resetToken = (stack, to) => linkIn(stack, to, /tenant\/reset\?t=([A-Za-z0-9_%-]+)/);
const me = async (cookies) => { const r = await call(profileRoute, { method: 'GET', cookies }); return { code: r.code, body: r.body }; };

// ── the rate limits ─────────────────────────────────────────────────────────────────────────────
test('each door has a limit per email and per IP, counted on both keys before the work', async () => {
  assert.deepEqual(JSON.parse(JSON.stringify(L.AUTH_LIMITS)), {
    signIn: { email: 8, ip: 30, windowSeconds: 900 }, signUp: { email: 3, ip: 10, windowSeconds: 3600 }, reset: { email: 3, ip: 10, windowSeconds: 900 },
    link: { email: 3, ip: 10, windowSeconds: 900 }, resend: { email: 3, ip: 10, windowSeconds: 900 }, account: { email: 10, ip: 30, windowSeconds: 3600 },
  });
  for (const [action, rule] of Object.entries(L.AUTH_LIMITS)) {
    const counts = {}; const seen = [];
    const limited = async (scope, id, limit, windowSeconds) => { seen.push([scope, limit, windowSeconds]); const k = `${scope}:${id}`; counts[k] = (counts[k] || 0) + 1; return counts[k] > limit; };
    // The email's limit: the same email from a new IP each time.
    for (let i = 1; i <= rule.email; i++) assert.deepEqual(await L.checkAuthLimit(limited, action, { email: 'One@Example.com ', ip: `10.0.0.${i}` }), { ok: true }, `${action}: try ${i} of an email passes`);
    assert.deepEqual(await L.checkAuthLimit(limited, action, { email: 'one@example.com', ip: '10.0.9.9' }), { ok: false, kind: 'email' }, `${action}: the email's next try is refused, whatever its case`);
    // The IP's limit: one IP, a new email each time.
    for (let i = 1; i <= rule.ip; i++) assert.deepEqual(await L.checkAuthLimit(limited, action, { email: `p${i}@example.com`, ip: '10.1.1.1' }), { ok: true }, `${action}: try ${i} of an IP passes`);
    assert.deepEqual(await L.checkAuthLimit(limited, action, { email: 'fresh@example.com', ip: '10.1.1.1' }), { ok: false, kind: 'ip' }, `${action}: the IP's next try is refused`);
    assert.ok(seen.every(([, , w]) => w === rule.windowSeconds), `${action}: its own window`);
    assert.equal(new Set(seen.map(([s]) => s)).size, 2, `${action}: two keys, the email's and the IP's`);
  }
  await assert.rejects(() => L.checkAuthLimit(async () => false, 'nothing', { email: 'a@b.co', ip: '1' }), /no limit named/);
});

test('the sign in route counts before it checks, and answers 429 without saying anything about the email', async () => {
  const stack = up();
  try {
    let checked = 0;
    const handler = signInRoute.createHandler({ limited: async () => true, enter: async () => { checked++; return { ok: false, reason: 'wrong' }; } });
    const r = await call(handler, { body: { email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' } });
    assert.equal(r.code, 429); assert.deepEqual(r.body, { error: L.TOO_MANY }); assert.equal(checked, 0, 'a limited try never reaches the password check');
    const up2 = signUpRoute.createHandler({ limited: async () => true, signUp: async () => { checked++; return { ok: true }; } });
    const r2 = await call(up2, { body: person(1) });
    assert.equal(r2.code, 429); assert.equal(checked, 0, 'a limited sign up makes nothing');
    assert.equal(stack.auth.users.size, 1);
  } finally { stack.restore(); }
});

test('through the real counter: the ninth sign in for one email in 15 minutes is refused, right password or not', async () => {
  const stack = up();
  try {
    for (let i = 1; i <= 8; i++) assert.equal((await signIn({ email: USER.email, password: 'not-the-password', door: 'realtor' }, {}, `198.51.100.${i}`)).code, 401, `try ${i}`);
    const ninth = await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' }, {}, '198.51.100.99');
    assert.equal(ninth.code, 429); assert.deepEqual(ninth.body, { error: L.TOO_MANY });
    assert.equal(stack.auth.sessions.size, 0, 'no session was opened');
    // Sign up: the fourth for one email in an hour.
    for (let i = 1; i <= 3; i++) await signUp({ ...person(7), password: 'short' }, `203.0.113.${i}`);
    assert.equal((await signUp(person(7), '203.0.113.50')).code, 429);
    // Reset and the emailed link: the same answer once limited.
    for (let i = 1; i <= 4; i++) { const r = await call(resetRequestRoute.default, { body: { email: 'who@example.com' }, ip: `192.0.2.${i}` }); assert.equal(r.code, 200); assert.deepEqual(r.body, resetRequestRoute.RESET_SENT); }
    const links = []; for (let i = 1; i <= 4; i++) links.push((await call(requestLink, { body: { email: 'who@example.com' }, ip: `192.0.2.${40 + i}` })).body);
    assert.ok(links.every((b) => JSON.stringify(b) === JSON.stringify(links[0])), 'the emailed link answers the same, limited or not');
  } finally { stack.restore(); }
});

// ── no reveal ───────────────────────────────────────────────────────────────────────────────────
test('a wrong password and an email with no account get the same answer at both doors', async () => {
  const stack = up();
  try {
    await signUp(person(1));
    for (const door of ['tenant', 'realtor']) {
      const known = await signIn({ email: door === 'tenant' ? 'maya1@example.com' : USER.email, password: 'not-the-password', door });
      const unknown = await signIn({ email: 'nobody@example.com', password: 'not-the-password', door });
      assert.equal(known.code, 401); assert.equal(unknown.code, 401);
      assert.deepEqual(known.body, { error: 'Email or password is not right.' }, door);
      assert.deepEqual(unknown.body, known.body, `${door}: the same body`);
      assert.deepEqual(rawCookies(known), rawCookies(unknown), `${door}: no cookie either way`);
    }
    // No email, no password, something that is not an email: the same line.
    for (const body of [{}, { email: 'x', password: 'y' }, { email: USER.email, password: '' }, { email: USER.email }]) assert.deepEqual((await signIn({ ...body, door: 'tenant' })).body, { error: A.COPY.wrong });
    assert.equal(A.COPY.wrong, 'Email or password is not right.');
  } finally { stack.restore(); }
});

test('forgot password and the emailed link answer the same for an email with an account and one without', async () => {
  const stack = up();
  try {
    await signUp(person(1));
    const known = await call(resetRequestRoute.default, { body: { email: 'maya1@example.com' } });
    const unknown = await call(resetRequestRoute.default, { body: { email: 'nobody@example.com' } });
    assert.equal(known.code, 200); assert.deepEqual(known.body, unknown.body);
    assert.ok(resetToken(stack, 'maya1@example.com'), 'the account got its link');
    assert.equal(stack.resend.sent.filter((m) => m.to === 'nobody@example.com').length, 0, 'nothing is sent to an email with no account');
    const a = await call(requestLink, { body: { email: 'maya1@example.com' } }); const b = await call(requestLink, { body: { email: 'nobody@example.com' } });
    assert.deepEqual(a.body, b.body);
    // The realtor's own login has no tenant profile: the tenant's reset sends it nothing.
    await call(resetRequestRoute.default, { body: { email: USER.email } });
    assert.equal(stack.resend.sent.filter((m) => m.to === USER.email).length, 0);
  } finally { stack.restore(); }
});

// ── the password rules ──────────────────────────────────────────────────────────────────────────
test('a password has at least 10 characters and is none of the bundled common ones', async () => {
  assert.equal(A.PASSWORD_MIN, 10);
  assert.equal(COMMON_PASSWORDS.length, 997, 'the 1,000 of the list, the ones that differ only by case folded together');
  assert.equal(new Set(COMMON_PASSWORDS).size, COMMON_PASSWORDS.length);
  for (const p of ['123456', 'password', 'qwertyuiop', '1234567890', 'QWERTYUIOP', ' Qwertyuiop ']) assert.ok(isCommonPassword(p), p);
  assert.equal(A.passwordProblem('123456789'), 'Use at least 10 characters.');
  assert.equal(A.passwordProblem('1234567890'), 'That password is one of the most common ones. Please choose another.');
  assert.equal(A.passwordProblem('Q1W2E3R4T5'), A.COPY.common, 'whatever the case of its letters');
  assert.equal(A.passwordProblem(GOOD), null);
  const stack = up();
  try {
    for (const [password, line] of [['short', A.COPY.tooShort], ['1234567890', A.COPY.common]]) {
      const r = await signUp({ ...person(1), password });
      assert.equal(r.code, 400); assert.equal(r.body.error, line); assert.equal(r.body.field, 'password');
    }
    assert.equal(stack.auth.users.size, 1, 'no login was made for a refused password');
    // The auth server's own refusal (its leaked password protection) reads as a leak.
    stack.auth.leaked.add('correct-horse-battery');
    const leaked = await signUp({ ...person(2), password: 'correct-horse-battery' });
    assert.equal(leaked.code, 400); assert.equal(leaked.body.error, 'That password has appeared in a data leak. Please choose another.');
    assert.equal(stack.auth.users.size, 1);
    for (const body of [{ ...person(3), firstName: ' ' }, { ...person(3), lastName: '' }, { ...person(4), email: 'not-an-email' }]) assert.equal((await signUp(body)).code, 400);
  } finally { stack.restore(); }
});

// ── sign up ─────────────────────────────────────────────────────────────────────────────────────
test('a tenant sign up makes a tenant only login, signs the tenant in and sends the confirmation: no realtor profile, no trial, no founder slot', async () => {
  const stack = up();
  try {
    const profilesBefore = stack.db.tables.profiles.length;
    const r = await signUp(person(1));
    assert.equal(r.code, 200); assert.deepEqual(r.body, { ok: true, next: '/my-application' });
    const user = stack.auth.byEmail('maya1@example.com');
    assert.equal(user.app_metadata.account_kind, 'tenant', 'marked tenant only as it is made');
    assert.equal(user.email_confirmed_at, null);
    assert.ok(RS.isTenantOnly(stack.auth.publicUser(user)));
    assert.equal(stack.db.tables.profiles.length, profilesBefore, 'no realtor profile row');
    assert.equal(stack.db.tables.profiles.some((p) => p.id === user.id || p.email === user.email), false);
    assert.deepEqual(stack.auth.founderSlots, [], 'no founder slot');
    // The session: the tenant's own cookie, http only, and no Supabase cookie.
    const set = rawCookies(r);
    assert.equal(set.length, 1); assert.match(set[0], /^rl_tenant=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    assert.equal(stack.auth.sessions.size, 0, 'no Supabase session is left open');
    const mine = await me(cookiesOf(r));
    assert.equal(mine.code, 200); assert.deepEqual(mine.body.account, { confirmed: false });
    assert.equal(mine.body.facts.firstName, 'Maya'); assert.equal(mine.body.facts.lastName, 'Okafor'); assert.equal(mine.body.facts.fullName, 'Maya Okafor'); assert.equal(mine.body.email, 'maya1@example.com');
    // The confirmation email: one, to the address, with a link of ours and nothing else.
    const mail = stack.resend.sent.filter((m) => m.to === 'maya1@example.com');
    assert.equal(mail.length, 1); assert.equal(mail[0].subject, 'Confirm your email for Rentletter');
    assert.match(mail[0].html, /https:\/\/rentletter\.test\/my-application\/confirm\?t=[A-Za-z0-9_-]{40,}&k=account/);
    assert.ok(!mail[0].html.includes(GOOD));
    // A second sign up with the same email: the one line, and no second login.
    const again = await signUp({ ...person(1), password: 'another-good-one-9' });
    assert.equal(again.code, 409); assert.deepEqual(again.body, { error: 'This email already has an account. Sign in instead.', code: 'exists' });
    const realtors = await signUp({ ...person(1), email: USER.email });
    assert.equal(realtors.code, 409, 'an email a realtor holds is taken too: one login per email');
    assert.equal(stack.auth.users.size, 2);
  } finally { stack.restore(); }
});

test('a realtor sign up still gets the profile row, the trial and, on confirming, a founder slot; a tenant gets none, before and after confirming', async () => {
  const stack = up();
  try {
    const client = stack.auth.passwordClient();
    const { data } = await client.auth.signUp({ email: 'new.realtor@example.com', password: 'realtor-pass-123' });
    const row = stack.db.tables.profiles.find((p) => p.id === data.user.id);
    assert.ok(row, 'the profile row'); assert.equal(row.subscription_status, 'pending'); assert.equal(row.plan, 'trial'); assert.ok(Date.parse(row.trial_ends_at) > Date.now() + 6 * 86400000);
    assert.deepEqual(stack.auth.founderSlots, [], 'no slot before confirming');
    stack.auth.confirm('new.realtor@example.com');
    assert.deepEqual(stack.auth.founderSlots, [data.user.id], 'the founder slot, on confirming');
    // The tenant: nothing at sign up, nothing on confirming.
    const r = await signUp(person(1));
    const tenant = stack.auth.byEmail('maya1@example.com');
    const done = await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    assert.equal(done.redirected, '/my-application?account=confirmed');
    assert.ok(stack.auth.byEmail('maya1@example.com').email_confirmed_at);
    assert.deepEqual(stack.auth.founderSlots, [data.user.id], 'a tenant never takes a founder slot');
    assert.equal(stack.db.tables.profiles.some((p) => p.id === tenant.id), false, 'and never a profile row');
    assert.equal((await me(cookiesOf(r))).body.account.confirmed, true);
  } finally { stack.restore(); }
});

// ── the draft ───────────────────────────────────────────────────────────────────────────────────
test('an unconfirmed account builds on a draft that nothing finds by its email, and shares nothing', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1)); const cookies = cookiesOf(r);
    const user = stack.auth.byEmail('maya1@example.com');
    const row = stack.db.tables.tenant_profiles.find((p) => p.auth_user_id === user.id);
    assert.ok(row && row.draft === true, 'the draft row');
    assert.equal(row.email_key, S.draftKeyFor(user.id)); assert.notEqual(row.email_key, S.emailKey('maya1@example.com'));
    assert.equal(await S.getProfileByEmail('maya1@example.com'), null, 'not found by its email');
    assert.equal(await S.ensureProfileForEmail('maya1@example.com'), null);
    // It can be edited.
    const save = await call(profileRoute, { cookies, body: { action: 'update-facts', form: { firstName: 'Maya', lastName: 'Okafor', phone: '4165550142', employer: 'Northwind Clinic' } } });
    assert.equal(save.code, 200);
    // It shares nothing, by any action, and cannot move to another address.
    for (const action of ['apply', 'stop', 'agent-share', 'agent-invite', 'agent-search']) {
      const s = await call(sharesRoute, { cookies, body: { action, inviteToken: 'x', applicationNumber: 'RL-2026-TEST-A1A1', id: 'x' } });
      assert.equal(s.code, 403, action); assert.equal(s.body.code, 'unconfirmed');
    }
    assert.equal(stack.db.tables.profile_shares.length, 0);
    const move = await call(profileRoute, { cookies, body: { action: 'request-email-change', newEmail: 'else@example.com' } });
    assert.equal(move.code, 403); assert.equal(move.body.code, 'unconfirmed');
    // Someone else applies with that email: the application goes to the email's own profile,
    // never to the draft, and the draft's owner cannot see it.
    const app = { applicationNumber: 'RL-2026-ZZZZ-0001', ownerToken: 'OWNERTOKEN0000000000000000000001', email: 'maya1@example.com', fullName: 'The Real Maya', createdAt: new Date().toISOString(), apartment: { address: '1 Real St' } };
    const real = await S.attachApplication(app);
    assert.notEqual(real.id, row.id); assert.equal(real.authUserId, undefined);
    const mine = await me(cookies);
    assert.equal(mine.body.id, row.id); assert.deepEqual(mine.body.applications, [], 'the draft holds no application');
    assert.ok(!JSON.stringify(mine.body).includes('OWNERTOKEN'), 'and no owner token');
    // The resend: again to the address; a confirmed account is sent nothing.
    const before = stack.resend.sent.length;
    assert.equal((await call(resendRoute, { cookies })).code, 200);
    assert.equal(stack.resend.sent.length, before + 1);
    assert.equal((await call(resendRoute, {})).code, 401);
  } finally { stack.restore(); }
});

// ── applying with the profile waits for the confirmation, on the server ─────────────────────────
test('the prefill route: an unconfirmed account gets nothing of its draft, a confirmed one gets its profile', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1)); const cookies = cookiesOf(r);
    await call(profileRoute, { cookies, body: { action: 'update-facts', form: { firstName: 'Maya', lastName: 'Okafor', phone: '4165550142', employer: 'Northwind Clinic' } } });
    const refused = await call(prefillRoute, { method: 'GET', cookies });
    assert.equal(refused.code, 403);
    assert.deepEqual(refused.body, { error: 'Confirm your email first. We sent you a link when you signed up.', code: 'unconfirmed' }, 'the answer is the refusal and nothing else');
    assert.ok(!JSON.stringify(refused.body).includes('Northwind') && !('form' in refused.body) && !('email' in refused.body), 'no draft, not one fact of it');
    assert.equal((await call(prefillRoute, { method: 'GET' })).code, 401, 'nobody signed in is still 401');
    // Confirmed: the same session reads its profile, as any signed in tenant does.
    await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    const ok = await call(prefillRoute, { method: 'GET', cookies });
    assert.equal(ok.code, 200); assert.equal(ok.body.ok, true); assert.equal(ok.body.email, 'maya1@example.com');
    assert.equal(ok.body.form.fullName, 'Maya Okafor'); assert.equal(ok.body.form.employer, 'Northwind Clinic'); assert.equal(ok.body.form.phone, '4165550142');
    // A profile with no account (the emailed link alone) reads its facts as it always did.
    const plain = S.blankProfile('plain@example.com'); plain.facts = S.cleanFacts({ firstName: 'Plain', lastName: 'Tenant' }); await S.saveProfile(plain);
    const token = await S.createSession(plain.id);
    assert.equal((await call(prefillRoute, { method: 'GET', cookies: { rl_tenant: token } })).code, 200);
  } finally { stack.restore(); }
});

test('the prefill ticket route: an unconfirmed account gets no ticket, a confirmed one gets a ticket for its profile', async () => {
  const stack = up();
  try {
    const { sessionProof } = await import('../../lib/prefillRecord.js');
    const r = await signUp(person(1)); const cookies = cookiesOf(r);
    // The pointer from a profile's id to its key, as Upstash holds a string (quoted): the route's
    // own session proof reads it.
    const point = async () => { const row = stack.db.tables.tenant_profiles.find((p) => p.email === 'maya1@example.com'); stack.kv.values[`tprofile_id:${row.id}`] = JSON.stringify(row.email_key); return row; };
    await point();
    assert.ok(await sessionProof(req({ cookies })), 'the session itself is a good one: the refusal below is the account\'s, not the session\'s');
    const refused = await call(prefillTicketRoute, { cookies, body: { source: 'profile' } });
    assert.equal(refused.code, 200); assert.deepEqual(refused.body, { ok: false }, 'no ticket, and no reason, as the route answers every caller it cannot place');
    assert.equal(Object.keys(stack.kv.values).filter((k) => /ticket/i.test(k) && !k.startsWith('trl:')).length, 0, 'nothing was minted (the rate limit count aside)');
    assert.deepEqual((await call(prefillTicketRoute, { body: { source: 'profile' } })).body, { ok: false }, 'nobody signed in gets none either');
    await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    await point();
    const ok = await call(prefillTicketRoute, { cookies, body: { source: 'profile' } });
    assert.equal(ok.code, 200); assert.equal(ok.body.ok, true); assert.ok(typeof ok.body.ticket === 'string' && ok.body.ticket.length >= 20, 'a confirmed account gets its ticket');
    assert.deepEqual(Object.keys(ok.body).sort(), ['ok', 'ticket'], 'and nothing else');
    // The two other sources are untouched by the account: an owner token still proves a previous application.
    const app = { applicationNumber: 'RL-2026-ABCD-EFGH', ownerToken: 'OWNERTOKENSECRETOWNERTOKENSECRET', email: 'else@example.com', fullName: 'Else Where', createdAt: new Date().toISOString() };
    await stack.kv.fetch(`${process.env.KV_REST_API_URL}/set/app:${app.applicationNumber}`, { method: 'POST', body: JSON.stringify(app) });
    const prev = await call(prefillTicketRoute, { body: { source: 'previous_application', applicationNumber: app.applicationNumber, ownerToken: app.ownerToken } });
    assert.equal(prev.body.ok, true, 'an owner token link works exactly as before');
  } finally { stack.restore(); }
});

test('confirming is one POST: a GET writes nothing, the draft becomes the email\'s profile with the same id, and the link works once', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1)); const cookies = cookiesOf(r);
    const before = await me(cookies);
    const t = confirmToken(stack, 'maya1@example.com');
    const get = await call(confirmRoute, { method: 'GET', query: { t } });
    assert.equal(get.code, 302); assert.match(get.redirected, /^\/my-application\/confirm\?t=.*&k=account$/);
    assert.equal(stack.auth.byEmail('maya1@example.com').email_confirmed_at, null, 'a GET confirms nothing');
    assert.ok(await A.peekLink('confirm', t), 'and leaves the link');
    const post = await call(confirmRoute, { body: { t } });
    assert.equal(post.code, 303); assert.equal(post.redirected, '/my-application?account=confirmed');
    assert.match(rawCookies(post)[0], /^rl_tenant=[^;]+; Path=\/; HttpOnly/);
    const after = await me(cookiesOf(post));
    assert.equal(after.body.id, before.body.id, 'the same profile'); assert.deepEqual(after.body.account, { confirmed: true });
    const row = stack.db.tables.tenant_profiles.find((p) => p.id === before.body.id);
    assert.equal(row.draft, false); assert.equal(row.email_key, S.emailKey('maya1@example.com')); assert.ok(row.email_verified_at);
    assert.equal((await S.getProfileByEmail('maya1@example.com')).id, before.body.id, 'now found by its email');
    // The session opened at sign up still opens the profile.
    assert.deepEqual((await me(cookies)).body.account, { confirmed: true });
    // Used once.
    const again = await call(confirmRoute, { body: { t } });
    assert.equal(again.redirected, '/my-application?account=expired');
    for (const bad of ['', 'x', 'a'.repeat(43)]) assert.equal((await call(confirmRoute, { body: { t: bad } })).redirected, '/my-application?account=expired');
    // Sharing is no longer refused for being unconfirmed.
    const s = await call(sharesRoute, { cookies, body: { action: 'stop', id: 'nothing' } });
    assert.notEqual(s.body && s.body.code, 'unconfirmed');
  } finally { stack.restore(); }
});

test('the takeover: a confirmed account takes over the profile that already holds its email, and nothing is lost', async () => {
  const stack = up();
  try {
    // The profile from before: an application, facts, an owner token.
    const app = { applicationNumber: 'RL-2026-KEEP-0001', ownerToken: 'OWNERTOKEN0000000000000000000002', email: 'maya1@example.com', fullName: 'Maya Okafor', phone: '4165550142', employer: 'Northwind Clinic', annualIncome: '85000', createdAt: new Date(Date.now() - 86400000).toISOString(), apartment: { address: '214 Shaw St' } };
    const old = await S.attachApplication(app);
    { const p = await S.getProfileById(old.id); p.facts.employer = 'Northwind Clinic'; p.facts.phone = '4165550142'; await S.saveProfile(p); }
    const oldFacts = { ...(await S.getProfileById(old.id)).facts };
    const r = await signUp(person(1)); const cookies = cookiesOf(r);
    const draftId = (await me(cookies)).body.id;
    assert.notEqual(draftId, old.id);
    // The draft is edited: one fact the old profile lacks, one it already has.
    await call(profileRoute, { cookies, body: { action: 'update-facts', form: { firstName: 'Maya', lastName: 'Okafor', jobTitle: 'Clinic Coordinator', employer: 'Somewhere Else Inc.' } } });
    // Not confirmed: the old profile is untouched and unlinked, and the account cannot see it.
    assert.equal((await S.getProfileById(old.id)).authUserId, undefined);
    assert.equal((await me(cookies)).body.applications.length, 0);
    const signedIn = await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' });
    assert.equal(signedIn.code, 200); assert.equal((await me(cookiesOf(signedIn))).body.id, draftId, 'a sign in before confirming opens the draft, never the profile');
    assert.equal((await S.getProfileById(old.id)).authUserId, undefined, 'an unconfirmed account never takes a profile over');
    // Confirmed.
    const post = await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    const after = await me(cookiesOf(post));
    assert.equal(after.body.id, old.id, 'the profile that held the email is the one kept');
    assert.deepEqual(after.body.account, { confirmed: true });
    assert.equal(after.body.applications.length, 1); assert.equal(after.body.applications[0].applicationNumber, 'RL-2026-KEEP-0001'); assert.equal(after.body.applications[0].ownerToken, 'OWNERTOKEN0000000000000000000002');
    for (const [k, v] of Object.entries(oldFacts)) if (v !== '' && v != null && k !== 'email') assert.deepEqual(after.body.facts[k], v, `the profile keeps its ${k}`);
    assert.equal(after.body.facts.employer, 'Northwind Clinic', 'what the profile had stays');
    assert.equal(after.body.facts.jobTitle, 'Clinic Coordinator', 'what it lacked comes from the draft');
    const user = stack.auth.byEmail('maya1@example.com');
    assert.equal(stack.db.tables.tenant_profiles.find((p) => p.id === old.id).auth_user_id, user.id);
    assert.equal(stack.db.tables.tenant_profiles.some((p) => p.id === draftId), false, 'the draft row is gone');
    assert.equal(stack.db.tables.tenant_profiles.filter((p) => p.auth_user_id === user.id).length, 1, 'one profile a login');
    // The session opened on the draft finds the profile that took its place.
    assert.equal((await me(cookies)).body.id, old.id);
    // Confirming again changes nothing.
    const again = await A.confirmAccount({ id: user.id, email: user.email });
    assert.equal(again.id, old.id);
    assert.deepEqual(stack.auth.founderSlots, []);
  } finally { stack.restore(); }
});

test('the emailed sign in link proves the address: it confirms an account that waited, and takes the profile over', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1));
    const draftId = (await me(cookiesOf(r))).body.id;
    await call(requestLink, { body: { email: 'maya1@example.com' } });
    const t = linkIn(stack, 'maya1@example.com', /confirm\?t=([A-Za-z0-9_%-]+)"/);
    assert.ok(t, 'an unconfirmed account gets the emailed link too');
    const res = fakeRes(); await verifyLink(req({ body: { t } }), res);
    assert.equal(res.redirected, '/my-application');
    assert.ok(stack.auth.byEmail('maya1@example.com').email_confirmed_at, 'the login is confirmed');
    const after = await me(cookiesOf(res));
    assert.equal(after.body.id, draftId); assert.deepEqual(after.body.account, { confirmed: true });
  } finally { stack.restore(); }
});

// ── one login per email ─────────────────────────────────────────────────────────────────────────
test('sign in: a realtor gets the realtor session, a tenant the tenant session and never a realtor one, and a login that is both lands on the side of its door', async () => {
  const stack = up();
  try {
    // The realtor, at the realtor's door: the Supabase cookie, no tenant cookie, the dashboard.
    const realtor = await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' });
    assert.equal(realtor.code, 200); assert.deepEqual(realtor.body, { ok: true, next: '/dashboard', realtor: true, tenant: false });
    assert.deepEqual(Object.keys(cookiesOf(realtor)), [SESSION_COOKIE]);
    const client = stack.auth.serverClient({ getAll: () => Object.entries(cookiesOf(realtor)).map(([name, value]) => ({ name, value })), setAll() {} }, stack.rlsFor);
    assert.equal((await RS.realtorUser(client)).id, USER.id, 'the cookie opens the realtor\'s session');
    assert.equal(stack.db.tables.tenant_profiles.length, 0, 'the realtor\'s door makes no tenant profile');
    // A confirmed tenant: the tenant's cookie alone, and no Supabase session left open.
    const open0 = stack.auth.sessions.size;
    const up1 = await signUp(person(1)); await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    const tenant = await signIn({ email: 'Maya1@Example.com', password: GOOD, door: 'tenant' });
    assert.equal(tenant.code, 200); assert.deepEqual(tenant.body, { ok: true, next: '/my-application', realtor: false, tenant: true });
    assert.deepEqual(Object.keys(cookiesOf(tenant)), ['rl_tenant']);
    assert.equal(stack.auth.sessions.size, open0, 'the password check closed its own session');
    assert.equal((await me(cookiesOf(tenant))).body.id, (await me(cookiesOf(up1))).body.id);
    // The tenant at the realtor's door: told so, with the address to write to, and no cookie.
    const wrongDoor = await signIn({ email: 'maya1@example.com', password: GOOD, door: 'realtor' });
    assert.equal(wrongDoor.code, 403);
    assert.deepEqual(wrongDoor.body, { error: 'This email is set up as a tenant. Contact us to add a realtor account. info@rentletter.ca', code: 'tenant_only' });
    assert.deepEqual(rawCookies(wrongDoor), []); assert.equal(stack.auth.sessions.size, open0);
    // An unconfirmed tenant at the realtor's door: the same, and at a wrong password nothing.
    await signUp(person(2));
    assert.equal((await signIn({ email: 'maya2@example.com', password: GOOD, door: 'realtor' })).body.code, 'tenant_only');
    assert.deepEqual((await signIn({ email: 'maya2@example.com', password: 'not-the-password', door: 'realtor' })).body, { error: A.COPY.wrong });
    // The realtor at the tenant's door: a tenant profile is made (the email is confirmed), both
    // sessions are set, and the door decides: the tenant's door opens the tenant profile.
    const both = await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'tenant' });
    assert.deepEqual(both.body, { ok: true, next: '/my-application', realtor: true, tenant: true });
    assert.deepEqual(Object.keys(cookiesOf(both)).sort(), ['rl_tenant', SESSION_COOKIE].sort());
    const mine = await me(cookiesOf(both));
    assert.equal(mine.body.email, USER.email); assert.deepEqual(mine.body.account, { confirmed: true });
    assert.equal(stack.db.tables.tenant_profiles.find((p) => p.id === mine.body.id).auth_user_id, USER.id);
    // From then on the realtor's door still opens the dashboard, with both sessions set, and
    // nothing asks a second time.
    const again = await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' });
    assert.deepEqual(again.body, { ok: true, next: '/dashboard', realtor: true, tenant: true });
    assert.deepEqual(Object.keys(cookiesOf(again)).sort(), ['rl_tenant', SESSION_COOKIE].sort());
    // No answer of the route names the old chooser, whatever the door or the login.
    for (const door of ['tenant', 'realtor', undefined, 'choose']) assert.notEqual((await signIn({ email: USER.email, password: REALTOR_PASSWORD, door })).body.next, '/choose');
    assert.ok(!/\/choose/.test(src('pages/api/auth/sign-in.js') + src('pages/signin.js') + src('components/tenant/TenantAuthForm.js')), 'no sign in code names the chooser');
    // A realtor sign up that has not confirmed is told to confirm, as before.
    await stack.auth.passwordClient().auth.signUp({ email: 'waiting@example.com', password: 'realtor-pass-123' });
    const waiting = await signIn({ email: 'waiting@example.com', password: 'realtor-pass-123', door: 'realtor' });
    assert.equal(waiting.code, 401); assert.equal(waiting.body.error, 'Please confirm your email first, check your inbox for the confirmation link.');
  } finally { stack.restore(); }
});

// ── who can see your profile, opened ────────────────────────────────────────────────────────────
test('opening Who can see your profile is kept on the profile: once, for the tenant alone, and it reads back in every session', async () => {
  const stack = up();
  try {
    const first = cookiesOf(await signUp(person(1)));
    assert.equal((await me(first)).body.sharesOpened, false, 'not opened yet');
    // Nobody signed in: nothing is recorded.
    assert.equal((await call(profileRoute, { body: { action: 'shares-opened' } })).code, 401);
    const said = await call(profileRoute, { cookies: first, body: { action: 'shares-opened' } });
    assert.equal(said.code, 200); assert.deepEqual(said.body, { ok: true, sharesOpened: true });
    assert.equal((await me(first)).body.sharesOpened, true);
    const at = (await S.getProfileById((await me(first)).body.id)).sharesOpenedAt;
    assert.ok(Date.parse(at) > 0, 'the moment it was first opened');
    // A second device: another session of the same tenant reads it.
    const second = cookiesOf(await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' }));
    assert.notEqual(second.rl_tenant, first.rl_tenant);
    assert.equal((await me(second)).body.sharesOpened, true, 'it holds on another device');
    // Said again, the moment does not move; an edit of the facts keeps it.
    await call(profileRoute, { cookies: second, body: { action: 'shares-opened' } });
    await call(profileRoute, { cookies: second, body: { action: 'update-facts', form: { firstName: 'Maya', lastName: 'Okafor', email: 'maya1@example.com', jobTitle: 'Nurse' } } });
    assert.equal((await S.getProfileById((await me(first)).body.id)).sharesOpenedAt, at);
    // Another tenant's profile is untouched.
    const other = cookiesOf(await signUp(person(2)));
    assert.equal((await me(other)).body.sharesOpened, false);
    // The realtor's view of a profile never carries it.
    assert.ok(!/sharesOpened/.test(src('lib/profileShareStore.js')), 'a realtor reads nothing of it');
  } finally { stack.restore(); }
});

// ── the switch ──────────────────────────────────────────────────────────────────────────────────
test('one login, two sides: the switch opens the other side with no password, only for the same login, and never a realtor session', async () => {
  const stack = up();
  try {
    const sw = (opts) => call(switchRoute.default, opts);
    const page = async (cookies) => (await choosePage.getServerSideProps({ req: req({ cookies }), res: Object.assign(fakeRes(), { getHeader() {} }), query: {} })).redirect;
    // Nobody: nothing is offered, nothing is opened, and an old chooser link lands on the home page.
    assert.equal((await sw({ method: 'GET' })).code, 401);
    for (const to of ['tenant', 'realtor']) { const r = await sw({ body: { to } }); assert.equal(r.code, 401); assert.deepEqual(rawCookies(r), []); }
    assert.deepEqual(await page({}), { destination: '/', permanent: false });
    assert.equal((await sw({ method: 'DELETE' })).code, 405);

    // A realtor with no tenant profile: no switch is offered, and asking for one opens nothing.
    const realtor = cookiesOf(await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' }));
    assert.deepEqual((await sw({ method: 'GET', cookies: realtor })).body, { tenant: false, realtor: false });
    const none = await sw({ cookies: realtor, body: { to: 'tenant' } });
    assert.equal(none.code, 403); assert.deepEqual(rawCookies(none), []);
    assert.equal(stack.db.tables.tenant_profiles.length, 0, 'the switch never makes a profile');
    assert.deepEqual(await page(realtor), { destination: '/dashboard', permanent: false });

    // A tenant only login: no realtor side, with its tenant cookie or with anything else.
    await signUp(person(1)); await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    const tenant = cookiesOf(await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' }));
    assert.deepEqual((await sw({ method: 'GET', cookies: tenant })).body, { tenant: false, realtor: false });
    const refused = await sw({ cookies: tenant, body: { to: 'realtor' } });
    assert.equal(refused.code, 403); assert.deepEqual(rawCookies(refused), []);
    assert.equal((await sw({ cookies: tenant, body: { to: 'tenant' } })).code, 401, 'the tenant side is asked for with a realtor session only');
    assert.deepEqual(await page(tenant), { destination: '/my-application', permanent: false });
    // A tenant only login's own Supabase session, held in the realtor's cookie, opens neither side.
    const forged = { [SESSION_COOKIE]: stack.auth.open(stack.auth.byEmail('maya1@example.com')).access_token };
    assert.equal((await sw({ method: 'GET', cookies: forged })).code, 401);
    for (const to of ['tenant', 'realtor']) { const r = await sw({ cookies: forged, body: { to } }); assert.equal(r.code, 401); assert.deepEqual(rawCookies(r), []); }

    // A login that is both (the realtor signed in at the tenant's door): each side offers the other.
    const both = cookiesOf(await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'tenant' }));
    assert.deepEqual((await sw({ method: 'GET', cookies: both })).body, { tenant: true, realtor: true });
    const mineId = (await me(both)).body.id;
    // To the realtor side, with the realtor session of the same login: the dashboard, no new cookie.
    const toRealtor = await sw({ cookies: both, body: { to: 'realtor' } });
    assert.deepEqual(toRealtor.body, { ok: true, next: '/dashboard' }); assert.deepEqual(rawCookies(toRealtor), []);
    // To the tenant side, with the tenant's cookie already open for that profile: nothing new.
    const toTenant = await sw({ cookies: both, body: { to: 'tenant' } });
    assert.deepEqual(toTenant.body, { ok: true, next: '/my-application' }); assert.deepEqual(rawCookies(toTenant), []);
    // The realtor's session alone (the tenant's cookie gone): the switch opens the tenant's cookie
    // for the profile that login owns, and nothing else.
    const onlyRealtor = { [SESSION_COOKIE]: both[SESSION_COOKIE] };
    assert.deepEqual((await sw({ method: 'GET', cookies: onlyRealtor })).body, { tenant: true, realtor: false });
    const opened = await sw({ cookies: onlyRealtor, body: { to: 'tenant' } });
    assert.deepEqual(opened.body, { ok: true, next: '/my-application' });
    assert.deepEqual(Object.keys(cookiesOf(opened)), ['rl_tenant']);
    assert.match(rawCookies(opened)[0], /; HttpOnly; /, 'the tenant\'s cookie is http only');
    assert.equal((await me(cookiesOf(opened))).body.id, mineId, 'it is the profile the login owns');
    // The tenant's cookie alone (the realtor's session gone): the realtor side is offered, and the
    // switch opens no realtor session: it answers the realtor's door.
    const onlyTenant = { rl_tenant: both.rl_tenant };
    const sessions = stack.auth.sessions.size;
    assert.deepEqual((await sw({ method: 'GET', cookies: onlyTenant })).body, { tenant: false, realtor: true });
    const door = await sw({ cookies: onlyTenant, body: { to: 'realtor' } });
    assert.deepEqual(door.body, { ok: true, next: '/signin' }); assert.deepEqual(rawCookies(door), []);
    assert.equal(stack.auth.sessions.size, sessions, 'no Supabase session was opened');
    // The tenant's cookie of the login that is both, beside ANOTHER realtor's session: never that
    // realtor's dashboard, and that realtor is never handed this profile.
    await stack.auth.passwordClient().auth.signUp({ email: 'other.realtor@example.com', password: 'another-pass-2026' });
    stack.auth.confirm('other.realtor@example.com');
    const otherUser = stack.auth.byEmail('other.realtor@example.com');
    assert.ok(otherUser && !RS.isTenantOnly(otherUser), 'the other realtor exists');
    const mixed = { rl_tenant: both.rl_tenant, [SESSION_COOKIE]: stack.auth.open(otherUser).access_token };
    assert.deepEqual((await sw({ cookies: mixed, body: { to: 'realtor' } })).body, { ok: true, next: '/signin' }, 'another login\'s realtor session is not this tenant\'s other side');
    const otherAsks = await sw({ cookies: mixed, body: { to: 'tenant' } });
    assert.equal(otherAsks.code, 403, 'a realtor with no profile of their own is not given the one in the cookie beside them'); assert.deepEqual(rawCookies(otherAsks), []);
    // An unknown side.
    assert.equal((await sw({ cookies: both, body: { to: 'office' } })).code, 400);
    // An unconfirmed account's draft is never a side: the realtor route refuses the login anyway,
    // and a draft offers no realtor side.
    const draft = cookiesOf(await signUp(person(3)));
    assert.deepEqual((await sw({ method: 'GET', cookies: draft })).body, { tenant: false, realtor: false });
    assert.equal((await sw({ cookies: draft, body: { to: 'realtor' } })).code, 403);
  } finally { stack.restore(); }
});

// ── the wall ────────────────────────────────────────────────────────────────────────────────────
const API = walk(join(ROOT, 'pages', 'api')).map((p) => relative(ROOT, p));
const PAGES = walk(join(ROOT, 'pages')).map((p) => relative(ROOT, p)).filter((p) => !p.startsWith('pages/api/'));
const READS_SESSION = /getSupabaseServerClient\(|withRealtor\(|requireRealtor\(/;
// The only places a Supabase session's user is read with no check of its kind: the shared check
// itself, the callback that turns a realtor's emailed code into a session, and the one tenant
// route that ends the realtor sessions of its own login.
const BARE_ALLOWED = ['lib/realtorSession.js', 'lib/tenantAccount.js'];

test('no route or page reads a Supabase session except through the shared check', () => {
  const lib = walk(join(ROOT, 'lib')).map((p) => relative(ROOT, p));
  // On the server: a file that takes the cookie client (lib/supabase/server.js), and every lib file.
  const code = (p) => src(p).split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  const server = [...API, ...PAGES].filter((p) => /supabase\/server/.test(src(p)));
  const bare = [...server, ...lib].filter((p) => /auth\s*\.\s*getUser\(|auth\s*\.\s*getSession\(/.test(code(p)) && !BARE_ALLOWED.includes(p));
  assert.deepEqual(bare, [], 'a session read that skips lib/realtorSession.js realtorUser');
  for (const p of [...API, ...PAGES]) {
    const text = src(p);
    if (!READS_SESSION.test(text)) continue;
    if (p === 'pages/auth/callback.js' || p === 'pages/api/tenant/auth/account.js') continue; // named above
    assert.ok(/realtorUser\(|withRealtor\(|requireRealtor\(/.test(text), `${p} reads its user through the shared check`);
  }
  assert.match(src('lib/realtorRoute.js'), /const user = await realtorUser\(supabase\);/);
  assert.match(src('lib/realtorAuth.js'), /const user = await realtorUser\(supabase\);/);
});

test('a tenant only session is refused by every realtor route and page, and reads no realtor row', async () => {
  const stack = up();
  try {
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake'; overrideFeature('referrals', true); // so each route reaches its session check
    await signUp(person(1)); await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    // What a person holds who signs in to the auth server directly with the tenant's password.
    const token = stack.auth.open(stack.auth.byEmail('maya1@example.com')).access_token;
    const cookies = { [SESSION_COOKIE]: token };
    const client = stack.auth.serverClient({ getAll: () => [{ name: SESSION_COOKIE, value: token }], setAll() {} }, stack.rlsFor);
    assert.ok((await client.auth.getUser()).data.user, 'the auth server knows the session');
    assert.equal(await RS.realtorUser(client), null, 'the shared check refuses it');
    for (const table of ['listings', 'profiles', 'listing_applicants']) assert.deepEqual((await client.from(table).select('*')).data, [], `row level security: no ${table} row`);
    const routes = API.filter((p) => /realtorUser\(|withRealtor\(|requireRealtor\(/.test(src(p)));
    assert.ok(routes.length >= 55, `the realtor routes (${routes.length})`);
    const writes = stack.db.updates.length + stack.db.inserts.length + stack.db.deletions.length;
    const odd = [];
    for (const p of routes) {
      const handler = (await import(`../../${p}`)).default;
      const codes = [];
      for (const method of ['POST', 'GET']) { const res = await call(handler, { method, cookies, body: { listingId: 'L1', id: 'J1', applicantId: 'J1', linkId: 'J1' }, query: { listingId: 'L1', id: 'J1' } }); codes.push(res.code); }
      if (!(codes.includes(401) && codes.every((c) => c === 401 || c === 405))) odd.push(`${p} (${codes.join(', ')})`);
    }
    assert.deepEqual(odd, [], 'every realtor route answers a tenant only session 401 (or 405 to a method it does not take), and nothing else');
    assert.equal(stack.db.updates.length + stack.db.inserts.length + stack.db.deletions.length, writes, 'and nothing was written');
    // The realtor's own session passes the same routes' first check (never a 401).
    const realtorToken = stack.auth.open(stack.auth.byEmail(USER.email)).access_token;
    const ok = await call((await import('../../pages/api/notifications.js')).default, { method: 'GET', cookies: { [SESSION_COOKIE]: realtorToken } });
    assert.notEqual(ok.code, 401);
    // The pages.
    for (const p of ['pages/dashboard.js', 'pages/profile.js', 'pages/circle.js', 'pages/billing.js', 'pages/onboarding.js', 'pages/listing/[id].js']) {
      const page = await import(`../../${p}`);
      const out = await page.getServerSideProps({ req: req({ cookies }), res: Object.assign(fakeRes(), { getHeader() {} }), query: { id: 'L1' }, params: { id: 'L1' }, resolvedUrl: '/' });
      assert.ok(out.redirect && /^\/signin/.test(out.redirect.destination), `${p} sends a tenant only session to sign in`);
    }
    // An old link to the chooser draws nothing: with no session it can use, the home page.
    const choose = await (await import('../../pages/choose.js')).getServerSideProps({ req: req({ cookies }), res: Object.assign(fakeRes(), { getHeader() {} }), query: {} });
    assert.equal(choose.redirect.destination, '/');
  } finally { delete process.env.STRIPE_SECRET_KEY; overrideFeature('referrals', undefined); stack.restore(); }
});

// ── forgot password, the settings ───────────────────────────────────────────────────────────────
test('forgot password: the link sets the new password once, signs the tenant in, ends the old sessions and confirms the address', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1)); const old = cookiesOf(r);
    await call(resetRequestRoute.default, { body: { email: 'maya1@example.com' } });
    const t = resetToken(stack, 'maya1@example.com');
    const bad = await call(resetRoute, { body: { t, password: '1234567890' } });
    assert.equal(bad.code, 400); assert.equal(bad.body.error, A.COPY.common);
    assert.ok(await A.peekLink('reset', t), 'a refused password leaves the link');
    const done = await call(resetRoute, { body: { t, password: 'maple-harbour-77' } });
    assert.equal(done.code, 200); assert.deepEqual(done.body, { ok: true, next: '/my-application' });
    assert.equal((await me(old)).code, 401, 'the session from before the reset is ended');
    assert.equal((await me(cookiesOf(done))).body.account.confirmed, true, 'the link proved the address');
    assert.equal((await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' })).code, 401, 'the old password is gone');
    assert.equal((await signIn({ email: 'maya1@example.com', password: 'maple-harbour-77', door: 'tenant' })).code, 200);
    const again = await call(resetRoute, { body: { t, password: 'another-one-here-5' } });
    assert.equal(again.code, 410); assert.equal(again.body.code, 'expired');
    // The link expires in 30 minutes.
    await call(resetRequestRoute.default, { body: { email: 'maya1@example.com' } });
    const t2 = resetToken(stack, 'maya1@example.com');
    stack.kv.clock.advance(31 * 60);
    assert.equal((await call(resetRoute, { body: { t: t2, password: 'another-one-here-5' } })).code, 410);
  } finally { stack.restore(); }
});

test('the settings: a new password needs the current one and ends the other sessions; sign out everywhere ends them all', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1)); await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    const here = cookiesOf(r);
    const other = cookiesOf(await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' }));
    const wrong = await call(accountRoute, { cookies: here, body: { action: 'change-password', current: 'not-the-password', next: 'cedar-lantern-58' } });
    assert.equal(wrong.code, 400); assert.equal(wrong.body.error, 'Your current password is not right.');
    const weak = await call(accountRoute, { cookies: here, body: { action: 'change-password', current: GOOD, next: 'short' } });
    assert.equal(weak.code, 400); assert.equal(weak.body.error, A.COPY.tooShort);
    stack.auth.leaked.add('correct-horse-battery');
    assert.equal((await call(accountRoute, { cookies: here, body: { action: 'change-password', current: GOOD, next: 'correct-horse-battery' } })).body.error, A.COPY.leaked);
    const changed = await call(accountRoute, { cookies: here, body: { action: 'change-password', current: GOOD, next: 'cedar-lantern-58' } });
    assert.equal(changed.code, 200);
    const fresh = cookiesOf(changed);
    assert.equal((await me(fresh)).code, 200, 'this device stays signed in');
    assert.equal((await me(other)).code, 401, 'the other device is signed out');
    assert.equal((await me(here)).code, 401, 'and so is the session the change was made from');
    assert.equal((await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' })).code, 401);
    const second = cookiesOf(await signIn({ email: 'maya1@example.com', password: 'cedar-lantern-58', door: 'tenant' }));
    assert.equal(stack.auth.sessions.size, 0, 'no Supabase session is left open by any of it');
    const out = await call(accountRoute, { cookies: fresh, body: { action: 'sign-out-everywhere' } });
    assert.equal(out.code, 200); assert.match(rawCookies(out)[0], /^rl_tenant=; .*Max-Age=0/);
    assert.equal((await me(fresh)).code, 401); assert.equal((await me(second)).code, 401);
    assert.equal((await call(accountRoute, { body: { action: 'sign-out-everywhere' } })).code, 401);
    // A profile with no login (the emailed link alone) has no password to change.
    const plain = await S.saveProfile(S.blankProfile('plain@example.com'));
    const token = await S.createSession(plain.id);
    assert.equal((await call(accountRoute, { cookies: { rl_tenant: token }, body: { action: 'sign-out-everywhere' } })).code, 400);
  } finally { stack.restore(); }
});

test('sign out everywhere for a login that is both ends the realtor sessions too', async () => {
  const stack = up();
  try {
    const both = cookiesOf(await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'tenant' }));
    const elsewhere = cookiesOf(await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' }));
    assert.equal(stack.auth.sessions.size, 2);
    assert.equal((await call(accountRoute, { cookies: both, body: { action: 'sign-out-everywhere' } })).code, 200);
    assert.equal(stack.auth.sessions.size, 0);
    assert.equal((await me(both)).code, 401); assert.equal((await me(elsewhere)).code, 401);
  } finally { stack.restore(); }
});

test('a confirmed change of email moves the login with the profile, and an address another login holds is refused', async () => {
  const stack = up();
  try {
    const r = await signUp(person(1)); await call(confirmRoute, { body: { t: confirmToken(stack, 'maya1@example.com') } });
    const cookies = cookiesOf(r);
    const ask = await call(profileRoute, { cookies, body: { action: 'request-email-change', newEmail: 'maya.new@example.com' } });
    assert.equal(ask.code, 200);
    const t = linkIn(stack, 'maya.new@example.com', /confirm\?t=([A-Za-z0-9_%-]+)&(?:amp;)?k=email/);
    const res = fakeRes(); await verifyEmailChange(req({ body: { t } }), res);
    assert.equal(res.redirected, '/my-application?email=changed');
    assert.ok(stack.auth.byEmail('maya.new@example.com'), 'the login has the new address'); assert.equal(stack.auth.byEmail('maya1@example.com'), null);
    assert.equal((await me(cookies)).body.email, 'maya.new@example.com');
    assert.equal((await signIn({ email: 'maya.new@example.com', password: GOOD, door: 'tenant' })).code, 200);
    assert.equal((await signIn({ email: 'maya1@example.com', password: GOOD, door: 'tenant' })).code, 401);
    // To an address a realtor's login holds: refused, nothing moves.
    await call(profileRoute, { cookies, body: { action: 'request-email-change', newEmail: USER.email } });
    const t2 = linkIn(stack, USER.email, /confirm\?t=([A-Za-z0-9_%-]+)&(?:amp;)?k=email/);
    const res2 = fakeRes(); await verifyEmailChange(req({ body: { t: t2 } }), res2);
    assert.equal(res2.redirected, '/my-application?email=taken');
    assert.equal((await me(cookies)).body.email, 'maya.new@example.com');
  } finally { stack.restore(); }
});

// ── before db/031 ───────────────────────────────────────────────────────────────────────────────
test('before db/031 has run there are no accounts: tenants keep the emailed link and realtors sign in as before', async () => {
  const stack = up({ before031: true });
  try {
    assert.equal(await S.accountsReady(), false);
    const none = await me({});
    assert.equal(none.code, 401); assert.deepEqual(none.body, { error: 'Not signed in.', code: 'no_session', accounts: false });
    const r = await signUp(person(1));
    assert.equal(r.code, 503); assert.equal(r.body.error, A.COPY.unavailable);
    assert.equal(stack.auth.users.size, 1, 'no login is made'); assert.equal(stack.db.tables.tenant_profiles.length, 0);
    for (const page of ['../../pages/tenant/signin.js', '../../pages/tenant/signup.js']) {
      const out = await (await import(page)).getServerSideProps({ req: req({}), res: fakeRes(), query: {} });
      assert.deepEqual(out, { redirect: { destination: '/my-application', permanent: false } });
    }
    // The emailed link, as it always was: the profile, the session, no account.
    const app = { applicationNumber: 'RL-2026-OLD0-0001', ownerToken: 'OWNERTOKEN0000000000000000000003', email: 'old@example.com', fullName: 'Old Tenant', createdAt: new Date().toISOString(), apartment: { address: '9 Old Rd' } };
    await S.attachApplication(app);
    await call(requestLink, { body: { email: 'old@example.com' } });
    const t = linkIn(stack, 'old@example.com', /confirm\?t=([A-Za-z0-9_%-]+)"/);
    const res = fakeRes(); await verifyLink(req({ body: { t } }), res);
    assert.equal(res.redirected, '/my-application');
    const mine = await me(cookiesOf(res));
    assert.equal(mine.code, 200); assert.equal(mine.body.account, undefined); assert.equal(mine.body.applications.length, 1);
    assert.ok(!stack.db.tables.tenant_profiles.some((p) => 'auth_user_id' in p || 'draft' in p || 'sessions_valid_after' in p), 'no row carries a column the database does not have');
    // The realtor.
    const realtor = await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' });
    assert.deepEqual(realtor.body, { ok: true, next: '/dashboard', realtor: true, tenant: false });
    assert.deepEqual((await signIn({ email: USER.email, password: REALTOR_PASSWORD, door: 'tenant' })).body, { ok: true, next: '/dashboard', realtor: true, tenant: false });
  } finally { stack.restore(); }
});

test('after db/031 the profile route says accounts are there, and an owner token link is untouched by any of this', async () => {
  const stack = up();
  try {
    assert.equal(await S.accountsReady(), true);
    assert.equal((await me({})).body.accounts, true);
    for (const p of ['pages/api/application/manage.js', 'pages/api/tenant/sync-application.js', 'pages/api/upload/resolve.js', 'pages/my-application/[rl].js']) {
      const { execFileSync } = await import('node:child_process');
      assert.equal(execFileSync('git', ['diff', 'main', '--stat', '--', p], { cwd: ROOT }).toString(), '', `${p} is as it is on main`);
    }
    // pages/api/party/manage.js now takes a first and a last name with an invite
    // (name-and-birthdate), so it is no longer the file main had. What the line above held for it
    // is held here by name: the owner token link is line for line what it was, it is the first
    // thing the route decides, and no token is in anything the route answers or a realtor reads.
    const partyManage = src('pages/api/party/manage.js');
    for (const line of [
      "const safeEqual = (a, b) => { const x = Buffer.from(String(a || ''), 'utf8'); const y = Buffer.from(String(b || ''), 'utf8'); return x.length > 0 && x.length === y.length && timingSafeEqual(x, y); };",
      "  if (!applicationNumber || !ownerToken) return res.status(400).json({ error: 'Application number and owner token required.' });",
      "  const appNum = String(applicationNumber).trim().toUpperCase();",
      "  if (!isApplicationNumber(appNum)) return res.status(400).json({ error: 'Invalid application number format.' });",
      '    const record = await kvGet(`app:${appNum}`);',
      "    if (!record) return res.status(404).json({ error: 'Application not found.' });",
      "    if (!safeEqual(record.ownerToken, String(ownerToken).trim())) return res.status(401).json({ error: 'Invalid owner token.' });",
      "const forPrimary = ({ id, role, full_name, email, status, invited_at: invitedAt = null, submitted_at: submittedAt = null, declined_at: declinedAt = null, withdrawn_at: withdrawnAt = null }) => ({ id, role, roleLabel: ROLE_LABEL[role] || role, name: full_name, email: email || null, status: status || 'invited', statusLabel: STATUS_LABEL[status] || STATUS_LABEL.invited, invitedAt, submittedAt, declinedAt, withdrawnAt });",
      "    const answer = () => ({ parties: parties.map(forPrimary), acceptsGuarantor: listingAcceptsGuarantor(listing), canInvite: Object.fromEntries(INVITABLE_ROLES.map((r) => [r, canInviteRole(r, listing, parties).ok])) });",
    ]) assert.ok(partyManage.includes(line), `pages/api/party/manage.js keeps: ${line}`);
    assert.match(partyManage, /const \{ applicationNumber, ownerToken, action = 'list', [^}]*\} = req\.body \|\| \{\};/, 'the owner token is read from the body, never from a URL');
    assert.doesNotMatch(partyManage, /req\.query|req\.url|req\.headers\.(?!\['x-forwarded-for'\])/, 'and from nowhere else in the request');
    // The token is used in three places, all of them the check above, and never put in an answer.
    const partyManageCode = partyManage.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.equal((partyManageCode.match(/ownerToken/g) || []).length, 4, 'the owner token is named by the body read, the required check and the comparison, and nowhere else');
    assert.equal((partyManageCode.match(/owner_token/g) || []).length, 0, 'the applications row is read without its owner_token');
    assert.equal((partyManageCode.match(/party_token/g) || []).length, 1, "a party's own token goes to their own email's link alone");
    assert.match(partyManageCode, /url: partyUrl\(party\.party_token\)/);
    assert.match(partyManageCode, /\.from\('applications'\)\.select\('id, application_number, full_name, email'\)/, 'the columns it reads of the application are the four it always read');
    const tokenCheck = partyManageCode.indexOf("if (!safeEqual(record.ownerToken, String(ownerToken).trim()))");
    assert.ok(tokenCheck > 0 && tokenCheck < partyManageCode.indexOf('getSupabaseAdminClient()') && tokenCheck < partyManageCode.indexOf('nameFromForm('), 'the token is checked before the database is opened and before any name is read');
    // Every answer the route gives, with the words of its messages set aside: none names a token.
    const answers = partyManageCode.match(/res\.status\(\d+\)\.json\(([^;]*)\);/g) || [];
    assert.ok(answers.length >= 10, 'every answer of the route is read');
    for (const answered of answers) assert.doesNotMatch(answered.replace(/'[^']*'/g, "''"), /token/i, `no answer carries a token: ${answered.slice(0, 80)}`);
    // The realtor's side: what the browser receives of a party never holds a token, the party's or the owner's.
    const { clientParty } = await import('../../lib/parties.js');
    const shown = JSON.stringify(clientParty({ id: 'p1', role: 'co_applicant', full_name: 'Anne Smith Jones', first_name: 'Anne', last_name: 'Smith Jones', status: 'invited', party_token: 'PARTYTOKENPARTYTOKENPARTYTOKEN22', owner_token: 'OWNERTOKENOWNERTOKENOWNERTOKEN22', ownerToken: 'OWNERTOKENOWNERTOKENOWNERTOKEN22' }));
    assert.doesNotMatch(shown, /PARTYTOKEN|OWNERTOKEN|token/i, 'a realtor is sent no token of any kind with a party');
    assert.match(shown, /"name":"Anne Smith Jones"/, 'and reads the full name as before');
    // lib/applicationIds.js: the year of a new number now reads Toronto's clock (polish-signin-buttons);
    // the owner token, its alphabet, its length and both validators are line for line what they were.
    const ids = src('lib/applicationIds.js');
    for (const line of ["export const ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';", 'export const OWNER_TOKEN_LENGTH = 32;', 'const TOKEN_RE = new RegExp(`^[${ID_ALPHABET}]{${OWNER_TOKEN_LENGTH}}$`);', 'const NUMBER_RE = new RegExp(`^RL-\\\\d{4}-${SEG}-${SEG}$`);',
      'export const isOwnerToken = (v) => TOKEN_RE.test(normalizeOwnerToken(v));', 'export const newOwnerToken = () => pick(OWNER_TOKEN_LENGTH);', 'const pick = (n) => Array.from({ length: n }, () => ID_ALPHABET[crypto.randomInt(ID_ALPHABET.length)]).join(\'\');']) assert.ok(ids.includes(line), `lib/applicationIds.js keeps: ${line}`);
  } finally { stack.restore(); }
});

// ── the words ───────────────────────────────────────────────────────────────────────────────────
test('no new line of copy uses a dash as punctuation, and the tenant\'s cookie is http only everywhere it is set', () => {
  const files = ['lib/tenantAccount.js', 'lib/authLimits.js', 'lib/realtorSession.js', 'lib/commonPasswords.js', 'components/tenant/TenantAuthForm.js', 'components/tenant/ConfirmBanner.js', 'components/tenant/AccountSettings.js', 'components/tenant/AccountPage.js',
    'pages/tenant/signin.js', 'pages/tenant/signup.js', 'pages/tenant/forgot.js', 'pages/tenant/reset.js', 'pages/choose.js', 'pages/api/auth/sign-in.js', 'pages/api/auth/switch.js', 'components/SwitchSide.js', ...API.filter((p) => p.startsWith('pages/api/tenant/auth/')), 'db/031-tenant-accounts.sql'];
  for (const f of files) {
    const text = src(f);
    assert.ok(!/[–—]/.test(text), `${f}: no em dash or en dash`);
    assert.ok(!/\w \- \w/.test(text.replace(/^\s*--.*$/gm, '')), `${f}: no hyphen between words as punctuation`);
  }
  assert.match(src('lib/tenantProfileStore.js'), /return `\$\{COOKIE_NAME\}=\$\{val\}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\$\{maxAge\}\$\{secure\}`;/);
  assert.match(src('lib/tenantProfileStore.js'), /const secure = process\.env\.NODE_ENV === 'production' \? '; Secure' : '';/);
  const was = process.env.NODE_ENV;
  try { process.env.NODE_ENV = 'production'; assert.match(S.sessionCookie('abc'), /^rl_tenant=abc; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/, 'in production the cookie is Secure too'); }
  finally { process.env.NODE_ENV = was; }
});
