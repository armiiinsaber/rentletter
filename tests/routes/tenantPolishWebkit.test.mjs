// The tenant profile's polish on the real pages over the fake stack with the fake auth
// (tests/helpers/fakeNextServer.mjs, FAKE_AUTH=1), in WebKit and in Chrome, on a phone (390) and
// on a desktop (1280):
//   the card: an Edit button beside the name, over the job line, a real button, that opens a sheet
//     with First name, Last name, Job title and Employer; no save without a first name; saving
//     rebuilds the full name from the first and the last and shows on the card at once;
//   every text action on the page is a button: none is underlined, each is 44px tall;
//   Who can see your profile: not done before the tenant has opened it, done once opened, with
//     nobody shared with, still done after a reload, and done in a second browser (the profile
//     keeps it); sharing is said as a count of its own
//     ("Shared with 0 realtors") and the section is never left started;
//   progress saves as the tenant goes: half a step typed in the guided setup in one browser, never
//     Continue pressed, is on the profile when the same tenant signs in in a second browser context.
//   the typing race: an answer held in the page and let go inside a key never takes that key, on
//     the first run (its quiet save, and the read after it), the card's Edit sheet (the vault load),
//     a section's form (the shares load) and the search for a listing agent (its answer).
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

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3210; const BASE = process.env.TENANT_POLISH_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const GOOD = 'river-stone-41';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.TENANT_POLISH_BASE) return;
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
  if (!process.env.TENANT_POLISH_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const context = async (browser, width, height, phone) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
const open = async (page, path) => {
  try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  await settle(page);
};
const api = (page, url, body, method = 'POST') => page.evaluate(async ([u, b, m]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, ...(m === 'POST' ? { body: JSON.stringify(b) } : {}) }); let j = null; try { j = await r.json(); } catch (e) { j = null; } return { status: r.status, body: j }; }, [url, body, method]);
const profileUp = async (page) => { await page.locator('[data-tp-shell]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }); };
const facts = async (page) => (await api(page, '/api/tenant/profile', null, 'GET')).body.facts;
const orphans = async (page) => (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => /mp-h1|mp-h2|mp-p|mp-note|mp-alert|mp-value|tp-card-job/.test(o));
// How a control is drawn: its tag, its words, whether it is underlined, its height, and whether it
// has a button's own surface (a fill or a line), which bare text never has.
const look = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const r = el.getBoundingClientRect(); const clear = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent'; return { tag: el.tagName, text: el.innerText.replace(/\s+/g, ' ').trim(), line: c.textDecorationLine, h: Math.round(r.height), surface: !clear(c.backgroundColor) || (c.borderTopStyle !== 'none' && c.borderTopWidth !== '0px' && !clear(c.borderTopColor)) }; });

// THE TYPING RACE (pages/admin/checks.js answered): an answer that lands in the middle of a key never
// takes that key. WebKit sometimes runs an answer there on its own; here the next answer to `src` is
// held in the page and let go from inside the next key typed in `field`, so it lands there every time.
// Armed before the page's own scripts (holdOnOpen, for a load as the page opens) or on the open page.
const HOLD = ({ src, method, field }) => {
  const re = new RegExp(src); const real = window.__realFetch || (window.__realFetch = window.fetch);
  window.__held = 'waiting'; window.__holdField = field; window.__letGo = null;
  window.fetch = async (input, init) => {
    const url = String(input && input.url ? input.url : input);
    const m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (window.__held !== 'waiting' || !re.test(url) || (method && m !== method)) return real(input, init);
    window.__held = 'reading';
    const r = await real(input, init); const text = await r.text();
    await new Promise((resolve) => { window.__letGo = resolve; window.__held = 'held'; });
    window.fetch = real;
    return { ok: r.ok, status: r.status, statusText: r.statusText, headers: r.headers, url: r.url, redirected: r.redirected, type: r.type, json: async () => JSON.parse(text), text: async () => text, clone() { return this; } };
  };
  if (!window.__holdKey) { window.__holdKey = true; document.addEventListener('input', (e) => { if (window.__letGo && e.target.matches && e.target.matches(window.__holdField)) { const go = window.__letGo; window.__letGo = null; window.__held = 'let go inside the key'; go(); } }, { capture: true }); }
};
const holdOnOpen = (page, src, field, method) => page.addInitScript(HOLD, { src: src.source, method, field });
const holdNext = (page, src, field, method) => page.evaluate(HOLD, { src: src.source, method, field });
const heldNow = (page) => page.waitForFunction(() => window.__held === 'held', null, { timeout: 30000 });
const typeAtEnd = async (page, sel, text) => { const f = page.locator(sel); await f.evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }); await f.pressSequentially(text, { delay: 60 }); };
const keyKept = async (page, sel, want, what) => {
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__held), 'let go inside the key', `${what}: the answer landed inside the key`);
  assert.equal(await page.locator(sel).inputValue(), want, `${what}: and the key is kept`);
};

