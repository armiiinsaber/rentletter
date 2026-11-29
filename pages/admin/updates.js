// pages/admin/updates.js  FOUNDER ONLY. The office's Updates log: a dated list, newest first,
// each entry its date, a title in the serif and the body in the regular face. One Paste update
// box on top: the first line pasted is the title, the rest the body. An entry is deleted from the
// small menu on it, after a confirm. Same admin session and shell as /admin/crm; every read and
// write goes through /api/admin/updates (public.office_updates, db/027-office-updates-and-prospects.sql).
// Before db/027 has run the tab shows one quiet line asking for it, and nothing else.
import { useCallback, useEffect, useRef, useState } from 'react';
import { isAdmin } from '../../lib/adminAuth';
import { C, FONT } from '../../components/theme';
import { Icon } from '../../components/ui';
import { adminFetch } from '../../components/admin/adminFetch';
import AdminShell from '../../components/admin/AdminShell';
import Loader from '../../components/brand/Loader';

export async function getServerSideProps({ req, res }) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!(await isAdmin(req))) return { redirect: { destination: '/admin?next=/admin/updates', permanent: false } };
  return { props: {} };
}

// "Sat, Nov 28", with the year when it is not this year's; the founder's own calendar day.
const fmtUpdateDay = (iso, now = new Date()) => {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
};
// Each line of the body is a paragraph of its own, so no line break is forced inside one.
const paragraphs = (body) => String(body || '').split('\n').map((l) => l.trim()).filter(Boolean);

