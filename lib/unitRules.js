// lib/unitRules.js  PURE. Smoker and pets are unit rules, not a ranking (Compare shows them once
// under a "Unit rules" line with no rank beside them, or not at all when the listing allows both).
//
// Pets on a listing (db/028): 'yes' is pets allowed, 'restricted' is allowed with restrictions, with
// an optional note. 'any', the old column default, reads as allowed. 'no', the choice the form no
// longer has, reads as restricted wherever a row still holds it. Nothing chosen (null) has no pets
// line at all, on the listing and on the apply page, until the realtor picks one.
export const PETS_ALLOWED = 'yes';
export const PETS_RESTRICTED = 'restricted';
export const PETS_NOTE_MAX = 140;
export const PETS_CHOICES = Object.freeze([[PETS_ALLOWED, 'Pets allowed'], [PETS_RESTRICTED, 'Allowed with restrictions']]);
//   -> 'yes' | 'restricted' | '' (not chosen)
export const petsChoice = (v) => (v === 'yes' || v === 'any' ? PETS_ALLOWED : v === 'restricted' || v === 'no' ? PETS_RESTRICTED : '');
export const petsAllowed = (v) => petsChoice(v) === PETS_ALLOWED;
// The line a listing shows: 'Pets allowed', 'Pets allowed with restrictions', or '' when not chosen.
export const petsLabel = (v) => { const c = petsChoice(v); return c === PETS_ALLOWED ? 'Pets allowed' : c === PETS_RESTRICTED ? 'Pets allowed with restrictions' : ''; };
export const smokingAllowed = (v) => v === 'yes';
// rules: { pets: listing.allows_pets, smoking: listing.allows_smoking }
export const unitRulesApply = (rules) => !!rules && !((petsAllowed(rules.pets) || !petsChoice(rules.pets)) && smokingAllowed(rules.smoking));
export const ruleLine = (rules) => [petsChoice(rules && rules.pets) === PETS_RESTRICTED ? 'pets with restrictions' : null, smokingAllowed(rules && rules.smoking) ? null : (rules && rules.smoking === 'outdoor' ? 'smoking outdoors only' : 'no smoking')].filter(Boolean).join(' · ');

// Parking on a listing: listings.parking_included is 'yes' or 'no' (a check from before the
// repository). With 'yes' the realtor may add a short line, listings.parking_details (db/030), 80
// characters at most: "1 underground spot, included". Anything but 'yes' reads as no parking.
export const PARKING_DETAILS_MAX = 80;
export const parkingIncluded = (v) => v === 'yes';
// 'Parking: 1 underground spot, included', 'Parking included', or 'No parking'.
export const parkingLabel = (v, details) => { const d = String(details == null ? '' : details).trim(); return parkingIncluded(v) ? (d ? `Parking: ${d}` : 'Parking included') : 'No parking'; };

// ── Availability ────────────────────────────────────────────────────────────────────────────
// The unit is free now (listings.available_now, db/030), or from a date
// (listings.possession_date, the column the Move in field always wrote, which Form data reads).
// A date that has come reads as now. Neither: nothing is said.
//   AVAILABLE_NOW 'now' | AVAILABLE_DATE 'date' | '' (not chosen), as the form holds the choice
export const AVAILABLE_NOW = 'now';
export const AVAILABLE_DATE = 'date';
export const PAST_DATE_ERROR = 'Choose today or a later date.';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isoDay = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v == null ? '' : v)); return m ? `${m[1]}-${m[2]}-${m[3]}` : ''; };
// Today as YYYY-MM-DD where the listings are: Toronto on the server, the device's own day in a browser.
export function todayIso(now = new Date(), timeZone = null) {
  const d = new Date(now);
  if (!timeZone) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t) => (parts.find((p) => p.type === t) || {}).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export const LISTING_TIME_ZONE = 'America/Toronto';
export const isPastDay = (iso, today) => { const d = isoDay(iso); return !!d && !!today && d < today; };
// The choice a stored listing reads as, for the form.
export const availabilityChoice = (listing) => (listing && listing.available_now === true ? AVAILABLE_NOW : listing && isoDay(listing.possession_date) ? AVAILABLE_DATE : '');
// "Available now", "Available Jan 15" (the year too when the date is a year or more away), or ''.
export function availabilityLabel(listing, today = todayIso()) {
  const l = listing || {};
  if (l.available_now === true) return 'Available now';
  const day = isoDay(l.possession_date);
  if (!day) return '';
  if (day <= today) return 'Available now';
  const [y, m, d] = day.split('-').map(Number);
  const far = Number(day.replace(/-/g, '')) - Number(String(today).replace(/-/g, '')) >= 10000;
  return `Available ${MONTHS[m - 1]} ${d}${far ? `, ${y}` : ''}`;
}
