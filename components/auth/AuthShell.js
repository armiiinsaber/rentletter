// components/auth/AuthShell.js
// Shared layout for the realtor auth screens (sign in / up / reset). Brand
// paper background, centered rounded card, wordmark. Presentation only. Under the card, the footer
// of every public page (components/SiteFooter.js): the policies, the email and the phone.
import Head from 'next/head';
import { GlobalStyle, Wordmark } from '../ui';
import AppHead from '../AppHead';
import { C, R, SH } from '../theme';
import SiteFooter from '../SiteFooter';

export default function AuthShell({ title, eyebrow, heading, sub, children, footer }) {
  return (
    <>
      <Head>
        <title>{title} · Rentletter</title>
        <meta name="description" content="Rentletter realtor dashboard." />
      </Head>
      <AppHead />
      <GlobalStyle />
      {/* Below 345px the page and the card keep 12px at each side, not 16 and 24: the heading has the
          width to sit on one line ("Forgot your password?" on a 320 screen). */}
      <style jsx global>{`
        .rl-auth-page { padding: clamp(20px, 5vw, 48px) clamp(16px, 4vw, 32px); }
        .rl-auth-card { padding: clamp(24px, 5vw, 36px); }
        @media (max-width: 344.98px) { .rl-auth-page { padding-left: 12px; padding-right: 12px; } .rl-auth-card { padding-left: 12px; padding-right: 12px; } }
      `}</style>
      <div className="rl-auth-page" style={{
        minHeight: '100vh', background: C.paper, color: C.ink,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', paddingTop: 'calc(clamp(20px, 5vw, 48px) + env(safe-area-inset-top, 0px))',
      }}>
        <div style={{ width: '100%', maxWidth: 440 }}>
          <div style={{ marginBottom: 28, display: 'flex', justifyContent: 'center' }}>
            <a href="/" className="rl-mark" aria-label="Rentletter home"><Wordmark size="auth" /></a>
          </div>
          <div className="rl-card rl-auth-card">
            {eyebrow && (
              <div style={{ fontSize: 11, color: C.redText, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 12 }}>
                {eyebrow}
              </div>
            )}
            <h1 style={{ fontSize: 'clamp(24px, 5vw, 30px)', fontWeight: 800, color: C.ink, letterSpacing: '-0.025em', lineHeight: 1.15, marginBottom: sub ? 8 : 22 }}>
              {heading}
            </h1>
            {sub && (
              <p style={{ fontSize: 14, color: C.inkSoft, lineHeight: 1.55, marginBottom: 22 }}>{sub}</p>
            )}
            {children}
          </div>
          {footer && (
            <div data-auth-footer="" style={{ marginTop: 20, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 'var(--s-2) var(--s-3)', textAlign: 'center', fontSize: 13.5, color: C.inkSoft }}>
              {footer}
            </div>
          )}
        </div>
      </div>
      <SiteFooter />
    </>
  );
}

// Shared input + button styles for the auth forms.
export const authInputStyle = {
  width: '100%', padding: '13px 15px', fontSize: 'var(--t-body)', minHeight: 48,
  border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--card-radius)',
  background: C.paper, color: C.ink, marginBottom: 4,
};

// The brand red with its white label; until the form can go, the sand of a disabled fill.
export function authButtonStyle(enabled) {
  return {
    width: '100%', borderRadius: 'var(--btn-radius)', border: 'none',
    background: enabled ? C.redFill : C.sand, color: enabled ? C.onRed : C.paper,
    padding: '15px', fontSize: 15, fontWeight: 700, marginTop: 8,
    cursor: enabled ? 'pointer' : 'not-allowed', minHeight: 52,
  };
}

export const authErrorStyle = {
  marginBottom: 12, padding: '10px 14px', background: C.dangerTint,
  borderRadius: R.ctrl, borderLeft: `3px solid ${C.red}`,
  fontSize: 13, color: C.ink,
};

export const authNoticeStyle = {
  marginBottom: 12, padding: '12px 14px', background: C.info,
  borderRadius: R.ctrl, borderLeft: `3px solid ${C.ink}`,
  fontSize: 13.5, color: C.ink, lineHeight: 1.5,
};

export const authLabelStyle = {
  display: 'block', fontSize: 12, color: C.inkSoft, fontWeight: 600,
  letterSpacing: '0.04em', marginBottom: 6, marginTop: 14,
};
