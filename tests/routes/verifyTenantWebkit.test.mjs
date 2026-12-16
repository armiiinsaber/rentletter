// The tenant's side of a Rentletter check, walked in WebKit and in Chrome on the real apply page
// and the tenant's profile over the fake stack in production (components/verification,
// pages/apply/[token].js, pages/my-application.js, pages/api/verification/consent.js):
//   0. before db/036-verification.sql has run the form has no consent line and applies as before
//   1. the consent line on the form's last step: a box that starts unticked; applying without it
//      goes through and stores no consent; ticking it stores the consent with its version, its
//      moment and its application
//   2. the link in the email from Ask for consent: the tenant's key leaves the address bar, the
//      box is unticked, opening the page changed nothing, and Save does nothing until it is ticked
//   3. the tenant withdraws mid check, from their profile: a real button and a confirm step;
//      the check stops, the realtor's credit comes back and the realtor is told in plain words;
//      the founder's queue no longer holds it
//   4. the words at 320, 390, 1440 and 1920: no line breaks to one word or a few
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { readPage, pageProblems } from '../helpers/textLines.mjs';
import { INVITE_TOKEN } from './fixture.mjs';
import { pickDob } from '../helpers/dob.mjs';
import { fillName } from '../helpers/names.mjs';
import { passPrescreen } from '../helpers/prescreen.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3213; const BASE = process.env.VERIFY_TENANT_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const PASSWORD = process.env.VERIFY_TENANT_PASSWORD || 'made-up-for-this-walk-only';
const CONSENT = 'Rentletter may contact the employer and the previous landlord I listed, to confirm the facts in this application. This is optional, and I can withdraw it from my profile at any time.';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.VERIFY_TENANT_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, ADMIN_PASSWORD: PASSWORD }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.VERIFY_TENANT_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const rows = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const HOT = /\.hot-update\.json/; // a dev server's own request, only when VERIFY_TENANT_BASE points at one
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
const open = async (page, path) => {
  try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  await settle(page);
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const lines = async (page, only = null) => pageProblems(await readPage(page)).filter((p) => !only || only.some((o) => p.includes(o)));
const mailTo = async (to) => (await fake(`/__fake/mail?to=${encodeURIComponent(to)}`));
const look = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const clear = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent'; return { tag: el.tagName, line: c.textDecorationLine, h: Math.round(el.getBoundingClientRect().height) >= 44, surface: !clear(c.backgroundColor) || (c.borderTopStyle !== 'none' && parseFloat(c.borderTopWidth) > 0) }; });
const next = async (page) => { await page.getByRole('button', { name: 'Continue', exact: true }).click(); await page.waitForTimeout(200); };
const stepIs = (page, title) => page.locator('.mp-step').filter({ hasText: title }).waitFor({ timeout: 15000 });
// The apply form, filled to its last step for one invented person.
async function toReview(page, { email, name, phone }) {
  await open(page, `/apply/${INVITE_TOKEN}`); await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await passPrescreen(page);
  const start = page.getByRole('button', { name: 'Start fresh' }); if (await start.count()) await start.click();
  await page.getByLabel('Email').fill(email); await next(page);
  await fillName(page, name); await pickDob(page, '1990-05-05'); await page.getByLabel('Phone').fill(phone); await next(page);
  await page.getByLabel('Job title').fill('Analyst'); await page.getByLabel('Employer').fill('Example Co'); await page.getByLabel('Annual income before tax (CAD)').fill('70000'); await next(page);
  await next(page); await stepIs(page, 'Your move');
  await page.getByLabel('Desired move in date').fill('2027-03-01'); await next(page); await next(page); await next(page); await stepIs(page, 'Review');
  await settle(page);
}
const submit = async (page) => { await page.getByRole('button', { name: 'Submit', exact: true }).click(); await page.getByRole('heading', { level: 1, name: /You are all set/ }).waitFor({ timeout: 60000 }); };
// Asks until the answer is there, or fails with what was waited for.
const until = async (fn, what, ms = 30000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail(what); await new Promise((r) => setTimeout(r, 200)); } };
const consentsOf = async (applicationId) => (await fake('/__fake/verification')).consents.filter((c) => c.application_id === applicationId);

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  // Each engine has its own people, tenant profile and applicant for the link: the server is one.
  const n = tag === 'wk' ? 1 : 2; const WHO = 80 + n; const LINK = tag === 'wk' ? 'J2' : 'J3';
  try {
    const context = async (width, { cookies = [] } = {}) => {
      const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
      await ctx.route(/supabase\.co\//, (r) => r.abort());
      if (cookies.length) await ctx.addCookies(cookies);
      return ctx;
    };
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const invite = await fetch(`${BASE}/api/listings/invite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) });
    assert.equal(invite.status, 200, 'the listing has its apply link');

    // ── 0. Before db/036: no consent line, and the form applies as before ──
    walkStep(`${tag}: the form before db/036`);
    await fake('/__fake/verification?on=0');
    let ctx = await context(390); let page = await ctx.newPage(); watch(page);
    const early = { email: `early.${tag}@example.com`, name: 'Early Applicant', phone: `41655501${n}0` };
    await toReview(page, early);
    assert.equal(await page.locator('[data-verification-consent]').count(), 0, `${tag}: no consent line before db/036`);
    assert.equal(await page.getByRole('checkbox').count(), 0);
    await submit(page);
    assert.ok((await rows('applications')).some((a) => a.email === early.email), `${tag}: the application is saved as before`);
    assert.deepEqual(errors, [], `${tag}: nothing broke before db/036`);
    await ctx.close();

    // ── 1. The box: unticked, optional, and stored when ticked ──
    walkStep(`${tag}: the consent line on the form`);
    await fake('/__fake/verification?on=1');
    ctx = await context(390); page = await ctx.newPage(); watch(page);
    const plain = { email: `plain.${tag}@example.com`, name: 'Plain Applicant', phone: `41655501${n}1` };
    await toReview(page, plain);
    const box = page.locator('[data-verification-consent-box]');
    await box.waitFor({ timeout: 30000 });
    assert.equal(await box.isChecked(), false, `${tag}: the box starts unticked`);
    assert.equal(flat(await page.locator('[data-verification-consent]').innerText()), CONSENT, `${tag}: the words, in plain language`);
    const order = await page.evaluate(() => { const top = (el) => el.getBoundingClientRect().top; const submitBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Submit'); return top(document.querySelector('[data-verification-consent]')) < top(submitBtn); });
    assert.equal(order, true, `${tag}: above Submit`);
    assert.deepEqual(await lines(page, ['data-verification-consent']), [], `${tag}: the consent line at 390`);
    await shot(page, `form-${tag}`);
    await submit(page); // not ticked: applying never depends on it
    const plainApp = (await rows('applications')).filter((a) => a.email === plain.email).at(-1); // the one just sent
    assert.ok(plainApp, `${tag}: applying without the box goes through`);
    await page.waitForTimeout(600);
    assert.deepEqual(await consentsOf(plainApp.id), [], `${tag}: and stores no consent`);
    await ctx.close();
    ctx = await context(390); page = await ctx.newPage(); watch(page);
    const willing = { email: `willing.${tag}@example.com`, name: 'Willing Applicant', phone: `41655501${n}2` };
    await toReview(page, willing);
    await page.locator('[data-verification-consent-box]').check();
    const t0 = Date.now();
    await submit(page);
    const willingApp = (await rows('applications')).filter((a) => a.email === willing.email).at(-1); // the one just sent
    // The page records the consent behind the done screen: wait for the server to hold it.
    const stored = await until(async () => { const held = await consentsOf(willingApp.id); return held.length ? held : null; }, `${tag}: the ticked consent reached the server`);
    assert.equal(stored.length, 1, `${tag}: ticking it stores one consent, for that application`);
    assert.match(stored[0].consent_version, /^\d{4}-\d{2}-\d{2}\.\d+$/, `${tag}: with its version`);
    assert.ok(Math.abs(new Date(stored[0].consented_at).getTime() - t0) < 120000 && stored[0].withdrawn_at == null, `${tag}: and its moment`);
    assert.deepEqual(errors, [], `${tag}: no page error on the form`);
    await ctx.close();
    // The form's consent line at the other widths.
    for (const w of [320, 1440, 1920]) {
      const c = await context(w); const p = await c.newPage();
      await toReview(p, { email: `wide.${tag}.${w}@example.com`, name: 'Wide Applicant', phone: `41655502${n}${[320, 1440, 1920].indexOf(w)}` });
      await p.locator('[data-verification-consent]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['data-verification-consent']), [], `${tag} ${w}: the consent line on the form`);
      await c.close();
    }

    // ── 2. The email's link: the box for that application, and nothing changed by opening it ──
    walkStep(`${tag}: the link back to the box`);
    const app = await fake(`/__fake/app?link=${LINK}`);
    const appId = (await rows('listing_applicants')).find((j) => j.id === LINK).application_id;
    ctx = await context(390); page = await ctx.newPage(); watch(page);
    await open(page, `/my-application?consent=${app.applicationNumber}&token=${app.ownerToken}`);
    const card = page.locator('[data-consent-card]'); await card.waitFor({ timeout: 60000 });
    assert.equal(new URL(page.url()).search, '', `${tag}: the tenant's key leaves the address bar`);
    assert.equal(await card.getAttribute('data-consent-card'), 'none');
    assert.equal(await page.locator('[data-verification-consent-box]').isChecked(), false, `${tag}: the box is unticked`);
    assert.deepEqual(await consentsOf(appId), [], `${tag}: opening the page changed nothing`);
    const save = page.locator('[data-consent-save]');
    assert.equal(await save.isDisabled(), true, `${tag}: Save does nothing until the box is ticked`);
    assert.deepEqual(await lines(page), [], `${tag}: the consent page at 390`);
    await shot(page, `link-${tag}`);
    await page.locator('[data-verification-consent-box]').check();
    await save.click();
    await page.locator('[data-consent-card="given"]').waitFor({ timeout: 30000 });
    assert.equal((await consentsOf(appId)).length, 1, `${tag}: ticked and saved: the consent is stored`);
    assert.match(flat(await page.locator('[data-consent-given]').innerText()), /^You gave consent on [A-Z][a-z]+ \d{1,2}, \d{4} for Rentletter to contact your employer and your previous landlord about this application\./);
    assert.deepEqual(await lines(page), [], `${tag}: consent given at 390`);
    // And withdrawn from the same card, behind its confirm step.
    await page.locator('[data-consent-withdraw]').click();
    await page.locator('[data-consent-confirm]').waitFor({ timeout: 30000 });
    assert.deepEqual(await lines(page), [], `${tag}: the confirm step at 390`);
    await page.locator('[data-consent-withdraw-confirm]').click();
    await page.locator('[data-consent-card="withdrawn"]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-consent-withdrawn]').innerText()), 'You withdrew your consent. Rentletter will not contact your employer or your previous landlord.');
    assert.ok((await consentsOf(appId))[0].withdrawn_at, `${tag}: withdrawn`);
    assert.deepEqual(await lines(page), [], `${tag}: withdrawn at 390`);
    // A key that does not open the application: nothing of it, and a plain line.
    await open(page, `/my-application?consent=${app.applicationNumber}&token=${'x'.repeat(32)}`);
    await page.locator('[data-consent-away]').waitFor({ timeout: 60000 });
    assert.equal(await page.locator('[data-consent-card]').count(), 0);
    await ctx.close();

    // ── 3. The tenant withdraws mid check, from their profile ──
    walkStep(`${tag}: withdrawing mid check`);
    const { token } = await fake(`/__fake/tenant?who=${WHO}&apps=3&facts=full`); // a profile with the fixture's three applications
    await fake('/__fake/verification?consent=J1&credits=3&days=90');
    const realtor = await context(1440); const desk = await realtor.newPage(); watch(desk);
    await open(desk, '/dashboard');
    const made = await desk.evaluate(async () => { const r = await fetch('/api/verification/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: 'J1' }) }); return r.json(); });
    assert.deepEqual([made.state, made.balance], ['requested', 2]);
    // The founder has started on it: one call logged, so the check is in progress.
    const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
    const office = /rl_admin=[^;]+/.exec(login.headers.get('set-cookie') || '')[0];
    const call = await fetch(`${BASE}/api/verification/office`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: office }, body: JSON.stringify({ action: 'attempt', id: made.checkId, party: 'employer', outcome: 'voicemail', note: 'Left a message' }) });
    assert.equal(call.status, 200);
    assert.equal((await fake('/__fake/verification')).checks.find((c) => c.id === made.checkId).status, 'in_progress', `${tag}: the check is under way`);
    const mailBefore = (await mailTo('sarah@example.com')).length;
    ctx = await context(390, { cookies: [{ name: 'rl_tenant', value: encodeURIComponent(token), url: BASE, httpOnly: true, sameSite: 'Lax' }] }); page = await ctx.newPage(); watch(page);
    await open(page, '/my-application'); await page.locator('[data-applications]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    const mine = page.locator('[data-application-row="RL-2026-TEST-A1A1"]');
    const withdraw = mine.locator('[data-consent-withdraw]'); await withdraw.waitFor({ timeout: 30000 });
    assert.equal(await page.locator('[data-consent-withdraw]').count(), 1, `${tag}: only the application that carries a consent offers to withdraw it`);
    assert.deepEqual(await look(withdraw), { tag: 'BUTTON', line: 'none', h: true, surface: true }, `${tag}: Withdraw consent is a real button`);
    assert.equal(flat(await withdraw.innerText()), 'Withdraw consent');
    assert.deepEqual(await lines(page, ['data-consent', 'tp-app']), [], `${tag}: the profile's application at 390`);
    await withdraw.click();
    const step = mine.locator('[data-consent-confirm]'); await step.waitFor({ timeout: 30000 });
    assert.equal(new URL(page.url()).pathname, '/my-application', `${tag}: a tap on the button never opens the application's page`);
    assert.match(flat(await step.innerText()), /^Withdraw your consent\? Rentletter stops any check that has not finished and tells the realtor you withdrew\. A check that is already finished stays on record\./, `${tag}: the confirm step, in plain words`);
    assert.deepEqual(await lines(page, ['data-consent', 'tp-app', 'mp-actions']), [], `${tag}: the confirm step at 390`);
    await shot(page, `withdraw-${tag}`);
    assert.equal((await fake('/__fake/verification')).checks.find((c) => c.id === made.checkId).status, 'in_progress', `${tag}: nothing is withdrawn before the confirm`);
    await step.getByRole('button', { name: 'Keep my consent', exact: true }).click();
    await withdraw.waitFor({ timeout: 30000 });
    assert.equal((await consentsOf('A1'))[0].withdrawn_at, null, `${tag}: Keep my consent keeps it`);
    await withdraw.click(); await step.waitFor({ timeout: 30000 });
    await mine.locator('[data-consent-withdraw-confirm]').click();
    await mine.locator('[data-consent-withdrawn]').waitFor({ timeout: 30000 });
    assert.equal(flat(await mine.locator('[data-consent-withdrawn]').innerText()), 'You withdrew your consent. Rentletter will not contact your employer or your previous landlord.');
    assert.equal(await page.locator('[data-consent-withdraw]').count(), 0);
    assert.deepEqual(await lines(page, ['data-consent', 'tp-app']), [], `${tag}: withdrawn, at 390`);
    const state = await fake('/__fake/verification');
    const check = state.checks.find((c) => c.id === made.checkId);
    assert.equal(check.status, 'withdrawn', `${tag}: the check that had not finished stopped`);
    assert.equal(state.balance, 3, `${tag}: and its credit came back`);
    assert.deepEqual(state.ledger.filter((r) => r.reason === 'refund').map((r) => [r.check_id, r.actor]), [[made.checkId, 'tenant']]);
    assert.deepEqual(errors, [], `${tag}: no page error on the profile`);
    await ctx.close();
    // The realtor is told: one email, the bell, and the applicant's own line.
    const mail = (await mailTo('sarah@example.com')).slice(mailBefore);
    assert.deepEqual(mail.map((m) => m.subject), ['Applicant A1A1 withdrew consent for the Rentletter check'], `${tag}: one email to the realtor`);
    assert.match(mail[0].text, /withdrew consent, so Rentletter stopped the check for 210 Carlaw Ave, Unit 4\. Nothing was confirmed\.\n\nYour credit was returned\./);
    assert.ok((await fake('/__fake/events?type=verification_withdrawn')).length >= 1, `${tag}: the bell's History has its line`);
    await open(desk, '/listing/L1?applicant=J1&panel=checklist'); await desk.locator('[data-rentletter-check="withdrawn"]').waitFor({ timeout: 60000 });
    assert.equal(flat(await desk.locator('[data-rentletter-status]').innerText()).startsWith('Withdrawn'), true, `${tag}: the applicant shows Withdrawn`);
    assert.equal(flat(await desk.locator('[data-rentletter-line]').innerText()), 'The tenant withdrew consent, so the check stopped. Your credit was returned.', `${tag}: in plain words`);
    assert.equal(await desk.locator('[data-rentletter-request]').isDisabled(), true, `${tag}: and no new check can be asked without consent`);
    assert.equal(await desk.locator('[data-rentletter-why="consent"]').count(), 1);
    assert.deepEqual(await lines(desk, ['rentletter']), [], `${tag}: the withdrawn check at 1440`);
    const notices = await desk.evaluate(async () => (await (await fetch('/api/verification/notices')).json()).items);
    assert.deepEqual(notices.map((i) => [i.title, i.linkId]), [['The tenant withdrew consent', 'J1']], `${tag}: the bell's Next list says so`);
    const queue = await fetch(`${BASE}/api/verification/office?view=queue`, { headers: { cookie: office } }).then((r) => r.json());
    assert.deepEqual(queue.checks, [], `${tag}: the founder's queue no longer holds it`);
    assert.equal((await fetch(`${BASE}/api/verification/office`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: office }, body: JSON.stringify({ action: 'finish', id: made.checkId, result: 'done' }) })).status, 409, `${tag}: and a stopped check cannot be finished`);
    await realtor.close();

    // ── 4. The words at the other widths ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 1440, 1920]) {
      const c = await context(w, { cookies: [{ name: 'rl_tenant', value: encodeURIComponent(token), url: BASE, httpOnly: true, sameSite: 'Lax' }] }); const p = await c.newPage();
      await open(p, '/my-application'); await p.locator('[data-applications]').waitFor({ timeout: 60000 }); await p.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await p.locator('[data-consent-withdrawn]').first().waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['data-consent', 'tp-app']), [], `${tag} ${w}: the profile's applications`);
      // The link's page, withdrawn (the box offered again), for this width.
      await open(p, `/my-application?consent=${app.applicationNumber}&token=${app.ownerToken}`);
      await p.locator('[data-consent-card="withdrawn"]').waitFor({ timeout: 60000 });
      assert.deepEqual(await lines(p), [], `${tag} ${w}: the consent page`);
      await c.close();
    }
    // The profile with a consent in force, at every width: the given line and its button, then the confirm step.
    await fake('/__fake/verification?consent=J2');
    for (const w of [320, 390, 1440, 1920]) {
      const c = await context(w, { cookies: [{ name: 'rl_tenant', value: encodeURIComponent(token), url: BASE, httpOnly: true, sameSite: 'Lax' }] }); const p = await c.newPage();
      await open(p, '/my-application'); await p.locator('[data-consent-withdraw]').first().waitFor({ timeout: 60000 });
      assert.deepEqual(await lines(p, ['data-consent', 'tp-app']), [], `${tag} ${w}: a consent in force`);
      await p.locator('[data-consent-withdraw]').first().click(); await p.locator('[data-consent-confirm]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['data-consent', 'tp-app', 'mp-actions']), [], `${tag} ${w}: its confirm step`);
      await c.close();
    }
  } finally { await browser.close(); }
}

test('the tenant\'s consent: unticked and optional on the form, the link back to the box, and withdrawing mid check from the profile, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
