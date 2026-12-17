// pages/admin/checks.js  FOUNDER ONLY. The office's side of Rentletter checks
// (lib/verification, /api/verification/office): the open requests, oldest first, with how long
// each has waited; the screen a request opens, where the calls are made and what was said is
// recorded; the credits a realtor is granted; and the pilot's numbers.
//
// The request's screen shows the employer and the previous landlord the tenant named, a call
// script in plain words for each, the phone number used with where it came from (From the
// applicant, or Found independently, which the realtor is shown), a log of each attempt (when,
// how it ended, a short note) and the answers. It ends with Done or Could not complete; a check
// that could not complete returns the realtor's credit, and the realtor reads the one line why.
//
// Never asked, recorded or shown here: an amount of income. Nothing of a call is recorded but
// what the founder types: there is no recording and no way to make one.
// Above the call scripts, when the source check is switched on, the Source check panel
// (components/sourceCheck/SourceCheckPanel.js): what public sources said about the employer and
// the previous landlord, with Use this number on each public number found. The button fills that
// party's phone field here, marks it Found independently and saves it as Save number does.
// Same admin session and shell as the other office pages; every request goes through
// /api/verification/office, which refuses anyone without the founder's session.
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { isAdmin } from '../../lib/adminAuth';
import { C } from '../../components/theme';
import { adminFetch } from '../../components/admin/adminFetch';
import AdminShell, { Sheet } from '../../components/admin/AdminShell';
import Loader from '../../components/brand/Loader';
import { PARTIES, PARTY_LABEL, QUESTIONS, PHONE_SOURCES, OUTCOMES, scriptFor } from '../../lib/verification/questions';
import { PILOT } from '../../lib/verification/credits';
import PilotLinks from '../../components/onboarding/PilotLinks';
import SourceCheckPanel from '../../components/sourceCheck/SourceCheckPanel';

export async function getServerSideProps({ req, res }) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!(await isAdmin(req))) return { redirect: { destination: '/admin?next=/admin/checks', permanent: false } };
  return { props: {} };
}

const API = '/api/verification/office';
const stamp = (iso) => (iso ? new Date(iso).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' }) : '');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' }) : 'None');
const send = (body) => adminFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { retry5xx: 0 });
// An answer from the server can arrive while the founder is typing. React treats an update made
// while a key is being handled as urgent and draws it at once, before it has read that key: the
// field was drawn again with what it held before the key, and the key was lost (a note typed as a
// read of the screen landed came back empty, and was saved empty). Everything an answer changes is
// drawn as a transition, which waits until the key has been read. The office walk
// (tests/routes/verifyOfficeWebkit.test.mjs) lets a held read go from inside the key that types a
// note, and reads the note back.
const answered = (fn) => startTransition(fn);

