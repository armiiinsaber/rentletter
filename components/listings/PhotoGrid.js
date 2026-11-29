// components/listings/PhotoGrid.js
// The photos of a listing on the listing form: a grid of thumbnails with the cover marked, an Add
// photos tile, and each photo's own upload state. Up to 15 (lib/listingPhotos.js MAX_PHOTOS).
//
// Before a photo leaves the browser it is drawn onto a canvas no longer than 2400px on its long
// edge and re encoded as JPEG at about 0.85. A canvas holds pixels only, so the file that is sent
// has no EXIF block and no GPS position; the server cleans the bytes again (cleanJpeg). A file over
// 20 MB is refused before any of that, with a plain line.
//
// The order: drag a photo with a mouse; on a phone press and hold, then drag. Each photo's menu
// has Make cover, Move up, Move down and Remove, so the order can always be changed without a
// drag. The first photo is the cover. Every change of order is saved at once.
//
// On a listing that exists (listingId) a photo uploads as soon as it is picked. On a new listing
// the photos wait in the grid and upload once the listing is saved: the parent calls
// ref.current.uploadTo(listingId). A failed upload shows Retry on that photo and nowhere else.
// Where db/028 has not run the grid draws nothing at all.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { C, LIGHT } from '../theme';
import { MAX_PHOTOS, MAX_SOURCE_BYTES, MAX_STORED_BYTES, PHOTO_LONG_EDGE, PHOTO_JPEG_QUALITY, TOO_LARGE_MESSAGE, TOO_MANY_MESSAGE, makeCover, moveUp, moveDown, movePhoto } from '../../lib/listingPhotos';

const UNREADABLE_MESSAGE = 'This browser could not read that photo. Choose a JPEG or PNG.';
const HOLD_MS = 350; // press and hold before a touch drag starts
const SLOP = 6; // pixels a mouse moves before a press becomes a drag

// One file, decoded, scaled to the long edge and re encoded: pixels only, so no metadata survives.
//   -> { blob, width, height } | throws
export async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const el = new Image(); el.onload = () => resolve(el); el.onerror = () => reject(new Error('unreadable')); el.src = url; });
    const w = img.naturalWidth; const h = img.naturalHeight;
    if (!(w > 0 && h > 0)) throw new Error('unreadable');
    const scale = Math.min(1, PHOTO_LONG_EDGE / Math.max(w, h));
    const width = Math.max(1, Math.round(w * scale)); const height = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = LIGHT.card; ctx.fillRect(0, 0, width, height); // a transparent PNG gets a white ground
    ctx.drawImage(img, 0, 0, width, height);
    // A photo with a great deal of detail can pass the upload limit at 0.85: step the quality down.
    for (const q of [PHOTO_JPEG_QUALITY, 0.75, 0.6, 0.45]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
      if (!blob) throw new Error('unreadable');
      if (blob.size <= MAX_STORED_BYTES) return { blob, width, height };
    }
    throw new Error('unreadable');
  } finally { URL.revokeObjectURL(url); }
}

