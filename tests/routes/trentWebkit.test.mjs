// Trent, the voice helper, on the real pages over the fake stack (tests/helpers/fakeNextServer.mjs
// on 3208), in WebKit and in Chrome. The microphone, the recorder, the browser's own recognition
// and its voices are faked in the page; the model's answers and Google's speech services are
// scripted on the server (GET /__fake/trent, tests/helpers/fakeVoice.mjs): nothing reaches a
// microphone, a speaker or a real host. The recording the fake recorder gives is a real WAV named
// as the browser's own kind (MP4 on an iPhone), so the page's own decoder makes the 16 kHz WAV.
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
//   the ears, in order: our server (in the installed app too, which has no recognition of its own),
//   then the browser's own recognition once our server could not hear, then the text field; the
//   sound is in no storage of the page and nothing of it is kept on the server; the reply is said
//   after a press that woke the voice;
//   the text field stands in for the talk control when recognition fails to start, or is missing;
//   the dashboard is known: its four tiles, its listing cards and New listing, with no applicant,
//   document or Fit data; asked to make a listing there, Trent opens the form and carries on in it;
//   the bubble: above the control, 300px at most, never over what is ringed nor over Trent beside
//   it, put away by a tap, gone four seconds after the voice;
//   every failure has its own line, shown and said: the microphone refused, nothing heard, no
//   connection, too many, and anything else;
//   a screen reader reaches a talk button inside the listing form's sheet;
//   the character's small moments: a nod, eyes that follow, a look around after 20 seconds, sleepy
//   after two minutes and a start on a touch, a hop on done, a blink that keeps no beat, and none
//   of them under reduced motion;
//   the name: Trent, kept as Trent while db/033 has not run, then the realtor's own, and with an
//   accent once db/034 has run;
//   and no line of the new words is left short at 320 and 390.
// That a tenant only session is refused is proved on the route itself (tests/routes/trent.test.mjs).
// RL_SHOTS=<folder> also writes screenshots there (each state of the Door, light and dark, and each
// small moment frame by frame); it changes nothing else. TRENT_BASE=<url> walks a server already running instead.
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
// What the next recording is heard as by our server ('' : silence).
const hear = (words) => fake(`/__fake/trent?heard=${words ? encodeURIComponent(words) : '0'}`);
const L = { mic: "I can't use the microphone. Allow it for Rentletter in your settings, then hold again.", nothing: "I didn't hear anything. Hold the button while you speak.", offline: "There's no connection right now. Check it and try again.", other: "I couldn't get that. Try again.", type: 'Voice is not available here. Type instead.', limit: 'Give me a moment. I can take more in about a minute.', skipped: "I skipped one step I can't do here." };
const rowsOf = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
const use = (name, input) => ({ name, input });

