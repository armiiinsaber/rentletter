// Listing details from realtor feedback, on the realtor's side, on the real pages over the fake
// stack (tests/helpers/fakeNextServer.mjs on 3201), in WebKit and in Chrome. db/030 has run
// (GET /__fake/state?feedback=1) except where a step says it has not.
//   the listing form at 1280:
//     dens: every type but a room has the field, 0 to 3 plus, 0 by default, and an apartment's
//       bedrooms are the plain counts; "2 bed + den", "4 bed + 2 dens", "Studio + den";
//     availability under the price: immediately, or from a date that is today or later, shown as
//       "Available now" or "Available Jan 15"; a past date is refused on the form and by the route;
//     the short description: a live count, 300 characters at most, line breaks kept, a link typed
//       into it shown as plain text; the route refuses 301;
//     parking under the bedrooms and bathrooms: Yes or No, and with Yes a details box of 80 at most;
//     square footage: a whole number from 100 to 20,000, shown as "1,200 sq ft";
//     numbers formatted as they are typed, the caret staying on its digit, the number pad on a phone;
//     no deposit anywhere on the form; the four things an applicant is asked for all checked on a
//       new listing and kept as stored on an existing one;
//     what is saved: plain numbers in the row;
//   the photo grid: image files dropped on it from the computer upload, with the drop zone shown
//     while they are over it and a file that is not a photo left out; a drag reorders, the other
//     photos sliding (a transform transition) and a lifted copy following the pointer; under reduced
//     motion nothing slides; Make cover, Move up and Move down are still in the menu;
//   the Listings view: a card with photos leads with its cover (a banner across the top with the
//     card's corners, cropped to fill), a card without is as it was, and the card reads the dens and
//     the availability;
//   the listing page: the cover at the top, the newer facts, the description, no deposit in Details;
//   Leased, not Rented: Mark as leased, "Leased Nov 26" on the page and the card, the Leased heading
//     and stage, the apply page's "This unit has been leased.", with the stored status still rented;
//   before db/030 has run: none of the new fields, the form as it was, and a save goes through;
//   and no line of the new words ends on a single word at 320, 390, 1440 and 1920;
//   the typing race: an answer held in the page and let go inside a key typed in the listing form
//     never takes that key, on the listing page, the dashboard and the shell.
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes the screenshots of the report there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { deflateSync, crc32 } from 'node:zlib';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { INVITE_TOKEN } from './fixture.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3201; const BASE = process.env.FEEDBACK_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.FEEDBACK_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.FEEDBACK_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const rowOf = async (table, id) => (await fake(`/__fake/rows?table=${table}`)).rows.find((r) => r.id === id) || null;
// A PNG of one colour, w by h.
function png(w, h, [r, g, b]) {
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = Math.min(255, b + Math.round(40 * (x / w))); }
  const rows = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (kind, data) => { const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const context = async (browser, width, height, { phone = false, dark = false, reduced = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const texts = (page, sel) => page.locator(sel).allTextContents();
const post = (page, url, body) => page.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) }; }, [url, body]);
// The new words on the screen that end a block on one word alone.
const NEW_WORDS = /pg-|lf-help|lf-hint|lf-err|lf-pabout|lf-pfacts|lc-facts|ap-about/;
const orphans = async (page) => (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => NEW_WORDS.test(o));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const SOON = inDays(40); // a date the unit is available from, always ahead of the day the walk runs
const SOON_LABEL = `Available ${MONTHS[SOON.getMonth()]} ${SOON.getDate()}`;
const openEdit = async (page, id = 'L1') => {
  await page.goto(`/listing/${id}`, { waitUntil: 'load', timeout: 120000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 });
  await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
};
// Save the form. An edit that moves the rent under applicants asks once more (lib/listingEditWarning.js).
const save = async (page) => {
  await page.locator('[data-lf-primary]').click();
  const confirm = page.locator('[role=alertdialog]').getByRole('button', { name: 'Save changes' });
  await Promise.race([confirm.waitFor({ timeout: 4000 }).then(() => confirm.click()).catch(() => {}), page.locator('[data-listing-form]').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {})]);
  await page.locator('[data-listing-form]').waitFor({ state: 'detached', timeout: 30000 });
};
// What tenants see, as the form's preview lists it (the one on screen).
const previewFacts = (page) => page.locator('[data-listing-preview] >> visible=true').first().locator('.lf-pfacts li').allTextContents();
const caretOf = (loc) => loc.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]);
// The start: db/030 has run, the first listing as the fixture made it with no photos.
const fresh = async () => {
  await fake('/__fake/state?feedback=1&pets=yes&unit=reset&listing=L1');
  await fake(`/__fake/state?listing=L1&set=${encodeURIComponent(JSON.stringify({ monthly_rent: 2600, dens: null, available_now: null, possession_date: null, description: null, parking_details: null, square_feet: null, parking_included: 'no', pref_requires_landlord_reference: true, pref_requires_employer_verification: true, pref_ask_credit_report: false, pref_guarantor_accepted: false }))}`);
  await fake('/__fake/photos?listing=L1&n=0'); await fake('/__fake/photos?fail=0');
};