function EntryMenu({ title, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div ref={ref} className="ad-more-wrap">
      <button type="button" className="ad-iconbtn" aria-label={`More for ${title}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="more" size={16} /></button>
      {open && (
        <div className="ad-menu up-menu" role="menu">
          <button type="button" role="menuitem" data-destructive="" className="ad-menu-i up-del" onClick={() => { setOpen(false); onDelete(); }}>Delete<span className="ad-menu-hint">Asks you first</span></button>
        </div>
      )}
    </div>
  );
}

export default function Updates() {
  const [list, setList] = useState([]);
  const [state, setState] = useState('loading'); // loading | ready | missing | error | signedout
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const post = async (body) => {
    const { r, j } = await adminFetch('/api/admin/updates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { retry5xx: 0 });
    if (r && r.status === 401) { setState('signedout'); return { error: 'Signed out.' }; }
    if (j.code === 'migration_missing') { setState('missing'); return { error: j.error }; }
    if (!r || !r.ok) return { error: j.error || 'That didn’t save.' };
    return j;
  };
  const load = useCallback(async () => {
    const { r, j } = await adminFetch('/api/admin/updates');
    if (r && r.status === 401) { setState('signedout'); return; }
    if (!r || !r.ok) { setErr(j.error || (r ? `Could not load (${r.status}).` : 'Could not load. No response.')); setState('error'); return; }
    if (!j.exists) { setState('missing'); return; }
    setList(j.updates || []); setErr(''); setState('ready');
  }, []);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e?.preventDefault(); if (busy || !text.trim()) return;
    setBusy(true); setErr('');
    const r = await post({ action: 'add', text });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setList((l) => [r.update, ...l]); setText(''); say('Added.');
  };
  const remove = async (u) => {
    if (!window.confirm(`Delete “${u.title}”? This cannot be undone.`)) return;
    const r = await post({ action: 'delete', id: u.id });
    if (r.error) { say(r.error); return; }
    setList((l) => l.filter((x) => x.id !== u.id)); say('Deleted.');
  };

  return (
    <AdminShell page="updates" title="Updates">
      <main className="ad-wrap">
        <div className="up-col">
          <div className="ad-head">
            <div style={{ minWidth: 0 }}>
              <div className="ad-eyebrow">Updates</div>
              <h1 className="ad-h1">{state === 'ready' ? (list.length ? <><span className="ad-num">{list.length}</span> {list.length === 1 ? 'update' : 'updates'}, newest first.</> : 'Nothing logged yet.') : 'Updates.'}</h1>
            </div>
          </div>
          {state === 'loading' && <Loader label="Loading updates" tone="ink" />}
          {state === 'missing' && <p className="ad-quiet up-missing" data-updates-missing="">Run db/027 in Supabase to turn on updates.</p>}
          {state === 'signedout' && <div className="ad-card up-state"><div className="ad-eyebrow">Signed out</div><p>Your admin session ended.</p><a className="ad-btn primary" href="/admin?next=/admin/updates">Sign in again</a></div>}
          {state === 'error' && <div className="ad-card up-state" role="alert"><p>{err}</p><button type="button" className="ad-btn secondary" onClick={load}>Try again</button></div>}
          {state === 'ready' && (
            <form className="ad-card up-paste" onSubmit={add} data-paste="">
              <label className="ad-f">
                <span className="ad-f-l">Paste update</span>
                <textarea className="ad-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') add(e); }} placeholder={'The title on the first line\nThe body below it'} autoCapitalize="sentences" />
              </label>
              <div className="up-paste-f">
                <span className="ad-quiet">The first line becomes the title.</span>
                <button type="submit" className="ad-btn primary sm" disabled={busy || !text.trim()}>{busy ? 'Adding' : 'Add'}</button>
              </div>
              {err && <p role="alert" className="up-err">{err}</p>}
            </form>
          )}
          {state === 'ready' && list.length > 0 && (
            <ol className="up-list" aria-label="Updates, newest first">
              {list.map((u) => (
                <li key={u.id} className="up-entry" data-update={u.id}>
                  <div className="up-top">
                    <time className="up-date ad-num" dateTime={u.created_at}>{fmtUpdateDay(u.created_at)}</time>
                    <EntryMenu title={u.title} onDelete={() => remove(u)} />
                  </div>
                  <h2 className="up-title">{u.title}</h2>
                  {paragraphs(u.body).map((p, i) => <p key={i} className="up-body">{p}</p>)}
                </li>
              ))}
            </ol>
          )}
        </div>
      </main>
      {toast && <div role="status" className="ad-toast">{toast}</div>}
      <style jsx global>{`
        .up-col { max-width: 720px; }
        .up-missing { margin: 0; font-size: 14px; }
        .up-state { padding: 20px; max-width: 560px; }
        .up-state p { margin: 0 0 12px; font-size: 14px; line-height: 1.55; color: ${C.instMute}; }
        .up-paste { padding: 14px 16px 12px; display: grid; gap: 10px; margin-bottom: 8px; }
        .up-paste textarea { min-height: 112px; }
        .up-paste-f { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .up-err { margin: 0; font-size: 13px; color: ${C.instDangerText}; }
        .up-list { list-style: none; margin: 0; padding: 0; }
        .up-entry { padding: 18px 0 20px; border-bottom: 1px solid ${C.instRule}; }
        .up-entry:last-child { border-bottom: none; }
        .up-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: -8px 0 2px; }
        .up-date { font-size: 12.5px; font-weight: 700; letter-spacing: 0.02em; color: ${C.instMute}; }
        .up-menu { min-width: 200px; }
        .up-del { color: ${C.instDangerText}; }
        .up-title { font-family: ${FONT.serif}; font-weight: 600; font-size: clamp(20px, 2.4vw, 24px); line-height: 1.2; letter-spacing: -0.015em; color: ${C.instText}; margin: 0 0 8px; text-wrap: balance; overflow-wrap: anywhere; }
        .up-body { font-family: ${FONT.sans}; font-size: 15px; line-height: 1.6; color: ${C.instText}; margin: 0 0 8px; text-wrap: balance; overflow-wrap: anywhere; }
        .up-body:last-child { margin-bottom: 0; }
      `}</style>
    </AdminShell>
  );
}
