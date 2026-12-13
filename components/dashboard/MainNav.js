// components/dashboard/MainNav.js
// The realtor's main navigation on a phone, under 1024px: a floating glass tab bar at the bottom of
// the window, inset 16px from its edges, 68px tall, fully rounded, above the home indicator:
// Listings, Pipeline, the red New listing in the middle (a red disc inside the bar, its centre the
// bar's centre on both axes, the one main action), Circle and Profile. Each of the other four is its
// icon with its word under it, the two as one group on the bar's middle line, the disc's line too,
// so the plus has as much room above it as below it inside the bar. Every tab is ink: the current
// one heavier, its icon's stroke too (on the clear glass a grey word faded into a dark card passing
// under it). Between these places nothing slides
// (components/nav/RouteFrame.js, routes.js isMainSection), and Listings and Pipeline are views of the
// dashboard, chosen in place. At 1024 and wider the sidebar (components/dashboard/DashShell.js) takes
// its place and the bar is not drawn. The Circle tab carries a small red dot while a request waits
// for the realtor, read from POST /api/circle { action: 'count' } (session, entitlement and the
// caller's own id on the server) through useCirclePending, which the sidebar reads too: one request
// for both. The sandbox draws it too, over its own sample Circle (lib/demoAdapter.js). No count, or
// a failed read: no dot.
// THE GLASS is the clear one (components/ui.js --glass-fill-tab, --glass-blur-tab): the cards show
// through the bar as they pass under it. Its words and icons carry a halo of the page's paper right
// around them, so they stay clear over a white card, dark text or a red button passing under.
// The bar is fixed to the screen at every moment: at rest, as the page scrolls, while a sheet is
// up, as a screen pushes in or goes back, and after the theme changes. It is drawn on the body,
// outside the page (components/FloatLayer.js), so nothing that moves the page can carry it, and
// the page leaves room under its last card for the bar, its 16px inset, the home indicator and
// END_GAP, so at the end of a view the last card ends 16px above the bar (TAB_ROOM,
// components/dashboard/DashShell.js .ds-tabbed); a view shorter than the screen gets no more room
// than that and does not scroll. In a view transition it is a picture of its own
// (view-transition-name rl-main-nav): it stays where it is while the page moves, and fades where the
// next screen has no bar. While the keyboard is up (components/nav/keyboard.js) the bar and its
// fade step out of the way at once, and come back when it closes.
// THE FADE behind it: fixed to the bottom of the screen, from FADE_ABOVE px above the bar (12, less
// than END_GAP, so at the end of a view it starts under the gap and never shows as an empty band) to
// the very bottom edge, the home indicator's area included, the page's own paper from clear at its
// top to solid by the middle of the bar and under it, so what scrolls down to the bar fades out and
// nothing shows in the gap under the bar or beside its round ends. Behind the bar itself it is open
// (a mask the bar's own shape), so what passes under the bar shows through its glass. Under the
// bar, never over it, and never a target (pointer-events none); on the body with the bar, and in a
// view transition a picture of its own (rl-main-fade) that holds still and fades with it.
import { startTransition, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { C } from '../theme';
import { Icon } from '../ui';
import { useFloating } from '../FloatLayer';
import { NATIVE } from '../../lib/motion';
import { useAdapter } from '../../lib/dashboardAdapter';
import { linkProps, isHere, placeOf, useHeading, goView, routeOf } from '../nav/routes';
import { useKeyboard } from '../nav/keyboard';

export const CIRCLE_PATH = '/circle';
// The bar's height, its inset from the screen's sides and bottom, and the fade above it.
export const TAB_H = 68; export const TAB_INSET = 16; export const FADE_ABOVE = 12;
// Under 1024px, at the end of every view: the last content's bottom to the tab bar's top, or on a
// screen with no tab bar (a listing) to the home indicator.
export const END_GAP = 16;
// The room a view leaves under its last card: the gap, the bar, the inset and the home indicator;
// on a screen with no tab bar, the gap and the home indicator.
export const TAB_ROOM = `calc(${END_GAP + TAB_H + TAB_INSET}px + var(--safe-bottom))`;
export const END_ROOM = `calc(${END_GAP}px + var(--safe-bottom))`;
// The count as last read this session, so the number does not blink between the two screens.
let held = 0; const listeners = new Set();
// Told as a transition: the count answers while the shell may hold the new listing panel, and an
// answer drawn in the middle of a key typed there would put the field back (pages/admin/checks.js).
export function setCirclePending(n) { held = Math.max(0, Number(n) || 0); startTransition(() => { for (const l of listeners) l(held); }); }
// One read per screen at most: the phone tabs and the sidebar are both on the page at once.
let inflight = null; let inflightAt = 0;

export function useCirclePending() {
  const adapter = useAdapter();
  const [pending, setPending] = useState(held);
  useEffect(() => {
    listeners.add(setPending);
    let live = true;
    (async () => {
      try {
        if (!inflight || Date.now() - inflightAt > 2000) {
          inflightAt = Date.now();
          inflight = adapter.fetch('/api/circle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'count' }) })
            .then(async (r) => ({ r, j: await r.json().catch(() => ({})) }));
        }
        const { r, j } = await inflight;
        if (live && r.ok && j && j.available) setCirclePending(j.pending);
      } catch (e) { inflight = null; /* no number */ }
    })();
    return () => { live = false; listeners.delete(setPending); };
  }, [adapter]);
  return pending;
}

// The tab a place belongs to: Listings for the dashboard's listings, its Shared with you view and a
// listing; Pipeline; Circle; Profile.
const tabOf = (place) => (place === 'listings' || place === 'shared' ? 'listings' : ['pipeline', 'circle', 'profile'].includes(place) ? place : null);
const viewHref = (home, view) => (view === 'listings' ? home : `${home}${home.includes('?') ? '&' : '?'}view=${view}`);
const onDashboard = () => { const r = routeOf(window.location.pathname + window.location.search); return !!r && (r.kind === 'dashboard' || (r.kind === 'demo' && r.demo === 'dashboard')); };
const plain = (e) => !(e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

export default function MainNav({ current: onView, onNew = null }) {
  const adapter = useAdapter();
  const pending = useCirclePending();
  // Its box at the end of the body, once the bar is drawn there (components/FloatLayer.js); null
  // while in place.
  const host = useFloating({ where: 'end' });
  // The keyboard: the bar steps out of its way (html[data-keyboard], below).
  useKeyboard();
  // The tab tapped is marked at once (components/nav/RouteFrame.js), else the one on view.
  const heading = useHeading();
  const current = (heading && tabOf(placeOf(heading))) || tabOf(onView) || onView;
  const home = adapter.paths.home;
  const tabs = [
    ['listings', home, 'Listings', 'home'],
    ['pipeline', viewHref(home, 'pipeline'), 'Pipeline', 'list'],
    ['new'],
    ['circle', adapter.paths.circle || CIRCLE_PATH, 'Circle', 'users'],
    ['profile', adapter.paths.profile, 'Profile', 'user'],
  ];
  const item = ([key, href, label, icon]) => {
    if (key === 'new') {
      return (
        <span key="new" className="mn-new-slot" data-trent="dash.new">
          <button type="button" className="mn-new" aria-label="New listing" data-tab-new="" onClick={(e) => onNew && onNew(e)}>
            <span className="mn-new-disc" aria-hidden="true"><Icon name="plus" size={26} strokeWidth={2.2} /></span>
          </button>
        </span>
      );
    }
    const link = linkProps(href, { back: key === 'listings' });
    const onClick = (e) => {
      if (!plain(e)) { link.onClick(e); return; }
      // The tab already on view: nothing at all, no route, no reload, no scroll.
      if (isHere(link.href)) { e.preventDefault(); return; }
      // Listings and Pipeline on the dashboard: the view in place, from its top.
      if ((key === 'listings' || key === 'pipeline') && onDashboard()) { e.preventDefault(); goView(href); try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (x) { window.scrollTo(0, 0); } return; }
      link.onClick(e);
    };
    return (
      <a key={key} {...link} onClick={onClick} aria-current={current === key ? 'page' : undefined} className="mn-item" data-nav={key} data-trent={`dash.tab.${key}`}>
        <span className="mn-icon" aria-hidden="true">
          <Icon name={icon} size={22} strokeWidth={current === key ? 2 : 1.6} />
          {key === 'circle' && pending > 0 ? <span className="mn-dot" data-circle-badge="" /> : null}
        </span>
        <span className="mn-label">{label}</span>
        {key === 'circle' && pending > 0 ? <span className="mn-sr">{`, ${pending} waiting`}</span> : null}
      </a>
    );
  };
  const bar = (
    <>
    <div className="mn-fade" aria-hidden="true" data-tab-fade="" data-float={host ? 'body' : 'in-place'} />
    <nav aria-label="Main" className="mn rl-glass" data-main-nav="" data-float={host ? 'body' : 'in-place'}>
      {tabs.map(item)}
      <style jsx>{`
        /* Fixed to the screen: inset 16px from its sides and above the home indicator. */
        .mn { position: fixed; z-index: 70; left: ${TAB_INSET}px; right: ${TAB_INSET}px; bottom: calc(${TAB_INSET}px + var(--safe-bottom)); height: ${TAB_H}px; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); align-items: center; padding: 0 6px; border-radius: 999px; box-shadow: inset 0 1px 0 var(--glass-hi), 0 0 0 1px var(--glass-edge), 0 10px 30px rgba(var(--c-shadow-rgb), 0.12); }
        .mn :global(.mn-item) { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-width: 0; height: 56px; border-radius: 999px; color: ${C.ink}; text-decoration: none; -webkit-tap-highlight-color: transparent; }
        .mn :global(.mn-item[aria-current='page']) { color: ${C.ink}; }
        .mn :global(.mn-item:focus-visible) { outline: none; box-shadow: 0 0 0 2px ${C.ink}; }
        .mn :global(.mn-icon) { position: relative; display: inline-flex; }
        .mn :global(.mn-label) { font-size: 11px; font-weight: 600; line-height: 1; white-space: nowrap; letter-spacing: 0.01em; text-shadow: 0 0 1px rgba(var(--c-paper-rgb), 1), 0 0 3px rgba(var(--c-paper-rgb), 0.95), 0 0 7px rgba(var(--c-paper-rgb), 0.85), 0 0 14px rgba(var(--c-paper-rgb), 0.6); }
        /* The halo around each icon, the same paper as around the words. */
        .mn :global(.mn-icon svg) { filter: drop-shadow(0 0 1px rgba(var(--c-paper-rgb), 1)) drop-shadow(0 0 4px rgba(var(--c-paper-rgb), 0.9)) drop-shadow(0 0 9px rgba(var(--c-paper-rgb), 0.6)); }
        .mn :global(.mn-item[aria-current='page'] .mn-label) { font-weight: 800; }
        .mn :global(.mn-dot) { position: absolute; top: -2px; right: -4px; width: 9px; height: 9px; border-radius: 50%; background: ${C.red}; box-shadow: 0 0 0 2px ${C.paper}; }
        .mn :global(.mn-sr) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        /* The one main action: a red disc inside the bar, nothing of it above the bar's top edge.
           The button is the whole slot, as tall and as wide as a tab, so its target is a tab's,
           centred in the bar as a tab is. The disc is centred in the button with no padding, so
           its centre is the bar's centre on both axes: 12px of the bar above it and 12px below.
           A tab's icon and word are one group centred the same way (justify-content: center),
           so the four groups and the disc share the bar's middle line. On a real iPhone a disc
           on the icons' line (the label's room left empty under it) sat high, a large gap below. */
        .mn :global(.mn-new-slot) { display: flex; justify-content: center; min-width: 0; }
        .mn :global(.mn-new) { display: flex; align-items: center; justify-content: center; width: 100%; height: 56px; padding: 0; border-radius: 999px; background: transparent; border: none; cursor: pointer; }
        .mn :global(.mn-new-disc) { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; background: ${C.redFill}; color: ${C.onRed}; box-shadow: 0 4px 12px rgba(var(--c-red-fill-rgb), 0.3), 0 1px 2px rgba(var(--c-shadow-rgb), 0.12); }
        .mn :global(.mn-new:focus-visible) { outline: none; }
        .mn :global(.mn-new:focus-visible .mn-new-disc) { box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
        /* The keyboard is up (components/nav/keyboard.js): the bar and its fade out of its way. */
        :global(html[data-keyboard]) .mn, :global(html[data-keyboard] .mn-fade) { visibility: hidden; }
        @media (max-width: 344.98px) { .mn { left: 12px; right: 12px; } .mn :global(.mn-label) { font-size: 10px; } }
        @media (min-width: 1024px) { .mn { display: none; } }
        /* The fade: the paper, clear FADE_ABOVE px over the bar, still light at the bar's top edge (the
           glass takes over there), solid by the middle of the bar and to the screen's bottom edge.
           The stops ease in, so it never reads as a band. */
        :global(.mn-fade) { position: fixed; z-index: 69; left: 0; right: 0; bottom: 0; height: calc(${FADE_ABOVE + TAB_H + TAB_INSET}px + var(--safe-bottom)); pointer-events: none;
          background: linear-gradient(to bottom, rgba(var(--c-paper-rgb), 0) 0, rgba(var(--c-paper-rgb), 0.12) ${FADE_ABOVE}px, rgba(var(--c-paper-rgb), 0.55) ${FADE_ABOVE + TAB_H * 0.25}px, ${C.paper} ${FADE_ABOVE + TAB_H * 0.5}px, ${C.paper} 100%); }
        /* Open behind the bar: the bar's own shape cut out of the fade (its two round ends, half
           discs of its radius, and the straight between them, each its own mask layer, taken out
           of the whole), so what passes under the bar shows through its glass; beside the bar and
           under it the fade stays. --mn-in is the bar's inset from the screen's sides. */
        :global(.mn-fade) { --mn-in: ${TAB_INSET}px;
          -webkit-mask-image: radial-gradient(circle at 100% 50%, ${C.ink} ${TAB_H / 2 - 0.5}px, transparent ${TAB_H / 2}px), radial-gradient(circle at 0 50%, ${C.ink} ${TAB_H / 2 - 0.5}px, transparent ${TAB_H / 2}px), linear-gradient(${C.ink}, ${C.ink}), linear-gradient(${C.ink}, ${C.ink});
          -webkit-mask-size: ${TAB_H / 2}px ${TAB_H}px, ${TAB_H / 2}px ${TAB_H}px, calc(100% - 2 * (var(--mn-in) + ${TAB_H / 2}px)) ${TAB_H}px, 100% 100%;
          -webkit-mask-position: var(--mn-in) ${FADE_ABOVE}px, right var(--mn-in) top ${FADE_ABOVE}px, calc(var(--mn-in) + ${TAB_H / 2}px) ${FADE_ABOVE}px, 0 0;
          -webkit-mask-repeat: no-repeat; -webkit-mask-composite: xor, xor, xor, source-over;
          mask-image: radial-gradient(circle at 100% 50%, ${C.ink} ${TAB_H / 2 - 0.5}px, transparent ${TAB_H / 2}px), radial-gradient(circle at 0 50%, ${C.ink} ${TAB_H / 2 - 0.5}px, transparent ${TAB_H / 2}px), linear-gradient(${C.ink}, ${C.ink}), linear-gradient(${C.ink}, ${C.ink});
          mask-size: ${TAB_H / 2}px ${TAB_H}px, ${TAB_H / 2}px ${TAB_H}px, calc(100% - 2 * (var(--mn-in) + ${TAB_H / 2}px)) ${TAB_H}px, 100% 100%;
          mask-position: var(--mn-in) ${FADE_ABOVE}px, right var(--mn-in) top ${FADE_ABOVE}px, calc(var(--mn-in) + ${TAB_H / 2}px) ${FADE_ABOVE}px, 0 0;
          mask-repeat: no-repeat; mask-composite: exclude, exclude, exclude, add; }
        @media (max-width: 344.98px) { :global(.mn-fade) { --mn-in: 12px; } }
        @media (min-width: 1024px) { :global(.mn-fade) { display: none; } }
        :global(.mn-fade[data-float='body']) { view-transition-name: rl-main-fade; }
        /* On the body, a picture of its own in a view transition: it holds still while the page
           pushes or goes back, and fades in the page's own time where the next screen has none. */
        .mn[data-float='body'] { view-transition-name: rl-main-nav; }
        :global(html[data-nav='push']::view-transition-old(rl-main-nav)), :global(html[data-nav='push']::view-transition-new(rl-main-nav)),
        :global(html[data-nav='back']::view-transition-old(rl-main-nav)), :global(html[data-nav='back']::view-transition-new(rl-main-nav)),
        :global(html[data-nav='push']::view-transition-old(rl-main-fade)), :global(html[data-nav='push']::view-transition-new(rl-main-fade)),
        :global(html[data-nav='back']::view-transition-old(rl-main-fade)), :global(html[data-nav='back']::view-transition-new(rl-main-fade)) { animation-duration: ${NATIVE.push}ms; }
        :global(html[data-nav='fade']::view-transition-old(rl-main-nav)), :global(html[data-nav='fade']::view-transition-new(rl-main-nav)),
        :global(html[data-nav='fade']::view-transition-old(rl-main-fade)), :global(html[data-nav='fade']::view-transition-new(rl-main-fade)) { animation-duration: ${NATIVE.fade}ms; }
      `}</style>
    </nav>
    </>
  );
  return host ? createPortal(bar, host) : bar;
}
