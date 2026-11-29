// The screening checklist. Seven rows: six screenable tenancy facts, what the applicant said,
// what the documents said (the same reading Fit uses, lib/fitScore.js readVerification), and
// the realtor's own confirmation; then Credit, the report the applicant shared themselves
// (lib/creditShared.js), shown as plain text under the reserved label "credit shared by
// applicant", or "No credit report shared" in the same tone as any other optional item. Nothing
// in that row moves Fit and nothing in it can read verified. The realtor verifies; the product
// makes it quick.
//
// Confirmations are written through POST /api/applicants/confirm (entitlement gated, ownership
// checked) into listing_applicants.confirmations (db/screening.sql). The tap is optimistic and
// reverts on error; `onChange` hands the new object up so the card recomputes Fit at once.
//
// OHRC and BC Code: every row is a screenable fact (identity, income, employer, previous
// landlord, references, rent share). No occupants, no household, no reason for moving, no free text.
// The previous landlord can also answer six closed questions by email (Ask by email, /ref/{token});
// the answers show under the row and count as a confirmation, never as a number.
import { clampCap } from '../../lib/listingForm';
import React, { useState, useEffect } from 'react';
import { C, R } from '../theme';
import { Icon, StatusPills, StackedLines, LabelValue } from '../ui';
// "Said: a · b" reads "Said: a, b". A value of one or two words is one unit (noWidow ties the last two
// words), so where it does not fit beside its label the label would stand alone on its line: below
// 345px the label then goes above the value (components/ui.js LabelValue). A longer value shares its
// first line with the label, as one line of text.
const labelled = (label, value) => {
  const v = String(value).split(' · ').join(', ');
  return v.trim().split(/\s+/).length <= 2 ? <LabelValue key={label} narrow label={`${label}:`} value={v} /> : `${label}: ${v}`;
};
import { useAdapter } from '../../lib/dashboardAdapter';
import { readVerification, fitLine } from '../../lib/fitScore';
import { incomeIsJoint, householdIncomeOf } from '../../lib/jointIncome';
import { applicantState, stateLabel } from '../../lib/applicantState';
import { isIdKind } from '../../lib/documentRetention';
import { answerSummary, emailIn, RESEND_AFTER_DAYS } from '../../lib/referenceQuestions';
import { creditLines } from '../../lib/creditShared';
import { partyConfirmKey, partyFacts } from '../../lib/parties';
import IntegrityChecks from './IntegrityChecks';
import { integrityOf } from '../../lib/documentIntegrity';
import { Pending } from '../brand/Loader';
import { notShared } from '../../lib/referredCopy';

const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '');
const money = (n) => (n != null && n !== '' && Number.isFinite(Number(n)) ? `$${Number(n).toLocaleString('en-CA')}` : null);
// The one line of guidance under the rows a realtor phones: the number must be the realtor's own.
const GUIDANCE = 'Use a number you find yourself, not one the applicant gave.';

