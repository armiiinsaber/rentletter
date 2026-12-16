// components/dashboard/ApplicantDocIntel.js
// Document matching, the second item of the open card's Verification section
// (components/verification/VerificationSection.js), under its own label. With no documents read
// yet it says so in one plain line, with Add documents, a real button that opens the realtor's own
// upload in the fold below.
// The document panel: "Documents" over its facts as pills ("4 read", "income
// and employer on the letter"), with Send again while a request waits, the Documents held list, and a 44px fold
// "What the documents say" (closed by default) holding the comparison rows in the checklist's
// words, the documents read, the realtor's own upload (up to 6 files, one request per file, one
// finalize), the landlord confirmation and the archive controls. Real dashboard only (it calls
// the API). The request itself is automatic at submission; its state is on the collapsed card.
import { useState, useRef, useEffect } from 'react';
import { SET_SENTENCE_REALTOR } from '../../lib/documentSet';
import { documentsLine } from '../../lib/documentsLine';
import { C, R } from '../theme';
import { Icon, StatusPills, StackedLines } from '../ui';
import DocIntelReport from './DocIntelReport';
import { editedAfterVerification, fmtShort } from '../../lib/profileEdits';
import { useAdapter } from '../../lib/dashboardAdapter';
import { RETENTION_DAYS, daysUntil } from '../../lib/documentRetention';
import { Pending } from '../brand/Loader';
import { useProvince } from './RealtorClock';
import { formatListingDate, MEDIUM_DATE } from '../../lib/dates';
import { VERIFICATION_COPY, VerificationLabel, VerificationIdle } from '../verification/VerificationSection';

const MAX = 6;
const OK_MIME = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_FILE = 3 * 1024 * 1024; // on disk; about 4MB encoded, one request each, under Vercel's body cap

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result || ''); resolve(s.slice(s.indexOf(',') + 1)); };
    r.onerror = () => reject(new Error('read failed'));
    r.readAsDataURL(file);
  });
}

