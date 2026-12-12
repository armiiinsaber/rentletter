// lib/dates.js  PURE, browser and server safe. A date as the listing's own clock reads it.
// A listing's province is its own when its address was picked (listingProvince below), and
// otherwise its realtor's (profiles.province, lib/provinces.js); a landlord report freezes it as
// realtor.province: Ontario reads in America/Toronto, British Columbia in
// America/Vancouver, and anything else in America/Toronto. The zone is always passed to the
// formatter, so a server in UTC, a machine in Berlin and a landlord's browser anywhere print the
// same day for the same moment.
//   listingTimeZone(province)                    -> 'America/Toronto' | 'America/Vancouver'
//   formatListingDate(value, province, options)  -> the date in en-CA with those options, in that
//                                                   zone; '' for nothing or a value that is no date
//   SHORT_DATE  "Sep 1"      LONG_DATE  "September 5, 2026"      ISO_DAY  "2026-09-05" (file names)
//   MEDIUM_DATE "Sep 1, 2026"   WEEK_DATE "Saturday, September 5"   WEEK_SHORT "Sat, Sep 5"
//   SHORT_STAMP "Sep 1, 7:05 p.m."   CLOCK_TIME "7:05 p.m."
//   formatListingTime(value, province, options)  -> the same, for options that carry a time of day
//   listingDayKey(value, province)               -> "2026-09-05", the calendar day in that zone
//   listingYear(province, now)                   -> 2026, the year it is in that zone at that moment
// A realtor's own screens (the dashboard, a listing, the pipeline, the bell) read every date on the
// realtor's province's clock through these, never on the clock of the machine that draws them: the
// server (UTC in production) and the realtor's browser then draw the same words, at any hour.
//   listingProvince(listing, profile)            -> the province a listing's dates read in: its own,
//                                                   from the address the realtor picked (db/032,
//                                                   lib/places.js), and the realtor's when the
//                                                   listing has none, as every listing did before
import { normalizeProvince } from './provinces.js';

// A listing's own province is the two letter code stored with its picked address. One typed by
// hand, or saved before db/032 has run, has none: then it is its realtor's.
export function listingProvince(listing, profile = null) {
  const own = listing && typeof listing.province === 'string' ? listing.province.trim().toUpperCase() : '';
  if (/^[A-Z]{2}$/.test(own)) return own;
  return (profile && profile.province) || null;
}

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

export const MEDIUM_DATE = Object.freeze({ year: 'numeric', month: 'short', day: 'numeric' });
export const WEEK_DATE = Object.freeze({ weekday: 'long', month: 'long', day: 'numeric' });
export const WEEK_SHORT = Object.freeze({ weekday: 'short', month: 'short', day: 'numeric' });
export const SHORT_STAMP = Object.freeze({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const CLOCK_TIME = Object.freeze({ hour: 'numeric', minute: '2-digit' });

// A date with a time of day in it, in the same zone.
export function formatListingTime(value, province, options = SHORT_STAMP) {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-CA', { ...options, timeZone: listingTimeZone(province) });
}
// The calendar day a moment falls on in that zone, year first: two moments are the same day
// there when their keys are equal.
export const listingDayKey = (value, province) => formatListingDate(value, province, ISO_DAY);
// The year it is in that zone (Toronto when the province is not known).
export function listingYear(province = null, now = new Date()) {
  const y = Number(formatListingDate(now, province, { year: 'numeric' }));
  return Number.isInteger(y) ? y : new Date(now).getUTCFullYear();
}
