// lib/dates.js  PURE, browser and server safe. A date as the listing's own clock reads it.
// A listing's province is its realtor's (profiles.province, lib/provinces.js), the one a landlord
// report freezes as realtor.province: Ontario reads in America/Toronto, British Columbia in
// America/Vancouver, and anything else in America/Toronto. The zone is always passed to the
// formatter, so a server in UTC, a machine in Berlin and a landlord's browser anywhere print the
// same day for the same moment.
//   listingTimeZone(province)                    -> 'America/Toronto' | 'America/Vancouver'
//   formatListingDate(value, province, options)  -> the date in en-CA with those options, in that
//                                                   zone; '' for nothing or a value that is no date
//   SHORT_DATE  "Sep 1"      LONG_DATE  "September 5, 2026"      ISO_DAY  "2026-09-05" (file names)
import { normalizeProvince } from './provinces.js';

const ZONES = Object.freeze({ ON: 'America/Toronto', BC: 'America/Vancouver' });

export const listingTimeZone = (province) => ZONES[normalizeProvince(province)] || ZONES.ON;

export const SHORT_DATE = Object.freeze({ month: 'short', day: 'numeric' });
export const LONG_DATE = Object.freeze({ year: 'numeric', month: 'long', day: 'numeric' });
export const ISO_DAY = Object.freeze({ year: 'numeric', month: '2-digit', day: '2-digit' }); // en-CA writes it year first

export function formatListingDate(value, province, options = SHORT_DATE) {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { ...options, timeZone: listingTimeZone(province) });
}
