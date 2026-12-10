// components/trent/Trent.js
// Trent in the realtor's shell (components/dashboard/DashShell.js mounts it): the Door
// (TrentDoor.js) docked just left of the talk control (TrentTalk.js), a small line of what it said
// above them, and the turn itself. Drawn only where Trent is on (useTrentOn.js, lib/trent/access.js).
//
// WHERE IT FLOATS. On the body, outside the page, through components/FloatLayer.js as the tab bar
// is, so nothing that moves the page carries it. Bottom right of the screen.
//   · Under 1024px on a main place: above the tab bar by the bar's own inset (16px), above the home
//     indicator; right edge 16px (12 under 345, as the bar). On a screen with no tab bar: 16px above
//     the home indicator. From 1024px: 32px from the window's bottom right corner.
//   · While the listing form is on view (the one screen registered in this build, a sheet over
//     the tab bar), above that sheet and just above the form's own footer (data-trent-dock),
//     wherever the footer runs under it.
//   · While the keyboard is up it steps away with the tab bar (html[data-keyboard],
//     components/nav/keyboard.js), unless it is Trent's own text field that has it: then the
//     field sits just above the keyboard.
//   · The page leaves room for it under its last card (--trent-room, read by DashShell).
// Below any other sheet (z 80 to a sheet's 1000), so it never covers a sheet's own buttons.
//
// A TURN. Hold the talk control, or the Right Option key (event.code AltRight: a browser cannot
// see the Fn key); let go to end. Key repeat is ignored and a window that loses the focus ends
// the turn. The words go to /api/trent with the screen as its page registered it
// (lib/trent/registry.js) and the last six turns, kept in this page's memory alone. What comes
// back is run here, each call checked again against the page as it is at that moment
// (lib/trent/rules.js checkCalls, the server's own checks):
//   highlight  the element is scrolled into view, ringed in ink, and Trent moves beside it
//   fill       through the field's registered setter, never the DOM; Trent works beside the field
//   press      the action's own handler; a confirm action is never run: it is ringed, Trent says
//              what it does and waits for the realtor's own tap (needsTap)
//   navigate   a client side route change, to the listed dashboard routes only
// Then Trent says the reply, and ends on needsTap, pointing, done (then idle) or idle.
// The microphone is asked for by the browser at the first hold, never at load. A recognition that
// is missing or does not start puts the text field in the control's place from then on.
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C } from '../theme';
import { useFloating, FloatInPlace } from '../FloatLayer';
import { useAdapter } from '../../lib/dashboardAdapter';
import { MOTION_QUERY, NATIVE } from '../../lib/motion';
import { go, goView, routeOf } from '../nav/routes';
import { TAB_H, TAB_INSET } from '../dashboard/MainNav';
import { snapshot, fieldOf, actionOf, elementOf, onScreens, hasScreen } from '../../lib/trent/registry';
import { checkCalls, nameOf, CALLS_MAX, TURNS_KEPT } from '../../lib/trent/rules';
import { listen, speak, quiet, ready } from '../../lib/trent/speech';
import TrentDoor from './TrentDoor';
import TrentTalk, { TALK_SIZE } from './TrentTalk';
import { useTrentOn } from './useTrentOn';

export const DOOR_SIZE = 52;
export const TYPE_LINE = 'Voice is not available here. Type instead.';
export const UNREACHED_LINE = 'I could not reach the service just now. Please try again.';
export const HOLDS_KEY = 'rl-trent-holds';
export const HOLDS_SHOWN = 3;
// The gap between the control and what is under it: the tab bar's own inset.
const GAP = TAB_INSET;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const onDashboard = () => { const r = routeOf(window.location.pathname + window.location.search); return !!r && r.kind === 'dashboard'; };

export default function Trent({ profile = null, tabbed = false }) {
  const adapter = useAdapter();
  const inPlace = useContext(FloatInPlace);
  const on = useTrentOn(adapter, profile && profile.id);
  if (!on || inPlace) return null;
  return <TrentLive adapter={adapter} name={nameOf(profile)} tabbed={tabbed} />;
}

