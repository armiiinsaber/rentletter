// components/trent/TrentDoor.js
// Trent is the Door: the upright bar beside the R of the wordmark, drawn as a character. One
// inline SVG (viewBox 0 0 120 120). The door is a rounded bar in ink (x 38, y 14, 44 by 92,
// corners 10) with two round eyes near y 50 and a small knob at x 74, y 68, both in paper, so
// they read in dark too, where ink is light. Eyes only, no mouth.
//   idle       closed; a blink now and then
//   listening  the door narrows to 28 and the opening behind it is red; the eyes a little larger
//   thinking   the eyes look up; the knob pulses
//   speaking   the door at 34 over a paper opening; the eyes are small upward arcs; two sound
//              arcs to its right; a gentle swing while it speaks
//   pointing   the whole door leans 9 degrees toward what it points at; the eyes shift that way
//   working    the door at 26 over a paper opening where three short lines fill in; the eyes
//              look down
//   needsTap   closed; the eyes larger; the knob grown, with a ring
//   done       closed; the eyes are arcs; a small tick where the knob was; idle 1.5 seconds later
// Three props: state; look, the way its eyes turn ({ x, y }, each from -1 to 1: toward the field
// it points at, or for a moment toward the finger that pressed the talk control); and nod, a
// count that goes up each time it has understood what was said.
// THE SMALL MOMENTS, all with motion alone (under reduced motion none of them happens, no timer
// runs, and the eyes keep the fixed places of each state):
//   a nod      two small dips, as the count goes up, before it answers
//   the eyes   follow look while it points, works or waits for a tap, and glance at the finger
//   a blink    while idle, at a time of its own each time (BLINK_MIN to BLINK_MAX apart), now and
//              then two in a row, so it never beats like a clock
//   around     after LOOK_AFTER of nothing (no state change, no touch, no key) the eyes look
//              left, then right, then ahead, once
//   sleepy     after SLEEP_AFTER of nothing the eyes are half closed and the blinking stops; the
//              next touch or key wakes it with a tiny start
//   a hop      once, as done is reached
// COLOUR: red is the listening opening alone. Everything else is ink and paper; the ring is ink.
// MOTION: transform and opacity only, 240ms between states, all of it inside the reduced motion
// query: under reduced motion a state is drawn at once and nothing blinks, pulses, swings or fills.
// The door narrows by its scale from the hinge side (its left edge), never by its width.
import { useEffect, useRef, useState } from 'react';
import { C } from '../theme';
import { MOTION_QUERY } from '../../lib/motion';

export const TRENT_STATES = Object.freeze(['idle', 'listening', 'thinking', 'speaking', 'pointing', 'working', 'needsTap', 'done']);
export const DONE_MS = 1500;
export const BLINK_MIN = 2400; export const BLINK_MAX = 6400;
export const LOOK_AFTER = 20000; export const SLEEP_AFTER = 120000;
export const AROUND_MS = 1800; export const NOD_MS = 520; export const WAKE_MS = 420;
const FULL = 44;
const WIDTH = { listening: 28, speaking: 34, working: 26 };
// Where the eyes and the knob sit across the door: they keep their place on it as it narrows.
const EYE_L = 0.3; const EYE_R = 0.7; const KNOB = (74 - 38) / FULL;
// How far the eyes turn toward what they look at, in the drawing's own units.
const LOOK_X = 3.2; const LOOK_Y = 2.6;
const FOLLOWS = ['pointing', 'working', 'needsTap', 'listening'];
const t = (x, y, s = 1) => `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px) scale(${s})`;
const within = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

