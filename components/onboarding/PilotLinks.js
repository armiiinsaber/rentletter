// components/onboarding/PilotLinks.js  The founder office's Pilot links, on the Checks tab
// (pages/admin/checks.js), over /api/pilot/links and /api/pilot/sample:
//   make a link for a company (credits, days, how many may sign up), copy it with a real button,
//   see who signed up with each link, the newest first, each marked New until the link's sign ups
//   are opened, and switch a link off or on again
//   add the sample listing for one realtor who has none
// Where db/039-pilot-onboarding.sql has not run, nothing of this is drawn.
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { adminFetch } from '../admin/adminFetch';

const LINKS = '/api/pilot/links';
const post = (url, body) => adminFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { retry5xx: 0 });
const answered = (fn) => startTransition(fn);
const digits = (v, n) => String(v).replace(/\D/g, '').slice(0, n);
const when = (iso) => { try { return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return ''; } };

function CopyLink({ url }) {
  const [done, setDone] = useState(false);
  const t = useRef(0);
  useEffect(() => () => clearTimeout(t.current), []);
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {
      try { const ta = document.createElement('textarea'); ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (x) { ok = false; }
    }
    if (!ok) return;
    setDone(true); clearTimeout(t.current); t.current = setTimeout(() => setDone(false), 1500);
  };
  return <button type="button" className="ad-btn secondary sm" onClick={copy} data-pilot-copy="" aria-live="polite">{done ? 'Copied' : 'Copy link'}</button>;
}

