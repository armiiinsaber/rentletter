// The in app viewer for a held document: a tall ink bottom sheet (components/Sheet.js) with one
// Close button at 44px and no download button. The URL is a 60 second signed link from
// POST /api/documents/open, read once: an image by the img itself, a PDF by one fetch whose bytes
// pdf.js draws (pdfjs-dist 4, its legacy build, loaded the first time a PDF opens, its worker off
// the main thread), one canvas a page. The fonts a PDF names but does not hold and the character
// maps of Chinese, Japanese and Korean text are pdf.js's own files under public/pdfjs, asked for
// only by a PDF that needs one. When the link has lapsed (the storage answers an error) the note
// says to close and press View again. When this viewer cannot show the document (pdf.js cannot
// load or draw it in this browser, the file is past MAX_BYTES, the request was refused before an
// answer, or it is still not read after OPEN_MS) the note says so and Open in browser opens the
// same signed link in a new tab: the one new tab, and never a dead end. Escape, a drag down on
// its header or a tap above it closes.
//
// ZOOM, the photo viewer's (components/apply/ListingGallery.js), on the document itself: a pinch
// or a double tap zooms, up to 4x, a drag moves a zoomed page as far as its own edges, and a
// double tap on a zoomed page fits it again. On a desktop: a trackpad pinch (Chrome sends it as a
// wheel with ctrl, Safari as its gesture events), ctrl or cmd with the wheel, a double click, and
// the wheel alone moves a zoomed page. The page itself never zooms, in Safari or in the installed
// app (components/themeHead.js): inside the viewer the browser takes no pinch and no double tap
// (touch-action pan-x at fit, none zoomed), and the gesture events and the wheel with ctrl or cmd
// are prevented. A PDF holds sharp zoomed: each page is drawn for its fitted size at the screen's
// density, and once a zoom holds still the part on screen is drawn again at the zoom (the detail
// canvas, detailRegion), so at 4x every device pixel is one pdf.js drew, never a stretched bitmap,
// and no canvas passes the pixel cap iOS sets. A PDF's pages come one a screen: a swipe, the
// arrows or the arrow keys move between them, under "Page 1 of 3". Another page, or another
// document, starts fitted. Motion is transform only: a pinch and a drag follow the fingers, and a
// double tap eases under prefers-reduced-motion: no-preference, at once otherwise.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { C } from '../theme';
import Sheet from '../Sheet';
import { CURVE, prefersReducedMotion } from '../../lib/motion';

