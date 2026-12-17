// components/tenant/TenantAuthForm.js
// The tenant's sign in and sign up, one component in four places: the tenant sign in page and the
// create account page (pages/tenant/signin.js, pages/tenant/signup.js), the entry of the tenant
// profile (pages/my-application.js) and, inline, the apply page (pages/apply/[token].js).
//
//   Sign in      email and password, Forgot password, and "Email me a sign in link" for a tenant
//                who would sooner use the emailed link (the same link as always,
//                /api/tenant/request-link).
//   Create       first name, last name, email, a password of at least 10 characters. Nothing else.
//                The account is made, the tenant is signed in and lands on the profile.
//
// Every password field has a Show button. Every request goes to our own routes
// (/api/auth/sign-in with door 'tenant', /api/tenant/auth/sign-up), which rate limit per email and
// per IP and never say whether an email has an account. onDone({ next }) is called once the
// session cookie is set; a page with no onDone goes to `next`.
// On the tenant classes (components/tenant/ProfileFacts.js ProfileStyles): mp-form, mp-input,
// mp-label, mp-btn, mp-link, mp-alert, mp-note.
// TermsLine: the one plain line under the button that creates an account here, and under the apply
// form's Submit (pages/apply/[token].js). Terms and Privacy Policy are links inside the sentence to
// the pages to read, each opened in a new tab, so nothing typed is lost. Each is a 44px target: its
// padding reaches above and below the words and an equal negative margin keeps the sentence's lines
// where they are.
import { useState, useId } from 'react';
import { noWidow } from './ProfileFacts';
import { Pending } from '../brand/Loader';
import { C } from '../theme';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PASSWORD_MIN = 10;
export const AUTH_COPY = Object.freeze({
  signInButton: 'Sign in',
  signUpButton: 'Create account',
  linkButton: 'Email me a link',
  forgot: 'Forgot password',
  wantLink: 'Email me a sign in link',
  toSignUp: 'Create your tenant account',
  toSignIn: 'I have an account',
  usePassword: 'Use my password',
  passwordHint: `At least ${PASSWORD_MIN} characters.`,
  linkSentTitle: 'Check your inbox.',
  linkSent: 'If that email has a profile with us, we sent a link. It works once and expires in 15 minutes.',
  linkIntro: 'Enter your email and we send you a link that signs you in. No password needed.',
  failed: 'Something went wrong. Please try again.',
});

export function TermsLine({ style = null }) {
  return (
    <p className="mp-note" data-terms-line="" style={style || undefined}>
      By continuing you agree to our{' '}
      <a href="/terms" target="_blank" rel="noopener noreferrer" data-inline-link="" style={{ color: C.ink, textDecoration: 'underline', whiteSpace: 'nowrap', display: 'inline-block', padding: '14px 0', margin: '-14px 0' }}>Terms</a>
      {' '}and{' '}
      <a href="/privacy" target="_blank" rel="noopener noreferrer" data-inline-link="" style={{ color: C.ink, textDecoration: 'underline', whiteSpace: 'nowrap', display: 'inline-block', padding: '14px 0', margin: '-14px 0' }}>Privacy Policy</a>.
    </p>
  );
}

async function send(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error, status: r.status, ...j };
}

// A password field with its Show button: the button is inside the field's box, 44px tall, and
// says what a tap does.
export function PasswordField({ id, label, value, onChange, autoComplete, hint = null, name = 'password' }) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mp-label" style={{ display: 'block' }}>{label}</label>
      <div className="ta-pass" style={{ marginTop: 'var(--gap-line)' }}>
        <input id={id} name={name} className="mp-input" type={shown ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} autoCapitalize="none" autoCorrect="off" />
        <button type="button" className="ta-show" data-show-password="" aria-pressed={shown} aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown((v) => !v)}><span>{shown ? 'Hide' : 'Show'}</span></button>
      </div>
      {hint && <p className="mp-note ta-hint">{hint}</p>}
    </div>
  );
}

export function TenantAuthStyles() {
  return (
    <style jsx global>{`
      .ta-pass { position: relative; }
      .ta-pass .mp-input { padding-right: 72px; }
      /* Show and Hide: a small quiet button inside the field, its tap area the field's full height. */
      .ta-show { position: absolute; top: 0; right: 0; height: 100%; min-height: 44px; min-width: 60px; padding: 0 6px 0 0; background: transparent; border: none; color: ${C.ink}; font-family: inherit; font-size: 13px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: flex-end; }
      .ta-show > span { display: inline-flex; align-items: center; justify-content: center; min-width: 48px; height: 32px; padding: 0 var(--s-2); border-radius: var(--btn-radius); background: rgba(var(--c-ink-rgb), 0.06); }
      .ta-show:focus-visible { outline: none; }
      .ta-show:focus-visible > span { box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
      .ta-hint { margin: var(--gap-line) 0 0; }
      .ta-names { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-card); }
      @media (min-width: 480px) { .ta-names { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
      .ta-links { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 var(--s-4); }
      .ta-form .mp-btn.ta-go { background: ${C.redFill}; border-color: ${C.redFill}; color: ${C.onRed}; }
      .ta-form .mp-btn.ta-go:disabled { background: ${C.sand}; border-color: ${C.sand}; color: ${C.paper}; opacity: 1; }
    `}</style>
  );
}

