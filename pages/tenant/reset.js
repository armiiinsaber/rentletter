// pages/tenant/reset.js?t=…  The reset link's page. Loading it READS the token and writes
// nothing (mail scanners open every link): the password changes only when the form is sent
// (/api/tenant/auth/reset), which also signs the tenant in. A used or expired link shows one line
// and the way to ask for another.
import { useState } from 'react';
import AccountPage from '../../components/tenant/AccountPage';
import { PasswordField, TenantAuthStyles, PASSWORD_MIN } from '../../components/tenant/TenantAuthForm';
import { noWidow } from '../../components/tenant/ProfileFacts';
import { Pending } from '../../components/brand/Loader';

export async function getServerSideProps(ctx) {
  ctx.res.setHeader('Cache-Control', 'no-store');
  const t = String(ctx.query?.t || '');
  try {
    const { peekLink, accountsConfigured } = await import('../../lib/tenantAccount');
    if (!accountsConfigured()) return { props: { t, state: 'unavailable' } };
    return { props: { t, state: (await peekLink('reset', t)) ? 'ready' : 'expired' } };
  } catch (e) { return { props: { t, state: 'unavailable' } }; }
}

export const RESET_COPY = {
  title: 'New password', heading: 'Set a new password.', line: 'Choose a new password and you are back in your profile.',
  button: 'Save and sign in', hint: `At least ${PASSWORD_MIN} characters.`,
  expiredHeading: 'This link has expired.', expired: 'Reset links work once and for 30 minutes. Ask for a new one and we send it right away.',
  unavailable: 'We could not check that link right now. Please try it again in a moment.',
  again: 'Send me a new link', failed: 'Something went wrong. Please try again.',
};

export default function TenantReset({ t, state }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(state !== 'ready');
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/tenant/auth/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, password }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { window.location.assign(j.next || '/my-application'); return; }
      if (j.code === 'expired') setGone(true); else setError(j.error || RESET_COPY.failed);
    } catch (err) { setError(RESET_COPY.failed); }
    setBusy(false);
  };
  if (gone) {
    return (
      <AccountPage title={RESET_COPY.title} heading={state === 'unavailable' ? RESET_COPY.heading : RESET_COPY.expiredHeading} line={state === 'unavailable' ? RESET_COPY.unavailable : RESET_COPY.expired}>
        <a href="/tenant/forgot" className="mp-link" data-reset-again="">{RESET_COPY.again}</a>
      </AccountPage>
    );
  }
  return (
    <AccountPage title={RESET_COPY.title} heading={RESET_COPY.heading} line={RESET_COPY.line}>
      <form className="mp-form ta-form" onSubmit={submit} noValidate data-tenant-reset="">
        <TenantAuthStyles />
        <PasswordField id="tr-new" label="New password" value={password} onChange={setPassword} autoComplete="new-password" name="new-password" hint={RESET_COPY.hint} />
        {error && <p role="alert" className="mp-alert" data-auth-error="">{noWidow(error)}</p>}
        <button type="submit" className="mp-btn ta-go" disabled={busy || password.length < PASSWORD_MIN}><Pending busy={busy} label="Saving your password">{RESET_COPY.button}</Pending></button>
      </form>
    </AccountPage>
  );
}
