// /r/[token]  The landlord's private page, built from the frozen snapshot. The token is the only
// credential and the only thing it opens. Server side: the snapshot by token, 404 for unknown,
// "This report has expired" past expiry, opened_count and last_opened_at bumped, report_opened
// recorded at most once an hour. The page carries screenable facts only (lib/reportSnapshot.js
// forLandlordPage strips the realtor side mapping). Answers post to /api/report/answer.
// Sandbox tokens DEMO-{listingId} build from the fixture and keep answers in this browser.
import { useState, useEffect } from 'react';
import { isSandboxToken } from '../../lib/features';
import Head from 'next/head';
import { GlobalStyle, Wordmark, Icon, StatusPills } from '../../components/ui';
import { noWidow } from '../../lib/typeset.js';
import { C, R } from '../../components/theme';
import { isReportToken } from '../../lib/applicationIds';
import { forLandlordPage, answerLine, FIT_LINE, shortDate } from '../../lib/reportSnapshot';
import { fitLines } from '../../lib/fitScore';
import { Pending } from '../../components/brand/Loader';
import ReportBrand from '../../components/ReportBrand';
import AboutText from '../../components/AboutText';
import ConfirmedByRentletter from '../../components/verification/ConfirmedByRentletter';
import { translatedLabel, writtenLabel } from '../../lib/aboutTranslation';
import { formatListingDate, LONG_DATE } from '../../lib/dates';


export async function getServerSideProps(ctx) {
  const token = String(ctx.params?.token || '');
  if (isSandboxToken(token)) { // sandbox first, no database
    const { demoSnapshot } = await import('../../lib/demoReport');
    const payload = demoSnapshot(token.slice(5));
    if (!payload) return { notFound: true };
    return { props: { token, payload: forLandlordPage(payload), answers: {}, state: 'ok', sandbox: true } };
  }
  if (!isReportToken(token)) return { notFound: true };
  const { isSupabaseConfigured } = await import('../../lib/supabase/server');
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { props: { token, payload: null, answers: {}, state: 'unavailable', sandbox: false } };
  try {
    const { getSupabaseAdminClient } = await import('../../lib/supabase/admin');
    const { snapshotByToken, noteOpened, reopenedAfter } = await import('../../lib/reportSnapshotStore');
    const { recordEvent } = await import('../../lib/events');
    const admin = getSupabaseAdminClient();
    const row = await snapshotByToken(admin, token);
    if (!row) return { notFound: true };
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return { props: { token, payload: null, answers: {}, state: 'expired', sandbox: false } };
    // The listing's state since the send: reopened means the applicants on this report moved on.
    if (await reopenedAfter(admin, row)) return { props: { token, payload: null, answers: {}, state: 'reopened', sandbox: false } };
    // opened_count, last_opened_at and report_opened at most once an hour (lib/reportSnapshotStore.js).
    try { await noteOpened(admin, row, { recordEvent }); } catch (e) { console.warn('[r] open not recorded:', e?.message || e); }
    return { props: { token, payload: forLandlordPage(row.payload), answers: row.answers && typeof row.answers === 'object' ? row.answers : {}, state: 'ok', sandbox: false } };
  } catch (e) {
    console.error('[r] failed:', e?.message || e);
    return { props: { token, payload: null, answers: {}, state: 'unavailable', sandbox: false } };
  }
}

