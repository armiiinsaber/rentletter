// Tenant accounts on the real pages over the fake stack with the fake auth
// (tests/helpers/fakeNextServer.mjs on 3203, FAKE_AUTH=1, tests/helpers/fakeAuth.mjs), in WebKit
// and in Chrome, on a phone (390) and on a desktop (1280).
//   before db/031 has run: the tenant sign in page goes to the profile's entry, which offers the
//     emailed link alone, as it always did;
//   the home page: Tenant sign in beside the realtor's sign in, on one row, and Create your tenant
//     account within the first screen of a phone;
//   sign up: first name, last name, email and a password with Show; a common password is refused;
//     the tenant lands on the profile signed in, with a tenant only login, no realtor profile and
//     no founder slot;
//   until the email is confirmed: the calm card that says so, Resend email, the profile still
//     edited, sharing refused;
//   confirming: the one button page, then the profile signed in, the card gone;
//   sign in, a wrong password and an unknown email (the same line), forgot password and the reset
//     link, the emailed sign in link, a new password, sign out everywhere;
//   an existing profile taken over on confirming, nothing lost, and never before;
//   the realtor: signs in as before and reaches the dashboard; a new realtor sign up still gets
//     its profile row, its trial and, on confirming, its founder slot; a tenant at the realtor's
//     door is told so;
//   one login, both: each door goes straight to its side, one button on each side opens the
//     other with no password, and no page asks which one to open;
//   a tenant only session is refused by every realtor route and by the dashboard;
//   and no line of the new words ends on a single word at 320, 390, 1440 and 1920.
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { ROOT as REPO, walk as files } from '../helpers/stateRoutes.mjs';
import { USER, OTHER } from './fixture.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3203; const BASE = process.env.ACCOUNTS_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const REALTOR_PASSWORD = 'harbour-view-2026';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.ACCOUNTS_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, FAKE_AUTH: '1' }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.ACCOUNTS_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const rows = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
const authState = () => fake('/__fake/auth');
const mails = (to) => fake(`/__fake/mail?to=${encodeURIComponent(to)}&html=1`);
// The newest link of this shape sent to this address, as a path on this server.
const linkTo = async (to, pattern) => { const m = (await mails(to)).reverse().find((x) => pattern.test(x.html)); assert.ok(m, `a mail to ${to} with ${pattern}`); return m.html.match(pattern)[0].replace(/&amp;/g, '&'); };
const CONFIRM = /\/my-application\/confirm\?t=[A-Za-z0-9_%-]+&(?:amp;)?k=account/;
const MAGIC = /\/my-application\/confirm\?t=[A-Za-z0-9_%-]+(?=")/;
const RESET = /\/tenant\/reset\?t=[A-Za-z0-9_%-]+/;
const context = async (browser, width, height, { phone = false, dark = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
// A page that has just landed may still be finishing a navigation of its own (the profile page
// tidies its address); a goto that meets it is sent once more.
const open = async (page, path) => {
  try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  await settle(page);
};
const api = (page, url, body, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, ...(m === 'POST' ? { body: JSON.stringify(b) } : {}) }); let j = null; try { j = await r.json(); } catch (e) { j = null; } return { status: r.status, body: j }; }, [url, body, method]);
// The profile, drawn and at rest: its own reads (the vault, the shares, the words) have answered,
// so a walk that leaves the page next cancels none of them (WebKit reports a cancelled read as a
// page error).
const profileUp = async (page) => { await page.locator('[data-tp-shell]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }); };
// The realtor's dashboard (or the first run), landed and at rest the same way: its own first reads
// (the covers, the Circle, the shares, the assistant) have answered before the walk leaves it, so
// leaving cancels none of them. Nothing is filtered from the page errors.
const dashboardUp = async (page, listing = null) => { if (listing) await page.getByText(listing).first().waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }); };
const entryUp = (page) => page.locator('[data-tenant-auth="signin"]').waitFor({ timeout: 60000 });
const fillSignIn = async (page, email, password) => { const f = page.locator('[data-tenant-auth="signin"]'); await f.locator('input[type="email"]').fill(email); await f.locator('input[name="password"]').fill(password); await f.getByRole('button', { name: 'Sign in', exact: true }).click(); };
const NEW_BLOCKS = /mp-h1|mp-h2|mp-p|mp-note|mp-alert|lp-renting/;
const orphans = async (page) => (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => NEW_BLOCKS.test(o));
const GOOD = 'river-stone-41';

