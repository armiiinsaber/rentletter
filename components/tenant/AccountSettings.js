// components/tenant/AccountSettings.js
// The account's own settings on the tenant profile (pages/my-application.js), for a profile that
// belongs to a login: a new password (the current one is asked first), and Sign out everywhere.
// The change of email is the card above it (Sign in email, with the confirmation at the new
// address) and Sign out is in the top bar. Both actions go to /api/tenant/auth/account.
import { useState } from 'react';
import { noWidow } from './ProfileFacts';
import { PasswordField, TenantAuthStyles, PASSWORD_MIN } from './TenantAuthForm';
import { Pending } from '../brand/Loader';

export const ACCOUNT_SETTINGS = Object.freeze({
  title: 'Password',
  line: 'Change the password you sign in with. Your other devices are signed out when you do.',
  current: 'Current password', next: 'New password', hint: `At least ${PASSWORD_MIN} characters.`,
  button: 'Change password', changed: 'Your password is changed.',
  everywhereTitle: 'Sign out everywhere',
  everywhereLine: 'Ends your session on every phone and computer, this one included.',
  everywhere: 'Sign out everywhere',
  failed: 'Something went wrong. Please try again.',
});

export default function AccountSettings({ onSignedOut }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState(null); // { tone, text }
  const call = async (body) => {
    const r = await fetch('/api/tenant/auth/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || ACCOUNT_SETTINGS.failed);
    return j;
  };
  const change = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy('password'); setSaid(null);
    try { await call({ action: 'change-password', current, next }); setCurrent(''); setNext(''); setSaid({ tone: 'ok', text: ACCOUNT_SETTINGS.changed }); }
    catch (err) { setSaid({ tone: 'warn', text: err.message }); }
    setBusy('');
  };
  const everywhere = async () => {
    if (busy) return;
    setBusy('everywhere'); setSaid(null);
    try { await call({ action: 'sign-out-everywhere' }); onSignedOut(); return; }
    catch (err) { setSaid({ tone: 'warn', text: err.message }); }
    setBusy('');
  };
  return (
    <div className="rl-card mp-card" data-account-settings="">
      <TenantAuthStyles />
      <h2 className="mp-h2">{ACCOUNT_SETTINGS.title}</h2>
      <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(ACCOUNT_SETTINGS.line)}</p>
      <form className="mp-form" onSubmit={change} noValidate data-change-password="">
        <PasswordField id="as-current" label={ACCOUNT_SETTINGS.current} value={current} onChange={setCurrent} autoComplete="current-password" name="current-password" />
        <PasswordField id="as-next" label={ACCOUNT_SETTINGS.next} value={next} onChange={setNext} autoComplete="new-password" name="new-password" hint={ACCOUNT_SETTINGS.hint} />
        <button type="submit" className="mp-btn" disabled={!!busy || !current || next.length < PASSWORD_MIN}><Pending busy={busy === 'password'} label="Changing your password">{ACCOUNT_SETTINGS.button}</Pending></button>
      </form>
      {said && <p role="status" className={said.tone === 'ok' ? 'mp-note' : 'mp-alert'} data-account-said="" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(said.text)}</p>}
      <h2 className="mp-h2" style={{ marginTop: 'var(--gap-section)' }}>{ACCOUNT_SETTINGS.everywhereTitle}</h2>
      <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(ACCOUNT_SETTINGS.everywhereLine)}</p>
      <div className="mp-actions">
        <button type="button" className="mp-btn mp-btn-auto" data-sign-out-everywhere="" onClick={everywhere} disabled={!!busy}><Pending busy={busy === 'everywhere'} label="Signing you out">{ACCOUNT_SETTINGS.everywhere}</Pending></button>
      </div>
    </div>
  );
}
