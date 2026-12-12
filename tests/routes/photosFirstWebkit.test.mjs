// The listing form starts with its photos, on the real pages over the fake stack
// (tests/helpers/fakeNextServer.mjs on 3205), in WebKit and in Chrome, on a phone (390) and on a
// desktop (1280):
//   a new listing: the photos are the first thing on the form, above the address and the rent, one
//   large drop zone the width of the form (Add photos) with a quiet Skip photos for now under it; on
//   a phone the first step reads the photos, then its title (Where is it?), then the address, and
//   the top bar holds no step title until step 2;
//   photos chosen first wait in the browser as previews with nothing uploaded and no upload state on
//   them, are reordered (a drag) and a cover is made (the menu); once the listing is saved the form
//   shows only its photos, each with its progress, and they upload in that order: the stored order
//   and cover are the grid's. Closing without saving stores nothing and keeps no photo;
//   a new listing with no photos: Skip photos for now folds the zone to its tile and puts the focus on
//   the address, nothing warns, and the listing saves with no photo;
//   an edit: the photos first, then the details, the stored ones in their order, the cover marked;
//   a listing with none shows the zone first;
//   a failed upload after the save: only the photos, Retry on each that failed, the line under them;
//   retried in the other order, the stored order is still the grid's; Continue goes on to the
//   apply link;
//   and no line of the new words is left short (one word, or a last line well under the others) at
//   320, 390, 1440 and 1920.
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes the screenshots of the report there, light and dark; it changes
// nothing else. PHOTOS_FIRST_BASE=<url> walks a server already running instead.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { deflateSync, crc32 } from 'node:zlib';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3205; const BASE = process.env.PHOTOS_FIRST_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.PHOTOS_FIRST_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.PHOTOS_FIRST_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const allPhotos = async () => (await fake('/__fake/photos')).photos;
const listingIds = async () => (await fake('/__fake/rows?table=listings')).rows.map((l) => l.id);
// A PNG of one colour, w by h. Each photo of a walk has a size of its own, so its stored row says
// which photo it is (the browser re encodes the bytes; a photo under 2400 keeps its size).
function png(w, h, [r, g, b]) {
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = Math.min(255, b + Math.round(40 * (x / w))); }
  const rows = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (kind, data) => { const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const A = { name: 'living-room.png', size: [900, 600], rgb: [150, 120, 90] };
const B = { name: 'kitchen.png', size: [800, 600], rgb: [90, 120, 140] };
const C = { name: 'balcony.png', size: [600, 900], rgb: [120, 140, 100] };
const file = (p) => ({ name: p.name, mimeType: 'image/png', buffer: png(p.size[0], p.size[1], p.rgb) });
const dims = (rows) => rows.map((p) => [p.width, p.height]);
const storedFor = async (id) => (await allPhotos()).filter((p) => p.listing_id === id).sort((a, b) => a.position - b.position);

const context = async (browser, width, height, { phone = false, dark = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const keys = (page) => page.locator('[data-photo]').evaluateAll((els) => els.map((e) => e.dataset.photo));
const tiles = (page) => page.locator('[data-photo]').evaluateAll((els) => els.map((e) => ({ key: e.dataset.photo, status: e.dataset.status, cover: !!e.querySelector('[data-photo-cover]'), retry: !!e.querySelector('[data-photo-retry]'), state: (e.querySelector('.pg-state-text') || {}).textContent || '' })));
const visible = (page, sel) => page.locator(sel).first().evaluate((el) => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden').catch(() => false);
const top = (page, sel) => page.locator(sel).first().evaluate((el) => Math.round(el.getBoundingClientRect().top));
// The new listing form, opened from the dashboard with no draft in this browser.
async function openNew(page, phone) {
  await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => { try { for (const k of Object.keys(window.localStorage)) if (k.startsWith('rl-listing-draft')) window.localStorage.removeItem(k); } catch (e) { /* none */ } });
  const open = page.locator(phone ? '[data-tab-new]' : '[data-shell-new]').first();
  await open.waitFor({ timeout: 60000 }); await page.waitForTimeout(300);
  if (phone) await open.tap(); else await open.click();
  await page.locator('.lf-panel [data-listing-form]').waitFor({ timeout: 30000 });
  await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
}
async function openEdit(page) {
  await page.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.locator('[data-listing-form]').waitFor({ timeout: 60000 });
  await page.locator('[data-photo-grid]').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
}
const press = async (page, phone, loc) => { if (phone) await loc.tap(); else await loc.click(); };
// The details of a listing that saves: the steps on a phone, the one panel on a desktop.
async function fillDetails(page, phone, address) {
  await page.locator('#lf-address').fill(address);
  if (phone) {
    await page.getByRole('button', { name: 'Continue' }).tap(); await page.waitForTimeout(300);
    // The steps after the first keep their title in the top bar, as before.
    assert.equal(await page.locator('.lf-top .lf-step-title').textContent(), 'Rent and basics', 'step 2 has its title in the top bar');
  }
  await page.locator('#lf-rent').fill('2600');
  await page.locator('#lf-type').selectOption('condo_apartment'); await page.waitForTimeout(120);
  await press(page, phone, page.locator('[data-chips="lf-beds"] [data-chip="2"]'));
  await press(page, phone, page.locator('[data-chips="lf-baths"] [data-chip="1"]'));
  if (phone) {
    await page.getByRole('button', { name: 'Continue' }).tap(); await page.waitForTimeout(300);
    assert.equal(await page.locator('.lf-top .lf-step-title').textContent(), 'Your landlord client', 'step 3 too');
  }
  await page.locator('#lf-landlord-name').fill('Pat Owner');
  await page.locator('#lf-landlord-email').fill('pat@example.com');
}
const menu = async (page, phone, index, item) => {
  await press(page, phone, page.locator('[data-photo]').nth(index).locator('[data-photo-menu] button[aria-haspopup]'));
  await press(page, phone, page.locator('[data-photo-menu] [role=menu]').getByRole('menuitem', { name: item, exact: true }));
  await page.waitForTimeout(300);
};
// A drag of the photo at from onto the slot at to: a mouse on a desktop; on a phone press and hold,
// then move (the touch pointer events a finger sends).
async function drag(page, phone, from, to) {
  if (!phone) {
    const a = await page.locator('[data-photo]').nth(from).boundingBox(); const c = await page.locator('[data-photo]').nth(to).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 12); await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 12, { steps: 3 }); await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2 + 12, { steps: 8 });
    // The copy is drawn on a render after the moves: wait for it, the mouse still down, then count.
    await page.locator('[data-photo-ghost]').waitFor({ state: 'attached' }).catch(() => {});
    assert.equal(await page.locator('[data-photo-ghost]').count(), 1, 'a copy of the photo follows the pointer');
    await page.mouse.up(); await page.waitForTimeout(400);
    return;
  }
  const lifted = await page.evaluate(async ([i, j]) => {
    const t = [...document.querySelectorAll('[data-photo]')]; const a = t[i].getBoundingClientRect(); const b = t[j].getBoundingClientRect();
    const ev = (type, x, y) => new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
    const ax = a.left + a.width / 2; const ay = a.top + a.height * 0.75; const bx = b.left + b.width / 2; const by = b.top + b.height * 0.75;
    t[i].dispatchEvent(ev('pointerdown', ax, ay));
    await new Promise((r) => setTimeout(r, 480));
    window.dispatchEvent(ev('pointermove', ax + 14, ay)); window.dispatchEvent(ev('pointermove', bx, by));
    // The copy is drawn on a render, not at once: look for it again until the 60ms before the finger
    // lifts are up, giving the render its turn between looks. The finger lifts when it always did.
    const t0 = performance.now(); let ghost = !!document.querySelector('[data-photo-ghost]');
    while (!ghost && performance.now() - t0 < 60) { await new Promise((r) => setTimeout(r, 4)); ghost = !!document.querySelector('[data-photo-ghost]'); }
    await new Promise((r) => setTimeout(r, Math.max(0, 60 - (performance.now() - t0))));
    window.dispatchEvent(ev('pointerup', bx, by));
    return ghost;
  }, [from, to]);
  assert.equal(lifted, true, 'press and hold picks the photo up');
  await page.waitForTimeout(400);
}

