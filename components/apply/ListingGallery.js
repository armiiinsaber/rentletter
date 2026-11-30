// components/apply/ListingGallery.js
// The listing's photos on the apply page (lib/listingPhotos.js, pages/api/invite/resolve.js).
// The cover is one large frame at the top; with bleed, under 640px it runs edge to edge at the very
// top of the page, under the bar, with square corners, the way a marketplace listing leads with its
// photo. What the page hands in as children sits right under the cover (the listing's short
// description). The rest follow in a row the tenant swipes, with a small counter ("1 of 8"). A tap on any photo opens the viewer: the whole screen, a swipe moves
// between photos, a pinch or a double tap zooms, and a drag moves a zoomed photo. The viewer is an
// instrument surface (components/theme.js inst): the same near black in both themes.
//
// The frame is the listing card's: the same corner radius and depth, no border
// (components/dashboard/ListingCard.js), in the light theme and the dark one. Every photo's box is
// sized before its bytes arrive (aspect-ratio), so nothing on the page moves while they load. The
// cover loads first and at once; the others load as they come near the screen (loading="lazy").
// The row and the viewer are native scrolling with scroll snap: they work with script off except
// for the viewer itself. Motion is transform and opacity only, behind prefers-reduced-motion.
// With no photos this component is never mounted and the page is exactly as it was.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C } from '../theme';

