// components/onboarding/Tour.js  The first run tour (lib/onboarding/tour.js holds its steps and
// where its card goes, lib/onboarding/tourCopy.js every word of it). Drawn by the dashboard's shell
// on the realtor's own screens, never in the sandbox.
//   The offer   on the dashboard, to an account that has not seen the tour: one line, Start tour
//               and Skip tour. Either answer is kept on the account (POST /api/onboarding/tour),
//               so the tour is offered once across devices.
//   A step      a small card with a pointer, beside the real part of the screen it explains: the
//               step's place, a short title, one line, then Next, Back and Skip tour, all real
//               buttons. The rest of the screen is dimmed a little and the part is left clear, with
//               a ring around it (the part itself carries data-tour-ring while its step shows). The card is fixed to the screen and placed again whenever
//               the page scrolls, settles or changes size (placeCard): whole on screen, under the
//               part, over it or to one side of it, wherever there is room, never over it. Below
//               600px it docks: it spans the screen at its bottom edge, with the pointer still
//               aimed at the part, and moves above a part that is itself down there. The page is
//               scrolled as a step begins so its part sits in the room the card leaves.
//   A card of its own   Welcome and what is next point at nothing: the card sits in the middle of
//               the screen, with no pointer and no ring.
//   Replay      the menu's Replay tour (TOUR_EVENT) starts it again at its first step.
// The tour only ever opens the sample listing and a sample applicant: it asks the sample listing's
// page for the one a step needs (TOUR_OPEN_EVENT), and that page opens no one else. A step whose
// part is not on screen is skipped. It is separate from Trent: nothing here is registered with
// Trent, its buttons that carry an id are on Trent's never press list (lib/trent/rules.js), and
// Back carries none, so it never leaves the page.
// No motion: the dim, the ring, the card and its pointer appear and go, nothing moves or fades.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { C } from '../theme';
import FloatLayer from '../FloatLayer';
import { go } from '../nav/routes';
import { noWidow } from '../../lib/typeset';
import { useAdapter } from '../../lib/dashboardAdapter';
import useCredits from '../verification/useCredits';
import { TOUR_EVENT, TOUR_OPEN_EVENT, TOUR_STORE, TOUR_OFFER, TOUR_BUTTONS, TOUR_STEPS, tourPlan, tourCount, stepCopy, readPlace, placeCard, scrollFor, partFits, TOUR_EDGE } from '../../lib/onboarding/tour';

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const HOLE = 8; // how far the clear part reaches past the part itself: the ring sits inside it
const SETTLE_MS = 2500; // how long a step keeps its part in view while the page settles
const WAIT_MS = 6000; // how long a step waits for its part of the screen before it is skipped
const SAMPLE_CARD = '[data-listing-card][data-sample], [data-listing-row][data-sample]';
const store = () => { try { return window.sessionStorage; } catch (e) { return null; } };
const keep = (place) => { const s = store(); if (!s) return; try { if (place) s.setItem(TOUR_STORE, JSON.stringify(place)); else s.removeItem(TOUR_STORE); } catch (e) { /* this visit only */ } };
const kept = () => { const s = store(); try { return s ? readPlace(s.getItem(TOUR_STORE)) : null; } catch (e) { return null; } };
const shown = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length) || null;
// The dashboard's Listings view (no other view of it), or the sample listing's own page.
const onPage = (page) => (page === 'home' ? !!shown('[data-listings-home]') && !document.querySelector('[data-sample-banner]') : !!document.querySelector('[data-sample-banner]'));
// A part that stays put on screen while the page scrolls: itself or a parent is fixed or sticky.
const staysPut = (el) => { for (let n = el; n && n !== document.body; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
const seen = () => fetch('/api/onboarding/tour', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
// The screen the card may use: its size, and where the bar fixed over the page ends.
const viewNow = () => {
  const bar = shown('[data-shell-bar]'); let top = 0;
  if (bar && staysPut(bar)) { const b = bar.getBoundingClientRect(); if (b.top <= 0 && b.bottom > 0) top = b.bottom; }
  return { width: document.documentElement.clientWidth, height: window.innerHeight, top };
};
// The part a step points at. Too tall to sit on screen beside the card: the step's own shorter
// part of it, where it names one.
const partOf = (step) => {
  const whole = shown(step.target);
  return whole && step.top && !partFits(whole.getBoundingClientRect().height, viewNow()) ? shown(step.top) || whole : whole;
};
const boxOf = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right, bottom: r.bottom }; };
const same = (a, b) => !!a && !!b && a.mode === b.mode && a.side === b.side && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.arrow - b.arrow) < 1
  && (!a.hole) === (!b.hole) && (!a.hole || ['top', 'left', 'right', 'bottom'].every((k) => Math.abs(a.hole[k] - b.hole[k]) < 1));