export default function PilotLinks({ realtors = [], onChanged, onSignedOut }) {
  const [state, setState] = useState('loading'); // loading | ready | hidden
  const [links, setLinks] = useState([]);
  const [form, setForm] = useState({ company: '', credits: '100', days: '90', maxSignups: '5' });
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState('');
  const [who, setWho] = useState('');
  const [sampleNote, setSampleNote] = useState('');
  const [sampleErr, setSampleErr] = useState('');

  const load = useCallback(async () => {
    const { r, j } = await adminFetch(LINKS);
    answered(() => {
      if (r && r.status === 401) { onSignedOut(); return; }
      if (!r || !r.ok || !j || !j.ready) { setState('hidden'); return; }
      if (j.defaults) setForm((f) => (f.company ? f : { company: '', credits: String(j.defaults.credits), days: String(j.defaults.days), maxSignups: String(j.defaults.maxSignups) }));
      setLinks(j.links || []); setState('ready');
    });
  }, [onSignedOut]);
  useEffect(() => { load(); }, [load]);

  const act = async (label, body, after) => {
    if (busy) return;
    setBusy(label); setErr(''); setNote('');
    const { r, j } = await post(LINKS, body);
    answered(() => {
      setBusy('');
      if (r && r.status === 401) { onSignedOut(); return; }
      if (!r || !r.ok) { setErr((j && j.error) || 'That did not save.'); return; }
      if (after) after(j);
      load(); if (onChanged) onChanged();
    });
  };
  const create = () => act('create', { action: 'create', company: form.company, credits: form.credits, days: form.days, maxSignups: form.maxSignups }, (j) => { setNote(`Link made for ${j.link.company}.`); setForm((f) => ({ ...f, company: '' })); });
  // Opening a link's sign ups is what makes them no longer new.
  const toggle = (l) => {
    if (openId === l.id) { setOpenId(''); return; }
    setOpenId(l.id);
    if (l.fresh > 0) post(LINKS, { action: 'seen', id: l.id }).then(() => load());
  };
  const addSample = async () => {
    if (busy || !who) return;
    setBusy('sample'); setSampleErr(''); setSampleNote('');
    const { r, j } = await post('/api/pilot/sample', { profileId: who });
    answered(() => {
      setBusy('');
      if (r && r.status === 401) { onSignedOut(); return; }
      if (!r || !r.ok) { setSampleErr((j && j.error) || 'That did not save.'); return; }
      setSampleNote(`The sample listing was added for ${(realtors.find((x) => x.id === who) || {}).name || 'the realtor'}.`);
    });
  };

  if (state !== 'ready') return null;
  return (
    <section aria-labelledby="ck-links-h" data-pilot-links="">
      <h2 id="ck-links-h" className="ad-h2 ck-h2">Pilot links</h2>
      <div className="ad-card ck-card" style={{ marginTop: 0 }}>
        <div className="ck-fields two">
          <label className="ck-field"><span>Company name</span><input className="ad-input" value={form.company} maxLength={80} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Dash Realty" autoComplete="off" data-pilot-company-field="" /></label>
          <label className="ck-field"><span>Credits</span><input className="ad-input" inputMode="numeric" value={form.credits} onChange={(e) => setForm({ ...form, credits: digits(e.target.value, 5) })} data-pilot-credits-field="" /></label>
          <label className="ck-field"><span>Pilot length in days</span><input className="ad-input" inputMode="numeric" value={form.days} onChange={(e) => setForm({ ...form, days: digits(e.target.value, 4) })} data-pilot-days-field="" /></label>
          <label className="ck-field"><span>How many may sign up</span><input className="ad-input" inputMode="numeric" value={form.maxSignups} onChange={(e) => setForm({ ...form, maxSignups: digits(e.target.value, 4) })} data-pilot-max-field="" /></label>
        </div>
        <div className="ck-actions">
          <button type="button" className="ad-btn primary" disabled={!form.company.trim() || !!busy} onClick={create} data-pilot-create="">{busy === 'create' ? 'Making the link' : 'Create link'}</button>
        </div>
        {note ? <p className="ck-line ck-note" role="status" data-pilot-note="">{note}</p> : null}
        {err ? <p className="ck-line ck-note" role="alert" data-pilot-error="">{err}</p> : null}
      </div>
      {links.length ? (
        <ul className="ck-list" data-pilot-list="">
          {links.map((l) => (
            <li key={l.id} className="ad-card ck-card" data-pilot-link={l.code} data-pilot-active={l.active ? 'true' : 'false'} style={{ marginTop: 0 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span className="ck-name">{l.company}</span>
                {l.fresh > 0 ? <span className="ad-pill red" data-pilot-new="">{l.fresh} new</span> : null}
                {!l.active ? <span className="ad-pill quiet" data-pilot-off="">Switched off</span> : l.full ? <span className="ad-pill quiet" data-pilot-full="">Full</span> : null}
              </div>
              <div className="ad-mono ad-quiet" data-pilot-url="" style={{ overflowWrap: 'anywhere', marginTop: 4 }}>{l.url}</div>
              <div className="ad-quiet" data-pilot-count="" style={{ marginTop: 4 }}>{l.taken} of {l.maxSignups} signed up. {l.credits} credits, {l.days} days.</div>
              <div className="ck-actions">
                <CopyLink url={l.url} />
                <button type="button" className="ad-btn secondary sm" onClick={() => toggle(l)} aria-expanded={openId === l.id ? 'true' : 'false'} data-pilot-signups-open="">{openId === l.id ? 'Hide sign ups' : 'Sign ups'}</button>
                <button type="button" className="ad-btn secondary sm" disabled={!!busy} onClick={() => act(`active:${l.id}`, { action: 'active', id: l.id, active: !l.active })} data-pilot-switch="">{l.active ? 'Switch off' : 'Switch on'}</button>
              </div>
              {openId === l.id ? (
                l.signups.length ? (
                  <ul className="ck-attempts" data-pilot-signups="">
                    {l.signups.map((s) => (
                      <li key={s.id} data-pilot-signup="" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                        <span>{s.name}{s.email && s.email !== s.name ? ` (${s.email})` : ''}, {when(s.at)}</span>
                        {s.fresh ? <span className="ad-pill red" data-pilot-signup-new="">New</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : <p className="ck-line ad-quiet" data-pilot-signups="">Nobody has signed up with this link yet.</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <div className="ad-card ck-state"><p>No pilot link yet.</p></div>}
      <div className="ad-card ck-card" data-sample-add="">
        <div className="ck-label">Sample listing</div>
        <p className="ck-line ad-quiet">A new account starts with a sample listing. Add one here for a realtor who has none.</p>
        <label className="ck-field"><span>Realtor</span>
          <select className="ad-input" value={who} onChange={(e) => { setWho(e.target.value); setSampleNote(''); setSampleErr(''); }} data-sample-realtor="">
            <option value="">Choose a realtor</option>
            {realtors.map((r) => <option key={r.id} value={r.id}>{r.name}{r.email && r.email !== r.name ? ` (${r.email})` : ''}</option>)}
          </select>
        </label>
        <div className="ck-actions">
          <button type="button" className="ad-btn secondary" disabled={!who || !!busy} onClick={addSample} data-sample-add-button="">{busy === 'sample' ? 'Adding the sample' : 'Add sample listing'}</button>
        </div>
        {sampleNote ? <p className="ck-line ck-note" role="status" data-sample-add-note="">{sampleNote}</p> : null}
        {sampleErr ? <p className="ck-line ck-note" role="alert" data-sample-add-error="">{sampleErr}</p> : null}
      </div>
    </section>
  );
}
