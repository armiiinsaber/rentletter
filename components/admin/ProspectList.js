// components/admin/ProspectList.js
// The CRM's List view (pages/admin/crm.js): every record in one list, sorted by priority by
// default (1 at the top, records with no priority after, most recently touched first), each with
// its category as a small label and its status, filtered by category and by status. A prospect
// (a record with db/027's fields) opens ProspectSheet, which shows and edits those fields; any
// other record opens the CRM's own lead drawer. Before db/027 has run the list still shows every
// record, with one quiet line asking for it and no filters. The CRM's look (.crm-ag-*, .ad-*):
// nothing new to learn. Writes go through /api/admin/crm (save_prospect).
import { useMemo, useState } from 'react';
import { C } from '../theme';
import { Icon } from '../ui';
import { Sheet } from './AdminShell';
import { Notes } from '../crm/Drawers';

export const CATEGORIES = [
  { key: 'A', label: 'Rent guarantee PMs', short: 'Rent guarantee' },
  { key: 'B', label: 'Leasing brokerages and teams', short: 'Leasing' },
  { key: 'C', label: 'Condo PMs for investors', short: 'Condo PMs' },
  { key: 'D', label: 'Later', short: 'Later' },
];
export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
export const STATUSES = [
  { key: 'to_contact', label: 'To contact' },
  { key: 'intro_drafted', label: 'Intro drafted' },
  { key: 'talking', label: 'Talking' },
  { key: 'parked', label: 'Parked' },
  { key: 'watch', label: 'Watch' },
];
export const STATUS = Object.fromEntries(STATUSES.map((s) => [s.key, s]));
const SORTS = [{ key: 'priority', label: 'Priority' }, { key: 'recent', label: 'Recently touched' }, { key: 'name', label: 'Name' }];

export const isProspect = (l) => !!(l && (l.category || l.priority != null || l.status));
const recent = (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
export function sortRecords(list, sort = 'priority') {
  const out = [...list];
  if (sort === 'name') return out.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { sensitivity: 'base' }));
  if (sort === 'recent') return out.sort(recent);
  return out.sort((a, b) => {
    const pa = a.priority == null ? Infinity : a.priority; const pb = b.priority == null ? Infinity : b.priority;
    return pa !== pb ? pa - pb : recent(a, b);
  });
}
export function filterRecords(list, { category = 'all', status = 'all' } = {}) {
  return list.filter((l) => (category === 'all' || l.category === category) && (status === 'all' || l.status === status));
}

export function PinnedNotes({ pins }) {
  if (!pins || !pins.length) return null;
  return (
    <aside className="crm-pins" aria-label="Pinned">
      {pins.map((p) => <p key={p.id} className="crm-pin" data-pin=""><span className="ad-tick" aria-hidden="true" /><span className="crm-pin-t">{p.body}</span></p>)}
    </aside>
  );
}

export function CategoryLabel({ category }) {
  const c = CATEGORY[category]; if (!c) return null;
  return <span className="ad-pill quiet crm-cat" title={c.label} data-category={c.key}><span className="crm-cat-k">{c.key}</span>{c.short}</span>;
}