// One upload with its progress.  -> { ok, status, body }
function sendPhoto(listingId, blob, onProgress) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/listings/photo-upload?listingId=${encodeURIComponent(listingId)}`);
    xhr.setRequestHeader('Content-Type', 'image/jpeg');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => { let body = null; try { body = JSON.parse(xhr.responseText); } catch (e) { body = null; } resolve({ ok: xhr.status === 200, status: xhr.status, body }); };
    xhr.onerror = () => resolve({ ok: false, status: 0, body: null });
    xhr.send(blob);
  });
}
const post = async (body) => {
  try { const r = await fetch('/api/listings/photos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { ok: r.ok, body: await r.json().catch(() => null) }; }
  catch (e) { return { ok: false, body: null }; }
};

let keySeq = 0;
const PhotoGrid = forwardRef(function PhotoGrid({ listingId = null, available = null, onChange = null, onAvailable = null }, ref) {
  // available: true or false when the parent knows whether db/028 has run; null asks the server.
  const [ready, setReady] = useState(false);
  const [off, setOff] = useState(available === false);
  // item: { key, id, url, status: 'waiting' | 'sending' | 'done' | 'failed', progress, blob }
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState(null); // the key of the photo whose menu is open
  const [drag, setDrag] = useState(null); // { key, x, y, w, h, dx, dy, url }
  const itemsRef = useRef(items); itemsRef.current = items;
  const idRef = useRef(listingId); idRef.current = listingId;
  const fileRef = useRef(null); const gridRef = useRef(null); const press = useRef(null);
  const queue = useRef(Promise.resolve());
  const patch = (key, p) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));

  // What the listing already holds, or whether photos are on at all.
  useEffect(() => {
    let live = true;
    if (available === false) { setOff(true); return undefined; }
    (async () => {
      const r = await post(listingId ? { listingId, action: 'list' } : { action: 'probe' });
      if (!live) return;
      if (!r.ok || !r.body || r.body.available !== true) { setOff(true); if (onAvailable) onAvailable(false); return; }
      if (onAvailable) onAvailable(true);
      if (listingId) setItems((list) => [...(r.body.photos || []).map((p) => ({ key: `p${p.id}`, id: p.id, url: p.url, status: 'done', progress: 1, blob: null })), ...list.filter((it) => it.status !== 'done')]);
      setReady(true);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingId]);
  useEffect(() => { if (onChange) onChange({ count: items.length, waiting: items.filter((it) => it.status !== 'done').length }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [items]);
  // The previews made in this browser are released when the grid goes.
  useEffect(() => () => { for (const it of itemsRef.current) if (it.blob && it.url) URL.revokeObjectURL(it.url); }, []);

  // The order as the server holds it: the photos that are stored, in the grid's order.
  const saveOrder = async (list) => {
    const ids = list.filter((it) => it.status === 'done' && it.id).map((it) => it.id);
    if (!idRef.current || ids.length < 2) return;
    const r = await post({ listingId: idRef.current, action: 'order', order: ids });
    if (!r.ok) setNote('The new order was not saved. Try again.');
  };
  const reorder = (next) => { setItems(next); setNote(''); saveOrder(next); };
  const byKeys = (keys) => keys.map((k) => itemsRef.current.find((it) => it.key === k)).filter(Boolean);
  const keysNow = () => itemsRef.current.map((it) => it.key);

  const upload = async (key, id = idRef.current) => {
    const it = itemsRef.current.find((x) => x.key === key);
    if (!it || !it.blob || !id || it.status === 'sending' || it.status === 'done') return false;
    patch(key, { status: 'sending', progress: 0 });
    const r = await sendPhoto(id, it.blob, (p) => patch(key, { progress: p }));
    if (!r.ok || !r.body || !r.body.photo) { patch(key, { status: 'failed', progress: 0 }); if (r.body && r.body.code === 'limit') setNote(TOO_MANY_MESSAGE); return false; }
    // The local preview stays on screen; the stored photo's id makes it one of the listing's own.
    patch(key, { status: 'done', progress: 1, id: r.body.photo.id });
    return true;
  };
  // Every waiting photo, one after another, in the grid's order; then the order is saved.
  const uploadAll = async (id = idRef.current) => {
    idRef.current = id;
    let failed = 0;
    for (const key of keysNow()) { const it = itemsRef.current.find((x) => x.key === key); if (it && (it.status === 'waiting' || it.status === 'failed')) { if (!(await upload(key, id))) failed += 1; } }
    await new Promise((r) => setTimeout(r, 0));
    await saveOrder(itemsRef.current);
    return { failed, count: itemsRef.current.length };
  };
  useImperativeHandle(ref, () => ({ uploadTo: uploadAll, count: () => itemsRef.current.length, waiting: () => itemsRef.current.filter((it) => it.status !== 'done').length }));

  const pick = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = '';
    setNote('');
    let room = MAX_PHOTOS - itemsRef.current.length; let said = '';
    for (const file of files) {
      if (room <= 0) { said = TOO_MANY_MESSAGE; break; }
      if (file.size > MAX_SOURCE_BYTES) { said = TOO_LARGE_MESSAGE; continue; }
      let made = null;
      try { made = await preparePhoto(file); } catch (err) { said = UNREADABLE_MESSAGE; continue; }
      room -= 1;
      const key = `n${++keySeq}`;
      const item = { key, id: null, url: URL.createObjectURL(made.blob), status: 'waiting', progress: 0, blob: made.blob };
      itemsRef.current = [...itemsRef.current, item];
      setItems((list) => [...list, item]);
      // One upload at a time, in the order picked, so the listing holds them in the grid's order.
      if (idRef.current) queue.current = queue.current.then(() => upload(key)).then(() => { if (!itemsRef.current.some((it) => it.status === 'sending' || it.status === 'waiting')) return saveOrder(itemsRef.current); return null; });
    }
    if (said) setNote(said);
  };

  const remove = async (key) => {
    setMenu(null);
    const it = itemsRef.current.find((x) => x.key === key); if (!it) return;
    if (it.status === 'done' && it.id && idRef.current) {
      const r = await post({ listingId: idRef.current, action: 'remove', photoId: it.id });
      if (!r.ok) { setNote('That photo was not removed. Try again.'); return; }
    }
    if (it.blob && it.url) URL.revokeObjectURL(it.url);
    setItems((list) => list.filter((x) => x.key !== key));
  };
  const act = (fn, key) => { setMenu(null); reorder(byKeys(fn(keysNow(), key))); };

  // ── drag: a mouse drags after a few pixels, a finger after a hold. A copy of the photo follows
  // the pointer (transform only) and the grid reorders under it. ──
  const endPress = () => { const p = press.current; if (p && p.timer) clearTimeout(p.timer); press.current = null; };
  const begin = (p, x, y) => {
    const el = gridRef.current && gridRef.current.querySelector(`[data-photo="${p.key}"]`); if (!el) return;
    const r = el.getBoundingClientRect(); const it = itemsRef.current.find((i) => i.key === p.key);
    p.dragging = true; p.moved = false; setMenu(null);
    setDrag({ key: p.key, x: r.left, y: r.top, w: r.width, h: r.height, dx: x - p.x, dy: y - p.y, url: it ? it.url : '' });
  };
  const onDown = (e, key) => {
    if (e.button != null && e.button !== 0) return;
    if (e.target.closest('[data-photo-menu], [data-photo-retry]')) return;
    const p = { key, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', dragging: false, moved: false, timer: null };
    press.current = p;
    if (p.touch) p.timer = setTimeout(() => { if (press.current === p) begin(p, p.x, p.y); }, HOLD_MS);
  };
  useEffect(() => {
    const move = (e) => {
      const p = press.current; if (!p || e.pointerId !== p.id) return;
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP;
      if (!p.dragging) { if (p.touch) { if (far) endPress(); return; } if (!far) return; begin(p, e.clientX, e.clientY); }
      p.moved = true;
      setDrag((d) => (d ? { ...d, dx: e.clientX - p.x, dy: e.clientY - p.y } : d));
      const under = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest && el.closest('[data-photo]')).find(Boolean);
      const over = under ? under.getAttribute('data-photo') : null;
      if (over && over !== p.key) { const keys = keysNow(); const next = byKeys(movePhoto(keys, p.key, keys.indexOf(over))); itemsRef.current = next; setItems(next); }
    };
    const up = (e) => {
      const p = press.current; if (!p || (e.pointerId != null && e.pointerId !== p.id)) return;
      const moved = p.dragging && p.moved; endPress(); setDrag(null);
      if (moved) { setNote(''); saveOrder(itemsRef.current); }
    };
    // A finger that is dragging a photo must not scroll the page under it.
    const touchMove = (e) => { if (press.current && press.current.dragging) e.preventDefault(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    window.addEventListener('touchmove', touchMove, { passive: false });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('touchmove', touchMove); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The menu closes on a press anywhere else and on Escape.
  useEffect(() => {
    if (!menu) return undefined;
    const away = (e) => { if (!e.target.closest || !e.target.closest('[data-photo-menu]')) setMenu(null); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(null); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [menu]);

  if (off || !ready) return null;
  const full = items.length >= MAX_PHOTOS;
  return (
    <div className="pg" data-photo-grid="">
      <div className="pg-head">
        <span className="pg-label" id="pg-label">Photos<span className="pg-opt"> (optional)</span></span>
        <span className="pg-count" data-photo-count="">{items.length} of {MAX_PHOTOS}</span>
      </div>
      <ul className="pg-grid" ref={gridRef} aria-labelledby="pg-label">
        {items.map((it, i) => (
          <li key={it.key} className="pg-tile" data-photo={it.key} data-status={it.status} data-lifted={drag && drag.key === it.key ? '' : undefined} onPointerDown={(e) => onDown(e, it.key)} onContextMenu={(e) => e.preventDefault()}>
            <img className="pg-img" src={it.url} alt={`Photo ${i + 1}${i === 0 ? ', the cover' : ''}`} draggable={false} decoding="async" />
            {i === 0 ? <span className="pg-cover" data-photo-cover="">Cover</span> : null}
            {it.status === 'sending' || it.status === 'waiting' ? (
              <span className="pg-state" role="status">
                <span className="pg-state-text">{it.status === 'sending' ? `Uploading ${Math.round(it.progress * 100)}%` : 'Waiting'}</span>
                <span className="pg-bar" aria-hidden="true"><span className="pg-bar-fill" style={{ transform: `scaleX(${it.status === 'sending' ? Math.max(0.04, it.progress) : 0})` }} /></span>
              </span>
            ) : null}
            {it.status === 'failed' ? (
              <span className="pg-state pg-failed" role="alert">
                <span className="pg-state-text">Not uploaded</span>
                <button type="button" className="pg-retry" data-photo-retry="" onClick={() => (idRef.current ? upload(it.key) : null)}>Retry</button>
              </span>
            ) : null}
            <span className="pg-menu-wrap" data-photo-menu="">
              <button type="button" className="pg-menu-btn" aria-haspopup="menu" aria-expanded={menu === it.key} aria-label={`Photo ${i + 1} options`} onClick={() => setMenu((m) => (m === it.key ? null : it.key))}>
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="3.5" cy="9" r="1.6" fill="currentColor" /><circle cx="9" cy="9" r="1.6" fill="currentColor" /><circle cx="14.5" cy="9" r="1.6" fill="currentColor" /></svg>
              </button>
              {menu === it.key ? (
                <span className="pg-menu" role="menu" data-end={i % 2 === 1 ? '' : undefined}>
                  <button type="button" role="menuitem" disabled={i === 0} onClick={() => act(makeCover, it.key)}>Make cover</button>
                  <button type="button" role="menuitem" disabled={i === 0} onClick={() => act(moveUp, it.key)}>Move up</button>
                  <button type="button" role="menuitem" disabled={i === items.length - 1} onClick={() => act(moveDown, it.key)}>Move down</button>
                  <button type="button" role="menuitem" className="pg-menu-remove" onClick={() => remove(it.key)}>Remove</button>
                </span>
              ) : null}
            </span>
          </li>
        ))}
        {!full ? (
          <li className="pg-tile pg-add-tile">
            <button type="button" className="pg-add" data-photo-add="" onClick={() => fileRef.current && fileRef.current.click()}>
              <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 4v14M4 11h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /></svg>
              <span>Add photos</span>
            </button>
          </li>
        ) : null}
      </ul>
      <input ref={fileRef} className="pg-file" type="file" accept="image/*,.heic,.heif" multiple onChange={pick} tabIndex={-1} aria-hidden="true" data-photo-input="" />
      {note ? <p className="pg-note" role="alert" data-photo-note="">{note}</p> : null}
      {items.length > 1 ? <p className="pg-help">The first photo is the cover. Drag to reorder, or use a photo&rsquo;s menu.</p> : null}
      {!listingId && items.length ? <p className="pg-help" data-photo-later="">Photos upload when you save the listing.</p> : null}
      {drag ? <span className="pg-ghost" aria-hidden="true" style={{ left: drag.x, top: drag.y, width: drag.w, height: drag.h, backgroundImage: `url("${drag.url}")`, transform: `translate3d(${drag.dx}px, ${drag.dy}px, 0) scale(1.04)` }} /> : null}
      <style jsx>{`
        .pg { margin-bottom: var(--s-4); }
        .pg-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-3); margin-bottom: var(--s-2); }
        .pg-label { font-size: var(--t-body-2); font-weight: 700; color: ${C.ink}; line-height: 1.3; }
        .pg-opt { font-weight: 500; color: ${C.inkMute}; }
        .pg-count { font-size: 13px; color: ${C.inkMute}; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .pg-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-2); }
        .pg-tile { position: relative; aspect-ratio: 4 / 3; border-radius: 12px; background: ${C.paperDeep}; border: 1px solid ${C.rule}; overflow: visible; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: pan-y; cursor: grab; }
        .pg-tile[data-lifted] { opacity: 0.35; }
        .pg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: 11px; pointer-events: none; -webkit-user-drag: none; }
        .pg-cover { position: absolute; left: 6px; top: 6px; padding: 3px 8px; border-radius: 999px; background: ${C.inkFill}; color: ${C.onInk}; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; line-height: 1.4; pointer-events: none; }
        .pg-state { position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 4px; padding: 6px 8px 8px; border-radius: 0 0 11px 11px; background: ${C.inkFill}; color: ${C.onInk}; opacity: 0.94; }
        .pg-state-text { font-size: 12px; font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .pg-bar { display: block; position: relative; height: 3px; border-radius: 2px; overflow: hidden; }
        .pg-bar::before { content: ''; position: absolute; inset: 0; background: currentColor; opacity: 0.28; }
        .pg-bar-fill { display: block; position: relative; height: 100%; background: ${C.onInk}; transform-origin: left center; }
        .pg-failed { flex-direction: row; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 4px 4px 8px; }
        .pg-retry { min-height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid ${C.onInk}; background: transparent; color: ${C.onInk}; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; position: relative; }
        .pg-retry::after { content: ''; position: absolute; inset: -6px; }
        .pg-menu-wrap { position: absolute; right: 4px; top: 4px; }
        .pg-menu-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 999px; border: 0; background: ${C.inkFill}; color: ${C.onInk}; cursor: pointer; position: relative; opacity: 0.9; }
        .pg-menu-btn::after { content: ''; position: absolute; inset: -6px; }
        .pg-menu { position: absolute; z-index: 5; top: 38px; right: 0; min-width: 160px; display: flex; flex-direction: column; padding: 6px; border-radius: 12px; border: 1px solid ${C.rule}; background: ${C.card}; box-shadow: 0 2px 4px rgba(var(--c-shadow-rgb), 0.08), 0 14px 32px rgba(var(--c-shadow-rgb), 0.16); }
        .pg-menu button { min-height: 44px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: ${C.ink}; font: inherit; font-size: var(--t-body-2); font-weight: 600; text-align: left; white-space: nowrap; cursor: pointer; }
        .pg-menu button:disabled { color: ${C.inkMute}; opacity: 0.55; cursor: default; }
        .pg-menu button:not(:disabled):hover, .pg-menu button:focus-visible { background: ${C.paperDeep}; }
        .pg-menu .pg-menu-remove { color: ${C.danger}; }
        .pg-add-tile { border-style: dashed; border-color: ${C.ruleDark}; background: transparent; cursor: default; }
        .pg-add { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; border: 0; border-radius: 11px; background: transparent; color: ${C.ink}; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
        .pg-add:hover { background: ${C.paperDeep}; }
        .pg-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
        .pg-note { margin: var(--s-2) 0 0; font-size: var(--t-body-2); color: ${C.danger}; line-height: 1.4; text-wrap: balance; }
        .pg-help { margin: var(--s-2) 0 0; font-size: 13px; color: ${C.inkMute}; line-height: 1.5; text-wrap: balance; }
        .pg-ghost { position: fixed; z-index: 2000; border-radius: 12px; background-size: cover; background-position: center; box-shadow: 0 4px 8px rgba(var(--c-shadow-rgb), 0.12), 0 18px 40px rgba(var(--c-shadow-rgb), 0.24); pointer-events: none; will-change: transform; }
        @media (min-width: 560px) { .pg-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
        @media (prefers-reduced-motion: no-preference) {
          .pg-bar-fill { transition: transform 160ms linear; }
          .pg-tile { transition: opacity 120ms ease; }
        }
      `}</style>
    </div>
  );
});
export default PhotoGrid;
