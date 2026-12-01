// components/tenant/ConfirmBanner.js
// The calm line an account sees until its email is confirmed (lib/tenantAccount.js): the profile
// can be built and edited, and applying with it or sharing it waits for the confirmation. One
// button sends the email again (/api/tenant/auth/resend, rate limited). On the tenant profile
// (pages/my-application.js) and on the apply page (pages/apply/[token].js).
import { useState } from 'react';
import { noWidow, Eyebrow } from './ProfileFacts';
import { Pending } from '../brand/Loader';
import { C } from '../theme';

export const CONFIRM_BANNER = Object.freeze({
  eyebrow: 'One step left',
  title: 'Confirm your email',
  line: 'You can build your profile now. To apply with it or share it, open the link we sent to',
  resend: 'Resend email',
  sent: 'Sent. Check your inbox, and your spam folder too.',
  failed: 'We could not send it just now. Please try again in a few minutes.',
});

export default function ConfirmBanner({ email, where = 'profile' }) {
  const [state, setState] = useState('idle'); // idle | busy | sent | failed
  const [message, setMessage] = useState('');
  const resend = async () => {
    if (state === 'busy') return;
    setState('busy'); setMessage('');
    try {
      const r = await fetch('/api/tenant/auth/resend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { setState('sent'); setMessage(CONFIRM_BANNER.sent); }
      else { setState('failed'); setMessage(j.error || CONFIRM_BANNER.failed); }
    } catch (e) { setState('failed'); setMessage(CONFIRM_BANNER.failed); }
  };
  return (
    <section className="rl-card mp-card tc-banner" data-confirm-banner={where} role="status" aria-label="Confirm your email">
      <Eyebrow>{CONFIRM_BANNER.eyebrow}</Eyebrow>
      <h2 className="mp-h2" style={{ marginTop: 'var(--gap-line)' }}>{CONFIRM_BANNER.title}</h2>
      <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(CONFIRM_BANNER.line)} <strong className="mp-addr" style={{ color: C.ink, overflowWrap: 'anywhere' }}>{email}</strong>.</p>
      <div className="mp-actions">
        <button type="button" className="mp-btn mp-btn-auto" data-resend="" onClick={resend} disabled={state === 'busy'}><Pending busy={state === 'busy'} label="Sending the email">{CONFIRM_BANNER.resend}</Pending></button>
      </div>
      {message && <p className={state === 'failed' ? 'mp-alert' : 'mp-note'} data-resend-said="" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(message)}</p>}
    </section>
  );
}
