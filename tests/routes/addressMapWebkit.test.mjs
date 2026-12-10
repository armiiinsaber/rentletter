// The address search on the listing form and the dark map of the building, in a real browser: WebKit
// (Safari's engine) and Chrome. Google is answered inside the browser (tests/helpers/fakeGoogle.mjs):
// nothing reaches a Google host, and every context stops what the walk does not answer itself
// (tests/helpers/noSupabase.mjs). db/032 has run (GET /__fake/state?location=1) except where a step
// says it has not.
// Two servers. The first is built with plainly fake Google settings of its own (a build of its own,
// tests/helpers/fakeBuild.mjs): the address search and the map are on. The second is the run's
// shared build, with no Google setting, as every other walk runs: the plain field and no map.
//   the search    nothing of Google's loads with the form; typing three characters loads the script
//                 once and shows suggestions in our own list under the field (Canada, street
//                 addresses); it is a combobox for the keyboard (Down, Up, Enter, Escape, which
//                 leaves the form open) and a screen reader (the count is said); a search and its
//                 pick share one session and the next search starts another
//   a pick        fills the street line, keeps the unit its own field, and the saved listing stores
//                 the city, the province, the postal code, the point and the place id
//   typed         an address Google does not know saves as typed, with one quiet line that says the
//                 listing has no map, which breaks into even lines at 320, 390, 1440 and 1920; that
//                 listing's page has no map and no gap
//   an edit       opens with the saved address and no warning; changing it runs the same search and
//                 moves the map; typing over it takes the point and the map away
//   the map       on the apply page between the listing's details and the application, and on the
//                 realtor's listing page: the listing card's frame, 220px tall on a phone and 320px
//                 on a desktop, in the light theme and the dark one; its space is held before the
//                 script loads and nothing moves when it does; the script loads only when the frame
//                 comes near the screen; the map is the Map ID's dark style, a vector map tilted 55
//                 degrees at zoom 17, centred on the building, cooperative gestures, no full screen,
//                 street view or map type control; our white pin is the only marker; Open in Maps
//                 goes to Apple Maps on an iPhone and to Google Maps on an Android phone
//   no point      a listing with no coordinates shows no map and leaves no gap, on both pages
//   before 032    a pick saves the street line and nothing else, and no map shows
//   no Google     with Google out of reach the field is a text field that saves as typed, and the
//                 map keeps its still frame with Open in Maps
//   no key        the plain field, as it always was, and no map for a listing that has a point
// A WebKit walk fails, never skips, when the binary is missing (tests/helpers/browsers.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { fakeGoogle, googleLog, FAKE_GOOGLE_ENV, FAKE_MAP_ID, FAKE_MAPS_KEY, FAKE_PLACES } from '../helpers/fakeGoogle.mjs';
import { INVITE_TOKEN } from './fixture.mjs';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3207; const BASE = process.env.ADDRESS_MAP_BASE || `http://localhost:${PORT}`;       // Google settings on
const PORT_PLAIN = 3208; const PLAIN = process.env.ADDRESS_MAP_PLAIN || `http://localhost:${PORT_PLAIN}`; // none, as every other walk
const SHOTS = process.env.RL_SHOTS || '';
const ONLY = (process.env.ADDRESS_MAP_ONLY || '').split(',').filter(Boolean);
const BAY = FAKE_PLACES[0]; const GEORGIA = FAKE_PLACES[1];
// The form's own line (components/listings/ListingSetupModal.js NO_MAP_LINE; tests/places.test.mjs holds the two equal).
const NO_MAP_LINE = 'No map for this address. Pick a suggestion to add one.';
const servers = [];
let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
const stopAll = () => { for (const s of servers) { try { process.kill(-s.pid); } catch (e) { /* gone */ } } for (const port of [PORT, PORT_PLAIN]) for (const pid of listeners(port)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } };
const start = async (port, env) => {
  const p = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(port), 'prod', '3'], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(p, 'the fake stack server'); servers.push(p);
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); p.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); p.on('exit', (c) => { clearTimeout(t); rej(new Error(`the fake stack server exited ${c}`)); }); });
};
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.ADDRESS_MAP_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(stopAll);
  for (const port of [PORT, PORT_PLAIN]) for (const pid of listeners(port)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  walkStep('building the fake stack with the fake Google settings');
  await fakeBuild(PORT, FAKE_GOOGLE_ENV); // a build of its own: the settings are part of the browser's code
  walkStep('the fake stack with no Google setting');
  await fakeBuild(PORT_PLAIN); // the run's shared build, copied
  walkStep('starting the two fake stack servers');
  await start(PORT, FAKE_GOOGLE_ENV);
  await start(PORT_PLAIN, { NEXT_PUBLIC_GOOGLE_MAPS_KEY: '', NEXT_PUBLIC_GOOGLE_MAP_ID: '' });
}, { timeout: START_TIMEOUT + 900000 });
after(async () => {
  leaveTurn();
  if (!process.env.ADDRESS_MAP_BASE) stopAll();
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path, base = BASE) => fetch(`${base}${path}`).then((r) => r.json());
const listings = async (base = BASE) => (await fake('/__fake/rows?table=listings', base)).rows;
const LOCATION = ['city', 'province', 'postal_code', 'latitude', 'longitude', 'place_id'];
const placed = (p) => ({ city: p.components.find((c) => c.types.includes('locality')).longText, province: p.components.find((c) => c.types.includes('administrative_area_level_1')).shortText, postal_code: p.components.find((c) => c.types.includes('postal_code')).longText, latitude: Math.round(p.lat * 1e7) / 1e7, longitude: Math.round(p.lng * 1e7) / 1e7, place_id: p.id });
const where = (row) => Object.fromEntries(LOCATION.map((c) => [c, row[c] ?? null]));
const NOWHERE = Object.fromEntries(LOCATION.map((c) => [c, null]));
// The fixture's first listing as a realtor picked it: the street line, the place, four photos and a
// description, so the map starts well below a short screen.
const SEED = { ...placed(FAKE_PLACES[0]), address: FAKE_PLACES[0].main, name: FAKE_PLACES[0].main, unit: null, description: 'Bright corner unit, five minutes from the subway, with a balcony that looks over the lake. Heat and water are included. Viewings on weekday evenings and on Saturday mornings, by appointment with the listing realtor.' };
const seed = (base = BASE, over = SEED) => fake(`/__fake/state?listing=L1&set=${encodeURIComponent(JSON.stringify(over))}`, base);

// A context of this walk: the guard first, then Google answered in the browser (unless a step wants
// Google out of reach, or the server has no key and must ask for nothing).
const context = async (browser, width, height, { phone = false, dark = false, ua = null, google = true, base = BASE } = {}) => {
  const ctx = await browser.newContext({ baseURL: base, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: ua || IPHONE, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const guard = await blockSupabase(ctx);
  if (google) await fakeGoogle(ctx, guard);
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  return { ctx, page, guard, errors };
};
const done = async ({ ctx, errors }, at) => {
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${at}: no page error`);
  noSupabaseLeft(ctx, at);
  await ctx.close();
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const press = async (page, phone, loc) => { if (phone) await loc.tap(); else await loc.click(); };
const scripts = (page) => page.locator('script[data-google-maps]').count();
const options = (page) => page.locator('[data-address-option]').evaluateAll((els) => els.map((e) => [e.querySelector('.af-main').textContent, (e.querySelector('.af-rest') || {}).textContent || '']));
const field = (page) => page.locator('#lf-address');
const combo = (page) => field(page).evaluate((el) => ({ role: el.getAttribute('role'), expanded: el.getAttribute('aria-expanded'), controls: el.getAttribute('aria-controls'), active: el.getAttribute('aria-activedescendant'), auto: el.getAttribute('autocomplete'), list: el.getAttribute('aria-autocomplete') }));
const listOpen = (page) => page.locator('#lf-address-list').evaluate((el) => !el.hidden && el.getClientRects().length > 0);

async function openNew(page, phone) {
  await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => { try { for (const k of Object.keys(window.localStorage)) if (k.startsWith('rl-listing-draft')) window.localStorage.removeItem(k); } catch (e) { /* none */ } });
  const open = page.locator(phone ? '[data-tab-new]' : '[data-shell-new]').first();
  await open.waitFor({ timeout: 60000 }); await page.waitForTimeout(300);
  await press(page, phone, open);
  await page.locator('.lf-panel [data-listing-form]').waitFor({ timeout: 30000 });
  await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
}
async function openEdit(page, id) {
  await page.goto(`/listing/${id}`, { waitUntil: 'load', timeout: 120000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
}
// Everything after the address that a listing needs to save.
async function fillRest(page, phone) {
  if (phone) { await page.getByRole('button', { name: 'Continue' }).tap(); await page.waitForTimeout(300); }
  await page.locator('#lf-rent').fill('2600');
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.waitForTimeout(120);
  await press(page, phone, page.locator('[data-chips="lf-beds"] [data-chip="2"]'));
  await press(page, phone, page.locator('[data-chips="lf-baths"] [data-chip="1"]'));
  if (phone) { await page.getByRole('button', { name: 'Continue' }).tap(); await page.waitForTimeout(300); }
  await page.locator('#lf-landlord-name').fill('Pat Owner');
  await page.locator('#lf-landlord-email').fill('pat@example.com');
}
async function create(page, phone) {
  const had = (await listings()).map((l) => l.id);
  await press(page, phone, page.getByRole('button', { name: 'Create listing' }));
  await page.locator('[data-listing-done]').waitFor({ timeout: 60000 });
  const made = (await listings()).filter((l) => !had.includes(l.id));
  assert.equal(made.length, 1, 'one listing was made');
  return made[0];
}
// Typed as a person types, a key at a time, then the search's answer is waited for.
async function type(page, text, { expect = null } = {}) {
  await field(page).click(); await field(page).pressSequentially(text, { delay: 25 });
  if (expect != null) await page.waitForFunction((n) => document.querySelectorAll('[data-address-option]').length === n && (n === 0 || !document.getElementById('lf-address-list').hidden), expect, { timeout: 15000 });
}
const searched = async (page, n) => { await page.waitForFunction((k) => window.__fakeGoogle && window.__fakeGoogle.searches.length >= k, n, { timeout: 15000 }); return googleLog(page); };

// ── the search: the list, the keyboard, the screen reader, one session ──────────────────────────
async function theSearch(browser, tag, { width, height, phone }) {
  const at = `${tag} ${width}, the search`;
  const c = await context(browser, width, height, { phone }); const { page } = c;
  await openNew(page, phone);
  assert.equal(await scripts(page), 0, `${at}: nothing of Google's loads with the form`);
  assert.equal(await googleLog(page), null, `${at}: and nothing was asked of it`);
  let k = await combo(page);
  assert.deepEqual([k.role, k.expanded, k.controls, k.list, k.auto], ['combobox', 'false', 'lf-address-list', 'list', 'off'], `${at}: the field is a combobox, closed, and the browser's own address list is off`);
  assert.equal(await page.locator('label.lf-field[for="lf-address"] #lf-address').count(), 1, `${at}: inside its own label, as the form's fields are`);
  await type(page, '88', {}); await page.waitForTimeout(400);
  assert.equal(await scripts(page), 0, `${at}: two characters ask nothing`);
  await type(page, ' B', { expect: 1 });
  assert.equal(await scripts(page), 1, `${at}: the script loads once the realtor has typed three characters`);
  let log = await googleLog(page);
  assert.match(log.src, new RegExp(`^https://maps\\.googleapis\\.com/maps/api/js\\?key=${FAKE_MAPS_KEY}&`), `${at}: the Maps script, with the public key`);
  assert.deepEqual(log.libs, ['places'], `${at}: only the places library is asked for by the form`);
  assert.deepEqual(log.maps, [], `${at}: no map is made by the form`);
  const first = log.searches[log.searches.length - 1];
  assert.deepEqual([first.input, first.regions, first.types, first.token], ['88 B', ['ca'], ['street_address', 'premise', 'subpremise'], 1], `${at}: Canada, street addresses, the first session`);
  assert.deepEqual(await options(page), [[BAY.main, BAY.rest]], `${at}: the suggestion, its street line over its city`);
  k = await combo(page);
  assert.deepEqual([k.expanded, k.active], ['true', null], `${at}: the list is open and nothing is marked yet`);
  assert.equal(await page.locator('#lf-address-list').getAttribute('role'), 'listbox'); assert.equal(await page.locator('[data-address-option]').first().getAttribute('role'), 'option');
  assert.equal(await page.locator('#lf-address-list .af-by').textContent(), 'Powered by Google', `${at}: Google is named beside its suggestions`);
  assert.equal((await page.locator('[data-address-search] [role=status]').textContent()).trim(), '1 address found. Use the arrow keys to choose one.', `${at}: the count is said`);
  // Ours, not Google's widget: the list is the form's own element in the form's own look.
  const look = await page.locator('#lf-address-list').evaluate((el) => { const cs = getComputedStyle(el); const input = document.getElementById('lf-address').getBoundingClientRect(); const r = el.getBoundingClientRect(); const opt = el.querySelector('[data-address-option]').getBoundingClientRect(); return { pac: document.querySelectorAll('.pac-container, gmp-place-autocomplete, gmp-basic-place-autocomplete').length, radius: cs.borderRadius, border: cs.borderTopWidth, left: Math.round(r.left - input.left), width: Math.round(r.width - input.width), under: Math.round(r.top - input.bottom), option: Math.round(opt.height), font: getComputedStyle(el.querySelector('.af-main')).fontFamily, inputFont: getComputedStyle(document.getElementById('lf-address')).fontFamily }; });
  assert.equal(look.pac, 0, `${at}: Google's own widget is not on the page`);
  assert.deepEqual([look.left, look.width, look.border, look.radius], [0, 0, '1px', '12px'], `${at}: the list is the field's width, under it, with the form's border and corner (${JSON.stringify(look)})`);
  assert.ok(look.under >= 4 && look.under <= 8, `${at}: just under the field (${look.under})`);
  assert.ok(look.option >= 44, `${at}: a suggestion is a full size target (${look.option})`);
  assert.equal(look.font, look.inputFont, `${at}: in the form's own type`);
  await shot(page, `${tag}-${width}-dropdown`);
  // More typing is the same session; the keyboard moves through the list.
  await type(page, 'a', {}); log = await searched(page, log.searches.length + 1);
  assert.equal(log.searches[log.searches.length - 1].token, 1, `${at}: the next keys search in the same session`);
  assert.equal(log.tokens, 1);
  await page.waitForFunction(() => document.querySelectorAll('[data-address-option]').length === 1);
  await field(page).press('ArrowDown');
  k = await combo(page);
  assert.equal(k.active, 'lf-address-list-0', `${at}: Down marks the first suggestion`);
  assert.equal(await page.locator('#lf-address-list-0').getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'lf-address', `${at}: the focus stays in the field`);
  // Escape closes the list and leaves the form open.
  await field(page).press('Escape'); await page.waitForTimeout(200);
  assert.equal(await listOpen(page), false, `${at}: Escape closes the list`);
  assert.equal(await page.locator('.lf-panel [data-listing-form]').count(), 1, `${at}: and the form stays open`);
  assert.equal(await field(page).inputValue(), '88 Ba', `${at}: with what was typed`);
  await field(page).press('ArrowDown'); await field(page).press('ArrowUp'); await field(page).press('ArrowDown');
  assert.equal((await combo(page)).active, 'lf-address-list-0', `${at}: Down opens it again and the arrows wrap`);
  await field(page).press('Enter');
  await page.waitForFunction(() => window.__fakeGoogle.details.length === 1, null, { timeout: 15000 });
  await page.waitForTimeout(250);
  assert.equal(await field(page).inputValue(), BAY.main, `${at}: Enter picks it: the street line fills the field`);
  assert.equal(await listOpen(page), false, `${at}: the list closes`);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'lf-address', `${at}: Enter on a suggestion does not move on to the next field`);
  log = await googleLog(page);
  assert.deepEqual(log.details, [{ id: BAY.id, fields: ['id', 'formattedAddress', 'addressComponents', 'location'], token: 1 }], `${at}: the pick asks for the place in the session of its search: one session`);
  assert.equal(await page.locator('[data-no-map]').count(), 0, `${at}: a picked address has no warning`);
  assert.equal(await page.locator('#lf-unit').inputValue(), '', `${at}: the unit stays its own field, untouched`);
  await page.locator('#lf-unit').fill('4B');
  assert.equal(await page.locator('[data-no-map]').count(), 0, `${at}: and none after leaving the field`);
  await fillRest(page, phone);
  const row = await create(page, phone);
  assert.deepEqual([row.address, row.unit, row.name], [BAY.main, '4B', BAY.main], `${at}: saved with the street line as its address and the unit beside it`);
  assert.deepEqual(where(row), placed(BAY), `${at}: and its city, province, postal code, point and place id`);
  assert.equal(c.guard.googleKept() >= 1, true, `${at}: Google was answered in the browser`);
  await done(c, at);
  return row.id;
}

// ── typed: an address Google does not know saves as typed, with one quiet line ──────────────────
async function typed(browser, tag, { width, height, phone }) {
  const at = `${tag} ${width}, typed`;
  const c = await context(browser, width, height, { phone }); const { page } = c;
  await openNew(page, phone);
  const address = `${width} Nowhere ${tag === 'wk' ? 'Lane' : 'Road'}`;
  await type(page, address, {});
  let log = await searched(page, 1); await page.waitForTimeout(400);
  assert.equal(await page.locator('[data-address-option]').count(), 0, `${at}: Google finds nothing`);
  assert.equal(await listOpen(page), false, `${at}: so no list opens`);
  assert.equal((await page.locator('[data-address-search] [role=status]').textContent()).trim(), 'No address found. It saves as typed.', `${at}: and that is said`);
  assert.equal(await page.locator('[data-no-map]').count(), 0, `${at}: nothing warns while the realtor is still typing`);
  await page.locator('#lf-unit').focus(); await page.waitForTimeout(250);
  const line = page.locator('[data-no-map]');
  assert.equal((await line.textContent()).trim(), NO_MAP_LINE, `${at}: one quiet line says the listing has no map`);
  const quiet = await line.evaluate((el) => { const cs = getComputedStyle(el); const err = document.createElement('span'); err.className = 'lf-err'; el.parentElement.appendChild(err); const danger = getComputedStyle(err).color; err.remove(); return { role: el.getAttribute('role'), color: cs.color, danger, size: parseFloat(cs.fontSize), described: document.getElementById('lf-address').getAttribute('aria-describedby'), invalid: document.getElementById('lf-address').getAttribute('aria-invalid') }; });
  assert.ok(!quiet.role && quiet.color !== quiet.danger && quiet.size <= 15 && quiet.invalid == null, `${at}: quiet: no alert, not the error colour, small, the field not marked wrong (${JSON.stringify(quiet)})`);
  assert.equal(quiet.described, 'lf-address-nomap', `${at}: and it describes the field`);
  // Even lines: no line of it ends on a word alone, and no line is much shorter than the other.
  const orphans = (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => /lf-hint/.test(o));
  assert.deepEqual(orphans, [], `${at}: the line leaves no word alone`);
  const rows = await line.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const tops = new Map(); for (const b of r.getClientRects()) { const t = Math.round(b.top); tops.set(t, (tops.get(t) || 0) + b.width); } return [...tops.values()].map(Math.round); });
  assert.ok(rows.length <= 2, `${at}: one or two lines (${rows})`);
  if (rows.length === 2) assert.ok(Math.min(...rows) / Math.max(...rows) >= 0.6, `${at}: two lines of about the same length (${rows})`);
  await shot(page, `${tag}-${width}-typed`);
  await fillRest(page, phone);
  const row = await create(page, phone);
  assert.equal(row.address, address, `${at}: the listing saves as typed`);
  assert.deepEqual(where(row), NOWHERE, `${at}: with no place`);
  log = await googleLog(page);
  assert.deepEqual(log.details, [], `${at}: no place was asked for`);
  // Its page: no map, and no gap where one would be.
  await page.goto(`/listing/${row.id}`, { waitUntil: 'load', timeout: 120000 });
  await page.locator('h1').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(600);
  assert.equal(await page.locator('[data-listing-map]').count(), 0, `${at}: the listing's page shows no map`);
  await done(c, at);
  return row.id;
}

