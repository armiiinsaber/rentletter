// The listing's details (db/028-listing-details-photos.sql): the property type with the bedrooms and
// bathrooms that follow it (lib/unitType.js), pets as two choices and a note (lib/unitRules.js), and
// rent to income from 25 to 50 in steps of 5 (lib/listingForm.js), in the form's payload
// (components/listings/ListingSetupModal.js), in the write (lib/realtorWrites.js listingDetails) and
// in Fit (lib/fitScore.js capOf).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);

const U = await import('../lib/unitType.js');
const R = await import('../lib/unitRules.js');
const L = await import('../lib/listingForm.js');
const W = await import('../lib/realtorWrites.js');
const { capOf, computeFit } = await import('../lib/fitScore.js');
const F = await import('../components/listings/ListingSetupModal.js');

test('nine property types, in the order given', () => {
  assert.deepEqual(U.PROPERTY_TYPES.map(([, label]) => label), ['Condo apartment', 'Condo townhouse', 'Detached house', 'Semi detached house', 'Townhouse', 'Apartment in a house', 'Basement apartment', 'Loft', 'Room for rent']);
});

test('the bedrooms and the bathrooms follow the type', () => {
  for (const t of ['condo_apartment', 'loft', 'apartment_in_house', 'basement_apartment']) {
    // The dens are their own field (db/030): the choices are the plain counts. Before db/030 has
    // run the form still offers the two that carry a den.
    assert.deepEqual(U.bedroomChoices(t).map(U.bedroomChipLabel), ['Studio', '1', '2', '3', '3+'], t);
    assert.deepEqual(U.bedroomChoices(t, { legacy: true }).map(U.bedroomChipLabel), ['Studio', '1', '1 + den', '2', '2 + den', '3', '3+'], t);
    assert.deepEqual(U.bathroomChoices(t), ['1', '1.5', '2', '2.5', '3+'], t);
  }
  for (const t of ['condo_townhouse', 'townhouse']) { assert.deepEqual(U.bedroomChoices(t), ['1', '2', '3', '4', '5+'], t); assert.deepEqual(U.bathroomChoices(t), ['1', '1.5', '2', '2.5', '3', '3.5', '4+'], t); }
  for (const t of ['detached_house', 'semi_detached_house']) { assert.deepEqual(U.bedroomChoices(t), ['1', '2', '3', '4', '5', '6', '7+'], t); assert.deepEqual(U.bathroomChoices(t), ['1', '1.5', '2', '2.5', '3', '3.5', '4+'], t); }
  assert.deepEqual(U.bedroomChoices('room'), [], 'a room has no bedroom choice');
  assert.deepEqual(U.bathroomChoices('room').map(U.bathroomChipLabel), ['Private bathroom', 'Shared bathroom']);
  for (const [t] of U.PROPERTY_TYPES) assert.ok(U.bathroomChoices(t).length, `${t} has bathrooms`);
});

test('changing the type keeps a choice the new type has and clears one it does not', () => {
  assert.deepEqual(U.unitAfterTypeChange('townhouse', { bedrooms: '2', bathrooms: '1.5' }), { bedrooms: '2', bathrooms: '1.5' });
  assert.deepEqual(U.unitAfterTypeChange('townhouse', { bedrooms: 'Studio', bathrooms: '3+' }), { bedrooms: '', bathrooms: '' });
  assert.deepEqual(U.unitAfterTypeChange('condo_apartment', { bedrooms: '6', bathrooms: '3.5' }), { bedrooms: '', bathrooms: '' });
  assert.deepEqual(U.unitAfterTypeChange('detached_house', { bedrooms: '1+den', bathrooms: '2' }), { bedrooms: '', bathrooms: '2' });
  assert.deepEqual(U.unitAfterTypeChange('room', { bedrooms: '2', bathrooms: '2' }), { bedrooms: 'Private room', bathrooms: '' });
  assert.deepEqual(U.unitAfterTypeChange('loft', { bedrooms: 'Private room', bathrooms: 'Shared' }), { bedrooms: '', bathrooms: '' });
});

