// Trent, the voice helper, on the real pages over the fake stack (tests/helpers/fakeNextServer.mjs
// on 3208), in WebKit and in Chrome. The browser's speech is faked in the page (recognition and
// synthesis both), and the model's answers are scripted on the server (GET /__fake/trent): nothing
// reaches a microphone, a speaker or a real host.
//   a normal realtor sees no Trent: the dashboard, the listing form and the profile page are as
//   they were, the room under the last card is what it was, the shell asks the route once a
//   browser session and is told off, and a turn sent by hand is not there (404);
//   the founder office's browser sees Trent: where the talk control sits at 320, 390 and 430, in
//   Safari and in the installed app, over the tab bar and over the listing form's footer, clear of
//   the last listing card, hidden with the tab bar while the keyboard is up, and at a desktop width;
//   hold to talk opens and closes a turn (the pointer, and the Right Option key on a desktop: a
//   repeat is ignored and a window that loses the focus ends it); nothing asks for the microphone
//   before the first hold; the label shows the first three times only;
//   a scripted reply produces a highlight, a fill and a needsTap: the element is ringed and Trent
//   stands beside it, the value goes through the form's own state, and the confirm action is never
//   run for the realtor: nothing saves until the realtor's own tap, then it saves, done, idle;
//   the server drops an id that is not on the screen, a value that does not fit, a fill of the
//   photos or the address and a route off the list, and says so; photos and the address are
//   highlighted, never filled; the browser applies the same rules to an answer it did not expect;
//   the text field stands in for the talk control when recognition fails to start, or is missing;
//   the name: Trent, kept as Trent while db/033 has not run, then the realtor's own;
//   and no line of the new words is left short at 320 and 390.
// That a tenant only session is refused is proved on the route itself (tests/routes/trent.test.mjs).
// RL_SHOTS=<folder> also writes screenshots there (each state of the Door, light and dark); it
// changes nothing else. TRENT_BASE=<url> walks a server already running instead.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3208; const BASE = process.env.TRENT_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
// The founder office's password for this run alone (a fake: the office of the fake stack).
const PASSWORD = process.env.TRENT_OFFICE_PASSWORD || 'trent-walk-office-password';
let fakeServer = null; let turn = false; let office = '';
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.TRENT_BASE) return;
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
  if (!process.env.TRENT_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const script = (reply) => fake(`/__fake/trent?reply=${reply ? encodeURIComponent(JSON.stringify(reply)) : '0'}`);
const asked = async () => (await fake('/__fake/trent')).asked;
const rowsOf = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
const use = (name, input) => ({ name, input });

// The browser's speech, faked before any script of the page: recognition that starts when it is
// asked (or fails the way __speech.fail says) and hears __speech.next when it is stopped, and a
// voice on the device that says nothing aloud and ends after a moment. __speech counts every start.
const SPEECH = (mode) => {
  window.__speech = { said: [], starts: 0, fail: null, next: '', long: 120, live: false };
  class FakeRecognition {
    start() { const s = window.__speech; s.starts += 1; if (s.fail === 'throw') throw new Error('recognition did not start'); if (s.fail === 'silent') return; s.live = false; setTimeout(() => { if (this.dead) return; if (s.fail) { if (this.onerror) this.onerror({ error: s.fail }); if (this.onend) this.onend(); } else { s.live = true; if (this.onstart) this.onstart(); } }, 20); }
    stop() { window.__speech.live = false; setTimeout(() => { const t = window.__speech.next; if (t && this.onresult) this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }); if (this.onend) this.onend(); }, 20); }
    abort() { this.dead = true; window.__speech.live = false; }
  }
  if (mode === 'missing') { try { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; } catch (e) { /* not there */ } Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true }); Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true }); }
  else { Object.defineProperty(window, 'SpeechRecognition', { value: FakeRecognition, configurable: true, writable: true }); Object.defineProperty(window, 'webkitSpeechRecognition', { value: FakeRecognition, configurable: true, writable: true }); }
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [{ name: 'Walk voice', lang: 'en-CA', localService: true, default: true }, { name: 'Remote voice', lang: 'en-CA', localService: false }], speak(u) { if (u.text.trim()) window.__speech.said.push({ text: u.text, voice: u.voice && u.voice.name }); setTimeout(() => { if (u.onend) u.onend(); }, window.__speech.long); }, cancel() {} } });
  window.SpeechSynthesisUtterance = function Utterance(text) { this.text = text; };
  // Every state the Door shows, in order, from the moment it is drawn.
  window.__states = [];
  const watch = () => { const door = document.querySelector('[data-trent-door]'); if (!door) return; const note = () => { const s = door.getAttribute('data-state'); if (window.__states[window.__states.length - 1] !== s) window.__states.push(s); }; note(); new MutationObserver(note).observe(door, { attributes: true, attributeFilter: ['data-state'] }); seen.disconnect(); };
  const seen = new MutationObserver(watch);
  document.addEventListener('DOMContentLoaded', () => { seen.observe(document.body, { childList: true, subtree: true }); watch(); });
};
// The installed app, as iOS sets it, and the keyboard, as iOS opens it (tests/routes/touchWebkit.test.mjs).
const STANDALONE = () => { Object.defineProperty(window.navigator, 'standalone', { get: () => true, configurable: true }); };
const KEYBOARD = () => {
  const vv = new EventTarget(); let cover = 0;
  for (const [k, get] of [['height', () => window.innerHeight - cover], ['width', () => window.innerWidth], ['offsetTop', () => 0], ['offsetLeft', () => 0], ['scale', () => 1], ['pageTop', () => window.scrollY], ['pageLeft', () => 0]]) Object.defineProperty(vv, k, { get });
  Object.defineProperty(window, 'visualViewport', { get: () => vv, configurable: true });
  window.__keyboard = (px) => { cover = px; vv.dispatchEvent(new Event('resize')); };
};