// ── the listing form on a desktop ───────────────────────────────────────────────────────────────
async function formWalk(browser, tag) {
  await fresh();
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await openEdit(page);
  const form = page.locator('[data-listing-form]');

  // Numbers as they are typed: the rent with its separator, the caret on its digit, the number pad.
  const rent = page.locator('#lf-rent');
  assert.equal(await rent.getAttribute('inputmode'), 'numeric', `${tag}: the rent opens the number pad`);
  assert.equal(await rent.getAttribute('type'), 'text');
  assert.equal(await rent.inputValue(), '2,600', `${tag}: the stored rent shows with its separator`);
  await rent.click(); await rent.fill('');
  await page.keyboard.type('2400');
  assert.deepEqual(await caretOf(rent), ['2,400', 5, 5], `${tag}: 2400 reads 2,400 with the caret at the end`);
  await rent.evaluate((el) => el.setSelectionRange(1, 1)); await page.keyboard.type('1');
  assert.deepEqual(await caretOf(rent), ['21,400', 2, 2], `${tag}: a digit typed in the middle lands there and the caret stays after it`);
  await page.keyboard.press('Backspace');
  assert.deepEqual(await caretOf(rent), ['2,400', 1, 1], `${tag}: and deleting it puts the caret back where it was`);
  await page.keyboard.type('x');
  assert.deepEqual(await caretOf(rent), ['2,400', 1, 1], `${tag}: a letter changes nothing and does not move the caret`);
  await rent.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length)); await page.keyboard.type('5');
  assert.deepEqual(await caretOf(rent), ['24,005', 6, 6], `${tag}: the separator moves and the caret stays at the end`);
  await rent.fill('2400');

  // Availability, under the price.
  assert.ok(await page.evaluate(() => document.querySelector('#lf-rent').compareDocumentPosition(document.querySelector('[data-availability]')) & Node.DOCUMENT_POSITION_FOLLOWING && document.querySelector('[data-availability]').compareDocumentPosition(document.querySelector('#lf-type')) & Node.DOCUMENT_POSITION_FOLLOWING), `${tag}: availability sits under the price, before the property type`);
  assert.deepEqual(await texts(page, '[data-chips="lf-avail"] [data-chip]'), ['Available immediately', 'Available from a date'], `${tag}: the two ways`);
  assert.equal(await page.locator('[data-chips="lf-avail"] [aria-checked="true"]').count(), 0, `${tag}: nothing is said until the realtor chooses`);
  assert.equal(await page.locator('[data-chips="lf-move"]').count(), 0, `${tag}: the Move in field is gone: availability took its place`);
  await page.locator('[data-chips="lf-avail"] [data-chip="now"]').click();
  assert.ok((await previewFacts(page)).includes('Available now'), `${tag}: immediately reads Available now`);
  assert.equal(await page.locator('#lf-avail-date').count(), 0);
  await page.locator('[data-chips="lf-avail"] [data-chip="date"]').click();
  const date = page.locator('#lf-avail-date');
  assert.equal(await date.getAttribute('min'), ymd(new Date()), `${tag}: the date picker starts today: no past date`);
  await date.fill(ymd(inDays(-2))); await date.blur();
  assert.equal(await page.locator('#lf-avail-err').textContent(), 'Choose today or a later date.', `${tag}: a past date is refused in plain words`);
  assert.ok(await page.locator('[data-lf-primary]').isDisabled(), `${tag}: and the form does not save with it`);
  await date.fill(ymd(SOON)); await date.blur();
  assert.equal(await page.locator('#lf-avail-err').count(), 0);
  assert.ok((await previewFacts(page)).includes(SOON_LABEL), `${tag}: a date reads ${SOON_LABEL}`);
  const refusedDate = await post(page, '/api/listings/update', { listingId: 'L1', available_now: false, possession_date: ymd(inDays(-2)) });
  assert.equal(refusedDate.status, 400); assert.equal(refusedDate.body.error, 'Choose today or a later date.', `${tag}: the route refuses a past date too`);

  // Dens: every type but a room, 0 to 3 plus, 0 by default; an apartment's bedrooms are plain counts.
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.waitForTimeout(120);
  assert.deepEqual(await texts(page, '[data-chips="lf-beds"] [data-chip]'), ['Studio', '1', '2', '3', '3+'], `${tag}: a condo's bedrooms are the plain counts, with no "plus den" choice`);
  assert.deepEqual(await texts(page, '[data-chips="lf-dens"] [data-chip]'), ['0', '1', '2', '3+'], `${tag}: dens are 0, 1, 2 and 3 plus`);
  assert.equal(await page.locator('[data-chips="lf-dens"] [aria-checked="true"]').textContent(), '0', `${tag}: 0 by default`);
  assert.ok(await page.evaluate(() => document.querySelector('#lf-beds-label').compareDocumentPosition(document.querySelector('#lf-dens-label')) & Node.DOCUMENT_POSITION_FOLLOWING && document.querySelector('#lf-dens-label').compareDocumentPosition(document.querySelector('#lf-baths-label')) & Node.DOCUMENT_POSITION_FOLLOWING), `${tag}: dens sit between the bedrooms and the bathrooms`);
  await page.locator('[data-chips="lf-beds"] [data-chip="2"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="1"]').click();
  assert.ok((await previewFacts(page)).includes('2 bed'), `${tag}: no den reads 2 bed`);
  await page.locator('[data-chips="lf-dens"] [data-chip="1"]').click();
  assert.ok((await previewFacts(page)).includes('2 bed + den'), `${tag}: one den reads 2 bed + den`);
  await page.locator('[data-chips="lf-beds"] [data-chip="Studio"]').click();
  assert.ok((await previewFacts(page)).includes('Studio + den'), `${tag}: Studio + den`);
  for (const type of ['condo_townhouse', 'detached_house', 'semi_detached_house', 'townhouse', 'apartment_in_house', 'basement_apartment', 'loft']) { await page.locator('#lf-type').selectOption(type); assert.equal(await page.locator('[data-chips="lf-dens"]').count(), 1, `${tag}: ${type} has dens`); }
  await page.locator('#lf-type').selectOption('detached_house'); await page.waitForTimeout(120);
  await page.locator('[data-chips="lf-beds"] [data-chip="4"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="2"]').click(); await page.locator('[data-chips="lf-dens"] [data-chip="2"]').click();
  assert.ok((await previewFacts(page)).includes('4 bed + 2 dens'), `${tag}: 4 bed + 2 dens`);
  await page.locator('[data-chips="lf-dens"] [data-chip="3"]').click();
  assert.ok((await previewFacts(page)).includes('4 bed + 3+ dens'), `${tag}: 3 plus`);
  await page.locator('#lf-type').selectOption('room'); await page.waitForTimeout(120);
  assert.equal(await page.locator('[data-chips="lf-dens"]').count(), 0, `${tag}: a room for rent has no dens`);
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.waitForTimeout(120);
  assert.equal(await page.locator('[data-chips="lf-dens"] [aria-checked="true"]').textContent(), '0', `${tag}: and coming back from a room the dens start at 0 again`);
  await page.locator('[data-chips="lf-beds"] [data-chip="2"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="1"]').click(); await page.locator('[data-chips="lf-dens"] [data-chip="1"]').click();
  await page.locator('#lf-rent').scrollIntoViewIfNeeded(); await shot(page, `${tag}-1280-form-basics`);

  // Parking, under the bedrooms and bathrooms: Yes or No, and with Yes a details box.
  assert.ok(await page.evaluate(() => document.querySelector('#lf-baths-label').compareDocumentPosition(document.querySelector('#lf-parking-label')) & Node.DOCUMENT_POSITION_FOLLOWING), `${tag}: parking is under the bathrooms`);
  assert.equal(await page.locator('#lf-parking-label').count(), 1, `${tag}: and asked once`);
  assert.deepEqual(await texts(page, '[data-chips="lf-parking"] [data-chip]'), ['Yes', 'No']);
  assert.equal(await page.locator('[data-chips="lf-parking"] [aria-checked="true"]').textContent(), 'No');
  assert.equal(await page.locator('#lf-parking-details').count(), 0, `${tag}: no details box with No`);
  await page.locator('[data-chips="lf-parking"] [data-chip="yes"]').click();
  const parking = page.locator('#lf-parking-details');
  await parking.fill('x'.repeat(95));
  assert.equal((await parking.inputValue()).length, 80, `${tag}: the details stop at 80 characters`);
  assert.equal(await page.locator('[data-parking-count]').textContent(), '80 of 80 characters');
  await parking.fill('1 underground spot, included');
  assert.equal(await page.locator('[data-parking-count]').textContent(), '28 of 80 characters', `${tag}: with a live count`);
  assert.ok((await previewFacts(page)).includes('Parking: 1 underground spot, included'), `${tag}: tenants see the details`);
  assert.equal((await post(page, '/api/listings/update', { listingId: 'L1', parking_included: 'yes', parking_details: 'y'.repeat(81) })).status, 400, `${tag}: the route refuses 81 characters`);

  // Square footage.
  const sqft = page.locator('#lf-sqft');
  assert.equal(await sqft.getAttribute('inputmode'), 'numeric');
  await sqft.click(); await page.keyboard.type('1200');
  assert.deepEqual(await caretOf(sqft), ['1,200', 5, 5], `${tag}: 1200 reads 1,200 as it is typed`);
  assert.ok((await previewFacts(page)).includes('1,200 sq ft'), `${tag}: shown as 1,200 sq ft`);
  await sqft.fill('50'); await sqft.blur();
  assert.equal(await page.locator('#lf-sqft-err').textContent(), 'Square footage is a whole number from 100 to 20,000.', `${tag}: under 100 is refused`);
  assert.ok(await page.locator('[data-lf-primary]').isDisabled());
  for (const bad of [99, 20001, 750.5]) assert.equal((await post(page, '/api/listings/update', { listingId: 'L1', square_feet: bad })).status, 400, `${tag}: the route refuses ${bad} square feet`);
  await sqft.fill('750'); await sqft.blur();
  assert.ok((await previewFacts(page)).includes('750 sq ft'), `${tag}: 750 sq ft`);

  // The short description: a live count, 300 at most, line breaks kept, a link shown as plain text.
  const about = page.locator('#lf-description');
  assert.equal(await page.locator('[data-description-count]').textContent(), '0 of 300 characters');
  await about.fill('x'.repeat(320));
  assert.equal((await about.inputValue()).length, 300, `${tag}: the description stops at 300 characters`);
  assert.equal(await page.locator('[data-description-count]').textContent(), '300 of 300 characters');
  await about.fill(''); await about.click(); await page.keyboard.type('Bright');
  assert.equal(await page.locator('[data-description-count]').textContent(), '6 of 300 characters', `${tag}: the count follows each key`);
  await about.fill('Bright corner unit, five minutes from the subway.\nSee https://example.com/tour for the tour.');
  const shown = page.locator('[data-listing-preview] >> visible=true').first().locator('[data-preview-description]');
  assert.equal(await shown.evaluate((el) => getComputedStyle(el).whiteSpace), 'pre-line', `${tag}: line breaks are kept`);
  assert.equal(await shown.textContent(), 'Bright corner unit, five minutes from the subway.\nSee https://example.com/tour for the tour.');
  assert.equal(await shown.locator('a').count(), 0, `${tag}: a link typed into it is plain text, never a link`);
  assert.equal((await post(page, '/api/listings/update', { listingId: 'L1', description: 'z'.repeat(301) })).status, 400, `${tag}: the route refuses 301 characters`);
  await about.scrollIntoViewIfNeeded(); await shot(page, `${tag}-1280-form-details`);
  assert.deepEqual(await orphans(page), [], `${tag}: no line of the new words ends on one word at 1280`);

  // No deposit anywhere on the form: not in Add details, not in Board details.
  await page.locator('[data-add-details]').scrollIntoViewIfNeeded();
  if ((await page.locator('[data-add-details]').getAttribute('aria-expanded')) !== 'true') await page.locator('[data-add-details]').click();
  await page.getByRole('button', { name: /Board details/ }).click(); await page.locator('[data-board-details]').waitFor();
  assert.doesNotMatch(await form.textContent(), /deposit/i, `${tag}: the word deposit is nowhere on the form`);
  assert.equal(await page.locator('[id^="lf-deposit"]').count(), 0, `${tag}: and no deposit field`);
  for (const k of ['lf-lease_term_months', 'lf-parking_spaces']) assert.equal(await page.locator(`#${k}`).getAttribute('inputmode'), 'numeric', `${tag}: ${k} opens the number pad`);

  // An existing listing keeps the four asks as it stored them.
  await page.locator('[data-advanced-toggle]').click(); await page.waitForTimeout(150);
  const checks = await page.locator('#listing-advanced .lf-check').evaluateAll((els) => els.map((el) => el.querySelector('input').checked));
  assert.deepEqual(checks, [true, true, false, false], `${tag}: an existing listing keeps the four asks as it stored them (reference, employer, credit report, guarantor)`);

  // Save: what the row holds is plain numbers and the answers as chosen.
  await save(page);
  const row = await rowOf('listings', 'L1');
  assert.deepEqual({ monthly_rent: row.monthly_rent, property_type: row.property_type, bedrooms: row.bedrooms, dens: row.dens, bathrooms: row.bathrooms, square_feet: row.square_feet, available_now: row.available_now, possession_date: row.possession_date, parking_included: row.parking_included, parking_details: row.parking_details, description: row.description },
    { monthly_rent: 2400, property_type: 'condo_apartment', bedrooms: '2', dens: 1, bathrooms: '1', square_feet: 750, available_now: false, possession_date: ymd(SOON), parking_included: 'yes', parking_details: '1 underground spot, included', description: 'Bright corner unit, five minutes from the subway.\nSee https://example.com/tour for the tour.' }, `${tag}: the row holds plain numbers and the answers as chosen`);
  assert.deepEqual([row.pref_requires_landlord_reference, row.pref_requires_employer_verification, row.pref_ask_credit_report, row.pref_guarantor_accepted], [true, true, false, false], `${tag}: and the four asks as they were`);
  assert.equal(row.status, 'active');

  // The listing page: the newer facts and the description, and no deposit in Details.
  await page.locator('[data-listing-description]').waitFor({ timeout: 30000 });
  const pills = await page.locator('section.rl-card').first().locator('.rl-pill, [class*="pill"]').allTextContents();
  const head = (await page.locator('section.rl-card').first().innerText()).replace(/\s+/g, ' ');
  for (const fact of ['$2,400 per month', SOON_LABEL, '2 bed + den', '1 bath', '750 sq ft', 'Parking: 1 underground spot, included']) assert.ok(head.includes(fact), `${tag}: the listing page says ${fact} (${pills.length} pills)`);
  assert.equal(await page.locator('[data-listing-description] a').count(), 0, `${tag}: the description is plain text on the listing page too`);
  await page.getByRole('button', { name: /^Details/ }).first().click(); await page.waitForTimeout(350);
  assert.doesNotMatch(await page.locator('#listing-details').textContent(), /deposit/i, `${tag}: Details lists no deposit`);
  await shot(page, `${tag}-1280-listing-page`);

  // Choosing No clears the parking details; availability can be taken away again.
  await openEdit(page);
  assert.equal(await page.locator('[data-chips="lf-avail"] [aria-checked="true"]').textContent(), 'Available from a date', `${tag}: the form opens with what was saved`);
  assert.equal(await page.locator('#lf-avail-date').inputValue(), ymd(SOON));
  assert.equal(await page.locator('[data-chips="lf-dens"] [aria-checked="true"]').textContent(), '1');
  assert.equal(await page.locator('#lf-sqft').inputValue(), '750');
  await page.locator('[data-chips="lf-parking"] [data-chip="no"]').click();
  await page.locator('[data-chips="lf-avail"] [data-chip="now"]').click();
  await save(page);
  const after = await rowOf('listings', 'L1');
  assert.deepEqual([after.parking_included, after.parking_details, after.available_now, after.possession_date], ['no', null, true, null], `${tag}: No clears the details, and immediately clears the date`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();
}