export const MAX_ZOOM = 4;
export const TAP_ZOOM = 2;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
const MOVED_PX = 6; // a touch that travels further is a drag, never a tap
const GAP = 12; // room round a fitted page
const SETTLE_MS = 150; // a zoom holds still this long before its detail is drawn
const EASE_MS = 240;
export const BASE_PIXELS = 6e6; // device pixels in a page's own canvas, at most
export const DETAIL_PIXELS = 8e6; // and in the detail canvas: iOS draws nothing past 16.7M
export const FIT = Object.freeze({ s: 1, x: 0, y: 0 });
export const MAX_BYTES = 30 * 1024 * 1024; // a held file is 4 MB at most; past this a phone is not asked to draw it
export const OPEN_MS = 20000; // the bytes are here and pdf.js has not read them in this long: it never will
// The notes in place of a page: its lines, each of parts kept whole, so a line wraps only between
// its parts. At any width from 320 the lines are of about one length whether or not the engine
// balances lines (text-wrap: balance is iOS 17.4 and later).
export const NOTE = Object.freeze({
  loading: [['Opening the document']],
  lapsed: [['This document could', 'not be shown.'], ['Close it and press', 'View again.']],
  unshown: [['This document could', 'not be shown here.']],
});
export const OPEN_IN_BROWSER = 'Open in browser';
const PDFJS_FILES = '/pdfjs/'; // public/pdfjs: pdf.js's standard_fonts and cmaps, as the package ships them
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A page of w by h (any unit) fitted in a box of CSS px, GAP all round: its size there, and k, the
// CSS px a unit of the page.
export function fitSize(page, box) {
  if (!page || !(page.w > 0) || !(page.h > 0) || !(box && box.w > 0 && box.h > 0)) return null;
  const k = Math.max(0, Math.min((box.w - 2 * GAP) / page.w, (box.h - 2 * GAP) / page.h));
  return k > 0 ? { w: page.w * k, h: page.h * k, k } : null;
}
// A zoom { s, x, y }: the scale, and the page's move from where it rests, centred in the box. A page
// wider (taller) than the box moves only as far as its own edges; one narrower stays centred.
export function bounded(z, size, box) {
  const s = clamp(z.s, 1, MAX_ZOOM);
  const mx = Math.max(0, (size.w * s - box.w) / 2); const my = Math.max(0, (size.h * s - box.h) / 2);
  return { s, x: clamp(z.x, -mx, mx) || 0, y: clamp(z.y, -my, my) || 0 };
}
// The zoom to s about the point f (CSS px from the box's centre): the point of the page under f
// stays under f.
export function zoomAbout(z, s, f) {
  const k = s / z.s;
  return { s, x: f.x - k * (f.x - z.x), y: f.y - k * (f.y - z.y) };
}
// What the detail canvas draws for a zoom: the part of the page on screen (visible, in the page's
// fitted CSS px) and round it as much more as the pixel budget allows, up to twice each way, at px
// device pixels a fitted CSS px (the zoom times the screen's density). Only if the screen alone
// passes the budget is px lowered, so the canvas never passes it.
export function detailRegion(z, size, box, dpr, budget = DETAIL_PIXELS) {
  const x0 = box.w / 2 + z.x - (size.w * z.s) / 2; const y0 = box.h / 2 + z.y - (size.h * z.s) / 2;
  const visible = { l: clamp(-x0 / z.s, 0, size.w), t: clamp(-y0 / z.s, 0, size.h), r: clamp((box.w - x0) / z.s, 0, size.w), b: clamp((box.h - y0) / z.s, 0, size.h) };
  const vw = visible.r - visible.l; const vh = visible.b - visible.t;
  let px = z.s * dpr;
  const area = vw * vh * px * px;
  let grow = area > 0 ? Math.min(2, Math.sqrt(budget / area)) : 1;
  if (grow < 1) { px *= grow; grow = 1; }
  const span = (lo, hi, len, max) => { let a = (lo + hi) / 2 - (len * grow) / 2; let b = a + len * grow; if (a < 0) { b -= a; a = 0; } if (b > max) { a -= b - max; b = max; } return [Math.max(0, a), Math.min(max, b)]; };
  const [l, r] = span(visible.l, visible.r, vw, size.w); const [t, b] = span(visible.t, visible.b, vh, size.h);
  return { l, t, w: r - l, h: b - t, px, visible };
}
const covers = (d, v, px) => d && Math.abs(d.px - px) < 0.001 && d.l <= v.l + 0.5 && d.t <= v.t + 0.5 && d.l + d.w >= v.r - 0.5 && d.t + d.h >= v.b - 0.5;
const free = (c) => { c.width = 0; c.height = 0; c.remove(); };

// pdf.js, the first time a PDF opens; the legacy build reads on older iPhones too. Its worker is
// the package's own file, served as it is from the app's static files (the URL below is webpack's
// asset), which pdf.js starts as a module worker.
let pdfjsOnce = null;
function pdfjs() {
  if (!pdfjsOnce) {
    pdfjsOnce = import('pdfjs-dist/legacy/build/pdf.mjs').then((lib) => {
      if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
      return lib;
    });
    pdfjsOnce.catch(() => { pdfjsOnce = null; });
  }
  return pdfjsOnce;
}