// The files held for this applicant (applicant.storedDocuments): kind, who uploaded, when, the
// day they go, a View button each, and one Delete all with a confirm step. Once nothing is live
// the section reads "Deleted Sep 2 · by you" or "Deleted Sep 16 · expired". Not rendered when
// the list is null (db/documents.sql not run) or empty.
function HeldDocuments({ docs, realtorName, onView, onDeleteAll }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  // On the realtor's province's clock (RealtorClock.js, lib/dates.js).
  const province = useProvince();
  const fmt = (iso) => formatListingDate(iso, province);
  const cap = (s) => { const t = String(s || 'document'); return t.charAt(0).toUpperCase() + t.slice(1); };
  const live = docs.filter((d) => !d.deletedAt);
  const gone = docs.filter((d) => d.deletedAt).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  const byLabel = (by) => (by === 'expired' ? 'expired' : by === 'reanalyze' ? 'replaced by a new analysis' : !by || by === 'You' || by === realtorName ? 'by you' : `by ${by}`);
  // A file kept far past the retention days is a sample listing's (lib/onboarding/sample.js): it
  // stays as long as the sample does, so it carries no day.
  const goes = (d) => { const n = daysUntil(d.expiresAt); if (n > 366) return 'Sample file'; return n === 0 ? 'Deleted today' : n === 1 ? 'Deleted tomorrow' : `Deleted in ${n} days`; };
  const view = async (d) => { if (busy) return; setBusy(d.id); setErr(''); const e = await onView?.(d); if (e) setErr(e); setBusy(''); };
  const del = async () => { if (busy) return; setBusy('delete'); setErr(''); const e = await onDeleteAll?.(); if (e) setErr(e); else setConfirm(false); setBusy(''); };
  const heading = <div style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute, marginBottom: 'var(--s-1)' }}>Documents held</div>;
  const btn44 = { minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: R.ctrl, fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', padding: '0 var(--s-3)' };
  if (!live.length) {
    const last = gone[0];
    return (
      <div style={{ marginTop: 'var(--s-3)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
        {heading}
        {last ? <StatusPills label="Documents removed" items={[`Deleted ${fmt(last.deletedAt)}`, byLabel(last.deletedBy)]} /> : <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4 }}>None held</div>}
      </div>
    );
  }
  return (
    <div style={{ marginTop: 'var(--s-3)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
      {heading}
      <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, marginBottom: 'var(--s-2)', lineHeight: 1.4 }}>Only you can view these. Each view is logged. Gone after {RETENTION_DAYS} days or when you delete them.</div>
      <div style={{ border: `1px solid ${C.rule}`, borderRadius: R.card, overflow: 'hidden' }}>
        {live.map((d, i) => (
          <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', padding: 'var(--s-2) var(--s-3)', borderTop: i ? `1px solid ${C.rule}` : 'none' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.ink, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{cap(d.kind)}</div>
              <StatusPills label="Document" items={[d.uploadedBy === 'tenant' ? 'from tenant' : 'you', fmt(d.uploadedAt), goes(d)]} style={{ marginTop: 'var(--s-1)' }} />
            </div>
            <button type="button" onClick={() => view(d)} disabled={!!busy} aria-label={`View ${d.kind}`} style={{ ...btn44, minWidth: 64, background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, opacity: busy === d.id ? 0.6 : 1 }}><Pending busy={busy === d.id} label={`Opening ${d.kind}`}>View</Pending></button>
          </div>
        ))}
      </div>
      {!confirm ? (
        <button data-destructive="" type="button" onClick={() => { setConfirm(true); setErr(''); }} className="ds-btn ds-btn-line" style={{ marginTop: 'var(--s-2)' }}>Delete all documents</button>
      ) : (
        <div className="rl-ctrl-row" style={{ marginTop: 'var(--gap-card)' }}>
          <span style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, flex: '1 1 160px' }}>Delete {live.length === 1 ? 'this document' : `these ${live.length} documents`} now? The analysis stays.</span>
          <button type="button" onClick={del} disabled={busy === 'delete'} style={{ ...btn44, background: C.inkFill, color: C.onInk, border: 'none', opacity: busy === 'delete' ? 0.7 : 1 }}><Pending busy={busy === 'delete'} label="Deleting the documents" tone="ink">Delete</Pending></button>
          <button type="button" onClick={() => setConfirm(false)} disabled={busy === 'delete'} style={{ ...btn44, background: 'transparent', color: C.ink, border: `1px solid ${C.ruleDark}` }}>Cancel</button>
        </div>
      )}
      {err ? <div role="alert" style={{ marginTop: 'var(--s-1)', fontSize: 'var(--t-body-2)', color: C.danger }}>{err}</div> : null}
    </div>
  );
}