// The frame of a map on the page, and where the block after it starts.
const frameOf = (page, after) => page.evaluate((sel) => {
  const map = document.querySelector('[data-listing-map]'); if (!map) return null;
  const frame = map.querySelector('.lm-frame'); const r = frame.getBoundingClientRect(); const cs = getComputedStyle(frame);
  const next = sel ? document.querySelector(sel) : map.nextElementSibling; const prev = map.previousElementSibling;
  const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); return Math.round(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]); };
  return { state: map.dataset.mapState, width: Math.round(r.width), height: Math.round(r.height), radius: cs.borderRadius, border: cs.borderTopWidth, shadow: cs.boxShadow !== 'none', dark: lum(cs.backgroundColor), column: Math.round(map.parentElement.getBoundingClientRect().width - parseFloat(getComputedStyle(map.parentElement).paddingLeft) - parseFloat(getComputedStyle(map.parentElement).paddingRight)), top: Math.round(r.top + window.scrollY), nextTop: next ? Math.round(next.getBoundingClientRect().top + window.scrollY) : null, prevBottom: prev ? Math.round(prev.getBoundingClientRect().bottom + window.scrollY) : null, height0: Math.round(document.documentElement.scrollHeight) };
}, after || null);
// What the map was asked to be, and what is on it.
async function theMapItself(page, at, place) {
  await page.waitForFunction(() => { const m = document.querySelector('[data-listing-map]'); return m && m.dataset.mapState === 'ready'; }, null, { timeout: 20000 });
  const log = await googleLog(page);
  assert.equal(log.maps.length, 1, `${at}: one map`);
  const o = log.maps[0].options;
  assert.deepEqual([o.mapId, o.colorScheme, o.renderingType, o.zoom, o.tilt, o.heading], [FAKE_MAP_ID, 'DARK', 'VECTOR', 17, 55, 0], `${at}: the Map ID's dark style, a vector map, zoom 17, tilted 55 degrees`);
  assert.deepEqual(o.center, { lat: Math.round(place.lat * 1e7) / 1e7, lng: Math.round(place.lng * 1e7) / 1e7 }, `${at}: centred on the building`);
  assert.equal(o.gestureHandling, 'cooperative', `${at}: one finger scrolls the page, two move the map`);
  assert.deepEqual([o.disableDefaultUI, o.fullscreenControl, o.streetViewControl, o.mapTypeControl, o.zoomControl, o.clickableIcons], [true, false, false, false, false, false], `${at}: no full screen button, no street view, no map type control`);
  assert.ok(log.libs.includes('maps') && log.libs.includes('marker'), `${at}: the map and marker libraries`);
  assert.deepEqual(log.markers, [{ position: o.center, title: log.markers[0].title, own: true }], `${at}: one marker, our own, on the building`);
  const pin = await page.evaluate(() => { const pins = document.querySelectorAll('[data-fake-map] [data-map-pin]'); const p = pins[0]; const path = p && p.querySelector('path'); const r = p.getBoundingClientRect(); const f = document.querySelector('.lm-frame').getBoundingClientRect(); return { pins: pins.length, markers: document.querySelectorAll('[data-fake-marker]').length, fill: path && getComputedStyle(path).fill, glow: getComputedStyle(p.querySelector('svg')).filter, tipX: Math.round(r.left + r.width / 2 - (f.left + f.width / 2)), tipY: Math.round(r.bottom - (f.top + f.height / 2)), imgs: document.querySelectorAll('[data-fake-map] img').length }; });
  assert.deepEqual([pin.pins, pin.markers, pin.imgs], [1, 1, 0], `${at}: the white pin is the only marker on the map`);
  assert.equal(pin.fill, 'rgb(255, 255, 255)', `${at}: the pin is white`);
  assert.match(pin.glow, /drop-shadow/, `${at}: with a soft glow`);
  assert.deepEqual([pin.tipX, pin.tipY], [0, 0], `${at}: its tip on the exact point, the centre of the map`);
  assert.equal(log.maps[0].height, (await frameOf(page)).height, `${at}: the map fills its frame`);
  return log;
}