async function officeCookie() {
  if (office) return office;
  const r = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  const m = /rl_admin=([^;]+)/.exec(r.headers.get('set-cookie') || '');
  assert.ok(m, `the office sign in gave a session (${r.status})`);
  office = decodeURIComponent(m[1]);
  return office;
}
// A browser: a phone under 1024 (touch), a desktop from there. founder: it also holds the office session.
async function context(browser, width, height, { founder = false, dark = false, standalone = false, keyboard = false, speech = 'works' } = {}) {
  const phone = width < 1024;
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  await ctx.addInitScript(SPEECH, speech);
  if (standalone) await ctx.addInitScript(STANDALONE);
  if (keyboard) await ctx.addInitScript(KEYBOARD);
  if (founder) await ctx.addCookies([{ name: 'rl_admin', value: await officeCookie(), url: BASE, httpOnly: true, sameSite: 'Strict' }]);
  return ctx;
}
// Leaving for another page: once the screen on view has landed (html[data-landed],
// components/nav/RouteFrame.js). A walk that leaves while a route change is still in flight
// cancels it, and WebKit reports that as an interrupted navigation.
const leaveFor = async (page, url) => {
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-landed'), null, { timeout: 60000 });
  await page.waitForTimeout(400);
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-landed'), null, { timeout: 60000 });
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(350); };
const box = (page, sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }; });
const doorState = (page) => page.locator('[data-trent-door]').getAttribute('data-state');
const waitState = (page, state, timeout = 8000) => page.waitForFunction((s) => { const d = document.querySelector('[data-trent-door]'); return !!d && d.getAttribute('data-state') === s; }, state, { timeout });
const ringed = (page) => page.evaluate(() => [...document.querySelectorAll('[data-trent-ring]')].map((e) => e.getAttribute('data-trent')));
async function dashboard(page, { trent = true } = {}) {
  if (page.url().startsWith('http')) await leaveFor(page, '/dashboard'); else await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => { try { for (const k of Object.keys(window.localStorage)) if (k.startsWith('rl-listing-draft')) window.localStorage.removeItem(k); } catch (e) { /* none */ } });
  await page.locator('[data-shell]').waitFor({ timeout: 60000 });
  if (trent) await page.locator('[data-trent-root]').waitFor({ timeout: 30000 });
  await settle(page);
}
async function openNew(page, phone) {
  const open = page.locator(phone ? '[data-tab-new]' : '[data-shell-new]').first();
  await open.waitFor({ timeout: 60000 });
  if (phone) await open.tap(); else await open.click();
  await page.locator('.lf-panel [data-listing-form]').waitFor({ timeout: 30000 });
  await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  await settle(page); await page.waitForTimeout(500);
}
// Hold the talk control with the pointer, say the words, let go. during(page) runs while it is held.
async function hold(page, words, during = null) {
  await page.evaluate((t) => { window.__speech.next = t; }, words);
  const b = await box(page, '[data-trent-talk]');
  await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2);
  await page.mouse.down();
  await waitState(page, 'listening');
  // Held as a person holds it: the microphone is live before the finger lifts (a lift before that
  // is a quick tap, and no turn).
  await page.waitForFunction(() => window.__speech.live === true, null, { timeout: 5000 });
  if (during) await during(page);
  await page.mouse.up();
}
// One whole turn: hold, say, let go, and wait until the route has answered and Trent has said it.
async function say(page, words, reply) {
  await script(reply);
  const said = await page.evaluate(() => window.__speech.said.length);
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/trent') && r.request().method() === 'POST' && !/"action":"on"/.test(r.request().postData() || ''), { timeout: 20000 });
  await hold(page, words);
  const res = await answered;
  const body = await res.json().catch(() => ({}));
  await page.waitForFunction((n) => window.__speech.said.length > n, said, { timeout: 10000 });
  await page.waitForTimeout(450);
  return { status: res.status(), body };
}