async function walkOne(browser, tag, [w, h, phone]) {
  const who = `${tag}${w}`; const email = `polish.${who}@example.com`;
  await fake('/__fake/auth?limits=clear');
  const ctx = await context(browser, w, h, phone); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));

  // A tenant with a name: the account's own sign up, which signs the tenant in.
  walkStep(`${who}: the card's Edit`);
  await open(page, '/');
  const up = await api(page, '/api/tenant/auth/sign-up', { firstName: 'Dana', lastName: 'Reyes', email, password: GOOD });
  assert.equal(up.status, 200, `${who}: signed up`);
  await open(page, '/my-application'); await profileUp(page);
  assert.equal(await page.locator('[data-tp-shell]').getAttribute('data-setup'), 'off', `${who}: a profile with a name opens on the full page`);
  assert.equal(flat(await page.locator('[data-profile-name]').innerText()), 'Dana Reyes');

  // Edit: a real button, beside the name, level with it, at the end of its line and inside the card.
  const edit = page.locator('[data-card-edit]');
  assert.deepEqual(await look(edit), { tag: 'BUTTON', text: 'Edit', line: 'none', h: 44, surface: true }, `${who}: Edit is a button`);
  assert.equal(await edit.getAttribute('aria-label'), 'Edit your name and work');
  const place = await page.evaluate(() => { const b = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }; return { edit: b('[data-card-edit]'), name: b('[data-profile-name]'), card: b('[data-profile-card]'), job: document.querySelector('[data-card-job], .tp-card-add') ? b('[data-card-job], .tp-card-add') : null, wide: document.documentElement.scrollWidth <= window.innerWidth }; });
  assert.ok(Math.abs((place.edit.top + place.edit.bottom) / 2 - (place.name.top + place.name.bottom) / 2) <= 3, `${who}: level with the name (${JSON.stringify([place.edit, place.name])})`);
  assert.ok(place.edit.left >= place.name.right, `${who}: after the name, never over it`);
  assert.ok(place.edit.right <= place.card.right && place.edit.left >= place.card.left && place.wide, `${who}: inside the card, and the page does not scroll sideways`);
  if (place.job) assert.ok(place.job.top >= place.name.bottom - 1, `${who}: the job line is under the name, the whole width its own`);
  await shot(page, `card-${who}`);

  // The sheet: the four fields, with what the profile holds.
  await edit.click();
  const sheet = page.locator('[data-name-job]'); await sheet.waitFor({ timeout: 15000 }); await page.waitForTimeout(450);
  assert.deepEqual(await sheet.locator('label').evaluateAll((els) => els.map((l) => l.textContent.replace(/\s*\*\s*$/, '').replace(/\s+/g, ' ').trim())), ['First name', 'Last name', 'Job title', 'Employer'], `${who}: First name, Last name, Job title and Employer`);
  const field = (name) => sheet.locator(`[data-field="${name}"]`);
  assert.deepEqual([await field('firstName').inputValue(), await field('lastName').inputValue(), await field('jobTitle').inputValue(), await field('employer').inputValue()], ['Dana', 'Reyes', '', '']);
  assert.equal(flat(await page.getByRole('dialog').first().getAttribute('aria-label') || ''), 'Your name and work', `${who}: it is a sheet with its own name`);
  assert.deepEqual(await orphans(page), [], `${who}: no line of the sheet ends on a single word`);
  await shot(page, `edit-sheet-${who}`);
  // No save without a first name.
  await field('firstName').fill('');
  await sheet.locator('[data-name-job-save]').click();
  assert.equal(flat(await sheet.locator('[data-name-job-error]').innerText()), 'Add your first name to save.');
  assert.equal((await facts(page)).firstName, 'Dana', `${who}: nothing was saved`);
  // Nor without a last name: both parts, as the apply form asks.
  await field('firstName').fill('Dana'); await field('lastName').fill('');
  await sheet.locator('[data-name-job-save]').click();
  assert.equal(flat(await sheet.locator('[data-name-job-error]').innerText()), 'Add your last name to save.');
  assert.deepEqual([(await facts(page)).firstName, (await facts(page)).lastName], ['Dana', 'Reyes'], `${who}: nothing was saved, and the stored name is as it was`);
  // Saved: the full name is rebuilt from the first and the last, and the card says it at once.
  await field('firstName').fill('  Dana   Maria '); await field('lastName').fill('Reyes Ortiz'); await field('jobTitle').fill('Head Nurse'); await field('employer').fill('Lakeside Clinic');
  await sheet.locator('[data-name-job-save]').click();
  await sheet.waitFor({ state: 'detached', timeout: 15000 });
  await page.getByText('Head Nurse at Lakeside Clinic').first().waitFor({ timeout: 15000 });
  assert.equal(flat(await page.locator('[data-profile-name]').innerText()), 'Dana Maria Reyes Ortiz', `${who}: the card's name`);
  assert.equal(flat(await page.locator('[data-card-job]').innerText()), 'Head Nurse at Lakeside Clinic', `${who}: the card's job line`);
  const saved = await facts(page);
  assert.deepEqual([saved.firstName, saved.lastName, saved.fullName, saved.jobTitle, saved.employer], ['Dana Maria', 'Reyes Ortiz', 'Dana Maria Reyes Ortiz', 'Head Nurse', 'Lakeside Clinic'], `${who}: the full name is the first and the last, joined`);
  // Cancel keeps what is there.
  await page.waitForTimeout(500);
  await edit.click(); await sheet.waitFor({ timeout: 15000 }); await page.waitForTimeout(450);
  assert.equal(await field('jobTitle').inputValue(), 'Head Nurse', `${who}: the sheet opens on what the profile holds now`);
  await sheet.locator('[data-name-job-cancel]').click(); await sheet.waitFor({ state: 'detached', timeout: 15000 });
  assert.equal((await facts(page)).jobTitle, 'Head Nurse');
  await page.waitForTimeout(500);

  // Every text action on the page is a button: none underlined, each at least 44px tall.
  walkStep(`${who}: every action is a button`);
  const actions = await page.evaluate(() => [...document.querySelectorAll('.mp-link, .mp-btn, [data-card-about], [data-setup-reopen]')].filter((el) => el.getClientRects().length > 0).map((el) => { const c = getComputedStyle(el); const r = el.getBoundingClientRect(); const clear = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent'; return { text: el.innerText.replace(/\s+/g, ' ').trim(), line: c.textDecorationLine, h: Math.round(r.height), surface: !clear(c.backgroundColor) || (c.borderTopStyle !== 'none' && c.borderTopWidth !== '0px' && !clear(c.borderTopColor)) }; }));
  assert.ok(actions.length >= 8, `${who}: the page's actions (${actions.length})`);
  for (const name of ['Sign out', 'About this profile', 'Fill in step by step', 'Edit']) assert.ok(actions.some((a) => a.text === name), `${who}: ${name} is among them`);
  assert.deepEqual(actions.filter((a) => a.line !== 'none' || a.h < 44 || !a.surface), [], `${who}: each is a button with a surface of its own, 44px tall, never underlined text`);
  const underlined = await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).textDecorationLine !== 'none' && !el.hasAttribute('data-inline-link') && !/^(mailto|tel):/.test(el.getAttribute('href') || '')).map((el) => el.innerText.trim().slice(0, 40)));
  assert.deepEqual(underlined, [], `${who}: no button or link on the page is underlined`);

  // Who can see your profile.
  walkStep(`${who}: who can see your profile`);
  const mark = phone ? page.locator('[data-chip="shares"]') : page.locator('[data-menu-item="shares"]');
  assert.equal(await mark.getAttribute('data-state'), 'empty', `${who}: not opened yet`);
  await mark.click();
  await page.waitForFunction((sel) => document.querySelector(sel).getAttribute('data-state') === 'done', phone ? '[data-chip="shares"]' : '[data-menu-item="shares"]', { timeout: 15000 });
  const count = page.locator('[data-shared-count]');
  assert.equal(flat(await count.innerText()), 'Shared with 0 realtors', `${who}: sharing is a count of its own`);
  assert.equal(await count.getAttribute('data-shared-count'), '0');
  assert.equal(await page.locator('[data-vault-views] [data-state="empty"], [data-vault-views] [data-state="started"]').count(), 0, `${who}: no missing tick in the section`);
  await page.waitForTimeout(700); // the scroll to the section comes to rest
  await shot(page, `shares-${who}`);
  assert.deepEqual(await orphans(page), [], `${who}: no line of the section ends on a single word`);
  await open(page, '/my-application'); await profileUp(page);
  await page.waitForFunction((sel) => document.querySelector(sel).getAttribute('data-state') === 'done', phone ? '[data-chip="shares"]' : '[data-menu-item="shares"]', { timeout: 15000 });
  assert.notEqual(await mark.getAttribute('data-state'), 'started', `${who}: never left started`);

  // Progress saves as the tenant goes.
  walkStep(`${who}: half a step, found in a second browser`);
  await page.locator('[data-setup-reopen]').scrollIntoViewIfNeeded(); await page.locator('[data-setup-reopen]').click();
  await page.locator('[data-run-screen="name"]').waitFor({ timeout: 15000 });
  // On to the landlord's screen, the last one: Continue past the name, Skip the rest.
  await page.locator('[data-run-continue]').click();
  for (const step of ['move', 'household', 'work', 'income', 'phone']) { await page.locator(`[data-run-screen="${step}"]`).waitFor({ timeout: 15000 }); await page.locator(step === 'work' ? '[data-run-continue]' : '[data-run-skip]').click(); }
  await page.locator('[data-run-screen="landlord"]').waitFor({ timeout: 15000 });
  assert.equal((await facts(page)).previousLandlordName || '', '', `${who}: no landlord on the profile yet`);
  const quietSave = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/tenant\/profile(\?|$)/.test(r.url()), { timeout: 15000 });
  // Half the step: the name alone. Their email and their phone are left empty, and Continue is never pressed.
  await page.locator('[data-run-screen="landlord"] [data-field="previousLandlordName"]').pressSequentially('Morgan Whitfield', { delay: 15 });
  await page.waitForFunction(async () => { const r = await fetch('/api/tenant/profile'); const j = await r.json(); return j.facts && j.facts.previousLandlordName === 'Morgan Whitfield'; }, null, { timeout: 15000, polling: 250 });
  assert.equal(await page.locator('[data-first-run]').getAttribute('data-first-run'), 'landlord', `${who}: still on the same screen`);
  assert.equal(await page.locator('[data-run-screen="landlord"] [data-field="previousLandlordName"]').inputValue(), 'Morgan Whitfield', `${who}: what is typed is not replaced by the save`);
  const sent = JSON.parse((await quietSave).postData() || '{}');
  assert.equal(sent.action, 'update-facts', `${who}: saved through the profile's own route, the action every edit uses`);
  assert.equal(sent.form.previousLandlordName.slice(0, 1), 'M', `${who}: the whole draft, as the edit forms send it`); assert.equal(sent.form.jobTitle, 'Head Nurse');
  assert.equal(await page.locator('[data-run-error]').count(), 0);
  // The same tenant, a second browser context: signs in at the tenant's door and finds it there.
  const ctx2 = await context(browser, 1280, 900, false); const second = await ctx2.newPage();
  const errors2 = []; second.on('pageerror', (e) => errors2.push(e.message));
  assert.deepEqual((await ctx2.cookies()).length, 0, `${who}: the second context starts with no session`);
  await open(second, '/tenant/signin');
  const f = second.locator('[data-tenant-auth="signin"]'); await f.locator('input[type="email"]').fill(email); await f.locator('input[name="password"]').fill(GOOD); await f.getByRole('button', { name: 'Sign in', exact: true }).click();
  await second.waitForURL(/\/my-application$/, { timeout: 60000, waitUntil: 'commit' }); await profileUp(second);
  const there = await facts(second);
  assert.equal(there.previousLandlordName, 'Morgan Whitfield', `${who}: the half step is on the profile in the second browser`);
  assert.deepEqual([there.fullName, there.jobTitle, there.employer], ['Dana Maria Reyes Ortiz', 'Head Nurse', 'Lakeside Clinic'], `${who}: with everything saved before it`);
  await second.getByText('Morgan Whitfield').first().waitFor({ timeout: 15000 });
  // Who can see your profile was opened in the first browser: done here too, on a device that never opened it.
  assert.equal(await second.locator('[data-menu-item="shares"]').getAttribute('data-state'), 'done', `${who}: the opened section is done on a second device`);
  assert.equal((await api(second, '/api/tenant/profile', null, 'GET')).body.sharesOpened, true);
  await shot(second, `second-browser-${who}`);
  assert.deepEqual(errors2, [], `${who}: no page error in the second browser`);
  await ctx2.close();
  // Leaving the setup in the first browser loses nothing either.
  await page.locator('[data-run-leave]').click();
  await page.locator('[data-tp-shell][data-setup="off"]').waitFor({ timeout: 15000 }); await page.waitForLoadState('networkidle', { timeout: 30000 });
  assert.equal((await facts(page)).previousLandlordName, 'Morgan Whitfield');
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── the typing race on the tenant's profile: each answer that can land while the tenant types ──
async function typingRace(browser, tag) {
  const n = tag === 'webkit' ? 1 : 2;
  const signedIn = async (who, query) => {
    const { token } = await fake(`/__fake/tenant?who=${who}&${query}`);
    const ctx = await context(browser, 1280, 900, false);
    await ctx.addCookies([{ name: 'rl_tenant', value: encodeURIComponent(token), url: BASE, httpOnly: true, sameSite: 'Lax' }]);
    return ctx;
  };
  const landed = (page) => page.locator('html[data-landed]').waitFor({ state: 'attached', timeout: 60000 });
  // The first run's quiet save, and the read of the profile that follows every save.
  for (const [i, src, method, what] of [[1, /\/api\/tenant\/profile$/, 'POST', 'the first run, its quiet save'], [2, /\/api\/tenant\/personal/, 'GET', 'the first run, the read after its save']]) {
    walkStep(`${tag}: the typing race, ${what}`);
    const ctx = await signedIn(`8${n}${i}`, 'facts=none'); const page = await ctx.newPage();
    const sel = '[data-run-screen="name"] [data-field="firstName"]';
    await page.goto('/my-application', { waitUntil: 'load', timeout: 120000 }); await page.locator(sel).waitFor({ timeout: 60000 });
    await landed(page); await page.waitForLoadState('networkidle', { timeout: 30000 });
    await holdNext(page, src, sel, method);
    await typeAtEnd(page, sel, 'Ana'); await heldNow(page); await typeAtEnd(page, sel, 'x');
    await keyKept(page, sel, 'Anax', `${tag}: ${what}`);
    await ctx.close();
  }
  // The card's Edit sheet while the vault loads, and a section's form while the shares load.
  for (const [i, src, open, sel, what] of [
    [3, /\/api\/tenant\/vault$/, '[data-card-edit]', '[data-name-job] [data-field="jobTitle"]', 'the card Edit sheet, the vault load'],
    [4, /\/api\/tenant\/shares$/, '[data-section-edit="employment"]', '[data-section-form] [data-field="jobTitle"]', 'a section form, the shares load'],
  ]) {
    walkStep(`${tag}: the typing race, ${what}`);
    const ctx = await signedIn(`8${n}${i}`, 'facts=full'); const page = await ctx.newPage();
    await holdOnOpen(page, src, sel, 'GET');
    await page.goto('/my-application', { waitUntil: 'load', timeout: 120000 }); await page.locator(open).waitFor({ timeout: 60000 });
    await landed(page); await heldNow(page);
    await page.locator(open).click(); await page.locator(sel).waitFor({ timeout: 15000 }); await page.waitForTimeout(450);
    const before = await page.locator(sel).inputValue();
    await typeAtEnd(page, sel, 'x');
    await keyKept(page, sel, `${before}x`, `${tag}: ${what}`);
    await ctx.close();
  }
  // The search for a listing agent: its answer lands in the next key.
  walkStep(`${tag}: the typing race, the search for a listing agent`);
  const ctx = await signedIn(`8${n}5`, 'facts=full&docs=1&share=new&agent=1&personal=1'); const page = await ctx.newPage();
  const box = '[data-agent-search]';
  await page.goto('/my-application', { waitUntil: 'load', timeout: 120000 }); await page.locator(box).waitFor({ state: 'attached', timeout: 60000 });
  await landed(page); await page.waitForLoadState('networkidle', { timeout: 30000 }); await page.locator(box).scrollIntoViewIfNeeded();
  await holdNext(page, /\/api\/tenant\/shares$/, box, 'POST');
  await typeAtEnd(page, box, 'Gu'); await heldNow(page); await typeAtEnd(page, box, 'a');
  await keyKept(page, box, 'Gua', `${tag}: the search for a listing agent`);
  await ctx.close();
}

async function walk(browserType, launch, tag) {
  await fake('/__fake/state?accounts=1'); // db/031-tenant-accounts.sql has run: tenants have accounts
  const browser = await browserType.launch(launch);
  try { for (const size of [[390, 844, true], [1280, 900, false]]) await walkOne(browser, tag, size); await typingRace(browser, tag); }
  finally { await browser.close(); }
}

test('the tenant profile\'s polish in WebKit', { timeout: 420000 }, async () => {
  requireWebkit(); // fails with the install line when the binary is missing, never skips
  await walk(pw.webkit, {}, 'webkit');
});
test('the tenant profile\'s polish in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
