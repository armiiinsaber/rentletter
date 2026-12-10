// Where a listing is (lib/places.js, lib/dates.js listingProvince, lib/realtorWrites.js locationWrite,
// lib/inviteResolve.js, db/032-listing-location.sql):
//   a Places result becomes our fields: the street line for the Address field, and the city, the
//   province code, the postal code, the point and the place id, from the Maps JavaScript API's shape
//   and from the web service's; a place outside Canada, or one with no point, fills the street line
//   and nothing else; nothing usable is null;
//   the server stores a location whole or not at all: a point that is not on the map is refused, a
//   city, province, postal code or place id that is not what it should be is dropped;
//   a write stores a picked location, clears it when the address is typed over (a page from before
//   this change included), never writes a column a listing from before db/032 lacks, and a write
//   that meets a database without the columns goes through without them, in one retry;
//   the apply page's answer carries the location only when the row holds a point;
//   a listing's dates read in its own province, and its realtor's when it has none;
//   Open in Maps is Apple Maps on Apple devices and Google Maps elsewhere, with the address and the point;
//   the vendor is named in components/maps alone, the key is read in lib/places.js alone and written
//   in no file, and without the key the Address field is the plain field and the map draws nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { fakeSupabase } from './helpers/fakeSupabase.mjs';

const P = await import('../lib/places.js');
const D = await import('../lib/dates.js');
const W = await import('../lib/realtorWrites.js');
const I = await import('../lib/inviteResolve.js');
const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const ROOT = new URL('../', import.meta.url).pathname;
const src = (p) => readFileSync(`${ROOT}${p}`, 'utf8');

// As the Maps JavaScript API hands a place over: longText and shortText, a LatLng with lat() and lng().
const latLng = (lat, lng) => ({ lat: () => lat, lng: () => lng });
const BAY = {
  id: 'ChIJpTvG15DL1IkRd8S0KlBVNTI', formattedAddress: '88 Bay St, Toronto, ON M5J 0B5, Canada', location: latLng(43.64261234567, -79.37761234567),
  addressComponents: [
    { longText: '88', shortText: '88', types: ['street_number'] },
    { longText: 'Bay Street', shortText: 'Bay St', types: ['route'] },
    { longText: 'Old Toronto', shortText: 'Old Toronto', types: ['sublocality_level_1', 'sublocality', 'political'] },
    { longText: 'Toronto', shortText: 'Toronto', types: ['locality', 'political'] },
    { longText: 'Ontario', shortText: 'ON', types: ['administrative_area_level_1', 'political'] },
    { longText: 'Canada', shortText: 'CA', types: ['country', 'political'] },
    { longText: 'M5J 0B5', shortText: 'M5J 0B5', types: ['postal_code'] },
  ],
};
const BAY_LOCATION = { city: 'Toronto', province: 'ON', postal_code: 'M5J 0B5', latitude: 43.6426123, longitude: -79.3776123, place_id: 'ChIJpTvG15DL1IkRd8S0KlBVNTI' };

test('a Places result becomes our fields: the street line, city, province code, postal code, point and place id', () => {
  assert.deepEqual(P.parsePlace(BAY), { address: '88 Bay Street', location: BAY_LOCATION });
  assert.deepEqual(Object.keys(P.parsePlace(BAY).location), [...P.LOCATION_FIELDS], 'exactly the six stored fields, in their order');
  // The web service's shape: long_name and short_name, the point as latitude and longitude.
  const rest = { place_id: 'ChIJ_rest-885', formatted_address: '885 W Georgia St, Vancouver, BC V6C 3E8, Canada', location: { latitude: 49.2849, longitude: -123.1175 },
    address_components: [{ long_name: '885', short_name: '885', types: ['street_number'] }, { long_name: 'West Georgia Street', short_name: 'W Georgia St', types: ['route'] }, { long_name: 'Vancouver', short_name: 'Vancouver', types: ['locality'] }, { long_name: 'British Columbia', short_name: 'BC', types: ['administrative_area_level_1'] }, { long_name: 'Canada', short_name: 'CA', types: ['country'] }, { long_name: 'v6c3e8', short_name: 'v6c3e8', types: ['postal_code'] }] };
  assert.deepEqual(P.parsePlace(rest), { address: '885 West Georgia Street', location: { city: 'Vancouver', province: 'BC', postal_code: 'V6C 3E8', latitude: 49.2849, longitude: -123.1175, place_id: 'ChIJ_rest-885' } });
  // An older result keeps its point under geometry, as plain numbers.
  assert.deepEqual(P.parsePlace({ ...rest, location: undefined, geometry: { location: { lat: 49.2849, lng: -123.1175 } } }).location.latitude, 49.2849);
});

