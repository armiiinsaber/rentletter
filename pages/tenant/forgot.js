// pages/tenant/forgot.js  Forgot password, for a tenant: the email, and a reset link sent to it
// when it has an account (/api/tenant/auth/reset-request). The page says the same thing whether
// it has one or not.
import { useState } from 'react';
import AccountPage from '../../components/tenant/AccountPage';
import { TenantAuthStyles } from '../../components/tenant/TenantAuthForm';
import { noWidow } from '../../components/tenant/ProfileFacts';
import { Pending } from '../../components/brand/Loader';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const FORGOT_COPY = {
  title: 'Forgot password', heading: 'Forgot your password?', line: 'Enter your email and we send you a link to set a new one.',
  button: 'Send reset link', sentHeading: 'Check your inbox.',
  sent: 'If that email has an account, we sent a link to set a new password. It works once and expires in 30 minutes.',
  back: 'Back to sign in', failed: 'Something went wrong. Please try again.',
};

export default function TenantForgot() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/tenant/auth/reset-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setError(j.error || FORGOT_COPY.failed); else setSent(true);
    } catch (err) { setError(FORGOT_COPY.failed); }
    setBusy(false);
  };
  if (sent) {
    return (
      <AccountPage title={FORGOT_COPY.title} heading={FORGOT_COPY.sentHeading} line={FORGOT_COPY.sent}>
        <a href="/tenant/signin" className="mp-link" data-back-signin="">{FORGOT_COPY.back}</a>
      </AccountPage>
    );
  }
  return (
    <AccountPage title={FORGOT_COPY.title} heading={FORGOT_COPY.heading} line={FORGOT_COPY.line}>
      <form className="mp-form ta-form" onSubmit={submit} noValidate data-tenant-forgot="">
        <TenantAuthStyles />
        <div>
          <label htmlFor="tf-email" className="mp-label" style={{ display: 'block' }}>Email</label>
          <input id="tf-email" className="mp-input" style={{ marginTop: 'var(--gap-line)' }} type="email" inputMode="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </div>
        {error && <p role="alert" className="mp-alert">{noWidow(error)}</p>}
        <button type="submit" className="mp-btn ta-go" disabled={busy || !EMAIL_RE.test(email.trim())}><Pending busy={busy} label="Sending your reset link">{FORGOT_COPY.button}</Pending></button>
        <div className="ta-links"><a href="/tenant/signin" className="mp-link">{FORGOT_COPY.back}</a></div>
      </form>
    </AccountPage>
  );
}