// Each visible block the selector finds, as its lines: how many, how wide the last is beside the
// widest, and how many words it holds. A block on one line passes; a longer one passes only with two
// words or more on its last line and that line at least 60% of the widest.
const LINES = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden').map((el) => {
  const rows = new Map(); const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t;
  while ((t = walker.nextNode())) {
    const re = /\S+/g; let m;
    while ((m = re.exec(t.nodeValue))) {
      const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); const b = r.getClientRects()[0]; if (!b || !b.width) continue;
      const y = Math.round(b.top); let k = [...rows.keys()].find((x) => Math.abs(x - y) <= 3); if (k === undefined) { k = y; rows.set(k, { l: b.left, r: b.right, n: 0 }); }
      const row = rows.get(k); row.l = Math.min(row.l, b.left); row.r = Math.max(row.r, b.right); row.n += 1;
    }
  }
  const list = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => ({ w: r.r - r.l, n: r.n }));
  const widest = Math.max(0, ...list.map((r) => r.w)); const last = list[list.length - 1] || { w: 0, n: 0 };
  return { text: el.textContent.trim().slice(0, 48), lines: list.length, ratio: widest ? last.w / widest : 1, words: last.n };
});
const NEW_WORDS = '.pg-label, .pg-count, .pg-zone-label, .pg-skip, .pg-help, .pg-note, .pg-state-text, .lf-after';
async function evenLines(page, where) {
  const blocks = await page.evaluate(`(${LINES})(${JSON.stringify(NEW_WORDS)})`);
  assert.ok(blocks.length > 0, `${where}: the new words are on the screen`);
  for (const b of blocks) assert.ok(b.lines === 1 || (b.words >= 2 && b.ratio >= 0.6), `${where}: "${b.text}" ends on a short line (${JSON.stringify(b)})`);
  const orphans = (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => /pg-|lf-after/.test(o));
  assert.deepEqual(orphans, [], `${where}: no line of the new words ends on one word`);
}