test('the city is the locality, then what a place without one calls it; a part that is missing is null', () => {
  const parts = (...keep) => BAY.addressComponents.filter((c) => keep.some((t) => c.types.includes(t)));
  const place = (components) => ({ ...BAY, addressComponents: components });
  assert.equal(P.parsePlace(place(parts('street_number', 'route', 'sublocality_level_1', 'administrative_area_level_1', 'country'))).location.city, 'Old Toronto', 'no locality: the sublocality');
  const bare = P.parsePlace(place(parts('street_number', 'route')));
  assert.deepEqual(bare, { address: '88 Bay Street', location: { ...BAY_LOCATION, city: null, province: null, postal_code: null } }, 'no city, province or postal code: each is null, the point stays');
  assert.equal(P.parsePlace(place([...parts('street_number', 'route'), { longText: 'Yukon', shortText: 'YT', types: ['administrative_area_level_1'] }])).location.province, 'YT', 'any province or territory');
  assert.equal(P.parsePlace(place([...parts('street_number', 'route'), { longText: 'Somewhere', shortText: 'ZZ', types: ['administrative_area_level_1'] }])).location.province, null, 'a code that is no province is dropped');
  assert.equal(P.parsePlace({ ...BAY, id: 'not an id!' }).location.place_id, null, 'a place id with other characters is dropped');
  assert.equal(P.parsePlace({ ...BAY, addressComponents: BAY.addressComponents.map((c) => (c.types.includes('locality') ? { ...c, longText: 'x'.repeat(200) } : c)) }).location.city.length, P.CITY_MAX);
});

test('a place outside Canada, or with no point, fills the street line alone; nothing usable is null', () => {
  const usa = { ...BAY, addressComponents: BAY.addressComponents.map((c) => (c.types.includes('country') ? { longText: 'United States', shortText: 'US', types: ['country'] } : c)) };
  assert.deepEqual(P.parsePlace(usa), { address: '88 Bay Street', location: null }, 'outside Canada: no location');
  assert.deepEqual(P.parsePlace({ ...BAY, location: null }), { address: '88 Bay Street', location: null }, 'no point: no location');
  for (const at of [latLng(91, 0), latLng(0, 181), latLng(NaN, 0), { latitude: '43.6', longitude: '-79.3' }, {}]) assert.equal(P.parsePlace({ ...BAY, location: at }).location, null, `a point that is no point (${JSON.stringify(at)})`);
  // No street parts: the first part of the one line address.
  assert.equal(P.parsePlace({ ...BAY, addressComponents: BAY.addressComponents.filter((c) => !c.types.includes('street_number') && !c.types.includes('route')) }).address, '88 Bay St');
  assert.equal(P.parsePlace({ ...BAY, addressComponents: BAY.addressComponents.filter((c) => !c.types.includes('street_number')) }).address, 'Bay Street', 'a street with no number');
  for (const nothing of [null, undefined, '', 'x', 7, {}, { addressComponents: [] }]) assert.equal(P.parsePlace(nothing), null, `nothing to fill in from ${JSON.stringify(nothing)}`);
});

