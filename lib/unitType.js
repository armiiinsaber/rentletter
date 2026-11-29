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

// Human-readable unit label. Bare number → "N bed"; "4+" → "4+ bed"; "1+den" → "1 bed + den";
// named types + any legacy free text render as-is (never "Loft bed"). Empty → ''.
export function formatUnit(bedrooms) {
  const b = String(bedrooms == null ? '' : bedrooms).trim();
  if (!b) return '';
  if (/^\d+$/.test(b)) return `${b} bed`;
  if (/^\d+\+$/.test(b)) return `${b} bed`;
  if (/^\d+\+den$/.test(b)) return `${b.slice(0, -4)} bed + den`;
  return b;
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
// The bedroom choices of a type, as stored. A room has none: it reads "Private room".
export function bedroomChoices(type) {
  if (APARTMENTS.includes(type)) return ['Studio', '1', '1+den', '2', '2+den', '3', '3+'];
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
export function unitAfterTypeChange(type, { bedrooms = '', bathrooms = '' } = {}) {
  const beds = type === ROOM_TYPE ? ROOM_BEDROOMS : (bedroomChoices(type).includes(bedrooms) ? bedrooms : '');
  return { bedrooms: beds, bathrooms: bathroomChoices(type).includes(bathrooms) ? bathrooms : '' };
}
// What a write may carry for a listing of this type.  -> '' when it may, else the line that says why
export function unitChoiceError(type, { bedrooms, bathrooms } = {}) {
  if (!isPropertyType(type)) return 'Choose a property type from the list.';
  if (bedrooms !== undefined && bedrooms !== null && bedrooms !== '') {
    if (type === ROOM_TYPE ? bedrooms !== ROOM_BEDROOMS : !bedroomChoices(type).includes(String(bedrooms))) return 'Choose the bedrooms for this property type.';
  }
  if (bathrooms !== undefined && bathrooms !== null && bathrooms !== '' && !bathroomChoices(type).includes(String(bathrooms))) return 'Choose the bathrooms for this property type.';
  return '';
}
// The unit in one plain line for a card or the apply page: "1 bed + den", "Private room".
export const unitLine = (listing) => formatUnit(listing && listing.bedrooms);