export default function Checks() {
  const router = useRouter();
  const openId = router.query.id ? String(router.query.id) : '';
  const [state, setState] = useState('loading'); // loading | ready | migration | error | signedout
  const [queue, setQueue] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [realtors, setRealtors] = useState([]);
  const [migration, setMigration] = useState('db/036-verification.sql');
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const [q, m, o] = await Promise.all([adminFetch(`${API}?view=queue`), adminFetch(`${API}?view=metrics`), adminFetch('/api/admin/overview')]);
    answered(() => {
      if ([q, m].some((x) => x.r && x.r.status === 401)) { setState('signedout'); return; }
      if (!q.r || !q.r.ok || !m.r || !m.r.ok) { setErr((q.j && q.j.error) || (m.j && m.j.error) || 'Could not load.'); setState('error'); return; }
      if (q.j.migration) setMigration(q.j.migration);
      if (!q.j.ready || !m.j.ready) { setState('migration'); return; }
      setQueue(q.j.checks || []); setMetrics(m.j);
      setRealtors(o.r && o.r.ok && Array.isArray(o.j.realtors) ? o.j.realtors.map((r) => ({ id: r.id, name: r.name || r.email || 'A realtor', email: r.email || '' })) : []);
      setState('ready');
    });
  }, []);
  useEffect(() => { load(); }, [load]);
  const signedOut = useCallback(() => setState('signedout'), []);
  const open = (id) => router.push(id ? `/admin/checks?id=${encodeURIComponent(id)}` : '/admin/checks', undefined, { shallow: true });

  return (
    <AdminShell page="checks" title="Checks">
      <main className="ad-wrap">
        {openId && state === 'ready' ? <CheckScreen id={openId} onBack={() => { open(''); load(); }} onSignedOut={() => setState('signedout')} /> : (
          <>
            <div className="ad-head">
              <div style={{ minWidth: 0 }}>
                <div className="ad-eyebrow">Rentletter checks</div>
                <h1 className="ad-h1">{state === 'ready' ? <><span className="ad-num">{queue.length}</span> open.</> : 'Checks.'}</h1>
              </div>
            </div>
            {state === 'loading' && <Loader label="Loading checks" tone="ink" />}
            {state === 'signedout' && <div className="ad-card ck-state"><div className="ad-eyebrow">Signed out</div><p>Your admin session ended.</p><a className="ad-btn primary" href="/admin?next=/admin/checks">Sign in again</a></div>}
            {state === 'error' && <div className="ad-card ck-state" role="alert"><p>{err}</p><button type="button" className="ad-btn secondary" onClick={load}>Try again</button></div>}
            {state === 'migration' && <div className="ad-card ck-state" data-checks-migration=""><div className="ad-eyebrow">One step first</div><p>Run <code>{migration}</code> in the Supabase SQL editor once, then reload.</p><button type="button" className="ad-btn secondary" onClick={load}>Reload</button></div>}
            {state === 'ready' && (
              <>
                <section aria-labelledby="ck-queue-h">
                  <h2 id="ck-queue-h" className="ad-h2 ck-h2">Open requests, oldest first</h2>
                  {queue.length ? (
                    <ul className="ck-list" data-checks-queue="">
                      {queue.map((c) => (
                        <li key={c.id} className="ad-card ck-row" data-check-row={c.status}>
                          <div style={{ minWidth: 0 }}>
                            <div className="ck-name">{c.applicantName}</div>
                            <div className="ad-quiet">{c.realtorName}{c.listingName ? `, ${c.listingName}` : ''}</div>
                            <div className="ad-quiet" data-check-waited="">{c.statusLabel}. Waited {c.waited}.</div>
                          </div>
                          <button type="button" className="ad-btn secondary sm" data-check-open="" onClick={() => open(c.id)}>Open</button>
                        </li>
                      ))}
                    </ul>
                  ) : <div className="ad-card ck-state"><p>No request is waiting.</p></div>}
                </section>
                <Grant realtors={realtors} onDone={load} onSignedOut={() => setState('signedout')} />
                {/* Pilot links (db/039-pilot-onboarding.sql): hidden until that file has run. */}
                <PilotLinks realtors={realtors} onChanged={load} onSignedOut={signedOut} />
                <Pilot metrics={metrics} />
              </>
            )}
          </>
        )}
      </main>
      <style jsx global>{`
        .ck-h2 { margin: 28px 0 12px; }
        .ck-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
        .ck-row { padding: 16px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
        .ck-name { font-size: 16px; font-weight: 700; margin-bottom: 4px; overflow-wrap: anywhere; }
        .ck-state { padding: 20px; }
        .ck-state p { margin: 0 0 12px; font-size: 14px; line-height: 1.55; }
        .ck-state p:last-child { margin-bottom: 0; }
        .ck-card { padding: 16px; margin-top: 12px; }
        .ck-label { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin: 16px 0 6px; color: ${C.instMute}; }
        .ck-label:first-child { margin-top: 0; }
        .ck-line { font-size: 14px; line-height: 1.55; margin: 0; overflow-wrap: anywhere; text-wrap: balance; }
        .ck-script { margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.6; }
        .ck-fields { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
        .ck-field { display: grid; gap: 4px; min-width: 0; }
        .ck-field > span { font-size: 12.5px; color: ${C.instMute}; }
        .ck-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
        .ck-attempts { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 14px; line-height: 1.5; }
        .ck-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
        .ck-table th, .ck-table td { text-align: left; padding: 8px 10px; border-top: 1px solid ${C.instRule}; vertical-align: top; white-space: nowrap; }
        .ck-table th { font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: ${C.instMute}; border-top: none; font-weight: 700; }
        .ck-table tfoot td { font-weight: 700; }
        .ck-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .ck-note { font-size: 13.5px; margin: 10px 0 0; }
        @media (min-width: 720px) { .ck-fields.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
      `}</style>
    </AdminShell>
  );
}

