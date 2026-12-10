// components/trent/TrentDoor.js
// Trent is the Door: the upright bar beside the R of the wordmark, drawn as a character. One
// inline SVG (viewBox 0 0 120 120) and one prop, state. The door is a rounded bar in ink (x 38,
// y 14, 44 by 92, corners 10) with two round eyes near y 50 and a small knob at x 74, y 68, both
// in paper, so they read in dark too, where ink is light. Eyes only, no mouth.
//   idle       closed; a slow blink every few seconds
//   listening  the door narrows to 28 and the opening behind it is red; the eyes a little larger
//   thinking   the eyes look up; the knob pulses
//   speaking   the door at 34 over a paper opening; the eyes are small upward arcs; two sound
//              arcs to its right; a gentle swing while it speaks
//   pointing   the whole door leans 9 degrees toward what it points at; the eyes shift that way
//   working    the door at 26 over a paper opening where three short lines fill in; the eyes
//              look down
//   needsTap   closed; the eyes larger; the knob grown, with a ring
//   done       closed; the eyes are arcs; a small tick where the knob was; idle 1.5 seconds later
// COLOUR: red is the listening opening alone. Everything else is ink and paper; the ring is ink.
// MOTION: transform and opacity only, 240ms between states, all of it inside the reduced motion
// query: under reduced motion a state is drawn at once and nothing blinks, pulses, swings or fills.
// The door narrows by its scale from the hinge side (its left edge), never by its width.
import { useEffect, useState } from 'react';
import { C } from '../theme';
import { MOTION_QUERY } from '../../lib/motion';

export const TRENT_STATES = Object.freeze(['idle', 'listening', 'thinking', 'speaking', 'pointing', 'working', 'needsTap', 'done']);
export const DONE_MS = 1500;
const FULL = 44;
const WIDTH = { listening: 28, speaking: 34, working: 26 };
// Where the eyes and the knob sit across the door: they keep their place on it as it narrows.
const EYE_L = 0.3; const EYE_R = 0.7; const KNOB = (74 - 38) / FULL;
const t = (x, y, s = 1) => `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px) scale(${s})`;

export default function TrentDoor({ state = 'idle' }) {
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
  const w = WIDTH[s] || FULL; const by = w - FULL;
  const eyeY = s === 'thinking' ? -4 : s === 'working' ? 4 : s === 'pointing' ? 1.5 : 0;
  const eyeX = s === 'pointing' ? -3 : 0;
  const eyeS = s === 'listening' ? 1.25 : s === 'needsTap' ? 1.35 : 1;
  const arcs = s === 'speaking' || s === 'done';
  const on = (yes) => ({ opacity: yes ? 1 : 0 });
  return (
    <svg className="td" viewBox="0 0 120 120" width="100%" height="100%" aria-hidden="true" focusable="false" data-trent-door="" data-state={s}>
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
            <circle className={`td-dot${s === 'idle' ? ' td-blink' : ''}`} cx={cx} cy="50" r="4" style={on(!arcs)} />
            <path className="td-arc" d={`M${cx - 4.5} 52 Q${cx} 45 ${cx + 4.5} 52`} style={on(arcs)} />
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
      <style jsx>{`
        .td { display: block; overflow: visible; }
        .td-body { transform-origin: 60px 106px; }
        .td-leaf { fill: ${C.ink}; transform-box: fill-box; transform-origin: 0 50%; }
        .td-frame { fill: none; stroke: ${C.ink}; stroke-width: 2; }
        .td-red { fill: ${C.redFill}; }
        .td-paper { fill: ${C.paper}; }
        .td-eye, .td-knob, .td-dot { transform-box: fill-box; transform-origin: 50% 50%; }
        .td-dot, .td-plate { fill: ${C.paper}; }
        .td-arc { fill: none; stroke: ${C.paper}; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
        .td-ring { fill: none; stroke: ${C.ink}; stroke-width: 2; }
        .td-wave, .td-line { fill: none; stroke: ${C.ink}; stroke-width: 2.5; stroke-linecap: round; }
        .td-line { transform-box: fill-box; transform-origin: 0 50%; }
        @media ${MOTION_QUERY} {
          .td-body, .td-leaf, .td-eye, .td-knob { transition: transform 240ms ease; }
          .td-open, .td-dot, .td-arc, .td-plate, .td-ring, .td-sound, .td-lines { transition: opacity 240ms ease; }
          .td-blink { animation: td-blink 4.6s ease-in-out infinite; }
          .td-pulse { animation: td-pulse 0.9s ease-in-out infinite; }
          .td-swing { animation: td-swing 1.8s ease-in-out infinite; }
          .td-lines[data-working] .td-line { animation: td-fill 1.4s ease-out infinite; }
          .td-lines[data-working] .td-line:nth-child(2) { animation-delay: 0.18s; }
          .td-lines[data-working] .td-line:nth-child(3) { animation-delay: 0.36s; }
        }
        @keyframes td-blink { 0%, 93%, 100% { transform: scaleY(1); } 96.5% { transform: scaleY(0.1); } }
        @keyframes td-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.7); } }
        @keyframes td-swing { 0%, 100% { transform: rotate(-2.5deg); } 50% { transform: rotate(2.5deg); } }
        @keyframes td-fill { 0% { transform: scaleX(0); } 55%, 100% { transform: scaleX(1); } }
      `}</style>
    </svg>
  );
}