test('the server stores a location whole or not at all', () => {
  for (const nothing of [null, undefined, '']) assert.deepEqual(P.cleanLocation(nothing), { value: null }, 'nothing clears it');
  assert.deepEqual(P.cleanLocation(BAY_LOCATION), { value: BAY_LOCATION });
  assert.deepEqual(P.cleanLocation({ latitude: 43.5, longitude: -79.5 }), { value: { city: null, province: null, postal_code: null, latitude: 43.5, longitude: -79.5, place_id: null } }, 'the point alone is enough');
  for (const bad of [{ ...BAY_LOCATION, latitude: 90.01 }, { ...BAY_LOCATION, latitude: -90.01 }, { ...BAY_LOCATION, longitude: 180.01 }, { ...BAY_LOCATION, longitude: -180.01 }, { ...BAY_LOCATION, latitude: '43.64' }, { ...BAY_LOCATION, longitude: null }, { city: 'Toronto' }, 'Toronto', 43.6, [43.6, -79.3], { ...BAY_LOCATION, latitude: NaN }]) {
    assert.deepEqual(P.cleanLocation(bad), { error: P.LOCATION_ERROR }, `refused: ${JSON.stringify(bad)}`);
  }
  for (const [lat, lng] of [[90, 180], [-90, -180], [0, 0]]) assert.equal(P.cleanLocation({ latitude: lat, longitude: lng }).value.latitude, lat, 'the ends of the range are on the map');
  const loose = P.cleanLocation({ latitude: 43.123456789, longitude: -79.987654321, city: '  North   York ', province: 'on', postal_code: 'm2n-5w9', place_id: ' ChIJ_ok-1 ', extra: 'dropped', profile_id: 'someone' }).value;
  assert.deepEqual(loose, { city: 'North York', province: 'ON', postal_code: 'M2N 5W9', latitude: 43.1234568, longitude: -79.9876543, place_id: 'ChIJ_ok-1' }, 'tidied, rounded to seven places, and nothing else kept');
  const dropped = P.cleanLocation({ latitude: 1, longitude: 2, city: '', province: 'Ontario', postal_code: '90210', place_id: '<script>' }).value;
  assert.deepEqual([dropped.city, dropped.province, dropped.postal_code, dropped.place_id], [null, null, null, null], 'what is not a city, a province code, a postal code or a place id is dropped');
  assert.equal(P.cleanLocation({ latitude: 1, longitude: 2, place_id: 'a'.repeat(P.PLACE_ID_MAX + 1) }).value.place_id, null);
  assert.equal(P.cleanPostalCode('k1a0b1'), 'K1A 0B1'); assert.equal(P.cleanPostalCode('K1A 0B'), null); assert.equal(P.cleanPostalCode(null), null);
  assert.deepEqual([...P.CANADA_PROVINCES].sort(), ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);
});

test('the location a row holds: a point, or nothing', () => {
  assert.deepEqual(P.locationOf({ id: 'L1', address: '88 Bay Street', ...BAY_LOCATION }), BAY_LOCATION);
  assert.deepEqual(P.locationOf({ latitude: '43.5', longitude: '-79.5', city: null, province: null, postal_code: null, place_id: null }), { city: null, province: null, postal_code: null, latitude: 43.5, longitude: -79.5, place_id: null }, 'a number that arrives as text');
  for (const row of [null, {}, { address: '1 Typed Road' }, { ...P.CLEARED_LOCATION }, { latitude: 43.5, longitude: null }, { latitude: '', longitude: '' }, { latitude: 95, longitude: 0 }, { latitude: 'north', longitude: 'west' }]) assert.equal(P.locationOf(row), null, `no map for ${JSON.stringify(row)}`);
  assert.deepEqual(P.CLEARED_LOCATION, { city: null, province: null, postal_code: null, latitude: null, longitude: null, place_id: null });
});

