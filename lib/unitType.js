// lib/unitType.js
// The listing's unit type is stored in the existing `listings.bedrooms` text column so no
// migration is needed: numeric values ('1','2','3','4+') mean bedroom counts, and named
// values ('Studio','Loft','2-storey loft') describe non-standard units (many Toronto lofts
// are two-storey but priced/sized like a 1-bed). formatUnit() renders either cleanly: it only
// appends "bed" to a bare number. Pure, browser + server safe.

export const UNIT_TYPE_OPTIONS = [
  { value: '', label: 'Select…' },
  { value: 'Studio', label: 'Studio' },
  { value: 'Loft', label: 'Loft' },
  { value: '2-storey loft', label: '2-storey loft' },
  { value: '1', label: '1 bed' },
  { value: '2', label: '2 bed' },
  { value: '3', label: '3 bed' },
  { value: '4+', label: '4+ bed' },
];

// Human-readable unit label. Bare number → "N bed"; "4+" → "4+ bed"; named types + any legacy free
// text render as-is (never "Loft bed"). Empty → ''. The dens follow (db/030): "2 bed + den",
// "4 bed + 2 dens", "Studio + den". A bedroom value from before db/030 that carries its den
// ("1+den") reads as one den, so a row the migration has not reached shows the same words.
export function formatUnit(bedrooms, dens) {
  const b = String(bedrooms == null ? '' : bedrooms).trim();
  if (!b) return '';
  const legacy = /^\d+\+den$/.test(b);
  const base = legacy ? b.slice(0, -4) : b;
  const head = /^\d+\+?$/.test(base) ? `${base} bed` : base;
  if (base === ROOM_BEDROOMS) return head;
  const n = Math.max(densCount(dens), legacy ? 1 : 0);
  return n === 0 ? head : n === 1 ? `${head} + den` : `${head} + ${densChipLabel(n)} dens`;
}

// ── Dens (db/030-listing-feedback.sql) ─────────────────────────────────────────────────────────
// listings.dens holds 0, 1, 2 or 3, where 3 reads "3+". Every property type but a room has the
// field; a new listing starts at 0. Null: a listing from before db/030, or a room.
export const DENS_CHOICES = Object.freeze([0, 1, 2, 3]);
export const DENS_DEFAULT = 0;
export const densChipLabel = (n) => (Number(n) >= 3 ? '3+' : String(Number(n) || 0));
// The count a stored value reads as: 0 for null, an empty string or anything that is not 0 to 3.
export const densCount = (v) => { const n = Number(v); return v !== '' && v != null && Number.isInteger(n) && n >= 0 && n <= 3 ? n : 0; };
export const isDensChoice = (v) => v !== '' && v != null && DENS_CHOICES.includes(Number(v));
export const hasDens = (type) => isPropertyType(type) && type !== ROOM_TYPE;
// A bedroom value that carries its den, as the form stored it before db/030: '1+den' -> { bedrooms: '1', dens: 1 }.
export function splitLegacyDen(bedrooms) {
  const b = String(bedrooms == null ? '' : bedrooms).trim();
  return /^\d+\+den$/.test(b) ? { bedrooms: b.slice(0, -4), dens: 1 } : null;
}

// "750 sq ft", "1,200 sq ft". Empty → ''.
export function formatSqft(v) {
  const n = Number(v);
  return v !== '' && v != null && Number.isInteger(n) && n > 0 ? `${n.toLocaleString('en-CA')} sq ft` : '';
}