test('how a card and the apply page say it', () => {
  for (const [stored, shown] of [['Studio', 'Studio'], ['1', '1 bed'], ['1+den', '1 bed + den'], ['2+den', '2 bed + den'], ['3+', '3+ bed'], ['5+', '5+ bed'], ['6', '6 bed'], ['7+', '7+ bed'], ['Private room', 'Private room'], ['4+', '4+ bed'], ['Loft', 'Loft'], ['2-storey loft', '2-storey loft'], ['', '']]) assert.equal(U.formatUnit(stored), shown, stored);
  for (const [stored, shown] of [['1', '1 bath'], ['1.5', '1.5 bath'], ['3+', '3+ bath'], ['4+', '4+ bath'], ['Private', 'Private bathroom'], ['Shared', 'Shared bathroom'], ['', ''], [null, '']]) assert.equal(U.formatBaths(stored), shown, String(stored));
});

test('pets: two choices, a stored no reads as restricted, any as allowed, nothing as not chosen', () => {
  assert.deepEqual(R.PETS_CHOICES, [['yes', 'Pets allowed'], ['restricted', 'Allowed with restrictions']]);
  assert.deepEqual(['yes', 'any', 'restricted', 'no', null, undefined, ''].map(R.petsChoice), ['yes', 'yes', 'restricted', 'restricted', '', '', '']);
  assert.deepEqual(['yes', 'any', 'restricted', 'no', null].map(R.petsLabel), ['Pets allowed', 'Pets allowed', 'Pets allowed with restrictions', 'Pets allowed with restrictions', '']);
  for (const v of ['yes', 'any', 'restricted', 'no', null]) assert.doesNotMatch(`${R.petsLabel(v)} ${R.ruleLine({ pets: v, smoking: 'no' })}`, /no pets/i);
});

test('rent to income: 40 by default, 25 to 50, and the nearest allowed value for anything outside', () => {
  assert.equal(L.DEFAULT_RENT_SHARE_CAP, 40); assert.deepEqual(L.RENT_SHARE_CAP_CHOICES, [25, 30, 35, 40, 45, 50]);
  for (const [stored, read] of [[null, 40], [undefined, 40], [0, 40], [-5, 40], ['', 40], [1, 25], [10, 25], [24, 25], [25, 25], [30, 30], [33, 33], [50, 50], [51, 50], [90, 50], [100, 50], ['60', 50]]) {
    assert.equal(L.clampCap(stored), read, `clampCap ${stored}`);
    assert.equal(capOf({ pref_rent_to_income_max_pct: stored }), read, `capOf ${stored}`);
  }
  // Fit never sees a value outside the range: a stored 90 scores exactly as 50 does, a stored 5 as 25.
  const app = { annual_income: 60000, created_at: '2026-11-01T00:00:00Z' };
  const fit = (pct) => computeFit({ application: app, listing: { monthly_rent: 2500, pref_rent_to_income_max_pct: pct }, now: Date.parse('2026-11-20T00:00:00Z') });
  const rule = (pct) => (fit(pct).criteria || []).find((c) => c.key === 'pref_rent_to_income_max_pct');
  assert.equal(rule(90).rule, 50); assert.equal(rule(5).rule, 25); assert.equal(rule(null).rule, 40);
  assert.deepEqual(JSON.stringify(fit(90)), JSON.stringify(fit(50))); assert.deepEqual(JSON.stringify(fit(5)), JSON.stringify(fit(25)));
  assert.equal(L.capSummary(40), 'Rent to income up to 40%'); assert.equal(L.capSummary(90), 'Rent to income up to 50%');
  assert.doesNotMatch(L.capHelper(40) + L.CAP_ERROR, /[—–]| - /);
});