// ── one tenant, from the home page to sign out everywhere ───────────────────────────────────────
async function tenantWalk(browser, tag, [w, h, phone]) {
  const who = `${tag}${w}`; const email = `maya.${who}@example.com`;
  await fake('/__fake/auth?limits=clear');
  const ctx = await context(browser, w, h, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const profilesBefore = (await rows('profiles')).length;

  // The home page.
  walkStep(`${who}: the home page`);
  await open(page, '/');
  const home = await page.evaluate(() => {
    const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), text: el.innerText.trim(), h: Math.round(r.height) }; };
    return { tenant: box('[data-tenant-signin]'), realtor: box('[data-realtor-signin]'), signup: box('[data-tenant-signup]'), vh: window.innerHeight, wide: document.documentElement.scrollWidth <= window.innerWidth };
  });
  assert.equal(home.tenant.text, 'Tenant sign in', `${who}: the header says Tenant sign in`);
  assert.match(home.realtor.text, /^(Realtor sign in|Sign in)$/, `${who}: beside the realtor's sign in`);
  assert.equal(home.tenant.top, home.realtor.top, `${who}: the two on one row`);
  assert.ok(home.tenant.right <= home.realtor.left && home.realtor.left - home.tenant.right <= 40, `${who}: next to each other (${JSON.stringify(home)})`);
  assert.ok(home.tenant.h >= 44 && home.realtor.h >= 44 && home.signup.h >= 44, `${who}: each a 44px target`);
  assert.ok(home.tenant.bottom < 120, `${who}: at the top of the page`);
  assert.equal(home.signup.text, 'Create your tenant account');
  assert.ok(home.signup.bottom <= home.vh, `${who}: Create your tenant account is within the first screen (${home.signup.bottom} of ${home.vh})`);
  assert.ok(home.wide, `${who}: the page does not scroll sideways`);
  await shot(page, `home-${who}`);
  await page.locator('[data-tenant-signup]').click();
  await page.waitForURL(/\/tenant\/signup/, { timeout: 60000, waitUntil: 'commit' }); await settle(page);

  // Sign up.
  walkStep(`${who}: sign up`);
  const form = page.locator('[data-tenant-auth="signup"]');
  assert.deepEqual(await form.locator('input').evaluateAll((els) => els.map((e) => e.name)), ['given-name', 'family-name', 'email', 'new-password'], `${who}: four fields and no other`);
  const go = form.getByRole('button', { name: 'Create account', exact: true });
  await form.locator('input[name="given-name"]').fill('Maya'); await form.locator('input[name="family-name"]').fill('Okafor'); await form.locator('input[name="email"]').fill(email);
  const pass = form.locator('input[name="new-password"]');
  await pass.fill('too-short'); assert.ok(await go.isDisabled(), `${who}: nine characters do not make a password`);
  assert.equal(await pass.getAttribute('type'), 'password');
  const show = form.locator('[data-show-password]');
  assert.ok((await show.boundingBox()).height >= 44, `${who}: Show is a 44px target`);
  await show.click(); assert.equal(await pass.getAttribute('type'), 'text', `${who}: Show shows the password`); assert.equal(flat(await show.innerText()), 'Hide');
  await show.click(); assert.equal(await pass.getAttribute('type'), 'password');
  assert.ok(flat(await form.innerText()).includes('At least 10 characters.'));
  await pass.fill('1234567890'); await go.click();
  await form.locator('[data-auth-error]').waitFor({ timeout: 15000 });
  assert.equal(flat(await form.locator('[data-auth-error]').innerText()), 'That password is one of the most common ones. Please choose another.', `${who}: a common password is refused`);
  await shot(page, `signup-${who}`);
  await pass.fill(GOOD); await go.click();
  await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page); await settle(page);
  assert.ok(flat(await page.locator('[data-tp-shell]').innerText()).includes('Maya Okafor'), `${who}: the tenant lands on the profile, signed in, with the name`);
  let auth = await authState(); let user = auth.users.find((u) => u.email === email);
  assert.deepEqual([user.confirmed, user.tenantOnly], [false, true], `${who}: a tenant only login, not confirmed yet`);
  assert.equal((await rows('profiles')).length, profilesBefore, `${who}: no realtor profile row`);
  assert.ok(!auth.founderSlots.includes(user.id), `${who}: no founder slot`);
  const cookies = await ctx.cookies();
  assert.deepEqual(cookies.filter((c) => /^sb-|supabase/.test(c.name)), [], `${who}: no Supabase cookie in a tenant's browser`);
  const mine = cookies.find((c) => c.name === 'rl_tenant');
  assert.ok(mine && mine.httpOnly && mine.sameSite === 'Lax', `${who}: the tenant's session cookie is http only`);

  // Not confirmed yet.
  walkStep(`${who}: before confirming`);
  const banner = page.locator('[data-confirm-banner]');
  assert.ok(await banner.isVisible(), `${who}: the card that says the email is not confirmed`);
  const said = flat(await banner.innerText());
  assert.ok(said.includes('Confirm your email') && said.includes(email) && said.includes('To apply with it or share it'), `${who}: it says what waits (${said})`);
  assert.deepEqual(await orphans(page), [], `${who}: no line of the profile ends on a single word`);
  await shot(page, `banner-${who}`);
  const save = await api(page, '/api/tenant/profile', { action: 'update-facts', form: { firstName: 'Maya', lastName: 'Okafor', phone: '4165550142' } });
  assert.equal(save.status, 200, `${who}: the profile can be edited before confirming`);
  for (const action of ['apply', 'agent-share']) { const r = await api(page, '/api/tenant/shares', { action, inviteToken: 'x', applicationNumber: 'RL-2026-TEST-A1A1' }); assert.deepEqual([r.status, r.body.code], [403, 'unconfirmed'], `${who}: sharing is refused (${action})`); }
  assert.equal((await mails(email)).length, 1);
  await banner.locator('[data-resend]').click();
  await banner.locator('[data-resend-said]').waitFor({ timeout: 15000 });
  assert.equal(flat(await banner.locator('[data-resend-said]').innerText()), 'Sent. Check your inbox, and your spam folder too.');
  assert.equal((await mails(email)).length, 2, `${who}: Resend email sends it again`);

  // Confirm.
  walkStep(`${who}: confirming`);
  const link = await linkTo(email, CONFIRM);
  await open(page, link);
  assert.equal((await authState()).users.find((u) => u.email === email).confirmed, false, `${who}: opening the link confirms nothing`);
  await page.getByRole('button', { name: 'Confirm my email', exact: true }).click();
  await page.waitForURL(/\/my-application/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page); await settle(page);
  assert.equal(await page.locator('[data-confirm-banner]').count(), 0, `${who}: confirmed, signed in, and the card is gone`);
  assert.ok(flat(await page.locator('[data-tp-shell]').innerText()).includes('Your email is confirmed'), `${who}: the page says so`);
  auth = await authState(); user = auth.users.find((u) => u.email === email);
  assert.equal(user.confirmed, true); assert.ok(!auth.founderSlots.includes(user.id), `${who}: still no founder slot`);
  assert.equal((await rows('profiles')).length, profilesBefore, `${who}: still no realtor profile row`);
  const row = (await rows('tenant_profiles')).find((p) => p.auth_user_id === user.id);
  assert.deepEqual([row.draft, row.email], [false, email]);
  assert.notEqual((await api(page, '/api/tenant/shares', { action: 'stop', id: 'none' })).body.code, 'unconfirmed', `${who}: sharing is no longer refused for that`);
  await open(page, link);
  assert.equal(await page.getByRole('button', { name: 'Confirm my email', exact: true }).count(), 0, `${who}: the link works once`);

  // Sign out, a wrong password, an unknown email, sign in.
  walkStep(`${who}: sign in`);
  await open(page, '/my-application'); await profileUp(page);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await entryUp(page); await settle(page);
  assert.deepEqual(await orphans(page), [], `${who}: no line of the entry ends on a single word`);
  await fillSignIn(page, email, 'not-the-password');
  const wrong = page.locator('[data-auth-error]'); await wrong.waitFor({ timeout: 15000 });
  assert.equal(flat(await wrong.innerText()), 'Email or password is not right.', `${who}: a wrong password`);
  await fillSignIn(page, `nobody.${who}@example.com`, 'not-the-password');
  await page.waitForTimeout(600);
  assert.equal(flat(await wrong.innerText()), 'Email or password is not right.', `${who}: an email with no account reads the same`);
  await shot(page, `signin-${who}`);
  await fillSignIn(page, email, GOOD);
  await profileUp(page);
  assert.equal(new URL(page.url()).pathname, '/my-application', `${who}: signed in, on the profile`);

  // Forgot password.
  walkStep(`${who}: forgot password`);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await entryUp(page);
  await page.locator('[data-forgot]').click(); await page.waitForURL(/\/tenant\/forgot/, { timeout: 60000, waitUntil: 'commit' }); await settle(page);
  await page.locator('#tf-email').fill(email); await page.getByRole('button', { name: 'Send reset link', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'Check your inbox.' }).waitFor({ timeout: 15000 });
  assert.ok(flat(await page.locator('[data-account-card]').innerText()).includes('If that email has an account, we sent a link to set a new password.'));
  await open(page, await linkTo(email, RESET));
  const reset = page.locator('[data-tenant-reset]');
  await reset.locator('input[name="new-password"]').fill('maple-harbour-77');
  await reset.getByRole('button', { name: 'Save and sign in', exact: true }).click();
  await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page);
  assert.equal((await api(page, '/api/auth/sign-in', { email, password: GOOD, door: 'tenant' })).status, 401, `${who}: the old password no longer signs in`);

  // The emailed sign in link.
  walkStep(`${who}: the emailed link`);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await entryUp(page);
  await page.locator('[data-want-link]').click();
  const linkForm = page.locator('[data-tenant-auth="link"]'); await linkForm.waitFor({ timeout: 15000 });
  await linkForm.locator('input[type="email"]').fill(email); await linkForm.getByRole('button', { name: 'Email me a link', exact: true }).click();
  await page.locator('[data-tenant-auth="sent"]').waitFor({ timeout: 15000 });
  assert.ok(flat(await page.locator('[data-tenant-auth="sent"]').innerText()).includes('Check your inbox.'));
  await open(page, await linkTo(email, MAGIC));
  await page.getByRole('button', { name: 'Open my profile', exact: true }).click();
  await page.waitForURL(/\/my-application/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page);

  // The settings: a new password, then sign out everywhere, with a second device signed in.
  walkStep(`${who}: the settings`);
  const other = await context(browser, w, h, { phone }); const second = await other.newPage();
  await open(second, '/tenant/signin'); await fillSignIn(second, email, 'maple-harbour-77'); await second.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(second);
  const settings = page.locator('[data-account-settings]');
  await settings.scrollIntoViewIfNeeded();
  assert.deepEqual(await orphans(page), [], `${who}: no line of the settings ends on a single word`);
  await settings.locator('input[name="current-password"]').fill('maple-harbour-77'); await settings.locator('input[name="new-password"]').fill('cedar-lantern-58');
  await settings.getByRole('button', { name: 'Change password', exact: true }).click();
  await settings.locator('[data-account-said]').waitFor({ timeout: 15000 });
  assert.equal(flat(await settings.locator('[data-account-said]').innerText()), 'Your password is changed.');
  assert.equal((await api(page, '/api/tenant/profile', null, 'GET')).status, 200, `${who}: this device stays signed in`);
  assert.equal((await api(second, '/api/tenant/profile', null, 'GET')).status, 401, `${who}: the other device is signed out by the new password`);
  await open(second, '/tenant/signin'); await fillSignIn(second, email, 'cedar-lantern-58'); await second.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(second);
  await settings.locator('[data-sign-out-everywhere]').click();
  await entryUp(page);
  assert.equal((await api(page, '/api/tenant/profile', null, 'GET')).status, 401, `${who}: sign out everywhere signs this device out`);
  assert.equal((await api(second, '/api/tenant/profile', null, 'GET')).status, 401, `${who}: and the other one`);
  assert.equal((await authState()).sessions, 0, `${who}: no Supabase session of a tenant was left open`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await other.close(); await ctx.close();
}

