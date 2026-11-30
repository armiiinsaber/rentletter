// The document viewer's own zoom (components/dashboard/DocumentViewer.js), now that the installed
// app never zooms the page, in WebKit (Safari's engine) and in Chrome, on the real listing page
// over the fake stack in a production build (tests/helpers/fakeNextServer.mjs on 3200), at 390 by
// 844 with an iPhone user agent at 3x. A held employment letter (a PDF of three pages, which
// pdf.js draws), a held pay stub (a PNG), and a bank letter in Persian and a reference letter in
// Chinese (PDFs that name fonts they do not hold), opened from Documents held:
//   1. Safari: the letter opens fitted, its page drawn at the screen's density. A real double tap
//      zooms it to 2x about the finger; once it holds still, the part on screen is drawn again for
//      the zoom, one canvas pixel to each device pixel. A double tap fits it. A pinch zooms it to
//      4x, the most, drawn again at 4x (the page's own canvas would be four times stretched); a
//      drag moves it, then stops at the page's own edge, and the part then on screen is drawn
//      again; a double tap fits it. Zoomed, Next moves to page 2, fitted; a swipe to page 3, fitted,
//      the first page's canvas given back. The browser takes no pinch inside the viewer
//      (touch-action pan-x fitted, none zoomed).
//   2. The installed app (navigator.standalone, its scale locked): the same double tap (through
//      the double tap guard of components/themeHead.js, which cancels the second touchend), pinch,
//      drag and fit.
//   3. The pay stub: fitted, a real double tap, a pinch, a drag and a double tap back; zoomed, then
//      closed, the letter opens again fitted.
//   4. A desktop at 1280: ctrl with the wheel (a trackpad pinch in Chrome) and cmd with the wheel
//      zoom about the pointer, each wheel prevented and the screen's density unchanged, so the
//      browser's own zoom never moved; the wheel alone moves the zoomed page; a double click fits
//      it; Safari's gesture events zoom it and are prevented; Next and the arrow keys move between
//      pages, each fitted.
//   5. Dark: fitted and zoomed, for the screenshots.
//   6. The viewer's three notes, opening, a lapsed link and could not be shown here: no line ending
//      on one word alone, the lines of about one length, at 320, 390, 1440 and 1920, balanced or
//      not; Open in browser 44px tall under the last.
//   7. Other scripts and the fonts a PDF does not hold: the Persian line and the form's tick draw,
//      and pdf.js asks for its Dingbats font; the Chinese lines draw, and pdf.js asks for the two
//      character maps they need; the plain letter asks for no file of public/pdfjs. With those
//      files refused, the Chinese lines do not draw at all: the character maps are what draws them.
//   8. No dead end: a file pdf.js cannot read, a request that fails before an answer (as one refused
//      for want of a CORS header does), a file past 30 MB, an image the browser cannot show, and
//      pdf.js's worker refused (as on a browser that cannot start it) each give "This document
//      could not be shown here." and Open in browser, which opens the same signed link in a new
//      tab; a lapsed link gives "Close it and press View again." and no Open in browser.
// The page's scale is read after every gesture and stays 1. In WebKit the pinch and the drag are
// the pointer events the viewer reads (Playwright's WebKit takes no multi touch); in Chrome they
// are real fingers (CDP touch events). The double taps are real taps in both.
// Screenshots at 390 to /tmp/doc-zoom/. DOCZOOM_BASE=<url> walks a fake stack server already
// running there instead, and leaves it running. A WebKit walk fails, never skips, when the binary
// is missing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { APP_VIEWPORT, VIEWPORT } from '../../components/themeHead.js';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const PORT = 3200; const BASE = process.env.DOCZOOM_BASE || `http://localhost:${PORT}`;
const ROOT = new URL('../..', import.meta.url).pathname;
const OUT = '/tmp/doc-zoom';
const IOS_CANVAS = 16777216; // the most pixels iOS draws in one canvas
let fake = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  mkdirSync(OUT, { recursive: true });
  if (!(haveWebkit || haveChrome) || process.env.DOCZOOM_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fake = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fake, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fake.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } }
  if (!process.env.DOCZOOM_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// The documents: a letter of three pages with 10 point text, six point fine print and hairlines of
// a quarter point, and a pay stub photographed at 1200 by 1600.
async function letterPdf() {
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let n = 1; n <= 3; n++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Employment letter, page ${n}`, { x: 56, y: 730, size: 20, font: bold, color: rgb(0.06, 0.06, 0.06) });
    for (let i = 0; i < 28; i++) p.drawText(`Line ${i + 1}: Northwind Clinic confirms the applicant is employed full time since 2021.`, { x: 56, y: 690 - i * 20, size: 10, font });
    for (let i = 0; i < 12; i++) p.drawLine({ start: { x: 56, y: 120 - i * 6 }, end: { x: 556, y: 120 - i * 6 }, thickness: 0.25, color: rgb(0, 0, 0) });
    p.drawText('Fine print at six points: the employer signs this letter on its own letterhead.', { x: 56, y: 40, size: 6, font });
  }
  return Buffer.from(await doc.save());
}
function stubPng(w = 1200, h = 1600) {
  const rows = [];
  for (let y = 0; y < h; y++) { const r = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { const line = y % 40 < 2 || x % 60 < 1; r[1 + x * 3] = line ? 20 : 245; r[2 + x * 3] = line ? 20 : 245; r[3 + x * 3] = line ? 20 : 238; } rows.push(r); }
  const chunk = (kind, data) => { const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
// A PDF written object by object (ASCII only), with its cross reference table.
function pdfFrom(objects) {
  let out = '%PDF-1.7\n'; const offs = [];
  objects.forEach((body, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const stream = (s) => `<< /Length ${Buffer.byteLength(s, 'latin1')} >>\nstream\n${s}\nendstream`;
const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');
// Persian, "درخواست اجاره" (a rental request), in a font the file names (B Nazanin) and does not
// hold: two byte glyph codes (Identity-H), a ToUnicode map to the letters' joined forms in the order
// they are drawn, left to right, and the widths of those forms in the font a phone draws them with,
// as a file made with a font of that kind carries. Under it a tick in ZapfDingbats, a form's box.
const FA_FORMS = [0xFEE9, 0xFEAD, 0xFE8E, 0xFE9F, 0xFE8D, 0x0020, 0xFE96, 0xFEB3, 0xFE8D, 0xFEEE, 0xFEA7, 0xFEAD, 0xFEA9];
function persianPdf() {
  const unique = [...new Set(FA_FORMS)]; const cid = (u) => unique.indexOf(u) + 1;
  const cmap = ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap', '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
    '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange', `${unique.length} beginbfchar`, ...unique.map((u) => `<${hex4(cid(u))}> <${hex4(u)}>`), 'endbfchar', 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'].join('\n');
  const content = `BT /F1 40 Tf 1 0 0 1 300 680 Tm <${FA_FORMS.map((u) => hex4(cid(u))).join('')}> Tj ET\nBT /F2 44 Tf 1 0 0 1 56 400 Tm (4) Tj ET`;
  return pdfFrom([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 8 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /BNazanin /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 9 0 R >>',
    stream(content),
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /BNazanin /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /DW 500 /W [1 [350 408 292 614 292 278 641 739 391 614 408]] /CIDToGIDMap /Identity >>',
    '<< /Type /FontDescriptor /FontName /BNazanin /Flags 32 /FontBBox [-200 -300 1200 1000] /ItalicAngle 0 /Ascent 900 /Descent -300 /CapHeight 700 /StemV 80 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>',
    stream(cmap),
  ]);
}
// Chinese, "租赁申请" and "雇主证明信" (a rental application, an employer's letter), in STSong-Light, the
// Adobe font Acrobat stands in, not held in the file: UCS-2 text under the predefined CMap
// UniGB-UCS2-H, which only pdf.js's character maps turn into glyphs.
function chinesePdf() {
  const line = (t) => [...t].map((ch) => hex4(ch.codePointAt(0))).join('');
  const content = `BT /F1 40 Tf 1 0 0 1 56 680 Tm <${line('租赁申请')}> Tj ET\nBT /F1 40 Tf 1 0 0 1 56 610 Tm <${line('雇主证明信')}> Tj ET`;
  return pdfFrom([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>',
    stream(content),
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 7 0 R /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>',
  ]);
}
// Each held document's bytes, by the key in its storage path (tests/helpers/fakeNextServer.mjs).
const FILES = { letter: null, stub: stubPng(), fa: persianPdf(), zh: chinesePdf() };
const BROKEN = Buffer.from('These bytes are not the document the link names.');

// The fake bucket signs links to signed.example; the walk answers them as the storage would, with
// the open CORS header the real storage sends. signed (a value, or a function read at each request):
// ok; refused (the storage's answer to a lapsed link); held (never answered until the walk lets it
// go); broken (bytes no viewer can read); failed (no answer: the request fails, as a read the
// browser refuses for want of a CORS header does in the page; Playwright's routes do not enforce
// CORS, so the walk fails the request itself); huge (31 MB). files: false refuses public/pdfjs.
async function context(browser, { phone = true, width = 390, height = 844, standalone = false, dark = false, signed = 'ok', held = [], files = true } = {}) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { deviceScaleFactor: 2 }) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  await ctx.route('https://signed.example/**', (r) => {
    const mode = typeof signed === 'function' ? signed() : signed;
    if (mode === 'held') { held.push(r); return undefined; }
    const key = (/DH-(\w+)-J/.exec(r.request().url()) || [])[1];
    const type = key === 'stub' ? 'image/png' : 'application/pdf';
    if (mode === 'refused') return r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: '{"error":"InvalidJWT"}' });
    if (mode === 'failed') return r.abort('failed');
    if (mode === 'broken') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body: BROKEN });
    if (mode === 'huge') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body: Buffer.concat([FILES[key], Buffer.alloc(31 * 1024 * 1024, 0x20)]) });
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': type }, body: FILES[key] });
  });
  if (!files) await ctx.route('**/pdfjs/**', (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  if (standalone) await ctx.addInitScript(() => { Object.defineProperty(window.navigator, 'standalone', { get: () => true, configurable: true }); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const json = async (path) => (await fetch(`${BASE}${path}`)).json();
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const header = (page, link) => page.locator(`#applicant-${link} [role=button][aria-controls$="-body"]`).first();

async function openListing(page) {
  await page.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  await header(page, 'J1').waitFor({ timeout: 60000 }); await page.waitForTimeout(300);
  await header(page, 'J1').click();
  await page.locator('button[aria-label="View employment letter"]').waitFor({ timeout: 30000 });
}
// View a held document; for a PDF, until the page in view is drawn, for an image until it is shown.
async function view(page, kind, { ready = true } = {}) {
  const b = page.locator(`button[aria-label="View ${kind}"]`);
  await b.scrollIntoViewIfNeeded(); await b.click();
  await page.locator('[data-doc-stage]').waitFor({ timeout: 30000 });
  if (ready) {
    await page.waitForFunction(() => {
      const s = document.querySelector('[data-doc-stage]'); if (!s || s.dataset.docState !== 'ready') return false;
      if (s.dataset.docKind === 'image') { const i = s.querySelector('img.dv-page'); return !!(i && i.complete && i.getBoundingClientRect().width > 1); }
      return !!s.querySelector(`[data-doc-page="${s.dataset.docAt}"] canvas[data-drawn]`);
    }, null, { timeout: 60000 });
  }
  await page.waitForTimeout(450); // the sheet's rise
}
async function close(page) {
  await page.locator('[data-sheet] button', { hasText: 'Close' }).first().click();
  await page.locator('[data-doc-stage]').waitFor({ state: 'detached', timeout: 10000 }); await page.waitForTimeout(200);
}
// Where everything is: the zoom, the page in view and its box, the slide's, the canvases'.
const read = (page) => page.evaluate(() => {
  const s = document.querySelector('[data-doc-stage]'); const at = Number(s.dataset.docAt);
  const slide = s.querySelector(`[data-doc-slide="${at}"]`); const el = s.querySelector(`[data-doc-page="${at}"]`);
  const box = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height });
  const d = el && el.querySelector('canvas[data-doc-detail]'); const base = el && el.querySelector('canvas[data-doc-base]');
  return {
    zoom: Number(s.dataset.zoom), at, pages: Number(s.dataset.docPages), kind: s.dataset.docKind, sharp: s.dataset.sharp ? Number(s.dataset.sharp) : null,
    page: el ? box(el.getBoundingClientRect()) : null, slide: box(slide.getBoundingClientRect()), touch: getComputedStyle(slide).touchAction,
    detail: d ? { cw: d.width, ch: d.height, ...box(d.getBoundingClientRect()), count: el.querySelectorAll('canvas[data-doc-detail]').length } : null,
    base: base ? { cw: base.width, w: base.getBoundingClientRect().width } : null,
    count: s.querySelector('[data-doc-count]') ? s.querySelector('[data-doc-count]').textContent : null,
    scale: window.visualViewport ? window.visualViewport.scale : 1, dpr: window.devicePixelRatio,
  };
});
const rest = async (page) => { await page.waitForFunction(() => { const s = document.querySelector('[data-doc-stage]'); return !!s && !s.hasAttribute('data-moving'); }, null, { timeout: 10000 }); await frames(page); };
const sharpAt = (page, z) => page.waitForFunction((want) => { const s = document.querySelector('[data-doc-stage]'); return !!s && Number(s.dataset.sharp) === want; }, z, { timeout: 20000 });
// The track at rest on page i: the page in view counted, the scroll there (a smooth scroll counts
// the next page from halfway).
const onPage = async (page, i) => {
  await page.waitForFunction((want) => { const s = document.querySelector('[data-doc-stage]'); const t = s && s.querySelector('[data-doc-track]'); return !!t && s.dataset.docAt === String(want) && Math.abs(t.scrollLeft - want * t.clientWidth) <= 1 && !!s.querySelector(`[data-doc-page="${want}"] canvas[data-drawn]`); }, i, { timeout: 20000 });
  await frames(page);
};
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg} (${a.toFixed(2)} against ${b.toFixed(2)})`);

// The detail canvas at a zoom: one canvas pixel to each device pixel, over all of the page on
// screen, under the most iOS draws.
function sharp(st, z, tag) {
  assert.equal(st.zoom, z, `${tag}: at ${z}x`);
  assert.ok(st.detail, `${tag}: at ${z}x the part on screen is drawn again`);
  assert.equal(st.detail.count, 1, `${tag}: one detail canvas`);
  const ratio = st.detail.cw / (st.detail.w * st.dpr);
  assert.ok(ratio > 0.99 && ratio < 1.01, `${tag}: at ${z}x the detail canvas has one pixel to each device pixel (${ratio.toFixed(4)})`);
  const vis = { l: Math.max(st.page.l, st.slide.l), t: Math.max(st.page.t, st.slide.t), r: Math.min(st.page.r, st.slide.r), b: Math.min(st.page.b, st.slide.b) };
  assert.ok(st.detail.l <= vis.l + 1 && st.detail.t <= vis.t + 1 && st.detail.r >= vis.r - 1 && st.detail.b >= vis.b - 1, `${tag}: at ${z}x the detail covers all of the page on screen (${JSON.stringify(vis)} in ${JSON.stringify(st.detail)})`);
  assert.ok(st.detail.cw * st.detail.ch < IOS_CANVAS, `${tag}: at ${z}x within the pixels iOS draws (${st.detail.cw} by ${st.detail.ch})`);
}

// The gestures. A double tap is two real taps. A pinch and a drag are two and one real fingers in
// Chrome (cdp), the viewer's pointer events in WebKit.
async function doubleTap(page, x, y) { await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y); await page.waitForTimeout(80); await rest(page); }
async function pointers(page, steps) {
  await page.evaluate((list) => {
    const s = document.querySelector('[data-doc-stage]'); const el = s.querySelector(`[data-doc-slide="${s.dataset.docAt}"]`);
    const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    for (const [type, id, dx, dy] of list) el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: cx + dx, clientY: cy + dy, bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
  }, steps);
}
async function centre(page) { const st = await read(page); return { x: st.slide.l + st.slide.w / 2, y: st.slide.t + st.slide.h / 2 }; }
// Two fingers from `from` px apart to `to` px apart, up and down the screen about the centre.
async function pinch(page, cdp, from, to) {
  if (cdp) {
    const c = await centre(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y - from / 2, id: 1 }, { x: c.x, y: c.y + from / 2, id: 2 }] });
    for (let i = 1; i <= 8; i++) { const d = (from + ((to - from) * i) / 8) / 2; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x, y: c.y - d, id: 1 }, { x: c.x, y: c.y + d, id: 2 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    const steps = [['pointerdown', 1, 0, -from / 2], ['pointerdown', 2, 0, from / 2]];
    for (let i = 1; i <= 8; i++) { const d = (from + ((to - from) * i) / 8) / 2; steps.push(['pointermove', 1, 0, -d], ['pointermove', 2, 0, d]); }
    steps.push(['pointerup', 1, 0, -to / 2], ['pointerup', 2, 0, to / 2]);
    await pointers(page, steps);
  }
  await page.waitForTimeout(60); await rest(page);
}
// One finger from the centre, dx and dy across, held still before it lifts.
async function drag(page, cdp, dx, dy) {
  if (cdp) {
    const c = await centre(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + (dx * i) / 10, y: c.y + (dy * i) / 10, id: 1 }] }); await page.waitForTimeout(16); }
    await page.waitForTimeout(120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    const steps = [['pointerdown', 1, 0, 0]];
    for (let i = 1; i <= 10; i++) steps.push(['pointermove', 1, (dx * i) / 10, (dy * i) / 10]);
    steps.push(['pointerup', 1, dx, dy]);
    await pointers(page, steps);
  }
  await page.waitForTimeout(60); await rest(page);
}
const pageScale = (page) => page.evaluate(() => (window.visualViewport ? window.visualViewport.scale : 1));

// The letter on a phone: double tap, pinch, drag, fit, and the pages. Returns the scales read.
async function letterWalk(page, cdp, tag, { pages = true, shots = '' } = {}) {
  const scales = [];
  const look = async () => { const st = await read(page); scales.push(st.scale); assert.equal(st.scale, 1, `${tag}: the page itself at scale 1 (${st.scale})`); return st; };
  let st = await look();
  assert.deepEqual([st.kind, st.pages, st.at, st.zoom, st.count], ['pdf', 3, 0, 1, 'Page 1 of 3'], `${tag}: the letter, fitted, page 1 of 3`);
  assert.equal(st.touch, 'pan-x', `${tag}: fitted, the browser takes no pinch and no double tap inside the viewer`);
  near(st.base.cw, st.base.w * st.dpr, 1, `${tag}: the page drawn at the screen's density`);
  near(st.page.w, st.slide.w - 24, 0.5, `${tag}: the page fits the width with 12px each side`);
  if (shots) await shot(page, `${shots}-fitted`);

  // A real double tap zooms to 2x about the finger; held still, drawn again for 2x; another fits.
  const tap = { x: st.slide.l + st.slide.w / 2 + 60, y: st.slide.t + st.slide.h / 2 - 100 };
  const fx = (tap.x - st.page.l) / st.page.w; const fy = (tap.y - st.page.t) / st.page.h;
  await doubleTap(page, tap.x, tap.y);
  st = await look();
  assert.equal(st.zoom, 2, `${tag}: a real double tap zooms in to 2x`);
  assert.equal(st.touch, 'none', `${tag}: zoomed, the viewer takes every touch`);
  near(st.page.l + fx * st.page.w, tap.x, 1.5, `${tag}: the point tapped stays under the finger across`);
  near(st.page.t + fy * st.page.h, tap.y, 1.5, `${tag}: and down`);
  await sharpAt(page, 2); st = await look(); sharp(st, 2, tag);
  if (shots) await shot(page, `${shots}-zoomed-2x`);
  await page.waitForTimeout(350); await doubleTap(page, tap.x, tap.y);
  st = await look();
  assert.equal(st.zoom, 1, `${tag}: a real double tap on the zoomed page fits it again`);
  assert.equal(st.detail, null, `${tag}: and the detail canvas goes`);
  near(st.page.w, st.slide.w - 24, 0.5, `${tag}: the page fitted as it opened`);
  assert.equal(st.touch, 'pan-x', `${tag}: fitted again, pan-x`);

  // A pinch to 4x, the most; drawn again at 4x, where the page's own canvas is four times stretched.
  await page.waitForTimeout(350);
  await pinch(page, cdp, 80, 400);
  st = await look();
  assert.equal(st.zoom, 4, `${tag}: a pinch zooms to 4x, the most (${st.zoom})`);
  await sharpAt(page, 4); st = await look(); sharp(st, 4, tag);
  near(st.base.cw / (st.base.w * st.dpr), 0.25, 0.01, `${tag}: the page's own canvas alone would be stretched four times at 4x`);
  if (shots) await shot(page, `${shots}-zoomed-4x`);
  // A drag moves it with the finger, then stops at the page's own edge; the part on screen is drawn again.
  const l0 = st.page.l; const t0 = st.page.t;
  await drag(page, cdp, -120, -80);
  st = await look();
  near(st.page.l - l0, -120, 1.5, `${tag}: a drag moves the zoomed page with the finger across`);
  near(st.page.t - t0, -80, 1.5, `${tag}: and down`);
  for (let i = 0; i < 3; i++) await drag(page, cdp, 300, 0);
  st = await look();
  near(st.page.l, st.slide.l, 1, `${tag}: dragged far, the page stops at its own left edge`);
  await sharpAt(page, 4); st = await look(); sharp(st, 4, `${tag} after the drag`);
  await page.waitForTimeout(350);
  const c = await centre(page); await doubleTap(page, c.x, c.y);
  st = await look();
  assert.equal(st.zoom, 1, `${tag}: a double tap fits it again`);
  near(st.page.l, st.slide.l + 12, 0.5, `${tag}: centred again`);

  if (pages) {
    // Zoomed on page 1, Next: page 2, fitted. A swipe: page 3, fitted, page 1's canvas given back.
    await page.waitForTimeout(350); await doubleTap(page, c.x, c.y);
    assert.equal((await look()).zoom, 2, `${tag}: zoomed on page 1`);
    await page.locator('[data-doc-next]').tap(); await onPage(page, 1);
    st = await look();
    assert.deepEqual([st.at, st.zoom, st.count, st.touch], [1, 1, 'Page 2 of 3', 'pan-x'], `${tag}: Next moves to page 2, fitted`);
    await page.locator('[data-doc-track]').evaluate((el) => { el.scrollLeft = el.clientWidth * 2; }); await onPage(page, 2);
    st = await look();
    assert.deepEqual([st.at, st.zoom, st.count], [2, 1, 'Page 3 of 3'], `${tag}: a swipe moves to page 3, fitted`);
    assert.equal(await page.evaluate(() => document.querySelector('[data-doc-page="0"] canvas[data-doc-base]').width), 0, `${tag}: page 1's canvas given back`);
    // On page 3: a pinch zooms it, a double tap fits it.
    await pinch(page, cdp, 80, 200);
    st = await look(); assert.ok(st.zoom > 2 && st.zoom <= 4, `${tag}: page 3 zooms too (${st.zoom})`);
    await sharpAt(page, st.zoom); sharp(await look(), st.zoom, `${tag} page 3`);
    await page.waitForTimeout(350); await doubleTap(page, c.x, c.y);
    assert.equal((await look()).zoom, 1, `${tag}: and fits again`);
  }
  return scales;
}

