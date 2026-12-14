// lib/onboarding/tour.js  The first run tour of the realtor's dashboard: its steps, in order, and
// which of them a realtor is shown. Pure. components/onboarding/Tour.js draws it.
//
// The tour points at real parts of the screen. With the sample listing there it walks the sample:
// the listing, its ranked applicants, the edit check and the Rentletter check of its strongest
// sample applicant, then New listing. It only ever opens the sample listing and a sample
// applicant, never a real one. With no sample (removed, or an account that never had one) the
// steps that need it are left out: the credits, where the realtor has any, then New listing.
// A step whose part of the screen is not there is skipped, so nothing empty is ever pointed at.
export const TOUR_EVENT = 'rl:tour-replay';          // the menu's Replay tour asks for the tour
export const TOUR_OPEN_EVENT = 'rl:tour-open-sample'; // the tour asks the sample listing's page to open its strongest sample applicant
export const TOUR_STORE = 'rl_tour';                 // this visit's place in the tour, kept across its two pages

export const TOUR_OFFER = Object.freeze({ line: 'New here? A short tour shows where things are.', start: 'Start tour', skip: 'Skip tour' });
export const TOUR_BUTTONS = Object.freeze({ next: 'Next', skip: 'Skip tour', create: 'Create your first listing', close: 'Close tour' });

// page: 'home' is the dashboard's Listings view, 'sample' the sample listing's own page.
// open: the step needs the strongest sample applicant's card open.
// target: the part of the screen it points at; the first one on screen is taken.
export const TOUR_STEPS = Object.freeze([
  Object.freeze({ key: 'listing', page: 'home', sample: true, target: '[data-listing-card][data-sample], [data-listing-row][data-sample]', line: 'This is a sample listing. It works like a real one, and nothing in it is sent.' }),
  Object.freeze({ key: 'ranked', page: 'sample', sample: true, target: '[data-ranked-list]', line: 'Applicants are ranked against the criteria of the listing, best fit first.' }),
  Object.freeze({ key: 'edit', page: 'sample', sample: true, open: true, target: '[data-edit-check]', line: 'A credit report a tenant uploads is checked for signs of editing.' }),
  Object.freeze({ key: 'check', page: 'sample', sample: true, open: true, target: '[data-sample-check] [data-rentletter-party="employer"]', line: 'A Rentletter check phones the employer and the previous landlord for you.' }),
  Object.freeze({ key: 'credits', page: 'home', sample: false, target: '[data-credit-line]', line: 'Each Rentletter check uses 1 credit. Your balance is here.' }),
  Object.freeze({ key: 'create', page: 'home', target: '[data-shell-new], [data-tab-new]', line: 'That is the tour. Start with a listing of your own.', last: true }),
]);

// The steps for this realtor. hasSample: the sample listing is on the dashboard. hasCredits: the
// realtor was granted credits. With the sample, the credits are said on the Rentletter check's
// own step (checkLine below), so the tour stays at five steps.
export function tourPlan({ hasSample = false, hasCredits = false } = {}) {
  return TOUR_STEPS.filter((s) => {
    if (s.sample === true) return hasSample;
    if (s.key === 'credits') return !hasSample && hasCredits;
    return true;
  });
}

// The Rentletter check's line, with the balance when the realtor has credits.
export function checkLine(credits) {
  const base = TOUR_STEPS.find((s) => s.key === 'check').line;
  if (!credits || !credits.ready || !credits.granted) return base;
  const n = Number(credits.balance) || 0;
  return `${base} Each one uses 1 credit, and you have ${n}.`;
}
export const stepLine = (step, credits) => (step.key === 'check' ? checkLine(credits) : step.line);

// The place kept for this visit: { key, sampleId } or null. Anything else in the store is no place.
export function readPlace(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object' || !TOUR_STEPS.some((s) => s.key === v.key)) return null;
    return { key: v.key, sampleId: typeof v.sampleId === 'string' && v.sampleId ? v.sampleId : null };
  } catch (e) { return null; }
}