test('a write stores a picked location, clears a point that no longer belongs, and never writes a column a listing lacks', () => {
  const held = { id: 'L1', address: '88 Bay Street', ...BAY_LOCATION };
  const typed = { id: 'L2', address: '1 Typed Road', ...P.CLEARED_LOCATION };
  const before032 = { id: 'L3', address: '9 Old Street' };
  assert.deepEqual(W.locationWrite({ address: '88 Bay Street', location: BAY_LOCATION }, null), { values: BAY_LOCATION }, 'a new listing with a picked address');
  assert.deepEqual(W.locationWrite({ address: '1 Typed Road' }, null), { values: {} }, 'a new listing typed by hand writes no location column');
  assert.deepEqual(W.locationWrite({ address: '1 Typed Road', location: null }, null), { values: {} });
  assert.deepEqual(W.locationWrite({ location: { ...BAY_LOCATION, latitude: 300 } }, held), { error: P.LOCATION_ERROR }, 'a bad point is refused');
  assert.deepEqual(W.locationWrite({ location: null }, held), { values: P.CLEARED_LOCATION }, 'typed over: cleared');
  assert.deepEqual(W.locationWrite({ address: '2 Other Street' }, held, true), { values: P.CLEARED_LOCATION }, 'an address that changes with no location beside it drops the old point');
  assert.deepEqual(W.locationWrite({ monthly_rent: 2500 }, held, false), { values: {} }, 'an edit that leaves the address alone leaves the location alone');
  assert.deepEqual(W.locationWrite({ location: null }, typed), { values: {} }, 'nothing to clear on a listing typed by hand');
  assert.deepEqual(W.locationWrite({ address: '10 New Street', location: null }, before032, true), { values: {} }, 'a listing from before db/032 is never written a column it lacks');
  for (const c of P.LOCATION_FIELDS) { assert.ok(W.OPTIONAL_LISTING_FIELDS.includes(c), `${c} is retried without before db/032`); assert.ok(!W.LISTING_FIELDS.includes(c), `${c} is never a field a body may name`); }
  assert.ok(!W.LISTING_FIELDS.includes('location'));
  // One missing location column takes the six with it, and leaves every other optional column.
  const row = { address: 'x', unit: '4B', dens: 1, ...BAY_LOCATION };
  assert.deepEqual(W.withoutOptional(row, { code: 'PGRST204', message: "Could not find the 'city' column of 'listings' in the schema cache" }), { address: 'x', unit: '4B', dens: 1 });
  assert.deepEqual(W.withoutOptional(row, { code: 'PGRST204', message: "Could not find the 'dens' column of 'listings' in the schema cache" }), { address: 'x', unit: '4B', ...BAY_LOCATION }, 'another missing column leaves the location');
});

// The routes' own functions over a database that has, or has not, run db/032.
const db = (rows, absent = []) => {
  const tables = { listings: rows, profiles: [{ id: 'me', full_name: 'Sarah Chen', province: 'ON' }], events: [], listing_applicants: [] };
  const admin = fakeSupabase(tables, { absentColumns: absent }); admin.tables = tables; return admin;
};
const deps = (admin) => ({ admin, userId: 'me', profile: { id: 'me', province: 'ON' }, invalidate: () => {}, now: new Date('2026-12-10T15:00:00Z') });
const NEW = { address: '88 Bay Street', monthly_rent: 2600, bedrooms: '2', allows_pets: 'yes', allows_smoking: 'no', parking_included: 'no', landlord_name: 'Pat Owner', landlord_email: 'pat@example.com' };