async function phoneWalk(type, opts, engine) {
  const browser = await type.launch(opts);
  const chrome = engine === 'Chrome';
  try {
    // 1. Safari, light: the letter, then the pay stub, then the letter again.
    walkStep(`${engine}: Safari, the letter`);
    {
      const tag = `${engine} Safari`;
      const { ctx, page, errors } = await context(browser);
      await openListing(page);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('meta[name="viewport"]')].map((m) => m.content)), [VIEWPORT], `${tag}: Safari's viewport, a pinch on the page still zooms it`);
      await view(page, 'employment letter');
      const cdp = chrome ? await ctx.newCDPSession(page) : null;
      const scales = await letterWalk(page, cdp, tag, { shots: `${engine.toLowerCase()}-390-light` });
      await close(page);
      // 3. The pay stub: an image, the same zoom.
      walkStep(`${engine}: Safari, the pay stub`);
      await view(page, 'pay stub');
      let st = await read(page);
      assert.deepEqual([st.kind, st.pages, st.zoom, st.count], ['image', 1, 1, null], `${tag}: the pay stub, fitted, no page count`);
      near(st.page.w, st.slide.w - 24, 0.5, `${tag}: the photo fits the width with 12px each side`);
      near(st.page.w / st.page.h, 1200 / 1600, 0.005, `${tag}: at its own proportions`);
      const c = await centre(page);
      await doubleTap(page, c.x, c.y - 80);
      st = await read(page); assert.equal(st.zoom, 2, `${tag}: a real double tap zooms the photo to 2x`);
      await shot(page, `${engine.toLowerCase()}-390-light-photo-zoomed`);
      await pinch(page, cdp, 80, 200);
      st = await read(page); assert.equal(st.zoom, 4, `${tag}: a pinch zooms it to 4x (${st.zoom})`);
      const l0 = st.page.l; await drag(page, cdp, -90, 0);
      st = await read(page); near(st.page.l - l0, -90, 1.5, `${tag}: a drag moves the zoomed photo`);
      await page.waitForTimeout(350); await doubleTap(page, c.x, c.y);
      st = await read(page); assert.equal(st.zoom, 1, `${tag}: a double tap fits the photo again`);
      scales.push(st.scale);
      // Zoomed, then closed: another document opens fitted.
      await page.waitForTimeout(350); await doubleTap(page, c.x, c.y);
      assert.equal((await read(page)).zoom, 2, `${tag}: the photo zoomed`);
      await close(page);
      await view(page, 'employment letter');
      st = await read(page);
      assert.deepEqual([st.kind, st.at, st.zoom], ['pdf', 0, 1], `${tag}: the letter opens again on page 1, fitted`);
      scales.push(st.scale);
      assert.deepEqual([...new Set(scales)], [1], `${tag}: the page's scale 1 throughout (${scales.length} reads)`);
      if (cdp) await cdp.detach();
      assert.deepEqual(errors, [], `${tag}: no page error`);
      await ctx.close();
    }
    // 2. The installed app: the page's scale locked, the viewer still zooms the letter.
    walkStep(`${engine}: the installed app`);
    {
      const tag = `${engine} installed`;
      const { ctx, page, errors } = await context(browser, { standalone: true });
      await openListing(page);
      assert.deepEqual(await page.evaluate(() => ({ app: document.documentElement.classList.contains('rl-standalone'), metas: [...document.querySelectorAll('meta[name="viewport"]')].map((m) => m.content) })), { app: true, metas: [APP_VIEWPORT] }, `${tag}: the page's scale locked`);
      await view(page, 'employment letter');
      // The double tap guard cancels the second touchend on the viewer; the zoom is the viewer's own.
      await page.evaluate(() => { window.__ends = []; document.addEventListener('touchend', (e) => window.__ends.push(e.defaultPrevented)); });
      const cdp = chrome ? await ctx.newCDPSession(page) : null;
      const scales = await letterWalk(page, cdp, tag, { pages: false });
      assert.ok((await page.evaluate(() => window.__ends)).includes(true), `${tag}: the guard cancelled a second touchend, and the double tap still zoomed`);
      const gestures = await page.evaluate(() => { const el = document.querySelector('[data-doc-track]'); return ['gesturestart', 'gesturechange', 'gestureend'].map((t) => { const e = new Event(t, { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; }); });
      assert.deepEqual(gestures, [true, true, true], `${tag}: the iOS gesture events prevented inside the viewer`);
      assert.deepEqual([...new Set(scales)], [1], `${tag}: the page's scale 1 throughout`);
      if (cdp) await cdp.detach();
      assert.deepEqual(errors, [], `${tag}: no page error`);
      await ctx.close();
    }
    // 5. Dark, for the screenshots: fitted and zoomed.
    walkStep(`${engine}: dark`);
    {
      const tag = `${engine} dark`;
      const { ctx, page, errors } = await context(browser, { dark: true });
      await openListing(page);
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', `${tag}: the dark theme`);
      await view(page, 'employment letter');
      await shot(page, `${engine.toLowerCase()}-390-dark-fitted`);
      const st0 = await read(page);
      await doubleTap(page, st0.slide.l + st0.slide.w / 2 + 60, st0.slide.t + st0.slide.h / 2 - 100);
      await sharpAt(page, 2); sharp(await read(page), 2, tag);
      await shot(page, `${engine.toLowerCase()}-390-dark-zoomed-2x`);
      assert.equal(await pageScale(page), 1, `${tag}: the page at scale 1`);
      assert.deepEqual(errors, [], `${tag}: no page error`);
      await ctx.close();
    }
  } finally { await browser.close(); }
}