// The browser's speech, faked before any script of the page: a microphone and a recorder (media
// 'ok'; __speech.mic 'denied' refuses it; media 'none': a browser that cannot record), recognition
// that starts when it is asked (or fails the way __speech.fail says) and hears __speech.next when
// it is stopped, and a voice on the device that says nothing aloud and ends after a moment.
// __speech counts every ask for the microphone (asks), every recording (records), every release
// of the microphone (released) and every start of the recognition (starts).
const SPEECH = (mode) => {
  window.__speech = { said: [], starts: 0, fail: null, next: '', long: 120, live: false, mic: 'ok', asks: 0, records: 0, released: 0, voiced: [], kind: /iPhone/.test(window.navigator.userAgent) ? 'audio/mp4' : 'audio/webm' };
  // A tenth of a second of a 440 Hz tone, 8 kHz mono 16 bit, as a WAV: sound a browser can decode.
  const tone = () => {
    const n = 800; const b = new DataView(new ArrayBuffer(44 + n * 2)); const put = (at, t) => { for (let i = 0; i < t.length; i++) b.setUint8(at + i, t.charCodeAt(i)); };
    put(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 16000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); put(36, 'data'); b.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round(Math.sin((i / 8000) * 2 * Math.PI * 440) * 12000), true);
    return b.buffer;
  };
  if (mode.media === 'none') {
    Object.defineProperty(window.navigator, 'mediaDevices', { value: undefined, configurable: true });
    Object.defineProperty(window, 'MediaRecorder', { value: undefined, configurable: true, writable: true });
  } else {
    const devices = { getUserMedia: async () => { const sp = window.__speech; sp.asks += 1; if (sp.mic === 'denied') throw Object.assign(new Error('The request is not allowed'), { name: 'NotAllowedError' }); return { getTracks: () => [{ stop() { sp.released += 1; sp.live = false; } }] }; } };
    Object.defineProperty(window.navigator, 'mediaDevices', { value: devices, configurable: true });
    class FakeRecorder {
      constructor(stream, options) { this.mimeType = (options && options.mimeType) || window.__speech.kind; this.state = 'inactive'; }
      static isTypeSupported(t) { return String(t).split(';')[0] === window.__speech.kind; }
      start() { this.state = 'recording'; window.__speech.records += 1; window.__speech.live = true; }
      stop() { this.state = 'inactive'; setTimeout(() => { if (this.ondataavailable) this.ondataavailable({ data: new Blob([tone()], { type: this.mimeType }) }); if (this.onstop) this.onstop(); }, 10); }
    }
    Object.defineProperty(window, 'MediaRecorder', { value: FakeRecorder, configurable: true, writable: true });
  }
  class FakeRecognition {
    start() { const s = window.__speech; s.starts += 1; if (s.fail === 'throw') throw new Error('recognition did not start'); if (s.fail === 'silent') return; s.live = false; setTimeout(() => { if (this.dead) return; if (s.fail) { if (this.onerror) this.onerror({ error: s.fail }); if (this.onend) this.onend(); } else { s.live = true; if (this.onstart) this.onstart(); } }, 20); }
    stop() { window.__speech.live = false; setTimeout(() => { const t = window.__speech.next; if (t && this.onresult) this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }); if (this.onend) this.onend(); }, 20); }
    abort() { this.dead = true; window.__speech.live = false; }
  }
  if (mode.speech === 'missing') { try { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; } catch (e) { /* not there */ } Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true }); Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true }); }
  else { Object.defineProperty(window, 'SpeechRecognition', { value: FakeRecognition, configurable: true, writable: true }); Object.defineProperty(window, 'webkitSpeechRecognition', { value: FakeRecognition, configurable: true, writable: true }); }
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [{ name: 'Walk voice', lang: 'en-CA', localService: true, default: true }, { name: 'Remote voice', lang: 'en-CA', localService: false }], speak(u) { window.__speech.voiced.push(u.text.trim() ? 'say' : 'wake'); if (u.text.trim()) window.__speech.said.push({ text: u.text, voice: u.voice && u.voice.name }); setTimeout(() => { if (u.onend) u.onend(); }, window.__speech.long); }, cancel() {} } });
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
async function context(browser, width, height, { founder = false, dark = false, standalone = false, keyboard = false, speech = 'works', media = 'ok', reduced = false } = {}) {
  const phone = width < 1024;
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  await ctx.addInitScript(SPEECH, { speech, media });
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
// Hold the talk control with the pointer, say the words, let go. during(page) runs while it is
// held. The words are what our server hears in the recording, and what the browser's own
// recognition hears where that is the one listening.
async function hold(page, words, during = null) {
  await hear(words);
  await page.evaluate((t) => { window.__speech.next = t; }, words);
  const b = await box(page, '[data-trent-talk]');
  await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2);
  await page.mouse.down();
  await waitState(page, 'listening');
  // Held as a person holds it: the microphone is live before the finger lifts, and the hold is
  // longer than a tap (a lift before that is a quick tap, and no turn).
  await page.waitForFunction(() => window.__speech.live === true, null, { timeout: 5000 });
  if (during) await during(page);
  await page.waitForTimeout(320);
  await page.mouse.up();
}
const spoken = (page) => page.evaluate(() => window.__speech.said.map((x) => x.text));
const bubble = (page) => page.evaluate(() => { const b = document.querySelector('[data-trent-said]'); return b ? b.textContent : null; });
// The bubble once React has drawn it. Trent sets the line and speaks it in the same turn
// (components/trent/Trent.js show, then speak), so the voice is recorded a render before the
// bubble is on the page: a walk that reads the bubble the moment the voice is heard can read
// before that render on a loaded run (the polish-signin-buttons gate read null twice, at two
// different checks, and the same file alone passed). This waits for the line the check expects
// (null: for the bubble to be gone), within the 10 seconds each of these steps already gives the
// voice, then answers what is there: a wait that runs out leaves the check to fail as before, on
// the same value and with the same message.
const shown = async (page, line) => {
  try { await page.waitForFunction((want) => { const b = document.querySelector('[data-trent-said]'); return (b ? b.textContent : null) === want; }, line, { timeout: 10000 }); } catch (e) { /* the check below says what is there */ }
  return bubble(page);
};
// Hold, and wait for the one line Trent says when the turn could not be heard or answered.
async function failed(page, words, line, who, what) {
  const n = (await spoken(page)).length;
  await hold(page, words);
  await page.waitForFunction((k) => window.__speech.said.length > k, n, { timeout: 10000 });
  assert.equal(await shown(page, line), line, `${who}: ${what}: the line is shown`);
  assert.equal((await spoken(page)).slice(-1)[0], line, `${who}: ${what}: and said`);
  await waitState(page, 'idle');
}
// How far the bubble lies over what is ringed, and over Trent standing beside it (0 and 0: clear).
const covers = (page) => page.evaluate(() => {
  const b = document.querySelector('[data-trent-said]'); const t = document.querySelector('[data-trent-ring]'); const d = document.querySelector('.tr-door');
  if (!b || !t) return null;
  const hit = (a, c) => Math.round(Math.max(0, Math.min(a.right, c.right) - Math.max(a.left, c.left)) * Math.max(0, Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top)));
  const r = b.getBoundingClientRect(); const talk = document.querySelector('[data-trent-talk], [data-trent-type]').getBoundingClientRect();
  return { ring: hit(r, t.getBoundingClientRect()), door: hit(r, d.getBoundingClientRect()), side: b.getAttribute('data-side'), width: Math.round(r.width), inside: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight, above: r.bottom <= talk.top };
});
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
  if (!phone) { await page.keyboard.down('AltRight'); await page.waitForTimeout(200); await page.keyboard.up('AltRight'); assert.equal(await page.evaluate(() => window.__speech.asks + window.__speech.starts), 0, `${who}: the Right Option key starts nothing`); }
  const byHand = await page.evaluate(async () => { const r = await fetch('/api/trent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: 'set the rent to 1', screen: { fields: [], actions: [] } }) }); return r.status; });
  assert.equal(byHand, 404, `${who}: a turn sent by hand is not there`);
  const voiceByHand = await page.evaluate(async () => { const post = async (url, body) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status; return [await post('/api/trent/transcribe', { audio: 'AAAA', type: 'audio/wav' }), await post('/api/trent/speak', { text: 'Hello.' })]; });
  assert.deepEqual(voiceByHand, [404, 404], `${who}: nor are hearing and the voice`);
  assert.equal(await page.evaluate(() => window.__speech.asks + window.__speech.starts), 0, `${who}: the microphone was never asked for`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── Where the control sits on a phone: 320, 390 and 430, Safari and the installed app ──
async function placed(browser, tag, width, standalone) {
  const who = `${tag} ${width}${standalone ? ' installed' : ''}`;
  const ctx = await context(browser, width, 844, { founder: true, standalone, keyboard: true }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/state?many=4');
  await dashboard(page);
  assert.equal(await page.evaluate(() => window.__speech.asks + window.__speech.starts), 0, `${who}: nothing asked for the microphone as the page loaded`);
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
    const held = await p.evaluate(() => ({ starts: window.__speech.asks, pressed: document.querySelector('[data-trent-talk]').getAttribute('aria-pressed'), said: !!document.querySelector('[data-trent-said]') }));
    assert.deepEqual(held, { starts: 1, pressed: 'true', said: false }, `${who}: held: listening, the microphone asked for once`);
    await shot(p, `${look}-state-listening`);
  });
  const sent = JSON.parse((await first).request().postData());
  assert.deepEqual([sent.transcript, sent.screen.title, sent.turns.length], ['what can I do here', 'Listings', 0], `${who}: the words our server heard, and the dashboard as the screen`);
  assert.ok(sent.screen.actions.some((a) => a.id === 'dash.new' && a.label === 'New listing' && a.confirm === false), `${who}: with New listing on it`);
  await waitState(page, 'speaking'); await shot(page, `${look}-state-speaking`);
  assert.equal(await shown(page, 'You are on your listings. Press the plus to start a new one.'), 'You are on your listings. Press the plus to start a new one.', `${who}: what it said is on screen`);
  await waitState(page, 'idle');
  assert.deepEqual(await page.evaluate(() => window.__speech.said), [{ text: 'You are on your listings. Press the plus to start a new one.', voice: 'Walk voice' }], `${who}: said once, with a voice on the device`);
  assert.equal(await page.locator('[data-trent-talk]').getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => { window.__speech.long = 120; });
  // A quick tap is no turn: Trent says how to talk to it, and the talk control stays.
  const beforeTap = (await spoken(page)).length;
  await page.locator('[data-trent-talk]').tap();
  await page.waitForFunction((k) => window.__speech.said.length > k, beforeTap, { timeout: 10000 });
  assert.equal(await shown(page, L.nothing), L.nothing, `${who}: a quick tap: the line says to hold the button`);
  await waitState(page, 'idle');
  assert.deepEqual([await page.locator('[data-trent-field]').count(), (await asked()).length], [0, 1], `${who}: it asks nothing and keeps the talk control`);
  // The form. Photos: highlighted, never filled.
  await openNew(page, true);
  const photos = await say(page, 'where do the photos go', { text: 'Add your photos here first.', calls: [use('highlight', { id: 'listing.photos' }), use('fill', { id: 'listing.photos', value: 'kitchen.jpg' })] });
  assert.deepEqual(photos.body.calls, [{ tool: 'highlight', id: 'listing.photos' }], `${who}: the fill of the photos was dropped by the server`);
  assert.equal(photos.body.reply, `Add your photos here first. ${L.skipped}`, `${who}: and the reply says so`);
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
  assert.doesNotMatch(JSON.stringify(all.map((a) => [a.screen, a.said])), /owner_token|token|Applicant [A-Z0-9]|tenant|Marco|marco@|Sarah|sarah@|@example|realtor-1|strength|score|fit\b|"L\d+"|RL-2026/i, `${who}: nothing but the dashboard's counts and listings and the listing form's fields ever left the page`);
  assert.deepEqual(all.slice(1).flatMap((a) => [...a.screen.fields, ...a.screen.actions].map((x) => x.id.split('.')[0])).filter((x) => x !== 'listing'), [], `${who}: with the form on view, only the form is the screen`);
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
  await hear('open circle');
  const turn1 = page.waitForResponse((r) => r.url().endsWith('/api/trent') && !/"action":"on"/.test(r.request().postData() || ''), { timeout: 20000 });
  await page.keyboard.down('AltRight'); await waitState(page, 'listening'); await page.waitForFunction(() => window.__speech.live === true, null, { timeout: 5000 });
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'AltRight', key: 'Alt', repeat: true, bubbles: true })); });
  await page.keyboard.down('AltLeft'); await page.keyboard.up('AltLeft');
  assert.deepEqual([await page.evaluate(() => window.__speech.asks + window.__speech.starts), await doorState(page)], [1, 'listening'], `${who}: held, a repeat and the left Option key change nothing`);
  await page.waitForTimeout(320);
  await page.keyboard.up('AltRight');
  const nav = await (await turn1).json();
  assert.deepEqual([nav.calls, nav.dropped], [[{ tool: 'navigate', route: '/circle' }], 1], `${who}: the route off the list was dropped`);
  await page.waitForURL(/\/circle$/, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__speech.asks + window.__speech.starts), 1, `${who}: one turn, one start`);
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
  assert.equal(await shown(page, 'The unit is 9C. Press Save changes to save it.'), 'The unit is 9C. Press Save changes to save it.', `${who}: it says what the tap will do`);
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
  assert.deepEqual([down.status, down.body.reply, down.body.calls], [503, L.other, []], `${who}: a provider that fails is a plain line`);
  assert.equal(await shown(page, L.other), L.other);
  await fake('/__fake/trent?fail=0');
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── The ears, in order: our server, then the browser's own recognition, then the text field ──
async function ears(browser, tag) {
  // The installed app on an iPhone: no recognition of its own at all. Our server hears it.
  let who = `${tag} 390 installed, the ears`;
  let ctx = await context(browser, 390, 844, { founder: true, standalone: true, speech: 'missing' }); let page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0&hear=200&say=200');
  await dashboard(page);
  const kept0 = (await fake('/__fake/trent')).kept;
  const posted = []; page.on('request', (r) => { if (r.url().endsWith('/api/trent/transcribe')) posted.push(JSON.parse(r.postData())); });
  await page.evaluate(() => { window.__speech.long = 400; });
  const one = await say(page, 'what is on my dashboard', { text: 'Your listings, and four tiles above them.', calls: [] });
  assert.equal(one.status, 200, `${who}: the turn is answered`);
  assert.equal((await asked()).slice(-1)[0].said, 'what is on my dashboard', `${who}: the words our server heard are the words of the turn`);
  // What left the page: one recording, as a 16 kHz mono 16 bit WAV, made here of the recorder's MP4.
  assert.equal(posted.length, 1, `${who}: one recording was sent`);
  assert.deepEqual([Object.keys(posted[0]), posted[0].type], [['audio', 'type'], 'audio/wav']);
  const wav = Buffer.from(posted[0].audio, 'base64');
  assert.deepEqual([wav.toString('latin1', 0, 4), wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)], ['RIFF', 1, 16000, 16], `${who}: a WAV, mono, 16 kHz, 16 bit`);
  assert.ok(Math.abs(wav.readUInt32LE(40) / 2 - 1600) <= 40, `${who}: the tenth of a second that was recorded (${wav.readUInt32LE(40) / 2} samples)`);
  const mic = await page.evaluate(() => ({ asks: window.__speech.asks, records: window.__speech.records, released: window.__speech.released, kind: window.__speech.kind, starts: window.__speech.starts, live: window.__speech.live }));
  assert.deepEqual(mic, { asks: 1, records: 1, released: 1, kind: 'audio/mp4', starts: 0, live: false }, `${who}: the microphone was asked for once, recorded an iPhone's MP4 and was let go`);
  // What Google was asked, on the server: the same sound, English (Canada) first, the key in a header.
  const sentOn = (await fake('/__fake/trent')).voice;
  assert.equal(sentOn.length, 1);
  assert.deepEqual([sentOn[0].kind, sentOn[0].head, sentOn[0].bytes, sentOn[0].config.languageCode, sentOn[0].keyInAddress, /fake/.test(sentOn[0].key)], ['hear', 'RIFF', wav.length, 'en-CA', false, true], `${who}: our server sent that sound to the speech service`);
  // The reply is said after the press that woke the voice, and the words are on screen.
  const voice = await page.evaluate(() => window.__speech.said);
  assert.deepEqual(voice, [{ text: 'Your listings, and four tiles above them.', voice: 'Walk voice' }], `${who}: the reply is said, once, with a voice on the device`);
  const voiced = await page.evaluate(() => window.__speech.voiced);
  assert.ok(voiced.length >= 3 && voiced[voiced.length - 1] === 'say' && voiced.slice(0, -1).every((v) => v === 'wake'), `${who}: after the voice was woken inside the press and inside the release (${voiced.join(', ')})`);
  assert.equal(await shown(page, 'Your listings, and four tiles above them.'), 'Your listings, and four tiles above them.');
  // The sound is kept nowhere: not in the page's storage, not on the server.
  const storage = await page.evaluate(async () => {
    const dump = (st) => Object.keys(st).map((k) => [k, String(st.getItem(k)).length]);
    let bases = []; try { bases = window.indexedDB && window.indexedDB.databases ? (await window.indexedDB.databases()).map((d) => d.name) : []; } catch (e) { bases = []; }
    let caches = []; try { caches = window.caches ? await window.caches.keys() : []; } catch (e) { caches = []; }
    return { local: dump(window.localStorage), session: dump(window.sessionStorage), bases, caches };
  });
  for (const [k, n] of [...storage.local, ...storage.session]) { assert.doesNotMatch(k, /audio|sound|record|voice|wav/i, `${who}: no stored key is a recording (${k})`); assert.ok(n < 20000, `${who}: nothing the size of a recording is stored under ${k} (${n})`); }
  assert.deepEqual([storage.bases.filter((n) => /trent|audio|voice/i.test(n || '')), storage.caches], [[], []], `${who}: no database and no cache holds it`);
  assert.deepEqual((await fake('/__fake/trent')).kept, kept0, `${who}: the server stored no file and no value for it`);
  // Nothing heard: a line of its own, and no turn.
  const turns0 = (await asked()).length;
  await failed(page, '', L.nothing, who, 'nothing heard');
  assert.equal((await asked()).length, turns0, `${who}: silence is no turn`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();

  // Safari: our server first. Once it could not hear, the browser's own; once that fails, the text field.
  who = `${tag} 390, the ears`;
  ctx = await context(browser, 390, 844, { founder: true, keyboard: true }); page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0&hear=500');
  await dashboard(page);
  await failed(page, 'hello', L.other, who, 'our server cannot hear');
  assert.deepEqual([await page.locator('[data-trent-talk]').count(), await page.locator('[data-trent-field]').count(), (await asked()).length], [1, 0, 0], `${who}: the talk control stays, and no turn was made of it`);
  assert.equal(await page.evaluate(() => window.sessionStorage.getItem('rl-trent-ear')), 'browser', `${who}: the browser's own ears from here on`);
  await fake('/__fake/trent?hear=200');
  const two = await say(page, 'open a new one', { text: 'Yes.', calls: [] });
  assert.equal(two.status, 200);
  assert.deepEqual(await page.evaluate(() => [window.__speech.asks, window.__speech.records, window.__speech.starts]), [1, 1, 1], `${who}: the second hold is heard by the browser's own recognition`);
  assert.equal((await asked()).slice(-1)[0].said, 'open a new one', `${who}: and its words are the turn's`);
  assert.equal((await fake('/__fake/trent')).voice.length, 1, `${who}: our server was not asked to hear again`);
  // The browser's own fails too: the text field, and a typed turn still reaches Trent.
  await page.evaluate(() => { window.__speech.fail = 'audio-capture'; });
  const n = (await spoken(page)).length;
  const b = await box(page, '[data-trent-talk]'); await page.mouse.move(b.left + 28, b.top + 28); await page.mouse.down(); await page.locator('[data-trent-field]').waitFor({ timeout: 5000 }); await page.mouse.up();
  await page.waitForFunction((k) => window.__speech.said.length > k, n, { timeout: 10000 });
  assert.deepEqual([await shown(page, L.type), (await spoken(page)).slice(-1)[0], await page.locator('[data-trent-talk]').count()], [L.type, L.type, 0], `${who}: then the text field, and Trent says so`);
  await script({ text: 'Typed and heard.', calls: [] });
  const typed = page.waitForResponse((r) => r.url().endsWith('/api/trent') && !/"action":"on"/.test(r.request().postData() || ''), { timeout: 20000 });
  await page.locator('[data-trent-field]').fill('can you hear me'); await page.keyboard.press('Enter');
  assert.equal((await (await typed).json()).reply, 'Typed and heard.');
  assert.equal((await asked()).slice(-1)[0].said, 'can you hear me', `${who}: the realtor still reaches Trent`);
  await page.waitForFunction(() => window.__speech.said.some((x) => x.text === 'Typed and heard.'), null, { timeout: 10000 });
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── A browser that cannot record: its own recognition in the same hold; failing, the text field ──
async function fallback(browser, tag, width, how) {
  const who = `${tag} ${width}, no recorder, recognition ${how}`;
  const ctx = await context(browser, width, 844, { founder: true, keyboard: true, media: 'none', speech: how === 'missing' ? 'missing' : 'works' }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0&hear=200');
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
  const line = how === 'service-not-allowed' ? L.mic : L.type;
  await page.waitForFunction((t) => window.__speech.said.some((x) => x.text === t), line, { timeout: 10000 });
  const state = await page.evaluate(() => { const f = document.querySelector('[data-trent-field]'); const form = document.querySelector('[data-trent-type]').getBoundingClientRect(); return { talk: document.querySelectorAll('[data-trent-talk]').length, label: document.querySelectorAll('[data-trent-label]').length, said: document.querySelector('[data-trent-said]').textContent, font: getComputedStyle(f).fontSize, placeholder: f.placeholder, mode: document.querySelector('[data-trent-root]').getAttribute('data-mode'), fits: form.left >= 12 && form.right <= window.innerWidth - 12 + 1, right: Math.round(window.innerWidth - form.right) }; });
  assert.deepEqual([state.talk, state.label, state.mode], [0, 0, 'text'], `${who}: the text field stands in the talk control's place`);
  assert.deepEqual([state.said, state.placeholder, state.font], [line, 'Type a request', '16px'], `${who}: it says why, shown and said, and the field does not zoom on an iPhone`);
  assert.ok(state.fits, `${who}: the field fits the screen (${state.right})`);
  assert.equal((await fake('/__fake/trent')).voice.length, 0, `${who}: nothing was recorded, so nothing was sent to be heard`);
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
  assert.equal(await page.evaluate(() => window.__speech.asks + window.__speech.starts), how === 'missing' ? 0 : 1, `${who}: recognition is not tried again`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── The dashboard: known, pointed at, and the way into the form ──
async function known(browser, tag, [width, height]) {
  const who = `${tag} ${width} by ${height}, the dashboard`;
  const ctx = await context(browser, width, height, { founder: true }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/state?many=4'); await fake('/__fake/trent?forget=1&fail=0&hear=200');
  await dashboard(page);
  await page.evaluate(() => { window.__speech.long = 300; });
  // What can I do here: the screen it is sent, and a listing pointed at.
  await say(page, 'what can I do here', { text: 'I can open a listing, or start a new one for you.', calls: [use('highlight', { id: 'dash.listing.1' })] });
  const screen = (await asked()).slice(-1)[0].screen;
  assert.deepEqual([screen.route, screen.title, screen.step], ['/dashboard', 'Listings', '']);
  const onPage = await page.evaluate(() => ({
    tiles: ['toSend', 'toCheck', 'applicants', 'all'].map((k) => { const t = document.querySelector(`[data-tile="${k}"]`); return [t.querySelector('.sb-label').textContent, t.querySelector('[data-roll]').getAttribute('data-roll')]; }),
    cards: [...document.querySelectorAll('[data-listing-cards] [data-listing-card]')].map((c) => ({ label: c.querySelector('.lc-link').textContent, at: c.getAttribute('data-trent'), open: c.querySelector('.lc-id').getAttribute('data-trent') })),
    news: [...document.querySelectorAll('[data-trent="dash.new"]')].filter((e) => e.getClientRects().length).length,
    tabs: [...document.querySelectorAll('[data-trent^="dash.tab."]')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('data-trent')),
  }));
  const tiles = screen.fields.filter((f) => f.id.startsWith('dash.tile.')); const cards = screen.fields.filter((f) => f.id.startsWith('dash.listing.'));
  assert.deepEqual(tiles.map((f) => [f.label, f.value]), onPage.tiles, `${who}: the four tiles, each its label and its count as the page shows them`);
  assert.deepEqual(tiles.map((f) => f.label), ['Ready to send', 'Documents to check', 'Applicants', 'Active listings']);
  assert.ok(cards.length >= 2 && cards.length <= 10, `${who}: its listing cards (${cards.length})`);
  assert.deepEqual(cards.map((f) => f.label), onPage.cards.slice(0, cards.length).map((c) => c.label), `${who}: the cards in the order they are shown, by their address`);
  assert.deepEqual(onPage.cards.slice(0, cards.length).map((c) => [c.at, c.open]), cards.map((f, i) => [`dash.listing.${i + 1}`, `dash.open.${i + 1}`]), `${who}: each card and its link carry their place, not the listing's id`);
  for (const f of cards) assert.match(f.value, /^(\$[\d,]+ a month|No rent set)\. Stage: (Invited|Applied|Documents|Employer called|Report|Leased|Closed)\.$/, `${who}: ${f.label}: its rent and its stage`);
  for (const f of screen.fields) assert.deepEqual([f.type, Object.keys(f)], ['info', ['id', 'label', 'type', 'value']], f.id);
  assert.deepEqual(screen.actions.filter((a) => !a.id.startsWith('dash.open.')), [
    { id: 'dash.new', label: 'New listing', confirm: false },
    { id: 'dash.tab.listings', label: 'Listings tab, the one on view', confirm: false, disabled: true },
    { id: 'dash.tab.pipeline', label: 'Pipeline tab', confirm: false }, { id: 'dash.tab.circle', label: 'Circle tab', confirm: false }, { id: 'dash.tab.profile', label: 'Profile tab', confirm: false },
  ], `${who}: New listing (not a confirm action) and the tabs`);
  assert.deepEqual(screen.actions.filter((a) => a.id.startsWith('dash.open.')), cards.map((f, i) => ({ id: `dash.open.${i + 1}`, label: `Open ${f.label}`, confirm: false })), `${who}: and a step that opens each listing`);
  assert.ok(onPage.news === 1 && ['listings', 'pipeline', 'circle', 'profile'].every((k) => onPage.tabs.includes(`dash.tab.${k}`)), `${who}: the plus and the tabs are marked on the page (${JSON.stringify(onPage.tabs)})`);
  assert.doesNotMatch(JSON.stringify(screen), /Applicant [A-Z0-9]|@example|a\d\.work|owner_token|token|strength|score|\bfit\b|"L\d+"|RL-2026|realtor-1|Sarah|document(?!s to check|s\.")|verif/i, `${who}: no applicant, no document, no Fit data, no id and no token`);
  // The listing it points at is ringed, Trent stands beside it, and the bubble lies over neither.
  await waitState(page, 'pointing'); await page.waitForTimeout(450);
  assert.deepEqual(await ringed(page), ['dash.listing.1'], `${who}: the first listing is ringed`);
  const first = await covers(page);
  assert.deepEqual([first.ring, first.door, first.inside], [0, 0, true], `${who}: the bubble covers neither the card nor Trent (${JSON.stringify(first)})`);
  assert.ok(first.width <= 300, `${who}: 300px wide at most (${first.width})`);
  await shot(page, `${tag}-${width}x${height}-dashboard-pointing`);
  // Every card, and a tile: never covered, wherever on the screen it had to go.
  const sides = [first.side];
  for (const id of [...cards.slice(1).map((f) => f.id), 'dash.tile.applicants']) {
    if (!(await page.evaluate((x) => [...document.querySelectorAll(`[data-trent="${x}"]`)].some((e) => e.getClientRects().length), id))) continue;
    await say(page, 'and this one', { text: 'This one is further along. You can open it from here.', calls: [use('highlight', { id })] });
    await waitState(page, 'pointing'); await page.waitForTimeout(450);
    const c = await covers(page);
    assert.deepEqual([await ringed(page), c.ring, c.door, c.inside], [[id], 0, 0, true], `${who}: ${id}: ringed, and the bubble clear of it (${JSON.stringify(c)})`);
    sides.push(c.side);
    if (c.side === 'top') await shot(page, `${tag}-${width}x${height}-bubble-moved-${id}`);
  }
  if (height < 700) assert.ok(sides.includes('top'), `${who}: on a short screen the bubble moved to the other side at least once (${sides.join(', ')})`);
  // A tap puts the bubble away.
  if (width < 1024) await page.locator('[data-trent-said]').tap(); else await page.locator('[data-trent-said]').click();
  await page.waitForTimeout(150);
  assert.equal(await shown(page, null), null, `${who}: a tap puts the bubble away`);
  // Left alone, it goes four seconds after Trent stops speaking.
  await page.evaluate(() => { window.__speech.long = 120; });
  await say(page, 'thanks', { text: 'Any time.', calls: [] });
  const quietAt = Date.now() - 450;
  assert.equal(await shown(page, 'Any time.'), 'Any time.');
  assert.equal((await covers(page)), null, `${who}: nothing is ringed now`);
  assert.equal(await page.locator('[data-trent-said]').getAttribute('data-side'), 'bottom', `${who}: with nothing pointed at it sits above the talk control`);
  assert.ok(await page.evaluate(() => { const b = document.querySelector('[data-trent-said]').getBoundingClientRect(); const t = document.querySelector('[data-trent-talk]').getBoundingClientRect(); return b.bottom <= t.top && Math.abs(b.right - t.right) <= 1; }), `${who}: above the talk control, their right edges together`);
  await page.waitForTimeout(Math.max(0, 3000 - (Date.now() - quietAt)));
  assert.equal(await bubble(page), 'Any time.', `${who}: still there three seconds after the voice`);
  await page.waitForFunction(() => !document.querySelector('[data-trent-said]'), null, { timeout: 4000 });
  const gone = Date.now() - quietAt;
  assert.ok(gone >= 3600 && gone <= 6500, `${who}: gone about four seconds after the voice (${gone}ms)`);
  if (height >= 700) {
    // Make a listing: New listing is pressed for the realtor, the form opens, and the same request carries on in it.
    const n = (await spoken(page)).length; const turns0 = (await asked()).length;
    await fake(`/__fake/trent?replies=${encodeURIComponent(JSON.stringify([{ text: 'Opening a new listing.', calls: [use('press', { id: 'dash.new' })] }, { text: 'Add your photos first, then the address.', calls: [use('highlight', { id: 'listing.photos' })] }]))}`);
    await hold(page, 'make a listing for me');
    await page.locator('.lf-panel [data-listing-form]').waitFor({ timeout: 15000 });
    await page.waitForFunction((k) => window.__speech.said.length > k, n, { timeout: 15000 });
    await waitState(page, 'pointing'); await page.waitForTimeout(600);
    const legs = (await asked()).slice(turns0);
    assert.deepEqual(legs.map((a) => [a.said, a.screen.title, a.carried]), [['make a listing for me', 'Listings', false], ['make a listing for me', 'New listing', true]], `${who}: one request, asked twice: on the dashboard, then in the form it opened`);
    assert.equal(legs[1].turns, Math.min(6, legs[0].turns + 2), `${who}: the second half knows what the first one did (the last six turns at most)`);
    assert.ok(legs[1].screen.fields.some((f) => f.id === 'listing.photos') && legs[1].screen.fields.every((f) => f.id.startsWith('listing.')), `${who}: and sees the form alone`);
    assert.deepEqual([await shown(page, 'Add your photos first, then the address.'), (await spoken(page)).slice(n)], ['Add your photos first, then the address.', ['Add your photos first, then the address.']], `${who}: it carries on there, and says the one line that matters`);
    assert.deepEqual(await ringed(page), ['listing.photos'], `${who}: the photos are ringed in the form`);
    const inForm = await covers(page);
    assert.deepEqual([inForm.ring, inForm.door, inForm.inside], [0, 0, true], `${who}: the bubble covers neither the photos nor Trent (${JSON.stringify(inForm)})`);
    assert.equal(await page.locator('[data-listing-form]').getAttribute('data-step-now'), '1'); assert.equal((await rowsOf('listings')).length, (await rowsOf('listings')).length, 'nothing was saved by it');
    await shot(page, `${tag}-${width}x${height}-made-a-listing`);
    // Every field of the step: the bubble is never over the one it points at.
    for (const id of ['listing.address', 'listing.unit']) {
      await say(page, 'next', { text: 'This one is next. Type it, then go on to the rent.', calls: [use('highlight', { id })] });
      await waitState(page, 'pointing'); await page.waitForTimeout(450);
      const c = await covers(page);
      assert.deepEqual([await ringed(page), c.ring, c.door, c.inside], [[id], 0, 0, true], `${who}: ${id}: the bubble is clear of it (${JSON.stringify(c)})`);
    }
    await page.keyboard.press('Escape'); await page.locator('.lf-panel').waitFor({ state: 'detached', timeout: 15000 }).catch(() => null);
    if (await page.locator('.lf-panel').count()) { await page.getByRole('button', { name: /Discard/ }).first().click(); await page.locator('.lf-panel').waitFor({ state: 'detached', timeout: 15000 }); }
    await page.waitForTimeout(900);
    // Open a listing: said first, then opened, so the line is never lost to the page change.
    const m = (await spoken(page)).length;
    await script({ text: `Opening ${cards[0].label}.`, calls: [use('press', { id: 'dash.open.1' })] });
    await hold(page, 'open the first one');
    await page.waitForURL(/\/listing\//, { timeout: 15000 });
    assert.deepEqual((await spoken(page)).slice(m).filter(Boolean), [`Opening ${cards[0].label}.`], `${who}: said, then opened`);
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-landed'), null, { timeout: 60000 }); await settle(page);
  }
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
  await fake('/__fake/state?many=0');
}

// ── A screen reader reaches the talk button while the listing form is open ──
async function reader(browser, tag) {
  const who = `${tag} 390, a screen reader over the form`;
  const ctx = await context(browser, 390, 844, { founder: true }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/trent?forget=1&fail=0&hear=200');
  await dashboard(page);
  assert.equal(await page.locator('[data-trent-talk-sr]').count(), 0, `${who}: on the dashboard the talk control itself is reached, and there is no second button`);
  await openNew(page, true); await page.waitForTimeout(600);
  const inside = await page.evaluate(() => {
    const dlg = document.querySelector('.lf-panel').closest('[aria-modal="true"]') || document.querySelector('[aria-modal="true"]');
    const b = dlg && dlg.querySelector('[data-trent-talk-sr]'); const real = document.querySelector('[data-trent-talk]');
    if (!b) return null;
    const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
    return { tag: b.tagName, type: b.type, name: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), shown: cs.display !== 'none' && cs.visibility !== 'hidden' && !b.closest('[aria-hidden="true"], [inert]'), small: r.width <= 2 && r.height <= 2, realOutside: !dlg.contains(real), role: dlg.getAttribute('role'), status: !!dlg.querySelector('[data-trent-sr] [role="status"][aria-live="polite"]') };
  });
  assert.deepEqual(inside, { tag: 'BUTTON', type: 'button', name: 'Talk to Trent', pressed: 'false', shown: true, small: true, realOutside: true, role: 'dialog', status: true }, `${who}: a button named for Trent inside the form's modal, out of sight, where a screen reader can go`);
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Talk to Trent' }).count(), 1, `${who}: found by its role and its name`);
  // The keyboard reaches it with Tab, and the control it stands for shows the focus.
  await page.locator('#lf-unit').focus();
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => !!document.activeElement && document.activeElement.hasAttribute('data-trent-talk-sr')); }
  assert.ok(reached, `${who}: Tab goes to it`);
  const focus = await page.evaluate(() => ({ root: document.querySelector('[data-trent-root]').hasAttribute('data-sr-focus'), ring: getComputedStyle(document.querySelector('[data-trent-talk]')).boxShadow !== 'none' }));
  assert.deepEqual(focus, { root: true, ring: true }, `${who}: the talk control shows where the focus is`);
  // Press to start, press again to end: a screen reader cannot hold.
  await hear('unit 7'); await script({ text: 'The unit is 7.', calls: [use('fill', { id: 'listing.unit', value: '7' })] });
  const n = (await spoken(page)).length;
  await page.keyboard.press('Enter');
  await waitState(page, 'listening'); await page.waitForFunction(() => window.__speech.live === true, null, { timeout: 5000 });
  assert.equal(await page.locator('[data-trent-talk-sr]').getAttribute('aria-pressed'), 'true', `${who}: pressed: listening`);
  await page.waitForTimeout(350);
  await page.keyboard.press('Enter');
  await page.waitForFunction((k) => window.__speech.said.length > k && window.__speech.said.some((x) => x.text === 'The unit is 7.'), n, { timeout: 15000 });
  assert.deepEqual([await page.locator('#lf-unit').inputValue(), await page.locator('[data-trent-talk-sr]').getAttribute('aria-pressed'), await page.locator('[data-trent-sr] [role="status"]').textContent()], ['7', 'false', 'The unit is 7.'], `${who}: pressed again: the turn runs, and what Trent said is read inside the modal`);
  // Tab from it stays in the form.
  await page.locator('[data-trent-talk-sr]').focus(); await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('[aria-modal="true"]') && !document.activeElement.hasAttribute('data-trent-talk-sr')), `${who}: Tab from it stays inside the form`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── The character's small moments ──
// Each moment is read from what the Door says about itself (data-mood, data-blink, data-nod,
// data-hop, data-look) as it happens. The page's clock is Playwright's, so twenty seconds and two
// minutes of nothing pass in a moment. RL_SHOTS: each moment frame by frame, from its own keyframes.
async function character(browser, tag) {
  const WATCH = () => {
    window.__door = { moods: [], blinks: [], nods: 0, hops: 0, looks: [], order: [] };
    const start = () => {
      const d = document.querySelector('[data-trent-door]'); if (!d) return false;
      const w = window.__door; let mood = null; let blink = null; let nod = false; let hop = false; let look = null; let state = null;
      const read = () => {
        const m = d.getAttribute('data-mood'); if (m !== mood) { mood = m; w.moods.push(m); }
        const b = d.getAttribute('data-blink'); if (b !== blink) { blink = b; if (b) w.blinks.push([Date.now(), Number(b)]); }
        const n = d.hasAttribute('data-nod'); if (n !== nod) { nod = n; if (n) { w.nods += 1; w.order.push('nod'); } }
        const h = d.hasAttribute('data-hop'); if (h !== hop) { hop = h; if (h) { w.hops += 1; w.order.push('hop'); } }
        const l = d.getAttribute('data-look'); if (l !== look) { look = l; w.looks.push(l); }
        const st = d.getAttribute('data-state'); if (st !== state) { state = st; w.order.push(st); }
      };
      read(); new MutationObserver(read).observe(d, { attributes: true });
      return true;
    };
    const seen = new MutationObserver(() => { if (start()) seen.disconnect(); });
    document.addEventListener('DOMContentLoaded', () => { if (!start()) seen.observe(document.body, { childList: true, subtree: true }); });
  };
  const door = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__door)));
  const eyes = (page) => page.evaluate(() => { const d = document.querySelector('[data-trent-door]'); const m = (el) => { const t = new DOMMatrixReadOnly(getComputedStyle(el).transform); return [Math.round(t.e * 10) / 10, Math.round(t.f * 10) / 10, Math.round(t.d * 100) / 100]; }; return { eye: m(d.querySelector('.td-eye')), lid: m(d.querySelector('.td-lid'))[2], look: d.getAttribute('data-look'), mood: d.getAttribute('data-mood') }; });
  const clip = async (page, name) => { if (!SHOTS) return; const b = await box(page, '.tr-door'); await page.screenshot({ path: `${SHOTS}/${name}.png`, clip: { x: Math.max(0, b.left - 24), y: Math.max(0, b.top - 28), width: b.width + 48, height: b.height + 52 } }); };
  // A moment frame by frame: its class is put on the Door by hand, its keyframes stopped at each time.
  const frames = async (page, name, sel, cls, anim, times) => {
    if (!SHOTS) return;
    await page.evaluate(([q, c]) => { for (const el of document.querySelectorAll(`[data-trent-door] ${q}`)) el.classList.add(c); }, [sel, cls]);
    for (let i = 0; i < times.length; i++) {
      await page.evaluate(([a, at]) => { for (const x of document.getAnimations()) if (x.animationName === a) { x.pause(); x.currentTime = at; } }, [anim, times[i]]);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await clip(page, `${tag}-moment-${name}-${i + 1}`);
    }
    await page.evaluate(([q, c]) => { for (const el of document.querySelectorAll(`[data-trent-door] ${q}`)) el.classList.remove(c); }, [sel, cls]);
  };

  let who = `${tag} 390, the character`;
  let ctx = await context(browser, 390, 844, { founder: true }); await ctx.addInitScript(WATCH);
  let page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.clock.install();
  await fake('/__fake/trent?forget=1&fail=0&hear=200');
  await dashboard(page);
  assert.deepEqual([(await door(page)).moods, await doorState(page)], [['awake'], 'idle'], `${who}: awake and idle`);
  // The blink: kept, and at a time of its own each time.
  await page.clock.runFor(19000);
  let d = await door(page);
  assert.deepEqual(d.moods, ['awake'], `${who}: nothing else in the first 19 seconds`);
  assert.ok(d.blinks.length >= 2, `${who}: it blinks (${d.blinks.length} in 19 seconds)`);
  // After 20 seconds of nothing: a look around, once. Then awake again.
  await page.clock.runFor(1500);
  assert.equal((await eyes(page)).mood, 'around', `${who}: after 20 seconds idle it looks around`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-trent-door] .td-gaze')).animationName), 'td-around', `${who}: its eyes move from side to side`);
  await page.clock.runFor(2500);
  await page.clock.runFor(70000);
  d = await door(page);
  assert.deepEqual(d.moods, ['awake', 'around', 'awake'], `${who}: once, and not again in the next minute`);
  const gaps = d.blinks.slice(1).map((b, i) => b[0] - d.blinks[i][0]);
  // (One gap spans the look around, when it does not blink; with the clock moved by hand the page
  // also takes up its blinking only once the clock is let go, so that one gap is left out.)
  const round = gaps.map((g) => Math.round(g));
  assert.ok(round.length >= 8 && round.every((g) => g >= 2400) && round.filter((g) => g > 6400 + 460 + 50).length <= 1, `${who}: each blink 2.4 to 6.4 seconds after the last (${round.join(', ')})`);
  assert.ok(new Set(round).size >= Math.min(5, round.length - 1), `${who}: and never on a beat (${new Set(round).size} different gaps of ${round.length})`);
  await frames(page, 'blink', '.td-dot', 'td-blink', 'td-blink', [0, 70, 130, 200, 260]);
  await frames(page, 'look-around', '.td-gaze', 'td-around', 'td-around', [0, 330, 700, 1050, 1450, 1800]);
  // After two minutes of nothing: sleepy, the eyes half closed, and no blinking.
  await page.clock.runFor(30000);
  const asleep = await eyes(page);
  assert.deepEqual([asleep.mood, (await door(page)).moods.slice(-1)[0]], ['sleepy', 'sleepy'], `${who}: after two minutes idle it gets sleepy`);
  await page.waitForTimeout(350);
  assert.equal((await eyes(page)).lid, 0.42, `${who}: its eyes are half closed`);
  const blinks = (await door(page)).blinks.length;
  await page.clock.runFor(15000);
  assert.equal((await door(page)).blinks.length, blinks, `${who}: and it does not blink while sleepy`);
  await clip(page, `${tag}-moment-sleepy-1`);
  // A touch wakes it, with a tiny start.
  await page.touchscreen.tap(60, 300);
  await page.waitForFunction(() => window.__door.moods.includes('waking'), null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-trent-door] .td-all')).animationName), 'td-start', `${who}: a touch wakes it with a start`);
  await clip(page, `${tag}-moment-sleepy-2-woken`);
  await page.clock.runFor(600);
  await page.waitForTimeout(350);
  d = await door(page);
  assert.deepEqual([d.moods.slice(-3), (await eyes(page)).lid], [['sleepy', 'waking', 'awake'], 1], `${who}: then awake, its eyes open`);
  await frames(page, 'wake', '.td-all', 'td-start', 'td-start', [0, 80, 150, 260, 420]);
  // A glance at the finger as the talk control is pressed (it is to the Door's right).
  await hear('show me the first listing'); await script({ text: 'Here it is.', calls: [use('highlight', { id: 'dash.listing.1' })] });
  await page.evaluate(() => { window.__door.order.length = 0; window.__door.looks.length = 0; window.__speech.long = 500; });
  const b = await box(page, '[data-trent-talk]');
  await page.mouse.move(b.left + 28, b.top + 28); await page.mouse.down();
  await waitState(page, 'listening'); await page.waitForFunction(() => window.__speech.live === true, null, { timeout: 5000 });
  const glance = await eyes(page);
  assert.ok(glance.look && Number(glance.look.split(',')[0]) > 0.8, `${who}: its eyes glance at the finger on the talk control, to its right (${glance.look})`);
  await page.waitForTimeout(300);
  const turned = (await eyes(page)).eye[0];
  await clip(page, `${tag}-moment-glance-1`);
  await page.clock.runFor(800); await page.waitForTimeout(300);
  const ahead = await eyes(page);
  assert.equal(ahead.look, null, `${who}: a glance, then ahead again`);
  assert.ok(turned - ahead.eye[0] >= 2.5, `${who}: the eyes had turned toward the finger, and came back (${turned} to ${ahead.eye[0]})`);
  await clip(page, `${tag}-moment-glance-2`);
  await page.mouse.up();
  // Understood: a nod, before the answer. Then its eyes follow what it points at.
  await waitState(page, 'pointing'); await page.waitForTimeout(500);
  d = await door(page);
  assert.equal(d.nods, 1, `${who}: one nod`);
  assert.ok(d.order.indexOf('nod') > d.order.indexOf('listening') && d.order.indexOf('nod') < d.order.indexOf('speaking'), `${who}: after it has heard, before it answers (${d.order.join(', ')})`);
  const follow = await eyes(page);
  const [lx, ly] = follow.look.split(',').map(Number);
  const where = await page.evaluate(() => { const dr = document.querySelector('.tr-door').getBoundingClientRect(); const t = document.querySelector('[data-trent-ring]').getBoundingClientRect(); return [Math.sign(Math.round(t.left + t.width / 2 - (dr.left + dr.width / 2))), Math.sign(Math.round(t.top + t.height / 2 - (dr.top + dr.height / 2)))]; });
  assert.deepEqual([Math.sign(Math.round(lx * 100)), Math.sign(Math.round(ly * 100))], where, `${who}: its eyes turn to the middle of the listing it points at (${follow.look})`);
  assert.deepEqual([Math.sign(follow.eye[0]), Math.sign(follow.eye[1])], where, `${who}: drawn that way (${follow.eye})`);
  await clip(page, `${tag}-moment-eyes-follow`);
  await frames(page, 'nod', '.td-all', 'td-nod', 'td-nod', [0, 130, 260, 390, 520]);
  // Done: a small hop, once.
  await openNew(page, true);
  await page.evaluate(() => { window.__door.order.length = 0; });
  await say(page, 'unit 4B', { text: 'The unit is 4B.', calls: [use('fill', { id: 'listing.unit', value: '4B' })] });
  await page.waitForFunction(() => window.__door.order.includes('done'), null, { timeout: 8000 });
  d = await door(page);
  assert.equal(d.hops, 1, `${who}: one hop on done (${d.order.join(', ')})`);
  assert.equal(Math.abs(d.order.indexOf('hop') - d.order.indexOf('done')), 1, `${who}: as done is reached, in the same moment (${d.order.join(', ')})`);
  if (SHOTS) await page.waitForTimeout(500);
  await frames(page, 'hop', '.td-all', 'td-hop', 'td-hop', [0, 80, 150, 300, 400, 500]);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();

  // Reduced motion: none of it. No blink, no look around, no sleep, no nod, no eyes that follow, no hop.
  who = `${tag} 390, the character under reduced motion`;
  ctx = await context(browser, 390, 844, { founder: true, reduced: true }); await ctx.addInitScript(WATCH);
  page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e)));
  await page.clock.install();
  await fake('/__fake/trent?forget=1&fail=0&hear=200');
  await dashboard(page);
  await page.clock.runFor(130000);
  d = await door(page);
  assert.deepEqual([d.moods, d.blinks], [['awake'], []], `${who}: two minutes of nothing: no look around, no sleep, no blink`);
  await say(page, 'show me the first listing', { text: 'Here it is.', calls: [use('highlight', { id: 'dash.listing.1' })] });
  await waitState(page, 'pointing'); await page.waitForTimeout(300);
  const still = await eyes(page);
  assert.deepEqual([(await door(page)).nods, still.look, still.eye.slice(0, 2)], [0, null, [-3, 1.5]], `${who}: no nod, and the eyes keep the fixed place of the state`);
  await openNew(page, true);
  await say(page, 'unit 4B', { text: 'The unit is 4B.', calls: [use('fill', { id: 'listing.unit', value: '4B' })] });
  await page.waitForFunction(() => window.__door.order.includes('done'), null, { timeout: 8000 });
  d = await door(page);
  assert.equal(d.hops, 0, `${who}: no hop`);
  const moving = await page.evaluate(() => [...document.querySelectorAll('[data-trent-root] *')].filter((el) => { const cs = getComputedStyle(el); return cs.animationName !== 'none' || parseFloat(cs.transitionDuration) > 0; }).map((el) => el.getAttribute('class')));
  assert.deepEqual(moving, [], `${who}: nothing of Trent animates or transitions`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
}

// ── The name: Trent, kept as Trent before db/033, then the realtor's own ──
async function naming(browser, tag, width) {
  const who = `${tag} ${width}, the name`;
  const ctx = await context(browser, width, 900, { founder: true }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fake('/__fake/state?assistant=0&letters=0'); await fake('/__fake/trent?forget=1&fail=0&hear=200');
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
  // A name with an accent. Before db/034 the database still refuses it: the page says so and the
  // name stays. After it: kept as typed.
  await field.fill('Zoë'); await leave();
  assert.deepEqual([await field.inputValue(), await note.textContent(), (await fake('/__fake/trent')).name, sent.length], ['Ada', 'This name could not be saved yet.', 'Ada', 2], `${who}: before db/034 a name with an accent is not kept, and the page says so`);
  await fake('/__fake/state?letters=1');
  await field.fill('Zoë'); await leave();
  await page.waitForFunction(() => document.querySelector('[data-assistant-name-note]').textContent === 'What you call your voice helper.', null, { timeout: 8000 });
  assert.deepEqual([sent[2], (await fake('/__fake/trent')).name, await field.inputValue()], ['{"assistant_name":"Zoë"}', 'Zoë', 'Zoë'], `${who}: after db/034 Zoë is saved as typed`);
  await field.fill('Zoë!'); await leave();
  assert.deepEqual([await note.textContent(), sent.length], ['Use 1 to 24 letters, numbers, spaces or apostrophes.', 3], `${who}: a symbol is still refused, and not sent`);
  await field.fill('Zoë'); await leave();
  // The talk control and the prompt carry it.
  await dashboard(page);
  assert.equal(await page.locator('[data-trent-talk]').getAttribute('aria-label'), 'Hold to talk to Zoë', `${who}: the control is named for it`);
  await say(page, 'hello', { text: 'Hello.', calls: [] });
  assert.match((await asked()).slice(-1)[0].system, /^You are Zoë, the helper inside Rentletter/, `${who}: and Trent answers to it`);
  // Emptied: Trent again.
  await profile(); await page.locator('[data-assistant-name]').fill(''); await leave();
  await page.waitForFunction(() => document.querySelector('[data-assistant-name]').value === 'Trent', null, { timeout: 8000 });
  assert.equal((await fake('/__fake/trent')).name, 'Trent', `${who}: emptied, it is Trent again`);
  assert.deepEqual(errors, [], `${who}: no page error`);
  await ctx.close();
  await fake('/__fake/state?assistant=0&letters=0');
}

// ── The new words: no line left short, at 320 and 390; and every failure's own line, shown and said ──
async function words(browser, tag) {
  for (const width of [320, 390]) {
    const who = `${tag} ${width}, the words`;
    const ctx = await context(browser, width, 844, { founder: true }); const page = await ctx.newPage();
    // (forget=1 also clears the count of turns in the minute: this walk takes more than 20 a minute.)
    await fake('/__fake/state?assistant=1'); await fake('/__fake/trent?forget=1&fail=0&hear=200');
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
    assert.ok((await page.locator('[data-trent-said]').evaluate((el) => el.getBoundingClientRect().width)) <= 300, `${who}: the bubble is 300px wide at most`);
    // Every failure: a line of its own, shown and said, with no line left short.
    const lineOf = async (what, line) => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); assert.equal(await shown(page, line), line, `${who}: ${what}`); await short('[data-trent-said]', `the line when ${what}`); };
    // Anything else: the provider fails.
    await fake('/__fake/trent?fail=1'); await failed(page, 'words', L.other, who, 'the answer could not be had'); await lineOf('the answer could not be had', L.other); await fake('/__fake/trent?fail=0');
    // Nothing heard.
    await failed(page, '', L.nothing, who, 'nothing was heard'); await lineOf('nothing was heard', L.nothing);
    // No connection: the recording cannot leave, and then the turn cannot.
    await page.route('**/api/trent/transcribe', (r) => r.abort('internetdisconnected'));
    await failed(page, 'words', L.offline, who, 'there is no connection'); await lineOf('there is no connection', L.offline);
    await page.unroute('**/api/trent/transcribe');
    await page.route('**/api/trent', (r) => (/"action":"on"/.test(r.request().postData() || '') ? r.continue() : r.abort('internetdisconnected')));
    await failed(page, 'words', L.offline, who, 'the connection is lost before the answer');
    await page.unroute('**/api/trent');
    // Too many tries: hearing, and then a turn.
    await page.route('**/api/trent/transcribe', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: L.limit, limited: true }) }));
    await failed(page, 'words', L.limit, who, 'too many tries'); await lineOf('there were too many tries', L.limit);
    await page.unroute('**/api/trent/transcribe');
    await page.route('**/api/trent', (r) => (/"action":"on"/.test(r.request().postData() || '') ? r.continue() : r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ reply: L.limit, calls: [], limited: true }) })));
    await failed(page, 'words', L.limit, who, 'too many turns');
    await page.unroute('**/api/trent');
    assert.equal(await page.locator('[data-trent-talk]').count(), 1, `${who}: after each of these the talk control is still there`);
    await shot(page, `${tag}-${width}-words-failure`);
    // The microphone is not allowed: the line says how to allow it, and the text field stands in.
    await page.evaluate(() => { window.__speech.mic = 'denied'; });
    const n = (await spoken(page)).length;
    const b = await box(page, '[data-trent-talk]'); await page.mouse.move(b.left + 28, b.top + 28); await page.mouse.down(); await page.locator('[data-trent-field]').waitFor({ timeout: 5000 }); await page.mouse.up();
    await page.waitForFunction((k) => window.__speech.said.length > k, n, { timeout: 10000 });
    assert.equal((await spoken(page)).slice(-1)[0], L.mic, `${who}: the microphone is not allowed: said`);
    await lineOf('the microphone is not allowed', L.mic);
    assert.match(L.mic, /Allow it for Rentletter in your settings/, 'with how to allow it');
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
    await fake('/__fake/state?details=1&feedback=1&assistant=0&letters=0&unit=reset&listing=L1'); await fake('/__fake/trent?reply=0&fail=0&forget=1&hear=200&say=200');
    for (const size of [[390, 844], [1280, 900]]) { walkStep(`${tag} ${size[0]}: a normal realtor sees no Trent`); await nobody(browser, tag, size); }
    for (const [width, standalone] of [[320, false], [390, false], [430, false], [390, true]]) { walkStep(`${tag} ${width}${standalone ? ' installed' : ''}: where the talk control sits`); await placed(browser, tag, width, standalone); }
    walkStep(`${tag} 390: hold to talk, a highlight, fills and a pressed step`); await phoneTurns(browser, tag, false);
    walkStep(`${tag} 1280: the Right Option key, needsTap and an answer not expected`); await desktopTurns(browser, tag, false);
    walkStep(`${tag} 390: the ears, our server, the browser's own, the text field`); await ears(browser, tag);
    for (const how of ['service-not-allowed', 'throw', 'silent', 'missing']) { walkStep(`${tag} 390: no recorder, recognition ${how}, the text field`); await fallback(browser, tag, 390, how); }
    for (const size of [[390, 844], [390, 560], [1280, 900]]) { walkStep(`${tag} ${size.join(' by ')}: the dashboard, the bubble, and making a listing`); await known(browser, tag, size); }
    walkStep(`${tag} 390: a screen reader over the form`); await reader(browser, tag);
    walkStep(`${tag} 390: the character's small moments`); await character(browser, tag);
    walkStep(`${tag}: the name`); await naming(browser, tag, 390);
    walkStep(`${tag}: the new words at 320 and 390`); await words(browser, tag);
    if (SHOTS) { walkStep(`${tag}: the dark screenshots`); await phoneTurns(browser, tag, true); await desktopTurns(browser, tag, true); }
  } finally { await fake('/__fake/trent?reply=0&fail=0&hear=200').catch(() => null); await fake('/__fake/state?assistant=0&letters=0&many=0').catch(() => null); await browser.close(); }
}
test('Trent, the voice helper, in WebKit at 320, 390, 430 and 1280', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('Trent, the voice helper, in Chrome at 320, 390, 430 and 1280', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
