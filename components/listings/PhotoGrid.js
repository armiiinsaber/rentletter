// components/listings/PhotoGrid.js
// The photos of a listing, the first thing on the listing form. With none yet: one large drop zone
// the width of the form (Add photos), with a quiet Skip photos for now under it. Once there are
// photos: a grid of thumbnails with the cover marked, an Add photos tile, and each photo's own upload
// state. Up to 15 (lib/listingPhotos.js MAX_PHOTOS). Skip photos for now (onSkip) folds the zone to
// the Add photos tile and the form takes the focus to its first detail; photos stay optional, and
// nothing is said against skipping them. While an edit reads the stored photos the zone's place is
// held by a quiet block of its size, so the form under it does not jump when they arrive.
//
// Before a photo leaves the browser it is drawn onto a canvas no longer than 2400px on its long
// edge and re encoded as JPEG at about 0.85. A canvas holds pixels only, so the file that is sent
// has no EXIF block and no GPS position; the server cleans the bytes again (cleanJpeg). A file over
// 20 MB is refused before any of that, with a plain line.
//
// Adding: the drop zone or the Add photos tile opens the file picker, and image files dragged from
// the computer can be dropped anywhere on the photos: the grid shows a dashed outline (the zone a
// solid one) and "Drop photos to add them" while files are over it. Both go through the same checks
// and the same resize.
//
// The order: drag a photo with a mouse; on a phone press and hold, then drag. The photo being
// dragged lifts (a copy of it follows the pointer, a little larger, with a shadow) and the others
// slide out of its way as it moves: each tile is measured before and after the order changes and
// animated from where it was to where it is (transform only, behind prefers-reduced-motion; with
// reduced motion the tiles change places at once). Each photo's menu has Make cover, Move up, Move
// down and Remove, so the order can always be changed without a drag. The first photo is the cover.
// Every change of order is saved at once.
//
// On a listing that exists (listingId) a photo uploads as soon as it is picked. On a new listing
// nothing leaves the browser before the save: the photos wait in the grid as previews, with no
// upload state drawn on them, and can be reordered and a cover made; once the listing is saved the
// parent calls ref.current.uploadTo(listingId) (onUploadStart says it has begun) and they upload one
// after another in the grid's order, each with its progress. Leaving without saving sends nothing.
// A failed upload shows Retry on that photo and nowhere else; once a retried photo is stored the
// grid's order is saved again, so it keeps the place the realtor gave it.
// Where db/028 has not run the grid draws nothing at all.
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { C, LIGHT } from '../theme';
import { MAX_PHOTOS, MAX_SOURCE_BYTES, MAX_STORED_BYTES, PHOTO_LONG_EDGE, PHOTO_JPEG_QUALITY, TOO_LARGE_MESSAGE, TOO_MANY_MESSAGE, makeCover, moveUp, moveDown, movePhoto } from '../../lib/listingPhotos';

