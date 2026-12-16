// components/documentCheck/EditCheck.js  Checked for edits: what the edit check found in the
// credit report a tenant uploaded, on the realtor's listing page (components/dashboard/
// ListingView.js, in the applicant's open card): the last item of the card's Verification section
// (components/verification/VerificationSection.js), under the Rentletter check and the document
// matching. For the realtor only: nothing of it is on the landlord's report.
//
//   each check    the result in one line ("No signs of editing found", "Looks edited, ask for a
//                 fresh download", "Couldn't check this file"), the day of the upload, the reasons
//                 in plain words, and the two notes that stand apart from the result: the report's
//                 age past 30 days and a name or address that differs from the application.
//                 A second upload shows under the first, so both results are there.
//   the button    "Ask for a fresh download", when the latest result says the file looks edited or
//                 the report is past 30 days. It opens a confirm sheet; the sheet's own button
//                 sends the tenant one plain email (POST /api/documents/ask-fresh), once in 24
//                 hours an application.
//
// It is read by the card itself (GET /api/documents/checks) when the card is open, so the listing
// page's own load is as it was. Nothing shows where db/037-document-checks.sql has not run or in
// the sandbox. Where it has run and no credit report was checked yet, the block says so in one
// plain line: what the check is, and that it runs when the tenant uploads a report.
//
// It is not a verified label and is drawn apart from every one of them on purpose: its own block
// on paper, in ink and grey, with no tick, no icon, no red and no ink surface. It never takes the
// place, the colour or the mark of Employer confirmed, of Confirmed by Rentletter or of any
// verified label, and no word in it is on the banned list (lib/documentCheck/rules.js
// BANNED_WORDS, tests/documentCheckWords.test.mjs).
//
// Trent never presses either button: both ids are on the list Trent's checks drop outright
// (lib/trent/rules.js NEVER_PRESS), in the browser and on the server.
import { useCallback, useEffect, useRef, useState } from 'react';
import { C } from '../theme';
import Sheet from '../Sheet';
import { Pending } from '../brand/Loader';
import { noWidow } from '../../lib/typeset';
import { useAdapter } from '../../lib/dashboardAdapter';
import { useProvince } from '../dashboard/RealtorClock';
import { formatListingDate } from '../../lib/dates';
import { normalizeDocV } from '../../lib/docVerifications';
import { isCreditKind } from '../../lib/creditShared';
import { CHECK_LABEL, FRESH_LABEL } from '../../lib/documentCheck/rules';
import { SampleNote } from '../onboarding/SampleTag';
import { SAMPLE_LINES, isSampleApplicant } from '../../lib/onboarding/sampleData';

export const EDIT_COPY = Object.freeze({
  eyebrow: CHECK_LABEL,
  // Said where no credit report has been checked yet. There is no button: the report is the tenant's to upload.
  idle: 'No credit report yet. One is checked for signs of editing when the tenant uploads it.',
  uploaded: (day) => `Uploaded ${day}`,
  ask: FRESH_LABEL,
  sheetTitle: (first) => `Ask ${first} for a fresh download?`,
  sheetWhat: Object.freeze([
    (first) => `${first} gets one email asking for a new copy of the credit report, downloaded straight from the bureau and uploaded as it comes.`,
    () => 'The email says what to do. It says nothing about the last file.',
  ]),
  confirm: 'Send the email',
  cancel: 'Cancel',
  asked: (first) => `Asked. ${first} got one email with a link to upload a new report.`,
});

