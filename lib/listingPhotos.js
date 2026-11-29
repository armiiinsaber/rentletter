// lib/listingPhotos.js  The photos of a listing (db/028-listing-details-photos.sql).
// The rules and the JPEG cleaner at the top are PURE and isomorphic: the form reads the limits and
// the upload route cleans the bytes with them. The store below them takes the service role client
// and is SERVER ONLY; a browser never reads or writes the table or the bucket itself.
//
// A photo is resized and re encoded as JPEG in the browser (components/listings/PhotoGrid.js), which
// drops the EXIF block and the GPS position in it. The server does not trust that: cleanJpeg removes
// every metadata segment from whatever arrives and refuses anything that is not a JPEG of the allowed
// size, so no stored photo carries EXIF, a location, a comment or a thumbnail, whoever sent it.
//
// Each file sits in the public bucket listing-photos at {random uuid}.jpg. The path names neither the
// listing, the address nor the realtor, so it cannot be guessed; the apply page is the only place a
// link to it is given out. The order is listing_photos.position and the lowest is the cover.

export const PHOTOS_BUCKET = 'listing-photos';
export const MAX_PHOTOS = 15;
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024; // what a realtor may pick, before the resize
export const MAX_STORED_BYTES = 4 * 1024 * 1024; // what one upload may carry, after it
export const PHOTO_LONG_EDGE = 2400;
export const PHOTO_JPEG_QUALITY = 0.85;
export const TOO_LARGE_MESSAGE = 'That photo is over 20 MB. Choose a smaller one.';
export const TOO_MANY_MESSAGE = 'A listing holds 15 photos. Remove one to add another.';

// ── the JPEG cleaner ───────────────────────────────────────────────────────────────────────────
// A JPEG is a run of segments, each a marker and a length, up to the scan data. This keeps the ones
// that draw the picture and drops the ones that describe it: APP1 (EXIF, XMP, GPS), APP2 to APP13 and
// APP15 (colour profiles, Photoshop and maker blocks) and COM (comments). APP0 is kept only as the
// plain JFIF header, with no thumbnail, and APP14 only as the 12 byte Adobe colour flag.
//   bytes: Uint8Array -> { ok: true, bytes: Uint8Array, width, height } | { ok: false, reason }
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const startsWith = (b, at, text) => { for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false; return true; };
export function cleanJpeg(input) {
  const b = input instanceof Uint8Array ? input : null;
  if (!b || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return { ok: false, reason: 'not_jpeg' };
  const keep = [b.subarray(0, 2)];
  let at = 2; let width = 0; let height = 0;
  while (at < b.length) {
    if (b[at] !== 0xff) return { ok: false, reason: 'not_jpeg' };
    let marker = b[at + 1];
    while (marker === 0xff && at + 2 < b.length) { at += 1; marker = b[at + 1]; } // fill bytes
    if (marker === undefined) return { ok: false, reason: 'not_jpeg' };
    if (marker === 0xd9) { keep.push(b.subarray(at, at + 2)); at = b.length; break; }
    if (at + 4 > b.length) return { ok: false, reason: 'not_jpeg' };
    const length = (b[at + 2] << 8) | b[at + 3];
    if (length < 2 || at + 2 + length > b.length) return { ok: false, reason: 'not_jpeg' };
    const segment = b.subarray(at, at + 2 + length);
    if (marker === 0xda) { keep.push(b.subarray(at)); at = b.length; break; } // the scan and all after it
    if (SOF.has(marker)) { height = (b[at + 5] << 8) | b[at + 6]; width = (b[at + 7] << 8) | b[at + 8]; keep.push(segment); }
    else if (marker === 0xe0) { if (startsWith(b, at + 4, 'JFIF\0')) keep.push(jfifHeader(segment)); }
    else if (marker === 0xee) { if (length === 14 && startsWith(b, at + 4, 'Adobe')) keep.push(segment); }
    else if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) { /* metadata: dropped */ }
    else keep.push(segment);
    at += 2 + length;
  }
  if (!(width > 0 && height > 0)) return { ok: false, reason: 'not_jpeg' };
  if (Math.max(width, height) > PHOTO_LONG_EDGE) return { ok: false, reason: 'too_wide' };
  const size = keep.reduce((n, part) => n + part.length, 0);
  const out = new Uint8Array(size); let o = 0;
  for (const part of keep) { out.set(part, o); o += part.length; }
  return { ok: true, bytes: out, width, height };
}
// The JFIF header with its thumbnail cut off: 16 bytes of header, thumbnail size 0 by 0.
function jfifHeader(segment) {
  if (segment.length <= 18) return segment;
  const out = new Uint8Array(18); out.set(segment.subarray(0, 18));
  out[2] = 0; out[3] = 16; out[16] = 0; out[17] = 0;
  return out;
}
// Every metadata block a JPEG holds, by name, for the tests: [] means it carries none.
export function jpegMetadata(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(0);
  const found = []; let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1]; if (marker === 0xda || marker === 0xd9) break;
    const length = (b[at + 2] << 8) | b[at + 3];
    if (marker === 0xe1) found.push(startsWith(b, at + 4, 'Exif') ? 'exif' : 'xmp');
    else if (marker === 0xfe) found.push('comment');
    else if (marker === 0xe0 && !startsWith(b, at + 4, 'JFIF\0')) found.push('app0');
    else if (marker === 0xe0 && length > 16) found.push('thumbnail');
    else if (marker >= 0xe2 && marker <= 0xef && !(marker === 0xee && length === 14)) found.push(`app${marker - 0xe0}`);
    at += 2 + length;
  }
  return found;
}

