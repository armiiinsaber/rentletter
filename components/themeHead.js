// components/themeHead.js
// The theme's plain parts, with no React: the CSS that sets the tokens for the theme in force, the
// script that runs before the first paint, and the routes that are always light. Read by
// pages/_document.js (the server), components/themeMode.js (the choice) and components/ui.js
// (GlobalStyle). See components/themeMode.js for the whole of it.
import { LIGHT, DARK, TOKENS, cssVar, SH_LIGHT, SH_DARK } from './theme.js';

export const STORAGE_KEY = 'rl-theme';
export const PREFS = Object.freeze(['auto', 'light', 'dark']);
// The routes that are always light: the landlord's report and the founder office. Tested against
// both a route pattern (/r/[token]) and a real path (/r/abc).
export const ALWAYS_LIGHT = /^\/(r|admin)(\/|$)/;
export const alwaysLight = (path) => ALWAYS_LIGHT.test(String(path || '').split('?')[0]);
// The tenant's pages, whose ground is the deep paper (.mp-page, components/ui.js --canvas): Your
// profile, an application and its confirmation, the apply flow, the co applicant and guarantor form.
// The browser's bars take that ground (components/ThemeColor.js).
export const DEEP_GROUND = /^\/(my-application|apply|party)(\/|$)/;
export const deepGround = (path) => DEEP_GROUND.test(String(path || '').split('?')[0]);

const triplet = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
// One theme's declarations: each token, its rgb triplet, the shadows, and the root's derived
// variables (components/ui.js), declared again so a subtree held light (.rl-theme-light) resolves
// them from its own tokens.
export const themeDecls = (P, S) => [
  ...TOKENS.map((k) => `${cssVar(k)}: ${P[k]}; ${cssVar(k)}-rgb: ${triplet(P[k])};`),
  `--sh-rest: ${S.rest}; --sh-raised: ${S.raised}; --sh-modal: ${S.modal};`,
  '--paper: var(--c-paper); --rule: var(--c-rule); --action: var(--c-red-fill); --focus-ring: var(--c-ink); --glass-solid: var(--c-paper);',
].join(' ');
const LIGHT_DECLS = `${themeDecls(LIGHT, SH_LIGHT)} color-scheme: light;`;
const DARK_DECLS = `${themeDecls(DARK, SH_DARK)} color-scheme: dark;`;
// Where the dark theme is in force: by the device when nothing chose light, or by the choice.
export const DARK_ROOT = Object.freeze(['@media screen and (prefers-color-scheme: dark) { :root:not([data-theme="light"])', '@media screen { :root[data-theme="dark"]']);
// rules, written once, in force wherever the dark theme is: each selector under the dark root (a
// selector that starts with :root on the dark root itself). Plain rules only, no @media inside.
export const inDark = (rules) => DARK_ROOT.map((open) => {
  const scope = open.slice(open.indexOf('{') + 1).trim();
  const body = rules.trim().split('}').map((r) => r.trim()).filter(Boolean).map((r) => {
    const at = r.indexOf('{');
    const under = (sel) => (sel === ':root' ? scope : sel.startsWith(':root') ? `${scope}${sel.slice(5)}` : `${scope} ${sel}`);
    return `${r.slice(0, at).split(',').map((sel) => under(sel.trim())).join(', ')} {${r.slice(at + 1)}}`;
  }).join(' ');
  return `${open.slice(0, open.indexOf('{') + 1)} ${body} }`;
}).join('\n');
export const THEME_CSS = `
:root { ${LIGHT_DECLS} }
${DARK_ROOT[0]} { ${DARK_DECLS} } }
${DARK_ROOT[1]} { ${DARK_DECLS} } }
.rl-theme-light { ${LIGHT_DECLS} color: ${LIGHT.ink}; }
/* While a choice lands, no element plays a colour transition of its own (components/themeMode.js
   setThemePref): the new theme is there at once. */
html[data-theme-switch] *, html[data-theme-switch] *::before, html[data-theme-switch] *::after { transition: none !important; }
`;

// Before the first paint (pages/_document.js): the stored choice onto html[data-theme], unless the
// page is always light. Anything but light or dark, or no storage, is Automatic.
export const THEME_HEAD = `(function(){var d=document.documentElement;try{if(d.hasAttribute('data-theme-lock')||${ALWAYS_LIGHT}.test(location.pathname)){d.setAttribute('data-theme','light');d.setAttribute('data-theme-lock','');return;}var p=null;try{p=window.localStorage.getItem('${STORAGE_KEY}');}catch(e){}if(p==='light'||p==='dark')d.setAttribute('data-theme',p);else d.removeAttribute('data-theme');}catch(e){}})();`;

// The page's paper on html and body from the first paint, before any other stylesheet and before
// any script (pages/_document.js): the light paper, and the dark one wherever the dark theme is in
// force, by the device or by the choice. :where() keeps it under every rule of the page, so the
// canvas of components/ui.js (the tenant pages' deep paper, the office's ink) takes over as it is
// read: between two screens, and before JavaScript runs, the window is never white.
export const FIRST_PAINT_CSS = `:where(html),:where(html) :where(body){background-color:${LIGHT.paper}}`
  + `@media screen and (prefers-color-scheme: dark){:where(html:not([data-theme="light"])),:where(html:not([data-theme="light"])) :where(body){background-color:${DARK.paper}}}`
  + `:where(html[data-theme="dark"]),:where(html[data-theme="dark"]) :where(body){background-color:${DARK.paper}}`;
