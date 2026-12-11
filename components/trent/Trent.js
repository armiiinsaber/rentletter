// components/trent/Trent.js
// Trent in the realtor's shell (components/dashboard/DashShell.js mounts it): the Door
// (TrentDoor.js) docked just left of the talk control (TrentTalk.js), a small bubble of what it
// said above them, and the turn itself. Drawn only where Trent is on (useTrentOn.js, lib/trent/access.js).
//
// WHERE IT FLOATS. On the body, outside the page, through components/FloatLayer.js as the tab bar
// is, so nothing that moves the page carries it. Bottom right of the screen.
//   · Under 1024px on a main place: above the tab bar by the bar's own inset (16px), above the home
//     indicator; right edge 16px (12 under 345, as the bar). On a screen with no tab bar: 16px above
//     the home indicator. From 1024px: 32px from the window's bottom right corner.
//   · While the listing form is on view (a sheet over the tab bar), above that sheet and just above
//     the form's own footer (data-trent-dock), wherever the footer runs under it.
//   · While the keyboard is up it steps away with the tab bar (html[data-keyboard],
//     components/nav/keyboard.js), unless it is Trent's own text field that has it: then the
//     field sits just above the keyboard.
//   · The page leaves room for it under its last card (--trent-room, read by DashShell).
// Below any other sheet (z 80 to a sheet's 1000), so it never covers a sheet's own buttons.
//
// A TURN. Hold the talk control, or the Right Option key (event.code AltRight: a browser cannot
// see the Fn key); let go to end. Key repeat is ignored and a window that loses the focus ends
// the turn without a word. What was said is heard by lib/trent/speech.js listen: our server first
// (a recording, sent to /api/trent/transcribe), then the browser's own recognition, then the text
// field in the control's place, so the realtor can always reach Trent. The words go to /api/trent
// with the screen as its page registered it (lib/trent/registry.js) and the last six turns, kept
// in this page's memory alone. What comes back is run here, each call checked again against the
// page as it is at that moment (lib/trent/rules.js checkCalls, the server's own checks):
//   highlight  the element is scrolled into view, ringed in ink, and Trent moves beside it
//   fill       through the field's registered setter, never the DOM; Trent works beside the field
//   press      the action's own handler; a confirm action is never run: it is ringed, Trent says
//              what it does and waits for the realtor's own tap (needsTap)
//   navigate   a client side route change, to the listed dashboard routes only
// A press that opens another registered screen (New listing, from the dashboard) is followed by
// one more ask with that screen, so the same request carries on in the form. Then Trent says the
// reply, and ends on needsTap, pointing, done (then idle) or idle. A step that leaves this page
// (a route, a listing opened) is said first and run after, so it is never left unsaid.
//
// NEVER SILENT. Every reply is cut to one or two sentences and 25 words (shortReply), shown in the
// bubble and said aloud; where no voice can say it the words are still on screen. Every failure has
// a line of its own, shown and said (lib/trent/rules.js FAILED, lib/trent/limit.js LIMIT_LINE): the
// microphone refused, nothing heard, no connection, too many in a minute, and anything else.
//
// THE BUBBLE sits above the talk control, 300px wide at most. It never lies over what Trent is
// pointing at, nor over Trent standing beside it: where it would, it goes to the top of the screen
// instead. A tap puts it away, and it fades BUBBLE_MS after Trent stops speaking.
//
// A SCREEN READER reaches the talk control while the listing form is open: the form's sheet is a
// modal, which hides everything outside it, so a button named for Trent is drawn inside the form
// in that sheet, out of sight, with what Trent said beside it. The form's own Tab order takes it in. Pressing it starts listening and pressing
// it again ends, since a screen reader cannot hold.
// The microphone is asked for by the browser at the first hold, never at load.
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C } from '../theme';
import { useFloating, FloatInPlace } from '../FloatLayer';
import { useAdapter } from '../../lib/dashboardAdapter';
import { MOTION_QUERY, NATIVE } from '../../lib/motion';
import { go, goView, routeOf } from '../nav/routes';
import { TAB_H, TAB_INSET } from '../dashboard/MainNav';
import { snapshot, fieldOf, actionOf, elementOf, onScreens, hasScreen, overPage, screenMark } from '../../lib/trent/registry';
import { checkCalls, nameOf, shortReply, FAILED, CALLS_MAX, TURNS_KEPT } from '../../lib/trent/rules';
import { LIMIT_LINE } from '../../lib/trent/limit';
import { listen, speak, quiet, ready } from '../../lib/trent/speech';
import TrentDoor from './TrentDoor';
import TrentTalk, { TALK_SIZE } from './TrentTalk';
import { useTrentOn } from './useTrentOn';

