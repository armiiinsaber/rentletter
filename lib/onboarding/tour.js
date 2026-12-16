// lib/onboarding/tour.js  The first run tour of the realtor's dashboard: its steps, in order, and
// which of them a realtor is shown. Pure. components/onboarding/Tour.js draws it, and every word
// of it is in lib/onboarding/tourCopy.js.
//
// The tour tells the sample listing's story. With the sample listing there it has eight steps:
//   1. welcome   the dashboard, and what Rentletter does, in a card of its own
//   2. listing   the sample listing
//   3. ranked    the ranked shortlist, on the sample listing's page
//   4. edited    the first sample applicant: first on paper, and Checked for edits says the credit
//                report looks edited
//   5. checked   the second sample applicant: the finished Rentletter check
//   6. credits   the credit balance (left out for a realtor who was never granted a credit, so
//                nothing empty is pointed at)
//   7. soon      what is being built next, in a card of its own
//   8. create    New listing: Create your first listing
// It only ever opens the sample listing and a sample applicant, never a real one. With no sample
// (removed, or an account that never had one) steps 2 to 5 are left out: welcome, the credits,
// what is next, then Create your first listing.
// A step whose part of the screen is not there is skipped, so nothing empty is ever pointed at.
import { TOUR_OFFER, TOUR_BUTTONS, TOUR_COPY, tourCount } from './tourCopy.js';

export { TOUR_OFFER, TOUR_BUTTONS, TOUR_COPY, tourCount };
export const TOUR_EVENT = 'rl:tour-replay';          // the menu's Replay tour asks for the tour
export const TOUR_OPEN_EVENT = 'rl:tour-open-sample'; // the tour asks the sample listing's page to open one sample applicant (detail.who)
export const TOUR_STORE = 'rl_tour';                 // this visit's place in the tour, kept across its two pages

// page: 'home' is the dashboard's Listings view, 'sample' the sample listing's own page.
// sample: the step needs the sample listing.
// open: the sample applicant whose card the step needs open: 'edited' or 'checked'
//       (lib/onboarding/sampleData.js SAMPLE_TOUR_NAMES), or 'none' for every card closed, so the
//       shortlist is seen whole.
// target: the part of the screen it points at; the first one on screen is taken. A step with no
//         target is a card of its own in the middle of the screen.
// top: the part to point at in its place where the target is too tall to sit on screen beside the
//      card (partFits): the shortlist's first applicant on a phone, and the heading of the Rentletter check's
//      result on the smallest one.

export const TOUR_STEPS = Object.freeze([
  Object.freeze({ key: 'welcome', page: 'home', target: null }),
  Object.freeze({ key: 'listing', page: 'home', sample: true, target: '[data-listing-card][data-sample], [data-listing-row][data-sample]' }),
  Object.freeze({ key: 'ranked', page: 'sample', sample: true, open: 'none', target: '[data-ranked-list]', top: '[data-ranked-list] > :first-child' }),
  Object.freeze({ key: 'edited', page: 'sample', sample: true, open: 'edited', target: '[data-verification-sample="edited"] [data-edit-check]' }),
  Object.freeze({ key: 'checked', page: 'sample', sample: true, open: 'checked', target: '[data-verification-sample="checked"] [data-rentletter-party="employer"]', top: '[data-verification-sample="checked"] [data-rentletter-head]' }),
  Object.freeze({ key: 'credits', page: 'home', credits: true, target: '[data-credit-line]' }),
  Object.freeze({ key: 'soon', page: 'home', target: null }),
  Object.freeze({ key: 'create', page: 'home', target: '[data-shell-new], [data-tab-new]', last: true }),
]);
export const TOUR_KEYS = Object.freeze(TOUR_STEPS.map((s) => s.key));

// The steps for this realtor. hasSample: the sample listing is on the dashboard. hasCredits: the
// realtor was granted credits.
export function tourPlan({ hasSample = false, hasCredits = false } = {}) {
  return TOUR_STEPS.filter((s) => {
    if (s.sample === true) return hasSample;
    if (s.credits === true) return hasCredits;
    return true;
  });
}

// What a step says: { label, title, line, items }. The credits' line carries the balance.
export function stepCopy(step, credits) {
  const c = (step && TOUR_COPY[step.key]) || {};
  const balance = credits && credits.ready ? Number(credits.balance) || 0 : 0;
  return {
    label: c.label || '',
    title: c.title || '',
    line: c.line ? String(c.line).replace('{balance}', String(balance)) : '',
    items: Array.isArray(c.items) ? [...c.items] : [],
  };
}

// The place kept for this visit: { key, sampleId } or null. Anything else in the store is no place.
export function readPlace(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object' || !TOUR_STEPS.some((s) => s.key === v.key)) return null;
    return { key: v.key, sampleId: typeof v.sampleId === 'string' && v.sampleId ? v.sampleId : null };
  } catch (e) { return null; }
}