// ── the map on the apply page: held space, near the screen, the frame, the pin, both themes ────
async function applyMap(browser, tag, { width, height, phone, dark }) {
  const at = `${tag} ${width}${dark ? ' dark' : ''}, the apply page`;
  // A short screen, so the map starts well below it.
  const SHORT = 200;
  const c = await context(browser, width, SHORT, { phone, dark }); const { page } = c;
  await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
  await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
  if (dark) assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', `${at}: the app is in its dark theme`);
  const before = await frameOf(page, '.mp-stack');
  assert.ok(before, `${at}: the map's frame is on the page`);
  assert.ok(before.top > SHORT + 400, `${at}: and starts more than 400px below the screen (${before.top})`);
  assert.equal(before.state, 'still', `${at}: far from the screen the map has not been asked for`);
  assert.equal(await scripts(page), 0, `${at}: and no Google script has loaded`);
  // Between the listing's details and the application.
  const order = await page.evaluate(() => { const m = document.querySelector('[data-listing-map]'); const name = (el) => [...el.classList].find((k) => /^mp-(ink|stack)$/.test(k)) || el.className; return [name(m.previousElementSibling), name(m.nextElementSibling)]; });
  assert.deepEqual(order, ['mp-ink', 'mp-stack'], `${at}: under the listing's details, above the application`);
  assert.deepEqual([before.top - before.prevBottom, before.nextTop - (before.top + before.height)], [32, 32], `${at}: with the page's own gap above and below`);
  // The frame: the listing card's, the column's width, its height held before anything loads.
  assert.equal(before.height, width >= 640 ? 320 : 220, `${at}: ${width >= 640 ? 320 : 220}px tall`);
  assert.equal(before.width, before.column, `${at}: the full width of its column (${before.width})`);
  assert.deepEqual([before.radius, before.border, before.shadow], ['24px', '0px', true], `${at}: the listing card's corner, no border, its depth`);
  assert.ok(before.dark <= 24, `${at}: an instrument surface, near black in this theme too (${before.dark})`);
  const link = page.locator('[data-open-maps]');
  assert.equal((await link.textContent()).trim(), 'Open in Maps');
  assert.ok((await link.boundingBox()).height >= 44, `${at}: Open in Maps is a full size target`);
  assert.deepEqual([await link.getAttribute('target'), await link.getAttribute('rel')], ['_blank', 'noopener noreferrer']);
  // Near the screen: the script loads, the map takes the frame, and nothing on the page moves.
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), before.top - 200);
  await theMapItself(page, at, BAY);
  assert.equal(await scripts(page), 1, `${at}: the script loaded when the frame came near`);
  const afterLoad = await frameOf(page, '.mp-stack');
  assert.deepEqual([afterLoad.top, afterLoad.height, afterLoad.width, afterLoad.nextTop, afterLoad.height0], [before.top, before.height, before.width, before.nextTop, before.height0], `${at}: nothing moved while it loaded: the frame, the application under it and the page's length are where they were`);
  // For a picture only: a screen of the usual height, the map in the middle of it.
  if (SHOTS) { await page.setViewportSize({ width, height: phone ? 844 : 900 }); await page.evaluate(() => { const m = document.querySelector('[data-listing-map]'); window.scrollTo({ top: Math.max(0, m.getBoundingClientRect().top + window.scrollY - (window.innerHeight - m.getBoundingClientRect().height) / 2), behavior: 'instant' }); }); await page.waitForTimeout(500); }
  await shot(page, `${tag}-${width}-apply${dark ? '-dark' : '-light'}`);
  await done(c, at);
}

