// components/onboarding/Tour.js  The first run tour (lib/onboarding/tour.js holds its steps).
// Drawn by the dashboard's shell on the realtor's own screens, never in the sandbox.
//   The offer   on the dashboard, to an account that has not seen the tour: one line, Start tour
//               and Skip tour. Either answer is kept on the account (POST /api/onboarding/tour),
//               so the tour is offered once across devices.
//   A step      a ring of ink around a real part of the screen and, beside it, a small card: one
//               line, Next and Skip tour, both real buttons. The card is placed in the page under
//               the part it points at (or over it, where there is no room under), so it moves with
//               the page and never lies over that part; beside a part that stays put on screen
//               (the New listing button) the card stays put too.
//   Replay      the menu's Replay tour (TOUR_EVENT) starts it again at its first step.
// The tour only ever opens the sample listing and a sample applicant. A step whose part is not
// on screen is skipped. It is separate from Trent: nothing here is registered with Trent, and its
// buttons are on Trent's never press list (lib/trent/rules.js).
// No motion: the ring and the card appear and go, nothing moves or fades.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { C } from '../theme';
import FloatLayer from '../FloatLayer';
import { go } from '../nav/routes';
import { noWidow } from '../../lib/typeset';
import { useAdapter } from '../../lib/dashboardAdapter';
import useCredits from '../verification/useCredits';
import { TOUR_EVENT, TOUR_OPEN_EVENT, TOUR_STORE, TOUR_OFFER, TOUR_BUTTONS, TOUR_STEPS, tourPlan, stepLine, readPlace } from '../../lib/onboarding/tour';

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const GAP = 12;
const SETTLE_MS = 2500; // how long a step keeps its card in view while the page settles
const WAIT_MS = 6000; // how long a step waits for its part of the screen before it is skipped
const store = () => { try { return window.sessionStorage; } catch (e) { return null; } };
const keep = (place) => { const s = store(); if (!s) return; try { if (place) s.setItem(TOUR_STORE, JSON.stringify(place)); else s.removeItem(TOUR_STORE); } catch (e) { /* this visit only */ } };
const kept = () => { const s = store(); try { return s ? readPlace(s.getItem(TOUR_STORE)) : null; } catch (e) { return null; } };
const shown = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length) || null;
// The dashboard's Listings view (no other view of it), or the sample listing's own page.
const onPage = (page) => (page === 'home' ? !!shown('[data-listings-home]') && !document.querySelector('[data-sample-banner]') : !!document.querySelector('[data-sample-banner]'));
// A part that stays put on screen while the page scrolls: itself or a parent is fixed or sticky.
const staysPut = (el) => { for (let n = el; n && n !== document.body; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
const seen = () => fetch('/api/onboarding/tour', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});

// Where the card goes for a part of the screen. Returns the style for it.
function placeFor(target, card) {
  const t = target.getBoundingClientRect(); const h = card.offsetHeight; const w = card.offsetWidth;
  const vw = document.documentElement.clientWidth; const vh = window.innerHeight;
  const left = Math.max(12, Math.min(vw - w - 12, t.left + t.width / 2 - w / 2));
  if (staysPut(target)) {
    const under = t.bottom + GAP + h <= vh - 12;
    return { position: 'fixed', left, top: under ? t.bottom + GAP : Math.max(12, t.top - GAP - h) };
  }
  const pageTop = t.top + window.scrollY; const pageBottom = t.bottom + window.scrollY;
  const pageHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const under = pageBottom + GAP + h + 12 <= pageHeight || pageTop - GAP - h < 12;
  return { position: 'absolute', left: left + window.scrollX, top: under ? pageBottom + GAP : pageTop - GAP - h };
}

function Card({ target, labelId, count, line, primary, onPrimary, secondary, onSecondary, primaryKey, secondaryKey }) {
  const ref = useRef(null);
  const [spot, setSpot] = useState(null);
  const place = useCallback(() => {
    const card = ref.current; if (!card) return;
    if (!target) { const left = Math.max(12, (document.documentElement.clientWidth - card.offsetWidth) / 2); setSpot((cur) => (cur && cur.bottom && Math.abs(cur.left - left) < 1 ? cur : { position: 'fixed', left, bottom: 'calc(var(--safe-bottom, 0px) + 104px)' })); return; }
    if (!target.isConnected) return;
    const next = placeFor(target, card);
    setSpot((cur) => (cur && cur.position === next.position && Math.abs((cur.left || 0) - next.left) < 1 && Math.abs((cur.top || 0) - next.top) < 1 ? cur : next));
  }, [target]);
  // Both in view as the step begins: the part first, then the card beside it. The page may still
  // be settling (a card opening, an answer landing), so for the step's first moments the card is
  // brought back into view each time it is placed anew; after that the page is the realtor's to scroll.
  const since = useRef(0);
  useIso(() => {
    since.current = Date.now();
    if (target && !staysPut(target)) target.scrollIntoView({ block: 'center', behavior: 'instant' });
    focused.current = false;
    place();
  }, [target, line]);
  // The focus, once the card is placed and can be seen (a hidden card cannot take it): on the
  // step's main button, which the line describes, so Enter goes on and a screen reader reads the line.
  const focused = useRef(false);
  const mainRef = useRef(null); const otherRef = useRef(null);
  useIso(() => {
    if (!spot || focused.current || !mainRef.current) return;
    mainRef.current.focus({ preventScroll: true }); focused.current = true;
  }, [spot]);
  // Tab moves between the card's two buttons in every browser (Safari leaves plain buttons out of
  // its own Tab order); past them it goes on into the page as it always does. Escape is Skip tour.
  const keys = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onSecondary(); return; }
    if (e.key !== 'Tab') return;
    if (!e.shiftKey && document.activeElement === mainRef.current) { e.preventDefault(); otherRef.current.focus({ preventScroll: true }); }
    else if (e.shiftKey && document.activeElement === otherRef.current) { e.preventDefault(); mainRef.current.focus({ preventScroll: true }); }
  };
  // The card's own scroll margins keep it clear of the top bar and the tab bar.
  const reveal = useCallback(() => {
    const card = ref.current;
    if (!card || !target || staysPut(target) || Date.now() - since.current > SETTLE_MS) return;
    const c = card.getBoundingClientRect();
    if (c.bottom > window.innerHeight - 96 || c.top < 76) card.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [target]);
  useIso(() => { reveal(); }, [spot, reveal]);
  // The page settles under it (an answer lands, a card opens, the window changes): placed again.
  useEffect(() => {
    // A sheet that was closing as the step began (the menu, after Replay tour) hands the focus back
    // to what opened it: for the step's first moments the card takes it again once the sheet is gone.
    const refocus = () => {
      const card = ref.current;
      if (!card || !mainRef.current || Date.now() - since.current > SETTLE_MS || card.contains(document.activeElement) || document.querySelector('[data-sheet]')) return;
      mainRef.current.focus({ preventScroll: true });
    };
    const again = () => { place(); reveal(); refocus(); };
    window.addEventListener('resize', again);
    const timer = setInterval(again, 300);
    return () => { window.removeEventListener('resize', again); clearInterval(timer); };
  }, [place, reveal]);
  return (
    <FloatLayer>
      <div ref={ref} role="dialog" aria-modal="false" aria-labelledby={labelId} tabIndex={-1} data-tour-card="" data-tour-placed={spot ? spot.position : ''}
        onKeyDown={keys}
        style={{ ...(spot || { position: 'fixed', left: 12, top: 0, visibility: 'hidden' }), zIndex: 90, scrollMarginTop: 84, scrollMarginBottom: 108, width: 'min(340px, calc(100vw - 24px))', boxSizing: 'border-box', padding: 16, background: C.card, color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 16, boxShadow: '0 10px 30px rgba(var(--c-shadow-rgb), 0.16)', outline: 'none' }}>
        {count ? <p data-tour-count="" style={{ margin: '0 0 6px', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute }}>{count}</p> : null}
        <p id={labelId} data-tour-line="" aria-live="polite" style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: C.ink, textWrap: 'balance' }}>{noWidow(line)}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          <button ref={mainRef} type="button" className="ds-btn ds-btn-ink" onClick={onPrimary} aria-describedby={labelId} data-tour-primary="" data-trent={primaryKey}>{primary}</button>
          <button ref={otherRef} type="button" className="ds-btn ds-btn-quiet" onClick={onSecondary} data-tour-skip="" data-trent={secondaryKey}>{secondary}</button>
        </div>
      </div>
    </FloatLayer>
  );
}