test('creating and editing a listing: the location is stored, replaced, cleared, and never set column by column', async () => {
  const admin = db([]);
  let r = await W.createListing(deps(admin), { ...NEW, location: BAY_LOCATION });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.listing.id;
  const row = () => admin.tables.listings.find((l) => l.id === id);
  assert.deepEqual(P.locationOf(row()), BAY_LOCATION, 'stored with the listing');
  assert.equal(row().address, '88 Bay Street'); assert.equal(row().name, '88 Bay Street');
  r = await W.createListing(deps(admin), { ...NEW, address: '1 Typed Road' });
  assert.equal(r.status, 200); assert.equal(P.locationOf(r.body.listing), null, 'typed by hand: saved, with no location');
  r = await W.createListing(deps(admin), { ...NEW, location: { ...BAY_LOCATION, longitude: 999 } });
  assert.deepEqual([r.status, r.body.error], [400, P.LOCATION_ERROR], 'a bad point is refused and nothing is made');
  // A body cannot set a location column by name: only the checked object is written.
  r = await W.createListing(deps(admin), { ...NEW, address: '5 Sneaky Lane', latitude: 10, longitude: 10, city: 'Nowhere', place_id: 'x', province: 'BC' });
  assert.equal(r.status, 200); assert.deepEqual(P.LOCATION_FIELDS.filter((c) => r.body.listing[c] != null), [], 'the loose columns in the body are dropped');
  // Editing: another picked address replaces all six.
  const WEST = { city: 'Vancouver', province: 'BC', postal_code: 'V6C 3E8', latitude: 49.2849, longitude: -123.1175, place_id: 'ChIJ885' };
  r = await W.updateListing(deps(admin), { listingId: id, address: '885 West Georgia Street', location: WEST });
  assert.equal(r.status, 200); assert.deepEqual(P.locationOf(row()), WEST);
  // An edit that does not touch the address leaves it.
  r = await W.updateListing(deps(admin), { listingId: id, monthly_rent: 2700 });
  assert.equal(r.status, 200); assert.deepEqual(P.locationOf(row()), WEST); assert.equal(row().monthly_rent, 2700);
  // The address typed over, from this form (location null) and from a page opened before this change (no location at all).
  r = await W.updateListing(deps(admin), { listingId: id, address: '7 Typed Road', location: null });
  assert.equal(r.status, 200); assert.equal(P.locationOf(row()), null); assert.deepEqual(P.LOCATION_FIELDS.map((c) => row()[c]), [null, null, null, null, null, null], 'all six cleared');
  await W.updateListing(deps(admin), { listingId: id, address: '885 West Georgia Street', location: WEST });
  r = await W.updateListing(deps(admin), { listingId: id, address: '8 Older Page Road' });
  assert.equal(r.status, 200); assert.equal(P.locationOf(row()), null, 'an older page changing the address drops the point too');
  // The location alone is an edit; nothing at all is still refused.
  r = await W.updateListing(deps(admin), { listingId: id, location: WEST });
  assert.equal(r.status, 200); assert.deepEqual(P.locationOf(row()), WEST);
  r = await W.updateListing(deps(admin), { listingId: id });
  assert.deepEqual([r.status, r.body.error], [400, 'Nothing to update.']);
  r = await W.updateListing(deps(admin), { listingId: id, location: { latitude: 'x', longitude: 2 } });
  assert.equal(r.status, 400);
});

test('before db/032 has run: a picked address saves its street line, in one retry, and nothing else changes', async () => {
  const admin = db([{ id: 'L1', profile_id: 'me', name: '9 Old Street', address: '9 Old Street', monthly_rent: 2000, status: 'active' }], [...P.LOCATION_FIELDS]);
  let r = await W.createListing(deps(admin), { ...NEW, location: BAY_LOCATION });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.listing.address, '88 Bay Street');
  assert.deepEqual(P.LOCATION_FIELDS.filter((c) => c in r.body.listing), [], 'no location column is written');
  assert.equal(admin.queries.filter((q) => q.table === 'listings' && q.op === 'insert').length, 2, 'the write, then once more without the six');
  r = await W.updateListing(deps(admin), { listingId: 'L1', address: '10 New Street', location: BAY_LOCATION });
  assert.equal(r.status, 200); assert.equal(admin.tables.listings[0].address, '10 New Street');
  const updates = admin.queries.filter((q) => q.table === 'listings' && q.op === 'update').length;
  r = await W.updateListing(deps(admin), { listingId: 'L1', address: '11 Typed Street', location: null });
  assert.equal(r.status, 200);
  assert.equal(admin.queries.filter((q) => q.table === 'listings' && q.op === 'update').length, updates + 1, 'typing an address writes once: nothing is cleared where nothing is held');
});

