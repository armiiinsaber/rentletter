// components/dashboard/PullRefresh.js
// PULL TO REFRESH on the Listings and Pipeline views (components/dashboard/HomeView.js), in the
// installed app only (standalone, lib/standalone.js) and under 1024px. A finger that starts at the
// very top of the page and pulls down past PULL.arm, then lets go, reads the view's data again in
// place (the page's own reads, onRefresh: no page load), while a small spinner (the door, the
// product's loading icon, components/brand/Loader.js) shows in a glass circle under the top bar;
// it leaves once the data is in, and never before PULL.minShow, so it never blinks.
// It never fights the bounce: it only watches. The listeners are passive and never prevent the
// browser's own overscroll, nothing moves the page, and the pull is read from what the browser
// does: how far the page has bounced past its top (a negative scroll, where the browser reports
// one), or else half the finger's travel while the page sits at its top. A pull that turns into a
// scroll down, a second finger, an open sheet, the keyboard or a screen on its way in drops it.
// The circle follows the pull by transform and opacity alone, inside the reduced motion query;
// under reduced motion it only fades in and the door breathes in place of its swing.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Loader from '../brand/Loader';
import { useFloating } from '../FloatLayer';
import { isStandalone } from '../../lib/standalone';

export const PULL = Object.freeze({ arm: 72, minShow: 600, leave: 200 });
const PHONE = '(max-width: 1023.98px)';

// How far the page has been pulled past its top: the bounce where the browser reports it as a
// negative scroll, else half the finger's travel down from where it started at the top.
export const pullOf = ({ scrollY, startY, y }) => {
  if (scrollY > 0) return 0;
  return Math.max(-scrollY, (y - startY) * 0.5, 0);
};

export default function PullRefresh({ onRefresh, enabled = true }) {
  const [on, setOn] = useState(false);
  // phase: idle, pulling (pull below arm), armed (past it), busy (reading), leaving.
  const [phase, setPhase] = useState('idle');
  const [pull, setPull] = useState(0);
  const host = useFloating();
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => { setOn(isStandalone()); }, []);
  useEffect(() => {
    if (!on || !enabled) return undefined;
    const html = document.documentElement;
    let startY = null; let now = 0; let busy = false; let raf = 0; let timer = 0;
    const blocked = () => !window.matchMedia(PHONE).matches || html.classList.contains('rl-sheet-open') || html.classList.contains('rl-sheet-closing') || html.hasAttribute('data-keyboard') || !!html.dataset.nav;
    const show = () => { raf = 0; setPull(now); setPhase(now >= PULL.arm ? 'armed' : now > 0 ? 'pulling' : 'idle'); };
    const drop = () => { startY = null; now = 0; if (!raf) raf = requestAnimationFrame(show); };
    const start = (e) => {
      if (busy || e.touches.length !== 1 || window.scrollY > 0 || blocked()) { startY = null; return; }
      startY = e.touches[0].clientY; now = 0;
    };
    const move = (e) => {
      if (startY == null) return;
      if (e.touches.length !== 1 || window.scrollY > 0) { drop(); return; }
      now = pullOf({ scrollY: window.scrollY, startY, y: e.touches[0].clientY });
      if (!raf) raf = requestAnimationFrame(show);
    };
    const end = async () => {
      if (startY == null) return;
      const armed = now >= PULL.arm;
      startY = null; now = 0;
      if (!armed) { if (!raf) raf = requestAnimationFrame(show); return; }
      busy = true; cancelAnimationFrame(raf); raf = 0; setPull(PULL.arm); setPhase('busy');
      const t0 = performance.now();
      try { await (refresh.current ? refresh.current() : null); } catch (err) { /* the view keeps what it shows */ }
      const left = PULL.minShow - (performance.now() - t0);
      if (left > 0) await new Promise((r) => { timer = setTimeout(r, left); });
      setPhase('leaving');
      timer = setTimeout(() => { setPhase('idle'); setPull(0); busy = false; }, PULL.leave);
    };
    const opts = { passive: true };
    window.addEventListener('touchstart', start, opts);
    window.addEventListener('touchmove', move, opts);
    window.addEventListener('touchend', end, opts);
    window.addEventListener('touchcancel', drop, opts);
    return () => {
      window.removeEventListener('touchstart', start, opts); window.removeEventListener('touchmove', move, opts);
      window.removeEventListener('touchend', end, opts); window.removeEventListener('touchcancel', drop, opts);
      cancelAnimationFrame(raf); clearTimeout(timer);
    };
  }, [on, enabled]);
  if (!on || !host) return null;
  const k = Math.min(1, pull / PULL.arm);
  const shown = phase !== 'idle';
  const ring = (
    <div className="pr" aria-hidden={phase === 'busy' ? undefined : 'true'} data-pull-refresh={phase}
      style={{ '--pr-k': phase === 'busy' || phase === 'leaving' ? 1 : k }}>
      <span className="pr-ring rl-glass">
        {shown ? <Loader label="Refreshing" size={28} /> : null}
      </span>
      <style jsx>{`
        /* Under the top bar, in the middle of the screen; never a target. The circle itself fades
           and grows: an ancestor at an opacity under 1 would cut its blur off from the page. */
        .pr { position: fixed; z-index: 65; left: 50%; top: calc(var(--ds-bar-h, var(--safe-top)) + 12px); width: 44px; height: 44px; margin-left: -22px; pointer-events: none; }
        .pr-ring { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; box-shadow: inset 0 1px 0 var(--glass-hi), 0 0 0 1px var(--glass-edge), 0 6px 20px rgba(var(--c-shadow-rgb), 0.1); opacity: 0; }
        .pr[data-pull-refresh='pulling'] .pr-ring, .pr[data-pull-refresh='armed'] .pr-ring, .pr[data-pull-refresh='busy'] .pr-ring { opacity: var(--pr-k); }
        @media (prefers-reduced-motion: no-preference) {
          .pr-ring { transform: translateY(calc((var(--pr-k) - 1) * 16px)) scale(calc(0.6 + var(--pr-k) * 0.4)); }
          .pr[data-pull-refresh='leaving'] .pr-ring { transform: scale(0.6); transition: opacity ${PULL.leave}ms linear, transform ${PULL.leave}ms linear; }
        }
        @media (min-width: 1024px) { .pr { display: none; } }
      `}</style>
    </div>
  );
  return createPortal(ring, host);
}