// ZOOM, split between Safari and the installed app (CLAUDE.md, Standing rules, holds the split).
// In Safari a two finger pinch zooms the page, as iOS keeps it for accessibility: VIEWPORT sets no
// maximum scale. Only the double tap (touch-action manipulation on every element,
// components/ui.js) and the zoom on a field's focus (every field 16px or more) are off there. In
// the installed app the page never zooms: APP_VIEWPORT locks its scale, which iOS honours on the
// Home Screen, and STANDALONE_HEAD below prevents the iOS gesture events and a quick second tap.
// pages/_app.js renders the one viewport tag with the content for where the page runs, the same
// content this script sets before the first paint, so Next's head keeps the tag as it is.
export const VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover';
export const APP_VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
// The double tap guard in the installed app: a tap (one finger, moved no more than move px) that
// ends within ms of the last tap's end and within px of it, on either axis, is the second tap of a
// double tap, and its touchend is cancelled, so iOS has no double tap to zoom on. Never on what
// takes taps of its own (OWN_TAPS, or anything drawn with the pointer cursor), so a fast second tap
// on a button, a tab, a card or a field still lands; never a drag, a long press or two fingers.
export const DOUBLE_TAP = Object.freeze({ ms: 300, px: 30, move: 10 });
export const OWN_TAPS = [
  'input', 'textarea', 'select', 'button', 'a', 'label', 'summary', '[contenteditable]:not([contenteditable="false"])',
  ...['button', 'link', 'tab', 'checkbox', 'radio', 'switch', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'slider', 'spinbutton', 'textbox', 'combobox'].map((r) => `[role="${r}"]`),
  '[tabindex]:not([tabindex="-1"])', '[data-tap]', '[data-tap-card]', '[data-press]', '[data-tile]', '.rl-copy', '.rl-addr',
  // The full screen photo viewer (components/apply/ListingGallery.js): its double tap and its
  // pinch zoom the photo, from pointer events, which nothing here cancels.
  '[data-photo-viewer]',
].join(', ');
// The installed app, before the first paint: iOS sets navigator.standalone, other browsers match
// the display mode. Anywhere else this script does nothing at all.
//   · html.rl-standalone. The phone's top bar reads it (components/dashboard/DashboardHeader.js
//     APP_TOP), so it is drawn at its height from the start; components/UprightOverlay.js keeps
//     the same mark after.
//   · The viewport tag (rendered above this script by pages/_app.js) set to APP_VIEWPORT, so the
//     first frame is never zoomed.
//   · gesturestart, gesturechange and gestureend prevented on the document (passive: false): the
//     backstop for a pinch. The photo viewer's own zoom is pointer events, not these.
//   · The double tap guard (DOUBLE_TAP, OWN_TAPS). Its listeners are on the document in the
//     capture phase, so a handler that stops a touch on its way does not leave it behind; only the
//     touchend may be cancelled, the others are passive.
export const STANDALONE_HEAD = `(function(){try{var n=window.navigator;if(!(n.standalone===true||(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)))return;`
  + `var d=document;d.documentElement.classList.add('rl-standalone');`
  + `var m=d.querySelector('meta[name="viewport"]');if(m)m.setAttribute('content',${JSON.stringify(APP_VIEWPORT)});`
  + `var no=function(e){e.preventDefault();},hold={passive:false};d.addEventListener('gesturestart',no,hold);d.addEventListener('gesturechange',no,hold);d.addEventListener('gestureend',no,hold);`
  + `var T=${JSON.stringify(DOUBLE_TAP)},OWN=${JSON.stringify(OWN_TAPS)},tap=null,last=null,watch={capture:true,passive:true};`
  + `var own=function(t){var el=t&&t.nodeType===1?t:t&&t.parentElement;if(!el||!el.closest)return true;if(el.closest(OWN))return true;try{return window.getComputedStyle(el).cursor==='pointer';}catch(x){return false;}};`
  + `var far=function(p,q,px){return Math.abs(p.clientX-q.x)>px||Math.abs(p.clientY-q.y)>px;};`
  + `d.addEventListener('touchstart',function(e){var p=e.touches&&e.touches[0];if(!p||e.touches.length!==1){tap=null;last=null;return;}tap={x:p.clientX,y:p.clientY};},watch);`
  + `d.addEventListener('touchmove',function(e){var p=e.touches&&e.touches[0];if(tap&&(!p||e.touches.length!==1||far(p,tap,T.move))){tap=null;last=null;}},watch);`
  + `d.addEventListener('touchcancel',function(){tap=null;last=null;},watch);`
  + `d.addEventListener('touchend',function(e){var was=tap,p=e.changedTouches&&e.changedTouches[0];tap=null;`
  + `if(!was||!p||(e.touches&&e.touches.length)||far(p,was,T.move)||own(e.target)){last=null;return;}`
  + `var now=Date.now();if(last&&now-last.t<=T.ms&&!far(p,last,T.px)){last=null;if(e.cancelable)e.preventDefault();return;}`
  + `last={x:p.clientX,y:p.clientY,t:now};},{capture:true,passive:false});`
  + `}catch(e){}})();`;
