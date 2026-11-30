// Listing photos (db/028-listing-details-photos.sql, lib/listingPhotos.js,
// pages/api/listings/photos.js, pages/api/listings/photo-upload.js), on the fake stack:
//   · a stored photo carries no EXIF, no GPS position, no comment and no thumbnail, even when the
//     bytes that arrive do (a client that skipped the browser's resize);
//   · the picture itself is byte for byte what arrived;
//   · not a JPEG, or wider than 2400, is refused and nothing is stored;
//   · not signed in 401, another realtor's listing 403, an unknown one 404, nothing written;
//   · the path is random and names neither the listing, the address nor the realtor;
//   · 15 photos and no more; the order is stored; the first is the cover; a bad order is refused;
//   · removing a photo deletes the stored file and the row; purge deletes every file of a listing;
//   · before db/028 has run: list answers available false, upload 503, and nothing is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from '../helpers/fakeStack.mjs';
import { tables, USER, OTHER } from './fixture.mjs';

const P = await import('../../lib/listingPhotos.js');
const photos = (await import('../../pages/api/listings/photos.js')).default;
const upload = (await import('../../pages/api/listings/photo-upload.js')).default;

// A JPEG as a phone writes it: the JFIF header with a thumbnail, an EXIF block holding a GPS
// position and the camera, an XMP block, a colour profile, a comment, then the picture.
const seg = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
const GPS = 'GPSLatitude 43.6532 N GPSLongitude 79.3832 W';
const PICTURE = Buffer.from('the scan data of the picture, with a stuffed byte \xff\x00 inside', 'latin1');
const jpeg = ({ width = 1600, height = 1200, metadata = true } = {}) => Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, Buffer.concat([Buffer.from('JFIF\0', 'latin1'), Buffer.from([1, 1, 0, 0, 72, 0, 72, metadata ? 1 : 0, metadata ? 1 : 0]), metadata ? Buffer.from([9, 9, 9]) : Buffer.alloc(0)])),
  ...(metadata ? [
    seg(0xe1, Buffer.from(`Exif\0\0II*\0 Make Apple Model iPhone 15 ${GPS} DateTimeOriginal 2026:11:01 10:00:00`, 'latin1')),
    seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>creator Sarah Chen</x:xmpmeta>', 'latin1')),
    seg(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01 Display P3', 'latin1')),
    seg(0xed, Buffer.from('Photoshop 3.0\0 8BIM caption: 210 Carlaw Ave', 'latin1')),
    seg(0xfe, Buffer.from('taken at home', 'latin1')),
  ] : []),
  seg(0xdb, Buffer.alloc(65, 1)),
  seg(0xc0, Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0])),
  seg(0xc4, Buffer.alloc(20, 2)),
  seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), PICTURE, Buffer.from([0xff, 0xd9]),
]);
const bodyReq = (bytes, query) => Object.assign(Readable.from([bytes]), { method: 'POST', query, headers: { 'x-forwarded-for': '203.0.113.10' }, cookies: {}, socket: { remoteAddress: '203.0.113.10' } });

const world = ({ migrated = true } = {}) => { const t = tables(); if (migrated) t.listing_photos = []; return t; };
const open = (t, user = USER) => installFakeStack({ tables: t, user });
const send = async (bytes, listingId = 'L1') => { const res = fakeRes(); await upload(bodyReq(bytes, { listingId }), res); return res; };
const ask = async (body) => { const res = fakeRes(); await photos(fakeReq({ body }), res); return res; };
const stored = (s) => Object.entries(s.db.objects[P.PHOTOS_BUCKET] || {});

