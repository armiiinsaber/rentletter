// components/verification/ConsentWithdraw.js  The tenant's consent for a Rentletter check, once
// given: when it was given, and Withdraw consent, a real button with a confirm step (the tenant
// pages' own idiom, components/tenant/ProfileVault.js). On the tenant's profile, under each
// application that carries a consent (pages/my-application.js), and on the application's own
// page (components/verification/ConsentCard.js).
//
// Withdrawing stops any check that has not finished, returns the realtor's credit and tells the
// realtor in plain words; a finished check stays on record. onWithdraw does the request and
// throws with the line to show when it fails.
import { useState } from 'react';
import { Pending } from '../brand/Loader';
import { noWidow } from '../../lib/typeset';
import { WITHDRAW_TEXT } from '../../lib/verification/consent';

const day = (iso) => { try { return new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Toronto' }); } catch (e) { return ''; } };
export const consentGivenLine = (at) => `You gave consent${at ? ` on ${day(at)}` : ''} for Rentletter to contact your employer and your previous landlord about this application.`;

export default function ConsentWithdraw({ at, onWithdraw, compact = false }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const withdraw = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await onWithdraw(); setAsking(false); } catch (e) { setError(e?.message || 'That did not save. Try again.'); }
    setBusy(false);
  };
  return (
    <div data-consent-given="" onClick={(e) => e.stopPropagation()} style={{ marginTop: compact ? 'var(--s-2)' : 'var(--gap-line)' }}>
      <p className={compact ? 'tp-app-line' : 'mp-p'} style={{ margin: 0 }}>{noWidow(consentGivenLine(at))}</p>
      {error ? <p role="alert" className="mp-alert" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(error)}</p> : null}
      {asking ? (
        <div className="mp-actions" data-consent-confirm="">
          <p className="mp-p" style={{ flex: '1 1 100%' }}>{noWidow(WITHDRAW_TEXT)}</p>
          <button type="button" data-destructive="" data-consent-withdraw-confirm="" className="mp-btn" disabled={busy} onClick={withdraw}><Pending busy={busy} label="Withdrawing your consent">Withdraw consent</Pending></button>
          <button type="button" className="mp-link" disabled={busy} onClick={() => setAsking(false)}>Keep my consent</button>
        </div>
      ) : (
        <button type="button" data-destructive="" data-consent-withdraw="" className="mp-link" style={{ marginTop: 'var(--gap-line)' }} onClick={() => { setError(''); setAsking(true); }}>Withdraw consent</button>
      )}
    </div>
  );
}
