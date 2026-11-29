// components/nav/keyboard.js
// THE KEYBOARD on a phone (the installed app and Safari). When a text field takes the focus, the
// keyboard rises over the bottom of the screen: the layout keeps its height and only the visual
// viewport (window.visualViewport) shrinks, so nothing on the page moves or jumps. While it is up:
//   · html carries data-keyboard, and the tab bar and its fade step out of the way at once
//     (components/dashboard/MainNav.js), so nothing floats over the field or the keyboard; they
//     come back the moment the keyboard closes;
//   · the focused field is kept in view above the keyboard and under the top bar: when the
//     browser's own pan has left it covered, its scroller (a sheet's, or the page) scrolls by
//     just what it takes, never more.
// Read once, by the tab bar (useKeyboard); a page without the tab bar has nothing to hide, and the
// browser's own pan stands there. Pinch zoom also shrinks the visual viewport, but by its scale,
// so the keyboard is the height the screen lost at scale 1: a zoomed page is not a keyboard.
import { useEffect } from 'react';
import { FIELDS } from '../../lib/motion';

// The least height the keyboard takes (a hardware keyboard's bar on an iPad is about 55px; the
// iPhone's keyboard is 260 or more): a smaller loss is the browser's own bars, not a keyboard.
export const KEYBOARD_MIN = 120;
// The room kept between the field and the keyboard's top edge, and under the top bar.
export const KEYBOARD_ROOM = 16;

// Is the keyboard up? full: the layout viewport's height; seen: the visual viewport's height and
// its scale; field: whether a text field has the focus.
export const keyboardUp = ({ full, seen, scale = 1, field }) => !!field && full - seen * (scale || 1) >= KEYBOARD_MIN;

// How far a scroller moves so the field shows between the top bar and the keyboard: positive
// down, negative up, 0 when it already shows. top and bottom: the field's box; from and to: the
// part of the screen left visible (under the top bar, above the keyboard).
export const keepInView = ({ top, bottom, from, to, room = KEYBOARD_ROOM }) => {
  if (bottom > to - room) return Math.min(bottom - (to - room), top - (from + room));
  if (top < from + room) return top - (from + room);
  return 0;
};

const isField = (el) => !!(el && el.matches && el.matches(FIELDS));
const scrollerOf = (el) => {
  for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
    const o = getComputedStyle(a).overflowY;
    if ((o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 1) return a;
  }
  return null;
};

export function useKeyboard() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const html = document.documentElement;
    let raf = 0; let kept = null;
    const check = () => {
      raf = 0;
      const el = document.activeElement;
      const full = Math.max(window.innerHeight, html.clientHeight);
      const up = keyboardUp({ full, seen: vv.height, scale: vv.scale, field: isField(el) });
      if (up !== html.hasAttribute('data-keyboard')) html.toggleAttribute('data-keyboard', up);
      if (!up) { kept = null; return; }
      // Once per field and keyboard: the field in view above the keyboard, under the top bar.
      if (kept === el) return;
      kept = el;
      const r = el.getBoundingClientRect();
      // In a sheet the top bar is behind it: only the keyboard bounds the field.
      const bar = el.closest('.rl-sh-panel, [role="dialog"]') ? null : document.querySelector('[data-shell-bar]');
      const from = vv.offsetTop + Math.max(0, bar ? bar.getBoundingClientRect().bottom : 0);
      const to = vv.offsetTop + vv.height;
      const by = keepInView({ top: r.top, bottom: r.bottom, from, to });
      if (Math.abs(by) < 1) return;
      const box = scrollerOf(el);
      if (box) box.scrollBy({ top: by, behavior: 'smooth' }); else window.scrollBy({ top: by, behavior: 'smooth' });
    };
    const soon = () => { if (!raf) raf = requestAnimationFrame(check); };
    // The focus moves before the keyboard rises, and leaves before it falls: the viewport's resize
    // settles it either way.
    vv.addEventListener('resize', soon);
    document.addEventListener('focusin', soon);
    document.addEventListener('focusout', soon);
    return () => {
      vv.removeEventListener('resize', soon); document.removeEventListener('focusin', soon); document.removeEventListener('focusout', soon);
      cancelAnimationFrame(raf); html.removeAttribute('data-keyboard');
    };
  }, []);
}