// ── an existing profile is taken over on confirming, and never before ───────────────────────────
async function takeoverWalk(browser, tag, n) {
  walkStep(`${tag}: the takeover`);
  await fake('/__fake/auth?limits=clear');
  await fake(`/__fake/tenant?who=${n}&facts=full&apps=3`);
  const email = `m.castellanos${n}@outlook.com`;
  const old = (await rows('tenant_profiles')).find((p) => p.email === email);
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  await open(page, '/tenant/signup');
  const form = page.locator('[data-tenant-auth="signup"]');
  await form.locator('input[name="given-name"]').fill('Max'); await form.locator('input[name="family-name"]').fill('Castellanos'); await form.locator('input[name="email"]').fill(email); await form.locator('input[name="new-password"]').fill(GOOD);
  await form.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page); await settle(page);
  let text = flat(await page.locator('[data-tp-shell]').innerText());
  assert.ok(text.includes('Max Castellanos') && !text.includes('Maximiliano') && !text.includes('Northwind Pediatric'), `${tag}: before confirming the account sees its own draft and nothing of the profile that holds the email`);
  let mine = await api(page, '/api/tenant/profile', null, 'GET');
  assert.notEqual(mine.body.id, old.id); assert.equal(mine.body.applications.length, 0, `${tag}: and none of its applications`);
  // A sign in before confirming opens the draft again, never the profile.
  await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await entryUp(page);
  await fillSignIn(page, email, GOOD); await profileUp(page);
  assert.equal((await api(page, '/api/tenant/profile', null, 'GET')).body.id, mine.body.id);
  let held = (await rows('tenant_profiles')).filter((p) => p.email === email);
  assert.equal(held.length, 2, `${tag}: the draft stands beside the profile`);
  assert.ok(!held.find((p) => p.id === old.id).auth_user_id, `${tag}: an unconfirmed account never takes the profile over`);
  // Confirmed.
  await open(page, await linkTo(email, CONFIRM));
  await page.getByRole('button', { name: 'Confirm my email', exact: true }).click();
  await page.waitForURL(/\/my-application/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page); await settle(page);
  text = flat(await page.locator('[data-tp-shell]').innerText());
  assert.ok(text.includes('Maximiliano Castellanos Ruiz') && text.includes('Northwind Pediatric'), `${tag}: confirmed, the account has the profile that held its email, with everything in it`);
  mine = await api(page, '/api/tenant/profile', null, 'GET');
  assert.equal(mine.body.id, old.id); assert.equal(mine.body.applications.length, 3, `${tag}: its three applications`);
  assert.deepEqual(mine.body.account, { confirmed: true });
  held = (await rows('tenant_profiles')).filter((p) => p.email === email);
  const user = (await authState()).users.find((u) => u.email === email);
  assert.equal(held.length, 1, `${tag}: the draft is gone`); assert.equal(held[0].id, old.id); assert.equal(held[0].auth_user_id, user.id);
  for (const [k, v] of Object.entries(old.facts)) if (v !== '' && v != null) assert.deepEqual(held[0].facts[k], v, `${tag}: the profile keeps its ${k}`);
  await ctx.close();
}