const dim = { position: 'fixed', zIndex: 88, background: 'rgba(var(--c-shadow-rgb), 0.32)', pointerEvents: 'none' };
// The pointer: a small square of the card turned on its corner, on the edge that faces the part.
const POINTER = {
  under: (at) => ({ top: -8, left: at - 7, borderTop: `1.5px solid ${C.ink}`, borderLeft: `1.5px solid ${C.ink}` }),
  over: (at) => ({ bottom: -8, left: at - 7, borderBottom: `1.5px solid ${C.ink}`, borderRight: `1.5px solid ${C.ink}` }),
  right: (at) => ({ left: -8, top: at - 7, borderBottom: `1.5px solid ${C.ink}`, borderLeft: `1.5px solid ${C.ink}` }),
  left: (at) => ({ right: -8, top: at - 7, borderTop: `1.5px solid ${C.ink}`, borderRight: `1.5px solid ${C.ink}` }),
};

// target: the part the card points at; null for a card of its own (centre), or for the offer.
// wide: the main button takes the card's width (the last step, whose label is the longest).
// offer: the offer sits low on the dashboard and dims nothing.
function Card({ target = null, offer = false, wide = false, count = '', copy, primary, onPrimary, primaryKey, onBack = null, secondary, onSecondary, secondaryKey }) {
  const ref = useRef(null);
  const [spot, setSpot] = useState(null);
  const place = useCallback(() => {
    const card = ref.current; if (!card) return;
    const view = viewNow(); const size = { width: card.offsetWidth, height: card.offsetHeight };
    if (offer) { const left = Math.max(12, (view.width - size.width) / 2); setSpot((cur) => (cur && cur.mode === 'offer' && Math.abs(cur.left - left) < 1 ? cur : { mode: 'offer', left, side: '', arrow: 0, hole: null })); return; }
    if (target && !target.isConnected) return;
    const box = target ? boxOf(target) : null;
    const next = { ...placeCard({ target: box, card: size, view }), hole: box ? { top: box.top - HOLE, left: box.left - HOLE, right: box.right + HOLE, bottom: box.bottom + HOLE } : null };
    setSpot((cur) => (same(cur, next) ? cur : next));
  }, [target, offer]);
  // The part in view as the step begins, in the room the card leaves. The page may still be
  // settling (a card opening, an answer landing), so for the step's first moments the part is
  // brought back whenever it has left that room; after that the page is the realtor's to scroll.
  const since = useRef(0);
  const reveal = useCallback((first) => {
    const card = ref.current;
    if (!card || !target || !target.isConnected || staysPut(target) || (!first && Date.now() - since.current > SETTLE_MS)) return;
    const view = viewNow(); const size = { width: card.offsetWidth, height: card.offsetHeight }; const box = boxOf(target);
    const by = scrollFor({ target: box, card: size, view });
    const p = placeCard({ target: box, card: size, view });
    const hidden = box.top < view.top || box.bottom > view.height || (p.top < box.bottom && p.top + size.height > box.top);
    // A docked card belongs at the bottom edge: the part is brought up into the room above it.
    const offEdge = p.mode === 'dock' && Math.abs(p.top - (view.height - size.height - TOUR_EDGE)) > 1;
    if ((first || hidden || offEdge) && Math.abs(by) > 1) window.scrollBy({ top: by, behavior: 'instant' });
  }, [target]);
  useIso(() => {
    since.current = Date.now();
    focused.current = false;
    reveal(true);
    place();
  }, [target, copy.title, copy.line]);
  // The focus, once the card is placed and can be seen (a hidden card cannot take it): on the
  // step's main button, which the line describes, so Enter goes on and a screen reader reads the line.
  const focused = useRef(false);
  const mainRef = useRef(null); const backRef = useRef(null); const otherRef = useRef(null);
  useIso(() => {
    if (!spot || focused.current || !mainRef.current) return;
    mainRef.current.focus({ preventScroll: true }); focused.current = true;
  }, [spot]);
  // Tab moves between the card's buttons in every browser (Safari leaves plain buttons out of
  // its own Tab order); past them it goes on into the page as it always does. Escape is Skip tour.
  const keys = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onSecondary(); return; }
    if (e.key !== 'Tab') return;
    const order = [mainRef.current, backRef.current, otherRef.current].filter(Boolean);
    const at = order.indexOf(document.activeElement);
    const next = at < 0 ? null : order[at + (e.shiftKey ? -1 : 1)];
    if (next) { e.preventDefault(); next.focus({ preventScroll: true }); }
  };
  // The page scrolls or settles under it (an answer lands, a card opens, the window changes): placed again.
  useEffect(() => {
    // A sheet that was closing as the step began (the menu, after Replay tour) hands the focus back
    // to what opened it: for the step's first moments the card takes it again once the sheet is gone.
    const refocus = () => {
      const card = ref.current;
      if (!card || !mainRef.current || Date.now() - since.current > SETTLE_MS || card.contains(document.activeElement) || document.querySelector('[data-sheet]')) return;
      mainRef.current.focus({ preventScroll: true });
    };
    const again = () => { reveal(false); place(); refocus(); };
    // At a new window size the part is brought into the card's room again, as when the step began.
    const sized = () => { since.current = Date.now(); reveal(true); place(); };
    window.addEventListener('resize', sized);
    window.addEventListener('scroll', place, { capture: true, passive: true });
    const timer = setInterval(again, 300);
    return () => { window.removeEventListener('resize', sized); window.removeEventListener('scroll', place, { capture: true }); clearInterval(timer); };
  }, [place, reveal]);
  const hole = spot && spot.hole;
  const where = !spot ? { left: 12, top: 0, visibility: 'hidden' } : spot.mode === 'offer' ? { left: spot.left, bottom: 'calc(var(--safe-bottom, 0px) + 104px)' } : { left: spot.left, top: spot.top };
  const labelId = copy.title ? 'tour-title' : 'tour-line';
  return (
    <FloatLayer>
      {/* The dim: four plain panels around the part, so the part itself is as it was. A card of
          its own dims the whole screen. Nothing here takes a tap: the page stays the realtor's. */}
      {spot && !offer && hole ? (
        <>
          <div data-tour-dim="" aria-hidden="true" style={{ ...dim, left: 0, right: 0, top: 0, height: Math.max(0, hole.top) }} />
          <div data-tour-dim="" aria-hidden="true" style={{ ...dim, left: 0, right: 0, top: Math.max(0, hole.bottom), bottom: 0 }} />
          <div data-tour-dim="" aria-hidden="true" style={{ ...dim, left: 0, width: Math.max(0, hole.left), top: Math.max(0, hole.top), height: Math.max(0, hole.bottom - Math.max(0, hole.top)) }} />
          <div data-tour-dim="" aria-hidden="true" style={{ ...dim, left: Math.max(0, hole.right), right: 0, top: Math.max(0, hole.top), height: Math.max(0, hole.bottom - Math.max(0, hole.top)) }} />
          {/* The ring, inside the clear part and outside the part itself: a line of the card's
              colour inside a line of ink, so it shows on paper and on an ink surface alike. */}
          <div data-tour-frame="" aria-hidden="true" style={{ position: 'fixed', zIndex: 89, pointerEvents: 'none', boxSizing: 'border-box', left: hole.left + 3, top: hole.top + 3, width: Math.max(0, hole.right - hole.left - 6), height: Math.max(0, hole.bottom - hole.top - 6), border: `2px solid ${C.card}`, boxShadow: `0 0 0 2px ${C.ink}`, borderRadius: 6 }} />
        </>
      ) : null}
      {spot && !offer && !hole ? <div data-tour-dim="" aria-hidden="true" style={{ ...dim, inset: 0 }} /> : null}
      <div ref={ref} role="dialog" aria-modal="false" aria-labelledby={labelId} aria-describedby={copy.title ? 'tour-line' : undefined} tabIndex={-1} data-tour-card="" data-tour-placed={spot ? spot.mode : ''} data-tour-side={spot ? spot.side : ''}
        onKeyDown={keys}
        style={{ position: 'fixed', ...where, zIndex: 90, boxSizing: 'border-box', padding: 16, background: C.card, color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 16, boxShadow: '0 10px 30px rgba(var(--c-shadow-rgb), 0.16)', outline: 'none' }}>
        {spot && spot.side && POINTER[spot.side] && target ? <span data-tour-arrow={spot.side} aria-hidden="true" style={{ position: 'absolute', width: 14, height: 14, boxSizing: 'border-box', background: C.card, transform: 'rotate(45deg)', ...POINTER[spot.side](spot.arrow) }} /> : null}
        {count || copy.label ? (
          <p style={{ margin: '0 0 6px', display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute }}>
            {count ? <span data-tour-count="">{count}</span> : null}
            {copy.label ? <span data-tour-label="" style={{ color: C.ink }}>{copy.label}</span> : null}
          </p>
        ) : null}
        {copy.title ? <h2 id="tour-title" data-tour-title="" style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, lineHeight: 1.3, letterSpacing: '-0.01em', color: C.ink, textWrap: 'balance' }}>{noWidow(copy.title)}</h2> : null}
        {copy.items && copy.items.length ? (
          <ul id="tour-line" data-tour-line="" data-tour-items="" aria-live="polite" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
            {copy.items.map((item) => <li key={item} data-tour-item="" style={{ fontSize: 15, lineHeight: 1.4, color: C.ink, textWrap: 'balance', paddingLeft: 12, borderLeft: `2px solid ${C.ruleDark}` }}>{noWidow(item)}</li>)}
          </ul>
        ) : (
          <p id="tour-line" data-tour-line="" aria-live="polite" style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: copy.title ? C.inkSoft : C.ink, textWrap: 'balance' }}>{noWidow(copy.line)}</p>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          {/* The last step's main button takes a row of its own, so the two beside it share the next. */}
          <button ref={mainRef} type="button" className="ds-btn ds-btn-ink" onClick={onPrimary} aria-describedby="tour-line" data-tour-primary="" data-trent={primaryKey} style={wide ? { flex: '1 1 100%' } : undefined}>{primary}</button>
          {onBack ? <button ref={backRef} type="button" className="ds-btn ds-btn-line" onClick={onBack} data-tour-back="">{TOUR_BUTTONS.back}</button> : null}
          <button ref={otherRef} type="button" className="ds-btn ds-btn-quiet" onClick={onSecondary} data-tour-skip="" data-trent={secondaryKey}>{secondary}</button>
        </div>
      </div>
    </FloatLayer>
  );
}

