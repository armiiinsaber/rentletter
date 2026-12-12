// components/verification/ConsentBox.js  The tenant's consent line for a Rentletter check: a box
// that starts unticked beside the words of lib/verification/consent.js CONSENT_TEXT. On the apply
// form's last step (pages/apply/[token].js) and on the page the realtor's email links back to
// (pages/my-application.js, components/verification/ConsentCard.js). Ticking it is optional: nothing about applying depends on it.
//
// useConsentReady() answers whether the line is shown at all: only once
// db/036-verification.sql has run (GET /api/verification/ready).
import { useEffect, useState } from 'react';
import { C } from '../theme';
import { noWidow } from '../../lib/typeset';
import { CONSENT_TEXT } from '../../lib/verification/consent';

export function useConsentReady(enabled = true) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let gone = false;
    (async () => { try { const r = await fetch('/api/verification/ready'); const j = r.ok ? await r.json() : null; if (!gone) setReady(!!(j && j.ready)); } catch (e) { /* the line stays hidden */ } })();
    return () => { gone = true; };
  }, [enabled]);
  return ready;
}

export default function ConsentBox({ checked, onChange, disabled = false, style = null }) {
  return (
    <label className="mp-note" data-verification-consent="" style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--s-3)', cursor: disabled ? 'default' : 'pointer', color: C.ink, minHeight: 44, ...(style || {}) }}>
      <input type="checkbox" data-verification-consent-box="" checked={!!checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: C.ink, flexShrink: 0 }} />
      <span>{noWidow(CONSENT_TEXT)}</span>
    </label>
  );
}
