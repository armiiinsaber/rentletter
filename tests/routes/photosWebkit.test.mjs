// Listing photos, the property type, pets and Advanced settings on the real pages over the fake
// stack (tests/helpers/fakeNextServer.mjs on 3198), in WebKit and in Chrome:
//   the listing form at 1280: the property type before the bedrooms, each type with its own bedroom
//   and bathroom choices, a choice kept where the new type has it and cleared where it does not, a
//   room reading Private room; pets as two choices with a note of 140 characters at most and no
//   "No pets" anywhere; Advanced settings closed at the end with its one line, rent to income from 25
//   to 50 in steps of 5 and the line under it, and the route refusing anything else;
//   the photo grid: several photos picked at once, each resized in the browser to 2400 at most and
//   stored with no EXIF and no position, the cover marked, Make cover, Move up, Move down and Remove
//   in the menu, a mouse drag, a file over 20 MB refused with a line, a failed upload with Retry on
//   that photo alone, and the order kept in the database;
//   on a phone at 390: press and hold then drag reorders, and the menu still does;
//   the apply page: the cover at the top asked for first, the rest in a row with "1 of 8", nothing
//   moving while the photos load, the viewer over the whole screen with a swipe between photos, a
//   double tap and a pinch to zoom, and Close giving the focus back; in the installed app
//   (navigator.standalone), where the page itself never zooms (its viewport locked, the iOS gesture
//   events prevented, a quick second tap cancelled: components/themeHead.js), the viewer still zooms
//   its photo on a real double tap and on a pinch, and in Chrome on two real fingers; with no photos
//   no gallery;
//   a new listing: the type is asked for, the photos wait and upload once it is saved;
//   before db/028 has run: no type, no bathrooms, no photos, and the form saves as before;
//   and no line of the new words ends on a single word at 320, 390, 1440 and 1920.
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes the screenshots of the report there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { deflateSync, crc32 } from 'node:zlib';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { INVITE_TOKEN } from './fixture.mjs';
import { jpegMetadata, TOO_LARGE_MESSAGE, MAX_SOURCE_BYTES } from '../../lib/listingPhotos.js';
import { APP_VIEWPORT } from '../../components/themeHead.js';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
// A port, and so a compiled dev folder (.next-fake-3198), of its own.
const S = { port: 3198 };
const BASE = `http://localhost:${S.port}`;
const SHOTS = process.env.RL_SHOTS || '';
let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
const down = () => { if (S.proc) { try { process.kill(-S.proc.pid); } catch (e) { /* gone */ } S.proc = null; } for (const pid of listeners(S.port)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } };
const start = () => new Promise((res, rej) => {
  S.proc = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(S.port), 'dev', '3'], { cwd: ROOT, env: { ...process.env }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(S.proc, 'the fake stack server');
  const t = setTimeout(() => rej(new Error(`the fake stack server on ${S.port} did not start`)), 180000);
  S.proc.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } });
  S.proc.on('exit', (code) => { clearTimeout(t); rej(new Error(`the fake stack server on ${S.port} exited ${code}`)); });
});
const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
before(async () => {
  if (!(haveWebkit || haveChrome)) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(down);
  down();
  walkStep('starting the fake stack server');
  await start();
  walkStep('compiling the dashboard, a listing and the apply page');
  for (const u of ['/dashboard', '/listing/L1', `/apply/${INVITE_TOKEN}`]) await fetch(`${BASE}${u}`, { redirect: 'manual' }).catch(() => null);
}, { timeout: START_TIMEOUT });
after(async () => { leaveTurn(); down(); if (turn) giveTurn(); }, { timeout: STOP_TIMEOUT });

// A PNG of one colour, w by h: what a realtor might pick besides a JPEG.
function png(w, h, [r, g, b]) {
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = Math.min(255, b + Math.round(40 * (x / w))); }
  const rows = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (kind, data) => { const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
// A JPEG the way a phone writes it: a real picture made by the browser, 3000 by 2000, with an EXIF
// block that holds a GPS position and the camera put in after the start marker.
const GPS = 'GPSLatitude 43.6532 N GPSLongitude 79.3832 W';
async function phoneJpeg(page) {
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 3000, 2000); g.addColorStop(0, 'rgb(90,110,130)'); g.addColorStop(1, 'rgb(200,180,150)'); x.fillStyle = g; x.fillRect(0, 0, 3000, 2000); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; });
  const plain = Buffer.from(b64, 'base64');
  const body = Buffer.from(`Exif\0\0II*\0 Make Apple Model iPhone 15 ${GPS} DateTimeOriginal 2026:11:01 10:00:00`, 'latin1');
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
  return Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)]);
}
// The size a JPEG says it is (its first frame header).
function jpegSize(b) { let at = 2; while (at + 9 < b.length && b[at] === 0xff) { const m = b[at + 1]; const len = (b[at + 2] << 8) | b[at + 3]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[at + 5] << 8) | b[at + 6], width: (b[at + 7] << 8) | b[at + 8] }; at += 2 + len; } return null; }