function Run({ place, setPlace, paths, onEnd }) {
  const { credits } = useCredits();
  // The step on screen: { key, el }, el null for a card of its own. Null while its page or its part is awaited.
  const [at, setAt] = useState(null);
  const [plan, setPlan] = useState(null);
  const step = TOUR_STEPS.find((s) => s.key === place.key);
  const hasCredits = !!(credits && credits.ready && credits.granted);
  // Which steps there are depends on the credits, so nothing is decided before they are known:
  // the balance has answered, or it has had its moment and the tour goes on without it.
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), 2500); return () => clearTimeout(t); }, []);
  const known = credits !== null || late;
  const move = useCallback((next) => { keep(next); setAt(null); setPlace(next); }, [setPlace]);
  // The steps for this realtor, read from the screen: on the dashboard the sample listing is
  // there or it is not; on the sample listing's own page it plainly is. Kept for the whole tour.
  const planFor = useCallback((sampleId) => tourPlan({ hasSample: !!sampleId, hasCredits }), [hasCredits]);
  // The step after a step, or before it: its neighbour in the plan, or, for a step the plan leaves
  // out, the nearest step of the plan on that side of it.
  const beside = useCallback((key, sampleId, by) => {
    const list = planFor(sampleId); const i = list.findIndex((s) => s.key === key);
    if (i >= 0) return list[i + by] || null;
    const from = TOUR_STEPS.findIndex((x) => x.key === key);
    const rest = list.filter((s) => (by > 0 ? TOUR_STEPS.indexOf(s) > from : TOUR_STEPS.indexOf(s) < from));
    return (by > 0 ? rest[0] : rest[rest.length - 1]) || null;
  }, [planFor]);
  const advance = useCallback(() => { const next = beside(place.key, place.sampleId, 1); if (!next) { onEnd(); return; } move({ key: next.key, sampleId: place.sampleId }); }, [beside, place, move, onEnd]);
  const back = useCallback(() => { const prev = beside(place.key, place.sampleId, -1); if (prev) move({ key: prev.key, sampleId: place.sampleId }); }, [beside, place, move]);

  useEffect(() => {
    if (!step) { onEnd(); return undefined; }
    if (!known) return undefined;
    let live = true; const started = Date.now();
    // The page the step lives on. The sample listing's page is opened by its own id, kept from
    // the dashboard's sample card, and by nothing else.
    if (!onPage(step.page)) {
      if (step.page === 'sample') { if (place.sampleId) go(paths.listing(place.sampleId)); else { advance(); return undefined; } }
      else go(paths.home);
    }
    const look = () => {
      if (!live) return;
      if (onPage(step.page)) {
        // On the dashboard the plan is settled: the sample listing is on it, or the steps that need it are left out.
        if (step.page === 'home') {
          const el = shown(SAMPLE_CARD);
          const id = el ? el.getAttribute('data-listing-card') || el.getAttribute('data-listing-row') : null;
          if (step.sample === true && !id) { const next = beside(step.key, null, 1); if (next) move({ key: next.key, sampleId: null }); else onEnd(); return; }
          if ((place.sampleId || null) !== (id || null)) { move({ key: step.key, sampleId: id || null }); return; }
          setPlan(planFor(id));
        } else setPlan(planFor(place.sampleId || 'sample'));
        // The sample applicant the step needs open, asked of the sample listing's own page.
        if (step.open) window.dispatchEvent(new CustomEvent(TOUR_OPEN_EVENT, { detail: { who: step.open } }));
        if (!step.target) { setAt({ key: step.key, el: null }); return; }
        const el = partOf(step);
        if (el) { setAt({ key: step.key, el }); return; }
      }
      if (Date.now() - started > WAIT_MS) { advance(); return; }
      setTimeout(look, 150);
    };
    look();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.key, place.sampleId, hasCredits, known]);

  // The window changes size: the part may no longer fit beside the card, or may fit again.
  useEffect(() => {
    const sized = () => setAt((cur) => { if (!cur || !cur.el || !step || cur.key !== step.key) return cur; const el = partOf(step); return el && el !== cur.el ? { key: cur.key, el } : cur; });
    window.addEventListener('resize', sized);
    return () => window.removeEventListener('resize', sized);
  }, [step]);

  // The part's own mark, and the line that describes it, for as long as its step is shown.
  const target = at && step && at.key === step.key ? at.el : null;
  useEffect(() => {
    if (!target) return undefined;
    target.setAttribute('data-tour-ring', ''); target.setAttribute('aria-describedby', 'tour-line');
    return () => { target.removeAttribute('data-tour-ring'); if (target.getAttribute('aria-describedby') === 'tour-line') target.removeAttribute('aria-describedby'); };
  }, [target]);

  if (!step || !at || at.key !== step.key || (target && !target.isConnected)) return null;
  const list = plan || planFor(place.sampleId);
  const n = Math.max(0, list.findIndex((s) => s.key === step.key));
  const last = !!step.last || n === list.length - 1;
  const create = () => { onEnd(); const b = shown('[data-shell-new], [data-tab-new]'); if (b) b.click(); };
  return (
    <Card target={target} count={tourCount(n + 1, list.length)} copy={stepCopy(step, credits)}
      primary={last ? TOUR_BUTTONS.create : TOUR_BUTTONS.next} onPrimary={last ? create : advance} primaryKey={last ? 'dash.tourCreate' : 'dash.tourNext'}
      onBack={n > 0 ? back : null} wide={last}
      secondary={last ? TOUR_BUTTONS.close : TOUR_BUTTONS.skip} onSecondary={onEnd} secondaryKey="dash.tourSkip" />
  );
}

