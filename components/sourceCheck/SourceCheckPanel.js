// components/sourceCheck/SourceCheckPanel.js  FOUNDER ONLY. The Source check panel of the
// founder's call screen (pages/admin/checks.js), above the call scripts: what public sources
// said about the employer and the previous landlord of this check, looked up before the call
// (lib/sourceCheck, GET /api/sourceCheck/office).
//
//   each finding   one plain line, how sure it is, and the page it came from, opened in a new
//                  tab. A number the tenant gave that differs from the business's public one is
//                  said in its own line, in the same plain weight as the rest.
//   each number    a real button, Use this number: it puts the number in that party's own phone
//                  field of the check and marks it Found independently, the field and the mark
//                  the check already had (the page saves it as it saves any number).
//   Run again      one more run, when the check may still have one. The database holds the
//                  limits; the button only asks.
// A run that did not complete, or that the daily limit held back, says so in one line and the
// check is worked as today. Nothing shows while the switch is off or before db/041 has run.
//
// An answer from the server is drawn as a transition, as everything on this screen is: the
// founder may be typing a note when it lands, and a key is never lost to it.
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { adminFetch } from '../admin/adminFetch';
import { SOURCE_LABEL, PARTIES, PARTY_WORD, CONFIDENCE_WORD, PANEL_COPY, WORK_AS_TODAY } from '../../lib/sourceCheck/words';

const API = '/api/sourceCheck/office';
const digits = (value) => String(value || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

// closed: the check is finished. phones: the page's own phone fields, { employer: { phone,
// source }, landlord: { ... } }. onUse(party, phone) fills and saves one; it answers true when
// the number was saved.
export default function SourceCheckPanel({ id, closed, phones, onUse, busy, onSignedOut }) {
  const [view, setView] = useState(null);
  const [working, setWorking] = useState('');
  const signedOut = useRef(onSignedOut); signedOut.current = onSignedOut;
  const take = useCallback((r, j) => startTransition(() => {
    if (r && r.status === 401) { signedOut.current?.(); return; }
    setWorking('');
    setView(r && r.ok && j && j.on === true ? j : null);
  }), []);
  const load = useCallback(async () => { const { r, j } = await adminFetch(`${API}?id=${encodeURIComponent(id)}`); take(r, j); }, [id, take]);
  useEffect(() => { load(); }, [load]);
  if (!view) return null;

  const run = async () => {
    if (working) return;
    setWorking('run');
    const { r, j } = await adminFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run', id }) }, { retry5xx: 0 });
    take(r, j);
  };
  const use = async (n) => {
    if (working || busy) return;
    setWorking(`use:${n.party}`);
    await onUse(n.party, n.phone);
    startTransition(() => setWorking(''));
  };
  const inUse = (n) => { const p = phones && phones[n.party]; return !!p && p.source === 'independent' && digits(p.phone) === digits(n.phone); };

  return (
    <section className="ad-card ck-card" data-source-panel={view.state} aria-label={SOURCE_LABEL}>
      <h2 className="ad-h2" style={{ marginBottom: 12 }}>{SOURCE_LABEL}</h2>
      {view.line ? <p className="ck-line" data-source-line="" style={{ fontWeight: 700 }}>{/[.]$/.test(view.line) ? view.line : `${view.line}. ${WORK_AS_TODAY}`}</p> : null}
      {view.findings.length ? <p className="ck-line ad-quiet" data-source-intro="">{PANEL_COPY.intro}</p> : null}
      {PARTIES.map((party) => {
        const own = view.findings.filter((f) => f.party === party);
        if (!own.length) return null;
        return (
          <div key={party} data-source-party={party} className="sc-part">
            <div className="ck-label">{PARTY_WORD[party]}</div>
            <ul className="sc-list">
              {own.map((f) => (
                <li key={`${f.kind}`} data-source-finding={f.kind} data-source-confidence={f.confidence || undefined}>
                  <p className="ck-line">{f.statement}</p>
                  {f.confidence || f.url ? (
                    <p className="ck-line ad-quiet sc-meta">
                      {f.confidence ? <span data-source-sure="">{CONFIDENCE_WORD[f.confidence]}.</span> : null}
                      {f.url ? <> {PANEL_COPY.source}: <a href={f.url} target="_blank" rel="noopener noreferrer" data-inline-link="" className="sc-source">{f.host || f.url}</a></> : null}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {view.state === 'done' || view.findings.length ? (
        <div className="sc-part">
          <div className="ck-label">{PANEL_COPY.numbers}</div>
          {view.numbers.length ? (
            <ul className="sc-list" data-source-numbers="">
              {view.numbers.map((n) => (
                <li key={`${n.party}:${n.phone}`} className="sc-number" data-source-number={n.party}>
                  <div style={{ minWidth: 0 }}>
                    <p className="ck-line"><span style={{ fontWeight: 700 }}>{PARTY_WORD[n.party]}:</span> <span className="ad-num" style={{ whiteSpace: 'nowrap' }}>{n.phone}</span></p>
                    {n.url ? <p className="ck-line ad-quiet sc-meta">{PANEL_COPY.source}: <a href={n.url} target="_blank" rel="noopener noreferrer" data-inline-link="" className="sc-source">{n.host || n.url}</a></p> : null}
                  </div>
                  {!closed ? (
                    inUse(n)
                      ? <span className="ad-quiet sc-used" data-source-used={n.party} role="status">{PANEL_COPY.used}</span>
                      : <button type="button" className="ad-btn secondary sm" data-source-use={n.party} disabled={!!working || !!busy} onClick={() => use(n)}>{PANEL_COPY.use}</button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p className="ck-line ad-quiet" data-source-no-numbers="">{PANEL_COPY.noNumbers}</p>}
        </div>
      ) : null}
      {view.canRun ? (
        <div className="ck-actions">
          <button type="button" className="ad-btn secondary sm" data-source-run="" disabled={!!working || !!busy} onClick={run}>{view.again ? PANEL_COPY.again : PANEL_COPY.first}</button>
        </div>
      ) : null}
      {view.state === 'running' ? <div className="ck-actions"><button type="button" className="ad-btn secondary sm" data-source-reload="" disabled={!!working} onClick={load}>{PANEL_COPY.reload}</button></div> : null}
      <style jsx global>{`
        .sc-part { margin-top: 16px; }
        .sc-part > .ck-label { margin-bottom: 6px; }
        .sc-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
        .sc-meta { font-size: 13px; }
        .sc-source[data-inline-link] { color: inherit; text-decoration: underline; overflow-wrap: anywhere; }
        .sc-number { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
        .sc-used { font-size: 13px; font-weight: 700; }
      `}</style>
    </section>
  );
}