function TrentLive({ adapter, name, tabbed }) {
  const host = useFloating({ where: 'end' });
  const [state, setState] = useState('idle');
  const [said, setSaid] = useState('');
  const [mode, setMode] = useState('voice');
  const [listening, setListening] = useState(false);
  const [holds, setHolds] = useState(HOLDS_SHOWN);
  const [over, setOver] = useState(false);
  const [at, setAt] = useState(null); // where the Door stands while it points: { x, y } from its dock
  const rootRef = useRef(null); const doorRef = useRef(null);
  const turns = useRef([]); const run = useRef(0); const hold = useRef(null);
  const ring = useRef(null); const atRef = useRef(null); const unwatch = useRef(null); const sayTimer = useRef(0);

  useEffect(() => { try { setHolds(Math.max(0, Number(window.localStorage.getItem(HOLDS_KEY)) || 0)); } catch (e) { setHolds(0); } }, []);
  const showLabel = mode === 'voice' && holds < HOLDS_SHOWN;

  // ── The ring, and the Door beside what it points at ──
  const stand = useCallback((el) => {
    const door = doorRef.current; const root = rootRef.current; if (!door || !root || !el || !el.isConnected) return;
    const r = el.getBoundingClientRect(); const base = root.getBoundingClientRect();
    const was = atRef.current || { x: 0, y: 0 };
    // Where the Door rests, read from the layout (its offset in the fixed root), never from where a
    // transition has it at this moment.
    const restX = base.left + door.offsetLeft; const restY = base.top + door.offsetTop;
    const vw = window.innerWidth; const vh = window.innerHeight;
    // At the right end of the element, standing just above its top edge (the door's foot on the
    // ring, so it covers nothing inside what it points at), kept on screen.
    const x = Math.min(vw - DOOR_SIZE - 8, Math.max(8, r.right - DOOR_SIZE - 4));
    const y = Math.min(vh - DOOR_SIZE - 8, Math.max(8, r.top - DOOR_SIZE + 4));
    const next = { x: Math.round(x - restX), y: Math.round(y - restY) };
    if (next.x === was.x && next.y === was.y) return;
    atRef.current = next; setAt(next);
  }, []);
  const clearMarks = useCallback(() => {
    if (unwatch.current) { unwatch.current(); unwatch.current = null; }
    if (ring.current) { ring.current.removeAttribute('data-trent-ring'); ring.current = null; }
    atRef.current = null; setAt(null);
  }, []);
  const mark = useCallback((el) => {
    if (ring.current && ring.current !== el) ring.current.removeAttribute('data-trent-ring');
    ring.current = el;
    el.setAttribute('data-trent-ring', '');
    try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); } catch (e) { el.scrollIntoView(); }
    stand(el);
  }, [stand]);
  // What is ringed moves as its page or its sheet scrolls: the Door stays beside it.
  useEffect(() => {
    const follow = () => { if (ring.current) stand(ring.current); };
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    return () => { window.removeEventListener('scroll', follow, { capture: true }); window.removeEventListener('resize', follow); };
  }, [stand]);

  // ── Where the control floats: above the form's footer, or above the keyboard for its own field ──
  useEffect(() => {
    let frames = 0; let raf = 0;
    const fit = () => {
      const root = rootRef.current; if (!root) return;
      const vv = window.visualViewport;
      const typing = root.contains(document.activeElement) && document.activeElement && document.activeElement.matches('input');
      const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      let lift = null;
      if (typing && kb >= 120) lift = kb + 12;
      else if (hasScreen()) {
        const dock = [...document.querySelectorAll('[data-trent-dock]')].find((el) => el.getClientRects().length);
        if (dock) {
          const d = dock.getBoundingClientRect(); const mine = root.getBoundingClientRect();
          if (d.right > mine.left && d.left < mine.right && d.top < window.innerHeight) lift = Math.max(GAP, Math.round(window.innerHeight - d.top + GAP));
        }
      }
      if (lift == null) root.style.removeProperty('--tr-lift'); else root.style.setProperty('--tr-lift', `${lift}px`);
    };
    // A sheet rises and a keyboard opens over a few frames: follow for a moment, then rest.
    const settle = () => { frames = 45; if (!raf) raf = requestAnimationFrame(function tick() { fit(); frames -= 1; raf = frames > 0 ? requestAnimationFrame(tick) : 0; }); };
    const screens = () => { setOver(hasScreen()); settle(); };
    screens();
    const off = onScreens(screens);
    const vv = window.visualViewport;
    const now = () => { fit(); settle(); };
    window.addEventListener('resize', now);
    document.addEventListener('focusin', now); document.addEventListener('focusout', now);
    if (vv) { vv.addEventListener('resize', now); vv.addEventListener('scroll', now); }
    return () => {
      off(); cancelAnimationFrame(raf);
      window.removeEventListener('resize', now); document.removeEventListener('focusin', now); document.removeEventListener('focusout', now);
      if (vv) { vv.removeEventListener('resize', now); vv.removeEventListener('scroll', now); }
    };
  }, [host]);

  // The room the page leaves under its last card: the control, its gap, and its label while shown.
  useEffect(() => {
    const html = document.documentElement;
    html.style.setProperty('--trent-room', `${(mode === 'text' ? 54 : TALK_SIZE + (showLabel ? 18 : 0)) + GAP}px`);
    html.setAttribute('data-trent-room', '');
    return () => { html.style.removeProperty('--trent-room'); html.removeAttribute('data-trent-room'); };
  }, [mode, showLabel]);

  // ── Running what came back ──
  const openRoute = (route) => {
    if (route.startsWith('/dashboard') && onDashboard()) goView(route); else go(route, { back: route === '/dashboard' });
  };
  const runCalls = async (calls, stale) => {
    const out = { tap: null, shown: null, did: false };
    for (const raw of calls.slice(0, CALLS_MAX)) {
      if (stale()) break;
      // The page as it is now: the same rules the server applied to the screen it was sent.
      const c = checkCalls(snapshot(), [raw]).calls[0];
      if (!c) continue;
      if (c.tool === 'navigate') { openRoute(c.route); out.did = true; await wait(300); continue; }
      const el = elementOf(c.id);
      if (c.tool === 'fill') {
        const field = fieldOf(c.id);
        if (!field || typeof field.set !== 'function') continue;
        setState('working');
        if (el) mark(el);
        field.set(c.value);
        out.did = true; await wait(450); continue;
      }
      if (c.tool === 'press') {
        const action = actionOf(c.id);
        // checkCalls already turned a confirm action into needsTap; this is the last guard.
        if (!action || action.confirm || action.disabled || typeof action.run !== 'function') continue;
        setState('working');
        action.run();
        out.did = true; out.shown = null; await wait(350); continue;
      }
      if (!el) continue;
      mark(el);
      if (c.tool === 'needsTap') { out.tap = el; out.shown = null; } else { out.shown = el; out.tap = null; }
    }
    // The turn ends on what it pointed at last, whatever was filled after it.
    const last = out.tap || out.shown;
    if (last && last.isConnected && ring.current !== last) mark(last);
    return out;
  };

  const rest = (next) => { setState(next); if (next !== 'needsTap' && next !== 'pointing') clearMarks(); };
  const turn = async (text) => {
    const id = ++run.current; const stale = () => run.current !== id;
    clearTimeout(sayTimer.current);
    setState('thinking');
    let j = {};
    try {
      const r = await adapter.fetch('/api/trent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: text, screen: snapshot(), turns: turns.current }) });
      j = (await r.json().catch(() => ({}))) || {};
    } catch (e) { j = {}; }
    if (stale()) return;
    const reply = typeof j.reply === 'string' && j.reply.trim() ? j.reply.trim() : UNREACHED_LINE;
    turns.current = [...turns.current, { role: 'user', text }, { role: 'assistant', text: reply }].slice(-TURNS_KEPT);
    const did = await runCalls(Array.isArray(j.calls) ? j.calls : [], stale);
    if (stale()) return;
    setSaid(reply); setState('speaking');
    await speak(reply);
    if (stale()) return;
    if (did.tap && did.tap.isConnected) {
      // The realtor's own tap, and nothing else, runs it. Then done.
      const el = did.tap;
      const tapped = () => { if (run.current !== id) return; clearMarks(); setSaid(''); setState('done'); };
      el.addEventListener('click', tapped, { once: true });
      unwatch.current = () => el.removeEventListener('click', tapped);
      setState('needsTap');
      return;
    }
    if (did.shown && did.shown.isConnected) {
      // Pointing until the realtor goes to it, or a few seconds pass.
      const el = did.shown;
      const gone = () => { if (run.current !== id) return; clearMarks(); setState('idle'); };
      const timer = setTimeout(gone, 9000);
      el.addEventListener('pointerdown', gone, { once: true }); el.addEventListener('focusin', gone, { once: true });
      unwatch.current = () => { clearTimeout(timer); el.removeEventListener('pointerdown', gone); el.removeEventListener('focusin', gone); };
      setState('pointing');
    } else rest(did.did ? 'done' : 'idle');
    sayTimer.current = setTimeout(() => { if (run.current === id) setSaid(''); }, 9000);
  };

  // ── Hold to talk ──
  const startHold = () => {
    if (mode !== 'voice' || hold.current) return;
    const id = ++run.current;
    quiet(); ready(); clearMarks(); clearTimeout(sayTimer.current);
    setSaid(''); setState('listening'); setListening(true);
    let release; const stop = new Promise((r) => { release = r; });
    hold.current = { release };
    listen(null, stop).then((text) => {
      if (run.current !== id) return;
      setListening(false);
      if (!text) { setState('idle'); return; }
      turn(text);
    }, () => {
      // Missing, refused, or it did not start: the text field from here on.
      if (run.current !== id) return;
      hold.current = null;
      setListening(false); setState('idle'); setMode('text'); setSaid(TYPE_LINE);
    });
  };
  const endHold = () => {
    const h = hold.current; if (!h) return;
    hold.current = null; h.release();
    setHolds((n) => { const next = Math.min(HOLDS_SHOWN, n + 1); try { window.localStorage.setItem(HOLDS_KEY, String(next)); } catch (e) { /* the label shows again next time */ } return next; });
  };
  const sendText = (text) => { quiet(); ready(); clearMarks(); setSaid(''); turn(text); };

  // The Right Option key held is the talk control held. A repeat is ignored; losing the window ends it.
  const keys = useRef({});
  keys.current = { startHold, endHold };
  useEffect(() => {
    const down = (e) => { if (e.code === 'AltRight' && !e.repeat) keys.current.startHold(); };
    const up = (e) => { if (e.code === 'AltRight') keys.current.endHold(); };
    const away = () => keys.current.endHold();
    const hidden = () => { if (document.hidden) keys.current.endHold(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', away); document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', away); document.removeEventListener('visibilitychange', hidden); };
  }, []);
  useEffect(() => () => { run.current += 1; quiet(); clearTimeout(sayTimer.current); if (unwatch.current) unwatch.current(); if (ring.current) ring.current.removeAttribute('data-trent-ring'); }, []);

  const body = (
    <div ref={rootRef} className={`tr${tabbed ? ' tr-tabbed' : ''}`} data-trent-root="" data-float={host ? 'body' : 'in-place'} data-over={over ? '' : undefined} data-mode={mode} data-state={state}>
      {said ? <p className="tr-said" role="status" aria-live="polite" data-trent-said="">{said}</p> : <span className="tr-sr" role="status" aria-live="polite" />}
      <div className="tr-row">
        <span ref={doorRef} className="tr-door" data-trent-at={at ? '' : undefined} style={{ transform: at ? `translate(${at.x}px, ${at.y}px)` : 'none' }}><TrentDoor state={state} /></span>
        <TrentTalk mode={mode} name={name} listening={listening} showLabel={showLabel} onDown={startHold} onUp={endHold} onText={sendText} />
      </div>
      <style jsx>{`
        .tr { --tr-base: calc(${GAP}px + var(--safe-bottom)); position: fixed; z-index: 80; right: ${TAB_INSET}px; bottom: var(--tr-lift, var(--tr-base)); display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
        .tr-tabbed { --tr-base: calc(${TAB_INSET + TAB_H + GAP}px + var(--safe-bottom)); }
        /* Over the listing form's sheet (components/Sheet.js, 1000) while that form is the screen on view. */
        .tr[data-over] { z-index: 1100; }
        .tr-row { display: flex; align-items: flex-start; gap: 6px; }
        .tr-row > :global(*), .tr-said { pointer-events: auto; }
        .tr-door { display: block; width: ${DOOR_SIZE}px; height: ${DOOR_SIZE}px; margin-top: ${(TALK_SIZE - DOOR_SIZE) / 2}px; pointer-events: none !important; }
        .tr-said { max-width: min(288px, calc(100vw - 32px)); margin: 0; padding: 10px 14px; border-radius: 16px; background: ${C.card}; border: 1px solid ${C.rule}; box-shadow: 0 6px 20px rgba(var(--c-shadow-rgb), 0.12); color: ${C.ink}; font-size: 14px; line-height: 1.4; text-wrap: balance; }
        .tr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        /* The keyboard is up for a field of the page: out of its way with the tab bar. Its own field stays. */
        :global(html[data-keyboard]) .tr:not(:focus-within) { visibility: hidden; }
        @media (max-width: 344.98px) { .tr { right: 12px; } }
        @media (min-width: 1024px) { .tr, .tr-tabbed { --tr-base: 32px; right: 32px; } }
        @media ${MOTION_QUERY} {
          .tr-door { transition: transform 260ms ease; }
        }
        /* The ring around what Trent points at or fills: ink, on the element itself. */
        :global([data-trent-ring]) { outline: 2px solid ${C.ink}; outline-offset: 3px; }
        /* A picture of its own in a view transition, as the tab bar is: it holds still while the page moves. */
        .tr[data-float='body'] { view-transition-name: rl-trent; }
        :global(html[data-nav='push']::view-transition-old(rl-trent)), :global(html[data-nav='push']::view-transition-new(rl-trent)),
        :global(html[data-nav='back']::view-transition-old(rl-trent)), :global(html[data-nav='back']::view-transition-new(rl-trent)) { animation-duration: ${NATIVE.push}ms; }
        :global(html[data-nav='fade']::view-transition-old(rl-trent)), :global(html[data-nav='fade']::view-transition-new(rl-trent)) { animation-duration: ${NATIVE.fade}ms; }
      `}</style>
    </div>
  );
  return host ? createPortal(body, host) : body;
}