export default function TrentDoor({ state = 'idle', look = null, nod = 0 }) {
  const asked = TRENT_STATES.includes(state) ? state : 'idle';
  // Done gives way to idle on its own.
  const [over, setOver] = useState(false);
  useEffect(() => {
    setOver(false);
    if (asked !== 'done') return undefined;
    const timer = setTimeout(() => setOver(true), DONE_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  const s = asked === 'done' && over ? 'idle' : asked;

  // Motion is asked for (the reduced motion setting is off): only then does a timer run here.
  const [moves, setMoves] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const q = window.matchMedia(MOTION_QUERY);
    const read = () => setMoves(q.matches);
    read();
    if (typeof q.addEventListener === 'function') { q.addEventListener('change', read); return () => q.removeEventListener('change', read); }
    return undefined;
  }, []);

  // The nod: as the count goes up.
  const [nodding, setNodding] = useState(false);
  const nodded = useRef(nod);
  useEffect(() => {
    if (nod === nodded.current) return undefined;
    nodded.current = nod;
    if (!moves) return undefined;
    setNodding(true);
    const timer = setTimeout(() => setNodding(false), NOD_MS);
    return () => { clearTimeout(timer); setNodding(false); };
  }, [nod, moves]);

  // Idle for a while: a look around once, then sleepy; a touch or a key starts the count again.
  const [mood, setMood] = useState('awake'); // awake | around | sleepy | waking
  const moodRef = useRef('awake');
  moodRef.current = mood;
  useEffect(() => {
    if (!moves || s !== 'idle') { setMood('awake'); return undefined; }
    let lookTimer = 0; let backTimer = 0; let sleepTimer = 0; let wakeTimer = 0;
    const count = () => {
      clearTimeout(lookTimer); clearTimeout(backTimer); clearTimeout(sleepTimer);
      lookTimer = setTimeout(() => { setMood('around'); backTimer = setTimeout(() => setMood((m) => (m === 'around' ? 'awake' : m)), AROUND_MS); }, LOOK_AFTER);
      sleepTimer = setTimeout(() => setMood('sleepy'), SLEEP_AFTER);
    };
    const stir = () => {
      if (moodRef.current === 'sleepy') { setMood('waking'); clearTimeout(wakeTimer); wakeTimer = setTimeout(() => setMood((m) => (m === 'waking' ? 'awake' : m)), WAKE_MS); }
      else if (moodRef.current === 'around') setMood('awake');
      count();
    };
    count();
    window.addEventListener('pointerdown', stir, { capture: true, passive: true });
    window.addEventListener('keydown', stir, { capture: true, passive: true });
    return () => {
      clearTimeout(lookTimer); clearTimeout(backTimer); clearTimeout(sleepTimer); clearTimeout(wakeTimer);
      window.removeEventListener('pointerdown', stir, { capture: true }); window.removeEventListener('keydown', stir, { capture: true });
    };
  }, [moves, s]);

  // The blink: while idle and awake, at a time of its own each time, now and then twice.
  const [blink, setBlink] = useState(0);
  useEffect(() => {
    if (!moves || s !== 'idle' || mood !== 'awake') { setBlink(0); return undefined; }
    let timer = 0; let off = 0;
    const next = () => {
      timer = setTimeout(() => {
        const twice = Math.random() < 0.2;
        setBlink(twice ? 2 : 1);
        off = setTimeout(() => { setBlink(0); next(); }, twice ? 460 : 260);
      }, BLINK_MIN + Math.random() * (BLINK_MAX - BLINK_MIN));
    };
    next();
    return () => { clearTimeout(timer); clearTimeout(off); };
  }, [moves, s, mood]);

  const w = WIDTH[s] || FULL; const by = w - FULL;
  // Where the eyes rest in each state, and, with motion, toward what they look at.
  const follows = moves && look && FOLLOWS.includes(s);
  const eyeY = follows ? within(look.y) * LOOK_Y : s === 'thinking' ? -4 : s === 'working' ? 4 : s === 'pointing' ? 1.5 : 0;
  const eyeX = follows ? within(look.x) * LOOK_X : s === 'pointing' ? -3 : 0;
  const eyeS = s === 'listening' ? 1.25 : s === 'needsTap' ? 1.35 : mood === 'waking' ? 1.2 : 1;
  const lid = mood === 'sleepy' ? 0.42 : 1;
  const arcs = s === 'speaking' || s === 'done';
  const hop = moves && asked === 'done' && !over;
  const on = (yes) => ({ opacity: yes ? 1 : 0 });
  return (
    <svg className="td" viewBox="0 0 120 120" width="100%" height="100%" aria-hidden="true" focusable="false" data-trent-door="" data-state={s}
      data-mood={mood} data-blink={blink || undefined} data-nod={nodding ? '' : undefined} data-hop={hop ? '' : undefined} data-look={follows ? `${Math.round(within(look.x) * 100) / 100},${Math.round(within(look.y) * 100) / 100}` : undefined}>
      <g className={`td-all${nodding ? ' td-nod' : ''}${hop ? ' td-hop' : ''}${mood === 'waking' ? ' td-start' : ''}`}>
        <g className={`td-body${s === 'speaking' ? ' td-swing' : ''}`} style={{ transform: `rotate(${s === 'pointing' ? -9 : 0}deg)` }}>
          {/* What shows behind the door as it opens: red while it listens, paper while it speaks or works. */}
          <rect className="td-open td-red" x="38" y="14" width="44" height="92" rx="10" style={on(s === 'listening')} />
          <rect className="td-open td-paper" x="38" y="14" width="44" height="92" rx="10" style={on(s === 'speaking' || s === 'working')} />
          <rect className="td-frame" x="39" y="15" width="42" height="90" rx="9" />
          <g className="td-lines" style={on(s === 'working')} data-working={s === 'working' ? '' : undefined}>
            <line className="td-line" x1="68" y1="46" x2="78" y2="46" />
            <line className="td-line" x1="68" y1="56" x2="78" y2="56" />
            <line className="td-line" x1="68" y1="66" x2="78" y2="66" />
          </g>
          <rect className="td-leaf" x="38" y="14" width="44" height="92" rx="10" style={{ transform: `scaleX(${w / FULL})` }} />
          {[[38 + EYE_L * FULL, EYE_L], [38 + EYE_R * FULL, EYE_R]].map(([cx, share]) => (
            <g key={share} className="td-eye" style={{ transform: t(eyeX + share * by, eyeY, eyeS) }}>
              <g className={`td-gaze${mood === 'around' ? ' td-around' : ''}`}>
                <g className="td-lid" style={{ transform: `scaleY(${lid})` }}>
                  <circle className={`td-dot${blink === 1 ? ' td-blink' : blink === 2 ? ' td-blink-twice' : ''}`} cx={cx} cy="50" r="4" style={on(!arcs)} />
                </g>
                <path className="td-arc" d={`M${cx - 4.5} 52 Q${cx} 45 ${cx + 4.5} 52`} style={on(arcs)} />
              </g>
            </g>
          ))}
          <g className="td-knob" style={{ transform: t(KNOB * by, 0) }}>
            <circle className="td-plate" cx="74" cy="68" r="8" style={on(s === 'needsTap')} />
            <circle className="td-ring" cx="74" cy="68" r="5" style={on(s === 'needsTap')} />
            <circle className={`td-dot${s === 'thinking' ? ' td-pulse' : ''}`} cx="74" cy="68" r="3" style={on(s !== 'done' && s !== 'needsTap')} />
            <path className="td-arc td-tick" d="M69.5 68 L72.8 71.4 L78.6 64.4" style={on(s === 'done')} />
          </g>
          <g className="td-sound" style={on(s === 'speaking')}>
            <path className="td-wave" d="M88 51 Q93 60 88 69" />
            <path className="td-wave" d="M95 45 Q103 60 95 75" />
          </g>
        </g>
      </g>
      <style jsx>{`
        .td { display: block; overflow: visible; }
        .td-body { transform-origin: 60px 106px; }
        .td-leaf { fill: ${C.ink}; transform-box: fill-box; transform-origin: 0 50%; }
        .td-frame { fill: none; stroke: ${C.ink}; stroke-width: 2; }
        .td-red { fill: ${C.redFill}; }
        .td-paper { fill: ${C.paper}; }
        .td-eye, .td-knob, .td-dot, .td-lid { transform-box: fill-box; transform-origin: 50% 50%; }
        .td-dot, .td-plate { fill: ${C.paper}; }
        .td-arc { fill: none; stroke: ${C.paper}; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
        .td-ring { fill: none; stroke: ${C.ink}; stroke-width: 2; }
        .td-wave, .td-line { fill: none; stroke: ${C.ink}; stroke-width: 2.5; stroke-linecap: round; }
        .td-line { transform-box: fill-box; transform-origin: 0 50%; }
        @media ${MOTION_QUERY} {
          .td-body, .td-leaf, .td-eye, .td-knob, .td-lid { transition: transform 240ms ease; }
          .td-open, .td-dot, .td-arc, .td-plate, .td-ring, .td-sound, .td-lines { transition: opacity 240ms ease; }
          .td-blink { animation: td-blink 0.26s ease-in-out 1; }
          .td-blink-twice { animation: td-blink-twice 0.46s ease-in-out 1; }
          .td-pulse { animation: td-pulse 0.9s ease-in-out infinite; }
          .td-swing { animation: td-swing 1.8s ease-in-out infinite; }
          .td-around { animation: td-around 1.8s ease-in-out 1; }
          .td-nod { animation: td-nod 0.52s ease-in-out 1; }
          .td-hop { animation: td-hop 0.5s ease-out 1; }
          .td-start { animation: td-start 0.42s ease-out 1; }
          .td-lines[data-working] .td-line { animation: td-fill 1.4s ease-out infinite; }
          .td-lines[data-working] .td-line:nth-child(2) { animation-delay: 0.18s; }
          .td-lines[data-working] .td-line:nth-child(3) { animation-delay: 0.36s; }
        }
        @keyframes td-blink { 0%, 100% { transform: scaleY(1); } 50% { transform: scaleY(0.1); } }
        @keyframes td-blink-twice { 0%, 44%, 56%, 100% { transform: scaleY(1); } 22%, 78% { transform: scaleY(0.1); } }
        @keyframes td-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.7); } }
        @keyframes td-swing { 0%, 100% { transform: rotate(-2.5deg); } 50% { transform: rotate(2.5deg); } }
        @keyframes td-around { 0%, 100% { transform: translate(0px, 0px); } 18%, 40% { transform: translate(-3.4px, 0px); } 58%, 82% { transform: translate(3.4px, 0px); } }
        @keyframes td-nod { 0%, 50%, 100% { transform: translate(0px, 0px); } 25% { transform: translate(0px, 5px); } 75% { transform: translate(0px, 3px); } }
        @keyframes td-hop { 0%, 60%, 100% { transform: translate(0px, 0px); } 30% { transform: translate(0px, -9px); } 80% { transform: translate(0px, -3px); } }
        @keyframes td-start { 0%, 100% { transform: translate(0px, 0px); } 35% { transform: translate(0px, -4px); } }
        @keyframes td-fill { 0% { transform: scaleX(0); } 55%, 100% { transform: scaleX(1); } }
      `}</style>
    </svg>
  );
}
