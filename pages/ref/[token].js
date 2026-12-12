// /ref/[token]  The previous landlord's six questions. GET is READ ONLY: the row is read for the
// realtor's and the applicant's names and the state (open, expired, answered); nothing is
// written on a page load, since email link scanners open every link. The tap posts to
// /api/references/answer. Fixed, closed questions (lib/referenceQuestions.js), one pill per
// option, every question has Prefer not to say, no free text anywhere. Sandbox tokens
// (demo-ref-open, demo-ref-expired, demo-ref-answered) render without a database.
import { useState } from 'react';
import { isSandboxToken } from '../../lib/features';
import Head from 'next/head';
import { GlobalStyle, Wordmark } from '../../components/ui';
import { C, R } from '../../components/theme';
import { isSupabaseConfigured } from '../../lib/supabase/server';
import { getSupabaseAdminClient } from '../../lib/supabase/admin';
import { readRequest } from '../../lib/referenceStore';
import { QUESTIONS, MONTHS, PNS, visibleQuestions, referenceYears } from '../../lib/referenceQuestions';
import { listingYear } from '../../lib/dates';
import { Pending } from '../../components/brand/Loader';

export async function getServerSideProps(ctx) {
  const token = String(ctx.params?.token || '');
  const year = listingYear();
  const base = { token, year, realtorName: 'Sarah Chen', applicantName: 'Priya Sharma' };
  if (isSandboxToken(token)) { // sandbox first, no database
    if (token === 'demo-ref-expired') return { props: { ...base, state: 'expired' } };
    if (token === 'demo-ref-answered') return { props: { ...base, state: 'answered' } };
    return { props: { ...base, state: 'open' } };
  }
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { props: { token, year, state: 'unavailable', realtorName: null, applicantName: null } };
  try {
    const r = await readRequest(getSupabaseAdminClient(), token); // read only
    if (!r.found) return { props: { token, year, state: 'missing', realtorName: null, applicantName: null } };
    return { props: { token, year, state: r.answered ? 'answered' : r.expired ? 'expired' : 'open', realtorName: r.realtorName, applicantName: r.applicantName } };
  } catch (e) {
    console.error('[ref] failed:', e?.message || e);
    return { props: { token, year, state: 'unavailable', realtorName: null, applicantName: null } };
  }
}

const LINES = {
  answered: (who) => `Thank you. Your answers went to ${who}.`,
  expired: () => 'This link has expired.',
  missing: () => 'This link is not valid.',
  unavailable: () => 'We could not load that right now. Please try the link again in a moment.',
};

// The years offered count from the year the server read on Toronto's clock (lib/dates.js
// listingYear: the listing's province is not known to this page, and both provinces' evenings of
// December 31 are still that year there or an hour or three behind it), handed to the page as
// a prop, so the server and the landlord's browser, wherever it is, offer the same list.