// ── The property type, and the bedrooms and bathrooms that follow it (db/028) ────────────────────
// listings.property_type holds the slug. A listing from before db/028 has none: it keeps its
// bedrooms as stored and reads through formatUnit as it always did, until the realtor picks a type.
export const PROPERTY_TYPES = Object.freeze([
  ['condo_apartment', 'Condo apartment'], ['condo_townhouse', 'Condo townhouse'], ['detached_house', 'Detached house'],
  ['semi_detached_house', 'Semi detached house'], ['townhouse', 'Townhouse'], ['apartment_in_house', 'Apartment in a house'],
  ['basement_apartment', 'Basement apartment'], ['loft', 'Loft'], ['room', 'Room for rent'],
]);
const APARTMENTS = ['condo_apartment', 'loft', 'apartment_in_house', 'basement_apartment'];
const TOWNHOUSES = ['condo_townhouse', 'townhouse'];
const HOUSES = ['detached_house', 'semi_detached_house'];
export const ROOM_TYPE = 'room';
export const ROOM_BEDROOMS = 'Private room';
export const isPropertyType = (t) => PROPERTY_TYPES.some(([v]) => v === t);
export const propertyTypeLabel = (t) => (PROPERTY_TYPES.find(([v]) => v === t) || [null, ''])[1];
// The bedroom choices of a type, as stored. A room has none: it reads "Private room". An apartment's
// dens are their own field once db/030 has run, so its choices are the plain counts; before that
// (legacy) the two "plus den" choices are still among them, as the form always had them.
const APARTMENT_BEDS = ['Studio', '1', '2', '3', '3+'];
const APARTMENT_BEDS_LEGACY = ['Studio', '1', '1+den', '2', '2+den', '3', '3+'];
export function bedroomChoices(type, { legacy = false } = {}) {
  if (APARTMENTS.includes(type)) return legacy ? APARTMENT_BEDS_LEGACY : APARTMENT_BEDS;
  if (TOWNHOUSES.includes(type)) return ['1', '2', '3', '4', '5+'];
  if (HOUSES.includes(type)) return ['1', '2', '3', '4', '5', '6', '7+'];
  return [];
}
// The bathroom choices of a type, as stored.
export function bathroomChoices(type) {
  if (APARTMENTS.includes(type)) return ['1', '1.5', '2', '2.5', '3+'];
  if (TOWNHOUSES.includes(type) || HOUSES.includes(type)) return ['1', '1.5', '2', '2.5', '3', '3.5', '4+'];
  if (type === ROOM_TYPE) return ['Private', 'Shared'];
  return [];
}
// A choice as a chip shows it: the count alone, "1 + den", "Private bathroom".
export const bedroomChipLabel = (v) => (/\+den$/.test(v) ? `${v.slice(0, -4)} + den` : v);
export const bathroomChipLabel = (v) => (v === 'Private' || v === 'Shared' ? `${v} bathroom` : v);
// "1.5 bath", "4+ bath", "Private bathroom", "Shared bathroom". Empty → ''.
export function formatBaths(bathrooms) {
  const b = String(bathrooms == null ? '' : bathrooms).trim();
  if (!b) return '';
  if (b === 'Private' || b === 'Shared') return `${b} bathroom`;
  return `${b} bath`;
}
// The type changed: a bedroom or bathroom choice the new type also has is kept; one it does not
// have is cleared, so the form asks again. A room takes "Private room" as its bedrooms.
export function unitAfterTypeChange(type, { bedrooms = '', bathrooms = '' } = {}, { legacy = false } = {}) {
  const beds = type === ROOM_TYPE ? ROOM_BEDROOMS : (bedroomChoices(type, { legacy }).includes(bedrooms) ? bedrooms : '');
  return { bedrooms: beds, bathrooms: bathroomChoices(type).includes(bathrooms) ? bathrooms : '' };
}
// What a write may carry for a listing of this type.  -> '' when it may, else the line that says why
export function unitChoiceError(type, { bedrooms, bathrooms } = {}) {
  if (!isPropertyType(type)) return 'Choose a property type from the list.';
  if (bedrooms !== undefined && bedrooms !== null && bedrooms !== '') {
    // The "plus den" values are still taken: a page opened before db/030, or a database it has not reached.
    if (type === ROOM_TYPE ? bedrooms !== ROOM_BEDROOMS : !bedroomChoices(type, { legacy: true }).includes(String(bedrooms))) return 'Choose the bedrooms for this property type.';
  }
  if (bathrooms !== undefined && bathrooms !== null && bathrooms !== '' && !bathroomChoices(type).includes(String(bathrooms))) return 'Choose the bathrooms for this property type.';
  return '';
}
// The unit in one plain line for a card or the apply page: "1 bed + den", "Private room".
export const unitLine = (listing) => formatUnit(listing && listing.bedrooms, listing && listing.dens);