// Each photo's upload state stays inside its tile, its words and its Retry: none reaches the next
// photo, whatever the width, and none runs under the cover mark or the photo's menu button.
async function inside(page, where) {
  const out = await page.locator('[data-photo]').evaluateAll((els) => els.flatMap((tile) => {
    const t = tile.getBoundingClientRect();
    const above = Math.max(0, ...[...tile.querySelectorAll('.pg-cover, .pg-menu-btn')].map((el) => el.getBoundingClientRect().bottom));
    // The words are not cut (their own scroll width); a button's box is enough (its hit area overhangs).
    return [...tile.querySelectorAll('.pg-state-text, .pg-retry')].map((el) => { const r = el.getBoundingClientRect(); return { what: el.textContent, ok: r.left >= t.left - 0.5 && r.right <= t.right + 0.5 && r.top >= t.top - 0.5 && r.bottom <= t.bottom + 0.5 && r.top >= above - 0.5 && (el.tagName === 'BUTTON' || el.scrollWidth <= Math.ceil(r.width) + 1) }; });
  }));
  assert.ok(out.length > 0, `${where}: an upload state is on the screen`);
  assert.deepEqual(out.filter((x) => !x.ok), [], `${where}: every upload state fits inside its photo`);
}

// ── a new listing: photos first, reordered and a cover made before the save ─────────────────────
async function createWithPhotos(browser, tag, [width, height, phone]) {
  const at = `${tag} ${width}`;
  const ctx = await context(browser, width, height, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const photosBefore = (await allPhotos()).length; const listingsBefore = await listingIds();

  // Closing without saving stores nothing, and the next form starts with no photo.
  await openNew(page, phone);
  await page.locator('[data-photo-input]').setInputFiles([file(A), file(B)]);
  await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 2, null, { timeout: 30000 });
  await press(page, phone, page.locator('.lf-foot').getByRole('button', { name: 'Cancel', exact: true }));
  await page.locator('.lf-panel').waitFor({ state: 'detached', timeout: 15000 }); await page.waitForTimeout(300);
  assert.equal((await allPhotos()).length, photosBefore, `${at}: closing without saving uploads nothing`);
  assert.deepEqual(await listingIds(), listingsBefore, `${at}: and makes no listing`);

  await openNew(page, phone);
  assert.equal(await page.locator('[data-photo]').count(), 0, `${at}: the photos picked before were not kept`);
  // The photos are the first thing on the form, above the address and the rent.
  assert.equal(await page.locator('.lf-scroll').evaluate((el) => el.firstElementChild.dataset.sec), 'photos', `${at}: the photos are the form's first section`);
  assert.ok(await visible(page, '[data-photo-zone]'), `${at}: one large drop zone`);
  assert.equal((await page.locator('[data-photo-zone]').textContent()).trim(), 'Add photos', `${at}: that says Add photos`);
  const zone = await page.locator('[data-photo-zone]').boundingBox(); const field = await page.locator('#lf-address').boundingBox();
  assert.ok(Math.abs(zone.width - field.width) <= 2 && Math.abs(zone.x - field.x) <= 2, `${at}: the zone fills the width of the form (${zone.width} for ${field.width})`);
  assert.ok(zone.height >= 160, `${at}: and is large (${zone.height}px tall)`);
  assert.ok(zone.y + zone.height <= field.y, `${at}: above the address`);
  if (phone) {
    // A phone's first step reads the photos, then its title, then the address; the top bar holds
    // the progress line, New listing and Step 1 of 3, and no step title.
    assert.equal(await page.locator('[role=progressbar]').getAttribute('aria-valuenow'), '1', `${at}: on the first step`);
    const heading = page.locator('[data-step-heading]');
    assert.ok(await visible(page, '[data-step-heading]'), `${at}: the step's title is in the form`);
    assert.equal((await heading.textContent()).trim(), 'Where is it?');
    assert.ok(zone.y + zone.height <= (await heading.boundingBox()).y, `${at}: under the photos`);
    assert.ok((await heading.boundingBox()).y + (await heading.boundingBox()).height <= field.y, `${at}: over the address`);
    assert.doesNotMatch(await page.locator('.lf-top').innerText(), /Where is it/, `${at}: and not in the top bar`);
    assert.equal(await page.locator('.lf-top .lf-step-title').count(), 0);
  } else {
    assert.ok(zone.y < await top(page, '#lf-rent'), `${at}: and above the rent`);
    assert.equal(await page.locator('[data-step-heading]').count(), 0, `${at}: the desktop keeps its section titles`);
    assert.equal(await page.locator('[data-sec="1"] .lf-sec-h').textContent(), 'Where is it?');
  }
  assert.equal((await page.locator('[data-photo-skip]').textContent()).trim(), 'Skip photos for now', `${at}: the skip is there to see`);
  // What tenants see: with no photo it leads with nothing, as it always did.
  assert.equal(await page.locator('[data-preview-cover]').count(), 0, `${at}: no photo, no cover in the preview`);
  await evenLines(page, `${at}, the empty form`);
  await shot(page, `${tag}-${width}-empty`);

  // Chosen first: previews, nothing uploaded, nothing drawn over them.
  await page.locator('[data-photo-input]').setInputFiles([file(A), file(B), file(C)]);
  await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3, null, { timeout: 30000 }); await page.waitForTimeout(300);
  const [kA, kB, kC] = await keys(page);
  let now = await tiles(page);
  assert.deepEqual(now.map((t) => t.status), ['waiting', 'waiting', 'waiting'], `${at}: the three photos wait in the browser`);
  assert.deepEqual(now.map((t) => t.state), ['', '', ''], `${at}: with no upload state drawn on them`);
  assert.deepEqual(now.map((t) => t.cover), [true, false, false], `${at}: the first is the cover`);
  assert.equal(await page.locator('[data-photo-later]').textContent(), 'Photos upload when you save the listing.');
  assert.equal(await page.locator('[data-photo-zone]').count(), 0, `${at}: the zone is now the grid`);
  assert.ok(await top(page, '[data-photo]') < await top(page, '#lf-address'), `${at}: the grid is above the address`);
  // What tenants see leads with the cover photo, at the top of its card, the way the apply page
  // does: the first photo of the grid, three by two, above the words, edge to edge.
  const srcOf = (key) => page.locator(`[data-photo="${key}"] .pg-img`).getAttribute('src');
  const previewCover = () => page.evaluate(() => {
    // The preview is drawn twice (beside the form on a desktop, under it on a phone): the one on screen, else the first.
    const all = [...document.querySelectorAll('[data-listing-preview]')];
    const shown = all.find((el) => el.getClientRects().length > 0) || all[0];
    const cover = shown && shown.querySelector('[data-preview-cover]'); const img = cover && cover.querySelector('img');
    const card = shown && shown.querySelector('.lf-pcard'); const label = shown && shown.querySelector('.lf-pcard-k');
    const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; };
    return { count: all.length, covers: all.map((el) => { const i = el.querySelector('[data-preview-cover] img'); return i ? i.getAttribute('src') : null; }), src: img ? img.getAttribute('src') : null, onScreen: !!(shown && shown.getClientRects().length), first: !!(card && cover && card.firstElementChild === cover), cover: cover ? box(cover) : null, card: card ? box(card) : null, label: label ? box(label) : null, loaded: !!(img && img.complete && img.naturalWidth > 0), fit: img ? getComputedStyle(img).objectFit : null };
  });
  let pv = await previewCover();
  assert.equal(pv.src, await srcOf(kA), `${at}: the preview leads with the first photo, the cover`);
  assert.deepEqual(pv.covers, pv.covers.map(() => pv.src), `${at}: in each place the preview is drawn`);
  assert.ok(pv.first, `${at}: the cover is the first thing in the preview's card`);
  if (pv.onScreen) {
    assert.ok(pv.loaded, `${at}: the cover's own bytes are drawn`);
    assert.ok(Math.abs(pv.cover.w / pv.cover.h - 1.5) < 0.02, `${at}: three by two, as on the apply page (${pv.cover.w} by ${pv.cover.h})`);
    assert.ok(Math.abs(pv.cover.top - pv.card.top) <= 1.5 && Math.abs(pv.cover.left - pv.card.left) <= 1.5 && Math.abs(pv.cover.right - pv.card.right) <= 1.5, `${at}: at the top of the card, edge to edge (${JSON.stringify([pv.cover, pv.card])})`);
    assert.ok(pv.cover.bottom <= pv.label.top, `${at}: above the card's words`);
    assert.equal(pv.fit, 'cover');
    await shot(page, `${tag}-${width}-preview-cover`);
  }
  // Reordered with a drag, then a cover made from the menu.
  await drag(page, phone, 0, 1);
  assert.deepEqual(await keys(page), [kB, kA, kC], `${at}: the drag reorders`);
  pv = await previewCover();
  assert.equal(pv.src, await srcOf(kB), `${at}: the preview follows the new cover`);
  await menu(page, phone, 2, 'Make cover');
  assert.deepEqual(await keys(page), [kC, kB, kA], `${at}: Make cover puts the photo first`);
  assert.deepEqual((await tiles(page)).map((t) => t.cover), [true, false, false], `${at}: and marks it the cover`);
  assert.equal((await allPhotos()).length, photosBefore, `${at}: nothing is uploaded before the save`);
  await evenLines(page, `${at}, the form with photos`);
  await page.locator('[data-photos-field]').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' })); await page.waitForTimeout(200);
  await shot(page, `${tag}-${width}-photos`);

  // Saved: only the photos, each with its progress, then the apply link.
  await fillDetails(page, phone, `${width === 390 ? '31' : '33'} ${tag === 'webkit' ? 'Cover' : 'Order'} Lane, Toronto`);
  let release; const gate = new Promise((r) => { release = r; });
  const held = /\/api\/listings\/photo-upload/;
  await page.route(held, async (route) => { await gate; await route.continue().catch(() => null); });
  await press(page, phone, page.getByRole('button', { name: 'Create listing' }));
  await page.locator('[data-listing-form][data-photos-only]').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => !!document.querySelector('[data-photo][data-status="sending"]'), null, { timeout: 30000 });
  now = await tiles(page);
  assert.deepEqual(now.map((t) => t.status), ['sending', 'waiting', 'waiting'], `${at}: one at a time, the cover first`);
  assert.match(now[0].state, /^Uploading \d+%$/, `${at}: each with its progress`);
  assert.deepEqual(now.slice(1).map((t) => t.state), ['Waiting', 'Waiting'], `${at}: the others say they wait`);
  assert.equal(await visible(page, '#lf-address'), false, `${at}: the form shows only the photos while they upload`);
  if (phone) assert.equal(await page.locator('[role=progressbar]').count(), 0, `${at}: with no step over them`);
  await inside(page, `${at}, uploading`);
  await shot(page, `${tag}-${width}-uploading`);
  if (phone) { await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(300); await inside(page, `${tag} 320, uploading`); await page.setViewportSize({ width, height }); await page.waitForTimeout(200); }
  release();
  await page.locator('[data-listing-done]').waitFor({ timeout: 60000 });
  await page.unroute(held);
  const made = (await listingIds()).filter((id) => !listingsBefore.includes(id));
  assert.equal(made.length, 1, `${at}: one listing made`);
  const stored = await storedFor(made[0]);
  assert.deepEqual(dims(stored), [C.size, B.size, A.size], `${at}: stored in the grid's order, the cover first`);
  assert.deepEqual(stored.map((p) => p.position), [0, 1, 2]);
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${at}: no page error`);
  await ctx.close();
}

// ── a new listing with no photos ────────────────────────────────────────────────────────────────
async function createWithout(browser, tag, [width, height, phone]) {
  const at = `${tag} ${width}`;
  const ctx = await context(browser, width, height, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const listingsBefore = await listingIds();
  await openNew(page, phone);
  const skip = page.locator('[data-photo-skip]');
  // Quiet: the form's outlined button, never red in its words, its fill or its edge, small, nothing
  // that reads as a warning; and a button, never underlined text (tests/nativeTouch.test.mjs).
  const look = await skip.evaluate((el) => { const cs = getComputedStyle(el); return { tag: el.tagName, color: cs.color, bg: cs.backgroundColor, edge: cs.borderTopColor, line: cs.textDecorationLine, size: parseFloat(cs.fontSize), role: el.closest('[role=alert]') ? 'alert' : '' }; });
  const red = await page.evaluate(() => { const probe = document.createElement('span'); document.body.appendChild(probe); const out = ['--c-red', '--c-danger', '--c-red-fill', '--c-red-text'].map((v) => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; }); probe.remove(); return out; });
  for (const k of ['color', 'bg', 'edge']) assert.ok(!red.includes(look[k]), `${at}: the skip has no red (${k} ${look[k]})`);
  assert.equal(look.tag, 'BUTTON', `${at}: the skip is a button`); assert.equal(look.line, 'none', `${at}: with no underline`);
  assert.ok(look.size <= 15 && !look.role, `${at}: and small, with no alert (${JSON.stringify(look)})`);
  assert.ok((await skip.boundingBox()).height >= 44, `${at}: a full size target`);
  await press(page, phone, skip); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'lf-address', `${at}: Skip photos for now goes straight to the address`);
  assert.deepEqual([await page.locator('[data-photo-zone]').count(), await page.locator('[data-photo-skip]').count(), await page.locator('[data-photo-add]').count()], [0, 0, 1], `${at}: the zone folds to its Add photos tile`);
  assert.equal(await page.locator('[data-photos-field] [role=alert]').count(), 0, `${at}: and nothing warns`);
  if (phone) assert.equal(await page.locator('[role=progressbar]').getAttribute('aria-valuenow'), '1', `${at}: still the first step`);
  await shot(page, `${tag}-${width}-skipped`);
  await fillDetails(page, phone, `${width === 390 ? '35' : '37'} ${tag === 'webkit' ? 'Plain' : 'Bare'} Street, Toronto`);
  await press(page, phone, page.getByRole('button', { name: 'Create listing' }));
  await page.locator('[data-listing-done]').waitFor({ timeout: 60000 });
  const made = (await listingIds()).filter((id) => !listingsBefore.includes(id));
  assert.equal(made.length, 1, `${at}: the listing is made`);
  assert.equal((await storedFor(made[0])).length, 0, `${at}: with no photo`);
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${at}: no page error`);
  await ctx.close();
}