export default function TenantAuthForm({ start = 'signin', onDone = null, onView = null, signUpHref = null, signInHref = null, email: firstEmail = '' }) {
  const uid = useId();
  const [view, setViewState] = useState(start); // signin | signup | link | sent
  const [email, setEmail] = useState(firstEmail);
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setView = (v) => { setError(''); setPassword(''); setViewState(v); if (onView) onView(v); };
  const done = (next) => { if (onDone) onDone({ next }); else window.location.assign(next || '/my-application'); };

  const signIn = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await send('/api/auth/sign-in', { email: email.trim(), password, door: 'tenant' });
      if (!r.ok) { setError(r.error || AUTH_COPY.failed); setBusy(false); return; }
      done(r.next);
    } catch (err) { setError(AUTH_COPY.failed); setBusy(false); }
  };
  const signUp = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await send('/api/tenant/auth/sign-up', { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), password });
      if (!r.ok) { setError(r.error || AUTH_COPY.failed); setBusy(false); return; }
      done(r.next);
    } catch (err) { setError(AUTH_COPY.failed); setBusy(false); }
  };
  const askLink = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await send('/api/tenant/request-link', { email: email.trim() });
      if (!r.ok) { setError(r.error || AUTH_COPY.failed); setBusy(false); return; }
      setBusy(false); setView('sent');
    } catch (err) { setError(AUTH_COPY.failed); setBusy(false); }
  };

  const emailField = (
    <div>
      <label htmlFor={`${uid}-email`} className="mp-label" style={{ display: 'block' }}>Email</label>
      <input id={`${uid}-email`} name="email" className="mp-input" style={{ marginTop: 'var(--gap-line)' }} type="email" inputMode="email" autoComplete={view === 'signup' ? 'email' : 'username'} autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
    </div>
  );
  const alert = error && <p role="alert" className="mp-alert" data-auth-error="">{noWidow(error)}</p>;
  const toSignUp = signUpHref ? <a href={signUpHref} className="mp-link" data-to-signup="">{AUTH_COPY.toSignUp}</a> : <button type="button" className="mp-link" data-to-signup="" onClick={() => setView('signup')}>{AUTH_COPY.toSignUp}</button>;
  const toSignIn = signInHref ? <a href={signInHref} className="mp-link" data-to-signin="">{AUTH_COPY.toSignIn}</a> : <button type="button" className="mp-link" data-to-signin="" onClick={() => setView('signin')}>{AUTH_COPY.toSignIn}</button>;

  if (view === 'sent') {
    return (
      <div className="ta-form" data-tenant-auth="sent">
        <TenantAuthStyles />
        <h2 className="mp-h2" style={{ marginTop: 'var(--gap-card)' }}>{AUTH_COPY.linkSentTitle}</h2>
        <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(AUTH_COPY.linkSent)}</p>
        <button type="button" className="mp-link" onClick={() => setView('signin')}>{AUTH_COPY.usePassword}</button>
      </div>
    );
  }
  if (view === 'link') {
    return (
      <form className="mp-form ta-form" data-tenant-auth="link" onSubmit={askLink} noValidate>
        <TenantAuthStyles />
        <p className="mp-p">{noWidow(AUTH_COPY.linkIntro)}</p>
        {emailField}
        {alert}
        <button type="submit" className="mp-btn ta-go" disabled={busy || !EMAIL_RE.test(email.trim())}><Pending busy={busy} label="Sending your link">{AUTH_COPY.linkButton}</Pending></button>
        <div className="ta-links"><button type="button" className="mp-link" onClick={() => setView('signin')}>{AUTH_COPY.usePassword}</button></div>
      </form>
    );
  }
  if (view === 'signup') {
    const ready = firstName.trim() && lastName.trim() && EMAIL_RE.test(email.trim()) && password.length >= PASSWORD_MIN;
    return (
      <form className="mp-form ta-form" data-tenant-auth="signup" onSubmit={signUp} noValidate>
        <TenantAuthStyles />
        <div className="ta-names">
          <div>
            <label htmlFor={`${uid}-first`} className="mp-label" style={{ display: 'block' }}>First name</label>
            <input id={`${uid}-first`} name="given-name" className="mp-input" style={{ marginTop: 'var(--gap-line)' }} autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${uid}-last`} className="mp-label" style={{ display: 'block' }}>Last name</label>
            <input id={`${uid}-last`} name="family-name" className="mp-input" style={{ marginTop: 'var(--gap-line)' }} autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
        </div>
        {emailField}
        <PasswordField id={`${uid}-new`} label="Password" value={password} onChange={setPassword} autoComplete="new-password" name="new-password" hint={AUTH_COPY.passwordHint} />
        {alert}
        <button type="submit" className="mp-btn ta-go" disabled={busy || !ready}><Pending busy={busy} label="Creating your account">{AUTH_COPY.signUpButton}</Pending></button>
        <TermsLine />
        <div className="ta-links">{toSignIn}</div>
      </form>
    );
  }
  return (
    <form className="mp-form ta-form" data-tenant-auth="signin" onSubmit={signIn} noValidate>
      <TenantAuthStyles />
      {emailField}
      <PasswordField id={`${uid}-pass`} label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
      {alert}
      <button type="submit" className="mp-btn ta-go" disabled={busy || !EMAIL_RE.test(email.trim()) || !password}><Pending busy={busy} label="Signing in">{AUTH_COPY.signInButton}</Pending></button>
      <div className="ta-links">
        <a href="/tenant/forgot" className="mp-link" data-forgot="">{AUTH_COPY.forgot}</a>
        <button type="button" className="mp-link" data-want-link="" onClick={() => setView('link')}>{AUTH_COPY.wantLink}</button>
      </div>
      <div className="ta-links">{toSignUp}</div>
    </form>
  );
}
