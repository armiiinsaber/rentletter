// The installed app's native feel (native-feel), what the code holds; the walk
// (tests/routes/touchWebkit.test.mjs) reads the same on the pages, in WebKit and in Chrome:
//   · The plus is a red disc inside the tab bar: the button is the whole slot, nothing raised.
//   · No double tap zoom (touch-action manipulation), a pinch still zooms (no maximum scale), no tap
//     highlight, no selection and no long press menu on what a finger presses, selection kept on
//     fields and on what people copy (.rl-copy); the press 0.97, about 120ms, inside the reduced
//     motion query.
//   · The keyboard: the tab bar steps out while it is up (html[data-keyboard]) and the field is kept
//     above it; a pinch is not a keyboard.
//   · Pull to refresh: watched, never prevented; in the installed app only; the pull read from the
//     bounce or half the finger's travel.
//   · The page's paper from the first paint, before any script; the installed app marked then too.
//   · The tab bar's clear glass: its own fill and blur, its words and icons each with a paper halo.
//   · The dashboard's Pipeline: no line with nobody in it; a section with its title, the count and
//     the listing card's quiet Open.
//   · Links to other websites open in the browser's sheet: target _blank, rel noopener; no iframe
//     but the document viewer's.
//   · No underlined text action on the dashboard or the listing page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);

const ROOT = new URL('..', import.meta.url).pathname;
const src = (p) => readFileSync(join(ROOT, p), 'utf8');
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
const walk = (d) => readdirSync(join(ROOT, d)).flatMap((f) => { const p = `${d}/${f}`; return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.js$/.test(f) ? [p] : []; });

test('the plus: a red disc inside the tab bar, the whole slot its target, nothing raised', () => {
  const nav = code('components/dashboard/MainNav.js');
  assert.match(nav, /<button type="button" className="mn-new" aria-label="New listing" data-tab-new="" onClick=\{\(e\) => onNew && onNew\(e\)\}>\s*<span className="mn-new-disc" aria-hidden="true"><Icon name="plus" size=\{26\}/);
  assert.match(nav, /\.mn :global\(\.mn-new\) \{ display: flex; align-items: center; justify-content: center; width: 100%; height: 56px; padding: 0 0 14px;/, 'a tab\'s height, the label\'s room left empty so the disc sits on the icons\' line');
  assert.match(nav, /\.mn :global\(\.mn-item\) \{[^}]*height: 56px;[^}]*gap: 3px|\.mn :global\(\.mn-item\) \{[^}]*gap: 3px;[^}]*height: 56px;/, 'a tab: 56px, the 3px gap');
  assert.match(nav, /\.mn :global\(\.mn-label\) \{ font-size: 11px;[^}]*line-height: 1;/, 'the 11px line the plus leaves room for (3 + 11 = 14)');
  assert.match(nav, /\.mn :global\(\.mn-new-disc\) \{[^}]*width: 44px; height: 44px; border-radius: 50%; background: \$\{C\.redFill\}; color: \$\{C\.onRed\};/);
  assert.doesNotMatch(nav, /margin-top: -/, 'nothing raised above the bar');
});

