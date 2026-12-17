// The installed app's native feel (native-feel), what the code holds; the walk
// (tests/routes/touchWebkit.test.mjs) reads the same on the pages, in WebKit and in Chrome:
//   · The plus is a red disc inside the tab bar: the button is the whole slot, nothing raised, the
//     disc centred in it with no padding, so its centre is the bar's.
//   · No double tap zoom (touch-action manipulation on every element), no tap highlight, no
//     selection and no long press menu on what a finger presses, selection kept on fields and on
//     what people copy (.rl-copy); the press 0.97, about 120ms, inside the reduced motion query.
//   · Zoom split (CLAUDE.md): in Safari a pinch still zooms (no maximum scale); in the installed app
//     the viewport locks the scale before the first paint, the iOS gesture events are prevented
//     and a quick second tap on a plain spot is cancelled, never one on a control, a field or the
//     photo viewer, never a drag or two fingers (the head script run against a stub document).
//   · The keyboard: the tab bar steps out while it is up (html[data-keyboard]) and the field is kept
//     above it; a pinch is not a keyboard.
//   · Pull to refresh: watched, never prevented; in the installed app only; the pull read from the
//     bounce or half the finger's travel.
//   · The page's paper from the first paint, before any script; the installed app marked then too.
//   · The tab bar's clear glass: its own fill and blur, its words and icons each with a paper halo.
//   · The dashboard's Pipeline: no line with nobody in it; a section with its title, the count and
//     the listing card's quiet Open.
//   · Links to other websites open in the browser's sheet: target _blank, rel noopener; no iframe
//     anywhere, the document viewer's neither (it draws a held document itself).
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