// 4. A desktop: the wheel with ctrl or cmd, the wheel alone, a double click, Safari's gesture
// events, Next and the arrow keys.
// A zoom about a point: the point of the page under it stays under it, down the page and across;
// across only once the page is wider than the room, as a narrower page stays centred.
function about(st, fx, fy, at, tag) {
  near(st.page.t + fy * st.page.h, at.y, 1.5, `${tag}: about the pointer, down`);
  if (st.page.w > st.slide.w + 1) near(st.page.l + fx * st.page.w, at.x, 1.5, `${tag}: and across`);
  else near(st.page.l + st.page.w / 2, st.slide.l + st.slide.w / 2, 1, `${tag}: narrower than the room, centred across`);
}
async function desktopWalk(type, opts, engine) {
  const browser = await type.launch(opts);
  const tag = `${engine} desktop`;
  try {
    walkStep(`${engine}: a desktop`);
    const { ctx, page, errors } = await context(browser, { phone: false, width: 1280, height: 900 });
    await openListing(page);
    await view(page, 'employment letter');
    await page.evaluate(() => { window.__wheels = []; window.addEventListener('wheel', (e) => window.__wheels.push({ prevented: e.defaultPrevented, dy: e.deltaY })); });
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    let st = await read(page);
    // A point near the middle across: a page narrower than the dialog stays centred across until
    // it is wider, so the point stays under the pointer only inside that bound.
    const fx = 0.45; const fy = 0.3;
    const at = { x: st.page.l + st.page.w * fx, y: st.page.t + st.page.h * fy };
    for (const key of ['Control', 'Meta']) {
      await page.mouse.move(at.x, at.y);
      await page.keyboard.down(key);
      await page.mouse.wheel(0, -100); await page.waitForTimeout(60);
      await page.keyboard.up(key);
      await rest(page);
      st = await read(page);
      assert.ok(st.zoom > 1.5, `${tag}: ${key === 'Meta' ? 'cmd' : 'ctrl'} with the wheel zooms the page (${st.zoom})`);
      about(st, fx, fy, at, tag);
      assert.deepEqual((await page.evaluate(() => window.__wheels.splice(0))).map((w) => w.prevented), [true], `${tag}: the wheel prevented, so the browser's own zoom never moved`);
      assert.equal(await page.evaluate(() => window.devicePixelRatio), dpr, `${tag}: the screen's density unchanged`);
      if (key === 'Control') {
        await sharpAt(page, st.zoom); sharp(await read(page), st.zoom, tag);
        // The wheel alone moves the zoomed page, by the wheel's own distance (Chrome reports the
        // same wheel at half the distance on a 2x screen, WebKit at the whole).
        const t0 = st.page.t;
        await page.mouse.wheel(0, 120); await page.waitForTimeout(60); await rest(page);
        st = await read(page);
        const wheels = await page.evaluate(() => window.__wheels.splice(0));
        assert.deepEqual(wheels.map((w) => w.prevented), [true], `${tag}: that wheel prevented too`);
        assert.ok(wheels[0].dy > 0, `${tag}: a wheel down (${wheels[0].dy})`);
        near(st.page.t - t0, -wheels[0].dy, 1.5, `${tag}: the wheel alone moves the zoomed page by its distance`);
      }
      // A double click fits it.
      await page.waitForTimeout(350);
      await page.mouse.dblclick(at.x, at.y); await page.waitForTimeout(80); await rest(page);
      assert.equal((await read(page)).zoom, 1, `${tag}: a double click fits it again`);
    }
    // A double click zooms in too; another fits.
    await page.waitForTimeout(350);
    await page.mouse.dblclick(at.x, at.y); await page.waitForTimeout(80); await rest(page);
    assert.equal((await read(page)).zoom, 2, `${tag}: a double click zooms to 2x`);
    await page.waitForTimeout(350);
    await page.mouse.dblclick(at.x, at.y); await page.waitForTimeout(80); await rest(page);
    assert.equal((await read(page)).zoom, 1, `${tag}: and another fits`);
    // Safari's gesture events (a trackpad pinch there): they zoom the page, each prevented.
    const g = await page.evaluate((p) => {
      const el = document.querySelector('[data-doc-track]');
      const fire = (type, scale) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'scale', { value: scale }); Object.defineProperty(e, 'clientX', { value: p.x }); Object.defineProperty(e, 'clientY', { value: p.y }); el.dispatchEvent(e); return e.defaultPrevented; };
      return [fire('gesturestart', 1), fire('gesturechange', 1.6), fire('gesturechange', 2.5), fire('gestureend', 2.5)];
    }, at);
    assert.deepEqual(g, [true, true, true, true], `${tag}: the gesture events prevented`);
    await rest(page);
    st = await read(page);
    assert.equal(st.zoom, 2.5, `${tag}: and they zoom the page`);
    about(st, fx, fy, at, `${tag} pinch`);
    // Next: page 2, fitted. Zoomed there, the left arrow: page 1, fitted.
    await page.locator('[data-doc-next]').click(); await onPage(page, 1);
    st = await read(page);
    assert.deepEqual([st.at, st.zoom, st.count], [1, 1, 'Page 2 of 3'], `${tag}: Next moves to page 2, fitted`);
    await page.mouse.move(at.x, at.y); await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control'); await rest(page);
    assert.ok((await read(page)).zoom > 1.5, `${tag}: page 2 zoomed`);
    await page.keyboard.press('ArrowLeft'); await onPage(page, 0);
    st = await read(page);
    assert.deepEqual([st.at, st.zoom, st.count], [0, 1, 'Page 1 of 3'], `${tag}: the left arrow moves to page 1, fitted`);
    await page.keyboard.press('ArrowRight'); await onPage(page, 1);
    assert.equal(await pageScale(page), 1, `${tag}: the page at scale 1`);
    await shot(page, `${engine.toLowerCase()}-1280-page-2`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await ctx.close();
  } finally { await browser.close(); }
}

