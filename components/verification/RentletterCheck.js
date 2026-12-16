// components/verification/RentletterCheck.js  The Rentletter check on one applicant, on the
// realtor's listing page (components/dashboard/ListingView.js, in the open card under the
// screening checklist): the first item of the card's Verification section
// (components/verification/VerificationSection.js). Before a check is asked for it says in one
// plain line what the check is, over the button that asks.
//
//   the request   "Request Rentletter check" with "1 credit" under it. It opens a confirm sheet
//                 that says what is checked, that it uses 1 credit and how many are left; only the
//                 sheet's own button spends the credit (POST /api/verification/request, where the
//                 database allows one credit a request). With zero credits the button is off and
//                 says so. With no consent from the tenant it is off, says why, and offers Ask for
//                 consent: one email to the tenant, once in 24 hours an application.
//   the state     Requested, In progress, Done, Could not complete (with the one line why, and
//                 the credit returned), Withdrawn (the tenant withdrew consent).
//   the result    under the heading Confirmed by Rentletter: every answer, where each phone
//                 number came from, and the calls in summary.
//
// Nothing shows where db/036-verification.sql has not run (the applicant carries no `rentletter`,
// lib/verification/checks.js attachChecks) or the realtor was never granted a credit and has no
// check on this applicant.
//
// What the realtor confirmed by their own call (the checklist's red tick, "Called", "Confirmed")
// is theirs. What Rentletter confirmed is drawn apart from it on purpose: its own block under the
// checklist, on the ink instrument surface, with no tick, no red, and never the word verified
// (tests/verificationWording.test.mjs).
//
// Trent never presses either button: both ids are on the list Trent's checks drop outright
// (lib/trent/rules.js NEVER_PRESS), in the browser and on the server.
import { useState } from 'react';
import { C, R } from '../theme';
import Sheet from '../Sheet';
import { Pending } from '../brand/Loader';
import { noWidow } from '../../lib/typeset';
import { useAdapter } from '../../lib/dashboardAdapter';
import { useProvince } from '../dashboard/RealtorClock';
import { formatListingDate } from '../../lib/dates';
import { CONFIRMED_HEADING, PARTY_LABEL, isOpen } from '../../lib/verification/questions';
import { remainingLine } from '../../lib/verification/credits';
import { VerificationIdle } from './VerificationSection';

export const CHECK_COPY = Object.freeze({
  eyebrow: 'Rentletter check',
  request: 'Request Rentletter check',
  cost: '1 credit',
  noCredits: 'No credits left',
  noCreditsLine: 'You have no credits left, so a check cannot be requested.',
  noConsent: (first) => `${first} has not consented to a Rentletter check, so one cannot be requested yet.`,
  ask: 'Ask for consent',
  asked: (first) => `Asked. ${first} got one email with a link to the consent box.`,
  sheetTitle: (name) => `Request a Rentletter check on ${name}?`,
  // What will be checked, a short paragraph each: none runs long enough to end on a stray line.
  sheetWhat: Object.freeze([
    'Rentletter calls the employer and the previous landlord this applicant listed.',
    'With the employer we confirm that they work there now, their start date, their role, and full time or part time.',
    'With the landlord we confirm the dates they rented, whether rent was paid on time, whether proper notice was given, and whether they would rent to them again.',
    'We never ask about income.',
  ]),
  confirm: 'Use 1 credit',
  cancel: 'Cancel',
  requested: 'Rentletter has the request. You will get a notice and an email when the check is done.',
  inProgress: 'Rentletter is making the calls. You will get a notice and an email when the check is done.',
});