const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'This applicant';
const eyebrow = { fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' };
const line = { fontSize: 'var(--t-body-2)', lineHeight: 1.45, textWrap: 'balance', margin: 0 };

// Whether any report on this applicant, active or archived, holds a credit report.
export function hasCreditReport(docVerifications) {
  const n = normalizeDocV(docVerifications);
  const reports = [n.active, ...n.archived.map((e) => e && e.report)].filter(Boolean);
  return reports.some((r) => Array.isArray(r.documents) && r.documents.some((d) => d && d.unrecognized !== true && isCreditKind(d)));
}
// When the applicant's documents last changed, so a new upload is read again.
const stamp = (docVerifications) => { const n = normalizeDocV(docVerifications); return `${(n.active && n.active.analyzedAt) || ''}:${n.archived.length}`; };

// One check, as its realtor reads it. Also drawn alone by the tests.
export function CheckLines({ check, province = null }) {
  if (!check) return null;
  return (
    <div data-edit-result={check.result} style={{ marginTop: 'var(--s-2)' }}>
      <p data-edit-line="" style={{ ...line, color: C.ink, fontWeight: 600 }}>{noWidow(check.line)}</p>
      {check.at ? <p data-edit-when="" style={{ ...line, color: C.inkMute }}>{EDIT_COPY.uploaded(formatListingDate(check.at, province))}</p> : null}
      {check.reasons.map((r) => <p key={r} data-edit-reason="" style={{ ...line, color: C.inkSoft }}>{noWidow(r)}</p>)}
      {check.notes.map((n) => <p key={n} data-edit-note="" style={{ ...line, color: C.inkSoft }}>{noWidow(n)}</p>)}
    </div>
  );
}

export default function EditCheck({ applicant }) {
  const adapter = useAdapter();
  const province = useProvince();
  const [state, setState] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [sampleLine, setSampleLine] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const alive = useRef(true);
  const linkId = applicant && applicant.linkId;
  const wanted = adapter.kind === 'real' && !!linkId;
  const when = stamp(applicant && applicant.docVerifications);
  const load = useCallback(async () => {
    try {
      const r = await adapter.fetch(`/api/documents/checks?linkId=${encodeURIComponent(linkId)}`);
      const j = r.ok ? await r.json() : null;
      if (alive.current && j && typeof j === 'object') setState(j);
    } catch (e) { /* the block stays as it was */ }
  }, [adapter, linkId]);
  useEffect(() => { alive.current = true; if (wanted) load(); return () => { alive.current = false; }; }, [wanted, load, when]);

  const checks = wanted && state && state.ready && Array.isArray(state.checks) ? state.checks : [];
  if (!wanted || !state || !state.ready) return null;
  // Nothing checked yet: the label over one plain line. No button: the report is the tenant's to upload.
  if (!checks.length) {
    return (
      <div data-edit-idle="" data-verification-item="edits" style={{ marginTop: 'var(--s-4)' }}>
        <div style={{ ...eyebrow, color: C.inkMute }}>{EDIT_COPY.eyebrow}</div>
        <p data-verification-idle="edits" style={{ fontSize: 'var(--t-body-2)', lineHeight: 1.45, textWrap: 'balance', margin: 'var(--s-1) 0 0', color: C.inkSoft }}>{noWidow(EDIT_COPY.idle)}</p>
      </div>
    );
  }
  const latest = checks[checks.length - 1];
  const who = first(applicant.application?.full_name);

  const send = async () => {
    if (busy) return;
    setBusy(true); setError(''); setNote('');
    try {
      const r = await adapter.fetch('/api/documents/ask-fresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That did not go through. Try again.');
      setNote(EDIT_COPY.asked(who));
    } catch (e) { setError(e?.message || 'That did not go through. Try again.'); } finally { setBusy(false); setSheet(false); }
  };

  return (
    <div data-edit-check={latest.result} data-edit-count={checks.length} data-verification-item="edits" id={`edit-check-${linkId}`} style={{ marginTop: 'var(--s-4)' }}>
      <div style={{ ...eyebrow, color: C.inkMute }}>{EDIT_COPY.eyebrow}</div>
      {checks.map((c, i) => <CheckLines key={c.id || i} check={c} province={province} />)}
      {latest.canAskFresh ? (
        <div className="rl-ctrl-row" style={{ marginTop: 'var(--s-3)' }}>
          <button type="button" data-trent="listing.askFresh" data-edit-ask="" className="ds-btn ds-btn-line" disabled={busy} onClick={() => { setError(''); setNote(''); if (isSampleApplicant(applicant)) { setSampleLine(SAMPLE_LINES.fresh); return; } setSheet(true); }}>{EDIT_COPY.ask}</button>
        </div>
      ) : null}
      {note ? <p role="status" data-edit-asked="" style={{ ...line, color: C.ink, marginTop: 'var(--s-2)' }}>{noWidow(note)}</p> : null}
      {error ? <p role="alert" data-edit-error="" style={{ ...line, color: C.danger, marginTop: 'var(--s-2)' }}>{noWidow(error)}</p> : null}

      {/* A sample applicant (lib/onboarding) has nobody to email: the button says so, and no confirm opens. */}
      <SampleNote line={sampleLine} onClose={() => setSampleLine('')} />
      <Sheet open={sheet} onClose={() => { if (!busy) setSheet(false); }} role="alertdialog" label={EDIT_COPY.sheetTitle(who)} busy={busy} maxWidth={480}>
        <div data-edit-sheet="" style={{ padding: '4px 20px 20px' }}>
          <h3 data-sheet-drag="" style={{ fontSize: 18, fontWeight: 800, color: C.ink, letterSpacing: '-0.015em', marginBottom: 8, textWrap: 'balance' }}>{noWidow(EDIT_COPY.sheetTitle(who))}</h3>
          {EDIT_COPY.sheetWhat.map((para) => <p key={para(who)} style={{ fontSize: 14, color: C.inkSoft, lineHeight: 1.55, marginBottom: 8, textWrap: 'balance' }}>{noWidow(para(who))}</p>)}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
            {/* The one control that sends the email. Ink, not red: nothing in this block is red. Never Trent's.
                Each label stays whole on its one line, and the two share the row at 320. */}
            <button type="button" data-trent="listing.confirmFresh" data-edit-confirm="" onClick={send} disabled={busy} autoFocus
              style={{ flex: '1 1 auto', whiteSpace: 'nowrap', background: busy ? C.busy : C.inkFill, color: C.onInk, border: `1px solid ${busy ? C.busy : C.inkFill}`, borderRadius: 'var(--btn-radius)', padding: '14px var(--gap-card)', fontSize: 15, fontWeight: 700, cursor: busy ? 'wait' : 'pointer', minHeight: 48, fontFamily: 'inherit' }}>
              <Pending busy={busy} label="Sending the email">{EDIT_COPY.confirm}</Pending>
            </button>
            <button type="button" onClick={() => setSheet(false)} disabled={busy}
              style={{ flex: '1 1 auto', whiteSpace: 'nowrap', background: 'transparent', color: C.inkSoft, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', padding: '14px var(--gap-card)', fontSize: 15, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', minHeight: 48, fontFamily: 'inherit' }}>
              {EDIT_COPY.cancel}
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