export default function ReferencePage({ token, state, realtorName, applicantName, year }) {
  const years = referenceYears(Number.isInteger(year) ? year : listingYear());
  const [view, setView] = useState(state);
  const [answers, setAnswers] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = realtorName || 'The realtor';
  const first = String(applicantName || 'the applicant').trim().split(/\s+/)[0];
  const shown = visibleQuestions(answers);
  const set = (key, v) => setAnswers((a) => ({ ...a, [key]: v }));
  const when = answers.when && answers.when !== PNS ? answers.when : { from: {}, to: {} };
  const setWhen = (side, part, v) => setAnswers((a) => { const cur = a.when && a.when !== PNS ? a.when : { from: {}, to: {} }; return { ...a, when: { ...cur, [side]: { ...(cur[side] || {}), [part]: v ? Number(v) : undefined } } }; });
  const complete = shown.every((q) => (q.kind === 'range' ? answers.when === PNS || (when.from?.m && when.from?.y) || (when.to?.m && when.to?.y) : !!answers[q.key]));
  const submit = async () => {
    if (busy || !complete) return;
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/references/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, answers }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 410) { setView('expired'); return; }
      if (r.status === 409) { setView('answered'); return; }
      if (!r.ok) { setError(j?.error || 'Could not save that. Please try again.'); return; }
      setView('answered');
    } catch { setError('Could not save that. Please try again.'); }
    finally { setBusy(false); }
  };
  const pill = (on) => ({ minHeight: 44, padding: '0 var(--s-3)', background: on ? C.inkFill : 'transparent', color: on ? C.onInk : C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 999, fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' });
  const select = { minHeight: 44, fontSize: 16, padding: '0 var(--s-2)', border: `1.5px solid ${C.ink}`, borderRadius: R.ctrl, background: 'transparent', color: C.ink, fontFamily: 'inherit' };
  return (
    <>
      <Head><title>Rentletter</title><meta name="robots" content="noindex" /></Head>
      <GlobalStyle />
      <main style={{ minHeight: '100vh', background: C.paper, padding: 'var(--s-6) var(--s-4)', paddingTop: 'calc(var(--s-6) + env(safe-area-inset-top, 0px))' }}>
        <div style={{ maxWidth: 560, margin: '0 auto var(--s-5)' }}><a href="/" className="rl-mark" aria-label="Rentletter home"><Wordmark /></a></div>
        <div className="rl-card" style={{ maxWidth: 560, margin: '0 auto', padding: 'var(--card-pad)' }}>
          {view === 'open' ? (
            <>
              <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', marginBottom: 'var(--s-1)' }}>{who} asks:</div>
              <p style={{ fontSize: 'var(--t-body)', color: C.ink, fontWeight: 700, lineHeight: 'var(--lh-body)', margin: '0 0 var(--s-2)', textWrap: 'balance' }}>Six questions about {applicantName || 'the applicant'}&apos;s tenancy with you.</p>
              <p style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)', margin: '0 0 var(--s-4)', textWrap: 'balance' }}>One tap each. Every question has Prefer not to say. Nothing else is asked.</p>
              {shown.map((q, i) => (
                <div key={q.key} style={{ borderTop: `1px solid ${C.rule}`, padding: 'var(--s-3) 0' }}>
                  <div style={{ fontSize: 'var(--t-body)', color: C.ink, fontWeight: 600, lineHeight: 'var(--lh-body)', marginBottom: 'var(--s-2)', textWrap: 'balance' }}><span className="num" style={{ color: C.inkMute, marginRight: 'var(--s-2)' }}>{i + 1}</span>{q.text(first)}</div>
                  {q.kind === 'range' && answers.when !== PNS && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr', gap: 'var(--gap-card)', alignItems: 'center', marginBottom: 'var(--gap-card)' }}>
                      <span style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft }}>From</span>
                      <select aria-label="From month" value={when.from?.m || ''} onChange={(e) => setWhen('from', 'm', e.target.value)} style={select}><option value="">Month</option>{MONTHS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}</select>
                      <select aria-label="From year" value={when.from?.y || ''} onChange={(e) => setWhen('from', 'y', e.target.value)} style={select}><option value="">Year</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
                      <span style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft }}>To</span>
                      <select aria-label="To month" value={when.to?.m || ''} onChange={(e) => setWhen('to', 'm', e.target.value)} style={select}><option value="">Month</option>{MONTHS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}</select>
                      <select aria-label="To year" value={when.to?.y || ''} onChange={(e) => setWhen('to', 'y', e.target.value)} style={select}><option value="">Year</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
                    </div>
                  )}
                  <div className="rl-ctrl-row">
                    {q.options.map(([code, label]) => (
                      <button key={code} type="button" aria-pressed={answers[q.key] === code} onClick={() => set(q.key, answers[q.key] === code && q.kind === 'range' ? undefined : code)} style={pill(answers[q.key] === code)}>{label}</button>
                    ))}
                  </div>
                </div>
              ))}
              {error && <div role="alert" style={{ marginTop: 'var(--s-3)', fontSize: 'var(--t-body-2)', color: C.danger }}>{error}</div>}
              <button type="button" onClick={submit} disabled={busy || !complete}
                style={{ marginTop: 'var(--s-4)', minHeight: 44, width: '100%', padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body)', fontWeight: 700, cursor: busy || !complete ? 'default' : 'pointer', opacity: busy || !complete ? 0.5 : 1, fontFamily: 'inherit' }}>
                <Pending busy={busy} label="Sending your reference">Submit</Pending>
              </button>
            </>
          ) : (
            <p style={{ fontSize: 'var(--t-body)', color: C.ink, lineHeight: 'var(--lh-body)', margin: 0, textWrap: 'balance' }}>{(LINES[view] || LINES.unavailable)(who)}</p>
          )}
        </div>
      </main>
    </>
  );
}
