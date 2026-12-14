// components/onboarding/ScreeningStep.js  The one optional screen a new realtor sees before their
// dashboard (pages/dashboard.js): "What do you use to screen tenants today?"
//   The question    each choice a real button, Something else with a short text box, and Skip.
//                   The answer, or the skip, is kept on the account (POST /api/onboarding/screening).
//   The card        Rentletter beside the tool they picked, when that tool's entry is verified;
//                   what Rentletter does, naming no other tool, for Paper and email and Something
//                   else; and no card at all otherwise: straight to the dashboard. Every row and
//                   every claim on it comes from lib/onboarding/compare.js, built by the server.
//                   The card ends with one real button, Go to my dashboard.
// Nothing here names a province, and nothing is asked twice: the screen is shown once.
import { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { C, R, FONT } from '../theme';
import { GlobalStyle, Wordmark } from '../ui';
import { Pending } from '../brand/Loader';
import { noWidow } from '../../lib/typeset';
import { SCREENING_QUESTION, OTHER_MAX } from '../../lib/onboarding/screening';

const post = async (body) => {
  try { const r = await fetch('/api/onboarding/screening', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return r.ok ? j : null; }
  catch (e) { return null; }
};
const US = 'Rentletter'; // one side of the card, said as a name beside the other tool's
const checkedOn = (day) => { try { return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return day; } };

export function CompareCard({ card, onDone }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.focus({ preventScroll: true }); }, []);
  const own = card.kind === 'own';
  return (
    <main className="sq-main" data-compare-card={card.kind}>
      <div className="sq-count">Welcome</div>
      <h1 className="sq-h1" ref={ref} tabIndex={-1}>{own ? card.title : `Rentletter and ${card.name}, side by side`}</h1>
      {own ? (
        <ul className="sq-rows" data-compare-rows="">
          {card.rows.map((r) => (
            <li key={r.topic} className="sq-row"><span className="sq-topic">{r.topic}</span><span className="sq-line">{noWidow(r.line)}</span></li>
          ))}
        </ul>
      ) : (
        <>
          <ul className="sq-rows" data-compare-rows="">
            {card.rows.map((r) => (
              <li key={r.topic} className="sq-row" data-compare-row="">
                <span className="sq-topic">{r.topic}</span>
                <div className="sq-sides">
                  <p className="sq-side"><span className="sq-who">{US}</span><span className="sq-line">{noWidow(r.rentletter)}</span></p>
                  <p className="sq-side"><span className="sq-who">{card.name}</span><span className="sq-line">{noWidow(r.them)} <a href={r.source} target="_blank" rel="noopener noreferrer" data-inline-link="" className="sq-source">Source</a></span></p>
                </div>
              </li>
            ))}
          </ul>
          {card.theyOffer.length ? (
            <div className="sq-they" data-compare-they="">
              <span className="sq-topic">What {card.name} offers that Rentletter does not</span>
              {card.theyOffer.map((t) => (
                <p key={t.line} className="sq-line">{noWidow(t.line)} <a href={t.source} target="_blank" rel="noopener noreferrer" data-inline-link="" className="sq-source">Source</a></p>
              ))}
            </div>
          ) : null}
          <p className="sq-checked" data-compare-checked="">{noWidow(`Checked against each source on ${checkedOn(card.checkedOn)}.`)}</p>
        </>
      )}
      <div className="sq-actions"><button type="button" className="sq-primary" onClick={onDone} data-compare-done="">Go to my dashboard</button></div>
    </main>
  );
}

