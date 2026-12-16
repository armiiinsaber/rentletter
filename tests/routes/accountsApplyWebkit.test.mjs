// Tenant accounts on the apply page, on the real pages over the fake stack with the fake auth
// (tests/helpers/fakeNextServer.mjs on 3204, FAKE_AUTH=1), in WebKit and in Chrome, on a phone
// (390) and on a desktop (1280).
//   before db/031 has run: the apply page offers no account, and the form is the guest's;
//   signed out, with accounts: Sign in and Create account on the apply page itself, above the
//     form, which stays the guest's and still moves on from its first step;
//   Sign in, inline: the page does not leave, no email is sent, the profile fills the
//     application, and it is submitted: the application reaches the realtor's listing and joins
//     the tenant's profile;
//   Create account, inline: the account is made and signed in on the same page; until its email
//     is confirmed it sees the line that says so, with Resend email, and is not offered to apply
//     with its profile; once confirmed it is;
//   and no line of the new words ends on a single word at 320, 390, 1440 and 1920.
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { USER, INVITE_TOKEN } from './fixture.mjs';
import { passPrescreen } from '../helpers/prescreen.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3204; const BASE = process.env.ACCOUNTS_APPLY_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const REALTOR_PASSWORD = 'harbour-view-2026';
const GOOD = 'river-stone-41';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.ACCOUNTS_APPLY_BASE) return;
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
  if (!process.env.ACCOUNTS_APPLY_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const rows = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
const mails = (to) => fake(`/__fake/mail?to=${encodeURIComponent(to)}&html=1`);
const CONFIRM = /\/my-application\/confirm\?t=([A-Za-z0-9_%-]+)&(?:amp;)?k=account/;
const context = async (browser, width, height, { phone = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const applyReady = async (page) => { await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 }); await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await page.evaluate(() => document.fonts.ready); await page.waitForLoadState('networkidle', { timeout: 30000 }); await passPrescreen(page); await page.waitForTimeout(300); };
const stepIs = (page, title) => page.locator('.mp-step').filter({ hasText: title }).waitFor({ timeout: 15000 });
const NEW_BLOCKS = /mp-h2|mp-p|mp-note|mp-alert/;
const orphans = async (page) => (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => NEW_BLOCKS.test(o));
const post = (url, body, cookie = '') => fetch(`${BASE}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
// A confirmed account that owns a full profile: the profile from an earlier application, the
// account made for its email, the confirmation link used. Nothing is left signed in.
async function tenantWithProfile(n) {
  await fake('/__fake/auth?limits=clear');
  await fake(`/__fake/tenant?who=${n}&facts=full`);
  const email = `m.castellanos${n}@outlook.com`;
  assert.equal((await post('/api/tenant/auth/sign-up', { firstName: 'Max', lastName: 'Castellanos', email, password: GOOD })).status, 200);
  const t = decodeURIComponent((await mails(email)).reverse().find((m) => CONFIRM.test(m.html)).html.match(CONFIRM)[1]);
  const done = await fetch(`${BASE}/api/tenant/auth/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `t=${encodeURIComponent(t)}`, redirect: 'manual' });
  assert.equal(done.headers.get('location'), '/my-application?account=confirmed');
  return email;
}

