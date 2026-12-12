// components/verification/ConsentCard.js  The consent for a Rentletter check on one application,
// for the tenant who holds that application's own key: the card the email from Ask for consent
// links back to (pages/my-application.js, ?consent={number}&token={key}). Opening the page changes
// nothing.
//
//   not given   the box, unticked, beside the words (components/verification/ConsentBox.js), and
//               Save my consent, which does nothing until the box is ticked
//   given       when it was given, and Withdraw consent behind its confirm step
//               (components/verification/ConsentWithdraw.js)
//   withdrawn   says so, and offers the box again
//
// Every request is POST /api/verification/consent with the application's number and the tenant's
// own key. Where db/036-verification.sql has not run, or the key no longer opens the application,
// `away` is drawn in its place (nothing, when none is given).
import { useEffect, useState, useCallback } from 'react';
import { Pending } from '../brand/Loader';
import { noWidow } from '../../lib/typeset';
import { WITHDRAWN_TEXT } from '../../lib/verification/consent';
import ConsentBox from './ConsentBox';
import ConsentWithdraw from './ConsentWithdraw';

export default function ConsentCard({ applicationNumber, ownerToken, revoked = false, away = null }) {
  const [state, setState] = useState(null);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const call = useCallback(async (action) => {
    const r = await fetch('/api/verification/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ applicationNumber, ownerToken, action }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That did not save. Try again.');
    return j;
  }, [applicationNumber, ownerToken]);
  useEffect(() => {
    let gone = false;
    (async () => { try { const j = await call('state'); if (!gone) setState(j); } catch (e) { if (!gone) setFailed(true); } })();
    return () => { gone = true; };
  }, [call]);
  if (failed || (state && !state.ready) || revoked) return away;
  if (!state) return null;
  const give = async () => {
    if (busy || !ticked) return;
    setBusy(true); setError('');
    try { setState(await call('give')); setTicked(false); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <section id="consent" className="rl-card mp-card" aria-labelledby="consent-h" data-consent-card={state.given ? 'given' : state.endedAt ? 'withdrawn' : 'none'}>
      <h2 id="consent-h" className="mp-h2">Rentletter check</h2>
      {state.given ? (
        <ConsentWithdraw at={state.at} onWithdraw={async () => { setState(await call('withdraw')); }} />
      ) : (
        <>
          {state.endedAt ? <p role="status" className="mp-note" data-consent-withdrawn="" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(WITHDRAWN_TEXT)}</p> : null}
          <ConsentBox checked={ticked} onChange={setTicked} disabled={busy} style={{ marginTop: 'var(--gap-card)' }} />
          {error ? <p role="alert" className="mp-alert" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(error)}</p> : null}
          <button type="button" data-consent-save="" className="mp-btn mp-btn-auto" disabled={busy || !ticked} onClick={give} style={{ marginTop: 'var(--gap-card)', opacity: ticked ? 1 : 0.55 }}>
            <Pending busy={busy} label="Saving your consent">Save my consent</Pending>
          </button>
        </>
      )}
    </section>
  );
}