// ── the order ──────────────────────────────────────────────────────────────────────────────────
// The realtor's menu moves, on a list of ids. Each returns a new list; an id not in it changes nothing.
export function movePhoto(ids, id, to) {
  const list = [...(ids || [])]; const from = list.indexOf(id);
  if (from < 0) return list;
  const target = Math.max(0, Math.min(list.length - 1, to));
  list.splice(from, 1); list.splice(target, 0, id);
  return list;
}
export const makeCover = (ids, id) => movePhoto(ids, id, 0);
export const moveUp = (ids, id) => movePhoto(ids, id, (ids || []).indexOf(id) - 1);
export const moveDown = (ids, id) => movePhoto(ids, id, (ids || []).indexOf(id) + 1);

// ── the store (SERVER ONLY) ────────────────────────────────────────────────────────────────────
let absentLogged = false;
// db/028 has not run: PostgREST cannot find the table, Postgres says 42P01, storage has no bucket.
export function photosAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  return error.code === '42P01' || error.code === 'PGRST205' || (/listing_photos/i.test(m) && /(does not exist|could not find|not found)/i.test(m)) || /bucket not found/i.test(m);
}
function noteAbsent(where) {
  if (absentLogged) return;
  absentLogged = true;
  console.warn(`[listing photos] listing_photos is not set up (run db/028-listing-details-photos.sql); photos are off (${where})`);
}
const fail = (where, e) => console.error(`[listing photos] ${where} failed`, JSON.stringify({ message: String((e && e.message) || e || '').slice(0, 400), code: (e && e.code) || null }));
const newPath = () => `${globalThis.crypto.randomUUID()}.jpg`;
const byPlace = (a, b) => (Number(a.position) - Number(b.position)) || (String(a.created_at || '') < String(b.created_at || '') ? -1 : 1);
const publicUrl = (admin, path) => { const r = admin.storage.from(PHOTOS_BUCKET).getPublicUrl(path); return (r && r.data && r.data.publicUrl) || null; };
const shown = (admin, row) => ({ id: row.id, url: publicUrl(admin, row.storage_path), width: row.width || null, height: row.height || null });

async function rowsOf(admin, listingId) {
  const { data, error } = await admin.from('listing_photos').select('id, listing_id, storage_path, position, width, height, created_at').eq('listing_id', String(listingId));
  if (error) return { error };
  return { rows: [...(data || [])].sort(byPlace) };
}

// The photos of one listing in the realtor's order, the cover first. A link, the size, nothing else.
//   -> { available: true, photos: [{ id, url, width, height }] } | { available: false, photos: [] }
export async function listingPhotos(admin, listingId) {
  try {
    if (!admin || !listingId) return { available: false, photos: [] };
    const r = await rowsOf(admin, listingId);
    if (r.error) { if (photosAbsent(r.error)) noteAbsent('read'); else fail('read', r.error); return { available: false, photos: [] }; }
    return { available: true, photos: r.rows.map((row) => shown(admin, row)) };
  } catch (e) { fail('read', e); return { available: false, photos: [] }; }
}