export default function ProspectList({ leads, fields, onOpen }) {
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('priority');
  const shown = useMemo(() => sortRecords(fields ? filterRecords(leads, { category, status }) : leads, fields ? sort : 'recent'), [leads, fields, category, status, sort]);
  const counts = useMemo(() => Object.fromEntries(CATEGORIES.map((c) => [c.key, leads.filter((l) => l.category === c.key).length])), [leads]);
  return (
    <div className="crm-list" data-crm-list="">
      {fields ? (
        <div className="crm-filters">
          <div className="ad-seg crm-cat-seg" role="group" aria-label="Category">
            <button type="button" aria-pressed={category === 'all'} className={category === 'all' ? 'on' : ''} onClick={() => setCategory('all')}>All</button>
            {CATEGORIES.map((c) => <button key={c.key} type="button" aria-pressed={category === c.key} className={category === c.key ? 'on' : ''} onClick={() => setCategory(c.key)} title={`${c.key} ${c.label}`} aria-label={`${c.key} ${c.label}, ${counts[c.key]}`}>{c.key}</button>)}
          </div>
          <label className="crm-filter"><span className="ad-f-l">Status</span>
            <select className="ad-input" value={status} onChange={(e) => setStatus(e.target.value)} data-filter="status">
              <option value="all">Every status</option>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className="crm-filter"><span className="ad-f-l">Sort</span>
            <select className="ad-input" value={sort} onChange={(e) => setSort(e.target.value)} data-filter="sort">
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
        </div>
      ) : <p className="ad-quiet crm-list-missing" data-prospects-missing="">Run db/027 in Supabase to add the prospect fields.</p>}
      {fields && category !== 'all' && <p className="ad-quiet crm-list-cat">{category} {CATEGORY[category].label}</p>}
      {shown.length ? (
        <ul className="crm-ag-list">
          {shown.map((l) => (
            <li key={l.id} className="crm-ag-row crm-li" data-record={l.id} data-priority={l.priority ?? ''}>
              <button type="button" className="crm-ag-main" onClick={() => onOpen(l)}>
                <span className="crm-rank ad-num" aria-label={l.priority != null ? `Priority ${l.priority}` : 'No priority'}>{l.priority != null ? l.priority : ''}</span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="crm-ag-name">{l.name}</span>
                  {(l.category || l.status || l.priority != null) && <span className="crm-li-meta">{l.priority != null && <span className="crm-rank-in ad-num" aria-hidden="true">{l.priority}</span>}<CategoryLabel category={l.category} />{l.status && <span className="crm-li-status" data-status={l.status}>{STATUS[l.status]?.label}</span>}</span>}
                  {l.next_step && <span className="crm-ag-what crm-li-next">{l.next_step}</span>}
                </span>
                <span className="crm-li-chev" aria-hidden="true"><Icon name="chevron" size={14} color={C.instMute} /></span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="ad-quiet crm-list-empty">Nothing matches these filters.</p>}
    </div>
  );
}

// ── the prospect sheet: db/027's fields, read and edited ──
const contactsText = (list) => (list || []).map((c) => (c.role ? `${c.name}, ${c.role}` : c.name)).join('\n');
const contactsFrom = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(','); return i < 0 ? { name: l, role: null } : { name: l.slice(0, i).trim(), role: l.slice(i + 1).trim() || null }; });
const formOf = (l) => ({ category: l.category || '', priority: l.priority != null ? String(l.priority) : '', status: l.status || '', fit: l.fit || '', screening_tool: l.screening_tool || '', contacts: contactsText(l.contacts), reach: l.reach || '', next_step: l.next_step || '' });
const bodyOf = (f) => ({ category: f.category || null, priority: f.priority === '' ? null : Number(f.priority), status: f.status || null, fit: f.fit, screening_tool: f.screening_tool, contacts: contactsFrom(f.contacts), reach: f.reach, next_step: f.next_step });

function Fact({ label, children, empty = 'Not known yet' }) {
  return (
    <div className="crm-pf">
      <dt className="ad-f-l">{label}</dt>
      <dd className={children ? 'crm-pf-v' : 'crm-pf-v quiet'}>{children || empty}</dd>
    </div>
  );
}

export function ProspectSheet({ lead, notes, onSave, onAddNote, onDeleteNote, onOpenLead, onClose }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => formOf(lead));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(lead));
  const save = async (e) => { e?.preventDefault(); if (busy) return; setBusy(true); setErr(''); const r = await onSave(lead.id, bodyOf(form)); setBusy(false); if (r?.error) { setErr(r.error); return; } setEditing(false); };
  const quickStatus = async (status) => { setErr(''); const r = await onSave(lead.id, { status: status || null }); if (r?.error) setErr(r.error); else setForm((f) => ({ ...f, status })); };
  const c = CATEGORY[lead.category];
  const eyebrow = [lead.priority != null ? `Priority ${lead.priority}` : null, c ? `${c.key} ${c.label}` : null].filter(Boolean).join(' · ') || 'Prospect';
  return (
    <Sheet eyebrow={eyebrow} title={lead.name} wide onClose={() => { if (!editing || !dirty || window.confirm('Discard unsaved changes?')) onClose(); }}
      footer={editing ? (
        <><button type="submit" form="crm-prospect-form" className="ad-btn primary" disabled={busy || !dirty}>{busy ? 'Saving' : 'Save'}</button><button type="button" className="ad-btn ghost" onClick={() => { setForm(formOf(lead)); setEditing(false); }} disabled={busy}>Cancel</button>{err && <span role="alert" className="crm-pf-err">{err}</span>}</>
      ) : (
        <><button type="button" className="ad-btn secondary" onClick={() => setEditing(true)}><Icon name="edit" size={14} /> Edit details</button><button type="button" className="ad-btn ghost" onClick={() => onOpenLead(lead.id)}>Stage and dates</button>{err && <span role="alert" className="crm-pf-err">{err}</span>}</>
      )}>
      {!editing ? (
        <>
          <label className="ad-f crm-pf-status"><span className="ad-f-l">Status</span>
            <select className="ad-input" value={lead.status || ''} onChange={(e) => quickStatus(e.target.value)} data-prospect-status="">
              <option value="">No status</option>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <dl className="crm-pfs">
            <Fact label="Why they fit">{lead.fit}</Fact>
            <Fact label="Screening tool now">{lead.screening_tool}</Fact>
            <Fact label="Contacts">{lead.contacts?.length ? <ul className="crm-pf-people">{lead.contacts.map((p, i) => <li key={i}><span className="crm-pf-name">{p.name}</span>{p.role ? <span className="crm-pf-role">{p.role}</span> : null}</li>)}</ul> : null}</Fact>
            <Fact label="How we reach them">{lead.reach}</Fact>
            <Fact label="Next step" empty="None set">{lead.next_step}</Fact>
            {lead.phone ? <Fact label="Phone"><a className="crm-fact" href={`tel:${lead.phone}`}><Icon name="phone" size={14} color={C.instMute} />{lead.phone}</a></Fact> : null}
          </dl>
          <section style={{ marginTop: 18 }}>
            <div className="ad-eyebrow">Notes</div>
            <Notes notes={notes} onAdd={(t) => onAddNote({ leadId: lead.id, body: t })} onDelete={onDeleteNote} />
          </section>
        </>
      ) : (
        <form id="crm-prospect-form" onSubmit={save} className="crm-form">
          <label className="ad-f"><span className="ad-f-l">Category</span>
            <select className="ad-input" value={form.category} onChange={set('category')}>
              <option value="">None</option>
              {CATEGORIES.map((x) => <option key={x.key} value={x.key}>{x.key} {x.label}</option>)}
            </select>
          </label>
          <label className="ad-f"><span className="ad-f-l">Priority</span><input className="ad-input" type="number" inputMode="numeric" min={1} max={999} step={1} value={form.priority} onChange={set('priority')} placeholder="1 is the top" /></label>
          <label className="ad-f"><span className="ad-f-l">Status</span>
            <select className="ad-input" value={form.status} onChange={set('status')}>
              <option value="">No status</option>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className="ad-f"><span className="ad-f-l">Screening tool now</span><input className="ad-input" value={form.screening_tool} onChange={set('screening_tool')} placeholder="Not known yet" maxLength={160} /></label>
          <label className="ad-f span"><span className="ad-f-l">Why they fit</span><textarea className="ad-input" rows={3} value={form.fit} onChange={set('fit')} maxLength={600} /></label>
          <label className="ad-f span"><span className="ad-f-l">Contacts, one a line: name, role</span><textarea className="ad-input" rows={3} value={form.contacts} onChange={set('contacts')} placeholder={'Blair Anderson, Broker of Record'} /></label>
          <label className="ad-f span"><span className="ad-f-l">How we reach them</span><input className="ad-input" value={form.reach} onChange={set('reach')} placeholder="Warm, through a friend" maxLength={200} /></label>
          <label className="ad-f span"><span className="ad-f-l">Next step</span><textarea className="ad-input" rows={2} value={form.next_step} onChange={set('next_step')} maxLength={600} /></label>
        </form>
      )}
    </Sheet>
  );
}