// ── Open in Maps: the phone's own maps app ──────────────────────────────────────────────────────
async function openInMaps(browser, tag) {
  for (const [name, ua, expect] of [['an iPhone', IPHONE, /^https:\/\/maps\.apple\.com\/\?q=88%20Bay%20Street%2C%20Toronto%2C%20ON%20M5J%200B5&ll=43\.6426123,-79\.3776123$/], ['an Android phone', ANDROID, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=88%20Bay%20Street%2C%20Toronto%2C%20ON%20M5J%200B5&query_place_id=ChIJfake88BayToronto$/]]) {
    const at = `${tag} ${name}, Open in Maps`;
    const c = await context(browser, 390, 844, { phone: true, ua }); const { page } = c;
    await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
    await page.locator('[data-open-maps]').waitFor({ timeout: 60000 }); await page.waitForTimeout(300);
    assert.match(await page.locator('[data-open-maps]').getAttribute('href'), expect, `${at}: the address and the point, in that phone's maps app`);
    await done(c, at);
  }
}

// ── the realtor's listing page, and an edit: the saved address, the same search, the point gone ─
async function listingPage(browser, tag, id, { width, height, dark, phone = false }) {
  const at = `${tag} ${width}${dark ? ' dark' : ''}, the listing page`;
  const c = await context(browser, width, height, { dark, phone }); const { page } = c;
  await page.goto(`/listing/${id}`, { waitUntil: 'load', timeout: 120000 });
  await page.locator('[data-listing-map]').waitFor({ timeout: 60000 }); await page.evaluate(() => document.fonts.ready);
  const log = await theMapItself(page, at, BAY);
  assert.match(log.markers[0].title, /88 Bay Street, Unit 4B/, `${at}: the pin is named for the listing`);
  const f = await frameOf(page);
  assert.deepEqual([f.height, f.radius, f.border, f.shadow], [width >= 640 ? 320 : 220, '24px', '0px', true], `${at}: ${width >= 640 ? '320px tall on a desktop' : '220px tall on a phone'}, the listing card's frame`);
  assert.equal(f.width, f.column, `${at}: the full width of its column`);
  assert.ok(f.dark <= 24, `${at}: near black in this theme too (${f.dark})`);
  const under = await page.evaluate(() => { const cards = document.querySelectorAll('.lv-main > section.rl-card'); const m = document.querySelector('[data-listing-map] .lm-frame').getBoundingClientRect(); return [Math.round(m.top - cards[0].getBoundingClientRect().bottom), Math.round(cards[1].getBoundingClientRect().top - m.bottom)]; });
  assert.deepEqual(under, [32, 32], `${at}: under the header card and above the applicants, with the page's gap on each side`);
  if (SHOTS) { await page.evaluate(() => { const m = document.querySelector('[data-listing-map]'); window.scrollTo({ top: Math.max(0, m.getBoundingClientRect().top + window.scrollY - (window.innerHeight - m.getBoundingClientRect().height) / 2), behavior: 'instant' }); }); await page.waitForTimeout(400); }
  await shot(page, `${tag}-${width}-listing${dark ? '-dark' : '-light'}`);
  await done(c, at);
}
async function edit(browser, tag, id) {
  const at = `${tag} 1280, an edit`;
  const c = await context(browser, 1280, 900); const { page } = c;
  await openEdit(page, id);
  assert.equal(await field(page).inputValue(), BAY.main, `${at}: the form opens with the saved address`);
  assert.equal(await page.locator('#lf-unit').inputValue(), '4B');
  assert.equal(await page.locator('[data-no-map]').count(), 0, `${at}: and no warning: the listing has its place`);
  // Changing it runs the same search; a click picks.
  await field(page).fill(''); await type(page, '885', { expect: 1 });
  assert.deepEqual(await options(page), [[GEORGIA.main, GEORGIA.rest]], `${at}: the same list`);
  await page.locator('[data-address-option]').first().click();
  await page.waitForFunction(() => window.__fakeGoogle.details.length === 1, null, { timeout: 15000 }); await page.waitForTimeout(250);
  assert.equal(await field(page).inputValue(), GEORGIA.main, `${at}: a click picks: the new street line`);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'lf-address', `${at}: the field keeps the focus`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.locator('[data-listing-form]').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
  await page.waitForFunction((main) => document.querySelector('h1') && document.querySelector('h1').textContent.includes(main), GEORGIA.main, { timeout: 30000 });
  let row = (await listings()).find((l) => l.id === id);
  assert.deepEqual([row.address, row.unit, row.name], [GEORGIA.main, '4B', GEORGIA.main], `${at}: saved, and the name that was the address follows it`);
  assert.deepEqual(where(row), placed(GEORGIA), `${at}: with the new place, the province British Columbia`);
  // The map on the page moves to the new building; still one marker.
  await page.waitForFunction(() => window.__fakeGoogle.centers.length >= 1, null, { timeout: 15000 });
  let log = await googleLog(page);
  assert.deepEqual(log.centers[log.centers.length - 1], { lat: GEORGIA.lat, lng: GEORGIA.lng }, `${at}: the map moves to the new building`);
  assert.deepEqual([log.maps.length, log.markers.length, log.markers[0].position], [1, 1, { lat: GEORGIA.lat, lng: GEORGIA.lng }], `${at}: the same map and the same one pin, moved`);
  // Typed over by hand: the point goes, and the map with it, leaving no gap.
  const between = () => page.evaluate(() => { const cards = document.querySelectorAll('.lv-main > section.rl-card'); return Math.round(cards[1].getBoundingClientRect().top - cards[0].getBoundingClientRect().bottom); });
  const withMap = await between();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 }); await page.waitForTimeout(300);
  await field(page).fill('7 Typed Road');
  await page.waitForTimeout(500);
  assert.equal((await page.locator('[data-no-map]').textContent()).trim(), NO_MAP_LINE, `${at}: an address typed over the saved one says it has no map`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForFunction(() => document.querySelector('h1') && document.querySelector('h1').textContent.includes('7 Typed Road'), null, { timeout: 30000 });
  row = (await listings()).find((l) => l.id === id);
  assert.equal(row.address, '7 Typed Road'); assert.deepEqual(where(row), NOWHERE, `${at}: the place is cleared with the address`);
  await page.waitForFunction(() => !document.querySelector('[data-listing-map]'), null, { timeout: 15000 });
  const gap = await between();
  assert.equal(gap, 32, `${at}: the map is gone and the applicants sit under the header card with the page's one gap (${gap}, ${withMap} with the map)`);
  assert.equal(withMap, 32 + 320 + 32, `${at}: where the map was it took its own height and one more gap`);
  await done(c, at);
}