test('a stored photo carries no EXIF, no location, no comment and no thumbnail', async () => {
  const source = jpeg();
  assert.deepEqual(P.jpegMetadata(new Uint8Array(source)), ['thumbnail', 'exif', 'xmp', 'app2', 'app13', 'comment'], 'the file that arrives carries all of it');
  assert.ok(source.includes(GPS), 'and the position is in it');
  const s = open(world());
  try {
    const res = await send(source);
    assert.equal(res.code, 200);
    const files = stored(s);
    assert.equal(files.length, 1);
    const [path, file] = files[0];
    assert.deepEqual(P.jpegMetadata(new Uint8Array(file.bytes)), [], 'no metadata block of any kind is stored');
    for (const word of ['Exif', 'GPS', '43.6532', 'iPhone', 'Sarah Chen', 'Carlaw', 'taken at home', 'xmpmeta', 'ICC_PROFILE', 'Photoshop'])
      assert.ok(!file.bytes.includes(word), `the stored bytes do not hold ${word}`);
    assert.equal(file.contentType, 'image/jpeg');
    // The picture is untouched: the tables, the frame and the scan are what arrived.
    assert.ok(file.bytes.includes(PICTURE) && file.bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9])));
    assert.ok(file.bytes.equals(Buffer.from(P.cleanJpeg(new Uint8Array(jpeg({ metadata: false }))).bytes)), 'and it is the same file a photo with no metadata gives');
    // The path is random: a uuid, with nothing of the listing or the realtor in it.
    assert.match(path, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/);
    for (const word of ['L1', 'realtor', 'Carlaw', 'sarah', '210']) assert.ok(!path.toLowerCase().includes(word.toLowerCase()));
    const row = s.db.tables.listing_photos[0];
    assert.deepEqual([row.listing_id, row.profile_id, row.storage_path, row.position, row.width, row.height], ['L1', USER.id, path, 0, 1600, 1200]);
    assert.equal(res.body.photo.url, `https://public.example/${P.PHOTOS_BUCKET}/${path}`);
  } finally { s.restore(); }
});

test('what is not a JPEG of the allowed size is refused and nothing is stored', async () => {
  const s = open(world());
  try {
    for (const [name, bytes] of [['a PNG', Buffer.from('\x89PNG\r\n\x1a\n and the rest', 'latin1')], ['a cut off JPEG', jpeg().subarray(0, 40)], ['a JPEG of 4000 pixels', jpeg({ width: 4000, height: 3000 })], ['nothing', Buffer.alloc(0)]]) {
      const res = await send(bytes);
      assert.equal(res.code, 400, name);
    }
    assert.equal((await send(Buffer.alloc(P.MAX_STORED_BYTES + 1, 1))).code, 413);
    assert.equal(stored(s).length, 0);
    assert.equal(s.db.tables.listing_photos.length, 0);
  } finally { s.restore(); }
});

test('only the realtor who owns the listing adds, orders or removes its photos', async () => {
  let s = open(world(), null);
  try { assert.equal((await send(jpeg())).code, 401); assert.equal((await ask({ listingId: 'L1', action: 'list' })).code, 401); assert.equal(stored(s).length, 0); } finally { s.restore(); }
  const t = world();
  s = open(t);
  try { await send(jpeg()); } finally { s.restore(); }
  const id = t.listing_photos[0].id;
  s = open(t, OTHER);
  try {
    assert.equal((await send(jpeg(), 'L1')).code, 403);
    assert.equal((await ask({ listingId: 'L1', action: 'list' })).code, 403);
    assert.equal((await ask({ listingId: 'L1', action: 'remove', photoId: id })).code, 403);
    assert.equal((await ask({ listingId: 'L1', action: 'order', order: [id] })).code, 403);
    // Their own listing cannot reach a photo of another one.
    assert.equal((await ask({ listingId: 'L9', action: 'remove', photoId: id })).code, 404);
    assert.equal((await send(jpeg(), 'nowhere')).code, 404);
    assert.equal(t.listing_photos.length, 1, 'the row is still there');
    assert.ok(!s.db.storageCalls.some(([op]) => op === 'upload' || op === 'remove'), 'and the bucket was never written or deleted from');
  } finally { s.restore(); }
});