export const DOOR_SIZE = 52;
export const TYPE_LINE = FAILED.type;
export const UNREACHED_LINE = FAILED.other;
export const HOLDS_KEY = 'rl-trent-holds';
export const HOLDS_SHOWN = 3;
// How long the bubble stays once Trent has stopped speaking, and how long the eyes stay on the finger.
export const BUBBLE_MS = 4000;
export const GLANCE_MS = 700;
// How long a press that opens another screen is given to show it.
export const OPEN_WAIT = 1500;
export const SR_LABEL = (name) => `Talk to ${name}`;
// The gap between the control and what is under it: the tab bar's own inset.
const GAP = TAB_INSET;
const FADE_MS = 240;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const onDashboard = () => { const r = routeOf(window.location.pathname + window.location.search); return !!r && r.kind === 'dashboard'; };
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
// Where the Door stands beside an element: at its right end, its foot on the top edge, on screen.
const doorSpot = (r) => ({
  x: Math.min(window.innerWidth - DOOR_SIZE - 8, Math.max(8, r.right - DOOR_SIZE - 4)),
  y: Math.min(window.innerHeight - DOOR_SIZE - 8, Math.max(8, r.top - DOOR_SIZE + 4)),
});
const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
// The way from one point to another, each part from -1 to 1.
const toward = (fromX, fromY, toX, toY) => { const dx = toX - fromX; const dy = toY - fromY; const d = Math.hypot(dx, dy); return d < 1 ? null : { x: dx / d, y: dy / d }; };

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
  const [leaving, setLeaving] = useState(false);
  const [side, setSide] = useState('bottom');
  const [mode, setMode] = useState('voice');
  const [listening, setListening] = useState(false);
  const [holds, setHolds] = useState(HOLDS_SHOWN);
  const [over, setOver] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [srFocus, setSrFocus] = useState(false);
  const [at, setAt] = useState(null); // where the Door stands while it points: { x, y } from its dock
  const [look, setLook] = useState(null); // the way its eyes turn
  const [nod, setNod] = useState(0);
  const rootRef = useRef(null); const doorRef = useRef(null); const bubbleRef = useRef(null);
  const turns = useRef([]); const run = useRef(0); const hold = useRef(null);
  const ring = useRef(null); const atRef = useRef(null); const unwatch = useRef(null);
  const sayTimer = useRef(0); const fadeTimer = useRef(0); const glanceTimer = useRef(0);

  useEffect(() => { try { setHolds(Math.max(0, Number(window.localStorage.getItem(HOLDS_KEY)) || 0)); } catch (e) { setHolds(0); } }, []);
  const showLabel = mode === 'voice' && holds < HOLDS_SHOWN;
  const transcribe = (payload) => adapter.fetch('/api/trent/transcribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const synthesize = (text) => adapter.fetch('/api/trent/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });

  // ── The bubble: where it sits, and when it goes ──
  const place = useCallback(() => {
    const b = bubbleRef.current; const root = rootRef.current;
    const target = ring.current && ring.current.isConnected ? ring.current : null;
    if (!b || !root || !target) { setSide('bottom'); return; }
    // The top of the screen, under the phone's top bar where one is fixed there and no sheet covers it.
    const bar = overPage() ? null : document.querySelector('[data-shell-bar]');
    const barBottom = bar && getComputedStyle(bar).position === 'fixed' ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
    root.style.setProperty('--tr-top', `${Math.round(barBottom)}px`);
    // Both places measured as the browser lays them out, before anything is painted.
    const box = (where) => { b.setAttribute('data-side', where); const q = b.getBoundingClientRect(); return { left: q.left, top: q.top, right: q.right, bottom: q.bottom }; };
    const shown = b.getAttribute('data-side') || 'bottom';
    const low = box('bottom'); const high = box('top');
    b.setAttribute('data-side', shown);
    const r = target.getBoundingClientRect(); const spot = doorSpot(r);
    // What it must not lie over: the ringed element with its ring, and Trent standing beside it.
    const keep = [{ left: r.left - 5, top: r.top - 5, right: r.right + 5, bottom: r.bottom + 5 }, { left: spot.x, top: spot.y, right: spot.x + DOOR_SIZE, bottom: spot.y + DOOR_SIZE }];
    const cover = (q) => keep.reduce((sum, k) => sum + overlap(q, k), 0);
    const atLow = cover(low); const atHigh = cover(high);
    setSide(atLow === 0 ? 'bottom' : atHigh < atLow ? 'top' : 'bottom');
  }, []);
  const hush = useCallback(() => { clearTimeout(sayTimer.current); clearTimeout(fadeTimer.current); setLeaving(false); setSaid(''); }, []);
  const show = useCallback((line) => { clearTimeout(sayTimer.current); clearTimeout(fadeTimer.current); setLeaving(false); setSaid(line); }, []);
  // The bubble fades once Trent has been quiet for BUBBLE_MS, and is then taken away.
  const fadeLater = useCallback((id) => {
    clearTimeout(sayTimer.current); clearTimeout(fadeTimer.current);
    sayTimer.current = setTimeout(() => {
      if (run.current !== id) return;
      setLeaving(true);
      fadeTimer.current = setTimeout(() => { if (run.current === id) { setLeaving(false); setSaid(''); } }, FADE_MS + 20);
    }, BUBBLE_MS);
  }, []);

  // ── The ring, and the Door beside what it points at ──
  const stand = useCallback((el) => {
    const door = doorRef.current; const root = rootRef.current; if (!door || !root || !el || !el.isConnected) return;
    const r = el.getBoundingClientRect(); const base = root.getBoundingClientRect();
    const was = atRef.current || { x: 0, y: 0 };
    // Where the Door rests, read from the layout (its offset in the fixed root), never from where a
    // transition has it at this moment.
    const restX = base.left + door.offsetLeft; const restY = base.top + door.offsetTop;
    // At the right end of the element, standing just above its top edge (the door's foot on the
    // ring, so it covers nothing inside what it points at), kept on screen.
    const { x, y } = doorSpot(r);
    // Its eyes turn to the middle of what it points at.
    clearTimeout(glanceTimer.current);
    setLook(toward(x + DOOR_SIZE / 2, y + DOOR_SIZE / 2, r.left + r.width / 2, r.top + r.height / 2));
    const next = { x: Math.round(x - restX), y: Math.round(y - restY) };
    if (next.x === was.x && next.y === was.y) return;
    atRef.current = next; setAt(next);
  }, []);
  const clearMarks = useCallback(() => {
    if (unwatch.current) { unwatch.current(); unwatch.current = null; }
    if (ring.current) { ring.current.removeAttribute('data-trent-ring'); ring.current = null; }
    atRef.current = null; setAt(null); setLook(null);
  }, []);
  const mark = useCallback((el) => {
    if (ring.current && ring.current !== el) ring.current.removeAttribute('data-trent-ring');
    ring.current = el;
    el.setAttribute('data-trent-ring', '');
    try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); } catch (e) { el.scrollIntoView(); }
    stand(el);
  }, [stand]);
  // What is ringed moves as its page or its sheet scrolls: the Door stays beside it, and the bubble clear of it.
  useEffect(() => {
    const follow = () => { if (ring.current) { stand(ring.current); place(); } };
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    return () => { window.removeEventListener('scroll', follow, { capture: true }); window.removeEventListener('resize', follow); };
  }, [stand, place]);
  useIsoLayoutEffect(() => { place(); }, [said, at, state, over, place]);

  // ── Where the control floats: above the form's footer, or above the keyboard for its own field ──
  useEffect(() => {
    let frames = 0; let raf = 0;
    const fit = () => {
      const root = rootRef.current; if (!root) return;
      const vv = window.visualViewport;
      const typing = root.contains(document.activeElement) && document.activeElement && document.activeElement.matches('input');
      const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      let lift = null;
      const dock = hasScreen() ? [...document.querySelectorAll('[data-trent-dock]')].find((el) => el.getClientRects().length) : null;
      // The form's sheet, where it is a modal: a screen reader's own talk button is drawn inside it,
      // in the form itself, whose own Tab order then takes it in. Looked for here, over the frames
      // in which the sheet arrives, since the form registers its screen before its sheet is on the page.
      const modal = overPage() && dock ? dock.closest('[aria-modal="true"]') : null;
      setDialog(modal ? dock.closest('[data-listing-form]') || modal : null);
      if (typing && kb >= 120) lift = kb + 12;
      else if (hasScreen()) {
        if (dock) {
          const d = dock.getBoundingClientRect(); const mine = root.getBoundingClientRect();
          if (d.right > mine.left && d.left < mine.right && d.top < window.innerHeight) lift = Math.max(GAP, Math.round(window.innerHeight - d.top + GAP));
        }
      }
      if (lift == null) root.style.removeProperty('--tr-lift'); else root.style.setProperty('--tr-lift', `${lift}px`);
    };
    // A sheet rises and a keyboard opens over a few frames: follow for a moment, then rest.
    const settle = () => { frames = 45; if (!raf) raf = requestAnimationFrame(function tick() { fit(); frames -= 1; raf = frames > 0 ? requestAnimationFrame(tick) : 0; }); };
    const screens = () => {
      // A screen that lies over the page (the listing form): above its sheet.
      setOver(overPage());
      settle();
    };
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
  // Does any step of the answer take the realtor off this page? Then it is said before it is run.
  const leavesPage = (calls) => checkCalls(snapshot(), calls.slice(0, CALLS_MAX)).calls.some((c) => (c.tool === 'navigate' && !(c.route.startsWith('/dashboard') && onDashboard())) || (c.tool === 'press' && (actionOf(c.id) || {}).leaves === true));
  const runCalls = async (calls, stale) => {
    const out = { tap: null, shown: null, did: false, opened: false };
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
        const before = screenMark();
        action.run();
        out.did = true; out.shown = null;
        if (action.opens === true) {
          // Another screen is on its way: wait until it has registered, then stop here. The rest
          // of the request is asked again with that screen.
          const until = Date.now() + OPEN_WAIT;
          while (screenMark() === before && Date.now() < until && !stale()) await wait(50);
          if (screenMark() !== before) { out.opened = true; await wait(350); break; }
        }
        await wait(350); continue;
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
  // One line, shown and said, then idle: what Trent says when a turn could not be heard or answered.
  const tell = async (line, id) => {
    clearMarks();
    show(line); setState('speaking');
    await speak(line, { synthesize });
    if (run.current !== id) return;
    setState('idle'); fadeLater(id);
  };
  // -> { reply, calls, ok }: what the route answered, or the line for why it did not.
  const ask = async (text, history, carried) => {
    let r;
    try { r = await adapter.fetch('/api/trent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: text, screen: snapshot(), turns: history, ...(carried ? { carried: true } : {}) }) }); }
    catch (e) { return { reply: FAILED.offline, calls: [], ok: false }; }
    const j = (await r.json().catch(() => ({}))) || {};
    if (r.status === 429) return { reply: typeof j.reply === 'string' && j.reply.trim() ? j.reply.trim() : LIMIT_LINE, calls: [], ok: false };
    const words = typeof j.reply === 'string' ? shortReply(j.reply) : '';
    return { reply: words || FAILED.other, calls: words && Array.isArray(j.calls) ? j.calls : [], ok: r.ok && !!words };
  };
  const turn = async (text) => {
    const id = ++run.current; const stale = () => run.current !== id;
    clearTimeout(sayTimer.current); clearTimeout(fadeTimer.current);
    setState('thinking');
    // Understood: a small nod before the answer.
    setNod((n) => n + 1);
    let reply = ''; let did = { tap: null, shown: null, did: false, opened: false }; let spoke = false;
    let history = turns.current;
    for (let leg = 0; leg < 2; leg++) {
      const a = await ask(text, history, leg === 1);
      if (stale()) return;
      // The second ask failed: what the first one said stands.
      if (leg === 1 && !a.ok) break;
      reply = a.reply;
      // A step that leaves this page: said first, run after.
      if (a.calls.length && leavesPage(a.calls)) { show(reply); setState('speaking'); await speak(reply, { synthesize }); if (stale()) return; spoke = true; }
      const now = await runCalls(a.calls, stale);
      if (stale()) return;
      did = { tap: now.tap, shown: now.shown, did: did.did || now.did, opened: now.opened };
      if (leg === 0 && now.opened && hasScreen()) {
        history = [...history, { role: 'user', text }, { role: 'assistant', text: reply }].slice(-TURNS_KEPT);
        setState('thinking');
        continue;
      }
      break;
    }
    turns.current = [...turns.current, { role: 'user', text }, { role: 'assistant', text: reply }].slice(-TURNS_KEPT);
    if (!spoke) { show(reply); setState('speaking'); await speak(reply, { synthesize }); if (stale()) return; }
    if (did.tap && did.tap.isConnected) {
      // The realtor's own tap, and nothing else, runs it. Then done.
      const el = did.tap;
      const tapped = () => { if (run.current !== id) return; clearMarks(); hush(); setState('done'); };
      el.addEventListener('click', tapped, { once: true });
      unwatch.current = () => el.removeEventListener('click', tapped);
      setState('needsTap');
      fadeLater(id);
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
    fadeLater(id);
  };

  // ── Hold to talk ──
  const startHold = (e) => {
    if (mode !== 'voice' || hold.current) return;
    const id = ++run.current;
    // Inside the press itself: what was being said stops, and the voice is woken for the reply.
    quiet(); ready(); clearMarks(); hush();
    // A glance at the finger.
    const door = doorRef.current;
    if (door && e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX || e.clientY)) {
      const d = door.getBoundingClientRect();
      setLook(toward(d.left + d.width / 2, d.top + d.height / 2, e.clientX, e.clientY));
      clearTimeout(glanceTimer.current);
      glanceTimer.current = setTimeout(() => { if (!ring.current) setLook(null); }, GLANCE_MS);
    }
    setState('listening'); setListening(true);
    let release; const stop = new Promise((r) => { release = r; });
    hold.current = { release, id };
    listen(null, stop, { transcribe }).then((text) => {
      if (run.current !== id) return;
      hold.current = null; setListening(false);
      if (!text) { tell(FAILED.nothing, id); return; }
      turn(text);
    }, (err) => {
      if (run.current !== id) return;
      hold.current = null; setListening(false);
      const why = err && err.code;
      if (why === 'offline') { tell(FAILED.offline, id); return; }
      if (why === 'limited') { tell(LIMIT_LINE, id); return; }
      // Our server could not hear it: the next hold uses the browser's own ears.
      if (why === 'server') { tell(FAILED.other, id); return; }
      // The microphone refused, or no way to hear at all: the text field from here on.
      setMode('text');
      tell(why === 'denied' ? FAILED.mic : FAILED.type, id);
    });
  };
  const endHold = () => {
    const h = hold.current; if (!h || h.released) return;
    h.released = true; h.release();
    // The release is the tap an iPhone counts: the voice is woken here too.
    ready();
    if (run.current === h.id) { setListening(false); setState('thinking'); }
    setHolds((n) => { const next = Math.min(HOLDS_SHOWN, n + 1); try { window.localStorage.setItem(HOLDS_KEY, String(next)); } catch (e) { /* the label shows again next time */ } return next; });
  };
  // The window was lost while the control was held: the turn ends without a word.
  const dropHold = () => {
    const h = hold.current; if (!h || h.released) return;
    hold.current = null; run.current += 1;
    h.released = true; h.release();
    setListening(false); setState('idle');
  };
  const sendText = (text) => { quiet(); ready(); clearMarks(); hush(); turn(text); };

  // The Right Option key held is the talk control held. A repeat is ignored; losing the window ends it.
  const keys = useRef({});
  keys.current = { startHold, endHold, dropHold };
  useEffect(() => {
    const down = (e) => { if (e.code === 'AltRight' && !e.repeat) keys.current.startHold(); };
    const up = (e) => { if (e.code === 'AltRight') keys.current.endHold(); };
    const away = () => keys.current.dropHold();
    const hidden = () => { if (document.hidden) keys.current.dropHold(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', away); document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', away); document.removeEventListener('visibilitychange', hidden); };
  }, []);
  useEffect(() => () => {
    run.current += 1; quiet();
    const h = hold.current; if (h && !h.released) { h.released = true; h.release(); }
    clearTimeout(sayTimer.current); clearTimeout(fadeTimer.current); clearTimeout(glanceTimer.current);
    if (unwatch.current) unwatch.current(); if (ring.current) ring.current.removeAttribute('data-trent-ring');
  }, []);

  // For a screen reader, inside the form's sheet: press to start, press again to end.
  const srPress = () => { if (hold.current && !hold.current.released) endHold(); else startHold(); };
  const srTab = (e) => {
    if (e.key !== 'Tab' || !dialog) return;
    const all = [...dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');
    const i = all.indexOf(e.currentTarget); if (i < 0 || all.length < 2) return;
    e.preventDefault();
    all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus();
  };
  const hidden = { position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, border: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' };

  const body = (
    <div ref={rootRef} className={`tr${tabbed ? ' tr-tabbed' : ''}`} data-trent-root="" data-float={host ? 'body' : 'in-place'} data-over={over ? '' : undefined} data-mode={mode} data-state={state} data-sr-focus={srFocus ? '' : undefined}>
      {said ? <p ref={bubbleRef} className="tr-said" role="status" aria-live="polite" data-trent-said="" data-side={side} data-leaving={leaving ? '' : undefined} onClick={hush}>{said}</p> : <span className="tr-sr" role="status" aria-live="polite" />}
      <div className="tr-row" data-trent-row="">
        <span ref={doorRef} className="tr-door" data-trent-at={at ? '' : undefined} style={{ transform: at ? `translate(${at.x}px, ${at.y}px)` : 'none' }}><TrentDoor state={state} look={look} nod={nod} /></span>
        <TrentTalk mode={mode} name={name} listening={listening} showLabel={showLabel} onDown={startHold} onUp={endHold} onText={sendText} onWake={ready} />
      </div>
      {dialog && mode === 'voice' ? createPortal(
        <span data-trent-sr="" style={hidden}>
          <button type="button" aria-label={SR_LABEL(name)} aria-pressed={listening ? 'true' : 'false'} onClick={srPress} onKeyDown={srTab} onFocus={() => setSrFocus(true)} onBlur={() => setSrFocus(false)} data-trent-talk-sr="" />
          <span role="status" aria-live="polite">{said}</span>
        </span>, dialog) : null}
      <style jsx>{`
        .tr { --tr-base: calc(${GAP}px + var(--safe-bottom)); position: fixed; z-index: 80; right: ${TAB_INSET}px; bottom: var(--tr-lift, var(--tr-base)); display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
        .tr-tabbed { --tr-base: calc(${TAB_INSET + TAB_H + GAP}px + var(--safe-bottom)); }
        /* Over the listing form's sheet (components/Sheet.js, 1000) while that form is the screen on view. */
        .tr[data-over] { z-index: 1100; }
        .tr-row { display: flex; align-items: flex-start; gap: 6px; }
        .tr-row > :global(*), .tr-said { pointer-events: auto; }
        .tr-door { display: block; width: ${DOOR_SIZE}px; height: ${DOOR_SIZE}px; margin-top: ${(TALK_SIZE - DOOR_SIZE) / 2}px; pointer-events: none !important; }
        .tr-said { max-width: min(300px, calc(100vw - 32px)); margin: 0; padding: 10px 14px; border-radius: 16px; background: ${C.card}; border: 1px solid ${C.rule}; box-shadow: 0 6px 20px rgba(var(--c-shadow-rgb), 0.12); color: ${C.ink}; font-size: 14px; line-height: 1.4; text-wrap: balance; cursor: pointer; -webkit-tap-highlight-color: transparent; }
        /* Where it would lie over what Trent points at: at the top of the screen instead, under the top bar. */
        .tr-said[data-side='top'] { position: fixed; right: ${TAB_INSET}px; top: calc(max(var(--safe-top), var(--tr-top, 0px)) + 12px); }
        .tr-said[data-leaving] { opacity: 0; }
        .tr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        /* A screen reader's focus is on the button inside the sheet: the control it stands for shows it. */
        .tr[data-sr-focus] :global([data-trent-talk]) { box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
        /* The keyboard is up for a field of the page: out of its way with the tab bar. Its own field stays. */
        :global(html[data-keyboard]) .tr:not(:focus-within) { visibility: hidden; }
        @media (max-width: 344.98px) { .tr, .tr-said[data-side='top'] { right: 12px; } }
        @media (min-width: 1024px) { .tr, .tr-tabbed { --tr-base: 32px; right: 32px; } .tr-said[data-side='top'] { right: 32px; } }
        @media ${MOTION_QUERY} {
          .tr-door { transition: transform 260ms ease; }
          .tr-said { transition: opacity 240ms ease; }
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
