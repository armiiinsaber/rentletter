// lib/places.js  PURE, browser and server safe. Where a listing is: what a Google Places result
// becomes in our own fields, what the server accepts of it, and the links made from it.
// (db/032-listing-location.sql; components/maps; lib/realtorWrites.js; lib/inviteResolve.js.)
//
// A listing keeps its street line in `address`, as it always did (lib/listingAddress.js), and its
// unit in `unit`. A realtor who picks a suggestion also stores, in columns of their own:
//   city, province (the two letter code), postal_code, latitude, longitude, place_id
// A listing typed by hand has none of them, and then it has no map. They are written together or
// not at all: the browser sends them as one `location` object, and the server checks it here.
//
//   GOOGLE_MAPS_KEY, GOOGLE_MAP_ID   the two public settings (NEXT_PUBLIC_GOOGLE_MAPS_KEY,
//                                    NEXT_PUBLIC_GOOGLE_MAP_ID), '' when not set
//   MAPS_ON                          both are set. With either missing the address is a plain
//                                    text field and no map is drawn
//   parsePlace(place)       -> { address, location } | null   a Places result as our fields
//   cleanLocation(raw)      -> { value: location | null } | { error }   what the server stores
//   locationOf(row)         -> location | null   the stored location of a listing row
//   mapsLink(where, apple)  -> the address in the phone's maps app
//   LOCATION_FIELDS, CLEARED_LOCATION

// Written out in full: Next puts a public setting into the browser's code only where its whole
// name is read like this.
export const GOOGLE_MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';
export const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || '';
// Both or neither: with either one missing the address is a plain text field and no map is drawn.
export const MAPS_ON = !!GOOGLE_MAPS_KEY && !!GOOGLE_MAP_ID;

export const LOCATION_FIELDS = Object.freeze(['city', 'province', 'postal_code', 'latitude', 'longitude', 'place_id']);
export const CLEARED_LOCATION = Object.freeze(Object.fromEntries(LOCATION_FIELDS.map((k) => [k, null])));
// Every province and territory: an address anywhere in Canada can be picked.
export const CANADA_PROVINCES = Object.freeze(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);

export const CITY_MAX = 120;
export const PLACE_ID_MAX = 300;
export const LOCATION_ERROR = 'That location could not be saved. Pick the address again, or type it.';

const text = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const finite = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
// Seven decimals is about a centimetre: nothing a map shows is lost, and the stored number is short.
const round7 = (n) => Math.round(n * 1e7) / 1e7;
export const validLatitude = (v) => { const n = finite(v); return Number.isFinite(n) && n >= -90 && n <= 90; };
export const validLongitude = (v) => { const n = finite(v); return Number.isFinite(n) && n >= -180 && n <= 180; };

// A Canadian postal code as it is written, "M5J 0B5"; null for anything else.
export function cleanPostalCode(raw) {
  const s = text(raw).toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : null;
}
export const cleanProvinceCode = (raw) => { const s = text(raw).toUpperCase(); return CANADA_PROVINCES.includes(s) ? s : null; };

// ── A Places result ──
// The part of an address of one of these types. A result from the Maps JavaScript API names a part
// longText and shortText; the web service and older results name it long_name and short_name.
function part(parts, type, short = false) {
  const hit = (parts || []).find((c) => c && Array.isArray(c.types) && c.types.includes(type));
  if (!hit) return '';
  return text(short ? (hit.shortText ?? hit.short_name ?? hit.longText ?? hit.long_name) : (hit.longText ?? hit.long_name ?? hit.shortText ?? hit.short_name));
}
// Where it is: a LatLng (lat() and lng()), { lat, lng } or { latitude, longitude }.
function coordinates(at) {
  if (!at) return null;
  const lat = typeof at.lat === 'function' ? at.lat() : at.lat ?? at.latitude;
  const lng = typeof at.lng === 'function' ? at.lng() : at.lng ?? at.longitude;
  return validLatitude(lat) && validLongitude(lng) && typeof lat === 'number' && typeof lng === 'number' ? { latitude: round7(lat), longitude: round7(lng) } : null;
}