// profile: the realtor's own row. The tour exists once it carries tour_seen_at (db/039 has run).
// offer: this screen may offer the tour (the dashboard's Listings view).
export default function Tour({ profile, offer = false }) {
  const adapter = useAdapter();
  const ready = adapter.kind === 'real' && !!profile && Object.prototype.hasOwnProperty.call(profile, 'tour_seen_at');
  const [place, setPlace] = useState(null);
  const [offered, setOffered] = useState(false);
  const [answered, setAnswered] = useState(false);
  // A tour under way on this visit carries on across its two pages.
  useEffect(() => { if (ready) { const p = kept(); if (p) setPlace(p); } }, [ready]);
  useEffect(() => { setOffered(ready && offer && !answered && profile.tour_seen_at === null && !kept()); }, [ready, offer, answered, profile]);
  useEffect(() => {
    if (!ready) return undefined;
    const replay = () => { setAnswered(true); const first = { key: TOUR_STEPS[0].key, sampleId: null }; keep(first); setPlace(first); };
    window.addEventListener(TOUR_EVENT, replay);
    return () => window.removeEventListener(TOUR_EVENT, replay);
  }, [ready]);
  const end = useCallback(() => { keep(null); setPlace(null); }, []);
  if (!ready) return null;
  const start = () => { setAnswered(true); seen(); const first = { key: TOUR_STEPS[0].key, sampleId: null }; keep(first); setPlace(first); };
  const skip = () => { setAnswered(true); seen(); end(); };
  return (
    <>
      {place ? <Run place={place} setPlace={setPlace} paths={adapter.paths} onEnd={end} /> : null}
      {!place && offered ? <Card offer copy={{ title: '', line: TOUR_OFFER.line, label: '', items: [] }} primary={TOUR_OFFER.start} onPrimary={start} primaryKey="dash.tourStart" secondary={TOUR_OFFER.skip} onSecondary={skip} secondaryKey="dash.tourSkip" /> : null}
      {/* The card's width: 340px beside its part, the screen's width less its margins where it docks
          (below 600px, lib/onboarding/tour.js TOUR_DOCK_MAX). */}
      <style jsx global>{`
        [data-tour-card] { width: 340px; max-width: calc(100vw - 24px); }
        @media (max-width: 599px) { [data-tour-card] { width: calc(100vw - 24px); } }
      `}</style>
    </>
  );
}