const context = async (browser, width, height, { phone = false, dark = false, standalone = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await blockSupabase(ctx); // supabase.co, Google's map, speech and font hosts (tests/helpers/noSupabase.mjs)
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  // The installed app, as iOS sets it.
  if (standalone) await ctx.addInitScript(() => { Object.defineProperty(window.navigator, 'standalone', { get: () => true, configurable: true }); });
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const texts = (page, sel) => page.locator(sel).allTextContents();
const order = async () => (await fake('/__fake/photos')).photos.filter((p) => p.listing_id === 'L1').map((p) => p.id);
const tiles = (page) => page.locator('[data-photo]').evaluateAll((els) => els.map((e) => ({ key: e.dataset.photo, status: e.dataset.status, cover: !!e.querySelector('[data-photo-cover]'), retry: !!e.querySelector('[data-photo-retry]') })));
const settled = (page, n) => page.waitForFunction((want) => { const t = [...document.querySelectorAll('[data-photo]')]; return t.length === want && t.every((e) => e.dataset.status === 'done' || e.dataset.status === 'failed'); }, n, { timeout: 60000 });
const menu = async (page, index, item) => { await page.locator('[data-photo]').nth(index).locator('[data-photo-menu] button[aria-haspopup]').click(); await page.locator('[data-photo-menu] [role=menu]').getByRole('menuitem', { name: item, exact: true }).click(); await page.waitForTimeout(250); };
// The new words on the screen that end a block on one word alone.
const NEW_WORDS = /pg-|lf-help|lf-hint|lf-err|lf-after|lf-static|lg-|mp-p/;
const orphans = async (page) => (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => NEW_WORDS.test(o));
const openEdit = async (page) => {
  await page.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  // The listing is on screen from the server before its controls are live, and a press that comes
  // then is lost: press Edit once the page has landed (html[data-landed], set once the page is live
  // and nothing is on its way, components/nav/RouteFrame.js).
  await page.locator('html[data-landed]').waitFor({ state: 'attached', timeout: 60000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 });
  await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
};
const BEDS = { condo_apartment: ['Studio', '1', '1 + den', '2', '2 + den', '3', '3+'], townhouse: ['1', '2', '3', '4', '5+'], detached_house: ['1', '2', '3', '4', '5', '6', '7+'] };
const BATHS = { condo_apartment: ['1', '1.5', '2', '2.5', '3+'], townhouse: ['1', '1.5', '2', '2.5', '3', '3.5', '4+'], detached_house: ['1', '1.5', '2', '2.5', '3', '3.5', '4+'], room: ['Private bathroom', 'Shared bathroom'] };

// ── the listing form on a desktop ───────────────────────────────────────────────────────────────
async function formWalk(browser, tag) {
  await fake('/__fake/state?details=1&pets=no&unit=reset&listing=L1'); await fake('/__fake/photos?listing=L1&n=0'); await fake('/__fake/photos?fail=0');
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await openEdit(page);
  const form = page.locator('[data-listing-form]');

  // The property type comes before the bedrooms; each type has its own choices.
  assert.deepEqual(await texts(page, '#lf-type option'), ['Choose a type', 'Condo apartment', 'Condo townhouse', 'Detached house', 'Semi detached house', 'Townhouse', 'Apartment in a house', 'Basement apartment', 'Loft', 'Room for rent'], `${tag}: nine types in order`);
  assert.ok(await page.evaluate(() => document.querySelector('#lf-type').compareDocumentPosition(document.querySelector('#lf-beds-label')) & Node.DOCUMENT_POSITION_FOLLOWING), `${tag}: the type is before the bedrooms`);
  assert.ok((await page.locator('#lf-type').boundingBox()).height >= 44, `${tag}: the dropdown is a full height control`);
  assert.equal(await page.locator('[data-chips="lf-beds"] [aria-checked="true"]').textContent(), '2', `${tag}: a listing with no type shows its bedrooms as stored`);
  assert.equal(await page.locator('[data-chips="lf-baths"]').count(), 0, `${tag}: and no bathrooms until a type is picked`);
  for (const [type, beds] of Object.entries(BEDS)) {
    await page.locator('#lf-type').selectOption(type); await page.waitForTimeout(120);
    assert.deepEqual(await texts(page, '[data-chips="lf-beds"] [data-chip]'), beds, `${tag}: the bedrooms of ${type}`);
    assert.deepEqual(await texts(page, '[data-chips="lf-baths"] [data-chip]'), BATHS[type], `${tag}: the bathrooms of ${type}`);
    await page.locator('[data-chips="lf-beds"]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-1280-type-${type}`);
  }
  // Kept where the new type has it, cleared where it does not.
  await page.locator('#lf-type').selectOption('condo_apartment');
  await page.locator('[data-chips="lf-beds"] [data-chip="2"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="1.5"]').click();
  await page.locator('#lf-type').selectOption('townhouse'); await page.waitForTimeout(120);
  assert.equal(await page.locator('[data-chips="lf-beds"] [aria-checked="true"]').textContent(), '2', `${tag}: 2 bedrooms kept from a condo to a townhouse`);
  assert.equal(await page.locator('[data-chips="lf-baths"] [aria-checked="true"]').textContent(), '1.5', `${tag}: 1.5 bathrooms kept`);
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.locator('[data-chips="lf-beds"] [data-chip="Studio"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="3+"]').click();
  await page.locator('#lf-type').selectOption('detached_house'); await page.waitForTimeout(120);
  assert.equal(await page.locator('[data-chips="lf-beds"] [aria-checked="true"]').count(), 0, `${tag}: Studio is cleared for a house`);
  assert.equal(await page.locator('[data-chips="lf-baths"] [aria-checked="true"]').count(), 0, `${tag}: 3+ bathrooms is cleared for a house`);
  assert.ok(await page.locator('[data-lf-primary]').isDisabled(), `${tag}: and the form asks again before it saves`);
  await page.locator('#lf-type').selectOption('room'); await page.waitForTimeout(120);
  assert.equal((await page.locator('[data-private-room]').textContent()).replace('Bedrooms', ''), 'Private room', `${tag}: a room reads Private room, with no bedroom choice`);
  assert.equal(await page.locator('[data-chips="lf-beds"]').count(), 0);
  assert.deepEqual(await texts(page, '[data-chips="lf-baths"] [data-chip]'), BATHS.room);
  await shot(page, `${tag}-1280-type-room`);
  await page.locator('[data-chips="lf-baths"] [data-chip="Shared"]').click();
  assert.match(await page.locator('[data-listing-preview] >> visible=true').first().textContent(), /Private room.*Shared bathroom/, `${tag}: what tenants see says Private room and Shared bathroom`);

  // Pets: two choices, a note of 140 at most, and no "No pets" on the form.
  assert.deepEqual(await texts(page, '[data-chips="lf-pets"] [data-chip]'), ['Pets allowed', 'Allowed with restrictions'], `${tag}: two pets choices`);
  assert.equal(await page.locator('[data-chips="lf-pets"] [aria-checked="true"]').textContent(), 'Allowed with restrictions', `${tag}: a listing that said no pets opens as allowed with restrictions`);
  assert.doesNotMatch(await form.textContent(), /No pets/i, `${tag}: no "No pets" anywhere on the form`);
  await page.locator('#lf-pets-note').fill('x'.repeat(150));
  assert.equal((await page.locator('#lf-pets-note').inputValue()).length, 140, `${tag}: the note stops at 140 characters`);
  await page.locator('#lf-pets-note').fill('Building rules: two pets, each under 20 kg');
  await page.locator('#lf-pets-label').scrollIntoViewIfNeeded(); await shot(page, `${tag}-1280-pets-note`);
  await page.locator('[data-chips="lf-pets"] [data-chip="yes"]').click();
  assert.equal(await page.locator('#lf-pets-note').count(), 0, `${tag}: pets allowed has no note box`);
  await page.locator('[data-chips="lf-pets"] [data-chip="restricted"]').click();

  // Advanced settings: last, closed, one quiet line; 25 to 50 in steps of 5.
  const adv = page.locator('[data-advanced-toggle]');
  assert.equal(await adv.getAttribute('aria-expanded'), 'false', `${tag}: Advanced settings is closed`);
  assert.ok(await page.evaluate(() => { const a = document.querySelector('[data-advanced]'); const sec = a.closest('.lf-sec'); return !a.nextElementSibling && !sec.nextElementSibling.matches('.lf-sec'); }), `${tag}: and it is the last thing on the form`);
  assert.match(await page.locator('[data-advanced-summary]').textContent(), /^Rent to income up to 40%/, `${tag}: its line says what is set`);
  await adv.scrollIntoViewIfNeeded(); await shot(page, `${tag}-1280-advanced-closed`);
  await adv.click(); await page.waitForTimeout(200);
  assert.deepEqual(await texts(page, '[data-chips="lf-cap"] [data-chip]'), ['25%', '30%', '35%', '40%', '45%', '50%'], `${tag}: 25 to 50 in steps of 5 and nothing else`);
  assert.equal(await page.locator('[data-chips="lf-cap"] [aria-checked="true"]').textContent(), '40%');
  assert.equal(await page.locator('#listing-advanced input[type=number]').count(), 0, `${tag}: no field to type another value into`);
  await page.locator('[data-chips="lf-cap"] [data-chip="45"]').click();
  assert.match(await page.locator('[data-cap-help]').textContent(), /^Rent up to 45% of the applicant’s income counts as affordable\./, `${tag}: one line under it in plain words`);
  assert.match(await page.locator('#listing-advanced').textContent(), /Ontario's Human Rights Code prohibits screening tenants/, `${tag}: the OHRC notice is kept`);
  assert.match(await page.locator('#listing-advanced').textContent(), /do NOT include preferences about gender, age, family status, race, religion, disability, or income source/, `${tag}: and the HRTO warning`);
  for (const k of ['Require previous landlord reference', 'Require employer verification', 'Guarantor accepted']) assert.ok(await page.locator('#listing-advanced').getByText(k, { exact: true }).count(), `${tag}: ${k} is in Advanced settings`);
  await page.locator('[data-chips="lf-cap"]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-1280-advanced-open`);
  assert.deepEqual(await orphans(page), [], `${tag}: no line of the new words ends on one word at 1280`);
  await adv.click(); await page.waitForTimeout(150);
  assert.match(await page.locator('[data-advanced-summary]').textContent(), /^Rent to income up to 45%/);

  // The photos: three picked at once, one of them a phone's JPEG with a position in it.
  const source = await phoneJpeg(page);
  // (WebKit's own JPEG encoder writes a small EXIF block of its own, so the list can hold more than one.)
  assert.ok(jpegMetadata(new Uint8Array(source)).includes('exif'), `${tag}: the file that is picked carries EXIF`); assert.ok(source.includes(GPS));
  await page.locator('[data-photos-field]').scrollIntoViewIfNeeded();
  assert.equal((await page.locator('[data-photo-input]').getAttribute('accept')), 'image/*,.heic,.heif'); assert.ok(await page.locator('[data-photo-input]').evaluate((el) => el.multiple), `${tag}: several at once`);
  await page.locator('[data-photo-input]').setInputFiles([{ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: source }, { name: 'kitchen.png', mimeType: 'image/png', buffer: png(900, 600, [150, 120, 90]) }, { name: 'bedroom.png', mimeType: 'image/png', buffer: png(600, 900, [90, 120, 100]) }]);
  await settled(page, 3);
  let now = await tiles(page);
  assert.deepEqual(now.map((t) => t.status), ['done', 'done', 'done'], `${tag}: three photos uploaded`);
  assert.deepEqual(now.map((t) => t.cover), [true, false, false], `${tag}: the first is marked the cover`);
  assert.equal(await page.locator('[data-photo-count]').textContent(), '3 of 15');
  let stored = (await fake('/__fake/photos')).photos.filter((p) => p.listing_id === 'L1');
  assert.equal(stored.length, 3);
  for (const p of stored) {
    const bytes = Buffer.from(p.base64, 'base64');
    assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8], `${tag}: every stored photo is a JPEG`);
    assert.deepEqual(jpegMetadata(new Uint8Array(bytes)), [], `${tag}: no stored photo carries EXIF or any other metadata block`);
    for (const word of ['Exif', 'GPS', '43.6532', 'iPhone', 'Apple']) assert.ok(!bytes.includes(word), `${tag}: the stored bytes do not hold ${word}`);
    assert.match(p.storage_path, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/, `${tag}: a random path`);
    assert.ok(!/L1|carlaw|realtor|sarah|IMG_0001|kitchen/i.test(p.storage_path), `${tag}: with no listing, address, realtor or file name in it`);
  }
  const first = jpegSize(Buffer.from(stored[0].base64, 'base64'));
  assert.deepEqual(first, { width: 2400, height: 1600 }, `${tag}: 3000 by 2000 is resized to 2400 on its long edge`);
  assert.deepEqual([stored[0].width, stored[0].height], [2400, 1600]);
  assert.deepEqual(jpegSize(Buffer.from(stored[1].base64, 'base64')), { width: 900, height: 600 }, `${tag}: a smaller photo is not enlarged`);
  await shot(page, `${tag}-1280-photo-grid`);

  // The menu: Make cover, Move up, Move down, Remove; the order is the database's.
  const ids = stored.map((p) => p.id);
  await page.locator('[data-photo]').nth(2).locator('[data-photo-menu] button[aria-haspopup]').click();
  assert.deepEqual(await texts(page, '[data-photo-menu] [role=menu] [role=menuitem]'), ['Make cover', 'Move up', 'Move down', 'Remove'], `${tag}: the photo's menu`);
  await shot(page, `${tag}-1280-photo-menu`);
  await page.locator('[data-photo-menu] [role=menu]').getByRole('menuitem', { name: 'Make cover', exact: true }).click(); await page.waitForTimeout(300);
  assert.deepEqual(await order(), [ids[2], ids[0], ids[1]], `${tag}: Make cover moves the photo to first place, stored`);
  assert.deepEqual((await tiles(page)).map((t) => t.cover), [true, false, false]);
  await menu(page, 2, 'Move up'); assert.deepEqual(await order(), [ids[2], ids[1], ids[0]], `${tag}: Move up`);
  await menu(page, 0, 'Move down'); assert.deepEqual(await order(), [ids[1], ids[2], ids[0]], `${tag}: Move down`);
  // A mouse drag: the first photo onto the third.
  const a = await page.locator('[data-photo]').nth(0).boundingBox(); const c = await page.locator('[data-photo]').nth(2).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 12); await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 12, { steps: 3 }); await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2 + 12, { steps: 8 });
  // The copy is drawn on a render after the moves: wait for it, the mouse still down, then count.
  await page.locator('.pg-ghost').waitFor({ state: 'attached' }).catch(() => {});
  assert.equal(await page.locator('.pg-ghost').count(), 1, `${tag}: a copy of the photo follows the pointer`);
  await page.mouse.up(); await page.waitForTimeout(350);
  assert.deepEqual(await order(), [ids[2], ids[0], ids[1]], `${tag}: a drag reorders, stored`);

  // Over 20 MB: refused before anything else, with a plain line.
  await page.locator('[data-photo-input]').setInputFiles([{ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(MAX_SOURCE_BYTES + 1, 1) }]);
  await page.locator('[data-photo-note]').waitFor({ timeout: 15000 });
  assert.equal(await page.locator('[data-photo-note]').textContent(), TOO_LARGE_MESSAGE, `${tag}: over 20 MB is refused with a plain line`);
  assert.equal((await tiles(page)).length, 3);
  // A failed upload: Retry on that photo and no other.
  await fake('/__fake/photos?fail=1');
  await page.locator('[data-photo-input]').setInputFiles([{ name: 'bath.png', mimeType: 'image/png', buffer: png(800, 600, [120, 110, 140]) }]);
  await settled(page, 4);
  now = await tiles(page);
  assert.deepEqual(now.map((t) => [t.status, t.retry]), [['done', false], ['done', false], ['done', false], ['failed', true]], `${tag}: a failed upload shows Retry on that photo only`);
  await shot(page, `${tag}-1280-photo-failed`);
  await fake('/__fake/photos?fail=0');
  await page.locator('[data-photo-retry]').click(); await settled(page, 4);
  assert.deepEqual((await tiles(page)).map((t) => t.status), ['done', 'done', 'done', 'done'], `${tag}: Retry uploads it`);
  assert.equal((await order()).length, 4);
  // Remove: the stored file goes with the row.
  const before4 = await fake('/__fake/photos');
  await menu(page, 3, 'Remove'); await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3, null, { timeout: 15000 });
  const after3 = await fake('/__fake/photos');
  assert.equal(after3.photos.filter((p) => p.listing_id === 'L1').length, 3); assert.equal(after3.objects, before4.objects - 1, `${tag}: removing a photo deletes the stored file`);

  // The route checks the range too, not only the form.
  const direct = await page.evaluate(async () => { const out = []; for (const pct of [55, 24, 33, 0]) { const r = await fetch('/api/listings/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1', pref_rent_to_income_max_pct: pct }) }); out.push(r.status); } const ok = await fetch('/api/listings/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1', allows_pets: 'no' }) }); out.push((await ok.json()).listing.allows_pets); return out; });
  assert.deepEqual(direct, [400, 400, 400, 400, 'restricted'], `${tag}: the route refuses a rent to income outside the steps, and never stores no pets`);

  // Save: the listing page says it plainly.
  await page.locator('[data-lf-primary]').click();
  await form.waitFor({ state: 'detached', timeout: 30000 }).catch(() => form.waitFor({ state: 'hidden', timeout: 5000 }));
  await page.waitForTimeout(500);
  const head = await page.locator('body').textContent();
  assert.match(head, /Private room/, `${tag}: the listing says Private room`); assert.match(head, /Shared bathroom/);
  assert.doesNotMatch(head, /No pets/i);
  await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 }); await page.waitForTimeout(800);
  assert.match(await page.locator('body').textContent(), /Private room/, `${tag}: and so does its card`);
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${tag}: no page error`);
  noSupabaseLeft(ctx, tag); await ctx.close();
}

// ── a phone: the long press drag, the apply page, the viewer ────────────────────────────────────
async function phoneWalk(browser, tag) {
  await fake('/__fake/state?details=1'); await fake('/__fake/photos?listing=L1&n=9');
  const ctx = await context(browser, 390, 844, { phone: true }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await openEdit(page);
  await page.locator('[data-photos-field]').scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
  const ids = await order();
  assert.equal((await tiles(page)).length, 9);
  await shot(page, `${tag}-390-photo-grid`);
  // Press and hold, then drag: the first photo onto the second. A short press that moves is a scroll.
  const drag = (hold) => page.evaluate(async (ms) => {
    const t = [...document.querySelectorAll('[data-photo]')]; const a = t[0].getBoundingClientRect(); const b = t[1].getBoundingClientRect();
    const ev = (type, x, y) => new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
    const ax = a.left + a.width / 2; const ay = a.top + a.height * 0.75; const bx = b.left + b.width / 2;
    t[0].dispatchEvent(ev('pointerdown', ax, ay));
    await new Promise((r) => setTimeout(r, ms));
    window.dispatchEvent(ev('pointermove', ax + 14, ay)); window.dispatchEvent(ev('pointermove', bx, ay));
    // The copy is drawn on a render, not at once: look for it again until the 60ms before the finger
    // lifts are up, giving the render its turn between looks. The finger lifts when it always did.
    const t0 = performance.now(); let ghost = !!document.querySelector('.pg-ghost');
    while (!ghost && performance.now() - t0 < 60) { await new Promise((r) => setTimeout(r, 4)); ghost = !!document.querySelector('.pg-ghost'); }
    await new Promise((r) => setTimeout(r, Math.max(0, 60 - (performance.now() - t0))));
    window.dispatchEvent(ev('pointerup', bx, ay));
    return ghost;
  }, hold);
  assert.equal(await drag(40), false, `${tag}: a short press that moves does not pick the photo up`);
  await page.waitForTimeout(250); assert.deepEqual(await order(), ids, `${tag}: and the order stays`);
  assert.equal(await drag(480), true, `${tag}: press and hold picks the photo up`);
  await page.waitForTimeout(400);
  assert.deepEqual(await order(), [ids[1], ids[0], ...ids.slice(2)], `${tag}: then the drag reorders, stored`);
  // The menu always works on a phone.
  await page.locator('[data-photo]').nth(1).locator('[data-photo-menu] button[aria-haspopup]').tap(); await page.waitForTimeout(150);
  const box = await page.locator('[data-photo-menu] [role=menu]').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, `${tag}: the menu is on the screen (${Math.round(box.x)} to ${Math.round(box.x + box.width)})`);
  for (const b of await page.locator('[data-photo-menu] [role=menu] [role=menuitem]').all()) assert.ok((await b.boundingBox()).height >= 44, `${tag}: each menu item is 44 tall`);
  await shot(page, `${tag}-390-photo-menu`);
  await page.locator('[data-photo-menu] [role=menu]').getByRole('menuitem', { name: 'Move up', exact: true }).tap(); await page.waitForTimeout(350);
  assert.deepEqual(await order(), ids, `${tag}: Move up in the menu puts it back`);
  // The form's other new parts at 390, and the line rule at 390 and 320.
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.locator('[data-chips="lf-beds"]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-390-type-condo_apartment`);
  for (const type of ['townhouse', 'detached_house', 'room']) { await page.locator('#lf-type').selectOption(type); await page.waitForTimeout(100); await shot(page, `${tag}-390-type-${type}`); }
  await page.locator('[data-chips="lf-pets"] [data-chip="restricted"]').tap(); await page.locator('#lf-pets-note').fill('Building rules: two pets, each under 20 kg');
  await page.locator('#lf-pets-label').scrollIntoViewIfNeeded(); await shot(page, `${tag}-390-pets-note`);
  await page.locator('[data-advanced-toggle]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-390-advanced-closed`);
  await page.locator('[data-advanced-toggle]').tap(); await page.waitForTimeout(200);
  await page.locator('[data-chips="lf-cap"]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-390-advanced-open`);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(300);
    assert.deepEqual(await orphans(page), [], `${tag}: no line of the new words ends on one word at ${width}`);
    const wide = await page.evaluate(() => [...document.querySelectorAll('[data-listing-form] .lf-chip')].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim()));
    assert.deepEqual(wide, [], `${tag}: no choice is cut off at ${width}`);
  }
  noSupabaseLeft(ctx, tag); await ctx.close();

  // The apply page: the cover first, the rest lazily, nothing moving while they load.
  const actx = await context(browser, 390, 844, { phone: true }); const apply = await actx.newPage();
  apply.on('pageerror', (e) => errors.push(e.message));
  const held = []; let hold = true; const asked = [];
  await actx.route('**/__fake/photo/**', (route) => { asked.push(route.request().url()); if (hold) held.push(route); else route.continue(); });
  await apply.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await apply.locator('[data-listing-gallery]').waitFor({ timeout: 60000 }); await apply.evaluate(() => document.fonts.ready); await apply.waitForTimeout(600);
  const coverSrc = await apply.locator('[data-gallery-cover] img').getAttribute('src');
  assert.ok(asked.length >= 1 && asked[0].endsWith(coverSrc), `${tag}: the cover is the first photo asked for`);
  assert.equal(await apply.locator('[data-gallery-cover] img').getAttribute('loading'), 'eager');
  assert.deepEqual([...new Set(await apply.locator('[data-gallery-row] img').evaluateAll((els) => els.map((e) => e.loading)))], ['lazy'], `${tag}: the others load lazily`);
  assert.ok(asked.length < 9, `${tag}: not every photo is asked for at once (${asked.length} of 9)`);
  const place = () => apply.evaluate(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top + window.scrollY), Math.round(b.height)]; }; return { gallery: r('[data-listing-gallery]'), cover: r('[data-gallery-cover]'), row: r('[data-gallery-row]'), banner: r('.mp-ink') }; });
  const empty = await place();
  hold = false; for (const r of held) await r.continue();
  await apply.waitForFunction(() => { const i = document.querySelector('[data-gallery-cover] img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 30000 }); await apply.waitForTimeout(500);
  assert.deepEqual(await place(), empty, `${tag}: nothing moves while the photos load`);
  // The frame. On a phone the cover leads the page from edge to edge, square and flat (the photo
  // first, as a marketplace listing shows it); the photos of the row keep the listing card's
  // corners and depth. No border on either.
  const frame = await apply.locator('[data-gallery-cover]').evaluate((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, shadow: cs.boxShadow !== 'none', left: Math.round(r.left), right: Math.round(window.innerWidth - r.right) }; });
  assert.deepEqual(frame, { radius: '0px', border: '0px', shadow: false, left: 0, right: 0 }, `${tag}: on a phone the cover runs from edge to edge, with square corners`);
  const thumb = await apply.locator('[data-gallery-photo="1"]').evaluate((el) => { const cs = getComputedStyle(el); return { radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, shadow: cs.boxShadow !== 'none' }; });
  assert.deepEqual(thumb, { radius: '18px', border: '0px', shadow: true }, `${tag}: the other photos keep the card's frame`);
  assert.equal(await apply.locator('[data-gallery-count]').textContent(), '1 of 8', `${tag}: the counter`);
  await shot(apply, `${tag}-390-apply`);
  await apply.locator('[data-gallery-row]').evaluate((el) => { el.style.scrollBehavior = 'auto'; el.scrollLeft = el.scrollWidth; }); await apply.waitForTimeout(400);
  assert.equal(await apply.locator('[data-gallery-count]').textContent(), '8 of 8', `${tag}: the counter follows the swipe`);
  assert.equal(await apply.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${tag}: the page itself does not scroll sideways`);
  assert.deepEqual(await orphans(apply), [], `${tag}: no line of the apply page's new words ends on one word at 390`);
  // The viewer.
  await apply.locator('[data-gallery-row]').evaluate((el) => { el.scrollLeft = 0; }); await apply.waitForTimeout(200);
  await apply.locator('[data-gallery-cover]').tap();
  const viewer = apply.locator('[data-photo-viewer]'); await viewer.waitFor({ timeout: 15000 }); await apply.waitForTimeout(400);
  const vbox = await viewer.boundingBox();
  assert.deepEqual([vbox.x, vbox.y, vbox.width, vbox.height], [0, 0, 390, 844], `${tag}: the viewer fills the screen`);
  assert.equal(await apply.locator('[data-viewer-count]').textContent(), '1 of 9');
  await shot(apply, `${tag}-390-viewer`);
  const track = apply.locator('[data-viewer-track]');
  assert.equal(await track.evaluate((el) => getComputedStyle(el).scrollSnapType), 'x mandatory', `${tag}: a swipe moves one photo at a time`);
  await track.evaluate((el) => { el.scrollLeft = el.clientWidth * 2; }); await apply.waitForFunction(() => document.querySelector('[data-viewer-count]').textContent === '3 of 9', null, { timeout: 10000 });
  // Double tap zooms in; a second double tap zooms out.
  const scale = () => apply.locator('[data-viewer-img="2"]').evaluate((el) => { const m = /scale\(([\d.]+)\)/.exec(el.style.transform || ''); return m ? Number(m[1]) : 1; });
  const taps = (list) => apply.evaluate((steps) => { const el = document.querySelector('[data-viewer-slide="2"]'); const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2; const cy = r.top + r.height / 2; for (const [type, id, dx] of steps) el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: cx + dx, clientY: cy, bubbles: true, cancelable: true })); }, list);
  await taps([['pointerdown', 1, 0], ['pointerup', 1, 0], ['pointerdown', 1, 0], ['pointerup', 1, 0]]); await apply.waitForTimeout(150);
  assert.equal(await scale(), 2, `${tag}: a double tap zooms in`);
  assert.ok(await viewer.getAttribute('data-zoomed') !== null);
  await shot(apply, `${tag}-390-viewer-zoomed`);
  await taps([['pointerdown', 1, 0], ['pointerup', 1, 0], ['pointerdown', 1, 0], ['pointerup', 1, 0]]); await apply.waitForTimeout(150);
  assert.equal(await scale(), 1, `${tag}: and again zooms out`);
  // Pinch: two fingers moving apart.
  await apply.waitForTimeout(350);
  await taps([['pointerdown', 1, -40], ['pointerdown', 2, 40], ['pointermove', 2, 120], ['pointermove', 1, -120]]); await apply.waitForTimeout(100);
  const pinched = await scale();
  assert.ok(pinched > 2.5 && pinched <= 4, `${tag}: a pinch zooms (${pinched})`);
  await taps([['pointermove', 2, 40], ['pointermove', 1, -40], ['pointerup', 1, -40], ['pointerup', 2, 40]]); await apply.waitForTimeout(100);
  assert.equal(await scale(), 1, `${tag}: pinching back returns to the whole photo`);
  assert.equal(await apply.locator('[data-viewer-slide="2"]').evaluate((el) => getComputedStyle(el).touchAction), 'pan-x', `${tag}: the browser's own pinch is off inside the viewer`);
  await apply.locator('[data-viewer-close]').tap(); await viewer.waitFor({ state: 'detached', timeout: 10000 }); await apply.waitForTimeout(150); // the focus goes back on the next frame
  assert.ok(await apply.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-gallery-cover')), `${tag}: Close gives the focus back to the photo`);
  assert.equal(await apply.evaluate(() => document.documentElement.style.overflow), '', `${tag}: and the page scrolls again`);
  noSupabaseLeft(actx, tag); await actx.close();

  // The installed app: the page never zooms, the viewer still zooms its photo.
  const sctx = await context(browser, 390, 844, { phone: true, standalone: true }); const sapp = await sctx.newPage();
  sapp.on('pageerror', (e) => errors.push(e.message));
  await sapp.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 }); await sapp.locator('[data-listing-gallery]').waitFor({ timeout: 60000 }); await sapp.evaluate(() => document.fonts.ready); await sapp.waitForTimeout(600);
  const appTag = `${tag} installed`;
  assert.deepEqual(await sapp.evaluate(() => ({ app: document.documentElement.classList.contains('rl-standalone'), metas: [...document.querySelectorAll('meta[name="viewport"]')].map((m) => m.content) })), { app: true, metas: [APP_VIEWPORT] }, `${appTag}: the page's scale locked`);
  await sapp.locator('[data-gallery-cover]').tap();
  await sapp.locator('[data-photo-viewer]').waitFor({ timeout: 15000 }); await sapp.waitForTimeout(400);
  const sscale = () => sapp.locator('[data-viewer-img="0"]').evaluate((el) => { const m = /scale\(([\d.]+)\)/.exec(el.style.transform || ''); return m ? Number(m[1]) : 1; });
  const pageScale = () => sapp.evaluate(() => (window.visualViewport ? window.visualViewport.scale : 1));
  // The iOS gesture events inside the viewer: prevented, so the page does not zoom; the photo is the viewer's.
  const gestures = await sapp.evaluate(() => { const el = document.querySelector('[data-viewer-slide="0"]'); return ['gesturestart', 'gesturechange', 'gestureend'].map((t) => { const e = new Event(t, { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; }); });
  assert.deepEqual(gestures, [true, true, true], `${appTag}: the gesture events prevented inside the viewer too`);
  assert.equal(await sscale(), 1, `${appTag}: the photo at its full size`);
  // A real double tap (touch events through the double tap guard, which leaves the viewer alone).
  const sb = await sapp.locator('[data-viewer-slide="0"]').boundingBox(); const cx = sb.x + sb.width / 2; const cy = sb.y + sb.height / 2;
  const doubleTap = async () => { await sapp.touchscreen.tap(cx, cy); await sapp.touchscreen.tap(cx, cy); await sapp.waitForTimeout(150); };
  await doubleTap();
  assert.equal(await sscale(), 2, `${appTag}: a real double tap zooms the photo in`);
  await sapp.waitForTimeout(350); await doubleTap();
  assert.equal(await sscale(), 1, `${appTag}: and again zooms it out`);
  // The pinch, as the viewer reads it (pointer events, two fingers moving apart).
  await sapp.waitForTimeout(350);
  const pointers = (list) => sapp.evaluate((steps) => { const el = document.querySelector('[data-viewer-slide="0"]'); const r = el.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2; for (const [type, id, dx] of steps) el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x + dx, clientY: y, bubbles: true, cancelable: true })); }, list);
  await pointers([['pointerdown', 1, -40], ['pointerdown', 2, 40], ['pointermove', 2, 120], ['pointermove', 1, -120]]); await sapp.waitForTimeout(100);
  const spread = await sscale();
  assert.ok(spread > 2.5 && spread <= 4, `${appTag}: a pinch zooms the photo (${spread})`);
  await pointers([['pointermove', 2, 40], ['pointermove', 1, -40], ['pointerup', 1, -40], ['pointerup', 2, 40]]); await sapp.waitForTimeout(100);
  assert.equal(await sscale(), 1, `${appTag}: pinching back returns to the whole photo`);
  if (tag === 'chrome') {
    // Two real fingers, moving apart down the screen (the slide pans across only, so the browser
    // takes neither the pinch nor the pan): the photo zooms, the page does not.
    await sapp.waitForTimeout(350);
    const cdp = await sctx.newCDPSession(sapp);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy - 40, id: 1 }, { x: cx, y: cy + 40, id: 2 }] });
    for (let d = 50; d <= 120; d += 10) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy - d, id: 1 }, { x: cx, y: cy + d, id: 2 }] }); await sapp.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sapp.waitForTimeout(150);
    const fingers = await sscale();
    assert.ok(fingers > 2.5 && fingers <= 4, `${appTag}: two real fingers zoom the photo (${fingers})`);
    assert.equal(await pageScale(), 1, `${appTag}: and not the page`);
    await sapp.waitForTimeout(350); await doubleTap();
    assert.equal(await sscale(), 1, `${appTag}: a real double tap on the zoomed photo zooms it out`);
    await cdp.detach();
  }
  assert.equal(await pageScale(), 1, `${appTag}: the page at scale 1 throughout`);
  await sapp.locator('[data-viewer-close]').tap(); await sapp.locator('[data-photo-viewer]').waitFor({ state: 'detached', timeout: 10000 });
  noSupabaseLeft(sctx, tag); await sctx.close();

  // No photos: no gallery, and the banner is where it always was.
  await fake('/__fake/photos?listing=L1&n=0');
  const nctx = await context(browser, 390, 844, { phone: true }); const none = await nctx.newPage();
  await none.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 }); await none.locator('.mp-ink').waitFor({ timeout: 60000 }); await none.waitForTimeout(500);
  assert.equal(await none.locator('[data-listing-gallery]').count(), 0, `${tag}: with no photos there is no gallery`);
  const withNone = await none.evaluate(() => Math.round(document.querySelector('.mp-ink').getBoundingClientRect().top + window.scrollY));
  await fake('/__fake/state?details=0');
  await none.reload({ waitUntil: 'load' }); await none.locator('.mp-ink').waitFor({ timeout: 60000 }); await none.waitForTimeout(500);
  assert.equal(await none.evaluate(() => Math.round(document.querySelector('.mp-ink').getBoundingClientRect().top + window.scrollY)), withNone, `${tag}: the page is the same as before db/028`);
  noSupabaseLeft(nctx, tag); await nctx.close();
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${tag}: no page error`);
}

// ── a new listing, and the app before db/028 ────────────────────────────────────────────────────
async function createWalk(browser, tag) {
  await fake('/__fake/state?details=1');
  const ctx = await context(browser, 1440, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => { try { for (const k of Object.keys(window.localStorage)) if (k.startsWith('rl-listing-draft')) window.localStorage.removeItem(k); } catch (e) { /* none */ } });
  await page.locator('[data-shell-new]').click(); await page.locator('.lf-panel').waitFor({ timeout: 30000 });
  await page.locator('#lf-type').waitFor({ timeout: 30000 }); await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  assert.ok(await page.locator('[data-beds-wait]').count(), `${tag}: a new listing asks for the type before the bedrooms`);
  await page.locator('#lf-address').fill('41 Photo Walk Lane'); await page.locator('#lf-rent').fill('4200');
  await page.locator('#lf-landlord-name').fill('Pat Owner'); await page.locator('#lf-landlord-email').fill('pat@example.com');
  assert.ok(await page.locator('[data-lf-primary]').isDisabled(), `${tag}: it does not save without a type`);
  await page.locator('#lf-type').selectOption('detached_house');
  await page.locator('[data-chips="lf-beds"] [data-chip="6"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="3.5"]').click();
  await page.locator('[data-photo-input]').setInputFiles([{ name: 'a.png', mimeType: 'image/png', buffer: png(900, 600, [150, 120, 90]) }, { name: 'b.png', mimeType: 'image/png', buffer: png(900, 600, [90, 120, 140]) }]);
  await page.waitForFunction(() => document.querySelectorAll('[data-photo][data-status="waiting"]').length === 2, null, { timeout: 30000 });
  assert.equal(await page.locator('[data-photo-later]').textContent(), 'Photos upload when you save the listing.');
  assert.match(await page.locator('.lf-aside [data-listing-preview]').textContent(), /6 bed.*3\.5 bath.*Pets allowed/, `${tag}: what tenants see`);
  assert.deepEqual(await orphans(page), [], `${tag}: no line of the new words ends on one word at 1440`);
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(300);
  assert.deepEqual(await orphans(page), [], `${tag}: nor at 1920`);
  const had = (await fake('/__fake/photos')).photos.length;
  await page.locator('[data-lf-primary]').click();
  await page.locator('[data-listing-done]').waitFor({ timeout: 60000 });
  const made = (await fake('/__fake/photos')).photos.filter((p) => !/^P-/.test(p.id) && p.listing_id !== 'L1');
  assert.equal((await fake('/__fake/photos')).photos.length, had + 2, `${tag}: the two photos uploaded once the listing was saved`);
  assert.deepEqual(made.slice(-2).map((p) => p.position), [0, 1], `${tag}: in the order of the grid`);
  await page.getByRole('button', { name: 'Done', exact: true }).click(); await page.waitForTimeout(600);
  assert.match(await page.locator('body').textContent(), /6 bed/, `${tag}: its card says 6 bed`);
  noSupabaseLeft(ctx, tag); await ctx.close();

  // Before db/028: no type, no bathrooms, no photos; pets and Advanced settings as after; it saves.
  await fake('/__fake/state?details=0&unit=reset&listing=L1');
  const octx = await context(browser, 1280, 900); const old = await octx.newPage(); old.on('pageerror', (e) => errors.push(e.message));
  await old.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  await old.getByRole('button', { name: 'Edit', exact: true }).first().click(); await old.locator('[data-listing-form]').waitFor({ timeout: 60000 }); await old.waitForTimeout(1200);
  assert.deepEqual([await old.locator('#lf-type').count(), await old.locator('[data-chips="lf-baths"]').count(), await old.locator('[data-photo-grid]').count(), await old.locator('#lf-pets-note').count()], [0, 0, 0, 0], `${tag}: before db/028 the form has no type, bathrooms, photos or note`);
  assert.deepEqual(await texts(old, '[data-chips="lf-beds"] [data-chip]'), ['Studio', '1', '2', '3', '4+', 'Loft'], `${tag}: and its bedrooms are as they were`);
  assert.deepEqual(await texts(old, '[data-chips="lf-pets"] [data-chip]'), ['Pets allowed', 'Allowed with restrictions']);
  await old.locator('[data-chips="lf-beds"] [data-chip="3"]').click();
  await old.locator('[data-lf-primary]').click();
  await old.locator('[data-listing-form]').waitFor({ state: 'detached', timeout: 30000 }).catch(() => old.locator('[data-listing-form]').waitFor({ state: 'hidden', timeout: 5000 }));
  await old.waitForTimeout(500);
  assert.match(await old.locator('body').textContent(), /3 bed/, `${tag}: and it saves as before`);
  noSupabaseLeft(octx, tag); await octx.close();
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${tag}: no page error`);
}