// ── an edit: the photos first, then the details ─────────────────────────────────────────────────
async function editFirst(browser, tag, [width, height, phone]) {
  const at = `${tag} ${width}`;
  await fake('/__fake/photos?listing=L1&n=3');
  const ctx = await context(browser, width, height, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await openEdit(page);
  await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3, null, { timeout: 30000 }); await page.waitForTimeout(300);
  assert.equal(await page.locator('.lf-scroll').evaluate((el) => el.firstElementChild.dataset.sec), 'photos', `${at}: on an edit the photos come first too`);
  assert.ok(await top(page, '[data-photo]') < await top(page, '#lf-address'), `${at}: above the address`);
  assert.ok(await top(page, '#lf-address') < await top(page, '#lf-rent'), `${at}: then the details, in their order`);
  const ids = (await storedFor('L1')).map((p) => p.id);
  assert.deepEqual(await keys(page), ids.map((id) => `p${id}`), `${at}: the stored photos in their order`);
  assert.deepEqual((await tiles(page)).map((t) => [t.status, t.cover, t.state]), [['done', true, ''], ['done', false, ''], ['done', false, '']], `${at}: the cover marked, nothing waiting`);
  assert.equal(await page.locator('[data-photo-skip]').count(), 0, `${at}: no skip where there are photos`);
  await page.locator('.lf-scroll').evaluate((el) => { el.scrollTop = 0; }); await page.waitForTimeout(150);
  await shot(page, `${tag}-${width}-edit`);
  await page.locator('.lf-foot').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('[data-listing-form]').waitFor({ state: 'detached', timeout: 15000 });
  // A listing with no photo: the zone, first.
  await fake('/__fake/photos?listing=L1&n=0');
  await openEdit(page);
  assert.ok(await visible(page, '[data-photo-zone]'), `${at}: an edit with no photo shows the zone`);
  assert.ok(await top(page, '[data-photo-zone]') < await top(page, '#lf-address'), `${at}: above the address`);
  await page.locator('.lf-foot').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('[data-listing-form]').waitFor({ state: 'detached', timeout: 15000 });
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${at}: no page error`);
  await ctx.close();
}

// ── a failed upload after the save ──────────────────────────────────────────────────────────────
async function failedAfterSave(browser, tag, [width, height, phone], wider) {
  const at = `${tag} ${width}`;
  const ctx = await context(browser, width, height, { phone }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const listingsBefore = await listingIds();
  await openNew(page, phone);
  await page.locator('[data-photo-input]').setInputFiles([file(A), file(B)]);
  await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 2, null, { timeout: 30000 });
  const [kA, kB] = await keys(page);
  await fillDetails(page, phone, `${width === 390 ? '39' : '41'} ${tag === 'webkit' ? 'Retry' : 'Again'} Road, Toronto`);
  await fake('/__fake/photos?fail=1');
  try {
    await press(page, phone, page.getByRole('button', { name: 'Create listing' }));
    await page.locator('[data-after-create-note]').waitFor({ timeout: 60000 }); await page.waitForTimeout(300);
  } finally { await fake('/__fake/photos?fail=0'); }
  const made = (await listingIds()).filter((id) => !listingsBefore.includes(id));
  assert.equal(made.length, 1, `${at}: the listing is saved`);
  assert.deepEqual((await tiles(page)).map((t) => [t.key, t.status, t.retry]), [[kA, 'failed', true], [kB, 'failed', true]], `${at}: Retry on each photo that failed, in the grid's order`);
  assert.equal(await page.locator('[data-after-create-note]').textContent(), 'The listing is saved. Some photos did not upload: press Retry on each, or Continue to go on without them.');
  assert.equal(await visible(page, '#lf-address'), false, `${at}: only the photos are on the form`);
  if (phone) assert.equal(await page.locator('[role=progressbar]').count(), 0, `${at}: with no step over them`);
  await evenLines(page, `${at}, a failed upload`); await inside(page, `${at}, a failed upload`);
  await shot(page, `${tag}-${width}-failed`);
  for (const w of wider) { await page.setViewportSize({ width: w, height: phone ? 844 : 1080 }); await page.waitForTimeout(300); await evenLines(page, `${tag} ${w}, a failed upload`); await inside(page, `${tag} ${w}, a failed upload`); await shot(page, `${tag}-${w}-failed`); }
  await page.setViewportSize({ width, height }); await page.waitForTimeout(300);
  // Retried in the other order: the stored order is still the grid's.
  await press(page, phone, page.locator(`[data-photo="${kB}"] [data-photo-retry]`));
  await page.waitForFunction((k) => document.querySelector(`[data-photo="${k}"]`).dataset.status === 'done', kB, { timeout: 30000 });
  await press(page, phone, page.locator(`[data-photo="${kA}"] [data-photo-retry]`));
  await page.waitForFunction(() => [...document.querySelectorAll('[data-photo]')].every((e) => e.dataset.status === 'done'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  assert.deepEqual(dims(await storedFor(made[0])), [A.size, B.size], `${at}: retried last, the first photo is still the cover`);
  await press(page, phone, page.locator('[data-after-create-continue]'));
  await page.locator('[data-listing-done]').waitFor({ timeout: 30000 });
  assert.deepEqual(errors.filter((e) => !/Load failed|cancelled/i.test(e)), [], `${at}: no page error`);
  await ctx.close();
}

// ── the new words at the widths of the layout rule ──────────────────────────────────────────────
async function wordsWalk(browser, tag) {
  for (const [width, height, phone] of [[320, 568, true], [390, 844, true], [1440, 900, false], [1920, 1080, false]]) {
    const ctx = await context(browser, width, height, { phone }); const page = await ctx.newPage();
    await openNew(page, phone);
    await evenLines(page, `${tag} ${width}, the empty form`);
    await page.locator('[data-photo-input]').setInputFiles([file(A), file(B), file(C)]);
    await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3, null, { timeout: 30000 }); await page.waitForTimeout(300);
    await evenLines(page, `${tag} ${width}, the form with photos`);
    await ctx.close();
  }
}

// The screenshots of the report in the dark theme (RL_SHOTS only): the same screens, nothing asserted.
async function darkShots(browser, tag) {
  if (!SHOTS) return;
  await fake('/__fake/photos?listing=L1&n=3');
  for (const [width, height, phone] of [[390, 844, true], [1280, 900, false]]) {
    const ctx = await context(browser, width, height, { phone, dark: true }); const page = await ctx.newPage();
    await openNew(page, phone); await shot(page, `${tag}-${width}-dark-empty`);
    await page.locator('[data-photo-input]').setInputFiles([file(A), file(B), file(C)]);
    await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3, null, { timeout: 30000 }); await page.waitForTimeout(500);
    await shot(page, `${tag}-${width}-dark-photos`);
    await openEdit(page); await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3, null, { timeout: 30000 }); await page.waitForTimeout(300);
    await shot(page, `${tag}-${width}-dark-edit`);
    await ctx.close();
  }
}

async function walk(type, launch, tag) {
  const browser = await type.launch(launch);
  try {
    await fake('/__fake/state?details=1&feedback=0&unit=reset&listing=L1'); await fake('/__fake/photos?fail=0');
    for (const size of [[390, 844, true], [1280, 900, false]]) {
      walkStep(`${tag} ${size[0]}: a new listing, photos first`); await createWithPhotos(browser, tag, size);
      walkStep(`${tag} ${size[0]}: a new listing with no photos`); await createWithout(browser, tag, size);
      walkStep(`${tag} ${size[0]}: an edit`); await editFirst(browser, tag, size);
      walkStep(`${tag} ${size[0]}: a failed upload after the save`); await failedAfterSave(browser, tag, size, size[2] ? [320] : [1440, 1920]);
    }
    walkStep(`${tag}: the new words at 320, 390, 1440 and 1920`); await wordsWalk(browser, tag);
    await darkShots(browser, tag);
  } finally { await fake('/__fake/photos?fail=0').catch(() => null); await fake('/__fake/state?details=0').catch(() => null); await browser.close(); }
}
test('the listing form starts with its photos in WebKit at 390 and 1280', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('the listing form starts with its photos in Chrome at 390 and 1280', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