const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'This applicant';
const eyebrow = { fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' };
const line = { fontSize: 'var(--t-body-2)', lineHeight: 1.45, textWrap: 'balance', margin: 0 };

// The result, as its realtor reads it. Also drawn alone by the tests.
export function CheckResult({ check, province = null }) {
  if (!check || check.status !== 'done') return null;
  return (
    <div data-rentletter-result="" style={{ marginTop: 'var(--s-3)', background: C.inst, color: C.instText, borderRadius: R.card, padding: 'var(--s-4)' }}>
      <div data-rentletter-head="">
        <div style={{ ...eyebrow, color: C.instMute }}>{CONFIRMED_HEADING}</div>
        <p style={{ ...line, color: C.instMute, marginTop: 'var(--s-1)' }}>{noWidow(`By phone, finished ${formatListingDate(check.finishedAt, province)}. These are the answers as they were given.`)}</p>
      </div>
      {check.parties.map((p) => (
        <div key={p.party} data-rentletter-party={p.party} style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.instRule}` }}>
          <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.instText }}>{PARTY_LABEL[p.party]}</div>
          {/* A label over its value, as many to a row as fit: a short answer never shares a line
              with its label, so nothing wraps to one word at 320. */}
          <dl style={{ margin: 'var(--s-2) 0 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 'var(--s-3)' }}>
            {[...p.answers.map((a) => [a.key, a.label, a.answer || 'No answer', null]), ['phone', 'Phone number', p.phoneSource || 'None on record', 'source'], ['calls', 'Calls', p.attempts || 'None', 'attempts']].map(([key, label, value, mark]) => (
              <div key={key} style={{ minWidth: 0 }}>
                <dt style={{ ...eyebrow, fontSize: 10, color: C.instMute, marginBottom: 2 }}>{label}</dt>
                <dd data-rentletter-source={mark === 'source' ? '' : undefined} data-rentletter-attempts={mark === 'attempts' ? '' : undefined} style={{ ...line, color: C.instText, fontWeight: 600, overflowWrap: 'anywhere' }}>{noWidow(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export default function RentletterCheck({ applicant, credits, onChanged }) {
  const adapter = useAdapter();
  const province = useProvince();
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const state = applicant && applicant.rentletter;
  if (!state || !state.ready || !credits || !credits.ready) return null;
  const check = state.check;
  // A realtor who was never granted a credit sees nothing of this until a check exists.
  if (!credits.granted && !check) return null;
  const name = applicant.application?.full_name || 'this applicant';
  const who = first(applicant.application?.full_name);
  const open = check && isOpen(check.status);
  const canAsk = !check || check.status === 'could_not_complete' || check.status === 'withdrawn';
  const balance = Number(credits.balance) || 0;
  const off = !state.consent || balance < 1;

  const post = async (url, label) => {
    setBusy(label); setError(''); setNote('');
    try {
      const r = await adapter.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: applicant.linkId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That did not go through. Try again.');
      return j;
    } catch (e) { setError(e?.message || 'That did not go through. Try again.'); return null; } finally { setBusy(''); }
  };
  const confirm = async () => {
    if (busy) return;
    const j = await post('/api/verification/request', 'request');
    setSheet(false);
    if (j) await onChanged?.();
  };
  const ask = async () => {
    if (busy) return;
    const j = await post('/api/verification/ask-consent', 'ask');
    if (!j) return;
    if (j.state === 'consented') await onChanged?.(); else setNote(CHECK_COPY.asked(who));
  };

  return (
    <div data-rentletter-check={check ? check.status : 'none'} data-verification-item="rentletter" id={`rentletter-${applicant.linkId}`} style={{ marginTop: 'var(--s-4)' }}>
      <div style={{ ...eyebrow, color: C.inkMute }}>{CHECK_COPY.eyebrow}</div>
      {!check ? <VerificationIdle kind="rentletter" /> : null}
      {check ? (
        <p data-rentletter-status="" style={{ ...line, color: C.ink, fontWeight: 600, marginTop: 'var(--s-1)' }}>
          {check.statusLabel}{check.status === 'done' || !check.requestedAt ? '' : `, requested ${formatListingDate(check.requestedAt, province)}`}
        </p>
      ) : null}
      {open ? <p style={{ ...line, color: C.inkSoft, marginTop: 'var(--s-1)' }}>{noWidow(check.status === 'requested' ? CHECK_COPY.requested : CHECK_COPY.inProgress)}</p> : null}
      {check && check.line ? <p data-rentletter-line="" style={{ ...line, color: C.inkSoft, marginTop: 'var(--s-1)' }}>{noWidow(check.line)}</p> : null}
      <CheckResult check={check} province={province} />
      {canAsk ? (
        <div style={{ marginTop: 'var(--s-3)' }}>
          {!state.consent ? <p data-rentletter-why="consent" style={{ ...line, color: C.inkSoft, marginBottom: 'var(--s-2)' }}>{noWidow(CHECK_COPY.noConsent(who))}</p> : null}
          {state.consent && balance < 1 ? <p data-rentletter-why="credits" style={{ ...line, color: C.inkSoft, marginBottom: 'var(--s-2)' }}>{noWidow(CHECK_COPY.noCreditsLine)}</p> : null}
          <div className="rl-ctrl-row">
            <button type="button" data-trent="listing.requestCheck" data-rentletter-request="" className="ds-btn ds-btn-line" disabled={off || !!busy} onClick={() => { setError(''); setNote(''); setSheet(true); }}
              style={{ flexDirection: 'column', gap: 2, minHeight: 56, padding: 'var(--s-2) var(--gap-card)', opacity: off ? 0.55 : 1, cursor: off ? 'default' : 'pointer' }}>
              <span>{CHECK_COPY.request}</span>
              <span data-rentletter-cost="" style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 600, color: C.inkSoft }}>{balance < 1 ? CHECK_COPY.noCredits : CHECK_COPY.cost}</span>
            </button>
            {!state.consent ? (
              <button type="button" data-rentletter-ask="" className="ds-btn ds-btn-line" disabled={!!busy} onClick={ask}><Pending busy={busy === 'ask'} label="Sending the email">{CHECK_COPY.ask}</Pending></button>
            ) : null}
          </div>
        </div>
      ) : null}
      {note ? <p role="status" data-rentletter-note="" style={{ ...line, color: C.ink, marginTop: 'var(--s-2)' }}>{noWidow(note)}</p> : null}
      {error ? <p role="alert" data-rentletter-error="" style={{ ...line, color: C.danger, marginTop: 'var(--s-2)' }}>{noWidow(error)}</p> : null}

      <Sheet open={sheet} onClose={() => { if (!busy) setSheet(false); }} role="alertdialog" label={CHECK_COPY.sheetTitle(name)} busy={!!busy} maxWidth={480}>
        <div data-rentletter-sheet="" style={{ padding: '4px 20px 20px' }}>
          <h3 data-sheet-drag="" style={{ fontSize: 18, fontWeight: 800, color: C.ink, letterSpacing: '-0.015em', marginBottom: 8, textWrap: 'balance' }}>{noWidow(CHECK_COPY.sheetTitle(name))}</h3>
          {CHECK_COPY.sheetWhat.map((para) => <p key={para} style={{ fontSize: 14, color: C.inkSoft, lineHeight: 1.55, marginBottom: 8, textWrap: 'balance' }}>{noWidow(para)}</p>)}
          <p data-rentletter-remaining="" style={{ fontSize: 14, color: C.ink, fontWeight: 600, lineHeight: 1.55, margin: '12px 0 18px', textWrap: 'balance' }}>{noWidow(remainingLine(balance))}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {/* The one control that spends the credit. A direct hit only (lib/motion.js), and never Trent's. */}
            <button type="button" data-destructive="" data-trent="listing.confirmCheck" data-rentletter-confirm="" onClick={confirm} disabled={!!busy} autoFocus
              style={{ flex: '1 1 0', minWidth: 0, background: busy ? C.busy : C.redFill, color: C.onRed, border: `1px solid ${busy ? C.busy : C.redFill}`, borderRadius: 'var(--btn-radius)', padding: '14px var(--gap-card)', fontSize: 15, fontWeight: 700, cursor: busy ? 'wait' : 'pointer', minHeight: 48, fontFamily: 'inherit' }}>
              <Pending busy={busy === 'request'} label="Requesting the check" tone="red">{CHECK_COPY.confirm}</Pending>
            </button>
            <button type="button" onClick={() => setSheet(false)} disabled={!!busy}
              style={{ flex: '1 1 0', minWidth: 0, background: 'transparent', color: C.inkSoft, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', padding: '14px var(--gap-card)', fontSize: 15, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', minHeight: 48, fontFamily: 'inherit' }}>
              {CHECK_COPY.cancel}
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