// 6. The three notes at four widths: no line ends on one word alone, and the lines are of about one
// length (the shortest at least 60 percent of the longest).
const NOTE_LINES = () => {
  const el = document.querySelector('[data-doc-note]'); if (!el) return null;
  const words = []; const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t;
  while ((t = walker.nextNode())) { const re = /\S+/g; let m; while ((m = re.exec(t.nodeValue))) { const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); const b = r.getBoundingClientRect(); words.push({ top: Math.round(b.top), l: b.left, r: b.right }); } }
  const lines = []; for (const w of words) { const line = lines.find((x) => Math.abs(x.top - w.top) <= 3); if (line) { line.l = Math.min(line.l, w.l); line.r = Math.max(line.r, w.r); line.n += 1; } else lines.push({ top: w.top, l: w.l, r: w.r, n: 1 }); }
  return { text: el.textContent, lines: lines.map((x) => ({ n: x.n, w: Math.round(x.r - x.l) })) };
};
async function notesWalk(type, opts, engine) {
  const browser = await type.launch(opts);
  try {
    walkStep(`${engine}: the notes`);
    const WORDS = { loading: 'Opening the document', lapsed: 'This document could not be shown. Close it and press View again.', unshown: 'This document could not be shown here.' };
    for (const state of ['loading', 'lapsed', 'unshown']) {
      const tag = `${engine} ${state}`;
      const held = [];
      const { ctx, page, errors } = await context(browser, { phone: false, width: 1920, height: 1080, signed: { loading: 'held', lapsed: 'refused', unshown: 'broken' }[state], held });
      await openListing(page);
      await view(page, 'employment letter', { ready: false });
      await page.waitForFunction((s) => document.querySelector('[data-doc-stage]').dataset.docState === s, state, { timeout: 30000 });
      for (const width of [1920, 1440, 390, 320]) {
        await page.setViewportSize({ width, height: width > 1000 ? 1080 : 844 }); await page.waitForTimeout(300);
        // As this engine sets it, and as an iPhone before iOS 17.4 does (no text-wrap: balance).
        for (const wrap of ['as set', 'wrap']) {
          if (wrap === 'wrap') await page.evaluate(() => { document.querySelector('[data-doc-note]').style.textWrap = 'wrap'; });
          const note = await page.evaluate(NOTE_LINES);
          assert.ok(note, `${tag}: the note at ${width}`);
          assert.equal(note.text, WORDS[state], `${tag}: its words`);
          if (state === 'lapsed') assert.equal(note.lines.length, 2, `${tag}: a sentence a line at ${width}, text-wrap ${wrap} (${JSON.stringify(note.lines)})`);
          else assert.ok(note.lines.length <= 2, `${tag}: one line, or two at most, at ${width}, text-wrap ${wrap} (${JSON.stringify(note.lines)})`);
          const ws = note.lines.map((l) => l.w);
          assert.ok(note.lines.every((l) => l.n >= 2), `${tag}: no line of the note on one word alone at ${width}, text-wrap ${wrap} (${JSON.stringify(note.lines)})`);
          assert.ok(Math.min(...ws) >= 0.6 * Math.max(...ws), `${tag}: its lines of about one length at ${width}, text-wrap ${wrap} (${ws.join(', ')})`);
        }
        await page.evaluate(() => { document.querySelector('[data-doc-note]').style.textWrap = ''; });
        const open = await page.evaluate(() => { const a = document.querySelector('[data-doc-open]'); if (!a) return null; const r = a.getBoundingClientRect(); return { text: a.textContent, h: r.height, l: r.left, r: r.right, iw: window.innerWidth }; });
        if (state === 'unshown') {
          assert.ok(open && open.text === 'Open in browser' && open.h >= 44 && open.l >= 0 && open.r <= open.iw, `${tag}: Open in browser, 44px tall and on the screen at ${width} (${JSON.stringify(open)})`);
        } else assert.equal(open, null, `${tag}: no Open in browser`);
        const orphans = (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => /dv-/.test(o));
        assert.deepEqual(orphans, [], `${tag}: no line of the viewer ends on one word at ${width}`);
        if (width === 390) await shot(page, `${engine.toLowerCase()}-390-${state}`);
      }
      for (const r of held) await r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/pdf' }, body: FILES.letter }).catch(() => {});
      if (state === 'loading') {
        await page.waitForFunction(() => document.querySelector('[data-doc-stage]').dataset.docState === 'ready', null, { timeout: 30000 });
        assert.equal(await page.locator('[data-doc-note]').count(), 0, `${tag}: the note goes once the letter is read`);
      }
      assert.deepEqual(errors, [], `${tag}: no page error`);
      await ctx.close();
    }
  } finally { await browser.close(); }
}