test('the write checks the cap, the pets and the unit, not only the form', () => {
  const ok = (v, cur) => W.listingDetails(v, cur).values; const bad = (v, cur) => W.listingDetails(v, cur).error;
  for (const pct of [25, 30, 35, 40, 45, 50, '40']) assert.equal(ok({ pref_rent_to_income_max_pct: pct }).pref_rent_to_income_max_pct, Number(pct));
  for (const pct of [0, 20, 24, 33, 51, 55, 100, null, '', 'forty', 37.5]) assert.equal(bad({ pref_rent_to_income_max_pct: pct }), L.CAP_ERROR, `cap ${pct}`);
  assert.deepEqual(ok({ allows_pets: 'yes' }), { allows_pets: 'yes' });
  assert.deepEqual(ok({ allows_pets: 'no' }), { allows_pets: 'restricted' }, 'a page opened before the change cannot store no pets');
  assert.ok(bad({ allows_pets: 'any' })); assert.ok(bad({ allows_pets: null })); assert.ok(bad({ allows_pets: 'never' }));
  assert.deepEqual(ok({ allows_pets: 'restricted', pets_note: '  Building rules, under 20 kg  ' }), { allows_pets: 'restricted', pets_note: 'Building rules, under 20 kg' });
  assert.equal(ok({ allows_pets: 'restricted', pets_note: 'x'.repeat(140) }).pets_note.length, 140);
  assert.match(bad({ allows_pets: 'restricted', pets_note: 'x'.repeat(141) }), /140 characters/);
  assert.deepEqual(ok({ allows_pets: 'yes' }, { pets_note: 'old' }), { allows_pets: 'yes', pets_note: null }, 'pets allowed clears the note');
  assert.deepEqual(ok({ property_type: 'condo_apartment', bedrooms: '1+den', bathrooms: '1.5' }), { property_type: 'condo_apartment', bedrooms: '1+den', bathrooms: '1.5' });
  assert.deepEqual(ok({ property_type: 'room', bedrooms: 'Private room', bathrooms: 'Shared' }), { property_type: 'room', bedrooms: 'Private room', bathrooms: 'Shared' });
  assert.ok(bad({ property_type: 'castle', bedrooms: '2' }));
  assert.ok(bad({ property_type: 'condo_apartment', bedrooms: '6' })); assert.ok(bad({ property_type: 'townhouse', bedrooms: 'Studio' })); assert.ok(bad({ property_type: 'room', bedrooms: '2' }));
  assert.ok(bad({ property_type: 'condo_apartment', bedrooms: '2', bathrooms: '3.5' }));
  assert.ok(bad({ bedrooms: '6' }, { property_type: 'condo_apartment' }), 'the listing\'s own type decides when the type is not sent');
  assert.deepEqual(ok({ bedrooms: '2-storey loft' }, { property_type: null }), { bedrooms: '2-storey loft' }, 'a listing with no type keeps its bedrooms as they were');
  assert.deepEqual(ok({ bedrooms: '2', property_type: '' }), { bedrooms: '2' }, 'an empty type is not written');
  assert.ok(bad({ property_type: '' }, { property_type: 'loft' }), 'a type is not cleared once chosen');
  assert.ok(bad({ bathrooms: '2' }, null), 'no bathrooms without a type');
  for (const c of ['property_type', 'bathrooms', 'pets_note']) { assert.ok(W.LISTING_FIELDS.includes(c)); assert.ok(W.OPTIONAL_LISTING_FIELDS.includes(c), `${c} is retried without before db/028`); }
});