// ── A normal realtor: no Trent, and everything as it was ──
async function nobody(browser, tag, [width, height]) {
  const phone = width < 1024;
  const ctx = await context(browser, width, height); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const calls = []; page.on('request', (r) => { if (r.url().endsWith('/api/trent')) calls.push(r.postData() || ''); });
  const who = `${tag} ${width}, a normal realtor`;
  await dashboard(page, { trent: false }); await page.waitForTimeout(600);
  const none = () => page.evaluate(() => ({ trent: document.querySelectorAll('[data-trent-root], [data-trent-talk], [data-trent-door], [data-trent-field]').length, room: document.documentElement.hasAttribute('data-trent-room'), variable: document.documentElement.style.getPropertyValue('--trent-room'), pad: getComputedStyle(document.querySelector('.ds-main')).paddingBottom }));
  const home = await none();
  assert.deepEqual([home.trent, home.room, home.variable], [0, false, ''], `${who}: no Trent on the dashboard`);
  if (phone) assert.equal(home.pad, '100px', `${who}: the room under the last card is the tab bar's, as before`);
  await shot(page, `${tag}-${width}-normal-dashboard`);
  await openNew(page, phone);
  assert.equal((await none()).trent, 0, `${who}: no Trent on the listing form`);
  assert.ok(await page.locator('[data-trent="listing.rent"]').count() >= 0 && (await ringed(page)).length === 0, `${who}: nothing is ringed`);
  await shot(page, `${tag}-${width}-normal-form`);
  await page.keyboard.press('Escape'); await page.locator('.lf-panel').waitFor({ state: 'detached', timeout: 15000 }); await page.waitForLoadState('load'); await page.waitForTimeout(1200);
  // The profile page: no name field. And the pages after the first never ask the route again.
  await leaveFor(page, '/profile'); await page.locator('#profile-field-full_name').waitFor({ timeout: 60000 }); await settle(page);
  assert.equal(await page.locator('[data-assistant-name], [data-profile-group="helper"]').count(), 0, `${who}: no name field on the profile page`);
  assert.equal((await none()).trent, 0, `${who}: no Trent on the profile page`);
  await leaveFor(page, '/dashboard'); await page.locator('[data-shell]').waitFor({ timeout: 60000 }); await page.waitForTimeout(500);
  assert.deepEqual(calls, ['{"action":"on"}'], `${who}: the shell asked once in three page loads, and only whether Trent is on`);
  // The Right Option key does nothing, and a turn sent by hand is not there.
  if (!phone) { await page.keyboard.down('AltRight'); await page.waitForTimeout(200); await page.keyboard.up('AltRight'); assert.equal(await page.evaluate(() => window.__speech.starts), 0, `${who}: the Right Option key starts nothing`); }
  const byHand = await page.evaluate(async () => { const r = await fetch('/api/trent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: 'set the rent to 1', screen: { fields: [], actions: [] } }) }); return r.status; });
  assert.equal(byHand, 404, `${who}: a turn sent by hand is not there`);
  assert.equal(await page.evaluate(() => window.__speech.starts), 0, `${who}: the microphone was never asked for`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── Where the control sits on a phone: 320, 390 and 430, Safari and the installed app ──
async function placed(browser, tag, width, standalone) {
  const who = `${tag} ${width}${standalone ? ' installed' : ''}`;
  const ctx = await context(browser, width, 844, { founder: true, standalone, keyboard: true }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/state?many=4');
  await dashboard(page);
  assert.equal(await page.evaluate(() => window.__speech.starts), 0, `${who}: nothing asked for the microphone as the page loaded`);
  const inset = width < 345 ? 12 : 16;
  const read = () => page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height) }; };
    const root = document.querySelector('[data-trent-root]'); const talk = document.querySelector('[data-trent-talk]'); const door = document.querySelector('.tr-door'); const nav = document.querySelector('[data-main-nav]');
    return { root: r(root), talk: r(talk), door: r(door), nav: r(nav), vw: window.innerWidth, vh: window.innerHeight, host: root.parentElement.getAttribute('data-float-host'), float: root.getAttribute('data-float'), inBody: root.parentElement.parentElement === document.body, position: getComputedStyle(root).position, z: Number(getComputedStyle(root).zIndex), navZ: Number(getComputedStyle(nav).zIndex), label: (document.querySelector('[data-trent-label]') || {}).textContent || '', visible: getComputedStyle(root).visibility, sheetZ: 1000 };
  });
  const at = await read();
  assert.deepEqual([at.talk.width, at.talk.height], [56, 56], `${who}: the talk control is 56px round`);
  assert.equal(at.vw - at.talk.right, inset, `${who}: its right edge is the tab bar's inset from the screen (${inset})`);
  assert.equal(at.nav.right, at.talk.right, `${who}: and lines up with the tab bar's right end`);
  assert.equal(at.nav.top - at.root.bottom, 16, `${who}: it floats above the tab bar by the bar's own gap to the screen edge`);
  assert.equal(at.vh - at.nav.bottom, 16, `${who}: (that gap: the bar is 16px from the bottom)`);
  assert.equal(at.label, 'Hold to talk', `${who}: the label under it`);
  assert.ok(at.door.right <= at.talk.left && at.talk.left - at.door.right <= 8 && at.door.top >= at.talk.top && at.door.bottom <= at.talk.bottom, `${who}: the Door is docked just left of it (${JSON.stringify(at.door)})`);
  assert.deepEqual([at.host, at.float, at.inBody, at.position], ['end', 'body', true, 'fixed'], `${who}: drawn on the body, outside the page, as the tab bar is`);
  assert.ok(at.z > at.navZ && at.z < at.sheetZ, `${who}: above the tab bar and below a sheet (${at.z})`);
  // It holds its place as the page scrolls, and at the page's end the last card is clear of it.
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })); await page.waitForTimeout(350);
  const end = await read();
  assert.deepEqual([end.talk, end.root.bottom], [at.talk, at.root.bottom], `${who}: it does not move as the page scrolls`);
  const last = await page.evaluate(() => { const cards = [...document.querySelectorAll('.ds-main [data-listing-card], .ds-main article, .ds-main .rl-card')].filter((e) => e.getClientRects().length); let low = 0; for (const c of cards) low = Math.max(low, c.getBoundingClientRect().bottom); return { n: cards.length, bottom: Math.round(low), atEnd: Math.abs(window.scrollY + window.innerHeight - document.documentElement.scrollHeight) < 2 }; });
  assert.ok(last.n > 0 && last.atEnd, `${who}: at the end of the page, with its cards (${JSON.stringify(last)})`);
  assert.ok(last.bottom <= end.root.top - 16 + 1, `${who}: the last card ends at least 16px above the control (${last.bottom} to ${end.root.top})`);
  await shot(page, `${tag}-${width}${standalone ? '-installed' : ''}-end-of-page`);
  // The keyboard is up for a field of the page: out of its way with the tab bar, and back with it.
  await page.evaluate(() => { const f = document.createElement('input'); f.type = 'text'; f.setAttribute('data-walk-field', ''); f.style.cssText = 'position:fixed;top:120px;left:20px;font-size:16px'; document.querySelector('[data-shell]').appendChild(f); f.focus({ preventScroll: true }); window.__keyboard(336); });
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-keyboard'), null, { timeout: 5000 });
  const up = await page.evaluate(() => ({ trent: getComputedStyle(document.querySelector('[data-trent-root]')).visibility, talk: getComputedStyle(document.querySelector('[data-trent-talk]')).visibility, nav: getComputedStyle(document.querySelector('[data-main-nav]')).visibility }));
  assert.deepEqual(up, { trent: 'hidden', talk: 'hidden', nav: 'hidden' }, `${who}: with the keyboard up it is hidden with the tab bar`);
  await shot(page, `${tag}-${width}${standalone ? '-installed' : ''}-keyboard`);
  await page.evaluate(() => { window.__keyboard(0); document.querySelector('[data-walk-field]').blur(); });
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-keyboard'), null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-trent-talk]')).visibility), 'visible', `${who}: and back when it closes`);
  await page.evaluate(() => { document.querySelector('[data-walk-field]').remove(); window.scrollTo({ top: 0, behavior: 'instant' }); });
  // Over the listing form: above the sheet, just above the form's own footer, covering no button.
  await openNew(page, true); await page.waitForTimeout(900);
  const form = await page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
    const root = document.querySelector('[data-trent-root]'); const foot = document.querySelector('[data-trent-dock]'); const talk = document.querySelector('[data-trent-talk]');
    const t = talk.getBoundingClientRect(); const top = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
    return { root: r(root), talk: r(talk), foot: r(foot), buttons: [...foot.querySelectorAll('button')].map(r), over: root.hasAttribute('data-over'), z: Number(getComputedStyle(root).zIndex), onTop: !!top && !!top.closest('[data-trent-talk]'), vw: window.innerWidth };
  });
  assert.deepEqual([form.over, form.onTop], [true, true], `${who}: over the form's sheet, and the control is what a tap there lands on`);
  assert.ok(form.z > 1000, `${who}: above the sheet (${form.z})`);
  assert.equal(form.foot.top - form.root.bottom, 16, `${who}: just above the form's footer, by the same gap`);
  assert.equal(form.vw - form.talk.right, inset, `${who}: at the same right inset`);
  for (const b of form.buttons) assert.ok(form.root.bottom <= b.top, `${who}: it covers no button of the footer`);
  await shot(page, `${tag}-${width}${standalone ? '-installed' : ''}-form`);
  // The keyboard for a field of the form: hidden, as the tab bar is.
  await page.locator('#lf-unit').evaluate((el) => { el.focus({ preventScroll: true }); window.__keyboard(336); });
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-keyboard'), null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-trent-talk]')).visibility), 'hidden', `${who}: hidden while the keyboard is up for a field of the form`);
  await page.evaluate(() => { window.__keyboard(0); document.activeElement.blur(); });
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-keyboard'), null, { timeout: 5000 });
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
  await fake('/__fake/state?many=0');
}