// Credits for a realtor: the pilot's preset, or an amount and an optional end of the founder's own.
function Grant({ realtors, onDone, onSignedOut }) {
  const [who, setWho] = useState('');
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const grant = async (label, n, d) => {
    if (busy) return;
    setBusy(label); setErr(''); setNote('');
    const { r, j } = await send({ action: 'grant', profileId: who, amount: Number(n), days: d === '' || d == null ? null : Number(d) });
    answered(() => {
      setBusy('');
      if (r && r.status === 401) { onSignedOut(); return; }
      if (!r || !r.ok) { setErr((j && j.error) || 'That did not save.'); return; }
      const name = (realtors.find((x) => x.id === who) || {}).name || 'the realtor';
      setNote(`Granted ${n} ${Number(n) === 1 ? 'credit' : 'credits'} to ${name}${d === '' || d == null ? ', with no end date' : `, ending in ${d} days`}.`);
      setAmount(''); setDays(''); onDone();
    });
  };
  return (
    <section aria-labelledby="ck-grant-h" data-checks-grant="">
      <h2 id="ck-grant-h" className="ad-h2 ck-h2">Grant credits</h2>
      <div className="ad-card ck-card" style={{ marginTop: 0 }}>
        <label className="ck-field"><span>Realtor</span>
          <select className="ad-input" value={who} onChange={(e) => { setWho(e.target.value); setNote(''); setErr(''); }} data-grant-realtor="">
            <option value="">Choose a realtor</option>
            {realtors.map((r) => <option key={r.id} value={r.id}>{r.name}{r.email && r.email !== r.name ? ` (${r.email})` : ''}</option>)}
          </select>
        </label>
        <div className="ck-actions">
          <button type="button" className="ad-btn primary" data-grant-pilot="" disabled={!who || !!busy} onClick={() => grant('pilot', PILOT.credits, PILOT.days)}>{busy === 'pilot' ? 'Granting' : PILOT.label}</button>
        </div>
        <div className="ck-label">Or an amount of your own</div>
        <div className="ck-fields two">
          <label className="ck-field"><span>Credits</span><input className="ad-input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="25" data-grant-amount="" /></label>
          <label className="ck-field"><span>Ends after this many days (empty: no end)</span><input className="ad-input" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="30" data-grant-days="" /></label>
        </div>
        <div className="ck-actions">
          <button type="button" className="ad-btn secondary" data-grant-custom="" disabled={!who || !amount || !!busy} onClick={() => grant('custom', amount, days)}>{busy === 'custom' ? 'Granting' : 'Grant credits'}</button>
        </div>
        {note ? <p className="ck-line ck-note" role="status" data-grant-note="">{note}</p> : null}
        {err ? <p className="ck-line ck-note" role="alert">{err}</p> : null}
      </div>
    </section>
  );
}