export default function ScreeningChecklist({ applicant, listing, profile, onChange, onReference, heldDocuments, partyDocuments, onViewDocument }) {
  const adapter = useAdapter();
  const app = applicant.application || {};
  const fit = app.fit || null;
  const [conf, setConf] = useState(applicant.confirmations || {});
  useEffect(() => { setConf(applicant.confirmations || {}); }, [applicant.confirmations]);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  // A held ID document (government id, passport, licence) puts "View ID" beside Saw ID.
  const idDoc = (Array.isArray(heldDocuments) ? heldDocuments : []).find((d) => d && !d.deletedAt && isIdKind(d.kind)) || null;
  const [viewBusy, setViewBusy] = useState(false);
  const viewId = async () => { if (viewBusy || !idDoc) return; setViewBusy(true); setError(''); const e = await onViewDocument?.(idDoc); if (e) setError(e); setViewBusy(false); };
  const myName = String(profile?.full_name || '').trim() || 'You';
  // The previous landlord's six questions by email (lib/referenceQuestions.js): the request row
  // rides on the applicant as referenceResponse (pending or answered), written by the routes.
  const [refResp, setRefResp] = useState(applicant.referenceResponse || null);
  useEffect(() => { setRefResp(applicant.referenceResponse || null); }, [applicant.referenceResponse]);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const landlordEmail = emailIn(app.prev_landlord_contact);
  const pendingAge = refResp && refResp.status === 'pending' && refResp.sentAt ? (Date.now() - new Date(refResp.sentAt).getTime()) / 86400000 : null;
  const canAsk = !!landlordEmail && (!refResp || refResp.status !== 'pending' || (pendingAge != null && pendingAge >= RESEND_AFTER_DAYS));
  const sendAsk = async () => {
    if (sending) return;
    setSending(true); setError('');
    try {
      const r = await adapter.fetch('/api/references/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: applicant.linkId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not send that.');
      const next = j.response || { status: 'pending', sentTo: landlordEmail, sentAt: new Date().toISOString() };
      setRefResp(next); onReference?.(next); setAsking(false);
    } catch (e) { setError(e?.message || 'Could not send that.'); }
    finally { setSending(false); }
  };

  const report = applicant.docVerifications?.[0] || null;
  const v = readVerification(report);
  const hasDocs = v.state !== 'none';
  // The Identity Docs fact comes from the one label map (lib/applicantState.js STATE_LABELS.*.docs).
  const docsState = applicantState({ junction: applicant, verification: report }).state;
  const nameFact = !hasDocs ? stateLabel('new', 'docs') : (v.state === 'ok' ? (stateLabel(docsState, 'docs') || stateLabel('checked', 'docs')) : stateLabel('mismatch', 'docs'));
  // The found string is the arithmetic, not a bare number: "$3,541.67 semi monthly × 24 from 2 of 3 stubs".
  // A close figure (within 15%) is shown with both figures and the explanation; it is not a contradiction.
  const incomeFact = !hasDocs ? 'none' : v.incomeMatched ? `${v.incomeExplanation || (v.incomeFound != null ? money(v.incomeFound) : 'income')} matches` : v.incomeClose ? `${v.incomeExplanation}, close to stated` : v.incomeExplanation ? `${v.incomeExplanation}, did not match` : 'did not match';
  // The Employer row: matched or not, the letter's start date, and what lower sources list (a credit
  // report's employer line is historical and never compared, lib/documentAuthority.js).
  const employerFact = !hasDocs ? 'none' : `${v.employerMatched ? 'matched' : 'not matched'}${v.employerSince ? ` · ${v.employerSince}` : ''}`;
  const alsoSeen = hasDocs && Array.isArray(v.employerAlsoSeen) ? v.employerAlsoSeen : [];
  const maxPct = clampCap(listing?.pref_rent_to_income_max_pct); // 25 to 50; a null cap reads 40
  const refs = Array.isArray(app.references) ? app.references.filter((r) => r && (r.name || r.contact || r.phone || r.email)).length : 0;
  const said = (parts) => parts.map((p) => String(p || '').trim()).filter(Boolean).join(', ');
  // The previous landlord's contact: an email and a phone go on separate lines, so a number never
  // wraps in the middle.
  const contactLines = (raw) => { const t = String(raw || '').trim(); if (!t) return []; const email = (t.match(/\S+@\S+/) || [])[0]; const rest = email ? t.replace(email, '').replace(/^[\s·,;|]+|[\s·,;|]+$/g, '') : t; return [email, rest].filter(Boolean); };

  const toggle = async (key) => {
    if (busy) return;
    const prev = conf;
    const on = !conf[key];
    const next = { ...conf };
    if (on) next[key] = { at: new Date().toISOString(), by: myName }; else delete next[key];
    setConf(next); onChange?.(next); setBusy(key); setError('');
    try {
      const r = await adapter.fetch('/api/applicants/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: applicant.linkId, key, on }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not save that.');
      const saved = j.confirmations && typeof j.confirmations === 'object' ? j.confirmations : next;
      setConf(saved); onChange?.(saved);
    } catch (e) {
      setConf(prev); onChange?.(prev); setError(e?.message || 'Could not save that.');
    } finally { setBusy(null); }
  };

  const rows = [
    { key: 'id', title: 'Identity', said: app.full_name || 'no name given', docs: nameFact, verb: 'Saw ID' },
    // The tap records a call to the employer and nothing about the income, so under the title Income
    // the mark reads Called with its date, never Confirmed: what was confirmed is the employer, and
    // the Employer row below says so. (Employer confirmed with a date is 191px wide and the button
    // has 162px on a 320 screen, where it wrapped with one word alone on a line.)
    { key: 'employer', title: 'Income', said: app.annual_income ? `${money(householdIncomeOf(app))} a year${incomeIsJoint(app) ? ' (joint)' : ''}` : 'no income given', docs: incomeFact, verb: 'Called employer', done: 'Called' },
    { key: 'employer', title: 'Employer', said: said([app.employer, app.job_title]) || 'no employer given', docs: employerFact, verb: 'Called employer', sameAsAbove: true, also: alsoSeen, note: GUIDANCE },
    { key: 'landlord', title: 'Previous landlord', said: app.prev_landlord_name || 'none given', second: app.prev_landlord_name && app.prev_landlord_contact ? contactLines(app.prev_landlord_contact) : null, docs: null, verb: 'Called landlord' , note: GUIDANCE },
    { key: 'reference', title: 'References', said: notShared(app, 'references') ? 'not shared' : refs ? `${refs} on file` : 'none', docs: null, verb: 'Called a reference' },
    { key: null, title: 'Rent share', said: fit ? `${fit.ratio}% of income · your max ${maxPct}%` : 'unknown, no income or rent', docs: null },
    // Credit: the applicant's own report, read and shown, never scored (lib/creditShared.js).
    { key: null, title: 'Credit', credit: creditLines(report) },
    // Document checks: whether the documents agree with themselves (lib/documentIntegrity.js), each a
    // check docs item with its document and one tap for a new copy. Shown only when there is one.
    ...((() => { const ic = integrityOf(report); return ic.flags.length || ic.notes.length ? [{ key: null, title: 'Document checks', integrity: true }] : []; })()),
    // One row per party (lib/parties.js): what they stated, what their documents said, and the
    // realtor's own call to their employer. The mark reads Called with its date, as the Income
    // row's does: only the Employer row says Confirmed.
    ...(Array.isArray(applicant.parties) ? applicant.parties.map((p) => {
      const pv = readVerification(p.docVerifications && p.docVerifications[0] ? p.docVerifications[0] : null);
      const pDocs = pv.state === 'none' ? 'none' : pv.state !== 'ok' ? 'name did not match' : pv.incomeMatched ? `${pv.incomeExplanation || 'income'} matches` : pv.incomeClose ? `${pv.incomeExplanation}, close to stated` : pv.incomeMismatch ? 'did not match' : 'nothing matched';
      const notIn = p.status !== 'submitted';
      // That party's document checks, the same as the primary's, read from the party's own report.
      const pic = notIn ? { flags: [], notes: [] } : integrityOf(p.docVerifications && p.docVerifications[0] ? p.docVerifications[0] : null);
      return { key: notIn ? null : partyConfirmKey(p.id), title: `${p.roleLabel}: ${p.name}`, label: `${p.roleLabel}:`, name: p.name, said: notIn ? (p.status === 'declined' ? 'declined' : p.status === 'withdrawn' ? 'withdrew' : 'form not in yet') : (partyFacts(p, conf).slice(0, 3).join(', ') || 'no income given'), docs: notIn ? null : pDocs, verb: 'Called employer', done: 'Called', party: p.id, partyChecks: pic.flags.length || pic.notes.length ? p : null };
    }) : []),
  ];

  const btn = () => ({
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--s-1)', minHeight: 44, minWidth: 156, padding: '0 var(--gap-card)',
    borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
    background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`,
  });

  return (
    <div id={`checklist-${applicant.linkId}`} style={{ marginTop: 'var(--s-4)', scrollMarginTop: 'max(72px, calc(var(--ds-bar-h, 0px) + 16px))' }}>
      <div style={{ marginBottom: 'var(--s-2)' }}>
        <div style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute }}>Screening checklist</div>
        <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-1)', textWrap: 'balance' }}>We match the documents, and you verify the facts.</div>
        {/* Fit v2 (docs/fit-v2.md): the number over what was assessed, the one coverage line, and the
            check docs items, which are shown here and never subtracted. */}
        {fit ? <div data-checklist-fit="" style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, marginTop: 'var(--s-2)', textWrap: 'balance' }}>{fitLine(fit)}{fit.incomplete ? `. ${fit.incomplete.next}` : fit.notAssessedLine ? `. ${fit.notAssessedLine}` : ''}</div> : null}
        {fit && Array.isArray(fit.flags) && fit.flags.length ? <StatusPills label="Check docs" items={fit.flags.map((f) => f.text)} style={{ marginTop: 'var(--s-1)' }} /> : null}
      </div>
      <div style={{ border: `1px solid ${C.rule}`, borderRadius: R.card, background: C.paper, overflow: 'hidden' }}>
        {rows.map((row, i) => {
          const c = row.key ? conf[row.key] : null;
          const on = !!c;
          const shared = row.sameAsAbove;
          return (
            <div key={row.title} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--s-1) var(--s-3)', padding: 'var(--s-3) var(--s-3)', borderTop: i ? `1px solid ${C.rule}` : 'none' }}>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                {/* A party's line, "Co applicant: {name}". A line short enough to fit a 320 screen whole
                    (24 characters, "Co applicant: Jordan Lee") is one line of text. A longer one is a
                    label and its value (components/ui.js LabelValue): side by side where both fit, and
                    where they do not the label stands above the name, so a long name never leaves one
                    word alone on a line. */}
                <div data-checklist-title={row.party ? 'party' : undefined} style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.ink, lineHeight: 1.3, textWrap: 'balance' }}>{row.name && row.title.length > 24 ? <LabelValue label={row.label} value={row.name} /> : row.title}</div>
                <div data-credit-row={row.credit ? (row.credit.shared ? 'shared' : 'none') : undefined} style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, marginTop: 'var(--s-1)', overflowWrap: 'anywhere', textWrap: 'balance' }}>
                  {row.integrity
                    ? <IntegrityChecks applicant={applicant} listingId={listing?.id} heldDocuments={heldDocuments} onViewDocument={onViewDocument} />
                    : row.credit
                    ? <StackedLines parts={[row.credit.label, ...row.credit.lines]} />
                    : <StackedLines parts={[labelled('Said', row.said), row.docs != null ? labelled('Docs', row.docs) : null]} />}
                </div>
                {Array.isArray(row.also) && row.also.length ? row.also.map((line) => <div key={line} style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, marginTop: 'var(--s-1)', overflowWrap: 'anywhere', textWrap: 'balance' }}>Also seen: {line}</div>) : null}
                {row.note ? <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 1.4, marginTop: 'var(--s-1)', textWrap: 'balance' }}>{row.note}</div> : null}
                {row.key === 'landlord' && refResp && refResp.status === 'pending' ? <StatusPills label="Reference" items={[`Asked ${shortDate(refResp.sentAt)}`, 'no answer yet']} style={{ marginTop: 'var(--s-1)' }} /> : null}
                {row.key === 'landlord' && refResp && refResp.status === 'answered' ? (
                  <div style={{ marginTop: 'var(--s-1)' }}>
                    {/* The answers are short sentences, a line each: a 28px pill would cut "When: Mar 2018 to Aug 2026" on a phone. */}
                    <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 1.4 }}><StackedLines parts={String(answerSummary(refResp.answers) || '').split(' · ')} /></div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s-1)', fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, marginTop: 2 }}><Icon name="check" size={14} color={C.red} strokeWidth={2.5} /><span>Answered {shortDate(refResp.answeredAt)}</span></div>
                  </div>
                ) : null}
                {row.key === 'landlord' && asking ? (
                  <div style={{ marginTop: 'var(--s-2)', padding: 'var(--s-2) var(--s-3)', background: C.paperDeep, borderRadius: R.ctrl }}>
                    <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 1.4, overflowWrap: 'anywhere', textWrap: 'balance' }}>Six closed questions go to <span style={{ fontWeight: 700 }}>{landlordEmail}</span>. Nothing goes to {String(app.full_name || 'the applicant').split(/\s+/)[0]}.</div>
                    <div className="rl-ctrl-row" style={{ marginTop: 'var(--gap-card)' }}>
                      <button type="button" onClick={sendAsk} disabled={sending} style={{ ...btn(false), minWidth: 0, opacity: sending ? 0.7 : 1 }}><Pending busy={sending} label="Sending the questions">Send</Pending></button>
                      <button type="button" onClick={() => setAsking(false)} disabled={sending} style={{ minHeight: 44, padding: 0, background: 'transparent', border: 'none', color: C.inkSoft, fontSize: 'var(--t-body-2)', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
                    </div>
                  </div>
                ) : null}
                {Array.isArray(row.second) && row.second.length ? row.second.map((line) => <div key={line} style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, overflowWrap: 'anywhere', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{line}</div>) : null}
              </div>
              {row.key && !shared ? (
                <div className="rl-ctrl-row" style={{ minWidth: 0, maxWidth: '100%' }}>
                  <button type="button" onClick={() => toggle(row.key)} disabled={busy === row.key} aria-pressed={on}
                    aria-label={on ? `${row.verb}, confirmed ${shortDate(c.at)}. Tap to undo.` : row.verb}
                    style={{ ...btn(on), opacity: busy === row.key ? 0.7 : 1 }}>
                    <Pending busy={busy === row.key} label={`Saving ${row.verb}`}>{on ? <><Icon name="check" size={14} color={C.red} strokeWidth={2.5} /><span>{row.done || 'Confirmed'} {shortDate(c.at)}</span></> : row.verb}</Pending>
                  </button>
                  {row.key === 'landlord' && landlordEmail && !asking && (!refResp || refResp.status !== 'pending') ? (
                    <button type="button" onClick={() => setAsking(true)} style={{ ...btn(false), minWidth: 0 }}>Ask by email</button>
                  ) : null}
                  {row.key === 'landlord' && refResp && refResp.status === 'pending' && canAsk && !asking ? (
                    <button type="button" onClick={() => setAsking(true)} style={{ minHeight: 44, padding: 0, background: 'transparent', border: 'none', color: C.ink, fontSize: 'var(--t-body-2)', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit' }}>Send again</button>
                  ) : null}
                  {row.key === 'id' && idDoc ? (
                    <button type="button" onClick={viewId} disabled={viewBusy} style={{ minHeight: 44, padding: 0, background: 'transparent', border: 'none', color: C.ink, fontSize: 'var(--t-body-2)', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', opacity: viewBusy ? 0.6 : 1 }}><Pending busy={viewBusy} label="Opening the ID">View ID</Pending></button>
                  ) : null}
                </div>
              ) : row.key && shared ? (
                <button type="button" onClick={() => toggle(row.key)} disabled={busy === row.key} aria-pressed={on}
                  aria-label={on ? `${row.verb}, confirmed ${shortDate(c.at)}. Tap to undo.` : row.verb}
                  style={{ ...btn(on), opacity: busy === row.key ? 0.7 : 1 }}>
                  <Pending busy={busy === row.key} label={`Saving ${row.verb}`}>{on ? <><Icon name="check" size={14} color={C.red} strokeWidth={2.5} /><span>{row.done || 'Confirmed'} {shortDate(c.at)}</span></> : row.verb}</Pending>
                </button>
              ) : null}
              {row.partyChecks ? (
                <div data-party-checks={row.partyChecks.id} style={{ flex: '1 1 100%', minWidth: 0, marginTop: 'var(--s-1)' }}>
                  <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.ink, lineHeight: 1.3 }}>Document checks</div>
                  <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, marginTop: 'var(--s-1)', overflowWrap: 'anywhere', textWrap: 'balance' }}>
                    <IntegrityChecks applicant={applicant} party={row.partyChecks} listingId={listing?.id} heldDocuments={(Array.isArray(partyDocuments) ? partyDocuments : []).filter((d) => d && String(d.partyId || '') === String(row.partyChecks.id))} onViewDocument={onViewDocument} />
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? <div role="alert" style={{ fontSize: 'var(--t-body-2)', color: C.danger, marginTop: 'var(--s-1)' }}>{error}</div> : null}
    </div>
  );
}
