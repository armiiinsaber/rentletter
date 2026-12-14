// components/onboarding/SampleTag.js  What marks the sample listing as a sample, and what its
// buttons do in place of acting (lib/onboarding/sampleData.js, lib/onboarding/sample.js):
//   SampleTag      the word Sample, on the listing, on every applicant and on the report. A
//                  square cornered, dashed outline in quiet ink: it is not a pill, not a tick, not
//                  red and not on ink, so it never reads as a status, as a verified label, as
//                  Employer confirmed or as Confirmed by Rentletter.
//   SampleNote     the sheet a sample's send and share buttons open: one plain line that it is
//                  a sample, and one button.
//   RemoveSample   Remove sample listing, a real button with a confirm step. Once removed the
//                  sample does not come back.
import { useState } from 'react';
import { C } from '../theme';
import { ConfirmSheet } from '../ui';
import Sheet from '../Sheet';
import { noWidow } from '../../lib/typeset';
import { SAMPLE_TAG } from '../../lib/onboarding/sampleData';

export function SampleTag({ style = null }) {
  return (
    <span data-sample-tag="" style={{ display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 8px', border: `1px dashed ${C.inkMute}`, borderRadius: 4, background: 'transparent', color: C.inkSoft, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', lineHeight: 1, whiteSpace: 'nowrap', flexShrink: 0, ...(style || {}) }}>{SAMPLE_TAG}</span>
  );
}

export function SampleNote({ line = '', onClose }) {
  return (
    <Sheet open={!!line} onClose={onClose} role="dialog" label="This is a sample" maxWidth={480}>
      <div data-sample-note="" style={{ padding: '4px 20px 20px' }}>
        <h3 data-sheet-drag="" style={{ fontSize: 18, fontWeight: 800, color: C.ink, letterSpacing: '-0.015em', marginBottom: 8 }}>This is a sample</h3>
        <p data-sample-line="" style={{ fontSize: 14, color: C.inkSoft, lineHeight: 1.55, marginBottom: 18, textWrap: 'balance' }}>{line ? noWidow(line) : ''}</p>
        <button type="button" className="ds-btn ds-btn-ink" onClick={onClose} autoFocus data-sample-ok="" style={{ width: '100%', minHeight: 48 }}>Got it</button>
      </div>
    </Sheet>
  );
}

export const REMOVE_SAMPLE = Object.freeze({
  button: 'Remove sample listing',
  title: 'Remove the sample listing?',
  body: 'The sample listing, its three sample applicants and their sample documents are removed. It does not come back.',
  failed: 'The sample was not removed. Try again.',
});

export function RemoveSample({ onRemoved, className = 'ds-btn ds-btn-line' }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const remove = async () => {
    if (busy) return;
    setBusy(true); setNote('');
    let ok = false;
    try { const r = await fetch('/api/onboarding/sample', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remove' }) }); ok = r.ok; } catch (e) { ok = false; }
    setBusy(false);
    if (!ok) { setNote(REMOVE_SAMPLE.failed); return; }
    setAsking(false);
    if (onRemoved) onRemoved();
  };
  return (
    <>
      <button type="button" className={className} onClick={() => { setNote(''); setAsking(true); }} data-remove-sample="" data-trent="dash.removeSample">{REMOVE_SAMPLE.button}</button>
      <ConfirmSheet open={asking} danger title={REMOVE_SAMPLE.title} body={REMOVE_SAMPLE.body} confirmLabel={REMOVE_SAMPLE.button} cancelLabel="Keep it" busy={busy} busyLabel="Removing the sample"
        onConfirm={remove} onCancel={() => { if (!busy) setAsking(false); }}
        footer={note ? <p role="alert" data-remove-sample-note="" style={{ margin: '12px 0 0', fontSize: 14, color: C.danger, lineHeight: 1.5 }}>{note}</p> : null} />
    </>
  );
}