// Where the card goes, worked out from boxes alone so it can be tested without a screen.
//   target   the part's box on screen ({ top, left, right, bottom }), or null for a card of its own
//   card     { width, height }
//   view     { width, height, top } where top is the bottom edge of the bar fixed over the page
// -> { mode, left, top, side, arrow }
//   mode    'centre' (no part), 'dock' (a phone: the card spans the screen at its bottom edge, or
//           just above or below the part when the part is down there) or 'beside'
//   side    the side of the part the card is on: 'under', 'over', 'right', 'left', or '' for none
//   arrow   how far along the card's edge the pointer sits, in px from the card's left (under and
//           over) or top (right and left)
// The card is always whole on screen, and never over the part whenever there is room beside it.
export const TOUR_GAP = 14;      // between the part and the card, room for the pointer
export const TOUR_EDGE = 12;     // the least room between the card and the screen's edge
export const TOUR_DOCK_MAX = 600; // below this width the card docks
export function placeCard({ target, card, view }) {
  const w = card.width; const h = card.height; const top0 = (view.top || 0) + TOUR_EDGE;
  const clampX = (x) => Math.max(TOUR_EDGE, Math.min(view.width - w - TOUR_EDGE, x));
  const clampY = (y) => Math.max(top0, Math.min(view.height - h - TOUR_EDGE, y));
  if (!target) return { mode: 'centre', left: clampX((view.width - w) / 2), top: clampY((view.height - h) / 2), side: '', arrow: 0 };
  const cx = (target.left + target.right) / 2; const cy = (target.top + target.bottom) / 2;
  const along = (from, size, at) => Math.max(18, Math.min(size - 18, at - from));
  const roomUnder = view.height - TOUR_EDGE - (target.bottom + TOUR_GAP);
  const roomOver = target.top - TOUR_GAP - top0;
  if (view.width < TOUR_DOCK_MAX) {
    const left = TOUR_EDGE; const bottomTop = view.height - h - TOUR_EDGE;
    // At the bottom edge, while the part ends above it.
    if (target.bottom + TOUR_GAP <= bottomTop) return { mode: 'dock', left, top: bottomTop, side: 'under', arrow: along(left, w, cx) };
    if (roomOver >= h) return { mode: 'dock', left, top: target.top - TOUR_GAP - h, side: 'over', arrow: along(left, w, cx) };
    if (roomUnder >= h) return { mode: 'dock', left, top: target.bottom + TOUR_GAP, side: 'under', arrow: along(left, w, cx) };
    // No room on either side of it: the edge that hides less of the part.
    return roomOver > roomUnder ? { mode: 'dock', left, top: top0, side: 'over', arrow: along(left, w, cx) } : { mode: 'dock', left, top: bottomTop, side: 'under', arrow: along(left, w, cx) };
  }
  const x = clampX(cx - w / 2); const y = clampY(cy - h / 2);
  if (roomUnder >= h) return { mode: 'beside', left: x, top: target.bottom + TOUR_GAP, side: 'under', arrow: along(x, w, cx) };
  if (roomOver >= h) return { mode: 'beside', left: x, top: target.top - TOUR_GAP - h, side: 'over', arrow: along(x, w, cx) };
  if (view.width - TOUR_EDGE - (target.right + TOUR_GAP) >= w) return { mode: 'beside', left: target.right + TOUR_GAP, top: y, side: 'right', arrow: along(y, h, cy) };
  if (target.left - TOUR_GAP - TOUR_EDGE >= w) return { mode: 'beside', left: target.left - TOUR_GAP - w, top: y, side: 'left', arrow: along(y, h, cy) };
  return roomOver > roomUnder ? { mode: 'beside', left: x, top: top0, side: 'over', arrow: along(x, w, cx) } : { mode: 'beside', left: x, top: view.height - h - TOUR_EDGE, side: 'under', arrow: along(x, w, cx) };
}

// Whether a part of this height can sit whole on screen with the card beside it. The card's own
// height is not known before it is drawn, so its room is allowed for (TOUR_CARD_ROOM).
export const TOUR_CARD_ROOM = 290;
export const partFits = (height, view) => height <= view.height - (view.top || 0) - TOUR_CARD_ROOM;

// How far the page scrolls so a part sits in the room the card leaves: its top a little under the
// bar, or centred in that room when it is shorter. -> px to scroll down by (negative: up).
export function scrollFor({ target, card, view }) {
  const top0 = (view.top || 0) + TOUR_EDGE + 6;
  const room = view.height - top0 - (card.height + TOUR_EDGE + TOUR_GAP);
  const height = target.bottom - target.top;
  const want = height >= room ? top0 : top0 + (room - height) / 2;
  return Math.round(target.top - want);
}