test('the plus: a red disc inside the tab bar, the whole slot its target, nothing raised, its centre the bar\'s', () => {
  const nav = code('components/dashboard/MainNav.js');
  assert.match(nav, /<button type="button" className="mn-new" aria-label="New listing" data-tab-new="" onClick=\{\(e\) => onNew && onNew\(e\)\}>\s*<span className="mn-new-disc" aria-hidden="true"><Icon name="plus" size=\{26\}/);
  assert.match(nav, /\.mn :global\(\.mn-new\) \{ display: flex; align-items: center; justify-content: center; width: 100%; height: 56px; padding: 0;/, 'a tab\'s height, the disc centred in it with no padding: the bar\'s centre, not the icons\' line');
  assert.doesNotMatch(nav, /padding: 0 0 14px/, 'no room left for a label under the disc');
  assert.match(nav, /\.mn :global\(\.mn-item\) \{[^}]*flex-direction: column; align-items: center; justify-content: center;[^}]*height: 56px;/, 'a tab: its icon and word one group, centred in its 56px');
  assert.match(nav, /\.mn \{ position: fixed;.*?height: \$\{TAB_H\}px; display: grid; grid-template-columns: repeat\(5, minmax\(0, 1fr\)\); align-items: center; padding: 0 6px;/, 'five equal columns, the slots centred in the bar, the same inset at both ends');
  assert.match(nav, /\.mn :global\(\.mn-new-disc\) \{[^}]*width: 44px; height: 44px; border-radius: 50%; background: \$\{C\.redFill\}; color: \$\{C\.onRed\};/);
  assert.doesNotMatch(nav, /margin-top: -/, 'nothing raised above the bar');
});

test('the touch rules: no double tap zoom, a pinch kept in Safari, no highlight, no selection where a finger presses', async () => {
  const ui = code('components/ui.js');
  assert.match(ui, /html \{ touch-action: manipulation; -webkit-tap-highlight-color: transparent; \}/);
  assert.match(ui, /\n\s*\* \{ touch-action: manipulation; \}/, 'on every element, not html and body alone: body and the Next root are scroll containers');
  assert.doesNotMatch(ui, /touch-action: auto/, 'nothing set back to auto');
  assert.match(ui, /button, \[role="button"\], \[role="tab"\], \[data-tap-card\], \[data-press\], \[data-tile\], \[data-main-nav\], \.ds-btn, \.lc-act, \.rl-btn, \.rl-act, img, svg \{ -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; \}/);
  assert.match(ui, /input, textarea, select, \[contenteditable="true"\], \.rl-copy, \.rl-addr, address, a\[href\^="mailto:"\], a\[href\^="tel:"\] \{ -webkit-user-select: text; user-select: text; -webkit-touch-callout: default; \}/);
  assert.match(ui, /input, textarea, select \{ font-size: var\(--t-body\); \}/, 'every field 16px (tests/fieldSize.test.mjs holds the rest)');
  // The viewport: one tag, its content where the page runs. In Safari a pinch still zooms; the
  // installed app's scale is locked, and that content is written in one place only.
  const { VIEWPORT, APP_VIEWPORT } = await import('../components/themeHead.js');
  assert.equal(VIEWPORT, 'width=device-width, initial-scale=1, viewport-fit=cover', 'Safari: no maximum scale, a pinch zooms');
  assert.equal(APP_VIEWPORT, 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover', 'the installed app: the scale locked');
  const app = code('pages/_app.js');
  assert.equal((app.match(/name="viewport"/g) || []).length, 1, 'one viewport tag');
  assert.match(app, /<meta name="viewport" content=\{isStandalone\(\) \? APP_VIEWPORT : VIEWPORT\} \/>/, 'the content for where the page runs');
  assert.match(app, /import \{ isStandalone \} from '\.\.\/lib\/standalone';/);
  for (const p of [...walk('pages'), ...walk('components')]) if (p !== 'components/themeHead.js') assert.doesNotMatch(code(p), /maximum-scale|user-scalable/, `${p}: only the installed app's viewport locks the scale`);
  assert.equal((code('components/themeHead.js').match(/maximum-scale|user-scalable/g) || []).length, 2, 'written once, in APP_VIEWPORT');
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
  assert.match(STANDALONE_HEAD, /if\(!\(n\.standalone===true\|\|\(window\.matchMedia&&window\.matchMedia\('\(display-mode: standalone\)'\)\.matches\)\)\)return;/);
  assert.match(STANDALONE_HEAD, /classList\.add\('rl-standalone'\)/);
  const hd = code('components/dashboard/DashboardHeader.js');
  assert.match(hd, /export const APP_TOP = 14;/);
  assert.match(hd, /:global\(:root\) \{ --ds-bar-h: calc\(\$\{SHELL_BAR\}px \+ var\(--safe-top\) \+ var\(--app-top, 0px\)\); \}/, 'the bar grows by the gap, and the page starts under it');
  assert.match(hd, /:global\(html\.rl-standalone\) \{ --app-top: \$\{APP_TOP\}px; \}/);
  assert.match(hd, /@media \(display-mode: standalone\) \{ :global\(:root\) \{ --app-top: \$\{APP_TOP\}px; \} \}/);
  assert.match(hd, /padding-top: calc\(var\(--safe-top\) \+ var\(--app-top, 0px\)\);/);
});

// The head script against a stub document: what it attaches, and what the guard cancels. An element
// is { own, cursor }: own stands for a match of OWN_TAPS (a real browser reads the selector, the
// touch walk proves it on the page), cursor for its computed cursor.
async function runHead({ standalone = false, display = false } = {}) {
  const { STANDALONE_HEAD, VIEWPORT, OWN_TAPS } = await import('../components/themeHead.js');
  const vm = await import('node:vm');
  const listeners = []; const classes = new Set(); const clock = { now: 1000 };
  const meta = { content: VIEWPORT, setAttribute(k, v) { if (k === 'content') this.content = v; } };
  const document = {
    documentElement: { classList: { add: (c) => classes.add(c) } },
    querySelector: (sel) => (sel === 'meta[name="viewport"]' ? meta : null),
    addEventListener: (type, fn, opts) => listeners.push({ type, fn, opts }),
  };
  const window = { navigator: { standalone }, matchMedia: (q) => ({ matches: display && q === '(display-mode: standalone)' }), getComputedStyle: (el) => ({ cursor: el.cursor || 'auto' }) };
  vm.runInNewContext(STANDALONE_HEAD, { window, document, Date: { now: () => clock.now } });
  const fire = (type, ev) => { for (const l of listeners.filter((x) => x.type === type)) l.fn(ev); return ev; };
  const ev = (extra) => ({ cancelable: true, prevented: false, preventDefault() { this.prevented = true; }, ...extra });
  const el = (o = {}) => ({ nodeType: 1, cursor: o.cursor, closest: (sel) => (sel === OWN_TAPS && o.own ? {} : null) });
  const PLAIN = el();
  // One finger down at (x, y), moved to (mx, my) if given, up there; ms after the last.
  const tap = ({ x = 100, y = 300, mx = x, my = y, target = PLAIN, after = 100, cancelable = true } = {}) => {
    clock.now += after;
    fire('touchstart', ev({ touches: [{ clientX: x, clientY: y }], target }));
    if (mx !== x || my !== y) fire('touchmove', ev({ touches: [{ clientX: mx, clientY: my }], target }));
    return fire('touchend', ev({ touches: [], changedTouches: [{ clientX: mx, clientY: my }], target, cancelable })).prevented;
  };
  return { listeners, classes, meta, fire, ev, el, tap, clock };
}

test('zoom in the installed app: the viewport locked before the first paint, the gestures and a quick second tap prevented; Safari untouched', async () => {
  const { APP_VIEWPORT, VIEWPORT, DOUBLE_TAP, OWN_TAPS } = await import('../components/themeHead.js');
  // Safari: nothing at all.
  const web = await runHead();
  assert.deepEqual([web.listeners.length, [...web.classes], web.meta.content], [0, [], VIEWPORT], 'Safari: no listener, no mark, the viewport that lets a pinch zoom');
  // The installed app, as iOS marks it and as other browsers match the display mode.
  for (const how of [{ standalone: true }, { display: true }]) {
    const h = await runHead(how);
    const tag = how.standalone ? 'navigator.standalone' : 'display-mode standalone';
    assert.deepEqual([...h.classes], ['rl-standalone'], `${tag}: marked`);
    assert.equal(h.meta.content, APP_VIEWPORT, `${tag}: the viewport locked`);
    const of = (type) => JSON.parse(JSON.stringify(h.listeners.filter((l) => l.type === type).map((l) => l.opts))); // out of the script's realm
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) assert.deepEqual(of(g), [{ passive: false }], `${tag}: ${g} on the document, not passive`);
    for (const t of ['touchstart', 'touchmove', 'touchcancel']) assert.deepEqual(of(t), [{ capture: true, passive: true }], `${tag}: ${t} watched, passive`);
    assert.deepEqual(of('touchend'), [{ capture: true, passive: false }], `${tag}: touchend may be cancelled`);
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) assert.equal(h.fire(g, h.ev({})).prevented, true, `${tag}: ${g} prevented`);
  }
  assert.deepEqual(DOUBLE_TAP, { ms: 300, px: 30, move: 10 });
  for (const sel of ['input', 'textarea', 'select', 'button', 'a', 'label', '[role="button"]', '[role="tab"]', '[data-tap]', '[data-tap-card]', '[data-press]', '.rl-copy', '[data-photo-viewer]', '[contenteditable]:not([contenteditable="false"])', '[tabindex]:not([tabindex="-1"])']) assert.ok(OWN_TAPS.split(', ').includes(sel), `${sel} keeps its own taps`);
  assert.ok(!OWN_TAPS.split(', ').includes('[role]'), 'a dialog or a region is not a control');
  const h = await runHead({ standalone: true });
  const { tap, el } = h;
  // A double tap on a plain spot: the second touchend cancelled; a third starts again.
  assert.equal(tap({ after: 1000 }), false, 'the first tap lands');
  assert.equal(tap({ after: 200 }), true, 'the second within 300ms on the same spot is cancelled');
  assert.equal(tap({ after: 100 }), false, 'a third is a first tap again');
  assert.equal(tap({ after: 300, x: 125, y: 325 }), true, 'at 300ms and 25px it is still the same spot');
  assert.equal(tap({ after: 1000 }), false); assert.equal(tap({ after: 301 }), false, 'slower than 300ms: two taps');
  assert.equal(tap({ after: 1000 }), false); assert.equal(tap({ after: 100, x: 131 }), false, 'more than 30px away: two taps');
  // Never on what takes its own taps: a fast second tap on a button, a field or the photo viewer lands.
  for (const [what, target] of [['a control or a field', el({ own: true })], ['a row drawn with the pointer cursor', el({ cursor: 'pointer' })]]) {
    assert.equal(tap({ after: 1000, target }), false); assert.equal(tap({ after: 100, target }), false, `a fast second tap on ${what} lands`);
    assert.equal(tap({ after: 100 }), false, `a plain tap right after one on ${what} is a first tap`);
    assert.equal(tap({ after: 1000 }), false); assert.equal(tap({ after: 100, target }), false, `a tap on ${what} right after a plain one lands`);
  }
  // A text node: its element decides.
  assert.equal(tap({ after: 1000, target: { nodeType: 3, parentElement: el({ own: true }) } }), false); assert.equal(tap({ after: 100, target: { nodeType: 3, parentElement: el({ own: true }) } }), false, 'text inside a control is the control');
  // Never a drag (the edge swipe, pull to refresh, the long press drag), and a tap after one is a first.
  assert.equal(tap({ after: 1000, my: 360 }), false, 'a drag is no tap');
  assert.equal(tap({ after: 100, y: 360 }), false, 'a tap where a drag ended is a first tap');
  assert.equal(tap({ after: 1000 }), false); assert.equal(tap({ after: 100, mx: 108 }), true, 'a finger that moves under 10px still taps');
  assert.equal(tap({ after: 1000 }), false); assert.equal(tap({ after: 100, mx: 112 }), false, 'past 10px it is a drag');
  // Never two fingers (a pinch in the photo viewer).
  assert.equal(tap({ after: 1000 }), false);
  h.clock.now += 50;
  h.fire('touchstart', h.ev({ touches: [{ clientX: 100, clientY: 300 }], target: el() }));
  h.fire('touchstart', h.ev({ touches: [{ clientX: 100, clientY: 300 }, { clientX: 160, clientY: 300 }], target: el() }));
  assert.equal(h.fire('touchend', h.ev({ touches: [{ clientX: 160, clientY: 300 }], changedTouches: [{ clientX: 100, clientY: 300 }], target: el() })).prevented, false, 'a finger lifted from two is no tap');
  assert.equal(h.fire('touchend', h.ev({ touches: [], changedTouches: [{ clientX: 160, clientY: 300 }], target: el() })).prevented, false, 'nor the last');
  assert.equal(tap({ after: 50 }), false, 'a tap after two fingers is a first tap');
  // A touch the browser cancelled, or a touchend it will not let go of: nothing.
  assert.equal(tap({ after: 1000 }), false); h.fire('touchcancel', h.ev({})); assert.equal(tap({ after: 100 }), false, 'after a cancelled touch, a first tap');
  assert.equal(tap({ after: 1000 }), false); assert.equal(tap({ after: 100, cancelable: false }), false, 'a touchend that cannot be cancelled is left alone');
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
    if (/<iframe\b/.test(s)) bad.push(`${p}: an iframe`);
  }
  assert.deepEqual(bad, []);
  // Not even a held document: the viewer draws it itself (components/dashboard/DocumentViewer.js),
  // a PDF through pdf.js with its eval off, from one fetch of the signed link that sends no cookie.
  const viewer = code('components/dashboard/DocumentViewer.js');
  assert.match(viewer, /import\('pdfjs-dist\/legacy\/build\/pdf\.mjs'\)/);
  assert.match(viewer, /fetch\(doc\.url, \{ credentials: 'omit'/);
  assert.match(viewer, /getDocument\(\{ data: new Uint8Array\(bytes\), isEvalSupported: false/);
});

// EVERY ACTION IS A BUTTON, ON EVERY PAGE. An underline is how a link inside a running sentence
// reads (Terms or Privacy in a line of text), an email address and a phone number, and nothing
// else: an action (a button, or a link that does something or goes somewhere on its own line) is
// never underlined text. The scan reads every page and every component and finds each underline,
// in an inline style, in a style object and in a style sheet, hover rules included:
//   in a tag            the tag is a link that says what it is: data-inline-link="" (a link inside a
//                       sentence, which leads only to a page to read: the terms, the privacy
//                       policy, the compliance page, the FAQ or another site; one that leads into
//                       the product is an action and fails), or its href is mailto: or tel:. A
//                       <button> is never underlined.
//   in a style sheet    the rule's selector is the one class for a sentence link (.rl-inline), or
//                       names [data-inline-link]
//   anywhere else       (a style kept in a constant, handed to a tag out of the scan's sight): refused
// Where a link inside a sentence may lead: the pages that are read, or another site.
const READING = /href="(?:\/(?:terms|privacy|compliance|faq)(?:[#?\/][^"]*)?|https?:\/\/[^"]+)"/;
export function underlinedActions(files, read) {
  const bad = [];
  const UNDERLINE = /textDecoration(?:Line)?: ?['"]underline['"]|text-decoration(?:-line)?: ?underline/g;
  for (const p of files) {
    // A value written into a style sheet (${C.ink}) is not a brace of the sheet's own.
    const s = read(p).replace(/\$\{[^{}]*\}/g, (x) => 'v'.repeat(x.length));
    for (const m of s.matchAll(UNDERLINE)) {
      const at = m.index; const line = s.slice(0, at).split('\n').length;
      const css = /text-decoration/.test(m[0]);
      if (css) {
        // The rule this declaration sits in: back to the brace that opens it, and the selector before it.
        const open = s.lastIndexOf('{', at); const from = Math.max(s.lastIndexOf('}', open), s.lastIndexOf('`', open), s.lastIndexOf(';', open)) + 1;
        const selector = s.slice(from, open).trim();
        if (/^\.rl-inline$/.test(selector) || /\[data-inline-link\]/.test(selector)) continue;
        bad.push(`${p}:${line}: a style sheet underlines ${selector || 'something'}`); continue;
      }
      // The opening tag this style belongs to: the last "<name" before it with no ">" closing it first
      // (a ">" inside {...} belongs to the code, an arrow function's or a comparison's).
      let tagAt = -1; let depth = 0;
      for (let i = at; i >= 0; i--) {
        const ch = s[i];
        if (ch === '}') depth++; else if (ch === '{') depth--;
        else if (ch === '<' && /[A-Za-z]/.test(s[i + 1] || '') && depth < 0) { tagAt = i; break; }
      }
      if (tagAt < 0) { bad.push(`${p}:${line}: an underline in a style no tag carries in sight`); continue; }
      // To the end of that opening tag: the first ">" outside every {...}.
      let end = -1; depth = 0;
      for (let i = tagAt; i < s.length; i++) { const ch = s[i]; if (ch === '{') depth++; else if (ch === '}') depth--; else if (ch === '>' && depth === 0 && s[i - 1] !== '=') { end = i; break; } }
      const tag = s.slice(tagAt, end < 0 ? at + 200 : end + 1);
      const name = (/^<([A-Za-z][\w.]*)/.exec(tag) || [])[1];
      const sentence = /\bdata-inline-link=""/.test(tag); const contact = /href=(?:"|\{`)(?:mailto:|tel:)/.test(tag);
      // A link inside a sentence leads to something to read (READING). One that leads into the
      // product (sign in, sign up, a reset) is an action, and an action is a button under the
      // sentence, never underlined words inside it.
      if ((name === 'a' || name === 'Link') && sentence && !contact && !READING.test(tag)) { bad.push(`${p}:${line}: <${name}> is an underlined action inside a sentence (an action is a button under the sentence; a sentence link only leads to a page to read)`); continue; }
      if ((name === 'a' || name === 'Link') && (sentence || contact)) continue;
      bad.push(`${p}:${line}: <${name}> is underlined text${name === 'button' ? ' (a button is never underlined)' : ' (an action is a button; a link inside a sentence carries data-inline-link)'}`);
    }
  }
  return bad;
}

test('the scan finds an underlined action in every form it can take, and leaves a sentence link, an email and a phone number', () => {
  const samples = {
    'a/button.js': `<button type="button" onClick={() => go()} style={{ fontWeight: 700, textDecoration: 'underline' }}>Start fresh</button>`,
    'a/link.js': `<a href="/tenant/signin" style={{ color: C.ink, textDecoration: 'underline', fontWeight: 700 }}>Tenant sign in</a>`,
    'a/arrow.js': `<a href="/x" onClick={(e) => { if (a > b) e.preventDefault(); }} style={{ textDecoration: 'underline' }}>Open</a>`,
    'a/const.js': `const LINK = { color: C.ink, textDecoration: 'underline' };\nexport default () => <Link href="/" style={LINK}>Back to home</Link>;`,
    'a/sheet.js': '<style jsx>{`\n  .x-link { font-weight: 700; text-decoration: underline; }\n`}</style>',
    'a/hover.js': '<style jsx>{`\n  @media (hover: hover) { .x:hover .x-text { text-decoration: underline; } }\n`}</style>',
    'a/line.js': `<a href="/y" style={{ textDecorationLine: 'underline' }}>Go</a>`,
    'ok/sentence.js': `<p>By continuing you agree to the <a href="/terms" data-inline-link="" style={{ textDecoration: 'underline' }}>Terms of Service</a>.</p>`,
    'ok/email.js': `<a href="mailto:info@rentletter.ca" style={{ textDecoration: 'underline' }}>info@rentletter.ca</a>`,
    'ok/phone.js': '<a href={`tel:${phone}`} style={{ textDecoration: \'underline\' }}>{phone}</a>',
    'ok/class.js': '<style jsx global>{`\n  .rl-inline { color: inherit; text-decoration: underline; }\n  .mp-p a[data-inline-link] { text-decoration: underline; }\n`}</style>',
    'ok/none.js': `<a href="/faq" style={{ textDecoration: 'none' }}>FAQ</a>`,
    'bad/marked-button.js': `<button data-inline-link="" style={{ textDecoration: 'underline' }}>Edit</button>`,
    'bad/sentence-action.js': `<p>Already have an account? <a href="/signin" data-inline-link="" style={{ textDecoration: 'underline' }}>Sign in</a> and your access is applied.</p>`,
    'bad/sentence-request.js': `<div>Reset links last one hour. <a href="/forgot-password" data-inline-link="" style={{ color: C.redText, textDecoration: 'underline' }}>Request another</a> and we will email a fresh one.</div>`,
    'bad/sentence-expression.js': '<p>Lost it? <Link href={next} data-inline-link="" style={{ textDecoration: \'underline\' }}>Start again</Link>.</p>',
    'ok/sentence-site.js': `<p>Read the <a href="https://www.ontario.ca/laws/statute/90h19" data-inline-link="" style={{ textDecoration: 'underline' }}>Human Rights Code</a>.</p>`,
  };
  const found = underlinedActions(Object.keys(samples), (p) => samples[p]).map((x) => x.split(':')[0]);
  assert.deepEqual(found.sort(), ['a/arrow.js', 'a/button.js', 'a/const.js', 'a/hover.js', 'a/line.js', 'a/link.js', 'a/sheet.js', 'bad/marked-button.js', 'bad/sentence-action.js', 'bad/sentence-expression.js', 'bad/sentence-request.js']);
});

test('no underlined text action on any page or in any component: each is a button', () => {
  // The paywall and its promo code show only while billing is on (lib/billingOff.js), and billing
  // is not this work's to touch: they keep their links, and nothing else is let through.
  const EXCEPT = { 'components/dashboard/Paywall.js': 'the paywall, billing on only', 'components/dashboard/PromoEntry.js': 'the paywall\'s promo code, billing on only' };
  const files = [...walk('components'), ...walk('pages').filter((p) => !p.startsWith('pages/api'))].filter((p) => /\.js$/.test(p));
  assert.ok(files.length > 150, `every page and component is read (${files.length})`);
  for (const must of ['pages/index.js', 'pages/signin.js', 'pages/my-application.js', 'pages/apply/[token].js', 'pages/party/[token].js', 'pages/ref/[token].js', 'pages/r/[token].js', 'pages/admin.js', 'pages/admin/crm.js', 'pages/circle.js', 'pages/profile.js', 'components/ui.js', 'components/tenant/ProfileFacts.js', 'components/dashboard/ListingView.js', 'components/dashboard/CircleView.js', 'components/dashboard/PeopleList.js', 'components/SiteFooter.js', 'components/tenant/TenantAuthForm.js', 'pages/faq.js']) assert.ok(files.includes(must), `${must} is scanned`);
  for (const p of Object.keys(EXCEPT)) assert.ok(files.includes(p), `${p} still exists`);
  assert.deepEqual(underlinedActions(files.filter((p) => !EXCEPT[p]), code), []);
  // The last two: Request another on the reset page and Sign in on the join code page are outlined
  // buttons under their sentence, and the sentence is plain text.
  assert.match(code('pages/reset-password.js'), /<a href="\/forgot-password" className="rl-act rl-act-tight" data-request-another="">Request another<\/a>/);
  assert.match(code('pages/join/[code].js'), /Already have an account\? Sign in and your access is applied\.<\/p>\s*<a href="\/signin" className="rl-act rl-act-tight" data-join-signin=""[^>]*>Sign in<\/a>/);
  for (const p of ['pages/reset-password.js', 'pages/join/[code].js']) assert.doesNotMatch(code(p), /data-inline-link|underline/, `${p}: no link inside a sentence, nothing underlined`);
  // The two button classes the text actions became.
  assert.match(code('components/ui.js'), /\.rl-act \{ display: inline-flex; align-items: center; justify-content: center; gap: var\(--s-2\); box-sizing: border-box; min-height: 44px; padding: 0 var\(--gap-card\); border-radius: var\(--btn-radius\); border: 1px solid \$\{C\.ruleDark\}; background: \$\{C\.card\}; color: \$\{C\.ink\};[^}]*font-weight: 700;[^}]*text-decoration: none;/);
  assert.match(code('components/tenant/ProfileFacts.js'), /\.mp-link \{ box-sizing: border-box; background: rgba\(var\(--c-ink-rgb\), 0\.05\); border: 1px solid transparent; border-radius: var\(--btn-radius\); padding: 0 var\(--s-3\); min-height: 44px;.*font-weight: 700;.*text-decoration: none;/);
});

test('the dashboard and the listing page: each named action is an outlined button', () => {
  const lv = code('components/dashboard/ListingView.js');
  for (const name of ['Restore', 'Send again', 'View as landlord', 'Open your profile', 'Change', 'Edit listing', 'Regenerate link', 'Add by application number', 'Delete listing']) {
    assert.match(lv, new RegExp(`className=(?:"ds-btn ds-btn-line"|\\{lineBtn\\})[^>]*>(?:<Pending[^>]*>)?${name}<`), `${name}: an outlined button`);
  }
  assert.match(lv, /className=\{lineBtn\}[^>]*>\{RECONSIDER_COPY\.undo\}</, 'Undo: an outlined button');
  const sc = code('components/dashboard/ScreeningChecklist.js');
  for (const name of ['Cancel', 'Send again']) assert.match(sc, new RegExp(`className="ds-btn ds-btn-line">${name}<`), `the checklist's ${name}`);
  assert.match(sc, /className="ds-btn ds-btn-line"><Pending busy=\{viewBusy\} label="Opening the ID">View ID</);
});
