// components/SwitchSide.js
// One login, two sides: the quiet button that moves a person whose email is both a realtor's and
// a tenant's from one side to the other, with no second password (pages/api/auth/switch.js).
//   to="tenant"   on the realtor's profile page (components/dashboard/ProfileView.js)
//   to="realtor"  in the tenant's account area (pages/my-application.js)
// It asks once whether this login has the other side and draws nothing until the answer is yes,
// so everyone else's page is what it was. The press asks the route and goes where it answers:
// the other side, or the realtor's door when this browser holds no realtor session.
//   children(button)  wraps the button in the page's own words; left out, the button alone.
import { useEffect, useState } from 'react';
import { Pending } from './brand/Loader';
import { C } from './theme';

export const SWITCH_LABEL = Object.freeze({ tenant: 'Switch to tenant', realtor: 'Switch to realtor' });
export const SWITCH_FAILED = 'Could not switch just now. Please try again.';

export default function SwitchSide({ to, className = 'ds-btn ds-btn-line', enabled = true, children = null }) {
  const [offered, setOffered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    fetch('/api/auth/switch', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j && j[to] === true) setOffered(true); }).catch(() => {});
    return () => { live = false; };
  }, [to, enabled]);
  if (!offered) return null;
  const go = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/auth/switch', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok || typeof j.next !== 'string') throw new Error(j.error || SWITCH_FAILED);
      window.location.assign(j.next);
    } catch (e) { setError(e.message || SWITCH_FAILED); setBusy(false); }
  };
  const button = (
    <>
      <button type="button" className={className} data-switch-side={to} onClick={go} disabled={busy}><Pending busy={busy} label="Switching">{SWITCH_LABEL[to]}</Pending></button>
      {error ? <span role="alert" data-switch-error="" style={{ flexBasis: '100%', fontSize: 'var(--t-body-2)', lineHeight: 'var(--lh-body)', color: C.danger, fontWeight: 600, textWrap: 'balance' }}>{error}</span> : null}
    </>
  );
  return children ? children(button) : button;
}