// ── a new listing: the four asks checked, dens 0, and a phone's number pad ──────────────────────
async function newListingWalk(browser, tag) {
  await fresh();
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await page.getByRole('button', { name: 'New listing' }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 });
  await page.locator('[data-availability]').waitFor({ timeout: 30000 }); // the form has asked whether db/030 has run
  assert.match(await page.locator('[data-advanced-summary]').textContent(), /^Rent to income up to 40%, Landlord reference, Employer verification, Credit report asked, Guarantor accepted$/, `${tag}: the closed line names all four`);
  await page.locator('[data-advanced-toggle]').click(); await page.waitForTimeout(150);
  const checks = await page.locator('#listing-advanced .lf-check').evaluateAll((els) => els.map((el) => el.querySelector('input').checked));
  assert.deepEqual(checks, [true, true, true, true], `${tag}: on a new listing all four are checked`);
  assert.equal(await page.locator('#listing-advanced .lf-check').count(), 4, `${tag}: there are four`);
  // The realtor can still uncheck any of them.
  await page.locator('#listing-advanced .lf-check').nth(3).click(); // the row is the target (its hit area lies over the box)
  assert.equal(await page.locator('#listing-advanced .lf-check input').nth(3).isChecked(), false, `${tag}: a tap unchecks it`);
  await page.locator('#lf-address').fill('31 Feedback Lane'); await page.locator('#lf-rent').click(); await page.keyboard.type('3150');
  assert.equal(await page.locator('#lf-rent').inputValue(), '3,150');
  await page.locator('#lf-type').selectOption('loft'); await page.locator('[data-chips="lf-beds"] [data-chip="1"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="1"]').click();
  assert.equal(await page.locator('[data-chips="lf-dens"] [aria-checked="true"]').textContent(), '0', `${tag}: a new listing starts with 0 dens`);
  await page.locator('#lf-landlord-name').fill('Pat Owner'); await page.locator('#lf-landlord-email').fill('pat.owner@example.com');
  await page.locator('[data-lf-primary]').click();
  await page.locator('[data-listing-done]').waitFor({ timeout: 60000 });
  const made = (await fake('/__fake/rows?table=listings')).rows.filter((r) => r.address === '31 Feedback Lane').pop(); // the one just made
  assert.ok(made, `${tag}: the listing is saved`);
  assert.deepEqual([made.pref_requires_landlord_reference, made.pref_requires_employer_verification, made.pref_ask_credit_report, made.pref_guarantor_accepted], [true, true, true, false], `${tag}: the three left checked are saved on, the one unchecked off`);
  assert.deepEqual([made.monthly_rent, made.dens, made.available_now, made.square_feet, made.description, made.parking_details], [3150, 0, null, null, null, null], `${tag}: the rent as a plain number, 0 dens, and nothing said about what was left empty`);
  for (const k of ['deposit_last_month', 'deposit_key', 'deposit_security', 'deposit_pet']) assert.equal(k in made, false, `${tag}: ${k} is not written`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();

  // A phone: the same fields open the number pad, and no line of the new words ends on one word.
  for (const [w, h] of [[390, 844], [320, 640]]) {
    const pctx = await context(browser, w, h, { phone: true }); const p = await pctx.newPage();
    await openEdit(p);
    for (const id of ['lf-rent', 'lf-sqft']) assert.equal(await p.locator(`#${id}`).getAttribute('inputmode'), 'numeric', `${tag}: ${id} opens the number pad at ${w}`);
    await p.locator('[data-chips="lf-parking"] [data-chip="yes"]').tap(); await p.locator('#lf-parking-details').fill('1 underground spot, included');
    await p.locator('#lf-description').fill('Bright corner unit, five minutes from the subway.');
    await p.locator('[data-chips="lf-avail"] [data-chip="date"]').tap();
    assert.deepEqual(await orphans(p), [], `${tag}: no line of the new words ends on one word at ${w}`);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tag}: nothing runs past the screen at ${w}`);
    if (w === 390) { await p.locator('#lf-rent').scrollIntoViewIfNeeded(); await shot(p, `${tag}-390-form`); }
    await pctx.close();
  }
  for (const w of [1440, 1920]) {
    const wctx = await context(browser, w, 1000); const p = await wctx.newPage();
    await openEdit(p);
    await p.locator('[data-chips="lf-parking"] [data-chip="yes"]').click(); await p.locator('#lf-parking-details').fill('1 underground spot, included');
    await p.locator('#lf-description').fill('Bright corner unit, five minutes from the subway.\nQuiet street, south light, steps to the park.');
    await p.locator('[data-chips="lf-avail"] [data-chip="date"]').click();
    assert.deepEqual(await orphans(p), [], `${tag}: no line of the new words ends on one word at ${w}`);
    await wctx.close();
  }
}

// ── the photo grid: files dropped from the computer, and a drag that slides the others ──────────
async function photoWalk(browser, tag) {
  await fresh(); await fake('/__fake/photos?listing=L1&n=4');
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await openEdit(page);
  await page.locator('[data-photos-field]').scrollIntoViewIfNeeded();
  const order = async () => (await fake('/__fake/photos')).photos.filter((p) => p.listing_id === 'L1').map((p) => p.id);
  const keys = () => page.locator('[data-photo]').evaluateAll((els) => els.map((e) => e.dataset.photo));
  const settled = (n) => page.waitForFunction((want) => { const t = [...document.querySelectorAll('[data-photo]')]; return t.length === want && t.every((e) => e.dataset.status === 'done' || e.dataset.status === 'failed'); }, n, { timeout: 60000 });
  await settled(4);
  const before4 = await order();

  // Files from the computer over the grid: the drop zone shows, and letting go uploads them.
  const files = [['living-room.png', 'image/png', png(900, 600, [150, 120, 90]).toString('base64')], ['notes.txt', 'text/plain', Buffer.from('not a photo').toString('base64')], ['balcony.png', 'image/png', png(800, 600, [90, 130, 110]).toString('base64')]];
  const transfer = await page.evaluateHandle((list) => { const dt = new DataTransfer(); for (const [name, type, b64] of list) { const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); dt.items.add(new File([bytes], name, { type })); } return dt; }, files);
  const grid = page.locator('[data-photo-grid]');
  // The drop zone is state a drag event sets, and React draws it on a render after the event (drag
  // events are not drawn at once): wait for that render, then check, so a loaded run never reads early.
  const dropping = (want) => page.waitForFunction((w) => document.querySelector('[data-photo-grid]').getAttribute('data-dropping') === w, want).catch(() => {});
  assert.equal(await grid.getAttribute('data-dropping'), null, `${tag}: no drop zone until files are over the grid`);
  await grid.dispatchEvent('dragenter', { dataTransfer: transfer });
  await grid.dispatchEvent('dragover', { dataTransfer: transfer });
  await dropping('');
  assert.equal(await grid.getAttribute('data-dropping'), '', `${tag}: files held over the grid mark it as the drop zone`);
  assert.equal(await page.locator('[data-photo-drop]').textContent(), 'Drop photos to add them', `${tag}: and it says what a drop does`);
  assert.equal(await page.locator('.pg-grid').evaluate((el) => getComputedStyle(el).outlineStyle), 'dashed', `${tag}: with a dashed outline around the grid`);
  await shot(page, `${tag}-1280-photo-drop-zone`);
  await grid.dispatchEvent('dragleave', { dataTransfer: transfer });
  await dropping(null);
  assert.equal(await grid.getAttribute('data-dropping'), null, `${tag}: leaving takes the drop zone away`);
  await grid.dispatchEvent('dragenter', { dataTransfer: transfer });
  await grid.dispatchEvent('drop', { dataTransfer: transfer });
  await settled(6);
  assert.equal(await grid.getAttribute('data-dropping'), null);
  assert.equal(await page.locator('[data-photo-count]').textContent(), '6 of 15', `${tag}: the two photos dropped are uploaded`);
  assert.equal(await page.locator('[data-photo-note]').textContent(), 'Only photos can be added here. Choose a JPEG, PNG or HEIC file.', `${tag}: the file that is not a photo is left out, in plain words`);
  await page.waitForFunction(async () => true); await page.waitForTimeout(400);
  const six = await order();
  assert.equal(six.length, 6); assert.deepEqual(six.slice(0, 4), before4, `${tag}: the dropped photos go after the ones already there`);
  // A drag of text or of a photo of the grid is not a file drop: no drop zone.
  const text = await page.evaluateHandle(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'hello'); return dt; });
  await grid.dispatchEvent('dragenter', { dataTransfer: text });
  assert.equal(await grid.getAttribute('data-dropping'), null, `${tag}: dragged text does not open the drop zone`);

  // A drag: the photo lifts (a copy follows the pointer), the others slide out of its way.
  const box = async (i) => page.locator('[data-photo]').nth(i).boundingBox();
  const k0 = await keys();
  const from = await box(4); const to = await box(0);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 12, from.y + from.height / 2 - 8, { steps: 3 });
  const ghost = page.locator('[data-photo-ghost]');
  await ghost.waitFor({ timeout: 5000 });
  assert.match(await ghost.evaluate((el) => el.style.transform), /scale\(1\.06\)/, `${tag}: the photo being dragged is lifted: a little larger`);
  assert.notEqual(await ghost.evaluate((el) => getComputedStyle(el).boxShadow), 'none', `${tag}: with a shadow under it`);
  assert.equal(await page.locator(`[data-photo="${k0[4]}"]`).getAttribute('data-lifted'), '', `${tag}: and its place in the grid is marked`);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  // Mid drag: the order has already changed under the pointer and a displaced photo is sliding.
  // The new order is state the moves set, drawn on a render after them: wait for it, the mouse still down.
  await page.waitForFunction((k) => { const t = document.querySelector('[data-photo]'); return !!t && t.dataset.photo === k; }, k0[4]).catch(() => {});
  const mid = await keys();
  assert.equal(mid[0], k0[4], `${tag}: the grid reorders in real time, before the photo is let go`);
  const sliding = await page.locator('[data-photo]').evaluateAll((els) => els.filter((el) => /transform/.test(el.style.transition)).length);
  assert.ok(sliding >= 1, `${tag}: the photos pushed aside slide with a transform transition (${sliding})`);
  assert.equal(await page.locator('[data-photo]').evaluateAll((els) => els.filter((el) => /(^|,\s*)(left|top|width|height|margin)/.test(el.style.transition)).length), 0, `${tag}: and nothing but transform and opacity moves`);
  await shot(page, `${tag}-1280-photo-drag`);
  await page.mouse.up();
  await page.waitForTimeout(600);
  assert.equal(await ghost.count(), 0, `${tag}: letting go drops the lifted copy`);
  const k1 = await keys();
  assert.deepEqual(k1, [k0[4], k0[0], k0[1], k0[2], k0[3], k0[5]], `${tag}: the fifth photo is now first and the rest moved down one`);
  assert.deepEqual(await order(), [six[4], six[0], six[1], six[2], six[3], six[5]], `${tag}: and the new order is saved`);
  assert.equal(await page.locator('[data-photo]').first().locator('[data-photo-cover]').count(), 1, `${tag}: the first is the cover`);
  // The menu still has every move.
  await page.locator('[data-photo]').nth(2).locator('[data-photo-menu] button[aria-haspopup]').click();
  assert.deepEqual(await page.locator('[data-photo-menu] [role=menu] [role=menuitem]').allTextContents(), ['Make cover', 'Move up', 'Move down', 'Remove'], `${tag}: Make cover, Move up and Move down are still in the menu`);
  await page.locator('[data-photo-menu] [role=menu]').getByRole('menuitem', { name: 'Make cover', exact: true }).click(); await page.waitForTimeout(500);
  assert.equal((await keys())[0], k1[2], `${tag}: Make cover still works`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();

  // Reduced motion: the same drag reorders, and nothing slides.
  const rctx = await context(browser, 1280, 900, { reduced: true }); const rp = await rctx.newPage();
  await openEdit(rp); await rp.locator('[data-photos-field]').scrollIntoViewIfNeeded();
  await rp.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 6, null, { timeout: 30000 });
  const rk = await rp.locator('[data-photo]').evaluateAll((els) => els.map((e) => e.dataset.photo));
  const a = await rp.locator('[data-photo]').nth(3).boundingBox(); const b = await rp.locator('[data-photo]').nth(1).boundingBox();
  await rp.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await rp.mouse.down();
  await rp.mouse.move(a.x + a.width / 2 - 12, a.y + a.height / 2 - 8, { steps: 3 });
  await rp.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  assert.equal(await rp.locator('[data-photo]').evaluateAll((els) => els.filter((el) => el.style.transition || el.style.transform).length), 0, `${tag}: under reduced motion no photo slides`);
  await rp.mouse.up(); await rp.waitForTimeout(400);
  assert.deepEqual(await rp.locator('[data-photo]').evaluateAll((els) => els.map((e) => e.dataset.photo)), [rk[0], rk[3], rk[1], rk[2], rk[4], rk[5]], `${tag}: and the order still changes`);
  await rctx.close();
}

// ── the cover leads: the Listings view's cards and the listing page ─────────────────────────────
async function coverWalk(browser, tag) {
  await fresh(); await fake('/__fake/photos?listing=L1&n=3');
  await fake(`/__fake/state?listing=L1&set=${encodeURIComponent(JSON.stringify({ property_type: 'condo_apartment', bedrooms: '2', dens: 1, bathrooms: '1', available_now: true, square_feet: 750 }))}`);
  for (const [w, h, phone, dark] of [[1280, 900, false, false], [1280, 900, false, true], [390, 844, true, false], [390, 844, true, true]]) {
    const ctx = await context(browser, w, h, { phone, dark }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
    const card = page.locator('[data-listing-card="L1"]');
    await card.locator('[data-card-cover] img').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => { const i = document.querySelector('[data-listing-card="L1"] [data-card-cover] img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 30000 });
    const m = await card.evaluate((el) => { const c = el.querySelector('[data-card-cover]'); const i = c.querySelector('img'); const cr = el.getBoundingClientRect(); const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); const es = getComputedStyle(el); const first = el.querySelector('.lc-id').getBoundingClientRect();
      return { top: Math.round(r.top - cr.top), left: Math.round(r.left - cr.left), right: Math.round(cr.right - r.right), height: Math.round(r.height), radius: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius], cardRadius: es.borderTopLeftRadius, fit: getComputedStyle(i).objectFit, imgW: Math.round(i.getBoundingClientRect().width), coverW: Math.round(r.width), under: Math.round(first.top - r.bottom), overflow: cs.overflow }; });
    assert.deepEqual([m.top, m.left, m.right], [0, 0, 0], `${tag} ${w}${dark ? ' dark' : ''}: the cover sits at the very top of the card, from edge to edge`);
    assert.equal(m.height, phone ? 112 : 132, `${tag} ${w}: a short banner`);
    assert.deepEqual([m.radius[0], m.radius[1], m.radius[2]], [m.cardRadius, m.cardRadius, '0px'], `${tag} ${w}: with the card's own corner radius at the top (${m.cardRadius})`);
    assert.equal(m.fit, 'cover', `${tag} ${w}: cropped to fill`); assert.equal(m.imgW, m.coverW); assert.equal(m.overflow, 'hidden');
    assert.ok(m.under >= 12, `${tag} ${w}: the address starts under it (${m.under}px)`);
    const facts = (await card.locator(phone ? '.lc-narrow' : '.lc-wide.lc-facts').innerText()).replace(/\s+/g, ' ');
    assert.match(facts, /\$2,600 · 2 bed \+ den · Available now/, `${tag} ${w}: the card reads the dens and the availability (${facts})`);
    // A listing with no photos looks as it does today.
    const plain = await page.locator('[data-listing-card="L2"]').evaluate((el) => { const cs = getComputedStyle(el); return { cover: !!el.querySelector('[data-card-cover]'), has: el.classList.contains('lc-has-cover'), top: cs.paddingTop, bottom: cs.paddingBottom }; });
    assert.deepEqual([plain.cover, plain.has], [false, false], `${tag} ${w}: a listing with no photos has no banner`);
    assert.equal(plain.top, plain.bottom, `${tag} ${w}: and the padding it always had`);
    assert.deepEqual(await orphans(page), [], `${tag} ${w}: no line of the card's facts ends on one word`);
    await card.scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -80)); await shot(page, `${tag}-${w}-${dark ? 'dark' : 'light'}-dashboard-card`);

    // The listing page: the cover at the top of its first card. In a tab of its own: the Listings
    // view may still be settling its own address, and a second navigation in one tab can cut the first short.
    const lpage = await ctx.newPage(); lpage.on('pageerror', (e) => errors.push(e.message));
    await lpage.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
    const cover = lpage.locator('[data-listing-cover]');
    await cover.waitFor({ timeout: 30000 });
    const lp = await cover.evaluate((el) => { const s = el.closest('section').getBoundingClientRect(); const r = el.getBoundingClientRect(); const h1 = el.closest('section').querySelector('h1').getBoundingClientRect(); return { top: Math.round(r.top - s.top), left: Math.round(r.left - s.left), right: Math.round(s.right - r.right), height: Math.round(r.height), fit: getComputedStyle(el.querySelector('img')).objectFit, above: r.bottom <= h1.top }; });
    assert.ok(lp.top <= 1 && lp.left <= 1 && lp.right <= 1, `${tag} ${w}: the listing page leads with the cover, edge to edge of its card (${JSON.stringify(lp)})`);
    assert.ok(lp.height >= 160 && lp.above && lp.fit === 'cover', `${tag} ${w}: above the address, cropped to fill`);
    const plainPage = await ctx.newPage(); plainPage.on('pageerror', (e) => errors.push(e.message));
    await plainPage.goto('/listing/L2', { waitUntil: 'load', timeout: 120000 });
    await plainPage.locator('section.rl-card h1').first().waitFor({ timeout: 30000 }); await plainPage.waitForTimeout(600);
    assert.equal(await plainPage.locator('[data-listing-cover]').count(), 0, `${tag} ${w}: a listing with no photos has no cover on its page`);
    assert.deepEqual(errors, [], `${tag} ${w}: no page error`);
    await ctx.close();
  }
}