// One more photo, at the end. The caller has checked that the listing is the realtor's own.
//   -> { status, body }: 200 { photo, photos } | 400 | 409 at the limit | 503 before db/028
export async function addListingPhoto(admin, { listing, userId, bytes }) {
  if (!listing || String(listing.profile_id) !== String(userId)) return { status: 403, body: { error: 'Not your listing.' } };
  if (!bytes || !bytes.length) return { status: 400, body: { error: 'No photo arrived. Try again.' } };
  if (bytes.length > MAX_STORED_BYTES) return { status: 413, body: { error: 'That photo is too large to store. Try again.' } };
  const clean = cleanJpeg(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  if (!clean.ok) return { status: 400, body: { error: 'That file is not a photo this page can store. Choose a JPEG, PNG or HEIC photo.' } };
  const before = await rowsOf(admin, listing.id);
  if (before.error) { if (photosAbsent(before.error)) { noteAbsent('upload'); return { status: 503, body: { error: 'Photos are not available yet.', available: false } }; } throw before.error; }
  if (before.rows.length >= MAX_PHOTOS) return { status: 409, body: { error: TOO_MANY_MESSAGE, code: 'limit' } };
  const path = newPath(); const stored = Buffer.from(clean.bytes);
  const up = await admin.storage.from(PHOTOS_BUCKET).upload(path, stored, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  if (up.error) { if (photosAbsent(up.error)) { noteAbsent('upload'); return { status: 503, body: { error: 'Photos are not available yet.', available: false } }; } throw up.error; }
  const position = before.rows.length ? Math.max(...before.rows.map((r) => Number(r.position) || 0)) + 1 : 0;
  const ins = await admin.from('listing_photos').insert({ listing_id: listing.id, profile_id: userId, storage_path: path, position, width: clean.width, height: clean.height, bytes: stored.length }).select('id, listing_id, storage_path, position, width, height, created_at').single();
  if (ins.error || !ins.data) {
    // No row, so no file: nothing is left in the bucket that the table does not know.
    await admin.storage.from(PHOTOS_BUCKET).remove([path]).catch(() => {});
    throw ins.error || new Error('The photo row was not written.');
  }
  return { status: 200, body: { ok: true, photo: shown(admin, ins.data), photos: [...before.rows, ins.data].sort(byPlace).map((row) => shown(admin, row)) } };
}

// One photo removed: the stored file first, then its row. Only a photo of this listing.
export async function removeListingPhoto(admin, { listing, userId, photoId }) {
  if (!listing || String(listing.profile_id) !== String(userId)) return { status: 403, body: { error: 'Not your listing.' } };
  const r = await rowsOf(admin, listing.id);
  if (r.error) { if (photosAbsent(r.error)) return { status: 503, body: { error: 'Photos are not available yet.', available: false } }; throw r.error; }
  const row = r.rows.find((x) => String(x.id) === String(photoId));
  if (!row) return { status: 404, body: { error: 'That photo is not on this listing.' } };
  const rm = await admin.storage.from(PHOTOS_BUCKET).remove([row.storage_path]);
  if (rm.error) throw rm.error;
  const del = await admin.from('listing_photos').delete().eq('id', row.id).eq('listing_id', listing.id);
  if (del.error) throw del.error;
  return { status: 200, body: { ok: true, photos: r.rows.filter((x) => x !== row).map((x) => shown(admin, x)) } };
}

// The new order: every photo of the listing, once each, the cover first. Anything else is refused.
export async function orderListingPhotos(admin, { listing, userId, order }) {
  if (!listing || String(listing.profile_id) !== String(userId)) return { status: 403, body: { error: 'Not your listing.' } };
  const r = await rowsOf(admin, listing.id);
  if (r.error) { if (photosAbsent(r.error)) return { status: 503, body: { error: 'Photos are not available yet.', available: false } }; throw r.error; }
  const ids = Array.isArray(order) ? order.map(String) : [];
  const have = r.rows.map((x) => String(x.id));
  if (ids.length !== have.length || new Set(ids).size !== ids.length || ids.some((id) => !have.includes(id))) return { status: 400, body: { error: 'The order must name every photo of the listing once.' } };
  for (let i = 0; i < ids.length; i++) {
    const row = r.rows.find((x) => String(x.id) === ids[i]);
    if (Number(row.position) === i) continue;
    const up = await admin.from('listing_photos').update({ position: i }).eq('id', row.id).eq('listing_id', listing.id);
    if (up.error) throw up.error;
    row.position = i;
  }
  return { status: 200, body: { ok: true, photos: [...r.rows].sort(byPlace).map((x) => shown(admin, x)) } };
}

// Every stored file of a listing, removed before the listing is deleted (the rows go with it).
// Never throws: a listing still deletes when the bucket is not there.  -> the number removed
export async function purgeListingPhotos(admin, listingId) {
  try {
    const r = await rowsOf(admin, listingId);
    if (r.error) { if (!photosAbsent(r.error)) fail('purge read', r.error); return 0; }
    if (!r.rows.length) return 0;
    const rm = await admin.storage.from(PHOTOS_BUCKET).remove(r.rows.map((x) => x.storage_path));
    if (rm.error) { fail('purge', rm.error); return 0; }
    await admin.from('listing_photos').delete().eq('listing_id', String(listingId));
    return r.rows.length;
  } catch (e) { fail('purge', e); return 0; }
}