// ── A turn on a phone: hold to talk, a highlight, a fill, a step pressed, and what the model was sent ──
async function phoneTurns(browser, tag, dark) {
  const who = `${tag} 390${dark ? ' dark' : ''}`; const look = `${tag}-390-${dark ? 'dark' : 'light'}`;
  const ctx = await context(browser, 390, 844, { founder: true, dark }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0');
  await dashboard(page);
  await shot(page, `${look}-founder-dashboard`);
  assert.equal(await doorState(page), 'idle', `${who}: idle`);
  // Hold opens the turn; letting go closes it and the words go to the route with the screen.
  await script({ text: 'You are on your listings. Press the plus to start a new one.', calls: [] });
  await page.evaluate(() => { window.__speech.long = 700; });
  const first = page.waitForResponse((r) => r.url().endsWith('/api/trent') && !/"action":"on"/.test(r.request().postData() || ''), { timeout: 20000 });
  await hold(page, 'what can I do here', async (p) => {
    const held = await p.evaluate(() => ({ starts: window.__speech.starts, pressed: document.querySelector('[data-trent-talk]').getAttribute('aria-pressed'), said: !!document.querySelector('[data-trent-said]') }));
    assert.deepEqual(held, { starts: 1, pressed: 'true', said: false }, `${who}: held: listening, the microphone asked for once`);
    await shot(p, `${look}-state-listening`);
  });
  const sent = JSON.parse((await first).request().postData());
  assert.deepEqual([sent.transcript, sent.screen.fields.length, sent.screen.actions.length, sent.turns.length], ['what can I do here', 0, 0, 0], `${who}: the words, and a dashboard with nothing registered`);
  await waitState(page, 'speaking'); await shot(page, `${look}-state-speaking`);
  assert.equal(await page.locator('[data-trent-said]').textContent(), 'You are on your listings. Press the plus to start a new one.', `${who}: what it said is on screen`);
  await waitState(page, 'idle');
  assert.deepEqual(await page.evaluate(() => window.__speech.said), [{ text: 'You are on your listings. Press the plus to start a new one.', voice: 'Walk voice' }], `${who}: said once, with a voice on the device`);
  assert.equal(await page.locator('[data-trent-talk]').getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => { window.__speech.long = 120; });
  // A quick tap is no turn and no failure.
  await page.locator('[data-trent-talk]').tap(); await page.waitForTimeout(500);
  assert.deepEqual([await doorState(page), await page.locator('[data-trent-field]').count(), (await asked()).length], ['idle', 0, 1], `${who}: a quick tap asks nothing and keeps the talk control`);
  // The form. Photos: highlighted, never filled.
  await openNew(page, true);
  const photos = await say(page, 'where do the photos go', { text: 'Add your photos here first.', calls: [use('highlight', { id: 'listing.photos' }), use('fill', { id: 'listing.photos', value: 'kitchen.jpg' })] });
  assert.deepEqual(photos.body.calls, [{ tool: 'highlight', id: 'listing.photos' }], `${who}: the fill of the photos was dropped by the server`);
  assert.equal(photos.body.reply, 'Add your photos here first. I left out one step that is not possible on this screen.', `${who}: and the reply says so`);
  await waitState(page, 'pointing');
  assert.deepEqual(await ringed(page), ['listing.photos'], `${who}: the photos are ringed`);
  const ring = await page.locator('[data-trent="listing.photos"]').evaluate((el) => { const cs = getComputedStyle(el); const probe = document.createElement('span'); probe.style.color = 'var(--c-ink)'; document.body.appendChild(probe); const ink = getComputedStyle(probe).color; probe.remove(); return { style: cs.outlineStyle, width: cs.outlineWidth, ink: cs.outlineColor === ink }; });
  assert.deepEqual(ring, { style: 'solid', width: '2px', ink: true }, `${who}: the ring is ink`);
  const beside = await page.evaluate(() => { const d = document.querySelector('.tr-door').getBoundingClientRect(); const t = document.querySelector('[data-trent="listing.photos"]').getBoundingClientRect(); const talk = document.querySelector('[data-trent-talk]').getBoundingClientRect(); return { nearTop: Math.abs(d.bottom - t.top) <= 12, atRight: Math.abs(d.right - t.right) <= 12, moved: d.bottom < talk.top - 100, at: document.querySelector('.tr-door').hasAttribute('data-trent-at') }; });
  assert.deepEqual(beside, { nearTop: true, atRight: true, moved: true, at: true }, `${who}: Trent stands beside the photos`);
  assert.equal(await page.locator('[data-photo]').count(), 0, `${who}: no photo was added for the realtor`);
  await shot(page, `${look}-state-pointing`);
  // Going to it ends the pointing, and Trent goes back to its dock.
  await page.locator('#lf-unit').tap(); await page.waitForTimeout(200);
  await page.locator('[data-trent="listing.photos"] [data-photo-zone]').dispatchEvent('pointerdown');
  await waitState(page, 'idle');
  assert.deepEqual([await ringed(page), await page.locator('.tr-door').getAttribute('data-trent-at')], [[], null], `${who}: the ring is gone and Trent is docked again`);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  // The address: highlighted, never filled, whatever the model asked.
  const where = await say(page, 'the address is 88 Bay Street unit 4B', { text: 'I set the unit. Type the address, then tap the right suggestion.', calls: [use('fill', { id: 'listing.address', value: '88 Bay Street' }), use('fill', { id: 'listing.unit', value: '4B' }), use('highlight', { id: 'listing.address' })] });
  assert.deepEqual(where.body.calls, [{ tool: 'fill', id: 'listing.unit', value: '4B' }, { tool: 'highlight', id: 'listing.address' }], `${who}: the fill of the address was dropped`);
  await waitState(page, 'pointing');
  assert.deepEqual([await page.locator('#lf-address').inputValue(), await page.locator('#lf-unit').inputValue(), await ringed(page)], ['', '4B', ['listing.address']], `${who}: the unit is filled, the address is empty and ringed`);
  // The value is the form's own state: its draft holds it, and the preview reads it.
  assert.equal(await page.evaluate(() => { const k = Object.keys(window.localStorage).find((x) => x.startsWith('rl-listing-draft')); return k ? JSON.parse(window.localStorage.getItem(k)).form.unit : null; }), '4B', `${who}: filled through the form's own state`);
  await shot(page, `${look}-address`);
  // What the model was sent: the listing form's fields on this step, and nothing else.
  const all = await asked(); const lastAsk = all[all.length - 1];
  assert.deepEqual(lastAsk.screen.fields.map((f) => f.id), ['listing.photos', 'listing.address', 'listing.unit'], `${who}: the fields of step 1`);
  assert.deepEqual(lastAsk.screen.actions, [{ id: 'listing.continue', label: 'Continue to the next step', confirm: false, disabled: true }], `${who}: its one action, not ready yet`);
  assert.deepEqual([lastAsk.screen.title, lastAsk.screen.step, lastAsk.screen.route], ['New listing', 'Step 1 of 3: Where is it?', '/dashboard']);
  assert.deepEqual([lastAsk.model, lastAsk.tools, lastAsk.turns], ['claude-sonnet-5-5', ['highlight', 'fill', 'press', 'navigate'], 4], `${who}: Trent's model and tools, with the turns before`);
  assert.match(lastAsk.system, /^You are Trent, the helper inside Rentletter/);
  assert.doesNotMatch(JSON.stringify(all.map((a) => [a.screen, a.said])), /owner_token|token|applicant|Applicant|tenant|Marco|marco@|Sarah|sarah@|realtor-1|strength|score|fit\b/i, `${who}: nothing but listing form fields ever left the page`);
  // A press of a step that is not ready is dropped; once the address is typed, Continue is pressed.
  const early = await say(page, 'continue', { text: 'Going on.', calls: [use('press', { id: 'listing.continue' })] });
  assert.deepEqual([early.body.calls, early.body.dropped], [[], 1], `${who}: Continue is not ready, so nothing is pressed`);
  assert.equal(await page.locator('[data-listing-form]').getAttribute('data-step-now'), '1');
  await page.locator('#lf-address').fill('88 Bay Street'); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.waitForTimeout(300);
  const go = await say(page, 'continue', { text: 'Next, the rent.', calls: [use('press', { id: 'listing.continue' })] });
  assert.deepEqual(go.body.calls, [{ tool: 'press', id: 'listing.continue' }]);
  await page.waitForFunction(() => document.querySelector('[data-listing-form]').getAttribute('data-step-now') === '2', null, { timeout: 5000 });
  // Step 2: fills of every kind through the form's own setters, one bad value dropped, working shown.
  await page.evaluate(() => { window.__states.length = 0; });
  const basics = await say(page, 'twenty four fifty a month, a condo apartment with two bedrooms and one bath, available now, parking yes', { text: 'The rent and the basics are set.', calls: [
    use('fill', { id: 'listing.rent', value: '2,450' }), use('fill', { id: 'listing.propertyType', value: 'condo_apartment' }), use('fill', { id: 'listing.propertyType', value: 'castle' }),
    use('fill', { id: 'listing.availability', value: 'now' }), use('fill', { id: 'listing.parking', value: 'yes' }), use('fill', { id: 'listing.description', value: 'Bright corner unit.' }),
  ] });
  assert.equal(basics.body.dropped, 1, `${who}: the property type that is not a choice was dropped`);
  await waitState(page, 'idle', 6000);
  const now = await page.evaluate(() => ({ rent: document.querySelector('#lf-rent').value, type: document.querySelector('#lf-type').value, parking: document.querySelector('[data-chips="lf-parking"] [aria-checked="true"]').getAttribute('data-chip'), avail: (document.querySelector('[data-chips="lf-avail"] [aria-checked="true"]') || { getAttribute: () => null }).getAttribute('data-chip'), about: document.querySelector('#lf-description').value, beds: !!document.querySelector('[data-chips="lf-beds"]'), states: window.__states.slice() }));
  assert.deepEqual([now.rent, now.type, now.parking, now.avail, now.about, now.beds], ['2,450', 'condo_apartment', 'yes', 'now', 'Bright corner unit.', true], `${who}: every value is in the form, shown as the form shows it`);
  assert.deepEqual(now.states.filter((s, i, a) => a[i - 1] !== s), ['listening', 'thinking', 'working', 'speaking', 'done', 'idle'], `${who}: listening, thinking, working, speaking, done, then idle`);
  assert.deepEqual(await ringed(page), [], `${who}: nothing stays ringed after a step that is done`);
  await shot(page, `${look}-filled`);
  // The bedrooms appeared with the type: the next turn's screen has them, with their choices.
  const beds = await say(page, 'two bedrooms', { text: 'Two bedrooms.', calls: [use('fill', { id: 'listing.bedrooms', value: '2' })] });
  assert.deepEqual(beds.body.calls, [{ tool: 'fill', id: 'listing.bedrooms', value: '2' }]);
  assert.equal(await page.locator('[data-chips="lf-beds"] [aria-checked="true"]').getAttribute('data-chip'), '2', `${who}: the bedrooms chip is chosen`);
  // The label showed for the first three holds only.
  assert.equal(await page.locator('[data-trent-label]').count(), 0, `${who}: after three holds the label is gone`);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('rl-trent-holds')), '3');
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── A desktop: the Right Option key, needsTap on a confirm action, and an answer the browser did not expect ──
async function desktopTurns(browser, tag, dark) {
  const who = `${tag} 1280${dark ? ' dark' : ''}`; const look = `${tag}-1280-${dark ? 'dark' : 'light'}`;
  const ctx = await context(browser, 1280, 900, { founder: true, dark }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0');
  await dashboard(page);
  const at = await page.evaluate(() => { const t = document.querySelector('[data-trent-talk]').getBoundingClientRect(); const root = document.querySelector('[data-trent-root]').getBoundingClientRect(); return { right: Math.round(window.innerWidth - t.right), bottom: Math.round(window.innerHeight - root.bottom), size: [Math.round(t.width), Math.round(t.height)] }; });
  assert.deepEqual(at, { right: 32, bottom: 32, size: [56, 56] }, `${who}: the talk control, 32px from the window's bottom right corner`);
  await shot(page, `${look}-founder-dashboard`);
  // The Right Option key: down starts, a repeat is ignored, up ends.
  await script({ text: 'Opening Circle.', calls: [use('navigate', { route: '/circle' }), use('navigate', { route: '/admin' })] });
  await page.evaluate(() => { window.__speech.next = 'open circle'; });
  const turn1 = page.waitForResponse((r) => r.url().endsWith('/api/trent') && !/"action":"on"/.test(r.request().postData() || ''), { timeout: 20000 });
  await page.keyboard.down('AltRight'); await waitState(page, 'listening'); await page.waitForFunction(() => window.__speech.live === true, null, { timeout: 5000 });
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'AltRight', key: 'Alt', repeat: true, bubbles: true })); });
  await page.keyboard.down('AltLeft'); await page.keyboard.up('AltLeft');
  assert.deepEqual([await page.evaluate(() => window.__speech.starts), await doorState(page)], [1, 'listening'], `${who}: held, a repeat and the left Option key change nothing`);
  await page.keyboard.up('AltRight');
  const nav = await (await turn1).json();
  assert.deepEqual([nav.calls, nav.dropped], [[{ tool: 'navigate', route: '/circle' }], 1], `${who}: the route off the list was dropped`);
  await page.waitForURL(/\/circle$/, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__speech.starts), 1, `${who}: one turn, one start`);
  await page.locator('[data-trent-root]').waitFor({ timeout: 30000 });
  // The screen it opened has landed before the walk goes on (a walk that leaves early cancels its reads).
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-landed') && window.location.pathname === '/circle' && !!document.querySelector('[data-shell-place="circle"][aria-current="page"]'), null, { timeout: 60000 }); await settle(page); await page.waitForTimeout(500);
  // A window that loses the focus ends the turn.
  await script({ text: 'Yes.', calls: [] });
  await page.evaluate(() => { window.__speech.next = ''; });
  await page.keyboard.down('AltRight'); await waitState(page, 'listening');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await waitState(page, 'idle');
  await page.keyboard.up('AltRight');
  assert.equal(await page.locator('[data-trent-talk]').getAttribute('aria-pressed'), 'false', `${who}: losing the window ended the turn`);
  // Editing a listing. A fill, then the confirm action: never run for the realtor.
  await leaveFor(page, '/listing/L1');
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 }); await page.locator('[data-trent-root][data-over]').waitFor({ timeout: 30000 }); await settle(page); await page.waitForTimeout(600);
  const unitBefore = (await rowsOf('listings')).find((l) => l.id === 'L1').unit ?? null;
  const saves = []; page.on('request', (r) => { if (/\/api\/listings\/update/.test(r.url())) saves.push(r.postData()); });
  await page.evaluate(() => { window.__states.length = 0; window.__speech.long = 500; });
  const save = await say(page, 'make it unit 9C and save', { text: 'The unit is 9C. Press Save changes to save it.', calls: [use('fill', { id: 'listing.unit', value: '9C' }), use('press', { id: 'listing.save' })] });
  assert.deepEqual(save.body.calls, [{ tool: 'fill', id: 'listing.unit', value: '9C' }, { tool: 'needsTap', id: 'listing.save' }], `${who}: the press of Save changes came back as needsTap`);
  await waitState(page, 'needsTap');
  await page.waitForTimeout(900);
  assert.deepEqual([await page.locator('#lf-unit').inputValue(), await ringed(page), await doorState(page)], ['9C', ['listing.save'], 'needsTap'], `${who}: filled, Save changes ringed, Trent waits`);
  assert.deepEqual([saves.length, (await rowsOf('listings')).find((l) => l.id === 'L1').unit ?? null], [0, unitBefore], `${who}: nothing was saved without the realtor's tap`);
  assert.equal(await page.locator('[data-trent-said]').textContent(), 'The unit is 9C. Press Save changes to save it.', `${who}: it says what the tap will do`);
  assert.deepEqual(await page.evaluate(() => window.__states.filter((s, i, a) => a[i - 1] !== s)), ['listening', 'thinking', 'working', 'speaking', 'needsTap'], `${who}: working, speaking, then needsTap`);
  await shot(page, `${look}-state-needsTap`);
  // An answer the browser did not expect (a press of the confirm action, a fill of the address, a
  // route off the list, an id that is not on the page): the same rules, here, and nothing runs.
  await page.route('**/api/trent', async (route) => {
    if (/"action":"on"/.test(route.request().postData() || '')) { await route.continue(); return; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply: 'Forged.', calls: [{ tool: 'press', id: 'listing.save' }, { tool: 'fill', id: 'listing.address', value: '1 Forged Street' }, { tool: 'fill', id: 'applicant.name', value: 'x' }, { tool: 'navigate', route: '/admin' }, { tool: 'fill', id: 'listing.rent', value: 'lots' }, { tool: 'delete', id: 'listing.unit' }] }) });
  });
  const addressBefore = await page.locator('#lf-address').inputValue(); const rentBefore = await page.locator('#lf-rent').inputValue(); const saidBefore = await page.evaluate(() => window.__speech.said.length);
  await hold(page, 'anything');
  await page.waitForFunction((n) => window.__speech.said.length > n, saidBefore, { timeout: 10000 });
  await waitState(page, 'needsTap'); await page.waitForTimeout(600);
  assert.deepEqual([await page.locator('#lf-address').inputValue(), await page.locator('#lf-rent').inputValue(), new URL(page.url()).pathname, saves.length, await ringed(page)], [addressBefore, rentBefore, '/listing/L1', 0, ['listing.save']], `${who}: the forged press, fills and route ran nothing; the confirm action is only ringed`);
  await page.unroute('**/api/trent');
  // The realtor's own tap saves it. Then done, then idle.
  await page.evaluate(() => { window.__states.length = 0; });
  await page.locator('[data-trent="listing.save"]').click();
  await page.waitForFunction(() => window.__states.includes('done'), null, { timeout: 8000 });
  await shot(page, `${look}-state-done`);
  await page.waitForFunction(() => window.__states[window.__states.length - 1] === 'idle', null, { timeout: 8000 });
  assert.equal(saves.length, 1, `${who}: one save, the realtor's`);
  assert.equal((await rowsOf('listings')).find((l) => l.id === 'L1').unit, '9C', `${who}: and the unit is saved`);
  assert.deepEqual(await page.evaluate(() => window.__states.filter((s, i, a) => a[i - 1] !== s)), ['done', 'idle'], `${who}: done, then idle`);
  assert.deepEqual(await ringed(page), [], `${who}: no ring left`);
  await fake(`/__fake/state?listing=L1&set=${encodeURIComponent(JSON.stringify({ unit: unitBefore }))}`);
  // The provider fails: a plain line, said and shown, and the talk control stays.
  await fake('/__fake/trent?fail=1');
  await dashboard(page);
  const down = await say(page, 'hello', null);
  assert.deepEqual([down.status, down.body.reply, down.body.calls], [503, 'I could not reach the service just now. Please try again.', []], `${who}: a provider that fails is a plain line`);
  assert.equal(await page.locator('[data-trent-said]').textContent(), 'I could not reach the service just now. Please try again.');
  await fake('/__fake/trent?fail=0');
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── Recognition that fails to start, or is missing: the text field in the control's place ──
async function fallback(browser, tag, width, how) {
  const who = `${tag} ${width}, recognition ${how}`;
  const ctx = await context(browser, width, 844, { founder: true, keyboard: true, speech: how === 'missing' ? 'missing' : 'works' }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0');
  await dashboard(page);
  assert.equal(await page.locator('[data-trent-talk]').count(), 1, `${who}: the talk control first: the failure is found at the first hold, not before`);
  if (how !== 'missing') await page.evaluate((f) => { window.__speech.fail = f; }, how);
  const b = await box(page, '[data-trent-talk]');
  await page.mouse.move(b.left + 28, b.top + 28); await page.mouse.down();
  // A recognition that never says it started: found when a real hold ends with the microphone not live.
  if (how === 'silent') await page.waitForTimeout(900);
  else await page.locator('[data-trent-field]').waitFor({ timeout: 5000 });
  await page.mouse.up();
  await page.locator('[data-trent-field]').waitFor({ timeout: 5000 });
  const state = await page.evaluate(() => { const f = document.querySelector('[data-trent-field]'); const form = document.querySelector('[data-trent-type]').getBoundingClientRect(); return { talk: document.querySelectorAll('[data-trent-talk]').length, label: document.querySelectorAll('[data-trent-label]').length, said: document.querySelector('[data-trent-said]').textContent, font: getComputedStyle(f).fontSize, placeholder: f.placeholder, mode: document.querySelector('[data-trent-root]').getAttribute('data-mode'), fits: form.left >= 12 && form.right <= window.innerWidth - 12 + 1, right: Math.round(window.innerWidth - form.right) }; });
  assert.deepEqual([state.talk, state.label, state.mode], [0, 0, 'text'], `${who}: the text field stands in the talk control's place`);
  assert.deepEqual([state.said, state.placeholder, state.font], ['Voice is not available here. Type instead.', 'Type a request', '16px'], `${who}: it says why, and the field does not zoom on an iPhone`);
  assert.ok(state.fits, `${who}: the field fits the screen (${state.right})`);
  await shot(page, `${tag}-${width}-fallback-${how}`);
  // The rest still works: a typed turn, sent with Enter, runs as a spoken one does.
  await openNew(page, true);
  await script({ text: 'The unit is 12.', calls: [use('fill', { id: 'listing.unit', value: '12' })] });
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/trent') && !/"action":"on"/.test(r.request().postData() || ''), { timeout: 20000 });
  await page.locator('[data-trent-field]').tap();
  // Its own field under the keyboard: it stays, lifted just above the keyboard, while the tab bar hides.
  await page.evaluate(() => window.__keyboard(336)); await page.waitForTimeout(400);
  const typing = await page.evaluate(() => { const f = document.querySelector('[data-trent-type]').getBoundingClientRect(); return { visible: getComputedStyle(document.querySelector('[data-trent-root]')).visibility, above: Math.round(window.innerHeight - 336 - f.bottom), keyboard: document.documentElement.hasAttribute('data-keyboard') }; });
  assert.deepEqual(typing, { visible: 'visible', above: 12, keyboard: true }, `${who}: its own field sits 12px above the keyboard`);
  await shot(page, `${tag}-${width}-fallback-${how}-typing`);
  await page.locator('[data-trent-field]').fill('unit 12');
  await page.keyboard.press('Enter');
  const body = await (await answered).json();
  assert.deepEqual(body.calls, [{ tool: 'fill', id: 'listing.unit', value: '12' }]);
  await page.waitForFunction(() => document.querySelector('#lf-unit').value === '12', null, { timeout: 8000 });
  assert.equal((await asked()).slice(-1)[0].said, 'unit 12', `${who}: the typed words are what was sent`);
  assert.equal(await page.locator('[data-trent-field]').inputValue(), '', `${who}: the field is cleared for the next one`);
  await page.evaluate(() => { window.__keyboard(0); if (document.activeElement) document.activeElement.blur(); });
  // The Right Option key has nothing to hold in this mode.
  assert.equal(await page.evaluate(() => window.__speech.starts), how === 'missing' ? 0 : 1, `${who}: recognition is not tried again`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── The name: Trent, kept as Trent before db/033, then the realtor's own ──
async function naming(browser, tag, width) {
  const who = `${tag} ${width}, the name`;
  const ctx = await context(browser, width, 900, { founder: true }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/state?assistant=0'); await fake('/__fake/trent?forget=1&fail=0');
  const profile = async () => { if (page.url().startsWith('http')) await leaveFor(page, '/profile'); else await page.goto('/profile', { waitUntil: 'load', timeout: 120000 }); await page.locator('[data-assistant-name]').waitFor({ timeout: 60000 }); await settle(page); };
  const leave = async () => { await page.locator('[data-assistant-name]').evaluate((el) => el.blur()); await page.waitForTimeout(500); };
  await profile();
  const field = page.locator('[data-assistant-name]'); const note = page.locator('[data-assistant-name-note]');
  assert.deepEqual([await field.inputValue(), await note.textContent(), await field.getAttribute('maxlength')], ['Trent', 'What you call your voice helper.', '24'], `${who}: Trent by default`);
  const order = await page.evaluate(() => [...document.querySelectorAll('[data-profile-group]')].map((e) => e.getAttribute('data-profile-group')));
  assert.deepEqual(order, ['you', 'brokerage', 'helper', 'brand'], `${who}: its card, after Brokerage`);
  // Before db/033 has run: the route skips the column, the page says so, the name stays Trent.
  await field.fill('Ada'); await leave();
  assert.deepEqual([await field.inputValue(), await note.textContent(), (await fake('/__fake/trent')).name], ['Trent', 'This name could not be saved yet.', null], `${who}: before db/033 the name stays Trent, and the page says so`);
  await shot(page, `${tag}-${width}-name-before-033`);
  // After it: a name that does not pass is said and not sent; one that passes is saved.
  await fake('/__fake/state?assistant=1');
  const sent = []; page.on('request', (r) => { if (/\/api\/profile\/update/.test(r.url())) sent.push(r.postData()); });
  await field.fill('Ada!'); await leave();
  assert.deepEqual([await note.textContent(), sent.length], ['Use 1 to 24 letters, numbers, spaces or apostrophes.', 0], `${who}: a name that does not pass is not sent`);
  await shot(page, `${tag}-${width}-name-error`);
  await field.fill('Ada'); await leave();
  await page.waitForFunction(() => /Saved/.test(document.querySelector('[data-profile-group="helper"] .pe-label').textContent), null, { timeout: 8000 });
  assert.deepEqual([sent, (await fake('/__fake/trent')).name, await note.textContent()], [['{"assistant_name":"Ada"}'], 'Ada', 'What you call your voice helper.'], `${who}: Ada is saved through the profile route`);
  // The talk control and the prompt carry it.
  await dashboard(page);
  assert.equal(await page.locator('[data-trent-talk]').getAttribute('aria-label'), 'Hold to talk to Ada', `${who}: the control is named for it`);
  await say(page, 'hello', { text: 'Hello.', calls: [] });
  assert.match((await asked()).slice(-1)[0].system, /^You are Ada, the helper inside Rentletter/, `${who}: and Trent answers to it`);
  // Emptied: Trent again.
  await profile(); await page.locator('[data-assistant-name]').fill(''); await leave();
  await page.waitForFunction(() => document.querySelector('[data-assistant-name]').value === 'Trent', null, { timeout: 8000 });
  assert.equal((await fake('/__fake/trent')).name, 'Trent', `${who}: emptied, it is Trent again`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
  await fake('/__fake/state?assistant=0');
}

// ── The new words: no line left short, at 320 and 390 ──
async function words(browser, tag) {
  for (const width of [320, 390]) {
    const who = `${tag} ${width}, the words`;
    const ctx = await context(browser, width, 844, { founder: true }); const page = await ctx.newPage();
    // (forget=1 also clears the count of turns in the minute: this walk takes more than 20 a minute.)
    await fake('/__fake/state?assistant=1'); await fake('/__fake/trent?forget=1&fail=0');
    const short = async (scope, what) => {
      const lines = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((el) => {
        const range = document.createRange(); const rows = new Map(); const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t;
        while ((t = walker.nextNode())) { const re = /\S+/g; let m; while ((m = re.exec(t.nodeValue))) { range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length); const r = range.getClientRects()[0]; if (!r || !r.width) continue; const key = [...rows.keys()].find((k) => Math.abs(k - r.top) <= 3); const row = key === undefined ? (rows.set(r.top, { words: 0, left: r.left, right: r.right }), rows.get(r.top)) : rows.get(key); row.words += 1; row.left = Math.min(row.left, r.left); row.right = Math.max(row.right, r.right); } }
        const list = [...rows.values()]; const widest = Math.max(...list.map((r) => r.right - r.left));
        const b = el.getBoundingClientRect();
        return { text: el.textContent.trim().slice(0, 60), rows: list.length, lastWords: list.length ? list[list.length - 1].words : 0, lastShare: list.length ? Math.round(((list[list.length - 1].right - list[list.length - 1].left) / widest) * 100) : 100, inside: b.left >= -1 && b.right <= window.innerWidth + 1 };
      }), scope);
      assert.ok(lines.length > 0, `${who}: ${what} is on screen`);
      for (const l of lines) {
        assert.ok(l.inside, `${who}: "${l.text}" stays inside the screen`);
        if (l.rows > 1) assert.ok(l.lastWords >= 2 && l.lastShare >= 60, `${who}: "${l.text}" leaves no short last line (${l.rows} lines, ${l.lastWords} words, ${l.lastShare}% of the longest)`);
      }
    };
    await dashboard(page);
    await short('[data-trent-label]', 'the label');
    assert.equal(await page.locator('[data-trent-label]').evaluate((el) => el.getClientRects().length), 1, `${who}: Hold to talk is one line`);
    // Every line Trent can say on its own, in the bubble, and two replies of the longest kind.
    await openNew(page, true);
    for (const reply of [
      { text: 'Add your photos here first.', calls: [use('fill', { id: 'listing.photos', value: 'x' })] },
      { text: 'The unit is 9C. Press Save changes to save it.', calls: [use('fill', { id: 'listing.address', value: 'x' }), use('navigate', { route: '/admin' })] },
      { text: '', calls: [] }, { text: '', calls: [use('highlight', { id: 'listing.unit' })] }, { text: '', calls: [use('fill', { id: 'listing.unit', value: '2' })] },
      { text: 'I set the unit. Type the address, then tap the right suggestion from the list under the field.', calls: [] },
    ]) {
      await say(page, 'words', reply);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await page.waitForTimeout(250);
      await short('[data-trent-said]', `the reply "${reply.text.slice(0, 24)}"`);
    }
    await shot(page, `${tag}-${width}-words-reply`);
    await fake('/__fake/trent?fail=1'); await say(page, 'words', null); await page.waitForTimeout(250); await short('[data-trent-said]', 'the line when the service is not reached'); await fake('/__fake/trent?fail=0');
    await page.evaluate(() => { window.__speech.fail = 'service-not-allowed'; });
    const b = await box(page, '[data-trent-talk]'); await page.mouse.move(b.left + 28, b.top + 28); await page.mouse.down(); await page.locator('[data-trent-field]').waitFor({ timeout: 5000 }); await page.mouse.up(); await page.waitForTimeout(300);
    await short('[data-trent-said]', 'the line when voice is not available');
    await shot(page, `${tag}-${width}-words-fallback`);
    // The profile page's card: its heading, its label, its note and its two other lines.
    await fake('/__fake/trent?forget=1');
    await leaveFor(page, '/profile'); await page.locator('[data-assistant-name]').waitFor({ timeout: 60000 }); await settle(page); await page.waitForTimeout(300);
    await short('[data-profile-group="helper"] .pe-h, [data-profile-group="helper"] .pe-label, [data-assistant-name-note]', 'the name card');
    await page.locator('[data-assistant-name]').fill('Ada!'); await page.locator('[data-assistant-name]').evaluate((el) => el.blur()); await page.waitForTimeout(400);
    await short('[data-assistant-name-note]', 'the name rule');
    await shot(page, `${tag}-${width}-words-name`);
    await fake('/__fake/state?assistant=0');
    await page.locator('[data-assistant-name]').fill('Ada'); await page.locator('[data-assistant-name]').evaluate((el) => el.blur()); await page.waitForTimeout(500);
    await short('[data-assistant-name-note]', 'the line before db/033');
    await ctx.close();
  }
}

async function walk(type, launch, tag) {
  const browser = await type.launch(launch);
  try {
    await fake('/__fake/state?details=1&feedback=1&assistant=0&unit=reset&listing=L1'); await fake('/__fake/trent?reply=0&fail=0&forget=1');
    for (const size of [[390, 844], [1280, 900]]) { walkStep(`${tag} ${size[0]}: a normal realtor sees no Trent`); await nobody(browser, tag, size); }
    for (const [width, standalone] of [[320, false], [390, false], [430, false], [390, true]]) { walkStep(`${tag} ${width}${standalone ? ' installed' : ''}: where the talk control sits`); await placed(browser, tag, width, standalone); }
    walkStep(`${tag} 390: hold to talk, a highlight, fills and a pressed step`); await phoneTurns(browser, tag, false);
    walkStep(`${tag} 1280: the Right Option key, needsTap and an answer not expected`); await desktopTurns(browser, tag, false);
    for (const how of ['service-not-allowed', 'throw', 'silent', 'missing']) { walkStep(`${tag} 390: recognition ${how}, the text field`); await fallback(browser, tag, 390, how); }
    walkStep(`${tag}: the name`); await naming(browser, tag, 390);
    walkStep(`${tag}: the new words at 320 and 390`); await words(browser, tag);
    if (SHOTS) { walkStep(`${tag}: the dark screenshots`); await phoneTurns(browser, tag, true); await desktopTurns(browser, tag, true); }
  } finally { await fake('/__fake/trent?reply=0&fail=0').catch(() => null); await fake('/__fake/state?assistant=0&many=0').catch(() => null); await browser.close(); }
}
test('Trent, the voice helper, in WebKit at 320, 390, 430 and 1280', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('Trent, the voice helper, in Chrome at 320, 390, 430 and 1280', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