// ── Leased, not Rented ──────────────────────────────────────────────────────────────────────────
async function leasedWalk(browser, tag) {
  await fresh();
  // The listing is open at the start, whatever an earlier run left.
  if ((await rowOf('listings', 'L1')).status !== 'active') await fetch(`${BASE}/api/listings/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1', status: 'active' }) });
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await page.locator('[data-listing-card="L1"]').waitFor({ timeout: 30000 });
  assert.deepEqual(await page.locator('[data-listing-card="L1"] .lc-seg-t').evaluateAll((els) => els.map((e) => e.firstChild.textContent)), ['Invited', 'Applied', 'Documents', 'Employer called', 'Report', 'Leased'], `${tag}: the last stage of the strip reads Leased`);
  assert.doesNotMatch(await page.locator('body').innerText(), /\bRented\b/, `${tag}: Rented is nowhere on the Listings view`);
  // Each screen in a tab of its own (a second navigation in one tab can cut the first short).
  const dash = page;
  const lpage = await ctx.newPage(); lpage.on('pageerror', (e) => errors.push(e.message));
  await lpage.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  await lpage.getByRole('button', { name: /^Details/ }).first().click(); await lpage.waitForTimeout(350);
  const mark = lpage.getByRole('button', { name: 'Mark as leased', exact: true });
  assert.equal(await mark.count(), 1, `${tag}: the button reads Mark as leased`);
  assert.equal(await lpage.getByRole('button', { name: /Mark as rented/i }).count(), 0);
  await mark.click();
  const sheet = lpage.locator('[role=alertdialog]');
  await sheet.getByText('Someone outside Rentletter').click();
  await sheet.locator('input[type=checkbox]').uncheck();
  await sheet.getByRole('button', { name: 'Confirm', exact: true }).click();
  const today = new Date(); const said = `Leased ${MONTHS[today.getMonth()]} ${today.getDate()}`;
  await lpage.waitForFunction((want) => document.querySelector('section.rl-card') && document.querySelector('section.rl-card').innerText.includes(want), said, { timeout: 30000 });
  assert.ok((await lpage.locator('section.rl-card').first().innerText()).includes(said), `${tag}: the listing page says ${said}`);
  assert.doesNotMatch(await lpage.locator('body').innerText(), /\bRented\b|rent it\b/, `${tag}: and Rented is nowhere on the listing page`);
  const row = await rowOf('listings', 'L1');
  assert.equal(row.status, 'rented', `${tag}: the stored status is still rented`);
  await shot(lpage, `${tag}-1280-leased-listing`);
  await dash.reload({ waitUntil: 'load', timeout: 120000 });
  const section = dash.locator('[data-rented-listings]');
  await section.waitFor({ timeout: 30000 });
  assert.equal(await section.locator('h3.hv-h3').textContent(), 'Leased', `${tag}: the section of the Listings view reads Leased`);
  const card = section.locator('[data-listing-card="L1"]');
  assert.match((await card.locator('[data-card-status]').innerText()).trim(), new RegExp(`^${said}$`), `${tag}: the card says ${said}`);
  assert.equal(await card.locator('.lc-strip').getAttribute('aria-label'), 'Progress. Leased');
  assert.doesNotMatch(await page.locator('body').innerText(), /\bRented\b/, `${tag}: Rented is nowhere on the Listings view`);
  await shot(page, `${tag}-1280-leased-dashboard`);
  // The apply link of a leased listing.
  const apply = await ctx.newPage(); apply.on('pageerror', (e) => errors.push(e.message));
  await apply.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
  await apply.getByRole('heading', { level: 1 }).waitFor({ timeout: 30000 });
  assert.equal((await apply.getByRole('heading', { level: 1 }).innerText()).replace(/\s+/g, ' '), 'This unit has been leased.', `${tag}: the apply page says the unit has been leased`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  // Reopened, for whatever runs after.
  const back = await post(lpage, '/api/listings/status', { listingId: 'L1', status: 'active' });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  await ctx.close();
}

// ── before db/030 has run ───────────────────────────────────────────────────────────────────────
async function beforeWalk(browser, tag) {
  await fake('/__fake/state?feedback=0&details=1&unit=reset&listing=L1&pets=yes'); await fake('/__fake/photos?listing=L1&n=0');
  const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await openEdit(page);
  for (const sel of ['[data-availability]', '[data-chips="lf-dens"]', '#lf-sqft', '#lf-description', '#lf-parking-details']) assert.equal(await page.locator(sel).count(), 0, `${tag}: before db/030 the form has no ${sel}`);
  assert.equal(await page.locator('[data-chips="lf-move"]').count(), 1, `${tag}: and keeps the Move in field it had`);
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.waitForTimeout(120);
  assert.deepEqual(await texts(page, '[data-chips="lf-beds"] [data-chip]'), ['Studio', '1', '1 + den', '2', '2 + den', '3', '3+'], `${tag}: with the bedroom choices it had`);
  await page.locator('[data-chips="lf-beds"] [data-chip="1+den"]').click(); await page.locator('[data-chips="lf-baths"] [data-chip="1"]').click();
  await page.locator('[data-chips="lf-parking"] [data-chip="yes"]').click();
  await page.locator('#lf-rent').fill('2750');
  await save(page); // the rent changed under applicants: the form asks once more, then saves
  const row = await rowOf('listings', 'L1');
  assert.deepEqual([row.monthly_rent, row.bedrooms, row.parking_included], [2750, '1+den', 'yes'], `${tag}: the save goes through as it always did`);
  for (const k of ['dens', 'available_now', 'description', 'parking_details', 'square_feet']) assert.equal(k in row, false, `${tag}: and writes no ${k}`);
  assert.ok((await page.locator('section.rl-card').first().innerText()).includes('1 bed + den'), `${tag}: the listing page reads 1 bed + den as it did`);
  // A new listing: the form asks the server once, and shows none of the new fields.
  const dash = await ctx.newPage(); dash.on('pageerror', (e) => errors.push(e.message));
  await dash.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await dash.getByRole('button', { name: 'New listing' }).first().click();
  await dash.locator('[data-photo-grid]').waitFor({ timeout: 60000 });
  for (const sel of ['[data-availability]', '#lf-sqft', '#lf-description']) assert.equal(await dash.locator(sel).count(), 0, `${tag}: a new listing before db/030 has no ${sel}`);
  // The apply page of that listing shows it as it did, with no description and no question about paying upfront.
  const apply = await ctx.newPage(); apply.on('pageerror', (e) => errors.push(e.message));
  await apply.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 });
  await apply.locator('.mp-ink').waitFor({ timeout: 30000 });
  const ink = (await apply.locator('.mp-ink').innerText()).replace(/\s+/g, ' ');
  assert.match(ink, /\$2,750 per month/); assert.match(ink, /1 bed \+ den/);
  assert.doesNotMatch(ink, /Available|sq ft|Parking/, `${tag}: and none of the newer facts`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();
  await fake('/__fake/state?feedback=1&unit=reset&listing=L1');
}

// FEEDBACK_ONLY=form,photo... runs those parts alone (for working on one); unset, all of them.
// THE TYPING RACE (pages/admin/checks.js answered): an answer that lands in the middle of a key never
// takes that key. WebKit sometimes runs an answer there on its own; here the next answer to `src` is
// held in the page and let go from inside the next key typed in `field`, so it lands there every time.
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
// The listing form while each of its three hosts takes an answer: the listing page (the credits
// load), the dashboard (the covers load) and the shell on another page (the Circle count, with a
// request waiting so the count changes).
async function raceWalk(browser, tag) {
  const cases = [
    ['the listing page, the credits load', '/listing/L1', /\/api\/verification\/credits/, 'GET', 'edit'],
    ['the dashboard, the covers load', '/dashboard', /\/api\/listings\/photos/, 'POST', 'new'],
    ['the shell on the listing page, the Circle count', '/listing/L1', /\/api\/circle/, 'POST', 'new'],
  ];
  for (const [what, path, src, method, how] of cases) {
    walkStep(`${tag}: the typing race in the listing form, ${what}`);
    if (src.source.includes('circle')) await fake('/__fake/circle?seed=1');
    const ctx = await context(browser, 1280, 900); const page = await ctx.newPage();
    await page.addInitScript(() => { try { for (const k of Object.keys(window.localStorage)) if (k.startsWith('rl-listing-draft')) window.localStorage.removeItem(k); } catch (e) { /* none */ } });
    const field = how === 'edit' ? '#lf-unit' : '#lf-address, #lf-address-nomap';
    await page.addInitScript(HOLD, { src: src.source, method, field });
    await page.goto(path, { waitUntil: 'load', timeout: 120000 }); await page.locator('html[data-landed]').waitFor({ state: 'attached', timeout: 60000 });
    await page.waitForFunction(() => window.__held === 'held', null, { timeout: 30000 });
    if (how === 'edit') await page.getByRole('button', { name: 'Edit', exact: true }).first().click(); else await page.locator('[data-shell-new]').first().click();
    const f = page.locator(field).first(); await f.waitFor({ timeout: 30000 }); await page.waitForTimeout(500);
    const before = await f.inputValue();
    await f.evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }); await f.pressSequentially('x', { delay: 60 }); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.__held), 'let go inside the key', `${tag}: ${what}: the answer landed inside the key`);
    assert.equal(await f.inputValue(), `${before}x`, `${tag}: ${what}: and the key is kept`);
    await ctx.close();
    if (src.source.includes('circle')) await fake('/__fake/circle?seed=0');
  }
}
const ONLY = String(process.env.FEEDBACK_ONLY || '').split(',').filter(Boolean);
const PARTS = [['form', 'the listing form', formWalk], ['new', 'a new listing', newListingWalk], ['photo', 'the photo grid', photoWalk], ['cover', 'the cover on the cards and the listing page', coverWalk], ['before', 'before db/030', beforeWalk], ['leased', 'Leased', leasedWalk], ['race', 'the typing race in the listing form', raceWalk]];
async function walk(type, launch, tag) {
  const browser = await type.launch(launch);
  try {
    for (const [key, step, part] of PARTS) { if (ONLY.length && !ONLY.includes(key)) continue; walkStep(step); await part(browser, tag); }
  } finally { await browser.close(); }
}

test('listing details from realtor feedback on the realtor side in WebKit', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('listing details from realtor feedback on the realtor side in Chrome', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