// The screenshots of the report in the dark theme (RL_SHOTS only): the same screens, nothing asserted.
async function darkShots(browser, tag) {
  if (!SHOTS) return;
  await fake('/__fake/state?details=1&pets=restricted&listing=L1'); await fake('/__fake/photos?listing=L1&n=9');
  for (const [width, height, phone] of [[1280, 900, false], [390, 844, true]]) {
    const ctx = await context(browser, width, height, { phone, dark: true }); const page = await ctx.newPage();
    await openEdit(page);
    await page.locator('[data-photos-field]').scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot(page, `${tag}-${width}-dark-photo-grid`);
    for (const type of ['condo_apartment', 'townhouse', 'detached_house', 'room']) { await page.locator('#lf-type').selectOption(type); await page.waitForTimeout(100); await page.locator('#lf-type').scrollIntoViewIfNeeded(); await shot(page, `${tag}-${width}-dark-type-${type}`); }
    await page.locator('#lf-pets-note').fill('Building rules: two pets, each under 20 kg'); await page.locator('#lf-pets-label').scrollIntoViewIfNeeded(); await shot(page, `${tag}-${width}-dark-pets-note`);
    await page.locator('[data-advanced-toggle]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-${width}-dark-advanced-closed`);
    await page.locator('[data-advanced-toggle]').click(); await page.waitForTimeout(200); await page.locator('[data-chips="lf-cap"]').scrollIntoViewIfNeeded(); await shot(page, `${tag}-${width}-dark-advanced-open`);
    await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 }); await page.locator('[data-listing-gallery]').waitFor({ timeout: 60000 }); await page.waitForTimeout(1200);
    await shot(page, `${tag}-${width}-dark-apply`);
    await page.locator('[data-gallery-cover]').click(); await page.locator('[data-photo-viewer]').waitFor({ timeout: 15000 }); await page.waitForTimeout(600); await shot(page, `${tag}-${width}-dark-viewer`);
    noSupabaseLeft(ctx, tag); await ctx.close();
  }
  // The light apply page and viewer at 1280, which the walks above do not visit.
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 }); await page.locator('[data-listing-gallery]').waitFor({ timeout: 60000 }); await page.waitForTimeout(1200);
  await shot(page, `${tag}-1280-apply`);
  await page.locator('[data-gallery-cover]').click(); await page.locator('[data-photo-viewer]').waitFor({ timeout: 15000 }); await page.waitForTimeout(600); await shot(page, `${tag}-1280-viewer`);
  noSupabaseLeft(ctx, tag); await ctx.close();
}

async function walk(type, launch, tag) {
  const browser = await type.launch(launch);
  try {
    walkStep(`${tag}: the listing form`); await formWalk(browser, tag);
    walkStep(`${tag}: the phone and the apply page`); await phoneWalk(browser, tag);
    walkStep(`${tag}: a new listing, and before db/028`); await createWalk(browser, tag);
    await darkShots(browser, tag);
  } finally { await fake('/__fake/state?details=0').catch(() => null); await browser.close(); }
}
test('listing photos, the property type, pets and Advanced settings in WebKit', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('listing photos, the property type, pets and Advanced settings in Chrome', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
