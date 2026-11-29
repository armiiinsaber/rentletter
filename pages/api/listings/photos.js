// /api/listings/photos  POST { listingId, action, photoId?, order? }. The photos of a listing
// (lib/listingPhotos.js, db/028-listing-details-photos.sql). A realtor route: session and entitlement
// through lib/realtorRoute.js withRealtor, then the explicit ownership check on the listing row
// (lib/listingStatus.js ownedListing: 404 unknown, 403 not theirs).
//   action 'probe'   no listingId: { available } says whether db/028 has run, nothing else
//   action 'list'    the photos in order, the cover first; { available: false } before db/028
//   action 'remove'  one photo: the stored file is deleted, then its row
//   action 'order'   the new order, every photo id once; the first becomes the cover
// A photo is added through /api/listings/photo-upload, which takes the bytes.
import { withRealtor } from '../../../lib/realtorRoute';
import { ownedListing } from '../../../lib/listingStatus';
import { listingPhotos, removeListingPhoto, orderListingPhotos } from '../../../lib/listingPhotos';

export default withRealtor(async ({ user, admin }, req, res) => {
  const { listingId, action, photoId, order } = req.body || {};
  // Whether photos are on at all (db/028 has run), for a listing that is not saved yet. A read of
  // the caller's own rows; nothing is written.
  if (action === 'probe') {
    const { error } = await admin.from('listing_photos').select('id').eq('profile_id', user.id).limit(1);
    return res.status(200).json({ available: !error });
  }
  if (!listingId) return res.status(400).json({ error: 'listingId is required.' });
  const own = await ownedListing(admin, listingId, user.id);
  if (own === null) return res.status(404).json({ error: 'Not found.' });
  if (!own) return res.status(403).json({ error: 'Not your listing.' });
  // Explicit, beside the helper: the listing row must carry the caller.
  if (String(own.profile_id) !== String(user.id)) return res.status(403).json({ error: 'Not your listing.' });

  if (action === 'list') return res.status(200).json(await listingPhotos(admin, own.id));
  if (action === 'remove') { const r = await removeListingPhoto(admin, { listing: own, userId: user.id, photoId }); return res.status(r.status).json(r.body); }
  if (action === 'order') { const r = await orderListingPhotos(admin, { listing: own, userId: user.id, order }); return res.status(r.status).json(r.body); }
  return res.status(400).json({ error: 'Unknown action.' });
}, { label: '[listings/photos]' });