async function signInAndApply(browser, tag, [w, h, phone], n) {
  const who = `${tag}${w}`;
  walkStep(`${who}: sign in on the apply page and submit`);
  const email = await tenantWithProfile(n);
  const sentBefore = (await mails(email)).length; const appsBefore = (await rows('applications')).length;
  const ctx = await context(browser, w, h, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await applyReady(page);
  const card = page.locator('[data-apply-account]');
  assert.ok(await card.isVisible(), `${who}: signed out, the apply page offers an account`);
  assert.equal(await page.locator('[data-one-tap]').count(), 0);
  assert.deepEqual(await card.locator('.mp-actions button').evaluateAll((els) => els.map((e) => [e.textContent, e.getBoundingClientRect().height >= 44])), [['Sign in', true], ['Create account', true]], `${who}: Sign in and Create account, each a 44px target`);
  assert.ok(await page.evaluate(() => { const c = document.querySelector('[data-apply-account]').getBoundingClientRect(); const f = document.querySelector('[id^="step-"]').getBoundingClientRect(); return c.bottom <= f.top; }), `${who}: above the form`);
  assert.deepEqual(await orphans(page), [], `${who}: no line of the card ends on a single word`);
  await shot(page, `apply-signed-out-${who}`);
  await card.locator('[data-apply-signin]').click();
  const form = card.locator('[data-tenant-auth="signin"]'); await form.waitFor({ timeout: 15000 });
  assert.deepEqual(await orphans(page), [], `${who}: nor of the sign in`);
  await form.locator('input[type="email"]').fill(email); await form.locator('input[name="password"]').fill('not-the-password');
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
  await form.locator('[data-auth-error]').waitFor({ timeout: 15000 });
  assert.equal(flat(await form.locator('[data-auth-error]').innerText()), 'Email or password is not right.');
  await form.locator('input[name="password"]').fill(GOOD);
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
  const tap = page.locator('[data-one-tap]'); await tap.waitFor({ timeout: 30000 });
  assert.equal(new URL(page.url()).pathname, `/apply/${INVITE_TOKEN}`, `${who}: the page never left the application`);
  assert.equal(await card.count(), 0, `${who}: signed in, the account card is gone`);
  assert.ok(flat(await tap.innerText()).includes(email), `${who}: and the profile is offered, by its email`);
  assert.equal((await mails(email)).length, sentBefore, `${who}: no email was sent for the sign in`);
  await page.locator('[data-one-tap-apply]').click();
  await stepIs(page, 'Review');
  const review = flat(await page.locator('[id^="step-"]').innerText());
  assert.ok(/Maximiliano Castellanos Ruiz/i.test(review) && /Northwind Pediatric/i.test(review), `${who}: the application is filled from the profile (${review.slice(0, 160)})`);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: /You are all set/ }).waitFor({ timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  const apps = await rows('applications');
  assert.equal(apps.length, appsBefore + 1, `${who}: one application was submitted`);
  const app = apps.filter((a) => a.email === email).pop();
  assert.ok(app && /Maximiliano/.test(app.full_name), `${who}: with the profile's name`);
  assert.ok((await rows('listing_applicants')).some((j) => j.application_id === app.id && j.listing_id === 'L1'), `${who}: on the realtor's listing`);
  // The page attaches the application to the profile right after the submission, on its own.
  let joined = false;
  for (let i = 0; i < 40 && !joined; i++) { const profile = (await rows('tenant_profiles')).find((p) => p.email === email); joined = profile.applications.some((a) => a.applicationNumber === app.application_number); if (!joined) await page.waitForTimeout(250); }
  assert.ok(joined, `${who}: and it joined the tenant's profile`);
  assert.equal((await mails(email)).filter((m) => CONFIRM.test(m.html)).length, 1, `${who}: no confirmation was asked for again`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

async function createAndConfirm(browser, tag, [w, h, phone]) {
  const who = `${tag}${w}`; const email = `new.${who}@example.com`;
  walkStep(`${who}: create an account on the apply page`);
  await fake('/__fake/auth?limits=clear');
  const ctx = await context(browser, w, h, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await applyReady(page);
  // The guest's form is as it was: its first step moves on with no account.
  await stepIs(page, 'Where to send it');
  const card = page.locator('[data-apply-account]');
  await card.locator('[data-apply-signup]').click();
  const form = card.locator('[data-tenant-auth="signup"]'); await form.waitFor({ timeout: 15000 });
  assert.deepEqual(await orphans(page), [], `${who}: no line of the create account form ends on a single word`);
  await shot(page, `apply-signup-${who}`);
  await form.locator('input[name="given-name"]').fill('Noor'); await form.locator('input[name="family-name"]').fill('Haddad'); await form.locator('input[name="email"]').fill(email); await form.locator('input[name="new-password"]').fill(GOOD);
  await form.getByRole('button', { name: 'Create account', exact: true }).click();
  const banner = page.locator('[data-confirm-banner="apply"]'); await banner.waitFor({ timeout: 30000 });
  assert.equal(new URL(page.url()).pathname, `/apply/${INVITE_TOKEN}`, `${who}: the page never left the application`);
  assert.ok(flat(await banner.innerText()).includes(email), `${who}: the line that says the email is not confirmed`);
  assert.equal(await card.count(), 0); assert.equal(await page.locator('[data-one-tap]').count(), 0, `${who}: an unconfirmed account is not offered to apply with its profile`);
  assert.deepEqual(await orphans(page), [], `${who}: no line of it ends on a single word`);
  await shot(page, `apply-unconfirmed-${who}`);
  const share = await page.evaluate(async (token) => { const r = await fetch('/api/tenant/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'apply', inviteToken: token, applicationNumber: 'RL-2026-TEST-A1A1' }) }); return [r.status, (await r.json()).code]; }, INVITE_TOKEN);
  assert.deepEqual(share, [403, 'unconfirmed'], `${who}: and the share that applying with a profile makes is refused`);
  await banner.locator('[data-resend]').click(); await banner.locator('[data-resend-said]').waitFor({ timeout: 15000 });
  assert.equal((await mails(email)).length, 2, `${who}: Resend email sends the confirmation again`);
  // The guest's form still works for this person, exactly as for anyone.
  await page.locator('[id^="step-"] input[type="email"]').first().fill(email);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForFunction(() => !/Step 1 of/.test(document.querySelector('.mp-step')?.textContent || ''), null, { timeout: 15000 });
  // Confirmed: back on the apply page the profile is offered.
  const t = decodeURIComponent((await mails(email)).reverse().find((m) => CONFIRM.test(m.html)).html.match(CONFIRM)[1]);
  await page.goto(`/my-application/confirm?t=${encodeURIComponent(t)}&k=account`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Confirm my email', exact: true }).click();
  await page.locator('[data-tp-shell]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 });
  await applyReady(page);
  await page.locator('[data-one-tap]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-confirm-banner]').count(), 0, `${who}: confirmed, the line is gone and the profile is offered`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

async function wordsWalk(browser, tag) {
  walkStep(`${tag}: the words`);
  for (const [w, h, phone] of [[320, 640, true], [390, 844, true], [1440, 900, false], [1920, 1080, false]]) {
    const ctx = await context(browser, w, h, { phone }); const page = await ctx.newPage();
    await applyReady(page);
    for (const view of ['', 'signin', 'signup']) {
      if (view) { await page.locator(`[data-apply-account] [data-tenant-auth] [data-to-${view}], [data-apply-${view}]`).first().click(); await page.locator(`[data-tenant-auth="${view}"]`).waitFor({ timeout: 15000 }); await page.waitForTimeout(200); }
      assert.deepEqual(await orphans(page), [], `${tag} ${w} ${view || 'closed'}: no line ends on a single word`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tag} ${w} ${view}: no sideways scroll`);
      const small = await page.evaluate(() => [...document.querySelectorAll('[data-apply-account] a, [data-apply-account] button')].filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height < 44).map((el) => el.textContent));
      assert.deepEqual(small, [], `${tag} ${w} ${view}: every control of the card is a 44px target`);
    }
    await ctx.close();
  }
}

async function walk(type, launch, tag) {
  if (!turn && !process.env.ACCOUNTS_APPLY_BASE) return;
  const browser = await type.launch(launch);
  try {
    // The apply link as the realtor makes it (pages/api/listings/invite.js): its record is what a
    // submission is tagged against. The realtor signs in first: nobody is signed in on this server.
    const signedIn = await post('/api/auth/sign-in', { email: USER.email, password: REALTOR_PASSWORD, door: 'realtor' });
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    assert.equal((await post('/api/listings/invite', { listingId: 'L1' }, cookie)).status, 200, 'the listing has its apply link');
    // Before db/031: no account is offered, and the form is the guest's.
    walkStep(`${tag}: before db/031`);
    await fake('/__fake/state?accounts=0');
    {
      const ctx = await context(browser, 390, 844, { phone: true }); const page = await ctx.newPage();
      await applyReady(page);
      assert.equal(await page.locator('[data-apply-account]').count(), 0, `${tag}: before db/031 the apply page offers no account`);
      await stepIs(page, 'Where to send it');
      await ctx.close();
    }
    await fake('/__fake/state?accounts=1');
    await signInAndApply(browser, tag, [390, 844, true], tag === 'webkit' ? 41 : 43);
    await signInAndApply(browser, tag, [1280, 900, false], tag === 'webkit' ? 42 : 44);
    await createAndConfirm(browser, tag, [390, 844, true]);
    await createAndConfirm(browser, tag, [1280, 900, false]);
    await wordsWalk(browser, tag);
  } finally { await browser.close(); }
}

test('tenant accounts on the apply page in WebKit', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('tenant accounts on the apply page in Chrome', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
