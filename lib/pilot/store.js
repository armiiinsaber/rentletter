// lib/pilot/store.js  Whether db/039-pilot-onboarding.sql has run, told from the error a read or
// a write of its tables gives back. Where it has not, pilot links stay hidden and the server
// says so once (as lib/verification/store.js does for its own tables).
export const PILOT_MIGRATION = 'db/039-pilot-onboarding.sql';
const NAMES = /(pilot_links|pilot_signups|redeem_pilot_link|pilot_link_id)/;

let absentLogged = false;
export function pilotAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  const absent = error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883' || error.code === 'PGRST202'
    || (NAMES.test(m) && /(does not exist|could not find|not found|schema cache)/i.test(m));
  if (absent && !absentLogged) { absentLogged = true; console.warn(`[pilot] tables not set up (run ${PILOT_MIGRATION}); pilot links are hidden`); }
  return absent;
}