const MAX_ZOOM = 4;
const DOUBLE_TAP_MS = 300;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The viewer: every photo in order, one a screen. zoom is { s, x, y } for the photo in view.
function Viewer({ photos, start, label, onClose }) {
  const [at, setAt] = useState(start);
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 });
  const trackRef = useRef(null); const closeRef = useRef(null);
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const touch = useRef({ points: new Map(), startDist: 0, startZoom: 1, last: null, tapAt: 0, tapX: 0, tapY: 0, moved: false });

  // Open on the photo that was tapped, with the page behind held still and the focus on Close.
  useEffect(() => {
    const track = trackRef.current;
    if (track) track.scrollLeft = start * track.clientWidth;
    const root = document.documentElement; const was = root.style.overflow;
    root.style.overflow = 'hidden';
    if (closeRef.current) closeRef.current.focus({ preventScroll: true });
    return () => { root.style.overflow = was; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const goTo = useCallback((i) => {
    const track = trackRef.current; if (!track) return;
    const next = clamp(i, 0, photos.length - 1);
    setZoom({ s: 1, x: 0, y: 0 });
    track.scrollTo({ left: next * track.clientWidth, behavior: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [photos.length]);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); goTo(at + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(at - 1); }
      // Tab stays on the viewer's own controls.
      if (e.key === 'Tab') { const all = [...(trackRef.current ? trackRef.current.parentElement.querySelectorAll('button:not(:disabled)') : [])]; if (!all.length) return; e.preventDefault(); const i = all.indexOf(document.activeElement); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [at, goTo, onClose]);
  // Which photo is in view, from where the row has scrolled to. A new photo starts at its full size.
  const onScroll = () => {
    const track = trackRef.current; if (!track || !track.clientWidth) return;
    const i = clamp(Math.round(track.scrollLeft / track.clientWidth), 0, photos.length - 1);
    if (i !== at) { setAt(i); setZoom({ s: 1, x: 0, y: 0 }); }
  };
  // A zoomed photo stays over the screen: it can be dragged only as far as its own edges.
  const bounded = (s, x, y, el) => {
    const w = el ? el.clientWidth : 0; const h = el ? el.clientHeight : 0;
    const mx = (w * (s - 1)) / 2; const my = (h * (s - 1)) / 2;
    return { s, x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
  };
  const down = (e) => {
    const t = touch.current; t.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    t.moved = false;
    if (t.points.size === 2) { const [a, b] = [...t.points.values()]; t.startDist = Math.hypot(a.x - b.x, a.y - b.y) || 1; t.startZoom = zoomRef.current.s; }
    t.last = { x: e.clientX, y: e.clientY };
    if (zoomRef.current.s > 1 || t.points.size === 2) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* the gesture still works */ } }
  };
  const move = (e) => {
    const t = touch.current; if (!t.points.has(e.pointerId)) return;
    t.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const el = e.currentTarget; const z = zoomRef.current;
    if (t.points.size === 2) {
      const [a, b] = [...t.points.values()];
      const s = clamp(t.startZoom * (Math.hypot(a.x - b.x, a.y - b.y) / t.startDist), 1, MAX_ZOOM);
      t.moved = true; setZoom(bounded(s, s === 1 ? 0 : z.x, s === 1 ? 0 : z.y, el));
    } else if (z.s > 1 && t.last) {
      const dx = e.clientX - t.last.x; const dy = e.clientY - t.last.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) t.moved = true;
      setZoom(bounded(z.s, z.x + dx, z.y + dy, el));
    }
    t.last = { x: e.clientX, y: e.clientY };
  };
  const up = (e) => {
    const t = touch.current; if (!t.points.has(e.pointerId)) return;
    t.points.delete(e.pointerId);
    if (t.points.size > 0) { t.last = [...t.points.values()][0]; return; }
    // A second tap in the same place, soon after the first, zooms in; once zoomed, back out.
    const now = Date.now();
    if (!t.moved && now - t.tapAt < DOUBLE_TAP_MS && Math.hypot(e.clientX - t.tapX, e.clientY - t.tapY) < 30) {
      t.tapAt = 0;
      setZoom(zoomRef.current.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2, x: 0, y: 0 });
    } else if (!t.moved) { t.tapAt = now; t.tapX = e.clientX; t.tapY = e.clientY; }
  };
  const zoomed = zoom.s > 1;
  return createPortal(
    <div className="lg-viewer" role="dialog" aria-modal="true" aria-label={`Photos of ${label}`} data-photo-viewer="" data-zoomed={zoomed ? '' : undefined}>
      <div className="lg-vtrack" ref={trackRef} onScroll={onScroll} data-viewer-track="">
        {photos.map((p, i) => (
          <div key={p.id} className="lg-vslide" data-viewer-slide={i} onPointerDown={i === at ? down : undefined} onPointerMove={i === at ? move : undefined} onPointerUp={i === at ? up : undefined} onPointerCancel={i === at ? up : undefined}>
            <img className="lg-vimg" src={p.url} alt={`Photo ${i + 1} of ${photos.length}`} draggable={false} decoding="async" loading={Math.abs(i - start) <= 1 ? 'eager' : 'lazy'} data-viewer-img={i}
              style={i === at && zoomed ? { transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.s})` } : undefined} />
          </div>
        ))}
      </div>
      <div className="lg-vbar">
        <span className="lg-vcount" aria-live="polite" data-viewer-count="">{at + 1} of {photos.length}</span>
        <button type="button" className="lg-vbtn" ref={closeRef} onClick={onClose} aria-label="Close photos" data-viewer-close="">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /></svg>
        </button>
      </div>
      {photos.length > 1 ? (
        <>
          <button type="button" className="lg-vbtn lg-vnav lg-vprev" onClick={() => goTo(at - 1)} disabled={at === 0} aria-label="Previous photo" data-viewer-prev="">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4L6.5 10l6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          </button>
          <button type="button" className="lg-vbtn lg-vnav lg-vnext" onClick={() => goTo(at + 1)} disabled={at === photos.length - 1} aria-label="Next photo" data-viewer-next="">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          </button>
        </>
      ) : null}
      <style jsx>{`
        .lg-viewer { position: fixed; inset: 0; z-index: 3000; background: ${C.inst}; color: ${C.instInk}; display: flex; flex-direction: column; }
        .lg-vtrack { flex: 1 1 auto; min-height: 0; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; overscroll-behavior: contain; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .lg-vtrack::-webkit-scrollbar { display: none; }
        .lg-viewer[data-zoomed] .lg-vtrack { overflow-x: hidden; }
        .lg-vslide { flex: 0 0 100%; width: 100%; height: 100%; scroll-snap-align: center; scroll-snap-stop: always; display: grid; place-items: center; overflow: hidden; touch-action: pan-x; padding: calc(56px + var(--safe-top, 0px)) 0 calc(16px + var(--safe-bottom, 0px)); box-sizing: border-box; }
        .lg-viewer[data-zoomed] .lg-vslide { touch-action: none; }
        .lg-vimg { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; user-select: none; -webkit-user-select: none; -webkit-user-drag: none; -webkit-touch-callout: none; transform-origin: center center; will-change: transform; }
        .lg-vbar { position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: center; justify-content: space-between; padding: calc(8px + var(--safe-top, 0px)) 12px 8px 16px; pointer-events: none; }
        .lg-vcount { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; padding: 6px 12px; border-radius: 999px; background: ${C.instRaise}; white-space: nowrap; }
        .lg-vbtn { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 999px; border: 1px solid ${C.instRule}; background: ${C.instRaise}; color: ${C.instInk}; cursor: pointer; pointer-events: auto; }
        .lg-vbtn:disabled { opacity: 0.3; cursor: default; }
        .lg-vnav { position: absolute; top: 50%; margin-top: -22px; display: none; }
        .lg-vprev { left: 16px; } .lg-vnext { right: 16px; }
        @media (hover: hover) and (pointer: fine) { .lg-vnav { display: grid; } }
        @media (prefers-reduced-motion: no-preference) { .lg-viewer { animation: lg-in 180ms ease both; } }
        @keyframes lg-in { from { opacity: 0; } to { opacity: 1; } }
      `}</style>
    </div>,
    document.body,
  );
}

export default function ListingGallery({ photos, label = 'the listing', bleed = false, children = null }) {
  const list = Array.isArray(photos) ? photos.filter((p) => p && p.url) : [];
  const [open, setOpen] = useState(null); // the index the viewer opened on
  const [seen, setSeen] = useState(0); // the photo of the row that is in view
  const rowRef = useRef(null); const openerRef = useRef(null);
  const rest = list.slice(1);
  // The counter follows the row: the photo nearest its start is the one counted.
  const onRow = () => {
    const row = rowRef.current; if (!row) return;
    const items = [...row.children]; if (!items.length) return;
    const left = row.getBoundingClientRect().left;
    let best = 0; let dist = Infinity;
    items.forEach((el, i) => { const d = Math.abs(el.getBoundingClientRect().left - left); if (d < dist) { dist = d; best = i; } });
    // At the far end the last photo is the one in view, though an earlier one sits at the start.
    if (row.scrollLeft + row.clientWidth >= row.scrollWidth - 2) best = items.length - 1;
    if (best !== seen) setSeen(best);
  };
  const show = (i, e) => { openerRef.current = e.currentTarget; setOpen(i); };
  const close = useCallback(() => { setOpen(null); const el = openerRef.current; if (el) requestAnimationFrame(() => el.focus({ preventScroll: true })); }, []);
  if (!list.length) return null;
  const ratio = (p) => (p.width > 0 && p.height > 0 ? clamp(p.width / p.height, 0.75, 1.9) : 1.5);
  return (
    <section className={`lg${bleed ? ' lg-bleed' : ''}`} aria-label={`Photos of ${label}`} data-listing-gallery="" data-bleed={bleed ? '' : undefined}>
      <button type="button" className="lg-frame lg-cover" onClick={(e) => show(0, e)} aria-label={`Open photo 1 of ${list.length}`} data-gallery-cover="">
        {/* The cover: asked for first, at once, in a box that already has its size. */}
        <img className="lg-img" src={list[0].url} alt={`${label}, the cover photo`} width={list[0].width || 1500} height={list[0].height || 1000} loading="eager" fetchPriority="high" decoding="async" draggable={false} />
      </button>
      {children ? <div className="lg-under">{children}</div> : null}
      {rest.length ? (
        <div className="lg-rest">
          <ul className="lg-row" ref={rowRef} onScroll={onRow} aria-label="More photos" data-gallery-row="">
            {rest.map((p, i) => (
              <li key={p.id} className="lg-item" style={{ aspectRatio: String(ratio(p)) }}>
                <button type="button" className="lg-frame lg-thumb" onClick={(e) => show(i + 1, e)} aria-label={`Open photo ${i + 2} of ${list.length}`} data-gallery-photo={i + 1}>
                  <img className="lg-img" src={p.url} alt={`${label}, photo ${i + 2}`} width={p.width || 1500} height={p.height || 1000} loading="lazy" decoding="async" draggable={false} />
                </button>
              </li>
            ))}
          </ul>
          <span className="lg-count" aria-live="polite" data-gallery-count="">{seen + 1} of {rest.length}</span>
        </div>
      ) : null}
      {open != null ? <Viewer photos={list} start={open} label={label} onClose={close} /> : null}
      <style jsx>{`
        .lg { margin: 0 0 var(--gap-card, 16px); }
        .lg-frame { display: block; width: 100%; padding: 0; border: 0; border-radius: 22px; overflow: hidden; background: ${C.paperDeep}; cursor: zoom-in; position: relative;
          box-shadow: 0 1px 2px rgba(var(--c-shadow-rgb), 0.05), 0 10px 30px rgba(var(--c-shadow-rgb), 0.06); -webkit-tap-highlight-color: transparent; }
        .lg-cover { aspect-ratio: 3 / 2; }
        .lg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; -webkit-user-drag: none; -webkit-touch-callout: none; }
        .lg-rest { position: relative; margin-top: var(--s-3, 12px); }
        .lg-row { list-style: none; margin: 0; padding: 0 0 var(--s-5, 24px); display: flex; gap: var(--s-3, 12px); overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; overscroll-behavior-x: contain; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .lg-row::-webkit-scrollbar { display: none; }
        .lg-item { flex: 0 0 auto; height: clamp(132px, 38vw, 200px); scroll-snap-align: start; }
        .lg-thumb { height: 100%; border-radius: 18px; }
        .lg-count { position: absolute; right: 0; bottom: 0; font-size: 13px; font-weight: 600; color: ${C.inkMute}; font-variant-numeric: tabular-nums; line-height: 1.4; white-space: nowrap; }
        .lg-under { margin-top: var(--s-3, 12px); }
        /* A phone: the cover from edge to edge at the top of the page (the page's own gutter and top
           space are taken back), square, with no shadow; what follows keeps the gutter. */
        @media (max-width: 639.98px) {
          .lg-bleed { margin: calc(-1 * var(--gap-section)) calc(-1 * var(--s-4)) var(--gap-card, 16px); }
          .lg-bleed .lg-cover { border-radius: 0; box-shadow: none; aspect-ratio: 4 / 3; }
          .lg-bleed .lg-under, .lg-bleed .lg-rest { margin-left: var(--s-4); margin-right: var(--s-4); }
        }
        @media (min-width: 1024px) { .lg-frame { border-radius: 24px; } .lg-thumb { border-radius: 18px; } }
        @media (prefers-reduced-motion: no-preference) { .lg-row { scroll-behavior: smooth; } }
      `}</style>
    </section>
  );
}
