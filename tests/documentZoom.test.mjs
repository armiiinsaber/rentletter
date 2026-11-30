// The document viewer's own zoom (components/dashboard/DocumentViewer.js): the arithmetic it
// zooms, bounds and draws with, and the rules its source holds. The walk
// (tests/routes/docZoomWebkit.test.mjs) proves the gestures in WebKit and in Chrome.
//   · A page fits its room with 12px all round, at its own proportions.
//   · A zoom is 1x to 4x; a page wider than the room moves only as far as its own edges, one
//     narrower stays centred.
//   · A zoom about a point keeps the point of the page under it.
//   · The detail canvas covers all of the page on screen, stays inside the page, draws one canvas
//     pixel to each device pixel, and never passes its budget, which is under the 16.7M pixels iOS
//     draws in one canvas; only when the screen alone is past the budget is its density lowered.
//   · The source: pan-x fitted and none zoomed, so the browser takes no pinch and no double tap
//     inside the viewer; the gesture events and the wheel heard with passive false; will-change
//     only while a gesture moves the page; transform the only transition, and only under
//     prefers-reduced-motion: no-preference; another page or another document starts fitted;
//     form fields drawn on the page; no download, and one new tab: Open in browser, to the same
//     signed link, only when this viewer cannot show the document.
//   · pdf.js's standard fonts and character maps ship under public/pdfjs exactly as pdfjs-dist has
//     them, and the viewer points pdf.js at them; pdfjs-dist is a dependency of the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = readFileSync(`${ROOT}components/dashboard/DocumentViewer.js`, 'utf8');
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1'); // without its comments
const Z = await import('../components/dashboard/DocumentViewer.js');
const { fitSize, bounded, zoomAbout, detailRegion, MAX_ZOOM, TAP_ZOOM, DETAIL_PIXELS, BASE_PIXELS, FIT, NOTE, OPEN_IN_BROWSER, MAX_BYTES, OPEN_MS } = Z;
const IOS_CANVAS = 16777216;
const LETTER = { w: 612, h: 792 };
const PHONE = { w: 390, h: 685 }; // the viewer's room at 390 by 844, under its header and page row
const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
// A small fixed sequence, so every run checks the same cases.
let seed = 7; const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

test('a page fits its room with 12px all round, at its own proportions', () => {
  const s = fitSize(LETTER, PHONE);
  assert.ok(close(s.w, 366) && close(s.h, 366 * 792 / 612), `the letter fills the width at 390 (${s.w} by ${s.h})`);
  assert.ok(close(s.k, 366 / 612));
  const wide = fitSize(LETTER, { w: 900, h: 717 });
  assert.ok(close(wide.h, 693) && close(wide.w / wide.h, 612 / 792), `in a wide room the height decides (${wide.w} by ${wide.h})`);
  for (const bad of [[null, PHONE], [{ w: 0, h: 10 }, PHONE], [LETTER, { w: 0, h: 0 }], [LETTER, { w: 20, h: 20 }]]) assert.equal(fitSize(...bad), null, JSON.stringify(bad));
});

test('a zoom is 1x to 4x, and a page moves only as far as its own edges', () => {
  assert.equal(MAX_ZOOM, 4); assert.equal(TAP_ZOOM, 2); assert.deepEqual(FIT, { s: 1, x: 0, y: 0 });
  const size = fitSize(LETTER, PHONE);
  assert.deepEqual(bounded({ s: 9, x: 0, y: 0 }, size, PHONE).s, 4, 'never past 4x');
  assert.deepEqual(bounded({ s: 0.4, x: 50, y: 50 }, size, PHONE), { s: 1, x: 0, y: 0 }, 'never under 1x, and fitted it rests centred');
  const z = bounded({ s: 4, x: 5000, y: -5000 }, size, PHONE);
  assert.ok(close(z.x, (size.w * 4 - PHONE.w) / 2) && close(z.y, -(size.h * 4 - PHONE.h) / 2), `at 4x its edges reach the room's and no further (${z.x}, ${z.y})`);
  const tall = fitSize(LETTER, { w: 900, h: 717 });
  assert.equal(bounded({ s: 1.5, x: 80, y: 0 }, tall, { w: 900, h: 717 }).x, 0, 'a page narrower than the room stays centred across');
});

test('a zoom about a point keeps the point of the page under it', () => {
  for (let i = 0; i < 200; i++) {
    const z = { s: 1 + rand() * 3, x: (rand() - 0.5) * 400, y: (rand() - 0.5) * 400 };
    const f = { x: (rand() - 0.5) * 390, y: (rand() - 0.5) * 685 }; const s = 1 + rand() * 3;
    const p = { x: (f.x - z.x) / z.s, y: (f.y - z.y) / z.s }; // the point of the page under f
    const n = zoomAbout(z, s, f);
    assert.ok(close(n.s, s) && close(n.x + s * p.x, f.x, 1e-6) && close(n.y + s * p.y, f.y, 1e-6), `case ${i}`);
  }
});

