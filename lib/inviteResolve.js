// lib/inviteResolve.js  SERVER ONLY (takes the service role client). The invite link's source of
// truth is the listings row found by invite_token: address, rent, the property type, bedrooms, dens,
// bathrooms, the square footage, when it is available, the short description, pets, smoking, parking
// with its details, where it is on the map when its address was picked (db/032, lib/places.js), the photos in the realtor's order (lib/listingPhotos.js), status, and the realtor's name, brokerage and province through the profile. The KV
// record (90 day TTL, pages/api/listings/invite.js) stays for rate limiting and counters; its
// expiry no longer kills the link. A deleted listing (no row) answers rented while the record
// exists, as before; no row and no record is 404.
import { normalizeProvince } from './provinces.js';
import { listingOpen } from './listingState.js';
import { rentFromInvite } from './inviteRent.js';
import { displayLabel } from './listingAddress.js';
import { petsChoice, parkingIncluded, PARKING_DETAILS_MAX } from './unitRules.js';
import { DESCRIPTION_MAX } from './listingForm.js';
import { densCount, hasDens } from './unitType.js';
import { listingPhotos } from './listingPhotos.js';
import { locationOf } from './places.js';

export const LISTING_COLS = 'id, profile_id, name, address, monthly_rent, bedrooms, allows_pets, allows_smoking, parking_included, status, closed_at, pref_guarantor_accepted';
// db/028: read when they are there; before it has run the same row is read without them.
export const DETAIL_COLS = 'property_type, bathrooms, pets_note';
// db/030, and the move in date the availability reads and the lease term (db/012): read when they
// are there. The lease term is one of the terms the apply page's Before you apply step shows
// (lib/prescreen.js).
export const FEEDBACK_COLS = 'dens, available_now, description, parking_details, square_feet, possession_date, lease_term_months';

// db/032: where the listing is, read when the columns are there. Only a listing whose address the
// realtor picked has them filled, and only then does the apply page draw its map.
export const LOCATION_COLS = 'city, province, postal_code, latitude, longitude, place_id';

// The public answer built from the row and its realtor's profile, the shape the apply page reads.
export function inviteFromRow(row, profile) {
  const p = profile || {};
  return {
    realtorName: String(p.full_name || '').slice(0, 120),
    realtorBrokerage: String(p.brokerage || '').slice(0, 200),
    listingName: String(displayLabel(row, 'Listing')).slice(0, 80),
    unit: {
      address: row.address || null,
      monthlyRent: row.monthly_rent != null ? String(row.monthly_rent) : '',
      propertyType: row.property_type || null,
      bedrooms: row.bedrooms || '',
      // db/030. Absent before it has run, and then the apply page shows none of them.
      ...('dens' in row ? {
        dens: hasDens(row.property_type) ? densCount(row.dens) : 0,
        squareFeet: Number.isInteger(row.square_feet) ? row.square_feet : null,
        availableNow: row.available_now === true,
        availableFrom: row.possession_date ? String(row.possession_date).slice(0, 10) : null,
        leaseMonths: Number.isInteger(row.lease_term_months) && row.lease_term_months > 0 ? row.lease_term_months : null,
        description: row.description ? String(row.description).slice(0, DESCRIPTION_MAX * 2) : null,
        parkingDetails: parkingIncluded(row.parking_included) && row.parking_details ? String(row.parking_details).slice(0, PARKING_DETAILS_MAX) : null,
      } : {}),
      bathrooms: row.bathrooms || '',
      // 'yes' or 'restricted'; null while the realtor has chosen neither, and then no pets line shows.
      allowsPets: petsChoice(row.allows_pets) || null,
      petsNote: petsChoice(row.allows_pets) === 'restricted' && row.pets_note ? String(row.pets_note).slice(0, 140) : null,
      allowsSmoking: row.allows_smoking || 'no',
      parkingIncluded: row.parking_included || 'no',
      // db/032. The point on the map and what Open in Maps carries; absent for a listing typed by
      // hand or read before the file has run, and then the apply page draws no map.
      ...(locationOf(row) ? { location: locationOf(row) } : {}),
    },
    province: normalizeProvince(p.province),
    // A guarantor is a listing level setting applied to everyone (lib/parties.js); the apply page
    // offers the invite only when the criteria accept one.
    acceptsGuarantor: row.pref_guarantor_accepted !== false,
    // The apply form asks about paying rent upfront only where the answer can be stored: db/030
    // adds that column and the listing's newer ones in the same file.
    ...('dens' in row ? { asksPrepay: true } : {}),
  };
}

// The row and profile for a token, or null when there is no such listing.
export async function loadInviteListing(admin, token) {
  if (!admin || !/^[a-f0-9]{20}$/.test(String(token || ''))) return null;
  // The state is what listingOpen reads; status rides along for the fallback. Where the state
  // column is absent (before db/002, or after db/999) the same row is read without it.
  const q = (cols) => admin.from('listings').select(cols).eq('invite_token', String(token)).maybeSingle();
  let found = await q(`${LISTING_COLS}, ${DETAIL_COLS}, ${FEEDBACK_COLS}, ${LOCATION_COLS}, state`);
  if (found.error) found = await q(`${LISTING_COLS}, ${DETAIL_COLS}, ${FEEDBACK_COLS}, state`);
  if (found.error) found = await q(`${LISTING_COLS}, ${DETAIL_COLS}, state`);
  if (found.error) found = await q(`${LISTING_COLS}, state`);
  if (found.error) found = await q(LISTING_COLS);
  const row = found.data;
  if (!row) return null;
  let profile = null;
  if (row.profile_id) { const { data: p } = await admin.from('profiles').select('full_name, brokerage, province').eq('id', row.profile_id).maybeSingle(); profile = p || null; }
  return { row, profile };
}

// resolveInvite(admin, token, record) -> { status, body }
//   the row decides: open answers the listing, rented or closed answers rented; no row: the record
//   alone answers rented (a deleted listing), nothing answers 404.
export async function resolveInvite(admin, token, record) {
  const found = await loadInviteListing(admin, token);
  if (found) {
    const { row, profile } = found;
    const pub = inviteFromRow(row, profile);
    if (!listingOpen(row)) return { status: 200, body: { rented: true, realtorName: pub.realtorName || null, listingName: pub.listingName || null } };
    // The photos, the cover first. With none the answer is exactly what it was.
    const { photos } = await listingPhotos(admin, row.id);
    return { status: 200, body: photos.length ? { ...pub, photos } : pub };
  }
  if (record) return { status: 200, body: { rented: true, realtorName: record.realtorName || null, listingName: record.listingName || null } };
  return { status: 404, body: { error: 'This invite link has expired or is invalid. Please contact your realtor for a new link.' } };
}

// The rent an application arrived under: the row first, the KV record only when there is no row.
export async function inviteRent(admin, token, record) {
  const found = admin ? await loadInviteListing(admin, token) : null;
  if (found && found.row) { const n = Number(found.row.monthly_rent); if (Number.isFinite(n) && n > 0) return Math.round(n); }
  return rentFromInvite(record);
}