// One page of a PDF: its own canvas, drawn for its fitted size while it is in view or next to it,
// and, while it is zoomed and holding still, the detail canvas over the part on screen. A page
// that cannot be drawn (no canvas to draw on, or pdf.js fails) is told to the stage (onFail); a
// detail that cannot be drawn leaves the page as it is.
function PdfPage({ page, lib, size, near, zoom, still, box, onSharp, onFail }) {
  const baseRef = useRef(null); const detailRef = useRef(null); const drawn = useRef(null);
  useEffect(() => {
    const c = baseRef.current; if (!c || !size) return undefined;
    if (!near) { c.width = 0; c.height = 0; c.removeAttribute('data-drawn'); return undefined; }
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(BASE_PIXELS / (size.w * size.h)));
    c.width = Math.ceil(size.w * dpr); c.height = Math.ceil(size.h * dpr); c.removeAttribute('data-drawn');
    let live = true; let task = null;
    const ctx = c.getContext('2d');
    try { task = ctx ? page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: size.k * dpr }), annotationMode: lib.AnnotationMode.ENABLE }) : null; } catch (e) { task = null; }
    if (!task) { onFail(); return undefined; }
    task.promise.then(() => { if (live) c.setAttribute('data-drawn', String(Math.round(dpr * 100) / 100)); }, (e) => { if (live && !(e && e.name === 'RenderingCancelledException')) onFail(); });
    return () => { live = false; task.cancel(); };
  }, [page, lib, near, size, onFail]);
  useEffect(() => {
    const host = detailRef.current; if (!host || !size) return undefined;
    if (!near || zoom.s <= 1.001) { [...host.children].forEach(free); drawn.current = null; return undefined; }
    if (!still) return undefined;
    const want = detailRegion(zoom, size, box, window.devicePixelRatio || 1);
    if (covers(drawn.current, want.visible, want.px)) { onSharp(zoom); return undefined; }
    let live = true; let task = null;
    const timer = setTimeout(() => {
      const c = document.createElement('canvas');
      c.width = Math.ceil(want.w * want.px); c.height = Math.ceil(want.h * want.px);
      const ctx = c.getContext('2d');
      try { task = ctx ? page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: size.k * want.px }), transform: [1, 0, 0, 1, -want.l * want.px, -want.t * want.px], annotationMode: lib.AnnotationMode.ENABLE }) : null; } catch (e) { task = null; }
      if (!task) { free(c); return; }
      task.promise.then(() => {
        if (!live || !host.isConnected) { free(c); return; }
        c.style.cssText = `position:absolute;left:${want.l}px;top:${want.t}px;width:${c.width / want.px}px;height:${c.height / want.px}px;pointer-events:none`;
        c.setAttribute('data-doc-detail', String(Math.round(want.px * 1000) / 1000));
        const old = [...host.children]; host.appendChild(c); old.forEach(free);
        drawn.current = { l: want.l, t: want.t, w: c.width / want.px, h: c.height / want.px, px: want.px };
        onSharp(zoom);
      }, () => free(c));
    }, SETTLE_MS);
    return () => { live = false; clearTimeout(timer); if (task) task.cancel(); };
  }, [page, lib, near, size, zoom, still, box, onSharp]);
  // Gone: the canvases give their memory back at once (iOS holds it until it collects otherwise).
  useEffect(() => () => { const c = baseRef.current; if (c) { c.width = 0; c.height = 0; } const host = detailRef.current; if (host) [...host.children].forEach(free); }, []);
  return (
    <>
      <canvas ref={baseRef} className="dv-base" data-doc-base="" aria-hidden="true" />
      <div ref={detailRef} className="dv-detail" aria-hidden="true" />
      <style jsx>{`
        .dv-base { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
        .dv-detail { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
      `}</style>
    </>
  );
}

