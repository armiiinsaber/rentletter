// components/trent/TrentTalk.js
// The talk control: a round red button, 56px, held to talk. Pointer events: down starts the turn,
// up (or a cancelled or lost pointer) ends it; the pointer is captured, so a finger that drifts
// off the button still ends its turn. Space or Enter held on the focused button does the same. Under
// it, the first three times only, a small label: Hold to talk. Where there is no way to hear, or
// the microphone was refused (components/trent/Trent.js finds out at the first hold that fails), a
// small text field stands in its place, 16px so an iPhone does not zoom to it, with a send button.
// onWake is called inside every event of the press that a browser counts as the realtor's own tap
// (the press, the release, the touch's end and the click after it): on an iPhone it is the
// release, not the press, that lets a page speak, and Trent's voice is woken there
// (lib/trent/speech.js ready).
// Where it floats is its parent's (Trent.js); this file is the control alone.
import { useRef, useState } from 'react';
import { C } from '../theme';
import { Icon } from '../ui';

export const TALK_SIZE = 56;
export const HOLD_LABEL = 'Hold to talk';
export const TYPE_PLACEHOLDER = 'Type a request';
export const TEXT_MAX = 1000;

export default function TrentTalk({ mode = 'voice', name = 'Trent', listening = false, showLabel = false, onDown, onUp, onText, onWake }) {
  const [text, setText] = useState('');
  const held = useRef(false);
  const down = (e) => { if (held.current) return; held.current = true; if (onDown) onDown(e); };
  const up = (e) => { if (!held.current) return; held.current = false; if (onUp) onUp(e); };
  const wake = () => { if (onWake) onWake(); };
  if (mode === 'text') {
    const send = (e) => { e.preventDefault(); const said = text.trim(); if (!said) return; setText(''); wake(); if (onText) onText(said); };
    return (
      <form className="tt-form" onSubmit={send} data-trent-type="">
        <input className="tt-field" type="text" inputMode="text" enterKeyHint="send" autoComplete="off" maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder={TYPE_PLACEHOLDER} aria-label={`Message for ${name}`} data-trent-field="" />
        <button type="submit" className="tt-send" aria-label="Send" disabled={!text.trim()} data-trent-send=""><Icon name="send" size={18} /></button>
        <style jsx>{`
          .tt-form { display: flex; align-items: center; gap: 6px; width: min(280px, calc(100vw - 32px)); padding: 4px 4px 4px 14px; border-radius: 999px; background: ${C.card}; border: 1px solid ${C.ruleDark}; box-shadow: 0 6px 20px rgba(var(--c-shadow-rgb), 0.14); }
          .tt-field { flex: 1 1 auto; min-width: 0; height: 44px; border: none; background: transparent; color: ${C.ink}; font-family: inherit; font-size: 16px; outline: none; }
          .tt-field::placeholder { color: ${C.inkMute}; }
          .tt-form:focus-within { border-color: ${C.ink}; box-shadow: 0 0 0 1px ${C.ink}, 0 6px 20px rgba(var(--c-shadow-rgb), 0.14); }
          .tt-send { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; border: none; background: ${C.redFill}; color: ${C.onRed}; cursor: pointer; }
          .tt-send:disabled { opacity: 0.55; cursor: default; }
          .tt-send:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
        `}</style>
      </form>
    );
  }
  return (
    <span className="tt" data-trent-talk-wrap="">
      <button type="button" className="tt-btn" aria-label={`Hold to talk to ${name}`} aria-pressed={listening ? 'true' : 'false'} data-trent-talk="" data-listening={listening ? '' : undefined}
        onPointerDown={(e) => { if (e.button > 0) return; e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) { /* no capture: up still ends it */ } down(e); }}
        onPointerUp={(e) => { wake(); up(e); }} onPointerCancel={up} onLostPointerCapture={up} onTouchEnd={wake} onClick={wake}
        onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(e); } }}
        onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(e); } }}
        onBlur={up} onContextMenu={(e) => e.preventDefault()}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0" /><path d="M12 17.5V21" />
        </svg>
      </button>
      {showLabel ? <span className="tt-label" data-trent-label="">{HOLD_LABEL}</span> : null}
      <style jsx>{`
        .tt { display: flex; flex-direction: column; align-items: center; gap: 4px; width: ${TALK_SIZE}px; }
        .tt-btn { display: inline-flex; align-items: center; justify-content: center; width: ${TALK_SIZE}px; height: ${TALK_SIZE}px; padding: 0; border-radius: 50%; border: none; background: ${C.redFill}; color: ${C.onRed}; cursor: pointer; box-shadow: 0 6px 18px rgba(var(--c-red-fill-rgb), 0.32), 0 1px 2px rgba(var(--c-shadow-rgb), 0.14); touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
        .tt-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
        .tt-btn[data-listening] { box-shadow: 0 0 0 3px ${C.paper}, 0 0 0 5px ${C.ink}; }
        .tt-label { font-size: 11px; font-weight: 600; line-height: 14px; color: ${C.ink}; white-space: nowrap; text-shadow: 0 0 1px rgba(var(--c-paper-rgb), 1), 0 0 4px rgba(var(--c-paper-rgb), 0.95), 0 0 8px rgba(var(--c-paper-rgb), 0.8); pointer-events: none; }
      `}</style>
    </span>
  );
}