// 7. Other scripts, and the fonts a PDF names and does not hold. INK counts the dark pixels of the
// page's own canvas in a box given in the page's units from its top left.
const INK = (boxes) => {
  const s = document.querySelector('[data-doc-stage]'); const c = s && s.querySelector('[data-doc-page="0"] canvas[data-doc-base]'); if (!c) return null;
  const k = c.width / 612; const x = c.getContext('2d');
  return boxes.map(([l, t, r, b]) => { const d = x.getImageData(Math.round(l * k), Math.round(t * k), Math.round((r - l) * k), Math.round((b - t) * k)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 384) n += 1; return n; });
};
const LINES = [40, 60, 580, 200]; const TICK = [40, 340, 120, 410];
async function scriptsWalk(type, opts, engine) {
  const browser = await type.launch(opts);
  try {
    for (const files of [true, false]) {
      walkStep(`${engine}: other scripts and fonts${files ? '' : ', with public/pdfjs refused'}`);
      const tag = `${engine}${files ? '' : ' without public/pdfjs'}`;
      const { ctx, page, errors } = await context(browser, { files });
      const asked = []; ctx.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/pdfjs/')) asked.push(u.pathname); });
      await openListing(page);
      if (files) {
        await view(page, 'employment letter');
        assert.deepEqual(asked.splice(0), [], `${tag}: the plain letter asks for no file of public/pdfjs`);
        await close(page);
        await view(page, 'bank letter');
        const [fa, tick] = await page.evaluate(INK, [LINES, TICK]);
        assert.ok(fa > 1500, `${tag}: the Persian line draws (${fa} dark pixels)`);
        assert.ok(tick > 500, `${tag}: and the form's tick (${tick})`);
        assert.deepEqual([...new Set(asked.splice(0))], ['/pdfjs/standard_fonts/FoxitDingbats.pfb'], `${tag}: pdf.js asks for its Dingbats font, and nothing else`);
        await shot(page, `${engine.toLowerCase()}-390-persian`);
        await close(page);
      }
      await view(page, 'reference letter');
      const [zh] = await page.evaluate(INK, [LINES]);
      if (files) {
        assert.ok(zh > 3000, `${tag}: the Chinese lines draw (${zh} dark pixels)`);
        assert.deepEqual([...new Set(asked.splice(0))].sort(), ['/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap', '/pdfjs/cmaps/UniGB-UCS2-H.bcmap'], `${tag}: pdf.js asks for the two character maps they need`);
        await shot(page, `${engine.toLowerCase()}-390-chinese`);
      } else {
        assert.ok(zh < 50, `${tag}: with the character maps refused, the Chinese lines do not draw (${zh} dark pixels)`);
      }
      assert.deepEqual(errors, [], `${tag}: no page error`);
      await ctx.close();
    }
  } finally { await browser.close(); }
}