test('the apply page is told where the listing is only when the row holds a point', () => {
  const row = { id: 'L1', name: '88 Bay Street', address: '88 Bay Street', monthly_rent: 2600, bedrooms: '2', status: 'active' };
  const plain = I.inviteFromRow(row, { full_name: 'Sarah Chen', province: 'ON' });
  assert.equal('location' in plain.unit, false, 'a listing with no point: the answer is what it was');
  assert.equal('location' in I.inviteFromRow({ ...row, ...P.CLEARED_LOCATION }, {}).unit, false, 'the columns there and empty: still nothing');
  assert.deepEqual(I.inviteFromRow({ ...row, ...BAY_LOCATION }, {}).unit.location, BAY_LOCATION);
  assert.equal(I.LOCATION_COLS, P.LOCATION_FIELDS.join(', '));
  const resolve = src('lib/inviteResolve.js');
  assert.ok(resolve.indexOf('${FEEDBACK_COLS}, ${LOCATION_COLS}, state`') < resolve.indexOf('${FEEDBACK_COLS}, state`'), 'read with the location first, then without it (before db/032)');
});

test("a listing's dates read in its own province, and its realtor's when it has none", () => {
  const ON = { province: 'ON' }; const BC = { province: 'BC' };
  assert.equal(D.listingProvince({ province: 'BC' }, ON), 'BC', "the listing's own");
  assert.equal(D.listingProvince({ province: ' on ' }, BC), 'ON');
  for (const none of [{}, { province: null }, { province: '' }, { province: 'British Columbia' }, null, undefined]) assert.equal(D.listingProvince(none, BC), 'BC', `none (${JSON.stringify(none)}): the realtor's`);
  assert.equal(D.listingProvince({}, {}), null); assert.equal(D.listingProvince(null, null), null);
  assert.equal(D.listingTimeZone(D.listingProvince({ province: 'BC' }, ON)), 'America/Vancouver');
  assert.equal(D.listingTimeZone(D.listingProvince({}, ON)), 'America/Toronto');
  assert.equal(D.listingTimeZone(D.listingProvince({ province: 'AB' }, BC)), 'America/Toronto', 'a province with no zone of its own reads in Toronto, as any other value does');
  // Vancouver's evening is not Toronto's next day.
  const at = '2026-09-01T04:30:00Z';
  assert.equal(D.formatListingDate(at, D.listingProvince({ province: 'BC' }, ON), D.LONG_DATE), 'August 31, 2026');
  assert.equal(D.formatListingDate(at, D.listingProvince({}, ON), D.LONG_DATE), 'September 1, 2026');
  // Every route that freezes or prints a report date takes the province through it.
  for (const f of ['pages/api/listings/send-report.js', 'pages/api/listings/report-pdf.js', 'pages/api/listings/report-text.js']) assert.match(src(f), /buildSnapshot\(\{ listing: ctx\.listing, applicants: ctx\.active, profile: \{ \.\.\.ctx\.profile, email: ctx\.profile\?\.email \|\| user\.email, province: listingProvince\(ctx\.listing, ctx\.profile\) \} \}\)/, f);
  for (const f of ['pages/api/applicants/verify-confirm-pdf.js', 'pages/api/applicants/verify-confirm-text.js']) { assert.match(src(f), /listingProvince\(loaded\.listing, loaded\.profile\)/, f); assert.doesNotMatch(src(f), /loaded\.profile\?\.province/, `${f} reads no province but through it`); }
  assert.match(src('components/dashboard/sendReport.js'), /province: listingProvince\(listing, profile\)/);
});

test('Open in Maps: Apple Maps on Apple devices, Google Maps elsewhere, with the address and the point', () => {
  const where = { address: '88 Bay Street, Unit 4B', location: BAY_LOCATION };
  assert.equal(P.addressLine(where.address, where.location), '88 Bay Street, Unit 4B, Toronto, ON M5J 0B5');
  assert.equal(P.mapsLink(where, true), 'https://maps.apple.com/?q=88%20Bay%20Street%2C%20Unit%204B%2C%20Toronto%2C%20ON%20M5J%200B5&ll=43.6426123,-79.3776123');
  assert.equal(P.mapsLink(where, false), 'https://www.google.com/maps/search/?api=1&query=88%20Bay%20Street%2C%20Unit%204B%2C%20Toronto%2C%20ON%20M5J%200B5&query_place_id=ChIJpTvG15DL1IkRd8S0KlBVNTI');
  assert.equal(P.mapsLink({ address: '', location: { latitude: 1.5, longitude: 2.5 } }), 'https://www.google.com/maps/search/?api=1&query=1.5%2C2.5', 'with no words, the point');
  assert.equal(P.addressLine('1 Typed Road', null), '1 Typed Road');
});