export default function ScreeningScreen({ choices = [], onDone }) {
  const [busy, setBusy] = useState('');
  const [other, setOther] = useState(false);
  const [words, setWords] = useState('');
  const [card, setCard] = useState(null);
  const otherRef = useRef(null);
  useEffect(() => { if (other && otherRef.current) otherRef.current.focus({ preventScroll: true }); }, [other]);
  // The answer is kept, then the card for it, or the dashboard. A failed save never holds a new
  // realtor here: the question is optional.
  const answer = async (tool, text = '') => {
    if (busy) return;
    setBusy(tool);
    const j = await post({ tool, other: text });
    setBusy('');
    if (j && j.card) { setCard(j.card); return; }
    onDone();
  };
  const skip = async () => { if (busy) return; setBusy('skip'); await post({ skip: true }); setBusy(''); onDone(); };
  return (
    <>
      <Head><title>Set up Rentletter</title><meta name="robots" content="noindex, nofollow" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /></Head>
      <GlobalStyle />
      <div style={{ minHeight: '100dvh', background: C.paper }} data-screening="">
        <header style={{ padding: 'max(18px, env(safe-area-inset-top)) clamp(16px, 4vw, 32px) 0', maxWidth: 560, margin: '0 auto' }}><span className="rl-mark" aria-hidden="true"><Wordmark /></span></header>
        {card ? <CompareCard card={card} onDone={onDone} /> : (
          <main className="sq-main" data-screening-question="">
            <div className="sq-count">One question, if you like</div>
            <h1 className="sq-h1" id="sq-q">{SCREENING_QUESTION}</h1>
            <div className="sq-choices" role="group" aria-labelledby="sq-q">
              {choices.map((c) => (c.key === 'other' ? (
                <button key={c.key} type="button" className={`sq-choice${c.label.length > 20 ? ' sq-wide' : ''}`} aria-expanded={other ? 'true' : 'false'} onClick={() => setOther(true)} disabled={!!busy} data-screening-choice={c.key}>{c.label}</button>
              ) : (
                <button key={c.key} type="button" className={`sq-choice${c.label.length > 20 ? ' sq-wide' : ''}`} onClick={() => answer(c.key)} disabled={!!busy} data-screening-choice={c.key}><Pending busy={busy === c.key} label="Saving your answer" tone="ink">{c.label}</Pending></button>
              )))}
            </div>
            {other ? (
              <form className="sq-other" onSubmit={(e) => { e.preventDefault(); answer('other', words); }} data-screening-other="">
                <label className="sq-label" htmlFor="sq-other">What do you use?</label>
                <input ref={otherRef} id="sq-other" className="sq-input" value={words} onChange={(e) => setWords(e.target.value)} maxLength={OTHER_MAX} autoComplete="off" enterKeyHint="done" />
                <button type="submit" className="sq-primary" disabled={!!busy} data-screening-other-save=""><Pending busy={busy === 'other'} label="Saving your answer">Continue</Pending></button>
              </form>
            ) : null}
            <div className="sq-actions"><button type="button" className="sq-skip" onClick={skip} disabled={!!busy} data-screening-skip="">Skip</button></div>
          </main>
        )}
      </div>
      <style jsx global>{`
        .sq-main { max-width: 560px; margin: 0 auto; padding: clamp(28px, 7vw, 64px) clamp(16px, 4vw, 32px) max(48px, env(safe-area-inset-bottom)); }
        .sq-count { font-size: 12px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: ${C.inkMute}; margin-bottom: 14px; }
        .sq-h1 { font-family: ${FONT.serif}; font-weight: 600; font-size: clamp(26px, 6.6vw, 38px); letter-spacing: -0.025em; line-height: 1.1; color: ${C.ink}; text-wrap: balance; margin: 0 0 22px; outline: none; }
        .sq-choices { display: grid; gap: 10px; }
        @media (min-width: 480px) { .sq-choices { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
        .sq-choice { display: flex; align-items: center; justify-content: center; min-height: 52px; padding: 8px var(--gap-card); background: ${C.card}; color: ${C.ink}; border: 1px solid ${C.ruleDark}; border-radius: var(--btn-radius); font: inherit; font-size: 15px; font-weight: 700; text-align: center; text-wrap: balance; cursor: pointer; }
        /* A long choice takes the row, so its words stay on one line beside the short ones. */
        .sq-wide { grid-column: 1 / -1; }
        .sq-choice:disabled { cursor: wait; }
        .sq-choice[aria-expanded='true'] { border-color: ${C.ink}; box-shadow: inset 0 0 0 1px ${C.ink}; }
        .sq-other { display: grid; gap: 10px; margin-top: 16px; }
        .sq-label { font-size: 12px; color: ${C.inkSoft}; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
        .sq-input { width: 100%; box-sizing: border-box; padding: 13px 14px; font-size: 17px; border: 1px solid ${C.ruleDark}; border-radius: ${R.ctrl}px; background: ${C.card}; color: ${C.ink}; min-height: 52px; font-family: inherit; }
        .sq-actions { display: grid; gap: 10px; margin-top: 18px; }
        .sq-primary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 54px; padding: 0 var(--gap-card); background: ${C.redFill}; color: ${C.onRed}; border: none; border-radius: var(--btn-radius); font: inherit; font-size: 16px; font-weight: 700; cursor: pointer; }
        .sq-skip { width: 100%; min-height: 50px; background: transparent; color: ${C.ink}; border: 1px solid ${C.ruleDark}; border-radius: var(--btn-radius); font: inherit; font-size: 15px; font-weight: 700; cursor: pointer; }
        .sq-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
        .sq-row { display: grid; gap: 8px; background: ${C.card}; border: 1px solid ${C.rule}; border-radius: ${R.card}px; padding: clamp(14px, 3vw, 18px); }
        .sq-topic { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${C.inkMute}; }
        .sq-sides { display: grid; gap: 12px; }
        @media (min-width: 480px) { .sq-sides { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
        .sq-side { margin: 0; display: grid; gap: 4px; align-content: start; min-width: 0; }
        .sq-who { font-size: 14px; font-weight: 700; color: ${C.ink}; overflow-wrap: anywhere; }
        .sq-line { font-size: 15px; line-height: 1.5; color: ${C.inkSoft}; text-wrap: balance; margin: 0; }
        .sq-they { display: grid; gap: 8px; margin-top: 12px; padding: clamp(14px, 3vw, 18px); border: 1px solid ${C.ruleDark}; border-radius: ${R.card}px; }
        .sq-checked { font-size: 13px; color: ${C.inkMute}; line-height: 1.5; margin: 14px 0 0; text-wrap: balance; }
        .sq-source[data-inline-link] { color: ${C.ink}; font-weight: 600; text-decoration: underline; white-space: nowrap; }
      `}</style>
    </>
  );
}