test('the detail canvas covers the page on screen, one pixel to each device pixel, within its budget', () => {
  assert.ok(DETAIL_PIXELS < IOS_CANVAS && BASE_PIXELS < IOS_CANVAS, 'both budgets under what iOS draws in one canvas');
  const rooms = [[PHONE, 3], [{ w: 320, h: 600 }, 3], [{ w: 430, h: 760 }, 3], [{ w: 900, h: 717 }, 2], [{ w: 852, h: 840 }, 2]];
  for (const [box, dpr] of rooms) {
    const size = fitSize(LETTER, box);
    for (let i = 0; i < 120; i++) {
      const z = bounded({ s: 1.05 + rand() * 2.95, x: (rand() - 0.5) * 4000, y: (rand() - 0.5) * 4000 }, size, box);
      const d = detailRegion(z, size, box, dpr);
      const tag = `${box.w} by ${box.h} at ${dpr}x, zoom ${z.s.toFixed(2)} (${z.x.toFixed(0)}, ${z.y.toFixed(0)})`;
      assert.ok(close(d.px, z.s * dpr, 1e-9), `${tag}: one canvas pixel to each device pixel (${d.px})`);
      assert.ok(d.l >= -1e-9 && d.t >= -1e-9 && d.l + d.w <= size.w + 1e-6 && d.t + d.h <= size.h + 1e-6, `${tag}: inside the page`);
      const v = d.visible;
      assert.ok(d.l <= v.l + 1e-6 && d.t <= v.t + 1e-6 && d.l + d.w >= v.r - 1e-6 && d.t + d.h >= v.b - 1e-6, `${tag}: covers all of the page on screen`);
      // What the screen shows of the page, in device pixels, is the most the visible part can need.
      assert.ok(close((v.r - v.l) * z.s, Math.min(box.w, size.w * z.s), 1e-6), `${tag}: the visible part is what the screen shows across`);
      assert.ok(Math.ceil(d.w * d.px) * Math.ceil(d.h * d.px) <= DETAIL_PIXELS + 2 * (d.w + d.h) * d.px + 1, `${tag}: within the budget (${(d.w * d.px).toFixed(0)} by ${(d.h * d.px).toFixed(0)})`);
    }
  }
  // A screen past the budget on its own: the density is lowered, the canvas never passes it.
  const big = { w: 2600, h: 2000 }; const size = fitSize(LETTER, big);
  const d = detailRegion(bounded({ s: 4, x: 0, y: 0 }, size, big), size, big, 3);
  assert.ok(d.px < 12 && d.w * d.h * d.px * d.px <= DETAIL_PIXELS * 1.0001, `lowered to ${d.px.toFixed(2)}`);
});