function Run({ place, setPlace, paths, onEnd }) {
  const { credits } = useCredits();
  const [target, setTarget] = useState(null);
  const [plan, setPlan] = useState(null);
  const step = TOUR_STEPS.find((s) => s.key === place.key);
  const hasCredits = !!(credits && credits.ready && credits.granted);
  // Which steps there are depends on the credits, so nothing is decided before they are known:
  // the balance has answered, or it has had its moment and the tour goes on without it.
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), 2500); return () => clearTimeout(t); }, []);
  const known = credits !== null || late;
  const move = useCallback((next) => { keep(next); setTarget(null); setPlace(next); }, [setPlace]);
  // The steps for this realtor, read from the screen: on the dashboard the sample listing is
  // there or it is not; on the sample listing's own page it plainly is. Kept for the whole tour.
  const planFor = useCallback((sampleId) => tourPlan({ hasSample: !!sampleId, hasCredits }), [hasCredits]);
  const after = useCallback((key, sampleId) => { const list = planFor(sampleId); const i = list.findIndex((s) => s.key === key); return i >= 0 ? list[i + 1] || null : list.find((s) => TOUR_STEPS.indexOf(s) > TOUR_STEPS.findIndex((x) => x.key === key)) || null; }, [planFor]);
  const advance = useCallback(() => { const next = after(place.key, place.sampleId); if (!next) { onEnd(); return; } move({ key: next.key, sampleId: place.sampleId }); }, [after, place, move, onEnd]);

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
          const el = shown('[data-listing-card][data-sample], [data-listing-row][data-sample]');
          const id = el ? el.getAttribute('data-listing-card') || el.getAttribute('data-listing-row') : null;
          if (step.sample === true && !id) { const next = tourPlan({ hasSample: false, hasCredits })[0]; move({ key: next.key, sampleId: null }); return; }
          if (step.key === 'listing' && id && place.sampleId !== id) { move({ key: 'listing', sampleId: id }); return; }
          setPlan(planFor(step.sample === true ? id : place.sampleId));
        } else setPlan(planFor(place.sampleId || 'sample'));
        if (step.open) window.dispatchEvent(new CustomEvent(TOUR_OPEN_EVENT));
        const el = shown(step.target);
        if (el) { setTarget(el); return; }
      }
      if (Date.now() - started > WAIT_MS) { advance(); return; }
      setTimeout(look, 150);
    };
    look();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.key, place.sampleId, hasCredits, known]);

  // The ring, on the part itself, for as long as its step is shown.
  useEffect(() => {
    if (!target) return undefined;
    target.setAttribute('data-tour-ring', ''); target.setAttribute('aria-describedby', 'tour-line');
    return () => { target.removeAttribute('data-tour-ring'); if (target.getAttribute('aria-describedby') === 'tour-line') target.removeAttribute('aria-describedby'); };
  }, [target]);

  if (!step || !target || !target.isConnected) return null;
  const list = plan || planFor(place.sampleId);
  const at = Math.max(0, list.findIndex((s) => s.key === step.key));
  const last = !!step.last || at === list.length - 1;
  const create = () => { onEnd(); const b = shown('[data-shell-new], [data-tab-new]'); if (b) b.click(); };
  return (
    <Card target={target} labelId="tour-line" count={`Step ${at + 1} of ${list.length}`} line={stepLine(step, credits)}
      primary={last ? TOUR_BUTTONS.create : TOUR_BUTTONS.next} onPrimary={last ? create : advance} primaryKey={last ? 'dash.tourCreate' : 'dash.tourNext'}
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
      {!place && offered ? <Card target={null} labelId="tour-offer" count="" line={TOUR_OFFER.line} primary={TOUR_OFFER.start} onPrimary={start} primaryKey="dash.tourStart" secondary={TOUR_OFFER.skip} onSecondary={skip} secondaryKey="dash.tourSkip" /> : null}
      <style jsx global>{`
        [data-tour-ring] { outline: 2px solid ${C.ink}; outline-offset: 4px; }
      `}</style>
    </>
  );
}