const UNREADABLE_MESSAGE = 'This browser could not read that photo. Choose a JPEG or PNG.';
const NOT_A_PHOTO_MESSAGE = 'Only photos can be added here. Choose a JPEG, PNG or HEIC file.';
const HOLD_MS = 350; // press and hold before a touch drag starts
const SLOP = 6; // pixels a mouse moves before a press becomes a drag
const SLIDE_MS = 220; // a tile sliding to its new place
const SLIDE_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
// Does this drag carry files from the computer (and not a photo of the grid, or text)?
const carriesFiles = (e) => { const t = e.dataTransfer && e.dataTransfer.types; return !!t && [...t].includes('Files'); };
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
// onCover(url): the address of the first photo (the cover), '' with none: what the form's own
// preview draws at its top, a waiting photo's preview included.
const PhotoGrid = forwardRef(function PhotoGrid({ listingId = null, available = null, onChange = null, onAvailable = null, onSkip = null, onUploadStart = null, onCover = null }, ref) {
  // available: true or false when the parent knows whether db/028 has run; null asks the server.
  const [ready, setReady] = useState(false);
  const [off, setOff] = useState(available === false);
  const [skipped, setSkipped] = useState(false); // Skip photos for now: the zone folded to the tile
  // The new listing the waiting photos were sent to (uploadTo), before the parent names it listingId.
  const [sentTo, setSentTo] = useState(null);
  // item: { key, id, url, status: 'waiting' | 'sending' | 'done' | 'failed', progress, blob }
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState(null); // the key of the photo whose menu is open
  const [drag, setDrag] = useState(null); // { key, x, y, w, h, dx, dy, url }
  const [dropping, setDropping] = useState(false); // files from the computer are over the grid
  const dropDepth = useRef(0);
  // Where each tile sat when the grid was last drawn, by key: what a tile slides from.
  const places = useRef(new Map());
  const itemsRef = useRef(items); itemsRef.current = items;
  const idRef = useRef(listingId); idRef.current = listingId || sentTo;
  const fileRef = useRef(null); const gridRef = useRef(null); const press = useRef(null);
  const queue = useRef(Promise.resolve());
  // A photo's state, in the ref at once as well as for the next draw: what runs right after an upload
  // (the order saved after a Retry) reads it before React has drawn it.
  const patch = (key, p) => {
    const one = (list) => list.map((it) => (it.key === key ? { ...it, ...p } : it));
    itemsRef.current = one(itemsRef.current); setItems(one);
  };

  // What the listing already holds, or whether photos are on at all.
  useEffect(() => {
    let live = true;
    if (available === false) { setOff(true); return undefined; }
    // The new listing these photos were just sent to: what is on screen is what it holds, in the
    // realtor's order, a failed one in its place with Retry.
    if (listingId && listingId === sentTo) { setReady(true); return undefined; }
    (async () => {
      const r = await post(listingId ? { listingId, action: 'list' } : { action: 'probe' });
      if (!live) return;
      if (!r.ok || !r.body || r.body.available !== true) { setOff(true); if (onAvailable) onAvailable(false, false); return; }
      // The probe also says whether db/030 has run (pages/api/listings/photos.js): the form's newer fields.
      if (onAvailable) onAvailable(true, r.body.feedback === true);
      if (listingId) setItems((list) => [...(r.body.photos || []).map((p) => ({ key: `p${p.id}`, id: p.id, url: p.url, status: 'done', progress: 1, blob: null })), ...list.filter((it) => it.status !== 'done')]);
      setReady(true);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingId]);
  useEffect(() => { if (onChange) onChange({ count: items.length, waiting: items.filter((it) => it.status !== 'done').length }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [items]);
  const coverUrl = items.length ? items[0].url || '' : '';
  useEffect(() => { if (onCover) onCover(off ? '' : coverUrl); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [coverUrl, off]);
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
    idRef.current = id; setSentTo(id);
    if (onUploadStart) onUploadStart();
    let failed = 0;
    for (const key of keysNow()) { const it = itemsRef.current.find((x) => x.key === key); if (it && (it.status === 'waiting' || it.status === 'failed')) { if (!(await upload(key, id))) failed += 1; } }
    await new Promise((r) => setTimeout(r, 0));
    await saveOrder(itemsRef.current);
    return { failed, count: itemsRef.current.length };
  };
  useImperativeHandle(ref, () => ({ uploadTo: uploadAll, count: () => itemsRef.current.length, waiting: () => itemsRef.current.filter((it) => it.status !== 'done').length }));
  // Retry: that one photo again. Once it is stored, and nothing else is on its way, the grid's order
  // is saved, so a photo that failed keeps its place instead of going last.
  const retry = async (key) => {
    if (!idRef.current || !(await upload(key))) return;
    await new Promise((r) => setTimeout(r, 0));
    if (!itemsRef.current.some((it) => it.status === 'sending' || it.status === 'waiting')) await saveOrder(itemsRef.current);
  };
  const skip = () => { if (onSkip) onSkip(); setSkipped(true); };

  // Files picked in the dialog, or dropped on the grid: the same checks, the same resize.
  const pick = (e) => { const files = [...(e.target.files || [])]; e.target.value = ''; return addFiles(files); };
  const addFiles = async (files) => {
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

  // ── drop: image files dragged from the computer onto the grid. The outline shows while they are
  // over it; anything that is not an image is left out, with one line that says so. ──
  const onDragEnter = (e) => { if (!carriesFiles(e)) return; e.preventDefault(); dropDepth.current += 1; setDropping(true); };
  const onDragOver = (e) => { if (!carriesFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
  const onDragLeave = (e) => { if (!carriesFiles(e)) return; dropDepth.current = Math.max(0, dropDepth.current - 1); if (!dropDepth.current) setDropping(false); };
  const onDrop = async (e) => {
    if (!carriesFiles(e)) return;
    e.preventDefault(); dropDepth.current = 0; setDropping(false);
    const all = [...(e.dataTransfer.files || [])];
    const images = all.filter((f) => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(f.name || ''));
    await addFiles(images);
    if (images.length < all.length) setNote((n) => n || NOT_A_PHOTO_MESSAGE);
  };

  // ── the slide: after every draw each tile's place in the grid is read (its layout place, which a
  // transform does not change); one that sits somewhere new is put back where it was with a
  // transform and let go, so it slides to its place. The slot of the lifted photo slides too (the
  // copy under the pointer is separate). Nothing slides under reduced motion. ──
  useLayoutEffect(() => {
    const grid = gridRef.current; if (!grid) return;
    // Not drawn (the form is on another step): no place is read, so none is taken for 0,0 and slid
    // from when the photos are shown again.
    if (!grid.getClientRects().length) return;
    const still = reducedMotion();
    const next = new Map();
    for (const el of grid.querySelectorAll('[data-photo]')) {
      const key = el.getAttribute('data-photo');
      const at = { x: el.offsetLeft, y: el.offsetTop };
      next.set(key, at);
      const from = places.current.get(key);
      if (still || !from || (from.x === at.x && from.y === at.y)) continue;
      el.style.transition = 'none';
      el.style.transform = `translate3d(${from.x - at.x}px, ${from.y - at.y}px, 0)`;
      void el.offsetWidth; // the start of the slide is drawn before it is let go
      el.style.transition = `transform ${SLIDE_MS}ms ${SLIDE_EASE}, opacity 120ms ease`;
      el.style.transform = '';
    }
    places.current = next;
  });
  // The photo whose slot holds this point, by the slots' layout places: a tile that is still
  // sliding is not where it is drawn, and reading the drawn one would move the photo back and forth.
  const slotAt = (x, y) => {
    const grid = gridRef.current; if (!grid) return null;
    const g = grid.getBoundingClientRect();
    for (const el of grid.querySelectorAll('[data-photo]')) {
      const left = g.left + el.offsetLeft; const top = g.top + el.offsetTop;
      if (x >= left && x < left + el.offsetWidth && y >= top && y < top + el.offsetHeight) return el.getAttribute('data-photo');
    }
    return null;
  };

  // ── drag: a mouse drags after a few pixels, a finger after a hold. A copy of the photo follows
  // the pointer (transform only) and the grid reorders under it. ──
  const endPress = () => { const p = press.current; if (p && p.timer) clearTimeout(p.timer); press.current = null; };
  const begin = (p, x, y) => {
    const el = gridRef.current && gridRef.current.querySelector(`[data-photo="${p.key}"]`); if (!el) return;
    // Where the slot is, not where a slide may still be drawing it.
    const g = gridRef.current.getBoundingClientRect(); const r = { left: g.left + el.offsetLeft, top: g.top + el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
    const it = itemsRef.current.find((i) => i.key === p.key);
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
      const over = slotAt(e.clientX, e.clientY);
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

  if (off) return null;
  // An edit reading what the listing holds: a quiet block in the zone's place. A new listing asks
  // only whether photos are on, and draws the zone at once.
  const pending = !ready && !!listingId;
  const zone = !pending && !items.length && !skipped;
  const full = items.length >= MAX_PHOTOS;
  // Somewhere to send to: a listing that exists, or the new one once it is saved. Until then a
  // waiting photo is a preview with nothing drawn on it.
  const bound = !!(listingId || sentTo);
  return (
    <div className="pg" data-photo-grid={pending ? undefined : ''} data-photo-pending={pending ? '' : undefined} data-photo-empty={zone ? '' : undefined} data-dropping={dropping ? '' : undefined} onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="pg-head">
        <span className="pg-label" id="pg-label">Photos<span className="pg-opt"> (optional)</span></span>
        {pending ? null : <span className="pg-count" data-photo-count="">{items.length} of {MAX_PHOTOS}</span>}
      </div>
      {pending ? <div className="pg-zone pg-zone-wait" aria-hidden="true" /> : null}
      {zone ? (
        <div className="pg-zone-wrap">
          <button type="button" className="pg-zone" data-photo-add="" data-photo-zone="" onClick={() => fileRef.current && fileRef.current.click()}>
            <span className="pg-zone-icon" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="5" width="21" height="16" rx="3" /><circle cx="9" cy="10.5" r="2" /><path d="M23.5 17l-5.5-5.5L8 21" /></svg>
            </span>
            <span className="pg-zone-label">Add photos</span>
          </button>
          {dropping ? <span className="pg-drop" role="status" data-photo-drop="">Drop photos to add them</span> : null}
        </div>
      ) : null}
      {pending || zone ? null : (
      <ul className="pg-grid" ref={gridRef} aria-labelledby="pg-label">
        {items.map((it, i) => (
          <li key={it.key} className="pg-tile" data-photo={it.key} data-status={it.status} data-lifted={drag && drag.key === it.key ? '' : undefined} onPointerDown={(e) => onDown(e, it.key)} onContextMenu={(e) => e.preventDefault()}>
            <img className="pg-img" src={it.url} alt={`Photo ${i + 1}${i === 0 ? ', the cover' : ''}`} draggable={false} decoding="async" />
            {i === 0 ? <span className="pg-cover" data-photo-cover="">Cover</span> : null}
            {it.status === 'sending' || (it.status === 'waiting' && bound) ? (
              <span className="pg-state" role="status">
                <span className="pg-state-text">{it.status === 'sending' ? `Uploading ${Math.round(it.progress * 100)}%` : 'Waiting'}</span>
                <span className="pg-bar" aria-hidden="true"><span className="pg-bar-fill" style={{ transform: `scaleX(${it.status === 'sending' ? Math.max(0.04, it.progress) : 0})` }} /></span>
              </span>
            ) : null}
            {it.status === 'failed' ? (
              <span className="pg-state pg-failed" role="alert">
                <span className="pg-state-text">Not uploaded</span>
                <button type="button" className="pg-retry" data-photo-retry="" onClick={() => retry(it.key)}>Retry</button>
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
      )}
      {/* The drop zone's words, over the grid while files are held over it (the zone holds its own). */}
      {dropping && !zone ? <span className="pg-drop" role="status" data-photo-drop="">{full ? 'This listing already holds 15 photos' : 'Drop photos to add them'}</span> : null}
      <input ref={fileRef} className="pg-file" type="file" accept="image/*,.heic,.heif" multiple onChange={pick} tabIndex={-1} aria-hidden="true" data-photo-input="" />
      {note ? <p className="pg-note" role="alert" data-photo-note="">{note}</p> : null}
      {items.length > 1 ? <p className="pg-help">The first photo is the cover. Drag to reorder, or use a photo&rsquo;s menu.</p> : null}
      {items.length <= 1 && !pending ? <p className="pg-help pg-help-desk" data-photo-drop-help="">Drag photos here from your computer, or press Add photos.</p> : null}
      {!bound && items.length ? <p className="pg-help" data-photo-later="">Photos upload when you save the listing.</p> : null}
      {/* Optional, and said so quietly: the form goes on to its details. */}
      {zone && onSkip ? <button type="button" className="pg-skip" data-photo-skip="" onClick={skip}>Skip photos for now</button> : null}
      {drag ? <span className="pg-ghost" aria-hidden="true" style={{ left: drag.x, top: drag.y, width: drag.w, height: drag.h, backgroundImage: `url("${drag.url}")`, transform: `translate3d(${drag.dx}px, ${drag.dy}px, 0) scale(1.06) rotate(-1.5deg)` }} data-photo-ghost="" /> : null}
      <style jsx>{`
        .pg { position: relative; margin-bottom: var(--s-4); }
        /* Files held over the grid: a dashed ink outline around it, a wash over the tiles, the words on top. */
        .pg[data-dropping] .pg-grid { outline: 2px dashed ${C.ink}; outline-offset: 6px; border-radius: 12px; }
        .pg[data-dropping] .pg-tile { opacity: 0.4; }
        .pg-drop { position: absolute; left: 50%; top: 50%; translate: -50% -50%; z-index: 4; padding: 10px 18px; border-radius: 999px; background: ${C.inkFill}; color: ${C.onInk}; font-size: var(--t-body-2); font-weight: 700; line-height: 1.3; white-space: nowrap; pointer-events: none; box-shadow: 0 4px 8px rgba(var(--c-shadow-rgb), 0.12), 0 18px 40px rgba(var(--c-shadow-rgb), 0.24); }
        .pg-help-desk { display: none; }
        @media (hover: hover) and (pointer: fine) { .pg-help-desk { display: block; } }
        .pg-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-3); margin-bottom: var(--s-2); }
        .pg-label { font-size: var(--t-body-2); font-weight: 700; color: ${C.ink}; line-height: 1.3; }
        .pg-opt { font-weight: 500; color: ${C.inkMute}; }
        .pg-count { font-size: 13px; color: ${C.inkMute}; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .pg-grid { position: relative; list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-2); }
        /* Square: a photo's upload state (two rows where Retry goes under its words) then sits below
           the cover mark and the menu at every width. */
        .pg-tile { position: relative; aspect-ratio: 1 / 1; border-radius: 12px; background: ${C.paperDeep}; border: 1px solid ${C.rule}; overflow: visible; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: pan-y; cursor: grab; }
        /* The slot of the photo being dragged: faint, outlined, so the place it will land in shows. */
        .pg-tile[data-lifted] { opacity: 0.35; outline: 2px dashed ${C.ruleDark}; outline-offset: -2px; }
        .pg-tile[data-lifted] .pg-menu-wrap, .pg-tile[data-lifted] .pg-cover { visibility: hidden; }
        .pg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: 11px; pointer-events: none; -webkit-user-drag: none; }
        .pg-cover { position: absolute; left: 6px; top: 6px; padding: 3px 8px; border-radius: 999px; background: ${C.inkFill}; color: ${C.onInk}; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; line-height: 1.4; pointer-events: none; }
        .pg-state { position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 4px; padding: 6px 8px 8px; border-radius: 0 0 11px 11px; background: ${C.inkFill}; color: ${C.onInk}; opacity: 0.94; }
        .pg-state-text { font-size: 12px; font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .pg-bar { display: block; position: relative; height: 3px; border-radius: 2px; overflow: hidden; }
        .pg-bar::before { content: ''; position: absolute; inset: 0; background: currentColor; opacity: 0.28; }
        .pg-bar-fill { display: block; position: relative; height: 100%; background: ${C.onInk}; transform-origin: left center; }
        /* Not uploaded and Retry on one row where the tile is wide enough; on a narrow tile (a phone's
           three columns) Retry goes under the words, inside the tile, never over the next photo. */
        .pg-failed { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 6px; padding: 4px 4px 4px 8px; }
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
        /* No photos yet: one large zone the width of the form, half as tall as it is wide. */
        .pg-zone-wrap { position: relative; }
        .pg-zone { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s-3); width: 100%; aspect-ratio: 2 / 1; min-height: 168px; max-height: 280px; padding: var(--s-4); box-sizing: border-box; border: 1.5px dashed ${C.ruleDark}; border-radius: 16px; background: ${C.card}; color: ${C.ink}; font: inherit; cursor: pointer; }
        @media (hover: hover) { .pg-zone:hover { background: ${C.paperDeep}; } }
        .pg-zone:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
        .pg-zone-icon { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 999px; background: ${C.paperDeep}; color: ${C.ink}; }
        .pg-zone-label { font-size: var(--t-body); font-weight: 700; line-height: 1.3; white-space: nowrap; }
        .pg-zone-wait, .pg-zone-wait:hover { border-style: solid; border-color: transparent; background: ${C.paperDeep}; cursor: default; }
        .pg[data-dropping] .pg-zone { border-style: solid; border-color: ${C.ink}; background: ${C.paperDeep}; }
        .pg[data-dropping] .pg-zone > span { opacity: 0; }
        /* Skip photos for now: the form's outlined button (as Start over), smaller, never red: plainly a
           way on, and quiet beside the zone. */
        .pg-skip { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; margin-top: var(--s-3); padding: 0 var(--gap-card); border: 1px solid ${C.ruleDark}; border-radius: var(--btn-radius); background: ${C.card}; color: ${C.ink}; font: inherit; font-size: var(--t-body-2); font-weight: 600; line-height: 1.2; white-space: nowrap; cursor: pointer; }
        @media (hover: hover) { .pg-skip:hover { background: ${C.paperDeep}; } }
        .pg-skip:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
        .pg-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
        .pg-note { margin: var(--s-2) 0 0; font-size: var(--t-body-2); color: ${C.danger}; line-height: 1.4; text-wrap: balance; }
        .pg-help { margin: var(--s-2) 0 0; font-size: 13px; color: ${C.inkMute}; line-height: 1.5; text-wrap: balance; }
        .pg-ghost { position: fixed; z-index: 2000; border-radius: 12px; background-size: cover; background-position: center; box-shadow: 0 4px 8px rgba(var(--c-shadow-rgb), 0.12), 0 18px 40px rgba(var(--c-shadow-rgb), 0.24); pointer-events: none; will-change: transform; }
        /* Under 360 (a 320 phone) two columns: three would leave a tile too narrow for its upload state. */
        @media (max-width: 359.98px) { .pg-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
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