test('fifteen photos, in the order the realtor sets, the first the cover', async () => {
  const t = world(); const s = open(t);
  try {
    for (let i = 0; i < P.MAX_PHOTOS; i++) assert.equal((await send(jpeg({ width: 1000 + i }))).code, 200);
    const over = await send(jpeg());
    assert.equal(over.code, 409); assert.equal(over.body.error, P.TOO_MANY_MESSAGE);
    assert.equal(stored(s).length, 15, 'the sixteenth is not stored');
    assert.deepEqual((await ask({ action: 'probe' })).body, { available: true, feedback: true });
    const listed = (await ask({ listingId: 'L1', action: 'list' })).body;
    assert.equal(listed.available, true);
    assert.deepEqual(listed.photos.map((p) => p.width), Array.from({ length: 15 }, (_, i) => 1000 + i), 'in the order added, and 10 comes after 9');
    const ids = listed.photos.map((p) => p.id);
    // Make cover: the last moves to first place and the rest keep their order.
    const next = P.makeCover(ids, ids[14]);
    const ordered = await ask({ listingId: 'L1', action: 'order', order: next });
    assert.equal(ordered.code, 200);
    assert.deepEqual(ordered.body.photos.map((p) => p.id), next);
    assert.deepEqual((await ask({ listingId: 'L1', action: 'list' })).body.photos.map((p) => p.id), next, 'the order is stored');
    assert.equal((await ask({ listingId: 'L1', action: 'list' })).body.photos[0].width, 1014, 'the cover is the first');
    for (const bad of [next.slice(1), [...next, 'x'], [...next.slice(1), next[1]], null]) assert.equal((await ask({ listingId: 'L1', action: 'order', order: bad })).code, 400);
    // Remove: the file and the row go, the others stay in order.
    const gone = t.listing_photos.find((r) => r.id === next[0]);
    const removed = await ask({ listingId: 'L1', action: 'remove', photoId: next[0] });
    assert.equal(removed.code, 200);
    assert.deepEqual(removed.body.photos.map((p) => p.id), next.slice(1));
    assert.ok(!stored(s).some(([path]) => path === gone.storage_path), 'the stored file is deleted');
    assert.equal(t.listing_photos.length, 14); assert.equal(stored(s).length, 14);
    assert.equal((await send(jpeg())).code, 200, 'and there is room for one more');
    // Purge: every file of the listing, for when the listing is deleted.
    assert.equal(await P.purgeListingPhotos(s.db, 'L1'), 15);
    assert.equal(stored(s).length, 0); assert.equal(t.listing_photos.length, 0);
  } finally { s.restore(); }
});

test('the moves of the photo menu', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(P.makeCover(ids, 'c'), ['c', 'a', 'b', 'd']);
  assert.deepEqual(P.moveUp(ids, 'c'), ['a', 'c', 'b', 'd']);
  assert.deepEqual(P.moveDown(ids, 'c'), ['a', 'b', 'd', 'c']);
  assert.deepEqual(P.moveUp(ids, 'a'), ids); assert.deepEqual(P.moveDown(ids, 'd'), ids);
  assert.deepEqual(P.movePhoto(ids, 'x', 0), ids);
  assert.deepEqual(ids, ['a', 'b', 'c', 'd'], 'the list given is not changed');
});

test('before db/028 has run, photos are off and nothing is written', async () => {
  const t = world({ migrated: false }); const s = open(t);
  try {
    const listed = await ask({ listingId: 'L1', action: 'list' });
    assert.equal(listed.code, 200); assert.deepEqual(listed.body, { available: false, photos: [] });
    assert.deepEqual((await ask({ action: 'probe' })).body, { available: false, feedback: false });
    const res = await send(jpeg());
    assert.equal(res.code, 503); assert.equal(res.body.available, false);
    assert.equal(stored(s).length, 0);
    assert.equal(await P.purgeListingPhotos(s.db, 'L1'), 0);
  } finally { s.restore(); }
});