// ── no point: no map and no gap, on both pages ──────────────────────────────────────────────────
async function noPoint(browser, tag) {
  const at = `${tag}, a listing with no point`;
  await seed(BASE, NOWHERE);
  try {
    const c = await context(browser, 390, 844, { phone: true }); const { page } = c;
    await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
    await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await page.waitForTimeout(600);
    assert.equal(await page.locator('[data-listing-map]').count(), 0, `${at}: the apply page shows no map`);
    const gap = await page.evaluate(() => { const ink = document.querySelector('.mp-ink'); return [[...ink.nextElementSibling.classList].find((k) => k === 'mp-stack') || ink.nextElementSibling.className, Math.round(ink.nextElementSibling.getBoundingClientRect().top - ink.getBoundingClientRect().bottom)]; });
    assert.deepEqual(gap, ['mp-stack', 32], `${at}: the application follows the details with the page's one gap`);
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })); await page.waitForTimeout(300);
    assert.equal(await scripts(page), 0, `${at}: and nothing of Google's is asked for`);
    await done(c, at);
  } finally { await seed(); }
}

// ── before db/032: a pick saves the street line and nothing else ────────────────────────────────
async function before032(browser, tag) {
  const at = `${tag}, before db/032`;
  await fake('/__fake/state?location=0');
  try {
    const c = await context(browser, 1280, 900); const { page } = c;
    await openNew(page, false);
    await type(page, '2150', { expect: 1 });
    await page.locator('[data-address-option]').first().click();
    await page.waitForFunction(() => window.__fakeGoogle.details.length === 1, null, { timeout: 15000 }); await page.waitForTimeout(250);
    assert.equal(await field(page).inputValue(), FAKE_PLACES[2].main, `${at}: the search still fills the street line`);
    await fillRest(page, false);
    const row = await create(page, false);
    assert.equal(row.address, FAKE_PLACES[2].main, `${at}: the listing saves`);
    assert.deepEqual(LOCATION.filter((k) => k in row), [], `${at}: with no location column written`);
    await page.goto(`/listing/${row.id}`, { waitUntil: 'load', timeout: 120000 });
    await page.locator('h1').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(600);
    assert.equal(await page.locator('[data-listing-map]').count(), 0, `${at}: and its page shows no map`);
    await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
    await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-listing-map]').count(), 0, `${at}: the apply page opens as before, with no map`);
    await done(c, at);
  } finally { await fake('/__fake/state?location=1'); await seed(); }
}