const demoKey = (token) => `rl_demo_report:${token.slice(5)}`;
const money = (n) => (n != null ? `$${Number(n).toLocaleString('en-CA')}` : null);
// Every date on the page reads on the listing's own clock (lib/dates.js), in the province the report
// froze (realtor.province), never the server's or the landlord's: the server and the landlord's
// browser, wherever the landlord is, draw the same day.
const longDate = (iso, province) => (iso ? formatListingDate(iso, province, LONG_DATE) : '');
const card = { padding: 'var(--card-pad)', marginBottom: 'var(--gap-card)' };
const eyebrow = { fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' };
// The tenant's own words, and the line that says which language they are in and whether the
// English above them is a translation the tenant approved.
const tenantWords = { fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', overflowWrap: 'anywhere' };
const tenantLabel = { fontSize: 12, color: C.inkMute, lineHeight: 'var(--lh-body)', margin: 'var(--s-1) 0 var(--s-2)', textWrap: 'balance' };
// Beside the Fit word verified, one small line saying what it means, with the date of the call
// when the report froze it (confirmations.employer.at). The PDF prints the same line
// (lib/landlordReportPdf.js reportLines).
const verifiedMeaning = (a, province) => {
  if (!a || !a.fit || a.fit.score == null || a.fit.label !== 'verified') return null;
  const at = a.confirmations && a.confirmations.employer ? a.confirmations.employer.at : null;
  const on = at && !Number.isNaN(new Date(at).getTime()) ? ` on ${shortDate(at, province)}` : '';
  return `Verified means the realtor confirmed the employer by phone${on}.`;
};

export default function ReportPage({ token, payload, answers: initial, state, sandbox }) {
  const [answers, setAnswers] = useState(initial || {});
  const [editing, setEditing] = useState({});
  const [busy, setBusy] = useState(null);
  const [answering, setAnswering] = useState(null); // which answer is on its way, for its door
  const [error, setError] = useState('');
  // Sandbox: answers and opens live in this browser so the realtor's sandbox can read them.
  useEffect(() => {
    if (!sandbox) return;
    try {
      const raw = localStorage.getItem(demoKey(token));
      const rec = raw ? JSON.parse(raw) : { opened: 0, answers: {} };
      rec.opened = (Number(rec.opened) || 0) + 1;
      localStorage.setItem(demoKey(token), JSON.stringify(rec));
      if (rec.answers) setAnswers(rec.answers);
    } catch (e) { /* private mode */ }
  }, [sandbox, token]);

  const answer = async (rank, a, name) => {
    setBusy(rank); setAnswering(a); setError('');
    try {
      const r = await fetch('/api/report/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, rank, answer: a }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) { setError(j?.error || 'Could not save that. Please try again.'); return; }
      const next = { ...answers, [String(rank)]: { answer: a, at: j.at || new Date().toISOString(), name } };
      setAnswers(next); setEditing((e) => ({ ...e, [rank]: false }));
      if (sandbox) { try { const raw = localStorage.getItem(demoKey(token)); const rec = raw ? JSON.parse(raw) : { opened: 1 }; rec.answers = next; localStorage.setItem(demoKey(token), JSON.stringify(rec)); } catch (e) { /* ignore */ } }
    } catch (e) { setError('Could not save that. Please try again.'); }
    finally { setBusy(null); }
  };

  const shell = (children) => (
    <>
      <Head><title>Applicants · Rentletter</title><meta name="robots" content="noindex" /></Head>
      <GlobalStyle />
      {/* The four numbers: one row on a wide screen, two by two on a phone, where a quarter of the card
          cannot hold "$117,000 (joint)" or the RENT SHARE label on one line. */}
      <style jsx global>{`
        .rl-nums { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        @media (max-width: 420px) { .rl-nums { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        /* Below 345px (a 320 screen) the address and each applicant's rank, name and score are a size
           down (22px and 16px), so a long address or name holds two words a line. */
        @media (max-width: 344.98px) { .t-d1.rr-addr { font-size: var(--t-d2); } .t-d3.rr-head { font-size: var(--t-body); } }
        /* Below 345px the rank stands on its own line above the name, and the page's sides are the 12px
           gutter every page takes there (components/ui.js --page-gutter), so a three word name has the row. */
        @media (max-width: 344.98px) { .rr-rank { display: block; margin-right: 0 !important; } .rr-main { padding-left: var(--page-gutter) !important; padding-right: var(--page-gutter) !important; } }
      `}</style>
      <main className="rr-main" style={{ minHeight: '100vh', background: C.paper, padding: 'var(--s-5) var(--s-4) var(--s-7)', paddingTop: 'calc(var(--s-5) + env(safe-area-inset-top, 0px))' }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>{children}</div>
      </main>
    </>
  );
  if (state !== 'ok' || !payload) {
    return shell(
      <div className="rl-card" style={card}>
        <div style={{ marginBottom: 'var(--s-4)' }}><a href="/" className="rl-mark" aria-label="Rentletter home"><Wordmark /></a></div>
        <p style={{ fontSize: 'var(--t-body)', color: C.ink, lineHeight: 'var(--lh-body)', margin: 0, textWrap: 'balance' }}>{state === 'expired' ? 'This report has expired. Ask your realtor for a fresh one.' : state === 'reopened' ? 'This listing was reopened. Ask your realtor for a fresh report.' : 'This report is not available right now. Please try the link again in a moment.'}</p>
      </div>,
    );
  }
  const { listing, realtor, applicants } = payload;
  const province = realtor && realtor.province;
  return shell(
    <>
      {/* Header card: the realtor's branding, the address in the display face. */}
      <section className="rl-card" style={card}>
        {/* The realtor's name and brokerage beside the logo while they keep 200px; on a narrow phone, under it. */}
        <ReportBrand realtor={realtor} />
        <h1 className="t-d1 rr-addr" style={{ color: C.ink, margin: 0, overflowWrap: 'anywhere', textWrap: 'balance' }}>{listing.address}</h1>
        <StatusPills label="The unit" items={[listing.rent != null ? `${money(listing.rent)} per month` : null, listing.bedroomsLabel || null, ...(Array.isArray(listing.unitFacts) ? listing.unitFacts : [])]} style={{ marginTop: 'var(--s-3)' }} />
        <div data-prepared="" style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, marginTop: 'var(--s-2)', textWrap: 'balance' }}>
          Prepared {longDate(payload.generatedAt, province)}{listing.landlordName ? ` for ${listing.landlordName}` : ''}
        </div>
      </section>

      {applicants.map((a) => {
        const given = answers[String(a.rank)];
        const isEditing = !!editing[a.rank];
        const n = a.numbers || {};
        return (
          <section key={a.rank} className="rl-card" style={card} aria-label={`${a.rank}. ${a.name}`}>
            {/* The name takes the whole line when the score beside it would squeeze it: the score moves
                under it whenever the rank and the name do not fit beside it on one line. */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-1) var(--s-3)' }}>
              <div className="t-d3 rr-head" style={{ color: C.ink, minWidth: 0, flex: '1 1 auto', overflowWrap: 'anywhere', textWrap: 'balance' }}><span className="num rr-rank" style={{ color: C.inkMute, marginRight: 'var(--s-2)' }}>{a.rank}</span>{noWidow(a.name)}</div>
              {a.fit && a.fit.score != null ? (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--s-2)', flexShrink: 0 }}>
                  <span className="t-d3 num rr-head" style={{ color: C.ink }}>{Number(a.fit.score).toFixed(1)}</span>
                  <span style={{ ...eyebrow, color: a.fit.label === 'verified' ? C.ink : C.inkMute }}>{a.fit.label}</span>
                </div>
              ) : a.fit && a.fit.incomplete ? null : <span style={eyebrow}>Rent share unknown</span>}
            </div>
            {/* Fit v2 (docs/fit-v2.md): what was assessed, then the facts the number rests on. A report frozen before v2 has neither. */}
            {fitLines(a.fit).map((line) => <div key={line} data-fit-line="" style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-1)', textWrap: 'balance' }}>{noWidow(line)}</div>)}
            {verifiedMeaning(a, province) ? <div data-verified-meaning="" style={{ fontSize: 12, color: C.inkMute, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-1)', textWrap: 'balance' }}>{noWidow(verifiedMeaning(a, province))}</div> : null}
            {a.sentence ? <p style={{ fontSize: 'var(--t-body)', color: C.ink, lineHeight: 'var(--lh-body)', margin: 'var(--s-3) 0 0', textWrap: 'balance' }}>{a.sentence}</p> : null}
            {/* What the tenant chose to say (lib/reportSnapshot.js tenant): their own words and their own offer to prepay rent. Shown, never scored.
                Written in another language: the English version the tenant approved first, its label, then their original under it; not approved
                yet, the original under the name of its language. Each paragraph reads in its own direction (components/AboutText.js). */}
            {a.tenant && a.tenant.about ? (
              <div data-tenant-about={a.tenant.english ? 'translated' : 'original'} style={{ marginTop: 'var(--s-3)', minWidth: 0 }}>
                <div style={{ ...eyebrow, fontSize: 10, marginBottom: 2 }}>In their own words</div>
                {a.tenant.english ? (
                  <>
                    <AboutText data-tenant-about-english="" text={a.tenant.english} style={tenantWords} />
                    <p data-tenant-about-label="" style={tenantLabel}>{noWidow(translatedLabel(a.tenant.language))}</p>
                  </>
                ) : writtenLabel(a.tenant.language) ? <p data-tenant-about-label="" style={{ ...tenantLabel, margin: '0 0 var(--s-1)' }}>{noWidow(writtenLabel(a.tenant.language))}</p> : null}
                <AboutText data-tenant-about-original="" text={a.tenant.about} style={tenantWords} />
              </div>
            ) : null}
            {a.tenant && a.tenant.offer ? (
              <div data-tenant-offer="" style={{ marginTop: 'var(--s-3)', minWidth: 0 }}>
                <div style={{ ...eyebrow, fontSize: 10, marginBottom: 2 }}>{a.tenant.offerLabel}</div>
                <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>{noWidow(a.tenant.offer)}</div>
              </div>
            ) : null}
            {a.confirmedLine ? <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, marginTop: 'var(--s-2)', textWrap: 'balance' }}>{noWidow(String(a.confirmedLine).replace(/ · (\S+ \S+)$/, ' ($1)'))}</div> : null}
            {a.rank > 1 && a.reason ? <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-2)', textWrap: 'balance' }}>{noWidow(`Below the one above: ${String(a.reason.charAt(0).toLowerCase() + a.reason.slice(1)).split(' · ').join(', ')}.`)}</div> : null}
            <div className="num rl-nums" style={{ display: 'grid', gap: 'var(--s-2)', marginTop: 'var(--s-3)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
              {[['Income', n.annualIncome != null ? `${money(n.annualIncome)}${n.incomeJoint ? ' (joint)' : ''}` : 'not given'], ['Rent share', n.rentSharePct != null ? `${Math.round(n.rentSharePct)}%` : 'unknown'], ['At job', n.yearsAtJob ? `${n.yearsAtJob} yr${n.yearsAtJob === 1 ? '' : 's'}` : 'not given'], ['References', n.references === null ? 'not shared' : String(n.references || 0)]].map(([k, v]) => (
                <div key={k} style={{ minWidth: 0 }}>
                  <div style={{ ...eyebrow, fontSize: 10, marginBottom: 2 }}>{k}</div>
                  <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 700, overflowWrap: 'anywhere' }}>{noWidow(v)}</div>
                </div>
              ))}
            </div>
            {/* Credit: the report the applicant shared, in the checklist's words, or that none was. Plain text, never scored. */}
            <div data-credit-row={a.credit && a.credit.shared ? 'shared' : 'none'} style={{ marginTop: 'var(--s-3)', minWidth: 0 }}>
              <div style={{ ...eyebrow, fontSize: 10, marginBottom: 2 }}>Credit</div>
              <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)', overflowWrap: 'anywhere', textWrap: 'balance' }}>
                {a.credit ? <>{a.credit.shared ? <span style={{ display: 'block', fontWeight: 700 }}>{a.credit.label}</span> : noWidow(a.credit.label)}{(a.credit.lines || []).map((line) => <span key={line} style={{ display: 'block' }}>{noWidow(line)}</span>)}</> : null}
              </div>
            </div>
            {/* The people on the application (lib/parties.js): each with their role, their standing and their facts. */}
            {Array.isArray(a.parties) && a.parties.length > 0 && (
              <div data-parties-row="" style={{ marginTop: 'var(--s-3)', minWidth: 0 }}>
                <div style={{ ...eyebrow, fontSize: 10, marginBottom: 2 }}>People on this application</div>
                {a.parties.map((p, i) => (
                  <div key={`${p.role}-${i}`} style={{ fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)', overflowWrap: 'anywhere', textWrap: 'balance', marginTop: i ? 'var(--s-1)' : 0 }}>
                    <span style={{ display: 'block', fontWeight: 700 }}>{noWidow(`${p.name}, ${String(p.roleLabel).toLowerCase()}, ${String(p.statusLabel).toLowerCase()}`)}</span>
                    {(p.facts || []).map((line) => <span key={line} style={{ display: 'block' }}>{noWidow(line)}</span>)}
                  </div>
                ))}
                <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-1)' }}>Household income is shown, not scored.</div>
              </div>
            )}
            {/* The math: one row per rule the realtor set. Met carries the red tick, missed a small ink dot, unverified nothing. */}
            {Array.isArray(a.criteria) && a.criteria.length ? (
              <ul aria-label="Against the criteria" style={{ listStyle: 'none', margin: 'var(--s-3) 0 0', padding: 0, display: 'grid', gap: 'var(--s-1)' }}>
                {a.criteria.map((c) => (
                  <li key={c.key} aria-label={`${c.status === 'met' ? 'Met: ' : c.status === 'missed' ? 'Missed: ' : ''}${c.text}`} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', minWidth: 0 }}>
                    <span aria-hidden="true" style={{ width: 14, height: 14, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {c.status === 'met' ? <Icon name="check" size={13} color={C.red} strokeWidth={2.5} /> : c.status === 'missed' ? <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.ink, display: 'inline-block' }} /> : null}
                    </span>
                    <span className="num" style={{ minWidth: 0, overflowWrap: 'anywhere', textWrap: 'balance' }}>{noWidow(String(c.text).split(' · ').join(', '))}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {/* What a finished Rentletter check found, frozen with the report: its own block under the
                rules, apart from the realtor's confirmed line above. No tick, no red. */}
            <ConfirmedByRentletter rentletter={a.rentletter} province={province} />
            {/* The answer: two controls, or the given answer as an ink pill with the red tick, tap to change. */}
            <div className="rl-ctrl-row" style={{ marginTop: 'var(--s-4)' }}>
              {given && !isEditing ? (
                <button type="button" data-answer={given.answer} onClick={() => setEditing((e) => ({ ...e, [a.rank]: true }))} aria-label={`You answered ${answerLine(given.answer)}. Tap to change.`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s-2)', minHeight: 44, padding: '0 var(--gap-card)', background: C.inkFill, color: C.onInk, border: 'none', borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  <Icon name="check" size={14} color={C.red} strokeWidth={2.5} /> {given.answer === 'meet' ? 'You want to meet them' : 'Not for you'}
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => answer(a.rank, 'meet', a.name)} disabled={busy === a.rank}
                    style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Pending busy={busy === a.rank && answering === 'meet'} label="Saving your answer">I'd like to meet them</Pending></button>
                  <button type="button" onClick={() => answer(a.rank, 'pass', a.name)} disabled={busy === a.rank}
                    className="rl-act rl-act-quiet"><Pending busy={busy === a.rank && answering === 'pass'} label="Saving your answer">Not for me</Pending></button>
                </>
              )}
            </div>
          </section>
        );
      })}

      {error ? <div role="alert" className="rl-card" style={{ ...card, color: C.danger, fontSize: 'var(--t-body-2)' }}>{error}</div> : null}

      <section className="rl-card" style={card}>
        {listing.criteriaLine ? <>
          <p style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', margin: 0, textWrap: 'balance' }}>{noWidow(`Ranked against the criteria ${realtor.name} set.`)}</p>
          <StatusPills label="The criteria" items={String(listing.criteriaLine).split(' · ')} style={{ marginTop: 'var(--s-2)' }} />
        </> : null}
        {realtor.signature ? <p style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, lineHeight: 'var(--lh-body)', margin: 'var(--s-3) 0 0', overflowWrap: 'anywhere' }}>{String(realtor.signature).split(' · ').join(', ')}</p> : null}
        <p style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)', margin: 'var(--s-3) 0 0', textWrap: 'balance' }}>Sent through Rentletter on behalf of {realtor.name}. This link is private to you.</p>
        <p style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)', margin: 'var(--s-3) 0 0', textWrap: 'balance' }}>{listing.fitLine || FIT_LINE}</p>
        <a href={`/api/report/pdf?token=${encodeURIComponent(token)}`} download className="rl-act" style={{ marginTop: 'var(--s-3)' }}>Download PDF</a>
      </section>
      {/* The Rentletter logo at the foot, as on every page of the PDF (lib/landlordReportPdf.js). */}
      <footer style={{ display: 'flex', justifyContent: 'center', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        <a href="/" className="rl-mark" aria-label="Rentletter home"><Wordmark size="footer" /></a>
      </footer>
    </>,
  );
}