// The document: its pages side by side in a track that snaps one a screen, the page in view
// taking the gestures, and under them the page count with the arrows when there is more than one.
function DocumentStage({ doc, isImage, title }) {
  const [state, setState] = useState('loading'); // loading | ready | lapsed | unshown
  const [pages, setPages] = useState([]); // each { w, h } in the document's own units
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [at, setAt] = useState(0);
  const [zoom, setZoomState] = useState(FIT);
  const [moving, setMoving] = useState(false); // a finger or the wheel is changing the zoom
  const [ease, setEase] = useState(false); // a double tap's zoom on its way
  const [sharp, setSharp] = useState(null); // the zoom the detail canvas was last drawn for
  const [pdf, setPdf] = useState(null); // { lib, list } once a PDF is read
  const trackRef = useRef(null);
  const zr = useRef(FIT); const atRef = useRef(0); atRef.current = at;
  const g = useRef({ points: new Map(), pinch: null, last: null, start: null, moved: false, tapAt: 0, tapX: 0, tapY: 0 });
  const n = isImage ? 1 : pages.length;
  // Each page's fitted size, the same object until the pages or the room change (PdfPage draws on a new one).
  const sizes = useMemo(() => (isImage ? (pages.length ? pages : [null]) : pages).map((p) => fitSize(p, box)), [isImage, pages, box]);
  const geo = useRef({ size: null, box }); geo.current = { size: sizes[at] || null, box };
  const apply = useCallback((z) => { zr.current = z; setZoomState(z); }, []);

  // The PDF: one fetch of the signed link, then every page's size, before anything is drawn. An
  // error answer is a lapsed link; no answer, too many bytes, or bytes pdf.js cannot read (or has
  // not read in OPEN_MS) is a document this viewer cannot show, which the browser may.
  useEffect(() => {
    if (isImage) return undefined;
    let gone = false; let task = null; let timer = null;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const end = (to) => { if (gone) return; gone = true; clearTimeout(timer); if (to !== 'ready' && task) task.destroy().catch(() => {}); setState(to); };
    (async () => {
      let res = null;
      try { res = await fetch(doc.url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined }); } catch (e) { end('unshown'); return; }
      if (gone) return;
      if (!res.ok) { end('lapsed'); return; }
      if (Number(res.headers.get('content-length')) > MAX_BYTES) { if (ctrl) ctrl.abort(); end('unshown'); return; }
      try {
        const [lib, bytes] = await Promise.all([pdfjs(), res.arrayBuffer()]);
        if (gone) return;
        if (bytes.byteLength > MAX_BYTES) { end('unshown'); return; }
        timer = setTimeout(() => end('unshown'), OPEN_MS);
        task = lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0, cMapUrl: `${window.location.origin}${PDFJS_FILES}cmaps/`, cMapPacked: true, standardFontDataUrl: `${window.location.origin}${PDFJS_FILES}standard_fonts/` });
        const read = await task.promise;
        const list = await Promise.all(Array.from({ length: read.numPages }, (_, i) => read.getPage(i + 1)));
        if (gone) return;
        setPages(list.map((p) => { const v = p.getViewport({ scale: 1 }); return { w: v.width, h: v.height }; }));
        setPdf({ lib, list }); end('ready');
      } catch (e) { end('unshown'); }
    })();
    return () => { gone = true; clearTimeout(timer); if (ctrl) ctrl.abort(); if (task) task.destroy().catch(() => {}); };
  }, [doc.url, isImage]);

  // The room the pages have: a page fits it with GAP all round. A new size starts the page fitted.
  useEffect(() => {
    const el = trackRef.current; if (!el) return undefined;
    const read = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', read); return () => window.removeEventListener('resize', read); }
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { apply(FIT); const el = trackRef.current; if (el && box.w) el.scrollLeft = atRef.current * box.w; }, [box, apply]);

  // A double tap's ease ends, and with it the hold on the detail.
  useEffect(() => { if (!ease) return undefined; const t = setTimeout(() => setEase(false), EASE_MS + 40); return () => clearTimeout(t); }, [ease, zoom]);

  // Another page starts fitted.
  const onScroll = () => {
    const el = trackRef.current; if (!el || !el.clientWidth) return;
    const i = clamp(Math.round(el.scrollLeft / el.clientWidth), 0, Math.max(0, n - 1));
    if (i !== atRef.current) { atRef.current = i; setAt(i); apply(FIT); g.current.tapAt = 0; }
  };
  const goTo = useCallback((i) => {
    const el = trackRef.current; if (!el) return;
    apply(FIT);
    el.scrollTo({ left: clamp(i, 0, Math.max(0, n - 1)) * el.clientWidth, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [n, apply]);
  useEffect(() => {
    if (n < 2) return undefined;
    const key = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); goTo(atRef.current + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(atRef.current - 1); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [n, goTo]);

  // The wheel and Safari's gesture events, on the track: the wheel with ctrl or cmd (a trackpad
  // pinch in Chrome) zooms about the pointer, the wheel alone moves a zoomed page; Safari's
  // gesture events zoom a desktop pinch and are prevented always, so the page never zooms. On a
  // phone a pinch is the two fingers' pointer events, so the gesture events zoom nothing there.
  useEffect(() => {
    const el = trackRef.current; if (!el) return undefined;
    let idle = null; let from = null;
    const settle = () => { clearTimeout(idle); setMoving(true); idle = setTimeout(() => setMoving(false), SETTLE_MS); };
    const focal = (x, y) => { const r = el.getBoundingClientRect(); return { x: x - (r.left + r.width / 2), y: y - (r.top + r.height / 2) }; };
    const wheel = (e) => {
      const { size, box: b } = geo.current; if (!size) return;
      const z = zr.current;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const dy = clamp(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, -50, 50);
        apply(bounded(zoomAbout(z, clamp(z.s * Math.exp(-dy / 100), 1, MAX_ZOOM), focal(e.clientX, e.clientY)), size, b)); settle();
      } else if (z.s > 1) {
        e.preventDefault();
        const k = e.deltaMode === 1 ? 16 : 1;
        apply(bounded({ ...z, x: z.x - e.deltaX * k, y: z.y - e.deltaY * k }, size, b)); settle();
      }
    };
    const start = (e) => { e.preventDefault(); from = g.current.points.size ? null : zr.current; };
    const change = (e) => {
      e.preventDefault();
      const { size, box: b } = geo.current; if (!from || !size || g.current.points.size) return;
      const f = Number.isFinite(e.clientX) && Number.isFinite(e.clientY) ? focal(e.clientX, e.clientY) : { x: 0, y: 0 };
      // From the zoom the pinch began at, as the fingers' pinch is: a page held centred part of the
      // way never moves the point under the fingers.
      apply(bounded(zoomAbout(from, clamp(from.s * (Number(e.scale) || 1), 1, MAX_ZOOM), f), size, b)); settle();
    };
    const end = (e) => { e.preventDefault(); from = null; };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('gesturestart', start, { passive: false });
    el.addEventListener('gesturechange', change, { passive: false });
    el.addEventListener('gestureend', end, { passive: false });
    return () => {
      clearTimeout(idle);
      el.removeEventListener('wheel', wheel); el.removeEventListener('gesturestart', start); el.removeEventListener('gesturechange', change); el.removeEventListener('gestureend', end);
    };
  }, [apply]);

  // The fingers (and the mouse), on the page in view: two pinch about their midpoint, one moves a
  // zoomed page, a second tap soon after the first and near it zooms in there, or fits again.
  const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = g.current; const el = e.currentTarget;
    t.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (t.points.size === 1) { t.moved = false; t.start = { x: e.clientX, y: e.clientY }; }
    if (t.points.size === 2) {
      const [a, b] = [...t.points.values()]; const c = centre(el);
      t.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zr.current, m: { x: (a.x + b.x) / 2 - c.x, y: (a.y + b.y) / 2 - c.y } };
      t.moved = true;
    }
    t.last = { x: e.clientX, y: e.clientY };
    if (ease) setEase(false);
    if (zr.current.s > 1 || t.points.size === 2) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* the gesture still works */ } }
  };
  const move = (e) => {
    const t = g.current; if (!t.points.has(e.pointerId)) return;
    t.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { size, box: b } = geo.current; if (!size) return;
    if (t.points.size >= 2 && t.pinch) {
      const [p, q] = [...t.points.values()]; const c = centre(e.currentTarget);
      const s = clamp(t.pinch.z.s * (Math.hypot(p.x - q.x, p.y - q.y) / t.pinch.d), 1, MAX_ZOOM);
      const m = { x: (p.x + q.x) / 2 - c.x, y: (p.y + q.y) / 2 - c.y }; const k = s / t.pinch.z.s;
      // The point of the page under the fingers' first midpoint stays under their midpoint now.
      apply(bounded({ s, x: m.x - k * (t.pinch.m.x - t.pinch.z.x), y: m.y - k * (t.pinch.m.y - t.pinch.z.y) }, size, b));
      if (!moving) setMoving(true);
    } else if (t.points.size === 1 && t.last) {
      if (t.start && Math.hypot(e.clientX - t.start.x, e.clientY - t.start.y) > MOVED_PX) t.moved = true;
      const z = zr.current;
      if (z.s > 1 && t.moved) { apply(bounded({ ...z, x: z.x + e.clientX - t.last.x, y: z.y + e.clientY - t.last.y }, size, b)); if (!moving) setMoving(true); }
    }
    t.last = { x: e.clientX, y: e.clientY };
  };
  const lift = (e, cancelled) => {
    const t = g.current; if (!t.points.has(e.pointerId)) return;
    t.points.delete(e.pointerId);
    if (t.points.size === 1) { t.pinch = null; t.last = [...t.points.values()][0]; return; }
    if (t.points.size > 1) return;
    t.pinch = null; setMoving(false);
    if (cancelled || t.moved) { t.tapAt = 0; return; }
    const now = Date.now();
    if (now - t.tapAt < DOUBLE_TAP_MS && Math.hypot(e.clientX - t.tapX, e.clientY - t.tapY) < DOUBLE_TAP_PX) {
      t.tapAt = 0;
      const { size, box: b } = geo.current; if (!size) return;
      const z = zr.current; const c = centre(e.currentTarget);
      if (!prefersReducedMotion()) setEase(true);
      apply(z.s > 1.001 ? FIT : bounded(zoomAbout(z, TAP_ZOOM, { x: e.clientX - c.x, y: e.clientY - c.y }), size, b));
    } else { t.tapAt = now; t.tapX = e.clientX; t.tapY = e.clientY; }
  };
  const up = (e) => lift(e, false);
  const cancel = (e) => lift(e, true);

  const onSharp = useCallback((z) => setSharp(z), []);
  const onFail = useCallback(() => setState('unshown'), []);
  const zoomed = zoom.s > 1.001;
  const still = !moving && !ease;
  const isSharp = !!(sharp && sharp.s === zoom.s && sharp.x === zoom.x && sharp.y === zoom.y);
  const moved = (i) => (i === at && zoomed ? { transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.s})` } : null);
  const label = n > 1 ? `${title}, page ${at + 1} of ${n}` : title;
  return (
    <div className="dv" data-doc-stage="" data-doc-kind={isImage ? 'image' : 'pdf'} data-doc-state={state} data-doc-pages={n} data-doc-at={at}
      data-zoom={Math.round(zoom.s * 1000) / 1000} data-zoomed={zoomed ? '' : undefined} data-moving={moving || ease ? '' : undefined} data-ease={ease ? '' : undefined} data-sharp={zoomed && isSharp ? Math.round(zoom.s * 1000) / 1000 : undefined}>
      <div className="dv-track" ref={trackRef} onScroll={onScroll} data-doc-track="">
        {(isImage ? [0] : pdf ? pages.map((p, i) => i) : []).map((i) => (
          <div key={i} className="dv-slide" data-doc-slide={i}
            onPointerDown={i === at ? down : undefined} onPointerMove={i === at ? move : undefined} onPointerUp={i === at ? up : undefined} onPointerCancel={i === at ? cancel : undefined}>
            {isImage ? (
              <img className="dv-page" src={doc.url} alt={`${title} for review`} draggable={false} data-doc-page={0}
                onLoad={(e) => { const im = e.currentTarget; if (im.naturalWidth > 0) { setPages([{ w: im.naturalWidth, h: im.naturalHeight }]); setState('ready'); } else setState('unshown'); }}
                onError={() => setState('unshown')}
                style={sizes[0] ? { width: sizes[0].w, height: sizes[0].h, ...moved(0) } : { position: 'absolute', width: 1, height: 1, opacity: 0 }} />
            ) : sizes[i] ? (
              <div className="dv-page" role="img" aria-label={`${title}, page ${i + 1} of ${n}`} data-doc-page={i} style={{ width: sizes[i].w, height: sizes[i].h, ...moved(i) }}>
                <PdfPage page={pdf.list[i]} lib={pdf.lib} size={sizes[i]} near={Math.abs(i - at) <= 1} zoom={i === at ? zoom : FIT} still={still} box={box} onSharp={onSharp} onFail={onFail} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {n > 1 ? (
        <div className="dv-bar">
          <button type="button" className="dv-btn" onClick={() => goTo(at - 1)} disabled={at === 0} aria-label="Previous page" data-doc-prev="">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4L6.5 10l6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          </button>
          <span className="dv-count" aria-live="polite" data-doc-count="">Page {at + 1} of {n}</span>
          <button type="button" className="dv-btn" onClick={() => goTo(at + 1)} disabled={at === n - 1} aria-label="Next page" data-doc-next="">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          </button>
        </div>
      ) : null}
      {state === 'lapsed' || state === 'unshown' || (state === 'loading' && !isImage) ? (
        <div className="dv-out">
          <p className="dv-note" role="status" data-doc-note={state}>
            {NOTE[state].map((line, i) => (
              <span key={line.join(' ')} className="dv-line">{i ? ' ' : ''}{line.map((part, j) => <span key={part}>{j ? ' ' : ''}<span className="dv-part">{part}</span></span>)}</span>
            ))}
          </p>
          {state === 'unshown' ? <a className="dv-open" href={doc.url} target="_blank" rel="noopener noreferrer" data-doc-open="">{OPEN_IN_BROWSER}</a> : null}
        </div>
      ) : null}
      <span className="dv-label" aria-live="polite">{state === 'ready' ? label : ''}</span>
      <style jsx>{`
        .dv { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding-bottom: env(safe-area-inset-bottom, 0px); }
        .dv-track { flex: 1 1 auto; min-height: 0; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; overscroll-behavior: contain; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .dv-track::-webkit-scrollbar { display: none; }
        .dv[data-zoomed] .dv-track { overflow-x: hidden; }
        .dv-slide { position: relative; flex: 0 0 100%; width: 100%; height: 100%; scroll-snap-align: center; scroll-snap-stop: always; display: grid; place-items: center; overflow: hidden; touch-action: pan-x; cursor: zoom-in; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        .dv[data-zoomed] .dv-slide { touch-action: none; cursor: grab; }
        .dv-page { position: relative; display: block; background: ${C.plate}; transform-origin: 50% 50%; -webkit-user-drag: none; }
        .dv[data-moving] .dv-page { will-change: transform; }
        .dv-bar { flex: none; display: flex; align-items: center; justify-content: center; gap: var(--s-3); padding: 4px 16px 8px; touch-action: pan-x; }
        .dv-count { min-width: 120px; text-align: center; font-size: var(--t-body-2); font-weight: 600; font-variant-numeric: tabular-nums; color: ${C.instText}; white-space: nowrap; }
        .dv-btn { width: 44px; height: 44px; flex: none; display: grid; place-items: center; border-radius: 999px; border: 1px solid ${C.instRule}; background: ${C.instRaise}; color: ${C.instInk}; cursor: pointer; padding: 0; }
        .dv-btn:disabled { opacity: 0.3; cursor: default; }
        .dv-out { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); padding: 0 24px; display: flex; flex-direction: column; align-items: center; gap: var(--s-4); pointer-events: none; }
        .dv-note { margin: 0; text-align: center; font-size: var(--t-body); line-height: var(--lh-body); color: ${C.instMute}; text-wrap: balance; }
        .dv-line { display: block; }
        .dv-part { display: inline-block; white-space: nowrap; }
        .dv-open { pointer-events: auto; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; padding: 0 var(--gap-card); border-radius: var(--btn-radius); border: 1.5px solid ${C.instText}; color: ${C.instText}; font-size: var(--t-body-2); font-weight: 700; text-decoration: none; white-space: nowrap; }
        .dv-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        @media (prefers-reduced-motion: no-preference) { .dv[data-ease] .dv-page { transition: transform ${EASE_MS}ms ${CURVE.ios}; } }
      `}</style>
    </div>
  );
}

export default function DocumentViewer({ doc, onClose }) {
  // The sheet keeps showing the document while it slides away.
  const last = useRef(doc); if (doc) last.current = doc;
  const d = doc || last.current;
  const isImage = d ? /^image\//i.test(String(d.mime || '')) : false;
  const kind = String(d?.kind || 'document');
  const title = kind.charAt(0).toUpperCase() + kind.slice(1);
  return (
    <Sheet open={!!doc} onClose={onClose} label={`${title}, held document`} tall flush tone="ink" maxWidth={900} panelClassName="rl-docviewer">
      <div data-sheet-drag="" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-3)', padding: '0 14px 10px 16px', borderBottom: `1px solid ${C.instRule}`, flexShrink: 0 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.instText, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
          <div style={{ fontSize: 'var(--t-body-2)', color: C.instMute, marginTop: 'var(--s-1)' }}>Held for your review. This view is logged.</div>
        </div>
        <button type="button" onClick={onClose} style={{ minHeight: 44, minWidth: 72, padding: '0 var(--gap-card)', borderRadius: 'var(--btn-radius)', border: `1.5px solid ${C.instText}`, background: 'transparent', color: C.instText, fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>Close</button>
      </div>
      {d ? <DocumentStage key={d.url} doc={d} isImage={isImage} title={title} /> : null}
    </Sheet>
  );
}