test('the vendor is named in components/maps alone, the key is read in one place and written in none', () => {
  const files = []; const walk = (d) => { for (const n of readdirSync(`${ROOT}${d}`)) { const p = `${d}/${n}`; if (statSync(`${ROOT}${p}`).isDirectory()) walk(p); else if (/\.(js|mjs|json)$/.test(n)) files.push(p); } };
  for (const d of ['pages', 'components', 'lib']) walk(d);
  const naming = files.filter((f) => /maps\.googleapis\.com|places\.googleapis\.com/.test(src(f)));
  assert.deepEqual(naming, ['components/maps/googleMaps.js'], "Google's host is named where the script is loaded, and nowhere else");
  const reading = files.filter((f) => /NEXT_PUBLIC_GOOGLE_MAPS_KEY|NEXT_PUBLIC_GOOGLE_MAP_ID/.test(src(f).replace(/\/\/.*$/gm, '')));
  assert.deepEqual(reading, ['lib/places.js'], 'the two public settings are read in lib/places.js alone');
  // No key in any file: a Google key starts AIza. The test environment names none either.
  for (const f of [...files, 'next.config.js', 'vercel.json', 'tests/test.env', 'package.json']) assert.doesNotMatch(src(f), /AIza[0-9A-Za-z_-]{20,}/, `${f} holds no Google key`);
  assert.doesNotMatch(src('tests/test.env').replace(/^#.*$/gm, ''), /GOOGLE/, 'tests/test.env sets no Google value: a test server runs without them');
  // The map: its options, and the only marker it makes.
  const map = src('components/maps/ListingMap.js');
  assert.match(map, /export const MAP_ZOOM = 17;/); assert.match(map, /export const MAP_TILT = 55;/);
  assert.match(map, /mapId: GOOGLE_MAP_ID,/); assert.match(map, /colorScheme: m\.ColorScheme \? m\.ColorScheme\.DARK : 'DARK',/); assert.match(map, /renderingType: m\.RenderingType \? m\.RenderingType\.VECTOR : 'VECTOR',/);
  assert.match(map, /gestureHandling: 'cooperative',/);
  assert.match(map, /disableDefaultUI: true, fullscreenControl: false, streetViewControl: false, mapTypeControl: false,/);
  assert.equal((map.match(/new mk\.AdvancedMarkerElement\(/g) || []).length, 1, 'one marker, ours');
  assert.doesNotMatch(map, /new \w+\.Marker\(|PinElement/, "never Google's own pin");
  // The search: Canada, street addresses, one session for a search and its pick.
  const field = src('components/maps/AddressField.js');
  assert.match(field, /includedRegionCodes: \['ca'\], includedPrimaryTypes: TYPES,/); assert.match(field, /const TYPES = \['street_address', 'premise', 'subpremise'\];/);
  assert.match(field, /sessionToken: tokenRef\.current/); assert.match(field, /tokenRef\.current = null;/, 'a new session after each pick');
});

test('without the public key the Address field is the plain field and the map draws nothing', async () => {
  assert.equal(P.GOOGLE_MAPS_KEY, ''); assert.equal(P.GOOGLE_MAP_ID, '');
  assert.equal(P.MAPS_ON, false);
  // Both settings or neither: the search and the map are on only with the two of them.
  assert.match(src('lib/places.js'), /export const MAPS_ON = !!GOOGLE_MAPS_KEY && !!GOOGLE_MAP_ID;/);
  assert.match(src('components/maps/AddressField.js'), /const on = MAPS_ON;/);
  assert.match(src('components/maps/ListingMap.js'), /const on = MAPS_ON && Number\.isFinite\(lat\) && Number\.isFinite\(lng\);/);
  assert.match(src('components/listings/ListingSetupModal.js'), /const noMap = MAPS_ON && req\.address/);
  const AddressField = (await import('../components/maps/AddressField.js')).default;
  const ListingMap = (await import('../components/maps/ListingMap.js')).default;
  const field = renderToStaticMarkup(React.createElement(AddressField, { id: 'lf-address', value: '88 Bay Street', onChange: () => {}, onPick: () => {}, placeholder: '88 Bay Street', className: 'lf-input' }));
  assert.equal(field, '<input id="lf-address" data-address-field="" type="text" inputMode="text" autoComplete="street-address" enterKeyHint="next" autoCapitalize="words" placeholder="88 Bay Street" class="lf-input" value="88 Bay Street"/>', 'the same input the form always had, and nothing beside it');
  assert.equal(renderToStaticMarkup(React.createElement(ListingMap, { address: '88 Bay Street', location: BAY_LOCATION, label: '88 Bay Street' })), '', 'a listing with a point and no key: nothing, so no gap');
  assert.equal(renderToStaticMarkup(React.createElement(ListingMap, { address: '1 Typed Road', location: null })), '');
});

test('the form: a picked address carries its location, a typed one carries none, and an edit says when the point goes', async () => {
  const F = await import('../components/listings/ListingSetupModal.js');
  const stored = { id: 'L1', name: '88 Bay Street', address: '88 Bay Street', unit: '4B', monthly_rent: 2600, bedrooms: '2', allows_pets: 'yes', landlord_name: 'Pat', landlord_email: 'pat@example.com', ...BAY_LOCATION };
  const seed = F.listingFormSeed(stored);
  assert.deepEqual(seed.location, BAY_LOCATION, 'an edit opens with the place the listing holds');
  assert.equal(seed.address, '88 Bay Street'); assert.equal(seed.unit, '4B', 'the unit stays its own field');
  assert.equal(F.listingFormSeed({ ...stored, ...P.CLEARED_LOCATION }).location, null);
  assert.equal(F.listingFormSeed(null).location, null); assert.equal(F.EMPTY_LISTING_FORM.location, null);
  // A new listing.
  assert.deepEqual(F.listingPayload({ ...F.EMPTY_LISTING_FORM, address: '88 Bay Street', location: BAY_LOCATION }).location, BAY_LOCATION);
  assert.equal('location' in F.listingPayload({ ...F.EMPTY_LISTING_FORM, address: '1 Typed Road' }), false, 'typed by hand: the payload is what it always was');
  // An edit sends only what changed.
  const was = F.listingStored(stored);
  assert.deepEqual(F.listingEditPayload(seed, was), {}, 'nothing changed: nothing sent, the location included');
  assert.deepEqual(F.listingEditPayload({ ...seed, monthly_rent: '2700' }, was), { monthly_rent: 2700 }, 'another field: the location is not sent');
  const WEST = { city: 'Vancouver', province: 'BC', postal_code: 'V6C 3E8', latitude: 49.2849, longitude: -123.1175, place_id: 'ChIJ885' };
  assert.deepEqual(F.listingEditPayload({ ...seed, address: '885 West Georgia Street', location: WEST }, was), { address: '885 West Georgia Street', location: WEST, name: '885 West Georgia Street' }, 'another picked address: both, and the name that was the address follows');
  assert.deepEqual(F.listingEditPayload({ ...seed, address: '7 Typed Road', location: null }, was), { address: '7 Typed Road', name: '7 Typed Road', location: null }, 'typed over: the point is said to go');
  assert.deepEqual(F.listingEditPayload({ ...seed, location: null }, was), { location: null }, 'the same words typed again are still typed: the point goes');
  const typed = F.listingStored({ ...stored, ...P.CLEARED_LOCATION });
  assert.deepEqual(F.listingEditPayload({ ...F.listingFormSeed({ ...stored, ...P.CLEARED_LOCATION }), location: BAY_LOCATION }, typed), { location: BAY_LOCATION }, 'a typed listing given its place');
  assert.equal(F.NO_MAP_LINE, 'No map for this address. Pick a suggestion to add one.');
  assert.doesNotMatch(F.NO_MAP_LINE, /[\u2013\u2014]| - /, 'no dash as punctuation');
});