// 8. No dead end. The signed link the viewer was given, as the open route answered it.
async function fallbackWalk(type, opts, engine) {
  const browser = await type.launch(opts);
  try {
    walkStep(`${engine}: no dead end`);
    let mode = 'broken';
    const { ctx, page, errors } = await context(browser, { signed: () => mode });
    const signed = []; const opened = [];
    ctx.on('request', (r) => { if (r.url().startsWith('https://signed.example/')) { signed.push(r.url()); if (r.isNavigationRequest()) opened.push(r.url()); } });
    await openListing(page);
    const unshown = async (kind, why) => {
      signed.length = 0;
      await view(page, kind, { ready: false });
      await page.waitForFunction(() => document.querySelector('[data-doc-stage]').dataset.docState !== 'loading', null, { timeout: 30000 });
      const tag = `${engine} ${why}`;
      assert.equal(await page.locator('[data-doc-stage]').getAttribute('data-doc-state'), 'unshown', `${tag}: this viewer cannot show it`);
      assert.equal(await page.locator('[data-doc-note]').textContent(), 'This document could not be shown here.', `${tag}: and says so`);
      const link = page.locator('[data-doc-open]');
      const a = await link.evaluate((el) => ({ text: el.textContent, href: el.href, target: el.target, rel: el.rel }));
      assert.deepEqual(a, { text: 'Open in browser', href: signed[0], target: '_blank', rel: 'noopener noreferrer' }, `${tag}: Open in browser, to the same signed link, in a new tab`);
      return { tag, link, href: a.href };
    };
    // A file pdf.js cannot read: Open in browser opens the same link in a new tab.
    const first = await unshown('employment letter', 'a file pdf.js cannot read');
    const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), first.link.click()]);
    for (let i = 0; i < 50 && !opened.length; i++) await page.waitForTimeout(100);
    assert.deepEqual(opened, [first.href], `${first.tag}: the new tab opens the same signed link`);
    await popup.close().catch(() => {});
    await close(page);
    for (const [m, kind, why] of [['failed', 'employment letter', 'a request that fails before an answer'], ['huge', 'employment letter', 'a file past 30 MB'], ['broken', 'pay stub', 'an image the browser cannot show']]) {
      mode = m; await unshown(kind, why); await close(page);
    }
    // A lapsed link: close and View again, no Open in browser to a link that no longer opens.
    mode = 'refused';
    await view(page, 'employment letter', { ready: false });
    await page.waitForFunction(() => document.querySelector('[data-doc-stage]').dataset.docState === 'lapsed', null, { timeout: 30000 });
    assert.equal(await page.locator('[data-doc-note]').textContent(), 'This document could not be shown. Close it and press View again.', `${engine} lapsed: close and View again`);
    assert.equal(await page.locator('[data-doc-open]').count(), 0, `${engine} lapsed: no Open in browser`);
    await close(page);
    assert.deepEqual(errors, [], `${engine} no dead end: no page error`);
    await ctx.close();
    // pdf.js's worker refused, as on a browser that cannot start it: the same way out.
    const w = await context(browser);
    await w.ctx.route(/pdf\.worker\.min\.[0-9a-f]+\.mjs/, (r) => r.abort());
    const wsigned = []; w.ctx.on('request', (r) => { if (r.url().startsWith('https://signed.example/')) wsigned.push(r.url()); });
    await openListing(w.page);
    await view(w.page, 'employment letter', { ready: false });
    await w.page.waitForFunction(() => document.querySelector('[data-doc-stage]').dataset.docState !== 'loading', null, { timeout: 30000 });
    assert.equal(await w.page.locator('[data-doc-stage]').getAttribute('data-doc-state'), 'unshown', `${engine} no worker: this viewer cannot show it`);
    assert.equal(await w.page.locator('[data-doc-open]').getAttribute('href'), wsigned[0], `${engine} no worker: Open in browser to the same signed link`);
    assert.deepEqual(w.errors, [], `${engine} no worker: no page error`);
    await w.ctx.close();
  } finally { await browser.close(); }
}

async function walk(type, opts, engine) {
  if (!FILES.letter) FILES.letter = await letterPdf();
  const held = await json('/__fake/held?link=J1');
  assert.ok(held.letter && held.stub && held.fa && held.zh, 'the letters, the pay stub and the two other scripts held for J1');
  await phoneWalk(type, opts, engine);
  await desktopWalk(type, opts, engine);
  await notesWalk(type, opts, engine);
  await scriptsWalk(type, opts, engine);
  await fallbackWalk(type, opts, engine);
}

test('the document viewer zooms its document, never the page: a PDF and a photo, Safari and the installed app, a desktop, in WebKit', { timeout: 600000 }, async () => {
  requireWebkit(); // fails with the install line when the binary is missing, never skips
  await walk(pw.webkit, {}, 'WebKit');
});
test('the same in Chrome, with real fingers', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 600000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'Chrome'));