// ── Google out of reach: a text field that saves as typed, and the map's still frame ───────────
async function unreachable(browser, tag) {
  const at = `${tag}, Google out of reach`;
  const c = await context(browser, 1280, 900, { google: false }); const { page, guard } = c;
  await openNew(page, false);
  await type(page, '88 Bay Street', {}); await page.waitForTimeout(900);
  assert.ok(guard.googleKept() >= 1, `${at}: the script was asked for and stopped in the browser`);
  assert.equal(await listOpen(page), false, `${at}: no list opens`);
  assert.equal(await field(page).inputValue(), '88 Bay Street', `${at}: what was typed stays`);
  await fillRest(page, false);
  const row = await create(page, false);
  assert.equal(row.address, '88 Bay Street'); assert.deepEqual(where(row), NOWHERE, `${at}: the listing saves as typed, with no place`);
  await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
  await page.locator('[data-listing-map]').waitFor({ timeout: 60000 });
  await page.locator('[data-listing-map]').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('[data-listing-map]').dataset.mapState === 'failed', null, { timeout: 20000 });
  const still = await page.evaluate(() => { const m = document.querySelector('[data-listing-map]'); const s = m.querySelector('.lm-still'); return { height: Math.round(m.querySelector('.lm-frame').getBoundingClientRect().height), shown: getComputedStyle(s).opacity, pin: !!s.querySelector('svg'), link: m.querySelector('[data-open-maps]').getAttribute('href') }; });
  assert.deepEqual([still.height, still.shown, still.pin], [320, '1', true], `${at}: the map keeps its frame and its still face, the pin on the dark surface`);
  assert.match(still.link, /^https:\/\/(maps\.apple\.com|www\.google\.com\/maps)/, `${at}: and Open in Maps still works`);
  assert.deepEqual(c.errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${at}: nothing breaks`);
  await done(c, at);
}

// ── no key: the plain field and no map ──────────────────────────────────────────────────────────
async function noKey(browser, tag) {
  const at = `${tag}, no key`;
  await fake('/__fake/state?feedback=1&location=1', PLAIN);
  await seed(PLAIN); await fake('/__fake/photos?listing=L1&n=4', PLAIN);
  const c = await context(browser, 1280, 900, { google: false, base: PLAIN }); const { page, guard } = c;
  await openNew(page, false);
  const k = await combo(page);
  assert.deepEqual([k.role, k.expanded, k.controls, k.auto], [null, null, null, 'street-address'], `${at}: the plain text field, as it always was`);
  assert.equal(await page.locator('[data-address-search]').count(), 0, `${at}: with no list beside it`);
  await type(page, '88 Bay Street', {}); await page.locator('#lf-unit').focus(); await page.waitForTimeout(700);
  assert.equal(await page.locator('[data-no-map]').count(), 0, `${at}: and no line about a map`);
  assert.deepEqual([guard.googleKept(), await scripts(page)], [0, 0], `${at}: typing asks nothing of Google`);
  await fillRest(page, false);
  const had = (await listings(PLAIN)).map((l) => l.id);
  await page.getByRole('button', { name: 'Create listing' }).click();
  await page.locator('[data-listing-done]').waitFor({ timeout: 60000 });
  const row = (await listings(PLAIN)).find((l) => !had.includes(l.id));
  assert.equal(row.address, '88 Bay Street', `${at}: the listing saves as typed`); assert.deepEqual(where(row), NOWHERE);
  // A listing that has a point: still no map, and no gap, on both pages.
  await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
  await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await page.waitForTimeout(600);
  assert.equal(await page.locator('[data-listing-map]').count(), 0, `${at}: the apply page of a listing with a point shows no map`);
  assert.deepEqual(await page.evaluate(() => { const ink = document.querySelector('.mp-ink'); return [[...ink.nextElementSibling.classList].find((k) => k === 'mp-stack') || ink.nextElementSibling.className, Math.round(ink.nextElementSibling.getBoundingClientRect().top - ink.getBoundingClientRect().bottom)]; }), ['mp-stack', 32], `${at}: and leaves no gap`);
  await page.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  await page.locator('h1').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(600);
  assert.equal(await page.locator('[data-listing-map]').count(), 0, `${at}: nor does its listing page`);
  assert.deepEqual([guard.googleKept(), await scripts(page)], [0, 0], `${at}: and nothing was asked of Google anywhere`);
  await done(c, at);
}

async function walk(browserType, launch, tag) {
  await fake('/__fake/state?feedback=1&location=1');
  await seed(); await fake('/__fake/photos?listing=L1&n=4');
  for (const path of ['/dashboard', `/apply/${INVITE_TOKEN}`, '/listing/L1']) await fetch(`${BASE}${path}`).catch(() => null); // warm the routes
  const browser = await browserType.launch(launch);
  const ran = (key) => !ONLY.length || ONLY.includes(key);
  try {
    let id = null;
    if (ran('search')) { walkStep(`${tag}: the search at 1280`); id = await theSearch(browser, tag, { width: 1280, height: 900, phone: false }); }
    if (ran('search')) { walkStep(`${tag}: the search at 390`); await theSearch(browser, tag, { width: 390, height: 844, phone: true }); }
    if (ran('typed')) { walkStep(`${tag}: an address typed by hand`); for (const [width, height, phone] of [[390, 844, true], [320, 640, true], [1440, 900, false], [1920, 1080, false]]) await typed(browser, tag, { width, height, phone }); }
    if (ran('apply')) { walkStep(`${tag}: the map on the apply page`); for (const [width, phone, dark] of [[390, true, false], [390, true, true], [1280, false, false], [1280, false, true], [320, true, false]]) await applyMap(browser, tag, { width, height: 0, phone, dark }); }
    if (ran('apply')) { walkStep(`${tag}: Open in Maps`); await openInMaps(browser, tag); }
    if (ran('listing') && id) { walkStep(`${tag}: the map on the listing page`); await listingPage(browser, tag, id, { width: 1280, height: 900, dark: false }); await listingPage(browser, tag, id, { width: 1280, height: 900, dark: true }); await listingPage(browser, tag, id, { width: 390, height: 844, dark: false, phone: true }); await listingPage(browser, tag, id, { width: 390, height: 844, dark: true, phone: true }); }
    if (ran('listing') && id) { walkStep(`${tag}: an edit`); await edit(browser, tag, id); }
    if (ran('none')) { walkStep(`${tag}: a listing with no point`); await noPoint(browser, tag); }
    if (ran('before')) { walkStep(`${tag}: before db/032`); await before032(browser, tag); }
    if (ran('unreachable')) { walkStep(`${tag}: Google out of reach`); await unreachable(browser, tag); }
    if (ran('nokey')) { walkStep(`${tag}: no key`); await noKey(browser, tag); }
  } finally { await browser.close(); }
}

test('the address search and the map of the building, with Google answered in the browser, in WebKit', { timeout: 600000 }, async () => {
  requireWebkit(); // fails with the install line when the binary is missing, never skips
  await walk(pw.webkit, {}, 'wk');
});
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 600000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
