// /api/listings/photo-upload?listingId=...  POST, the body is the bytes of ONE JPEG. A realtor write:
// session and entitlement through lib/realtorRoute.js withRealtor, then the explicit ownership check
// on the listing row (lib/listingStatus.js ownedListing: 404 unknown, 403 not theirs). The browser
// has already resized the photo and re encoded it (components/listings/PhotoGrid.js); the bytes are
// cleaned again here (lib/listingPhotos.js cleanJpeg), so the stored file carries no EXIF and no
// location whoever sent it. One photo a request keeps every request under the host's body limit.
import { withRealtor } from '../../../lib/realtorRoute';
import { ownedListing } from '../../../lib/listingStatus';
import { addListingPhoto, MAX_STORED_BYTES } from '../../../lib/listingPhotos';

export const config = { api: { bodyParser: false } };

// The raw body, stopped as soon as it passes the limit.  -> Buffer | null when it is too large
function readBytes(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0; let over = false;
    req.on('data', (chunk) => { if (over) return; size += chunk.length; if (size > limit) { over = true; parts.length = 0; return; } parts.push(chunk); });
    req.on('end', () => resolve(over ? null : Buffer.concat(parts)));
    req.on('error', reject);
  });
}

export default withRealtor(async ({ user, admin }, req, res) => {
  const listingId = req.query && req.query.listingId;
  if (!listingId) return res.status(400).json({ error: 'listingId is required.' });
  const own = await ownedListing(admin, listingId, user.id);
  if (own === null) return res.status(404).json({ error: 'Not found.' });
  if (!own) return res.status(403).json({ error: 'Not your listing.' });
  // Explicit, beside the helper: the listing row must carry the caller.
  if (String(own.profile_id) !== String(user.id)) return res.status(403).json({ error: 'Not your listing.' });

  const bytes = await readBytes(req, MAX_STORED_BYTES);
  if (!bytes) return res.status(413).json({ error: 'That photo is too large to store. Try again.' });
  const r = await addListingPhoto(admin, { listing: own, userId: user.id, bytes });
  return res.status(r.status).json(r.body);
}, { label: '[listings/photo-upload]' });