// The list's own styles, beside the CRM's (pages/admin/crm.js mounts it once).
export function ProspectStyles() {
  return (
    <style jsx global>{`
      .crm-pins { margin: 0 0 14px; display: grid; gap: 6px; }
      .crm-pin { display: flex; align-items: baseline; gap: 9px; margin: 0; font-size: 13.5px; line-height: 1.5; color: ${C.instMute}; }
      .crm-pin .ad-tick { transform: translateY(1px); }
      .crm-pin-t { min-width: 0; text-wrap: balance; }
      .crm-filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 12px; margin-bottom: 12px; }
      .crm-cat-seg button { min-width: 40px; padding: 8px 12px; }
      .crm-filter { display: grid; gap: 4px; min-width: 0; }
      .crm-filter .ad-input { min-height: 40px; padding-top: 8px; padding-bottom: 8px; width: auto; min-width: 168px; }
      @media (max-width: 719px) { .crm-cat-seg { width: 100%; } .crm-filter { flex: 1 1 140px; } .crm-filter .ad-input { width: 100%; min-width: 0; } }
      .crm-list-missing, .crm-list-cat { margin: 0 0 12px; font-size: 13.5px; }
      .crm-list-empty { margin: 4px 0 0; font-size: 14px; }
      .crm-rank { flex: 0 0 22px; align-self: flex-start; padding-top: 1px; font-size: 15px; font-weight: 800; color: ${C.instMute}; text-align: right; }
      .crm-li .crm-ag-name { text-wrap: balance; }
      .crm-li-chev { display: inline-flex; flex-shrink: 0; }
      .crm-rank-in { display: none; font-size: 13px; font-weight: 800; color: ${C.instText}; min-width: 14px; }
      /* A narrow phone: the priority moves into the label line and the chevron goes (the whole row
         is the button), so a three word company name holds one line. */
      @media (max-width: 419.98px) { .crm-rank { display: none; } .crm-rank-in { display: inline; } .crm-li-chev { display: none; } }
      .crm-li-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 4px 0 3px; }
      .crm-cat { gap: 6px; }
      .crm-cat-k { color: ${C.instText}; }
      .crm-li-status { font-size: 12px; font-weight: 700; color: ${C.instText}; }
      .crm-li-next { text-wrap: balance; }
      .crm-pf-status { max-width: 260px; margin-bottom: 14px; }
      .crm-pfs { display: grid; gap: 12px; margin: 0; }
      .crm-pf { display: grid; gap: 4px; min-width: 0; }
      .crm-pf-v { margin: 0; font-size: 14.5px; line-height: 1.55; color: ${C.instText}; text-wrap: balance; overflow-wrap: anywhere; }
      .crm-pf-v.quiet { color: ${C.instMute}; }
      .crm-pf-people { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
      .crm-pf-name { display: block; font-weight: 700; }
      .crm-pf-role { display: block; font-size: 13px; color: ${C.instMute}; text-wrap: balance; }
      .crm-pf-err { font-size: 13px; color: ${C.instDangerText}; }
    `}</style>
  );
}
