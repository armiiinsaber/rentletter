// /api/listings/photos  POST { listingId, action, photoId?, order? }. The photos of a listing
// (lib/listingPhotos.js, db/028-listing-details-photos.sql). A realtor route: session and entitlement
// through lib/realtorRoute.js withRealtor, then the explicit ownership check on the listing row
// (lib/listingStatus.js ownedListing: 404 unknown, 403 not theirs).
//   action 'probe'   no listingId: { available, feedback } says whether db/028 has run and whether
//                    db/030 has (the listing form shows its newer fields only then), nothing else
//   action 'covers'  no listingId: { covers: { listingId: url } }, the cover photo of each of the
//                    caller's own listings that has one, for the cards on the Listings view. The
//                    listings are found by profile_id, so nobody else's is ever read
//   action 'list'    the photos in order, the cover first; { available: false } before db/028
//   action 'remove'  one photo: the stored file is deleted, then its row
//   action 'order'   the new order, every photo id once; the first becomes the cover
// A photo is added through /api/listings/photo-upload, which takes the bytes.
import { withRealtor } from '../../../lib/realtorRoute';
import { ownedListing } from '../../../lib/listingStatus';
import { listingPhotos, removeListingPhoto, orderListingPhotos } from '../../../lib/listingPhotos';

const COVER_LISTINGS = 80;

export default withRealtor(async ({ user, admin }, req, res) => {
  const { listingId, action, photoId, order } = req.body || {};
  // Whether photos are on at all (db/028 has run), for a listing that is not saved yet. A read of
  // the caller's own rows; nothing is written.
  if (action === 'probe') {
    const { error } = await admin.from('listing_photos').select('id').eq('profile_id', user.id).limit(1);
    // db/030: its columns are on listings or they are not. A read of one of them, the caller's own rows.
    const feedback = error ? { error } : await admin.from('listings').select('dens').eq('profile_id', user.id).limit(1);
    return res.status(200).json({ available: !error, feedback: !error && !feedback.error });
  }
  // The cover of each of the caller's own listings, the newest COVER_LISTINGS of them. A read.
  if (action === 'covers') {
    const { data: mine, error } = await admin.from('listings').select('id, created_at').eq('profile_id', user.id).order('created_at', { ascending: false }).limit(COVER_LISTINGS);
    if (error) return res.status(200).json({ covers: {} });
    const covers = {};
    await Promise.all((mine || []).map(async (l) => { const r = await listingPhotos(admin, l.id); if (r.available && r.photos.length && r.photos[0].url) covers[l.id] = r.photos[0].url; }));
    return res.status(200).json({ covers });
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