// ── the realtor, the two doors, and the choice ──────────────────────────────────────────────────
// realtor: the fixture's realtor on the phone, the other one on the desktop, each with a listing
// of their own; a realtor who has taken the tenant's door once is asked at both from then on.
async function realtorWalk(browser, tag, [w, h, phone], REALTOR, LISTING) {
  const who = `${tag}${w}`;
  await fake('/__fake/auth?limits=clear');
  const ctx = await context(browser, w, h, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const realtorIn = async (p, email, password) => { await p.locator('#email').fill(email); await p.locator('#password').fill(password); await p.getByRole('button', { name: /Sign in/ }).click(); };

  // The realtor signs in exactly as before.
  walkStep(`${who}: the realtor signs in`);
  await open(page, '/signin');
  assert.ok(flat(await page.locator('.rl-auth-card').innerText()).includes('Sign in to Rentletter.'));
  await realtorIn(page, REALTOR.email, 'not-the-password');
  await page.getByText('Email or password is not right.').waitFor({ timeout: 15000 });
  await realtorIn(page, REALTOR.email, REALTOR_PASSWORD);
  await page.waitForURL(/\/dashboard/, { timeout: 60000, waitUntil: 'commit' });
  await dashboardUp(page, LISTING);
  assert.equal((await ctx.cookies()).some((c) => c.name === 'rl_tenant'), false, `${who}: a realtor's sign in sets no tenant cookie`);
  assert.equal((await api(page, '/api/notifications', null, 'GET')).status, 200, `${who}: and the realtor's routes answer the session`);
  assert.equal((await api(page, `/api/listings/applicants?listingId=${REALTOR.id === USER.id ? 'L1' : 'L9'}`, null, 'GET')).status, 200);
  await ctx.clearCookies();

  // A new realtor sign up, as the page always did it: the auth server takes the sign up from the
  // browser (here the fake one), and the database's triggers do the rest.
  walkStep(`${who}: a new realtor signs up`);
  const email = `new.realtor.${who}@example.com`;
  await page.route(/supabase\.co\/auth\/v1\/signup/, async (route) => {
    const sent = JSON.parse(route.request().postData() || '{}');
    const r = await fetch(`${BASE}/__fake/auth?signup=1`, { method: 'POST', body: JSON.stringify({ email: sent.email, password: sent.password, data: sent.data }) });
    const j = await r.json();
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(j.signedUp) });
  });
  await open(page, '/signup');
  await page.locator('#email').fill(email); await page.locator('#password').fill('realtor-pass-123'); await page.locator('#confirm').fill('realtor-pass-123');
  await page.locator('input[type="checkbox"]').evaluate((el) => el.click()); assert.ok(await page.locator('input[type="checkbox"]').isChecked());
  await page.getByRole('button', { name: /Create account/ }).click();
  await page.getByText(/Check your email|check your inbox/i).first().waitFor({ timeout: 30000 });
  let auth = await authState(); const made = auth.users.find((u) => u.email === email);
  assert.deepEqual([made.confirmed, made.tenantOnly], [false, false], `${who}: the realtor's login, as before`);
  const prow = (await rows('profiles')).find((p) => p.id === made.id);
  assert.ok(prow && prow.subscription_status === 'pending' && prow.plan === 'trial' && Date.parse(prow.trial_ends_at) > Date.now() + 6 * 86400000, `${who}: its profile row, on a trial`);
  assert.ok(!auth.founderSlots.includes(made.id), `${who}: no founder slot before confirming`);
  await open(page, '/signin'); await realtorIn(page, email, 'realtor-pass-123');
  await page.getByText('Please confirm your email first, check your inbox for the confirmation link.').waitFor({ timeout: 15000 });
  await fake(`/__fake/auth?confirm=${encodeURIComponent(email)}`);
  auth = await authState();
  assert.equal(auth.founderSlots.filter((id) => id === made.id).length, 1, `${who}: one founder slot on confirming`);
  await realtorIn(page, email, 'realtor-pass-123');
  await page.waitForURL(/\/(dashboard|onboarding)/, { timeout: 60000, waitUntil: 'commit' });
  await page.waitForLoadState('load'); await dashboardUp(page);
  await ctx.clearCookies();

  // A tenant at the realtor's door.
  walkStep(`${who}: a tenant at the realtor's door`);
  const tenant = `door.${who}@example.com`;
  const up = await api(page, '/api/tenant/auth/sign-up', { firstName: 'Dana', lastName: 'Reyes', email: tenant, password: GOOD });
  assert.equal(up.status, 200); await ctx.clearCookies();
  await open(page, '/signin'); await realtorIn(page, tenant, GOOD);
  await page.getByText('This email is set up as a tenant. Contact us to add a realtor account. info@rentletter.ca').waitFor({ timeout: 15000 });
  assert.deepEqual((await ctx.cookies()).filter((c) => c.name === 'rl_tenant' || /^sb-/.test(c.name)), [], `${who}: and no session is opened`);
  await shot(page, `realtor-door-${who}`);

  // One login, both. The door decides, and nothing asks a second time: the tenant's door opens the
  // tenant profile, the realtor's door the dashboard, and one button on each side opens the other
  // with no password.
  walkStep(`${who}: the two doors and the switch`);
  const chooserSeen = []; page.on('framenavigated', (f) => { if (f === page.mainFrame() && /\/choose(\?|$)/.test(f.url())) chooserSeen.push(f.url()); });
  // The realtor, with no tenant profile yet: the realtor's door opens the dashboard, and the
  // profile page offers no switch.
  await open(page, '/signin'); await realtorIn(page, REALTOR.email, REALTOR_PASSWORD);
  await page.waitForURL(/\/dashboard$/, { timeout: 60000, waitUntil: 'commit' }); await dashboardUp(page, LISTING);
  await open(page, '/profile'); await page.locator('[data-sign-out]').waitFor({ timeout: 30000 }); await page.waitForLoadState('networkidle', { timeout: 30000 });
  // (The first round of this walk on a server: later rounds find the profile an earlier one made.)
  const had = (await rows('tenant_profiles')).some((p) => p.email === REALTOR.email);
  if (!had) {
    assert.equal(await page.locator('[data-switch-side]').count(), 0, `${who}: a realtor with no tenant profile sees no switch`);
    assert.deepEqual((await api(page, '/api/auth/switch', null, 'GET')).body, { tenant: false, realtor: false });
  }
  await ctx.clearCookies();
  // The tenant's door: straight to the tenant profile (a profile is made for the realtor's
  // confirmed email), both sessions set.
  await open(page, '/tenant/signin'); await fillSignIn(page, REALTOR.email, REALTOR_PASSWORD);
  await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page);
  const mine = await api(page, '/api/tenant/profile', null, 'GET');
  assert.equal(mine.body.email, REALTOR.email); assert.deepEqual(mine.body.account, { confirmed: true });
  assert.deepEqual((await ctx.cookies()).map((c) => (c.name === 'rl_tenant' ? 'tenant' : /^sb-/.test(c.name) ? 'realtor' : null)).filter(Boolean).sort().filter((x, i, a) => a.indexOf(x) === i), ['realtor', 'tenant'], `${who}: one password opened both sessions`);
  // A profile with nothing in it opens on the guided first run; the account area is on the full page.
  const fullPage = async () => { if ((await page.locator('[data-tp-shell]').getAttribute('data-setup')) === 'on') { await page.locator('[data-run-leave]').click(); await page.locator('[data-tp-shell][data-setup="off"]').waitFor({ timeout: 30000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }); } };
  await fullPage();
  // The tenant's account area: Switch to realtor, a real button, and it opens the dashboard.
  const toRealtor = page.locator('[data-switch-side="realtor"]');
  await toRealtor.waitFor({ timeout: 30000 }); await toRealtor.scrollIntoViewIfNeeded();
  const look = async (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const r = el.getBoundingClientRect(); return { tag: el.tagName, text: el.innerText.trim(), line: c.textDecorationLine, h: Math.round(r.height), framed: c.borderTopWidth !== '0px' && c.borderTopStyle !== 'none' && (c.borderTopColor !== 'rgba(0, 0, 0, 0)' || c.backgroundColor !== 'rgba(0, 0, 0, 0)') }; });
  assert.deepEqual(await look(toRealtor), { tag: 'BUTTON', text: 'Switch to realtor', line: 'none', h: 44, framed: true }, `${who}: Switch to realtor is a button`);
  assert.equal(flat(await page.locator('[data-realtor-side] h2').innerText()), 'Realtor account');
  assert.deepEqual(await orphans(page), [], `${who}: no line of the tenant profile ends on a single word`);
  await shot(page, `switch-to-realtor-${who}`);
  await toRealtor.click();
  await page.waitForURL(/\/dashboard$/, { timeout: 60000, waitUntil: 'commit' }); await dashboardUp(page, LISTING);
  assert.equal(await page.locator('input[type="password"]').count(), 0, `${who}: no password was asked for`);
  // The realtor's profile area: Switch to tenant, beside Sign out, and it opens the tenant profile.
  await open(page, '/profile');
  const toTenant = page.locator('[data-switch-side="tenant"]');
  await toTenant.waitFor({ timeout: 30000 }); await toTenant.scrollIntoViewIfNeeded();
  assert.deepEqual(await look(toTenant), { tag: 'BUTTON', text: 'Switch to tenant', line: 'none', h: 44, framed: true }, `${who}: Switch to tenant is a button`);
  const row = await page.evaluate(() => { const a = document.querySelector('[data-switch-side="tenant"]').getBoundingClientRect(); const b = document.querySelector('[data-sign-out]').getBoundingClientRect(); return { sameRow: Math.abs(a.top - b.top) < 2, apart: Math.round(b.left - a.right) }; });
  assert.ok(row.sameRow && row.apart >= 8, `${who}: beside Sign out (${JSON.stringify(row)})`);
  await shot(page, `switch-to-tenant-${who}`);
  await toTenant.click();
  await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page);
  assert.equal((await api(page, '/api/tenant/profile', null, 'GET')).body.email, REALTOR.email);
  // With the tenant's cookie gone the switch opens it again, with no password, for the same profile.
  await ctx.clearCookies({ name: 'rl_tenant' });
  await open(page, '/profile'); await page.locator('[data-switch-side="tenant"]').click();
  await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page);
  assert.equal((await api(page, '/api/tenant/profile', null, 'GET')).body.id, mine.body.id, `${who}: the same profile`);
  // With the realtor's session gone, Switch to realtor goes to the realtor's door: nothing is opened.
  for (const c of (await ctx.cookies()).filter((x) => /^sb-/.test(x.name))) await ctx.clearCookies({ name: c.name });
  await open(page, '/my-application'); await profileUp(page); await fullPage();
  await page.locator('[data-switch-side="realtor"]').click();
  await page.waitForURL(/\/signin$/, { timeout: 60000, waitUntil: 'commit' });
  assert.deepEqual((await ctx.cookies()).filter((c) => /^sb-/.test(c.name)), [], `${who}: no realtor session was opened by the switch`);
  // From then on the realtor's own door still opens the dashboard, straight.
  await ctx.clearCookies(); await open(page, '/signin'); await realtorIn(page, REALTOR.email, REALTOR_PASSWORD);
  await page.waitForURL(/\/dashboard$/, { timeout: 60000, waitUntil: 'commit' }); await dashboardUp(page, LISTING);
  // An old link to the chooser draws nothing: the dashboard with a realtor's session.
  await open(page, '/choose'); assert.equal(new URL(page.url()).pathname, '/dashboard', `${who}: an old chooser link lands on the dashboard`); await dashboardUp(page, LISTING);
  // A tenant only login: its door opens the profile, it is offered no switch, and an old chooser
  // link lands on the profile.
  await ctx.clearCookies(); await open(page, '/tenant/signin'); await fillSignIn(page, tenant, GOOD); await page.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(page);
  assert.equal(await page.locator('[data-switch-side], [data-realtor-side]').count(), 0, `${who}: a tenant only login sees no switch`);
  assert.deepEqual((await api(page, '/api/auth/switch', null, 'GET')).body, { tenant: false, realtor: false });
  assert.equal((await api(page, '/api/auth/switch', { to: 'realtor' })).status, 403);
  await open(page, '/choose'); assert.equal(new URL(page.url()).pathname, '/my-application', `${who}: a tenant alone is sent to the profile`); await profileUp(page);
  // With no session at all, the home page.
  await ctx.clearCookies(); await open(page, '/choose'); assert.equal(new URL(page.url()).pathname, '/', `${who}: with no session an old chooser link lands on the home page`);
  // No chooser anywhere: never drawn, never passed through on the way in.
  assert.equal(await page.locator('[data-choose], .ch-pick').count(), 0);
  assert.deepEqual(chooserSeen, [], `${who}: no page at the chooser's address was ever shown, on the way in or from an old link`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── a tenant only session against every realtor route ───────────────────────────────────────────
async function wallWalk(tag) {
  walkStep(`${tag}: the wall`);
  await fake('/__fake/auth?limits=clear');
  const email = `wall.${tag}@example.com`;
  const up = await fetch(`${BASE}/api/tenant/auth/sign-up`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firstName: 'Wall', lastName: 'Tester', email, password: GOOD }) });
  assert.equal(up.status, 200);
  // What a person holds who signs in to the auth server directly with the tenant's own password.
  const token = (await fake(`/__fake/auth?token=${encodeURIComponent(email)}`)).token;
  assert.ok(token, 'the auth server opens a session for the tenant');
  const cookie = `sb-fake-auth-token=${token}`;
  const routes = files(join(REPO, 'pages', 'api')).map((p) => relative(REPO, p)).filter((p) => /realtorUser\(|withRealtor\(|requireRealtor\(/.test(readFileSync(join(REPO, p), 'utf8')));
  assert.ok(routes.length >= 55, `${tag}: the realtor routes (${routes.length})`);
  const before = { listings: await rows('listings'), links: await rows('listing_applicants') };
  const odd = [];
  for (const p of routes) {
    const url = `${BASE}/${p.replace(/^pages\//, '').replace(/\.js$/, '').replace(/\/index$/, '')}?listingId=L1&id=J1`;
    const codes = [];
    for (const method of ['POST', 'GET']) { const r = await fetch(url, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify({ listingId: 'L1', id: 'J1', linkId: 'J1', applicantId: 'J1' }) } : {}) }); codes.push(r.status); }
    // 401 to the session; 405 to a method the route does not take; and a route whose feature is
    // off answers that before it reads any session (referrals paused, billing not set up).
    if (!codes.every((c) => [401, 405, 410, 503].includes(c)) && !/referrals\/(inbox|list)\.js$/.test(p)) odd.push(`${p} (${codes.join(', ')})`);
    if (/referrals\/(inbox|list)\.js$/.test(p)) { const r = await fetch(url, { headers: { Cookie: cookie } }); const j = await r.json(); assert.ok(j.paused === true, `${tag}: ${p} says referrals are paused and nothing else`); }
  }
  assert.deepEqual(odd, [], `${tag}: no realtor route answers a tenant only session`);
  for (const path of ['/dashboard', '/profile', '/circle', '/billing', '/onboarding', '/listing/L1']) {
    const r = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie }, redirect: 'manual' });
    // With billing off (a production build) /billing sends everyone to the dashboard, which is
    // checked in this same list.
    const to = r.headers.get('location') || '';
    assert.ok([302, 307].includes(r.status) && (/^\/signin/.test(to) || (path === '/billing' && to === '/dashboard')), `${tag}: ${path} sends a tenant only session to sign in (${r.status} ${to})`);
  }
  assert.deepEqual({ listings: await rows('listings'), links: await rows('listing_applicants') }, before, `${tag}: and no row moved`);
  // The realtor's own session, the same way, is answered.
  const realtor = (await fake(`/__fake/auth?token=${encodeURIComponent(USER.email)}`)).token;
  assert.equal((await fetch(`${BASE}/api/notifications`, { headers: { Cookie: `sb-fake-auth-token=${realtor}` } })).status, 200);
}