test('the touch rules: no double tap zoom, a pinch kept, no highlight, no selection where a finger presses', () => {
  const ui = code('components/ui.js');
  assert.match(ui, /html \{ touch-action: manipulation; -webkit-tap-highlight-color: transparent; \}/);
  assert.match(ui, /body, a, button, input, select, textarea, label, summary, \[role="button"\], \[role="link"\], \[role="tab"\], \[data-tap\], \[data-tap-card\], \[data-press\] \{ touch-action: manipulation; \}/);
  assert.match(ui, /button, \[role="button"\], \[role="tab"\], \[data-tap-card\], \[data-press\], \[data-tile\], \[data-main-nav\], \.ds-btn, \.lc-act, \.rl-btn, img, svg \{ -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; \}/);
  assert.match(ui, /input, textarea, select, \[contenteditable="true"\], \.rl-copy, \.rl-addr, address, a\[href\^="mailto:"\], a\[href\^="tel:"\] \{ -webkit-user-select: text; user-select: text; -webkit-touch-callout: default; \}/);
  assert.match(ui, /input, textarea, select \{ font-size: var\(--t-body\); \}/, 'every field 16px (tests/fieldSize.test.mjs holds the rest)');
  // The viewport: one, and a pinch still zooms.
  const app = code('pages/_app.js');
  const vp = app.match(/name="viewport"\s+content="([^"]+)"/);
  assert.ok(vp, 'the viewport');
  assert.equal(vp[1], 'width=device-width, initial-scale=1, viewport-fit=cover');
  for (const p of [...walk('pages'), ...walk('components')]) assert.doesNotMatch(code(p), /maximum-scale|user-scalable/, `${p}: a pinch always zooms`);
  // What people copy on a tappable card stays selectable.
  assert.match(src('components/dashboard/ListingCard.js'), /<h3 className="lc-addr rl-copy">/);
  assert.match(src('components/dashboard/ListingView.js'), /<div id=\{`applicant-\$\{a\.linkId\}-body`\} className="rl-copy">/);
  assert.match(src('components/dashboard/PeopleList.js'), /<div className="rl-copy" style=\{\{ fontSize: 'var\(--t-body\)'/);
});

test('the press: 0.97 over about 120ms, inside the reduced motion query', async () => {
  const ui = code('components/ui.js');
  const { PRESS_NATIVE_CSS } = await import('../components/ui.js');
  const { CURVE } = await import('../lib/motion.js');
  // One string inside the reduced motion query, set into the stylesheet whole (styled-jsx empties an
  // @media block with values set inside it), after lib/motion.js, which decides when it shows.
  assert.equal(PRESS_NATIVE_CSS.replace(/\s+/g, ' ').trim(), `@media (prefers-reduced-motion: no-preference) { .rl-pressing { scale: 0.97; transition: scale 120ms ${CURVE.soft}, box-shadow 120ms ${CURVE.soft}; } .rl-released { transition: scale 120ms ${CURVE.soft}, box-shadow 120ms ${CURVE.soft}; } }`);
  assert.ok(ui.indexOf('${PRESS_CSS}') > 0 && ui.indexOf('${PRESS_CSS}') < ui.indexOf('${PRESS_NATIVE_CSS}'), 'after lib/motion.js');
});

test('the keyboard: up only with a field focused and the screen short of a keyboard\'s height; the field kept in view', async () => {
  const K = await import('../components/nav/keyboard.js');
  assert.equal(K.keyboardUp({ full: 844, seen: 508, scale: 1, field: true }), true, 'the iPhone keyboard');
  assert.equal(K.keyboardUp({ full: 844, seen: 508, scale: 1, field: false }), false, 'no field, no keyboard');
  assert.equal(K.keyboardUp({ full: 844, seen: 422, scale: 2, field: true }), false, 'a pinch to twice the size is not a keyboard');
  assert.equal(K.keyboardUp({ full: 844, seen: 800, scale: 1, field: true }), false, 'the browser\'s bars are not a keyboard');
  // The field between the top bar (to 133) and the keyboard (from 508): no move; under the keyboard,
  // up by what it takes and the room; over the top bar, down; taller than the room, its top kept.
  assert.equal(K.keepInView({ top: 300, bottom: 350, from: 133, to: 508 }), 0);
  assert.equal(K.keepInView({ top: 600, bottom: 650, from: 133, to: 508 }), 650 - (508 - K.KEYBOARD_ROOM));
  assert.equal(K.keepInView({ top: 100, bottom: 150, from: 133, to: 508 }), 100 - (133 + K.KEYBOARD_ROOM));
  assert.equal(K.keepInView({ top: 200, bottom: 900, from: 133, to: 508 }), 200 - (133 + K.KEYBOARD_ROOM));
  const nav = code('components/dashboard/MainNav.js');
  assert.match(nav, /useKeyboard\(\);/);
  assert.match(nav, /:global\(html\[data-keyboard\]\) \.mn, :global\(html\[data-keyboard\] \.mn-fade\) \{ visibility: hidden; \}/, 'out of the way at once, nothing moves');
  const kb = code('components/nav/keyboard.js');
  assert.match(kb, /vv\.addEventListener\('resize', soon\)/, 'read from the visual viewport');
  assert.doesNotMatch(kb, /preventDefault/);
});

test('pull to refresh: in the installed app only, watched and never prevented, the pull from the bounce', async () => {
  const P = await import('../components/dashboard/PullRefresh.js');
  assert.equal(P.pullOf({ scrollY: -90, startY: 300, y: 320 }), 90, 'the bounce, where the browser reports it');
  assert.equal(P.pullOf({ scrollY: 0, startY: 300, y: 500 }), 100, 'else half the finger\'s travel');
  assert.equal(P.pullOf({ scrollY: 12, startY: 300, y: 500 }), 0, 'a page scrolled down is not pulled');
  assert.equal(P.pullOf({ scrollY: 0, startY: 300, y: 200 }), 0, 'a push up is no pull');
  assert.ok(P.PULL.arm >= 60 && P.PULL.minShow >= 400);
  const s = code('components/dashboard/PullRefresh.js');
  assert.doesNotMatch(s, /preventDefault|overscroll-behavior|scrollTo\(|scrollBy\(/, 'it never fights the bounce: nothing prevented, nothing scrolled');
  assert.match(s, /const opts = \{ passive: true \};/);
  assert.match(s, /useEffect\(\(\) => \{ setOn\(isStandalone\(\)\); \}, \[\]\);/, 'the installed app only');
  assert.match(s, /<span className="pr-ring rl-glass">/, 'a glass circle');
  assert.match(s, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.pr-ring \{ transform:/, 'it moves only inside the reduced motion query');
  const h = code('components/dashboard/HomeView.js');
  assert.match(h, /<PullRefresh onRefresh=\{refreshView\} enabled=\{ready && !locked && \(view === 'listings' \|\| view === 'pipeline'\)\} \/>/, 'Listings and Pipeline');
  const refresh = h.slice(h.indexOf('const refreshView = async'), h.indexOf('};', h.indexOf('const refreshView = async')));
  assert.match(refresh, /adapter\.fetch\(`\$\{SIGNALS_URL\}\?fresh=1`\)/, 'the signals fresh, past the route\'s 60 second cache'); assert.match(refresh, /\/_next\/data\//);
  const route = code('pages/api/assistant/signals.js');
  assert.match(route, /const fresh = req\.query && req\.query\.fresh === '1';\s*const cached = fresh \? null : getCachedSignals\(ctx\.user\.id\);/, 'the route passes over its cache for a fresh read');
  assert.match(route, /setCachedSignals\(ctx\.user\.id, signals\);/, 'and the fresh load takes the cache\'s place');
  assert.doesNotMatch(refresh, /location\.reload|router\.(push|replace)|supabase\(/, 'no page load, and nothing from the browser to the database');
});

test('the first paint: the page\'s paper on html and body before any script; the installed app marked then too', async () => {
  const doc = code('pages/_document.js');
  assert.match(doc, /<style data-first-paint="" dangerouslySetInnerHTML=\{\{ __html: FIRST_PAINT_CSS \}\} \/>\s*<script dangerouslySetInnerHTML=\{\{ __html: THEME_HEAD \}\} \/>\s*<script dangerouslySetInnerHTML=\{\{ __html: STANDALONE_HEAD \}\} \/>/, 'first in the head');
  const { FIRST_PAINT_CSS, STANDALONE_HEAD } = await import('../components/themeHead.js');
  const { LIGHT, DARK } = await import('../components/theme.js');
  assert.ok(FIRST_PAINT_CSS.includes(`:where(html),:where(html) :where(body){background-color:${LIGHT.paper}}`));
  assert.equal((FIRST_PAINT_CSS.match(new RegExp(`background-color:${DARK.paper}`, 'g')) || []).length, 2, 'dark by the device and by the choice');
  assert.doesNotMatch(FIRST_PAINT_CSS.replace(/:where\([^)]*\)/g, ''), /html|body/, 'every selector under :where(), so the page\'s own canvas wins');
  assert.match(STANDALONE_HEAD, /n\.standalone===true\|\|\(window\.matchMedia&&window\.matchMedia\('\(display-mode: standalone\)'\)\.matches\)/);
  assert.match(STANDALONE_HEAD, /classList\.add\('rl-standalone'\)/);
  const hd = code('components/dashboard/DashboardHeader.js');
  assert.match(hd, /export const APP_TOP = 14;/);
  assert.match(hd, /:global\(:root\) \{ --ds-bar-h: calc\(\$\{SHELL_BAR\}px \+ var\(--safe-top\) \+ var\(--app-top, 0px\)\); \}/, 'the bar grows by the gap, and the page starts under it');
  assert.match(hd, /:global\(html\.rl-standalone\) \{ --app-top: \$\{APP_TOP\}px; \}/);
  assert.match(hd, /@media \(display-mode: standalone\) \{ :global\(:root\) \{ --app-top: \$\{APP_TOP\}px; \} \}/);
  assert.match(hd, /padding-top: calc\(var\(--safe-top\) \+ var\(--app-top, 0px\)\);/);
});

test('the tab bar is the clear glass: its own fill and blur, a halo on its words and icons, the fade open behind it', () => {
  const ui = code('components/ui.js');
  const light = ui.slice(ui.indexOf(':root {', ui.indexOf('--glass-fill-tab') - 200), ui.indexOf('}', ui.indexOf('--glass-fill-tab')));
  assert.match(light, /--glass-fill-tab: 0\.34; --glass-blur-tab: saturate\(180%\) blur\(30px\);/);
  assert.match(ui, /--glass-fill: 0\.7; --glass-fill-ink: 0\.72; --glass-fill-soft: 0\.78; --glass-fill-tab: 0\.4;/, 'its own fill in dark');
  assert.match(ui, /\.mn\.rl-glass \{ --glass-alpha: var\(--glass-fill-tab\); --glass-blur: var\(--glass-blur-tab\); \}/);
  assert.doesNotMatch(ui, /\.ds-side\.rl-glass, \.mn\.rl-glass/, 'the sidebar keeps the strength and the floor');
  const nav = code('components/dashboard/MainNav.js');
  assert.match(nav, /\.mn :global\(\.mn-label\) \{[^}]*text-shadow: 0 0 1px rgba\(var\(--c-paper-rgb\), 1\)/);
  assert.match(nav, /\.mn :global\(\.mn-icon svg\) \{ filter: drop-shadow\(0 0 1px rgba\(var\(--c-paper-rgb\), 1\)\)/);
  assert.match(nav, /\.mn :global\(\.mn-item\) \{[^}]*color: \$\{C\.ink\};/, 'every tab ink');
  assert.match(nav, /mask-composite: exclude, exclude, exclude, add;/, 'the fade open behind the bar');
  assert.match(nav, /-webkit-mask-composite: xor, xor, xor, source-over;/);
});

test('the phone\'s top bar is the even glass: its own fill and a wide blur under 1024px, the tab bar left clear', async () => {
  const ui = code('components/ui.js');
  const light = ui.slice(ui.lastIndexOf(':root {', ui.indexOf('--glass-fill-top:')), ui.indexOf('}', ui.indexOf('--glass-fill-top:')));
  assert.match(light, /--glass-fill-top: 0\.94; --glass-blur-top: saturate\(140%\) blur\(80px\);/, 'light: 94 percent over an 80px blur');
  assert.match(ui, /--glass-fill-tab: 0\.4; --glass-fill-top: 0\.85;/, 'dark: 85 percent');
  assert.match(light, /--glass-fill-tab: 0\.34; --glass-blur-tab: saturate\(180%\) blur\(30px\);/, 'the tab bar keeps its clear glass');
  const { TOP_BAR_GLASS_CSS } = await import('../components/ui.js');
  assert.equal(TOP_BAR_GLASS_CSS, '@media (max-width: 1023.98px) { .rl-header.rl-glass[data-shell-bar] { --glass-alpha: var(--glass-fill-top); --glass-blur: var(--glass-blur-top); } }', 'the phone\'s bar only, at 1024 and wider the bar in place keeps the floor');
  assert.match(ui, /\.mn\.rl-glass \{ --glass-alpha: var\(--glass-fill-tab\); --glass-blur: var\(--glass-blur-tab\); \}\s*\$\{TOP_BAR_GLASS_CSS\}/, 'interpolated whole, after the floor it overrides');
  // Its inkSoft text holds 4.5 to 1 over black and white: the fill is at or above the floor in both
  // themes (tests/glass.test.mjs proves the floor).
  const lightFloor = /--glass-fill-soft: ([\d.]+);\s*--glass-fill-tab: [\d.]+; --glass-blur-tab: [^;]+;\s*--glass-fill-top: ([\d.]+);/.exec(ui);
  const darkFloor = /--glass-fill-soft: ([\d.]+); --glass-fill-tab: [\d.]+; --glass-fill-top: ([\d.]+);/.exec(ui);
  assert.ok(lightFloor && Number(lightFloor[2]) >= Number(lightFloor[1]), `light: the top bar's fill at or above the floor (${lightFloor && lightFloor.slice(1)})`);
  assert.ok(darkFloor && Number(darkFloor[2]) >= Number(darkFloor[1]), `dark: the top bar's fill at or above the floor (${darkFloor && darkFloor.slice(1)})`);
});

test('the dashboard\'s Pipeline: nothing with nobody in it; with people the section and the card\'s quiet Open', async () => {
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: PipelineSoon } = await import('../components/dashboard/PipelineSoon.js');
  assert.equal(renderToStaticMarkup(React.createElement(PipelineSoon, { people: [], href: '/dashboard?view=pipeline' })), '', 'nobody: nothing at all');
  const one = { id: 'P1', display: 'Applicant F6F6', status: 'consented', expiresAt: '2026-12-29T00:00:00Z', best: { score: 3.5, label: 'stated' }, fits: [] };
  const html = renderToStaticMarkup(React.createElement(PipelineSoon, { people: [one], href: '/dashboard?view=pipeline' }));
  assert.match(html, /<h2 id="ps-title" class="ps-title">Pipeline<\/h2>/);
  assert.match(html, /data-pipeline-count="">1<\/span>/);
  assert.match(html, /<a href="\/dashboard\?view=pipeline" class="lc-act lc-act-quiet ps-open" aria-label="Open Pipeline" data-pipeline-open="" data-press=""><span>Open<\/span>/);
  for (const p of walk('components/dashboard')) assert.doesNotMatch(src(p), /Nobody in your Pipeline/, `${p}: the line is gone`);
  assert.match(code('components/dashboard/HomeView.js'), /\{hasListings && people\.length \? \(\s*<div className="hv-section hv-pipe"><PipelineSoon people=\{people\} href=\{pipelineHref\} onOpen=\{openPipeline\} \/><\/div>\s*\) : null\}/);
});

test('links to other websites open in the browser\'s sheet; no outside site in a frame', () => {
  const files = [...walk('components'), ...walk('pages').filter((p) => !p.startsWith('pages/api'))];
  const bad = [];
  for (const p of files) {
    const s = code(p);
    for (const m of s.matchAll(/<a\b[^>]*href=(?:"https?:|\{`https?:)[^>]*>/g)) if (!/target="_blank"/.test(m[0]) || !/rel="[^"]*noopener/.test(m[0])) bad.push(`${p}: ${m[0].slice(0, 80)}`);
    for (const m of s.matchAll(/window\.open\(([^)]*)\)/g)) if (!/^''/.test(m[1].trim()) && (!/'_blank'/.test(m[1]) || !/noopener/.test(m[1]))) bad.push(`${p}: window.open(${m[1]})`);
    if (/<iframe\b/.test(s) && p !== 'components/dashboard/DocumentViewer.js') bad.push(`${p}: an iframe`);
  }
  assert.deepEqual(bad, []);
  // The one frame: a document the tenant uploaded, from the app's own storage, never a website.
  assert.match(src('components/dashboard/DocumentViewer.js'), /<iframe src=\{`\$\{d\.url\}#toolbar=0&navpanes=0`\}/);
});

test('no underlined text action on the dashboard or the listing page: each is a button', () => {
  // The paywall shows only while billing is on (lib/billingOff.js): it keeps its links.
  const EXCEPT = { 'components/dashboard/Paywall.js': 'the paywall, billing on only', 'components/dashboard/PromoEntry.js': 'the paywall\'s promo code, billing on only' };
  const files = [...walk('components/dashboard'), ...walk('components/listings')];
  const left = files.filter((p) => !EXCEPT[p]).filter((p) => /textDecoration: 'underline'|text-decoration: underline/.test(code(p)));
  assert.deepEqual(left, []);
  const lv = code('components/dashboard/ListingView.js');
  for (const name of ['Restore', 'Send again', 'View as landlord', 'Open your profile', 'Change', 'Edit listing', 'Regenerate link', 'Add by application number', 'Delete listing']) {
    assert.match(lv, new RegExp(`className=(?:"ds-btn ds-btn-line"|\\{lineBtn\\})[^>]*>(?:<Pending[^>]*>)?${name}<`), `${name}: an outlined button`);
  }
  assert.match(lv, /className=\{lineBtn\}[^>]*>\{RECONSIDER_COPY\.undo\}</, 'Undo: an outlined button');
  const sc = code('components/dashboard/ScreeningChecklist.js');
  for (const name of ['Cancel', 'Send again']) assert.match(sc, new RegExp(`className="ds-btn ds-btn-line">${name}<`), `the checklist's ${name}`);
  assert.match(sc, /className="ds-btn ds-btn-line"><Pending busy=\{viewBusy\} label="Opening the ID">View ID</);
});