test('the source: no browser pinch inside, the listeners that prevent, transform the only motion, fitted on every new page', () => {
  const css = (sel) => { const m = new RegExp(`${sel.replace(/[.[\]()]/g, '\\$&')} \\{([^}]*)\\}`).exec(SRC); return m ? m[1] : ''; };
  assert.match(css('.dv-slide'), /touch-action: pan-x;/, 'fitted, the browser takes a swipe across and nothing else');
  assert.match(css('.dv[data-zoomed] .dv-slide'), /touch-action: none;/, 'zoomed, every touch is the viewer\'s');
  assert.match(css('.dv-bar'), /touch-action: pan-x;/, 'nor on the page row under it (its buttons still take a tap)');
  for (const ev of ['wheel', 'gesturestart', 'gesturechange', 'gestureend']) assert.match(SRC, new RegExp(`el\\.addEventListener\\('${ev}', \\w+, \\{ passive: false \\}\\)`), `${ev} heard with passive false`);
  assert.match(SRC, /const start = \(e\) => \{ e\.preventDefault\(\);/); assert.match(SRC, /const change = \(e\) => \{\s*e\.preventDefault\(\);/); assert.match(SRC, /const end = \(e\) => \{ e\.preventDefault\(\);/);
  assert.match(SRC, /if \(e\.ctrlKey \|\| e\.metaKey\) \{\s*e\.preventDefault\(\);/, 'the wheel with ctrl or cmd never reaches the browser\'s zoom');
  // Motion.
  const transitions = [...SRC.matchAll(/transition: ([^;`]+)/g)].map((m) => m[1]);
  assert.deepEqual(transitions, ['transform ${EASE_MS}ms ${CURVE.ios}'], 'transform is the one transition');
  assert.match(SRC, /@media \(prefers-reduced-motion: no-preference\) \{ \.dv\[data-ease\] \.dv-page \{ transition: transform/, 'and only under no-preference');
  assert.match(SRC, /if \(!prefersReducedMotion\(\)\) setEase\(true\);/, 'under reduced motion the double tap is at once');
  assert.deepEqual([...SRC.matchAll(/will-change: [^;]+;/g)].map((m) => m[0]), ['will-change: transform;']);
  assert.match(SRC, /\.dv\[data-moving\] \.dv-page \{ will-change: transform; \}/, 'will-change only while a gesture moves the page, so at rest it is drawn again sharp');
  assert.doesNotMatch(CODE, /animation:|@keyframes/, 'no animation');
  // Fitted on every new page and every new document.
  assert.match(SRC, /if \(i !== atRef\.current\) \{ atRef\.current = i; setAt\(i\); apply\(FIT\);/, 'another page starts fitted');
  assert.match(SRC, /const goTo = useCallback\(\(i\) => \{\s*const el = trackRef\.current; if \(!el\) return;\s*apply\(FIT\);/, 'Next, Previous and the arrow keys too');
  assert.match(SRC, /<DocumentStage key=\{d\.url\}/, 'another document is a new stage, fitted');
  // What a PDF draws: its form fields too (no form layer is drawn over the canvas).
  assert.equal((SRC.match(/annotationMode: lib\.AnnotationMode\.ENABLE \}/g) || []).length, 2, 'both canvases draw the form fields');
  // Never a way to keep the file; one new tab, the way out when this viewer cannot show it.
  assert.doesNotMatch(CODE, /download|window\.open|createObjectURL/);
  assert.deepEqual(CODE.match(/target="_blank"/g), ['target="_blank"'], 'one new tab');
  assert.match(CODE, /\{state === 'unshown' \? <a className="dv-open" href=\{doc\.url\} target="_blank" rel="noopener noreferrer" data-doc-open="">\{OPEN_IN_BROWSER\}<\/a> : null\}/, 'only when the viewer cannot show it, to the same signed link');
});

test('a document this viewer cannot show: the note and Open in browser, never a dead end', () => {
  const words = (k) => NOTE[k].map((line) => line.join(' ')).join(' ');
  assert.equal(words('unshown'), 'This document could not be shown here.');
  assert.equal(OPEN_IN_BROWSER, 'Open in browser');
  assert.equal(words('lapsed'), 'This document could not be shown. Close it and press View again.', 'a lapsed link: close and View again');
  assert.equal(words('loading'), 'Opening the document');
  assert.equal(MAX_BYTES, 30 * 1024 * 1024); assert.equal(OPEN_MS, 20000);
  // Every way pdf.js can fail ends in unshown; only an error answer from the storage is lapsed.
  assert.match(SRC, /try \{ res = await fetch\(doc\.url, \{ credentials: 'omit'[^\n]*\} catch \(e\) \{ end\('unshown'\); return; \}/, 'no answer: unshown');
  assert.match(SRC, /if \(!res\.ok\) \{ end\('lapsed'\); return; \}/, 'an error answer: lapsed');
  assert.match(SRC, /if \(Number\(res\.headers\.get\('content-length'\)\) > MAX_BYTES\) \{ if \(ctrl\) ctrl\.abort\(\); end\('unshown'\); return; \}/, 'too large, before it is read');
  assert.match(SRC, /timer = setTimeout\(\(\) => end\('unshown'\), OPEN_MS\);/, 'not read in time');
  assert.match(SRC, /\} catch \(e\) \{ end\('unshown'\); \}\n    \}\)\(\);/, 'pdf.js failed to load or read it');
  assert.match(SRC, /const onFail = useCallback\(\(\) => setState\('unshown'\), \[\]\);/, 'a page pdf.js cannot draw');
  assert.match(SRC, /onError=\{\(\) => setState\('unshown'\)\}/, 'an image the browser cannot show');
});

test('pdf.js ships with the app: its fonts and character maps as the package has them, loaded only when a PDF needs one', () => {
  const pkg = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8'));
  assert.ok(pkg.dependencies['pdfjs-dist'] && !(pkg.devDependencies || {})['pdfjs-dist'], 'pdfjs-dist is a dependency, not a dev dependency');
  const lock = JSON.parse(readFileSync(`${ROOT}package-lock.json`, 'utf8'));
  assert.equal(lock.packages['node_modules/pdfjs-dist'].dev, undefined, 'and the lock agrees');
  assert.equal(lock.packages[''].dependencies['pdfjs-dist'], pkg.dependencies['pdfjs-dist']);
  for (const dir of ['cmaps', 'standard_fonts']) {
    const from = `${ROOT}node_modules/pdfjs-dist/${dir}/`; const to = `${ROOT}public/pdfjs/${dir}/`;
    const names = readdirSync(from).sort();
    assert.deepEqual(readdirSync(to).sort(), names, `public/pdfjs/${dir} holds the package's files, no more, no fewer`);
    for (const n of names) assert.ok(readFileSync(`${from}${n}`).equals(readFileSync(`${to}${n}`)), `public/pdfjs/${dir}/${n} is the package's, byte for byte`);
  }
  assert.ok(readdirSync(`${ROOT}public/pdfjs/cmaps`).includes('UniGB-UCS2-H.bcmap'));
  assert.match(SRC, /cMapUrl: `\$\{window\.location\.origin\}\$\{PDFJS_FILES\}cmaps\/`, cMapPacked: true, standardFontDataUrl: `\$\{window\.location\.origin\}\$\{PDFJS_FILES\}standard_fonts\/`/);
  assert.match(SRC, /const PDFJS_FILES = '\/pdfjs\/';/);
});