// ── the words at four widths ────────────────────────────────────────────────────────────────────
async function wordsWalk(browser, tag) {
  walkStep(`${tag}: the words`);
  for (const [w, h, phone] of [[320, 640, true], [390, 844, true], [1440, 900, false], [1920, 1080, false]]) {
    for (const dark of w === 390 || w === 1440 ? [false, true] : [false]) {
      const ctx = await context(browser, w, h, { phone, dark }); const page = await ctx.newPage();
      for (const path of ['/tenant/signin', '/tenant/signup', '/tenant/forgot', '/tenant/reset?t=not-a-link', '/my-application/confirm?t=not-a-link&k=account', '/my-application', '/']) {
        await open(page, path);
        assert.deepEqual(await orphans(page), [], `${tag} ${w}${dark ? ' dark' : ''} ${path}: no line ends on a single word`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tag} ${w} ${path}: no sideways scroll`);
        if (path !== '/') {
          const small = await page.evaluate(() => [...document.querySelectorAll('a.mp-link, button.mp-link, button.mp-btn, .ta-show')].filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height < 44).map((el) => el.textContent));
          assert.deepEqual(small, [], `${tag} ${w} ${path}: every control is a 44px target`);
        }
      }
      // The emailed link view of the sign in.
      await open(page, '/tenant/signin'); await page.locator('[data-want-link]').click(); await settle(page);
      assert.deepEqual(await orphans(page), [], `${tag} ${w} the emailed link: no line ends on a single word`);
      await ctx.close();
    }
  }
}

async function walk(type, launch, tag) {
  if (!turn && !process.env.ACCOUNTS_BASE) return;
  const browser = await type.launch(launch);
  try {
    // Before db/031: no accounts, the emailed link alone.
    walkStep(`${tag}: before db/031`);
    await fake('/__fake/state?accounts=0');
    {
      const ctx = await context(browser, 390, 844, { phone: true }); const page = await ctx.newPage();
      await open(page, '/tenant/signin');
      assert.equal(new URL(page.url()).pathname, '/my-application', `${tag}: before db/031 the tenant sign in goes to the profile's entry`);
      await page.getByRole('button', { name: 'Email me a link', exact: true }).waitFor({ timeout: 60000 });
      assert.equal(await page.locator('input[type="password"]').count() - await page.locator('input[aria-label="Owner key"]').count(), 0, `${tag}: which asks for no password`);
      assert.equal(await page.locator('[data-tenant-auth]').count(), 0);
      const r = await api(page, '/api/tenant/auth/sign-up', { firstName: 'A', lastName: 'B', email: `early.${tag}@example.com`, password: GOOD });
      assert.equal(r.status, 503, `${tag}: and no account can be made`);
      const early = await fetch(`${BASE}/tenant/signup`, { redirect: 'manual' });
      assert.deepEqual([early.status, early.headers.get('location')], [307, '/my-application'], `${tag}: nor does the create account page open`);
      await ctx.close();
    }
    await fake('/__fake/state?accounts=1');
    await tenantWalk(browser, tag, [390, 844, true]);
    await tenantWalk(browser, tag, [1280, 900, false]);
    await takeoverWalk(browser, tag, tag === 'webkit' ? 31 : 32);
    await realtorWalk(browser, tag, [390, 844, true], USER, '210 Carlaw Ave, Unit 4');
    await realtorWalk(browser, tag, [1280, 900, false], OTHER, '1 Elsewhere Rd');
    await wallWalk(tag);
    await wordsWalk(browser, tag);
  } finally { await browser.close(); }
}

test('tenant accounts in WebKit', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('tenant accounts in Chrome', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