export default function ApplicantDocIntel({ listingId, linkId, applicationId, applicantName, initialVerifications, initialArchived, onSaved, profileUpdatedAt, heldDocuments, realtorName, onViewDocument, onDeleteDocuments, docRequest = null, focus = null, onAnalyzed }) {
  const adapter = useAdapter();
  const runs = Array.isArray(initialVerifications) ? initialVerifications : [];
  const [open, setOpen] = useState(false);
  // A deep link (?panel=documents) or an action item opens the panel.
  useEffect(() => { if (focus) setOpen(true); }, [focus]);
  const [files, setFiles] = useState([]); // File[]
  const [result, setResult] = useState(runs.length ? runs[runs.length - 1] : null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [textBusy, setTextBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // Feature 4 — archive / delete a completed analysis.
  const [archived, setArchived] = useState(Array.isArray(initialArchived) ? initialArchived : []);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [viewing, setViewing] = useState(null);       // an archived entry being viewed read-only
  const [managing, setManaging] = useState('');        // '' | 'archive' | 'delete' | 'delete-archived'
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchId, setConfirmArchId] = useState('');
  const inputRef = useRef(null);
  const hasReport = !!result;
  // "Edited after documents": the tenant changed their profile after this report ran.
  const edited = hasReport ? editedAfterVerification({ profile_updated_at: profileUpdatedAt }, [result]) : { edited: false };

  const addFiles = (incoming) => {
    setError('');
    const picked = Array.from(incoming || []);
    const next = [...files];
    for (const f of picked) {
      if (!OK_MIME.includes(f.type)) { setError('Only JPG, PNG, or PDF files.'); continue; }
      if (next.length >= MAX) { setError(`Up to ${MAX} documents at a time.`); break; }
      next.push(f);
    }
    if (next.length > MAX) next.length = MAX;
    const big = next.find((f) => f.size > MAX_FILE);
    if (big) { setError(`${big.name} is over 3MB. Each file goes up on its own, 3MB at most.`); return; }
    setFiles(next);
  };

  const removeFile = (i) => setFiles((p) => p.filter((_, idx) => idx !== i));

  const analyze = async () => {
    if (!files.length || analyzing) return;
    setAnalyzing(true); setError('');
    try {
      // One request per file (pages/api/applicants/analyze-file.js), then one finalize that
      // combines them and writes the row. No request carries more than one file.
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const one = await adapter.fetch('/api/applicants/analyze-file', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ listingId, linkId, applicationId, index: i, total: files.length, file: { name: f.name, type: f.type, data: await readAsBase64(f) } }),
        });
        const oj = await one.json().catch(() => ({}));
        if (!one.ok) { setError(oj?.error || `Could not read ${f.name}.`); setAnalyzing(false); return; }
      }
      const r = await adapter.fetch('/api/applicants/finalize-analysis', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId, linkId, applicationId }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j?.error || 'Could not analyze those documents.'); setAnalyzing(false); return; }
      setResult(j.result);
      setFiles([]);
      onSaved?.({ docVerifications: j.verifications, ...(j.held !== undefined ? { storedDocuments: j.held } : {}) });
      onAnalyzed?.(); // the card refetches this applicant: Fit, state, label and meter follow the new report
      if (j.saved === false) setError('Analysis ran but could not be saved, it may not persist on refresh.');
    } catch (e) {
      setError('Could not analyze those documents.');
    }
    setAnalyzing(false);
  };


  // Feature 4 — archive / delete the analysis (owner-auth, two-key bound). Archive moves the
  // active report into history; delete removes it permanently. Either way the applicant returns
  // to the clean pre-analysis state (re-upload or a fresh tenant request lands a new active report).
  const manage = async (action, archivedId) => {
    if (managing) return null;
    setManaging(action); setError('');
    try {
      const r = await adapter.fetch('/api/applicants/manage-analysis', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId, linkId, applicationId, action, archivedId }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j?.error || 'Could not update the analysis.'); setManaging(''); return null; }
      setManaging('');
      return j;
    } catch (e) {
      setError('Could not update the analysis.'); setManaging(''); return null;
    }
  };

  const archiveActive = async () => {
    const j = await manage('archive');
    if (!j) return;
    setArchived(j.docArchived || []);
    setResult(null); setFiles([]);
    onSaved?.({ docVerifications: j.docVerifications || [], docArchived: j.docArchived || [] });
    onAnalyzed?.();
  };

  const deleteActive = async () => {
    const j = await manage('delete');
    if (!j) return;
    setResult(null); setFiles([]); setConfirmDelete(false);
    setArchived(j.docArchived || archived);
    onSaved?.({ docVerifications: j.docVerifications || [], docArchived: j.docArchived || archived });
    onAnalyzed?.();
  };

  const deleteArchivedEntry = async (id) => {
    const j = await manage('delete-archived', id);
    if (!j) return;
    setArchived(j.docArchived || []);
    setConfirmArchId('');
    if (viewing && viewing.id === id) setViewing(null);
    onSaved?.({ docArchived: j.docArchived || [] });
  };

  const province = useProvince();
  const fmtDate = (iso) => {
    if (!iso) return 'earlier';
    return formatListingDate(iso, province, MEDIUM_DATE) || 'earlier';
  };

  // Stage 2: a SEPARATE landlord document summary for THIS applicant only, as a
  // branded PDF or paste-ready text. Reads the applicant's own saved analysis (two-key bound).
  const downloadConfirmPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true); setError('');
    try {
      const r = await adapter.fetch('/api/applicants/verify-confirm-pdf', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId, linkId, applicationId }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j?.error || 'Could not generate the document summary PDF.'); setPdfBusy(false); return; }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `documents-${String(applicantName || 'applicant').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.pdf`;
      document.body.appendChild(link); link.click(); link.remove();
      URL.revokeObjectURL(url);
    } catch (e) { setError('Could not generate the document summary PDF.'); }
    setPdfBusy(false);
  };
  const copyConfirmText = async () => {
    if (textBusy) return;
    setTextBusy(true); setError('');
    try {
      const r = await adapter.fetch('/api/applicants/verify-confirm-text', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId, linkId, applicationId }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j?.error || 'Could not generate the document summary text.'); setTextBusy(false); return; }
      await navigator.clipboard.writeText(j.text || '');
      setCopied(true); setTimeout(() => setCopied(false), 2200);
    } catch (e) { setError('Could not copy the document summary text.'); }
    setTextBusy(false);
  };

  // Send again: the document request email, through the same route the old request box used.
  const [sending, setSending] = useState(false);
  const [sentNote, setSentNote] = useState('');
  const sendAgain = async () => {
    if (sending) return;
    setSending(true); setError(''); setSentNote('');
    try {
      const r = await adapter.fetch('/api/applicants/request-documents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId, linkId, applicationId, sendEmail: true, renew: false }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setError(j?.error || 'Could not send the request.'); else setSentNote(j.emailed ? `Sent to ${j.tenantEmail || 'the tenant'}` : (j.emailError || 'Could not email; the link is on file.'));
    } catch (e) { setError('Could not send the request.'); }
    setSending(false);
  };
  const { line: docLine, canSendAgain } = documentsLine(result ? [result] : [], docRequest);
  const ghostBtn = { minHeight: 44, background: 'transparent', border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.inkSoft, cursor: 'pointer' };
  const secondaryBtn = { minHeight: 44, background: 'transparent', border: `1px solid ${C.ruleDark}`, color: C.ink, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 'var(--s-1)' };
  const destOutlineBtn = { minHeight: 44, background: 'transparent', border: `1px solid ${C.ink}`, color: C.ink, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer' };
  const destSolidBtn = { minHeight: 44, background: C.inkFill, color: C.onInk, border: 'none', borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 'var(--s-1)' };

  return (
    <div data-verification-item="matching" style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
      <VerificationLabel>{VERIFICATION_COPY.matching}</VerificationLabel>
      {/* The one line, and Send again while a request waits with nothing arrived. */}
      <div className="rl-ctrl-row" style={{ minHeight: 44, marginTop: 'var(--s-1)' }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 700, lineHeight: 'var(--lh-body)' }}>{docLine.split(' · ')[0]}</div>
          {/* What was read, a line each ("income and employer on pay stubs" is wider than a pill on a phone). */}
          <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-1)' }}><StackedLines parts={docLine.split(' · ').slice(1)} /></div>
        </div>
        {canSendAgain && <button type="button" onClick={sendAgain} disabled={sending} className="ds-btn ds-btn-line"><Pending busy={sending} label="Sending the request again">Send again</Pending></button>}
      </div>
      {sentNote ? <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)' }}>{sentNote}</div> : null}
      {/* Not run yet: what it is, and the realtor's own way to start it. */}
      {!hasReport ? (
        <div data-matching-idle="">
          <VerificationIdle kind="matching" style={{ margin: 0 }} />
          {!open ? <div className="rl-ctrl-row" style={{ marginTop: 'var(--s-2)' }}><button type="button" data-matching-add="" className="ds-btn ds-btn-line" onClick={() => setOpen(true)}>{VERIFICATION_COPY.addDocuments}</button></div> : null}
        </div>
      ) : null}
      {edited.edited && (
        <div role="note" style={{ marginTop: 'var(--s-1)', fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>
          Edited after documents: {applicantName ? applicantName.split(' ')[0] : 'the applicant'} updated their profile on {fmtShort(edited.editedAt, province)}, after these documents were read on {fmtShort(edited.analyzedAt, province)}. Read them again if the change matters.
        </div>
      )}

      {/* The held list, exactly as before. */}
      {Array.isArray(heldDocuments) && heldDocuments.length > 0 && (
        <HeldDocuments docs={heldDocuments} realtorName={realtorName} onView={onViewDocument} onDeleteAll={onDeleteDocuments} />
      )}

      {/* The fold: closed by default. */}
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        style={{ width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-2)', marginTop: 'var(--s-2)', background: 'transparent', border: 'none', borderTop: `1px solid ${C.rule}`, padding: 'var(--s-1) 0', cursor: 'pointer', font: 'inherit', color: C.ink }}>
        <span style={{ fontSize: 'var(--t-body-2)', fontWeight: 700 }}>What the documents say</span>
        <span className={`m-chev ${open ? 'open' : ''}`} aria-hidden="true" style={{ display: 'inline-flex', color: C.inkMute }}><Icon name="chevronD" size={16} /></span>
      </button>

      {/* Archived report, read-only view. */}
      {open && viewing && (
        <div style={{ marginTop: 'var(--s-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', flexWrap: 'wrap', marginBottom: 'var(--s-3)' }}>
            <span style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 800, color: C.paper, background: C.inkMute, padding: 'var(--s-1) var(--s-2)', borderRadius: R.pill, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Archived {fmtDate(viewing.archived_at)}{viewing.source === 'tenant' ? ', from the tenant' : ''}</span>
            <button onClick={() => setViewing(null)} style={{ ...ghostBtn, color: C.ink }}>← Back</button>
          </div>
          <DocIntelReport result={viewing.report} />
        </div>
      )}

      {open && !viewing && (
        <div style={{ marginTop: 'var(--s-3)' }}>
          {error && <div style={{ marginTop: 'var(--s-2)', fontSize: 'var(--t-body-2)', color: C.danger }}>{error}</div>}

          {/* What the documents say, then the documents read. */}
          {hasReport && <DocIntelReport result={result} />}
          {!hasReport && <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)' }}>No documents read yet. Add them below, or wait for the applicant's upload.</div>}

          {/* The realtor's own upload. */}
          <div style={{ marginTop: 'var(--s-3)' }}>
          {/* Uploader */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
            onClick={() => inputRef.current?.click()}
            style={{ border: `1.5px dashed ${dragOver ? C.red : C.ruleDark}`, background: dragOver ? C.redTint : C.paper, borderRadius: R.card, padding: 'var(--s-4) var(--s-4)', textAlign: 'center', cursor: 'pointer' }}>
            <input ref={inputRef} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx" style={{ display: 'none' }}
              onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.ink }}>Drop documents here or click to choose</div>
            <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, marginTop: 'var(--s-1)' }}>{SET_SENTENCE_REALTOR} Up to {MAX} files, JPG, PNG or PDF, 3MB each</div>
          </div>

          {files.length > 0 && (
            <div style={{ marginTop: 'var(--s-2)', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--s-1)' }}>
              {files.map((f, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', background: C.paperDeep, border: `1px solid ${C.rule}`, borderRadius: R.ctrl, padding: 'var(--s-2) var(--s-3)' }}>
                  <span style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>{f.name}</span>
                  <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute }}>{(f.size / 1024 / 1024).toFixed(1)}MB</span>
                  <button data-destructive="" onClick={(e) => { e.stopPropagation(); removeFile(i); }} aria-label="Remove"
                    style={{ background: 'transparent', border: 'none', color: C.inkMute, cursor: 'pointer', fontSize: 'var(--t-body)', lineHeight: 1, padding: 0 }}>×</button>
                </div>
              ))}
            </div>
          )}

          <div className="rl-ctrl-row" style={{ marginTop: 'var(--gap-card)' }}>
            <button onClick={analyze} disabled={!files.length || analyzing}
              style={{ minHeight: 44, background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, fontFamily: 'inherit', cursor: !files.length || analyzing ? 'default' : 'pointer', opacity: !files.length || analyzing ? 0.55 : 1, display: 'inline-flex', alignItems: 'center', gap: 'var(--s-2)' }}>
              <Pending busy={analyzing} label={`Reading ${files.length} document${files.length === 1 ? '' : 's'}`}>{hasReport ? 'Analyze again' : `Analyze ${files.length || ''} document${files.length === 1 ? '' : 's'}`.trim()}</Pending>
            </button>
            <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute }}>Held for your review. Deleted in {RETENTION_DAYS} days or when you delete them.</span>
          </div>

          </div>

          {/* The landlord confirmation and the archive controls, for a read report. */}
          {hasReport && (
            <div>

              {/* Stage 2 · SEPARATE landlord confirmation for THIS applicant only (PDF + text). */}
              <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 800, color: C.ink, marginBottom: 'var(--s-1)' }}>Document summary for the landlord</div>
                <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 1.5, marginBottom: 'var(--s-2)' }}>Send the landlord what the documents say about <strong style={{ color: C.inkSoft }}>{applicantName || 'this applicant'}</strong> only, separate from the ranked shortlist.</div>
                <div className="rl-ctrl-row">
                  <button onClick={downloadConfirmPdf} disabled={pdfBusy}
                    style={{ background: C.inkFill, color: C.onInk, border: 'none', borderRadius: 'var(--btn-radius)', padding: 'var(--s-2) var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: pdfBusy ? 'wait' : 'pointer', opacity: pdfBusy ? 0.7 : 1, display: 'inline-flex', alignItems: 'center', gap: 'var(--s-2)' }}>
                    <Pending busy={pdfBusy} label="Preparing the PDF" tone="ink">Download PDF</Pending>
                  </button>
                  <button onClick={copyConfirmText} disabled={textBusy}
                    style={{ background: 'transparent', color: C.ink, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', padding: 'var(--s-2) var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: textBusy ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 'var(--s-2)' }}>
                    {copied ? '✓ Copied' : <Pending busy={textBusy} label="Preparing the text">Copy text</Pending>}
                  </button>
                </div>
              </div>

              {/* Archive / delete this applicant's active analysis (Feature 4). */}
              <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                {!confirmDelete ? (
                  <div className="rl-ctrl-row">
                    <button onClick={archiveActive} disabled={!!managing} style={{ ...secondaryBtn, opacity: managing ? 0.6 : 1 }}>
                      <Pending busy={managing === 'archive'} label="Archiving the analysis">Archive</Pending>
                    </button>
                    <button data-destructive="" onClick={() => { setConfirmDelete(true); setError(''); }} disabled={!!managing} style={{ ...destOutlineBtn, opacity: managing ? 0.6 : 1 }}>
                      Delete
                    </button>
                    <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, minWidth: 0 }}>Archive keeps a copy in history. Delete removes it permanently.</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.5 }}>Delete this analysis? This can’t be undone.</span>
                    <button onClick={deleteActive} disabled={managing === 'delete'} style={destSolidBtn}>
                      <Pending busy={managing === 'delete'} label="Deleting the analysis" tone="ink">Delete</Pending>
                    </button>
                    <button onClick={() => setConfirmDelete(false)} disabled={!!managing} style={{ ...ghostBtn }}>
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Archived analyses (collapsed), view-only history, each with a permanent delete. */}
          {archived.length > 0 && (
            <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
              <button onClick={() => setArchiveOpen((o) => !o)}
                style={{ ...ghostBtn, color: C.inkSoft, display: 'inline-flex', alignItems: 'center', gap: 'var(--s-2)' }}>
                <Icon name="list" size={13} color={C.inkSoft} /> Archived analyses ({archived.length})
                <span aria-hidden="true" style={{ color: C.inkMute }}>{archiveOpen ? '▲' : '▼'}</span>
              </button>
              {archiveOpen && (
                <div style={{ marginTop: 'var(--s-2)', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--s-2)' }}>
                  {archived.map((entry) => (
                    <div key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', flexWrap: 'wrap', background: C.paperDeep, border: `1px solid ${C.rule}`, borderRadius: R.ctrl, padding: 'var(--s-2) var(--s-3)' }}>
                      <StatusPills label="Archived report" items={['Archived', fmtDate(entry.archived_at), entry.source === 'tenant' ? 'tenant upload' : null]} style={{ flex: 1, minWidth: 0 }} />
                      <button onClick={() => setViewing(entry)} style={{ ...ghostBtn, padding: 'var(--s-1) var(--s-3)', color: C.ink }}>View</button>
                      {confirmArchId === entry.id ? (
                        <span style={{ display: 'inline-flex', gap: 'var(--s-1)', alignItems: 'center' }}>
                          <button data-destructive="" onClick={() => deleteArchivedEntry(entry.id)} disabled={managing === 'delete-archived'} style={{ ...destSolidBtn, padding: 'var(--s-1) var(--s-3)' }}>
                            <Pending busy={managing === 'delete-archived'} label="Deleting the archived report" tone="ink">Delete</Pending>
                          </button>
                          <button onClick={() => setConfirmArchId('')} style={{ ...ghostBtn, padding: 'var(--s-1) var(--s-3)' }}>Cancel</button>
                        </span>
                      ) : (
                        <button data-destructive="" onClick={() => { setConfirmArchId(entry.id); setError(''); }} style={{ ...destOutlineBtn, padding: 'var(--s-1) var(--s-3)' }}>Delete</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
