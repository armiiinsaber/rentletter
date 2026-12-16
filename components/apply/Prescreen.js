// components/apply/Prescreen.js  Before you apply: the one short step at the start of the apply
// link (pages/apply/[token].js), before the application's first step. It shows the listing's own
// terms and asks for a Yes or a No to each, with two real buttons a term (lib/prescreen.js holds
// what a term may be, every word here and the rules).
//   - Only the listing's own terms: the move in date, the lease length, the monthly rent, and the
//     pets and smoking rules where the listing has them. Nothing about the tenant, and no field
//     to type in.
//   - A No never blocks. Once a term is answered No the card says one plain line, that the tenant
//     can still apply and the realtor will see it, and Start my application goes on all the same.
//   - Every term needs its answer before the application starts; pressed early, the button says so.
// Paper and ink only: an answered button is filled with ink, and nothing here is red.
import { useState } from 'react';
import { C } from '../theme';
import { noWidow } from '../../lib/typeset';
import { PRESCREEN_COPY, YES, NO, allAnswered, anyNo } from '../../lib/prescreen';

const choice = (on) => ({
  flex: '1 1 0', minWidth: 0, minHeight: 48, padding: '0 var(--gap-card)', borderRadius: 'var(--btn-radius)', fontFamily: 'inherit', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer',
  background: on ? C.inkFill : 'transparent', color: on ? C.onInk : C.ink, border: `1.5px solid ${on ? C.inkFill : C.ink}`,
});

// terms: [{ key, label, value }] (lib/prescreen.js termsFromUnit). answers: { key: 'yes' | 'no' }.
export default function Prescreen({ terms, answers, onAnswer, onStart }) {
  const [tried, setTried] = useState(false);
  const ready = allAnswered(terms, answers);
  const start = () => { if (!ready) { setTried(true); return; } onStart(); };
  return (
    <div className="rl-card mp-card mp-enter" data-prescreen="" id="before-you-apply" style={{ scrollMarginTop: 'var(--s-4)' }}>
      <div className="mp-step">{PRESCREEN_COPY.step}</div>
      <h2 className="mp-h2" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(PRESCREEN_COPY.heading)}</h2>
      <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(PRESCREEN_COPY.lead)}</p>
      <div style={{ display: 'grid', gap: 'var(--s-4)', marginTop: 'var(--gap-card)' }}>
        {terms.map((t) => {
          const a = answers[t.key];
          return (
            <div key={t.key} data-prescreen-term={t.key} data-prescreen-answer={a || ''} role="group" aria-label={`${t.label}: ${t.value}`} style={{ paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
              <div style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute }}>{t.label}</div>
              <div className="mp-value" data-prescreen-value="" style={{ marginTop: 'var(--s-1)' }}>{noWidow(t.value)}</div>
              <div style={{ display: 'flex', gap: 'var(--s-2)', marginTop: 'var(--s-2)' }}>
                <button type="button" data-prescreen-yes="" aria-pressed={a === YES} onClick={() => onAnswer(t.key, YES)} style={choice(a === YES)}>{PRESCREEN_COPY.yes}</button>
                <button type="button" data-prescreen-no="" aria-pressed={a === NO} onClick={() => onAnswer(t.key, NO)} style={choice(a === NO)}>{PRESCREEN_COPY.no}</button>
              </div>
            </div>
          );
        })}
      </div>
      {anyNo(terms, answers) ? <p role="status" className="mp-note" data-prescreen-still="" style={{ marginTop: 'var(--gap-card)', color: C.ink }}>{noWidow(PRESCREEN_COPY.stillApply)}</p> : null}
      {tried && !ready ? <p role="alert" className="mp-alert" data-prescreen-unanswered="" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(PRESCREEN_COPY.unanswered)}</p> : null}
      <div className="mp-actions">
        <button type="button" className="mp-btn" data-prescreen-start="" onClick={start}>{PRESCREEN_COPY.start}</button>
      </div>
    </div>
  );
}