// What a picked place fills in. address: the street line the Address field takes ("88 Bay Street").
// location: the six stored fields, or null when the result is outside Canada or carries no point on
// the map, and then the listing is saved as typed. null when there is no street line to fill in.
export function parsePlace(place) {
  if (!place || typeof place !== 'object') return null;
  const parts = place.addressComponents || place.address_components || [];
  const number = part(parts, 'street_number');
  const route = part(parts, 'route');
  const formatted = text(place.formattedAddress ?? place.formatted_address);
  // Number and street; a result with no street parts gives the first part of its one line address.
  const street = [number, route].filter(Boolean).join(' ') || (route ? route : text(formatted.split(',')[0]));
  if (!street) return null;
  const country = part(parts, 'country', true).toUpperCase();
  const at = coordinates(place.location ?? (place.geometry && place.geometry.location));
  if (!at || (country && country !== 'CA')) return { address: street, location: null };
  const city = part(parts, 'locality') || part(parts, 'postal_town') || part(parts, 'sublocality_level_1') || part(parts, 'sublocality') || part(parts, 'administrative_area_level_3') || part(parts, 'administrative_area_level_2');
  const id = text(place.id ?? place.place_id ?? place.placeId);
  return {
    address: street,
    location: {
      city: city ? city.slice(0, CITY_MAX) : null,
      province: cleanProvinceCode(part(parts, 'administrative_area_level_1', true)),
      postal_code: cleanPostalCode(part(parts, 'postal_code')),
      latitude: at.latitude,
      longitude: at.longitude,
      place_id: /^[A-Za-z0-9_-]+$/.test(id) && id.length <= PLACE_ID_MAX ? id : null,
    },
  };
}

// ── What the server stores ──
// Nothing (null, undefined, '') clears the location. Otherwise the point is required and must be a
// real one; a city, province, postal code or place id that is not what it should be is dropped,
// never stored as sent.   -> { value: location | null } | { error }
export function cleanLocation(raw) {
  if (raw == null || raw === '') return { value: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: LOCATION_ERROR };
  if (typeof raw.latitude !== 'number' || typeof raw.longitude !== 'number' || !validLatitude(raw.latitude) || !validLongitude(raw.longitude)) return { error: LOCATION_ERROR };
  const city = text(raw.city);
  const id = text(raw.place_id);
  return {
    value: {
      city: city ? city.slice(0, CITY_MAX) : null,
      province: cleanProvinceCode(raw.province),
      postal_code: cleanPostalCode(raw.postal_code),
      latitude: round7(raw.latitude),
      longitude: round7(raw.longitude),
      place_id: /^[A-Za-z0-9_-]+$/.test(id) && id.length <= PLACE_ID_MAX ? id : null,
    },
  };
}

// The location a listing row holds, or null: a row from before db/032, one typed by hand, or one
// whose point is not a point. A number column may arrive as text.
export function locationOf(row) {
  if (!row || row.latitude == null || row.longitude == null || row.latitude === '' || row.longitude === '') return null;
  const latitude = finite(row.latitude); const longitude = finite(row.longitude);
  if (!validLatitude(latitude) || !validLongitude(longitude)) return null;
  return { city: row.city || null, province: cleanProvinceCode(row.province), postal_code: row.postal_code || null, latitude, longitude, place_id: row.place_id || null };
}

// The address on one line for a maps app: street, city, province and postal code.
export function addressLine(address, location) {
  const l = location || {};
  const tail = [l.city, [l.province, l.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [text(address), tail].filter(Boolean).join(', ');
}

// Open in Maps. apple: an iPhone, an iPad or a Mac, where the link opens Apple Maps; everywhere
// else Google Maps, which an Android phone opens in its app. Both carry the address and the point.
export function mapsLink({ address = '', location = null } = {}, apple = false) {
  const line = addressLine(address, location);
  const at = location && validLatitude(location.latitude) && validLongitude(location.longitude) ? `${location.latitude},${location.longitude}` : '';
  if (apple) return `https://maps.apple.com/?${[line ? `q=${encodeURIComponent(line)}` : '', at ? `ll=${at}` : ''].filter(Boolean).join('&')}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(line || at)}${location && location.place_id ? `&query_place_id=${encodeURIComponent(location.place_id)}` : ''}`;
}
