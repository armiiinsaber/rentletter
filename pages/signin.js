// pages/signin.js
// Realtor sign in (email + password). The password is checked by our own route
// (pages/api/auth/sign-in.js, door 'realtor'), which rate limits per email and per IP and sets
// the realtor's session cookies, the same ones the browser client wrote here before; the realtor
// is sent to the dashboard. One login per email: a person whose email also has a tenant profile
// is asked which one to open (pages/choose.js), and a tenant only account is told so.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { isValidEmail } from '../lib/validation';
import AuthShell, { authInputStyle, authButtonStyle, authErrorStyle, authLabelStyle } from '../components/auth/AuthShell';
import { C } from '../components/theme';
import { Pending } from '../components/brand/Loader';
import { holdOpening } from '../components/brand/AppStart';
import { prefetchCode } from '../components/nav/routes';

export default function SignIn() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState(typeof router.query.error === 'string' ? router.query.error : '');
  const [loading, setLoading] = useState(false);

  // The dashboard's code, while the realtor types (never its data, which comes through the checks).
  useEffect(() => { prefetchCode(['/dashboard']); }, []);
  const emailValid = isValidEmail(email);
  const canSubmit = emailValid && password.length > 0 && !loading;

  const submit = async (e) => {
    e?.preventDefault();
    setTouched(true);
    if (!canSubmit) return;
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/auth/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password, door: 'realtor' }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setError(j.error || 'Something went wrong. Please try again.');
        setLoading(false);
        return;
      }
      // Both a realtor and a tenant: the page that asks which one to open. Otherwise where the
      // realtor was going, or the dashboard.
      const next = j.next === '/choose' ? '/choose' : typeof router.query.next === 'string' && router.query.next.startsWith('/')
        ? router.query.next : '/dashboard';
      // The opening screen carries the button's door on until the next screen is ready
      // (components/brand/AppStart.js holdOpening): one door from the tap to the finished screen.
      holdOpening();
      router.replace(next);
    } catch (err) {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      eyebrow="Realtor dashboard"
      heading="Sign in to Rentletter."
      footer={<>New here? <a href="/signup" style={{ color: C.redText, fontWeight: 700, textDecoration: 'none' }}>Create an account</a></>}
    >
      <form onSubmit={submit} noValidate>
        {error && <div style={authErrorStyle}>{error}</div>}
        <label style={{ ...authLabelStyle, marginTop: 0 }} htmlFor="email">Email</label>
        <input
          id="email" name="username" type="email" inputMode="email" autoComplete="username"
          value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setTouched(true)}
          placeholder="you@brokerage.com" style={authInputStyle}
        />
        {touched && email.trim() && !emailValid && (
          <div style={{ fontSize: 12, color: C.redText, marginBottom: 4 }}>Enter a valid email address.</div>
        )}
        <label style={authLabelStyle} htmlFor="password">Password</label>
        <input
          id="password" name="password" type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Your password" style={authInputStyle}
        />
        <div style={{ marginTop: 8 }}>
          <a href="/forgot-password" style={{ fontSize: 13, color: C.inkSoft, textDecoration: 'underline' }}>Forgot your password?</a>
        </div>
        <button type="submit" disabled={!canSubmit} style={authButtonStyle(canSubmit)}>
          <Pending busy={loading} label="Signing in">Sign in →</Pending>
        </button>
      </form>
    </AuthShell>
  );
}