test('the form: pets allowed and 40 on a new listing, the type and the note in the payload only when set', () => {
  assert.equal(F.EMPTY_LISTING_FORM.allows_pets, 'yes'); assert.equal(F.EMPTY_LISTING_FORM.pref_rent_to_income_max_pct, 40);
  const base = { ...F.EMPTY_LISTING_FORM, address: '1 A St', monthly_rent: '2000', bedrooms: '2' };
  const plain = F.listingPayload(base);
  for (const k of ['property_type', 'bathrooms', 'pets_note']) assert.ok(!(k in plain), `${k} is not sent for a listing with no type`);
  assert.equal(plain.allows_pets, 'yes'); assert.equal(plain.pref_rent_to_income_max_pct, 40);
  const full = F.listingPayload({ ...base, property_type: 'condo_apartment', bedrooms: '1+den', bathrooms: '1.5', allows_pets: 'restricted', pets_note: ' Under 20 kg ' });
  assert.deepEqual([full.property_type, full.bedrooms, full.bathrooms, full.allows_pets, full.pets_note], ['condo_apartment', '1+den', '1.5', 'restricted', 'Under 20 kg']);
  // A stored listing: 'any' opens as pets allowed, 'no' as restricted, nothing as not chosen; a cap outside the range as the nearest.
  assert.equal(F.listingFormSeed({ allows_pets: 'any' }).allows_pets, 'yes'); assert.equal(F.listingFormSeed({ allows_pets: 'no' }).allows_pets, 'restricted'); assert.equal(F.listingFormSeed({ allows_pets: null }).allows_pets, '');
  assert.equal(F.listingFormSeed({ pref_rent_to_income_max_pct: 90 }).pref_rent_to_income_max_pct, 50); assert.equal(F.listingFormSeed({ pref_rent_to_income_max_pct: null }).pref_rent_to_income_max_pct, 40);
  // An edit that changes nothing saves nothing, whatever the stored pets and cap were.
  for (const stored of [{ allows_pets: 'any', pref_rent_to_income_max_pct: 33 }, { allows_pets: 'yes', pref_rent_to_income_max_pct: 40 }, { allows_pets: 'restricted', pets_note: 'x', property_type: 'loft', bedrooms: '1', bathrooms: '1' }]) {
    const row = { address: '1 A St', monthly_rent: 2000, bedrooms: '2', name: '1 A St', ...stored };
    assert.deepEqual(F.listingEditPayload(F.listingFormSeed(row), F.listingStored(row)), {}, JSON.stringify(stored));
  }
  const row = { address: '1 A St', monthly_rent: 2000, bedrooms: '2', name: '1 A St', allows_pets: 'restricted', pets_note: 'old', property_type: 'loft', bathrooms: '1' };
  assert.deepEqual(F.listingEditPayload({ ...F.listingFormSeed(row), pets_note: '' }, F.listingStored(row)), { pets_note: null }, 'an emptied note is cleared');
  assert.deepEqual(F.listingEditPayload({ ...F.listingFormSeed(row), allows_pets: 'yes' }, F.listingStored(row)), { allows_pets: 'yes' }, 'pets allowed is sent and the write clears the note');
});

test('a new listing stores 40 when the realtor never opens Advanced settings', async () => {
  const { fakeDb } = await import('./helpers/fakeStack.mjs');
  // What the form sends for a new listing nobody touched the cap on: 40, from EMPTY_LISTING_FORM.
  const sent = F.listingPayload({ ...F.EMPTY_LISTING_FORM, address: '1 A St', monthly_rent: '2000', bedrooms: '2', landlord_name: 'Pat', landlord_email: 'pat@example.com' });
  assert.equal(sent.pref_rent_to_income_max_pct, 40, 'the form sends 40');
  for (const [what, body] of [['the form\'s payload', sent], ['a body with no cap at all', { address: '2 B St', monthly_rent: 2000, bedrooms: '2' }], ['a body with an empty cap', { address: '3 C St', monthly_rent: 2000, bedrooms: '2', pref_rent_to_income_max_pct: '' }]]) {
    const t = { listings: [], events: [], profiles: [] }; const admin = fakeDb(t);
    const r = await W.createListing({ admin, userId: 'realtor-1', profile: { id: 'realtor-1', province: 'ON' } }, body);
    assert.equal(r.status, 200, what);
    assert.equal(t.listings[0].pref_rent_to_income_max_pct, 40, `${what}: the row is written with 40, whatever the column default is`);
  }
});