// The pilot's numbers: a row a realtor, and the totals.
function Pilot({ metrics }) {
  if (!metrics) return null;
  const rows = metrics.realtors || []; const t = metrics.totals;
  return (
    <section aria-labelledby="ck-pilot-h" data-checks-pilot="">
      <h2 id="ck-pilot-h" className="ad-h2 ck-h2">Pilot</h2>
      {rows.length ? (
        <div className="ad-card ck-scroll">
          <table className="ck-table">
            <thead><tr><th>Realtor</th><th>Granted</th><th>Used</th><th>Done</th><th>Could not complete</th><th>Average to done</th><th>Pilot ends</th><th>Pilot link</th><th>Screens with today</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-pilot-row="">
                  <td>{r.name}</td><td className="ad-num">{r.granted}</td><td className="ad-num">{r.used}</td><td className="ad-num">{r.done}</td><td className="ad-num">{r.incomplete}</td><td>{r.avgWords || 'None yet'}</td><td>{day(r.pilotEndsAt)}</td><td data-pilot-from="">{r.pilotLink || 'None'}</td><td data-pilot-screening="">{r.screening || 'Not answered'}</td>
                </tr>
              ))}
            </tbody>
            {t ? <tfoot><tr data-pilot-totals=""><td>All realtors</td><td className="ad-num">{t.granted}</td><td className="ad-num">{t.used}</td><td className="ad-num">{t.done}</td><td className="ad-num">{t.incomplete}</td><td>{t.avgWords || 'None yet'}</td><td /><td /><td /></tr></tfoot> : null}
          </table>
        </div>
      ) : <div className="ad-card ck-state"><p>No realtor has been granted a credit yet.</p></div>}
    </section>
  );
}

