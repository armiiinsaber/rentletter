// lib/onboarding/store.js  Whether db/039-pilot-onboarding.sql has run, as the account's own row
// tells it: the row is read whole (select '*'), so before the file its new columns are simply
// not there. Where they are not, the sample listing, the tour and the screening question stay
// hidden and the server says so once.
export const ONBOARDING_MIGRATION = 'db/039-pilot-onboarding.sql';
export const ONBOARDING_COLUMNS = Object.freeze(['tour_seen_at', 'sample_state', 'screening_tool', 'screening_tool_other', 'screening_answered_at']);

let absentLogged = false;
const say = () => { if (!absentLogged) { absentLogged = true; console.warn(`[onboarding] columns not set up (run ${ONBOARDING_MIGRATION}); the sample listing, the tour and the screening question are hidden`); } };

// True when the profile row carries the columns of db/039.
export function onboardingReady(profile) {
  const ready = !!profile && Object.prototype.hasOwnProperty.call(profile, 'sample_state') && Object.prototype.hasOwnProperty.call(profile, 'tour_seen_at');
  if (profile && !ready) say();
  return ready;
}

// A write that named one of the columns, or the sample mark, where the file has not run.
export function onboardingAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  const absent = (error.code === '42703' || error.code === 'PGRST204' || /column|schema cache/i.test(m)) && new RegExp(`(${[...ONBOARDING_COLUMNS, 'is_sample'].join('|')})`).test(m);
  if (absent) say();
  return absent;
}
