// lib/listingForm.js  PURE, isomorphic. The affordability input of a listing, defined once for
// the create and edit form (components/listings/ListingSetupModal.js), the create route
// (lib/realtorWrites.js) and Fit (lib/fitScore.js).
//
// The rent share cap is the one affordability rule. It defaults to 40 for a new listing; the
// database column default was 30 and is 40 once db/029 has run; a null cap reads as 40 everywhere. No income floor exists
// anywhere in the product (docs/fit-v2.md): a fixed income floor is the rent to income cutoff
// the OHRC's rental housing policy calls illegal outside subsidized housing.
export const DEFAULT_RENT_SHARE_CAP = 40;
// A realtor sets the cap from 25 to 50 in steps of 5 (Advanced settings on the listing form).
// Nothing outside that can be chosen, saved (lib/realtorWrites.js) or read by Fit (capOf below).
export const RENT_SHARE_CAP_MIN = 25;
export const RENT_SHARE_CAP_MAX = 50;
export const RENT_SHARE_CAP_STEP = 5;
export const RENT_SHARE_CAP_CHOICES = Object.freeze([25, 30, 35, 40, 45, 50]);
export const isCapChoice = (v) => RENT_SHARE_CAP_CHOICES.includes(Number(v)) && String(v).trim() !== '';
// The cap a stored value reads as: null or zero is 40; under 25 is 25; over 50 is 50.
export const clampCap = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || !(n > 0)) return DEFAULT_RENT_SHARE_CAP;
  return Math.min(RENT_SHARE_CAP_MAX, Math.max(RENT_SHARE_CAP_MIN, n));
};
// One short line under the control, in plain words.
export const capHelper = (pct) => `Rent up to ${clampCap(pct)}% of the applicant\u2019s income counts as affordable. A guideline for the score, not a cutoff.`;
export const capSummary = (pct) => `Rent to income up to ${clampCap(pct)}%`;
export const CAP_ERROR = 'Rent to income is 25 to 50 percent, in steps of 5.';
export const CAP_HELPER = capHelper(DEFAULT_RENT_SHARE_CAP);

export const intOrNull = (v) => { if (v === '' || v === null || v === undefined) return null; const x = parseInt(v, 10); return Number.isNaN(x) ? null : x; };
export const numOrNull = (v) => { if (v === '' || v === null || v === undefined) return null; const x = parseFloat(String(v).replace(/[^0-9.]/g, '')); return Number.isNaN(x) ? null : x; };

// The affordability part of the listing payload: the cap as chosen. Nothing is derived.
export function affordabilityPayload(form) {
  return { pref_rent_to_income_max_pct: intOrNull(form && form.pref_rent_to_income_max_pct) };
}