// One request: the calls and what was said.
function CheckScreen({ id, onBack, onSignedOut }) {
  const [c, setC] = useState(null);
  const [state, setState] = useState('loading');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [phones, setPhones] = useState({});
  const [answers, setAnswers] = useState({});
  const [attempt, setAttempt] = useState({ employer: { outcome: '', note: '' }, landlord: { outcome: '', note: '' } });
  const [finish, setFinish] = useState(null); // 'done' | 'could_not_complete'
  const [reason, setReason] = useState('');
  // The parent hands a new onSignedOut each time it draws; held in a ref so the first read below
  // runs once a check, and never again over what the founder is typing.
  const signedOut = useRef(onSignedOut); signedOut.current = onSignedOut;
  // keep: after a save, the check itself is read again (its state, its attempts) and what the
  // founder has typed since stays as typed, so a field filled during the save is never undone.
  const load = useCallback(async (keep = false) => {
    const { r, j } = await adminFetch(`${API}?view=check&id=${encodeURIComponent(id)}`);
    answered(() => {
      if (r && r.status === 401) { signedOut.current(); return; }
      if (!r || !r.ok) { setErr((j && j.error) || 'Could not load.'); setState('error'); return; }
      setC(j);
      if (keep === true) { setState('ready'); return; }
      setPhones({ employer: { phone: j.employer.phone || '', source: j.employer.source || 'independent' }, landlord: { phone: j.landlord.phone || j.landlord.given || '', source: j.landlord.source || (j.landlord.given ? 'applicant' : 'independent') } });
      setAnswers(Object.fromEntries((j.answers || []).map((a) => [a.question, a.answer])));
      setState('ready');
    });
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (label, body) => {
    if (busy) return false;
    setBusy(label); setErr('');
    const { r, j } = await send({ id, ...body });
    const ok = !!(r && r.ok);
    answered(() => {
      setBusy('');
      if (r && r.status === 401) onSignedOut();
      else if (!ok) setErr((j && j.error) || 'That did not save.');
    });
    return ok;
  };
  if (state === 'loading') return <Loader label="Loading the check" tone="ink" />;
  if (state === 'error' || !c) return <div className="ad-card ck-state" role="alert"><p>{err}</p><button type="button" className="ad-btn secondary" onClick={onBack}>Back to Checks</button></div>;
  const closed = !c.open;
  const contact = { employer: [c.employer.name || 'No employer named', c.employer.role || null].filter(Boolean).join(', '), landlord: [c.landlord.name || 'No previous landlord named', c.landlord.contact || null].filter(Boolean).join(', ') };
  return (
    <div data-check-screen={c.status}>
      <div className="ad-head">
        <div style={{ minWidth: 0 }}>
          <div className="ad-eyebrow">Check for {c.realtorName}{c.listingName ? `, ${c.listingName}` : ''}</div>
          <h1 className="ad-h1" style={{ overflowWrap: 'anywhere' }}>{c.applicantName}</h1>
          <p className="ck-line ad-quiet" data-check-state="">{c.statusLabel}. {closed ? `Finished ${stamp(c.finishedAt)}.` : `Waited ${c.waited}.`}{c.reason ? ` ${c.reason}` : ''}</p>
        </div>
        <button type="button" className="ad-btn secondary" data-check-back="" onClick={onBack}>Back to Checks</button>
      </div>
      {err ? <p className="ck-line" role="alert" style={{ marginBottom: 12 }}>{err}</p> : null}
      <SourceCheckPanel id={id} closed={closed} phones={phones} busy={busy} onSignedOut={onSignedOut}
        onUse={async (party, phone) => {
          answered(() => setPhones((p) => ({ ...p, [party]: { phone, source: 'independent' } })));
          const ok = await act(`phone:${party}`, { action: 'phone', party, phone, source: 'independent' });
          if (ok) load(true);
          return ok;
        }} />
      {PARTIES.map((party) => {
        const script = scriptFor(party, c.applicantName);
        const ph = phones[party] || { phone: '', source: 'independent' };
        const at = attempt[party];
        const tries = (c.attempts || []).filter((a) => a.party === party);
        return (
          <section key={party} className="ad-card ck-card" data-check-party={party} aria-label={PARTY_LABEL[party]}>
            <h2 className="ad-h2" style={{ marginBottom: 12 }}>{PARTY_LABEL[party]}</h2>
            <div className="ck-label">What the applicant gave</div>
            <p className="ck-line" data-check-contact="">{contact[party]}</p>
            <div className="ck-label">Phone number used</div>
            <div className="ck-fields two">
              <label className="ck-field"><span>Number</span><input className="ad-input" inputMode="tel" value={ph.phone} disabled={closed} onChange={(e) => { const phone = e.target.value; setPhones((p) => ({ ...p, [party]: { ...(p[party] || ph), phone } })); }} placeholder="416 555 0100" data-check-phone="" /></label>
              <label className="ck-field"><span>Where it came from</span>
                <select className="ad-input" value={ph.source} disabled={closed} onChange={(e) => { const source = e.target.value; setPhones((p) => ({ ...p, [party]: { ...(p[party] || ph), source } })); }} data-check-source="">
                  {Object.entries(PHONE_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            </div>
            {!closed ? <div className="ck-actions"><button type="button" className="ad-btn secondary sm" data-check-save-phone="" disabled={!!busy} onClick={async () => { if (await act(`phone:${party}`, { action: 'phone', party, phone: ph.phone, source: ph.source })) load(true); }}>{busy === `phone:${party}` ? 'Saving' : 'Save number'}</button></div> : null}
            <div className="ck-label">Call script</div>
            <p className="ck-line">{script.opening}</p>
            <ol className="ck-script">{script.questions.map((q) => <li key={q}>{q}</li>)}</ol>
            <p className="ck-line">{script.closing}</p>
            <div className="ck-label">Attempts</div>
            {tries.length ? <ul className="ck-attempts" data-check-attempts="">{tries.map((a) => <li key={a.id}>{stamp(a.attempted_at)}: {OUTCOMES[a.outcome] || a.outcome}{a.note ? `. ${a.note}` : ''}</li>)}</ul> : <p className="ck-line ad-quiet">No call logged yet.</p>}
            {!closed ? (
              <>
                <div className="ck-fields two" style={{ marginTop: 10 }}>
                  <label className="ck-field"><span>How the call ended</span>
                    <select className="ad-input" value={at.outcome} onChange={(e) => { const outcome = e.target.value; setAttempt((x) => ({ ...x, [party]: { ...x[party], outcome } })); }} data-check-outcome="">
                      <option value="">Choose</option>
                      {Object.entries(OUTCOMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label className="ck-field"><span>Short note</span><input className="ad-input" value={at.note} maxLength={300} onChange={(e) => { const note = e.target.value; setAttempt((x) => ({ ...x, [party]: { ...x[party], note } })); }} data-check-note="" /></label>
                </div>
                <div className="ck-actions"><button type="button" className="ad-btn secondary sm" data-check-log="" disabled={!at.outcome || !!busy} onClick={async () => { if (await act(`attempt:${party}`, { action: 'attempt', party, outcome: at.outcome, note: at.note })) { answered(() => setAttempt((x) => ({ ...x, [party]: { outcome: '', note: '' } }))); load(true); } }}>{busy === `attempt:${party}` ? 'Logging' : 'Log attempt'}</button></div>
              </>
            ) : null}
            <div className="ck-label">Answers</div>
            <div className="ck-fields two">
              {QUESTIONS[party].map((q) => (
                <label key={q.key} className="ck-field"><span>{q.label}</span>
                  {q.kind === 'choice' ? (
                    <select className="ad-input" value={answers[q.key] || ''} disabled={closed} onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))} data-check-answer={q.key}>
                      <option value="">No answer</option>
                      {q.choices.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  ) : <input className="ad-input" value={answers[q.key] || ''} disabled={closed} maxLength={300} placeholder={q.hint} onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))} data-check-answer={q.key} />}
                </label>
              ))}
            </div>
            {!closed ? <div className="ck-actions"><button type="button" className="ad-btn secondary sm" data-check-save-answers="" disabled={!!busy} onClick={async () => { if (await act(`answers:${party}`, { action: 'answers', answers: Object.fromEntries(QUESTIONS[party].map((q) => [q.key, answers[q.key] || ''])) })) load(true); }}>{busy === `answers:${party}` ? 'Saving' : 'Save answers'}</button></div> : null}
          </section>
        );
      })}
      {!closed ? (
        <section className="ad-card ck-card" data-check-finish="" aria-label="Finish">
          <h2 className="ad-h2" style={{ marginBottom: 12 }}>Finish</h2>
          <p className="ck-line">Save the answers first. Done tells the realtor and puts the facts on their applicant. Could not complete returns their credit and tells them why.</p>
          <div className="ck-actions">
            <button type="button" className="ad-btn primary" data-check-done="" disabled={!!busy} onClick={() => { setErr(''); setFinish('done'); }}>Mark done</button>
            <button type="button" className="ad-btn secondary" data-check-incomplete="" disabled={!!busy} onClick={() => { setErr(''); setFinish('could_not_complete'); }}>Could not complete</button>
          </div>
        </section>
      ) : null}
      {finish ? (
        <Sheet eyebrow="Finish the check" title={finish === 'done' ? `Mark the check on ${c.applicantName} done?` : `The check on ${c.applicantName} could not complete?`} onClose={() => !busy && setFinish(null)}
          footer={<><button type="button" className="ad-btn secondary" disabled={!!busy} onClick={() => setFinish(null)}>Cancel</button><button type="button" className="ad-btn primary" data-check-finish-confirm="" disabled={!!busy || (finish === 'could_not_complete' && !reason.trim())} style={{ marginLeft: 'auto' }} onClick={async () => { if (await act('finish', { action: 'finish', result: finish, reason })) { answered(() => { setFinish(null); setReason(''); }); load(); } else answered(() => setFinish(null)); }}>{busy === 'finish' ? 'Saving' : finish === 'done' ? 'Mark done' : 'Return the credit'}</button></>}>
          {finish === 'done' ? <p className="ck-line">The realtor gets a notice and an email. The check then stays exactly as it is: its answers and attempts can no longer change.</p> : (
            <>
              <p className="ck-line" style={{ marginBottom: 12 }}>The realtor gets their credit back, a notice and an email with this one line. Say why in plain words, with no amount of money.</p>
              <label className="ck-field"><span>Why, in one line</span><input className="ad-input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Neither number answered after three calls on three days" data-check-reason="" /></label>
            </>
          )}
        </Sheet>
      ) : null}
    </div>
  );
}
