// Listing details from realtor feedback (db/030-listing-feedback.sql), the rules without a browser:
//   numbers as they are typed (lib/numberFormat.js): the text, the caret, the plain number;
//   dens, square footage, parking and availability (lib/unitType.js, lib/unitRules.js) and the short
//   description (lib/listingForm.js); what the write accepts (lib/realtorWrites.js listingDetails);
//   what the form saves (components/listings/ListingSetupModal.js): the new fields only once db/030
//   has run, no deposit ever, the four asks checked on a new listing;
//   what the apply page is sent (lib/inviteResolve.js);
//   the offer to pay rent upfront on an application (lib/tenantProfile.js, lib/applicationMap.js):
//   optional, 1 to 12 months, never an input to Fit, never on a referred copy, and on the landlord
//   report the application's answer before the profile's, in the same words (lib/reportSnapshot.js);
//   the name in two parts (lib/tenantProfile.js withName): the one place the three are kept in step;
//   Leased, not Rented: every label a person reads, with the stored status and state untouched;
//   and the migration file itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);

const N = await import('../lib/numberFormat.js');
const U = await import('../lib/unitType.js');
const R = await import('../lib/unitRules.js');
const L = await import('../lib/listingForm.js');
const W = await import('../lib/realtorWrites.js');
const F = await import('../components/listings/ListingSetupModal.js');
const T = await import('../lib/tenantProfile.js');
const S = await import('../lib/tenantProfileStore.js');
const { kvAppToRow, OPTIONAL_COLUMNS } = await import('../lib/applicationMap.js');
const { UNSHARED_COLUMNS } = await import('../lib/referredCopy.js');
const { inviteFromRow } = await import('../lib/inviteResolve.js');
const { buildSnapshot } = await import('../lib/reportSnapshot.js');
const { reportText } = await import('../lib/reportText.js');
const { reportLines } = await import('../lib/landlordReportPdf.js');
const { computeFit } = await import('../lib/fitScore.js');
const { boardRows, BOARD_FIELDS } = await import('../lib/boardDetails.js');
const { STAGES } = await import('../components/dashboard/board.js');
const { listingStateLine } = await import('../lib/listingStateLine.js');
const { eventTitle } = await import('../lib/eventTypes.js');
const { listingStateLabel, LISTING_STATE, LEGACY_LISTING_STATUS } = await import('../lib/application-state.js');
const { isDestructive } = await import('../lib/motion.js');
const { prepayLine, PREPAY_LABEL, PREPAY_NOTE } = await import('../lib/profilePersonal.js');

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const typed = (text, caret, opts) => { const r = N.formatTyped(text, caret, opts); return [r.text, r.caret, r.plain]; };

test('a number as it is typed: separators, the dollar sign for money, the caret on its digit, a plain number kept', () => {
  // text in the field, caret, options -> text shown, caret, the plain number
  assert.deepEqual(typed('2400', 4), ['2,400', 5, '2400'], 'the separator arrives and the caret stays at the end');
  assert.deepEqual(typed('21,400', 2), ['21,400', 2, '21400'], 'a digit typed in the middle: the caret stays after it');
  assert.deepEqual(typed('2,400', 1), ['2,400', 1, '2400']);
  assert.deepEqual(typed('1,2345', 6), ['12,345', 6, '12345'], 'the separator moves and the caret does not jump');
  assert.deepEqual(typed('1,34', 1), ['134', 1, '134'], 'a separator that goes takes nothing from the caret');
  assert.deepEqual(typed('85000', 5, { money: true }), ['$85,000', 7, '85000']);
  assert.deepEqual(typed('$815,000', 3, { money: true }), ['$815,000', 3, '815000']);
  assert.deepEqual(typed('$', 1, { money: true }), ['', 0, ''], 'the sign alone is nothing');
  assert.deepEqual(typed('2,400x', 6), ['2,400', 5, '2400'], 'a letter is not a number');
  assert.deepEqual(typed('abc', 3), ['', 0, '']);
  assert.deepEqual(typed('007', 3), ['7', 1, '7'], 'leading zeros go');
  assert.deepEqual(typed('0', 1), ['0', 1, '0']);
  // No decimals unless the field takes cents; then one point and two places.
  assert.deepEqual(typed('12.50', 5), ['1,250', 5, '1250'], 'a field without cents takes no point');
  assert.deepEqual(typed('$1,234.567', 10, { money: true, cents: true }), ['$1,234.56', 9, '1234.56']);
  assert.deepEqual(typed('.', 1, { cents: true }), ['0.', 2, '0.']);
  assert.equal(N.formatNumber(85000, { money: true }), '$85,000'); assert.equal(N.formatNumber('', { money: true }), ''); assert.equal(N.formatNumber('12345678'), '12,345,678');
  assert.equal(N.plainNumber('$85,000'), '85000'); assert.equal(N.plainNumber(null), '');
  assert.equal(N.numberInputMode(), 'numeric'); assert.equal(N.numberInputMode({ cents: true }), 'decimal');
  assert.equal(N.monthlyLine('85000'), 'About $7,083 a month'); assert.equal(N.monthlyLine('$118,000'), 'About $9,833 a month');
  assert.equal(N.monthlyLine(''), ''); assert.equal(N.monthlyLine('0'), ''); assert.equal(N.monthlyOf('120000'), 10000);
  // One library: the shared input and every form go through it.
  assert.match(src('components/ui.js'), /import \{ formatNumber, formatTyped, numberInputMode \} from '\.\.\/lib\/numberFormat';/);
  assert.match(src('components/ui.js'), /export function NumberInput\(/);
  for (const f of ['components/listings/ListingSetupModal.js', 'components/apply/fields.js']) assert.match(src(f), /NumberInput/, `${f} uses the shared input`);
  for (const f of ['pages/apply/[token].js', 'components/tenant/ProfileFacts.js', 'components/tenant/FirstRun.js', 'pages/party/[token].js']) { assert.match(src(f), /format="(money|count)"/, `${f} formats its amounts`); assert.doesNotMatch(src(f), /type="number"/, `${f} has no bare number input left`); }
});

test('dens: 0 to 3 plus on every type but a room, and the unit in words', () => {
  assert.deepEqual([...U.DENS_CHOICES], [0, 1, 2, 3]); assert.equal(U.DENS_DEFAULT, 0);
  assert.deepEqual(U.DENS_CHOICES.map(U.densChipLabel), ['0', '1', '2', '3+']);
  for (const [t] of U.PROPERTY_TYPES) assert.equal(U.hasDens(t), t !== 'room', t);
  assert.equal(U.hasDens(''), false); assert.equal(U.hasDens(null), false);
  assert.equal(U.formatUnit('2', 1), '2 bed + den'); assert.equal(U.formatUnit('4', 2), '4 bed + 2 dens'); assert.equal(U.formatUnit('Studio', 1), 'Studio + den');
  assert.equal(U.formatUnit('2', 3), '2 bed + 3+ dens'); assert.equal(U.formatUnit('2', 0), '2 bed'); assert.equal(U.formatUnit('2', null), '2 bed'); assert.equal(U.formatUnit('2'), '2 bed');
  assert.equal(U.formatUnit('3+', 1), '3+ bed + den'); assert.equal(U.formatUnit('Private room', 2), 'Private room', 'a room has no dens'); assert.equal(U.formatUnit('', 2), '');
  // A value from before db/030 that carries its den reads the same words.
  assert.equal(U.formatUnit('1+den'), '1 bed + den'); assert.equal(U.formatUnit('1+den', 2), '1 bed + 2 dens');
  assert.deepEqual(U.splitLegacyDen('2+den'), { bedrooms: '2', dens: 1 }); assert.equal(U.splitLegacyDen('2'), null); assert.equal(U.splitLegacyDen('Studio'), null);
  assert.equal(U.unitLine({ bedrooms: '2', dens: 1 }), '2 bed + den'); assert.equal(U.unitLine({ bedrooms: '2' }), '2 bed');
  for (const v of [0, 1, 2, 3, '0', '3']) assert.equal(U.isDensChoice(v), true, String(v));
  for (const v of [4, -1, 1.5, '', null, undefined, 'two']) assert.equal(U.isDensChoice(v), false, String(v));
  // The write still takes a "plus den" bedroom value (a page opened before the deploy).
  assert.equal(U.unitChoiceError('condo_apartment', { bedrooms: '1+den' }), ''); assert.equal(U.unitChoiceError('condo_apartment', { bedrooms: '2' }), '');
  assert.equal(U.unitChoiceError('townhouse', { bedrooms: '1+den' }), 'Choose the bedrooms for this property type.');
});

test('square footage, parking, the description and availability', () => {
  assert.equal(U.formatSqft(750), '750 sq ft'); assert.equal(U.formatSqft(1200), '1,200 sq ft'); assert.equal(U.formatSqft(null), ''); assert.equal(U.formatSqft(''), '');
  for (const ok of [100, 20000, '750', '1,200']) assert.equal(L.cleanSqft(ok).error, undefined, String(ok));
  assert.equal(L.cleanSqft('1,200').value, 1200); assert.equal(L.cleanSqft('').value, null); assert.equal(L.cleanSqft(null).value, null);
  for (const bad of [99, 20001, 750.5, '12a', -100]) assert.equal(L.cleanSqft(bad).error, 'Square footage is a whole number from 100 to 20,000.', String(bad));
  assert.equal(R.PARKING_DETAILS_MAX, 80);
  assert.equal(R.parkingLabel('yes', '1 underground spot, included'), 'Parking: 1 underground spot, included'); assert.equal(R.parkingLabel('yes'), 'Parking included'); assert.equal(R.parkingLabel('no', 'ignored'), 'No parking'); assert.equal(R.parkingLabel(null), 'No parking');
  assert.equal(L.DESCRIPTION_MAX, 300);
  assert.deepEqual(L.cleanDescription('  Bright unit.\r\n\r\n\r\n\r\nNear the park.  '), { value: 'Bright unit.\n\nNear the park.' }, 'line breaks kept, runs of blank lines made one');
  assert.deepEqual(L.cleanDescription('   '), { value: null }); assert.deepEqual(L.cleanDescription('x'.repeat(300)), { value: 'x'.repeat(300) });
  assert.equal(L.cleanDescription('x'.repeat(301)).error, 'The description is 300 characters at most.');
  assert.equal(L.descriptionLength('ab\r\ncd'), 5);
  // Availability: now, from a date, or nothing said. A date that has come reads as now.
  const today = '2026-11-30';
  assert.equal(R.availabilityLabel({ available_now: true }, today), 'Available now');
  assert.equal(R.availabilityLabel({ available_now: false, possession_date: '2027-01-15' }, today), 'Available Jan 15');
  assert.equal(R.availabilityLabel({ possession_date: '2026-11-30' }, today), 'Available now'); assert.equal(R.availabilityLabel({ possession_date: '2026-09-01' }, today), 'Available now');
  assert.equal(R.availabilityLabel({ possession_date: '2027-11-30' }, today), 'Available Nov 30, 2027', 'a year or more away carries its year');
  assert.equal(R.availabilityLabel({}, today), ''); assert.equal(R.availabilityLabel(null, today), ''); assert.equal(R.availabilityLabel({ available_now: null, possession_date: null }, today), '');
  assert.equal(R.availabilityChoice({ available_now: true, possession_date: '2027-01-15' }), 'now'); assert.equal(R.availabilityChoice({ possession_date: '2027-01-15' }), 'date'); assert.equal(R.availabilityChoice({}), '');
  assert.equal(R.isPastDay('2026-11-29', today), true); assert.equal(R.isPastDay('2026-11-30', today), false); assert.equal(R.isPastDay('', today), false);
  assert.equal(R.todayIso(new Date('2026-12-01T03:30:00Z'), 'America/Toronto'), '2026-11-30', 'the day in Toronto, not in UTC');
  // The affordability input Fit reads never names a board column (possession_date is one).
  for (const c of BOARD_FIELDS) assert.equal(src('lib/listingForm.js').includes(c), false, `lib/listingForm.js never reads ${c}`);
});

test('the write: each new value checked on the server too', () => {
  const now = new Date('2026-11-30T17:00:00Z');
  const condo = { property_type: 'condo_apartment', parking_included: 'yes', parking_details: 'Underground' };
  const ok = (values, current = condo) => W.listingDetails(values, current, { now });
  for (const k of ['dens', 'available_now', 'description', 'parking_details', 'square_feet']) { assert.ok(W.LISTING_FIELDS.includes(k), `${k} is a field the form may write`); assert.ok(W.OPTIONAL_LISTING_FIELDS.includes(k), `${k} is dropped and retried where db/030 has not run`); }
  for (const k of ['deposit_last_month', 'profile_id', 'status', 'invite_token']) assert.equal(k in W.pickListingFields({ [k]: 1, dens: 1 }) && !BOARD_FIELDS.includes(k), false, k);
  assert.deepEqual(ok({ dens: '2' }).values, { dens: 2 }); assert.deepEqual(ok({ dens: 0 }).values, { dens: 0 }); assert.deepEqual(ok({ dens: '' }).values, { dens: null });
  for (const bad of [4, -1, 'two', 1.5]) assert.equal(ok({ dens: bad }).error, 'Choose 0 to 3 dens.', String(bad));
  assert.deepEqual(ok({ dens: 2 }, { property_type: 'room' }).values, { dens: null }, 'a room has no dens');
  assert.deepEqual(ok({ property_type: 'room', bedrooms: 'Private room', bathrooms: 'Shared' }, { property_type: 'condo_apartment', dens: 2 }).values.dens, null, 'becoming a room clears them');
  assert.deepEqual(ok({ available_now: true }).values, { available_now: true }); assert.deepEqual(ok({ available_now: 'maybe' }).values, { available_now: null });
  assert.equal(ok({ available_now: false, possession_date: '2026-11-29' }).error, 'Choose today or a later date.');
  assert.equal(ok({ available_now: false, possession_date: '2026-11-30' }).error, undefined, 'today is not a past date');
  assert.equal(ok({ possession_date: '2026-09-01' }).error, undefined, 'a date written on its own (the board\'s possession date) is not judged');
  assert.equal(ok({ description: 'x'.repeat(301) }).error, 'The description is 300 characters at most.');
  assert.deepEqual(ok({ description: ' Bright.\r\nQuiet. ' }).values, { description: 'Bright.\nQuiet.' }); assert.deepEqual(ok({ description: '' }).values, { description: null });
  assert.equal(ok({ parking_details: 'y'.repeat(81) }).error, 'The parking details are 80 characters at most.');
  assert.deepEqual(ok({ parking_details: ' 1 spot ' }).values, { parking_details: '1 spot' });
  assert.deepEqual(ok({ parking_included: 'no' }).values, { parking_included: 'no', parking_details: null }, 'no parking clears the details');
  assert.deepEqual(ok({ parking_details: '1 spot' }, { property_type: 'condo_apartment', parking_included: 'no' }).values, { parking_details: null }, 'details are kept only while parking is included');
  assert.deepEqual(ok({ square_feet: '1,200' }).values, { square_feet: 1200 });
  for (const bad of [99, 20001, 750.5]) assert.equal(ok({ square_feet: bad }).error, 'Square footage is a whole number from 100 to 20,000.');
});

test('the form: the new fields only once db/030 has run, no deposit, the four asks checked on a new listing', () => {
  const E = F.EMPTY_LISTING_FORM;
  // The four things an applicant is asked for, all on for a new listing.
  assert.deepEqual([E.pref_requires_landlord_reference, E.pref_requires_employer_verification, E.pref_ask_credit_report, E.pref_guarantor_accepted], [true, true, true, true]);
  // A stored listing keeps what it holds.
  const kept = F.listingFormSeed({ address: 'x', pref_requires_landlord_reference: false, pref_requires_employer_verification: true, pref_ask_credit_report: false, pref_guarantor_accepted: false });
  assert.deepEqual([kept.pref_requires_landlord_reference, kept.pref_requires_employer_verification, kept.pref_ask_credit_report, kept.pref_guarantor_accepted], [false, true, false, false]);
  for (const k of Object.keys(E)) assert.equal(/deposit/.test(k), false, `${k}: the form holds no deposit`);
  const form = { ...E, address: '88 Bay Street', monthly_rent: '2400', property_type: 'condo_apartment', bedrooms: '2', bathrooms: '1', dens: 1, square_feet: '750', availability: 'date', possession_date: '2027-01-15', description: ' Bright.\nQuiet. ', parking_included: 'yes', parking_details: ' 1 underground spot, included ', landlord_name: 'Pat', landlord_email: 'pat@example.com' };
  const p = F.listingPayload(form, { feedback: true });
  assert.deepEqual({ dens: p.dens, square_feet: p.square_feet, available_now: p.available_now, possession_date: p.possession_date, description: p.description, parking_details: p.parking_details, monthly_rent: p.monthly_rent },
    { dens: 1, square_feet: 750, available_now: false, possession_date: '2027-01-15', description: 'Bright.\nQuiet.', parking_details: '1 underground spot, included', monthly_rent: 2400 }, 'plain numbers and the answers as chosen');
  const now = F.listingPayload({ ...form, availability: 'now' }, { feedback: true });
  assert.deepEqual([now.available_now, now.possession_date], [true, null], 'available immediately holds no date');
  const unsaid = F.listingPayload({ ...form, availability: '' }, { feedback: true });
  assert.deepEqual([unsaid.available_now, unsaid.possession_date], [null, null]);
  assert.equal(F.listingPayload({ ...form, parking_included: 'no' }, { feedback: true }).parking_details, null);
  assert.equal(F.listingPayload({ ...form, property_type: 'room', bedrooms: 'Private room', bathrooms: 'Shared' }, { feedback: true }).dens, null, 'a room saves no dens');
  for (const k of Object.keys(p)) assert.equal(/deposit/.test(k), false, `${k}: no deposit is sent`);
  // Before db/030: none of the new columns go, and the date is the Move in field's, as it was.
  const before = F.listingPayload(form, {});
  for (const k of ['dens', 'square_feet', 'available_now', 'description', 'parking_details']) assert.equal(k in before, false, `${k} is not sent before db/030`);
  assert.equal(before.possession_date, '2027-01-15');
  // A listing whose bedrooms still carry a den opens as the plain count and one den.
  const seeded = F.listingFormSeed({ address: 'x', property_type: 'condo_apartment', bedrooms: '1+den', dens: null });
  assert.deepEqual([seeded.bedrooms, seeded.dens], ['1', 1]);
  assert.equal(F.listingFormSeed({ address: 'x', bedrooms: '1+den' }).bedrooms, '1+den', 'and is left alone where the listing has no dens column');
  assert.deepEqual([F.listingFormSeed({ address: 'x', dens: null, available_now: true }).availability, F.listingFormSeed({ address: 'x', dens: null, possession_date: '2027-01-15' }).availability, F.listingFormSeed({ address: 'x', dens: null }).availability], ['now', 'date', '']);
  // An edit sends only what changed.
  const stored = F.listingStored({ address: '88 Bay Street', name: '88 Bay Street', monthly_rent: 2400, property_type: 'condo_apartment', bedrooms: '2', bathrooms: '1', dens: 1, square_feet: 750, available_now: null, possession_date: '2027-01-15', description: 'Bright.', parking_included: 'yes', parking_details: 'One spot', allows_pets: 'yes', landlord_name: 'Pat', landlord_email: 'pat@example.com', pref_ask_credit_report: false });
  assert.deepEqual(F.listingEditPayload({ ...stored, dens: 2 }, stored, { feedback: true }), { dens: 2 });
  assert.deepEqual(F.listingEditPayload({ ...stored, availability: 'now' }, stored, { feedback: true }), { available_now: true, possession_date: null });
  assert.deepEqual(F.listingEditPayload(stored, stored, { feedback: true }), {}, 'nothing changed, nothing sent: the stored credit ask is not switched on');
  // The Details fold of the listing page lists no deposit.
  assert.equal(boardRows({ deposit_last_month: 2400, deposit_key: 50, deposit_security: 1200, deposit_pet: 1200 }, 'ON').some(([k]) => /deposit/i.test(k)), false);
  const sheet = src('components/listings/ListingSetupModal.js');
  assert.match(sheet, /Ontario's Human Rights Code prohibits screening tenants on gender, age, family status, race, religion, disability, or receipt of public assistance\./, 'the HRTO warning is kept');
  assert.match(sheet, /do NOT include preferences about gender, age, family status, race, religion, disability, or income source/);
});

test('the apply page is sent the newer facts only by a database that has them', () => {
  const profile = { full_name: 'Sarah Chen', brokerage: 'Demo Realty', province: 'ON' };
  const base = { id: 'L1', name: '210 Carlaw Ave', address: '210 Carlaw Ave, Toronto', monthly_rent: 2600, bedrooms: '2', property_type: 'condo_apartment', bathrooms: '1', allows_pets: 'yes', parking_included: 'yes' };
  const before = inviteFromRow(base, profile);
  for (const k of ['dens', 'squareFeet', 'availableNow', 'availableFrom', 'description', 'parkingDetails']) assert.equal(k in before.unit, false, `${k} is absent before db/030`);
  assert.equal('asksPrepay' in before, false, 'and the apply form does not ask about paying upfront');
  const after = inviteFromRow({ ...base, dens: 1, square_feet: 750, available_now: true, possession_date: null, description: 'Bright.\nQuiet.', parking_details: '1 underground spot, included' }, profile);
  assert.deepEqual({ dens: after.unit.dens, squareFeet: after.unit.squareFeet, availableNow: after.unit.availableNow, availableFrom: after.unit.availableFrom, description: after.unit.description, parkingDetails: after.unit.parkingDetails },
    { dens: 1, squareFeet: 750, availableNow: true, availableFrom: null, description: 'Bright.\nQuiet.', parkingDetails: '1 underground spot, included' });
  assert.equal(after.asksPrepay, true);
  assert.equal(inviteFromRow({ ...base, parking_included: 'no', dens: null, parking_details: 'left over' }, profile).unit.parkingDetails, null, 'no details without parking');
  assert.equal(inviteFromRow({ ...base, property_type: 'room', dens: 2 }, profile).unit.dens, 0, 'a room has no dens');
  for (const k of Object.keys(after.unit)) assert.equal(/deposit/i.test(k), false, `${k}: no deposit reaches the apply page`);
  // No deposit on the apply page or the landlord report, in code.
  for (const f of ['pages/apply/[token].js', 'pages/r/[token].js', 'lib/reportSnapshot.js', 'lib/landlordReportPdf.js', 'lib/reportText.js', 'lib/inviteResolve.js']) assert.doesNotMatch(src(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join('\n'), /deposit_|Deposit\b/, `${f} shows no deposit`);
});

test('the offer to pay rent upfront on an application: optional, the tenant\'s own, never an input to Fit', () => {
  assert.equal(T.PREPAY_QUESTION, 'Months of rent you can pay upfront'); assert.deepEqual([...T.PREPAY_CHOICES], [1, 2, 3, 4, 5, 6, 12]);
  for (const [raw, want] of [['3', 3], [12, 12], ['', null], [null, null], [undefined, null], ['0', 0], [0, 0], [-1, null], [13, null], [2.5, null], ['many', null], [false, null]]) assert.equal(T.applicationPrepay(raw), want, String(raw));
  // The words: an offer, never a requirement, never a deposit.
  assert.doesNotMatch(T.PREPAY_QUESTION, /must|required|deposit/i); assert.match(PREPAY_NOTE, /Entirely your choice\. A landlord can’t require it/);
  assert.equal(prepayLine(3), 'Open to prepaying 3 months of rent'); assert.equal(prepayLine(1), 'Open to prepaying 1 month of rent'); assert.equal(PREPAY_LABEL, 'Offered by the tenant');
  assert.equal(T.EMPTY_FORM.prepayMonths, '', 'no offer until the tenant makes one');
  // Into the stored record, and back out for an edit.
  const base = { email: 'a@example.com', fullName: 'Priya Sharma', jobTitle: 'Nurse', employer: 'Sunnybrook', annualIncome: '85000' };
  const app = T.buildApplicationFromForm({ applicationNumber: 'RL-2026-TEST-A1A1', apartment: { estimatedRent: 2600 } }, { ...T.EMPTY_FORM, ...base, prepayMonths: '3' });
  assert.deepEqual(app.offer, { prepayMonths: 3 }); assert.equal(T.formFromApplication(app).prepayMonths, '3');
  assert.deepEqual(T.buildApplicationFromForm({}, { ...T.EMPTY_FORM, ...base }).offer, { prepayMonths: null }); assert.equal(T.formFromApplication({}).prepayMonths, '');
  assert.deepEqual(T.publicProfile(app).offer, { prepayMonths: 3 });
  // None is an answer of its own: 0, an explicit no, kept apart from no answer (null).
  const none = T.buildApplicationFromForm({ applicationNumber: 'RL-2026-TEST-B2B2' }, { ...T.EMPTY_FORM, ...base, prepayMonths: '0' });
  assert.deepEqual(none.offer, { prepayMonths: 0 }); assert.equal(T.formFromApplication(none).prepayMonths, '0'); assert.equal(kvAppToRow(none).prepay_months, 0, 'None is stored as 0');
  assert.equal(prepayLine(0), null, 'and 0 is never a line');
  // The realtor's applicant card: beside an application that says None, the shared profile is
  // drawn without the profile's own offer (the test stack cannot open a shared profile made in a
  // walk, so the two lines that do it are read here).
  assert.match(src('components/dashboard/ListingView.js'), /<SharedProfile linkId=\{a\.linkId\} hideOffer=\{!!a\.application && !notShared\(a\.application, 'prepay_months'\) && a\.application\.prepay_months === 0\} \/>/);
  assert.match(src('components/dashboard/SharedProfile.js'), /<SharedProfileView state=\{state\} onOpen=\{open\} busy=\{busy\} hideOffer=\{hideOffer\} /);
  assert.match(src('components/dashboard/SharedProfileView.js'), /\{!hideOffer && prepayLine\(state\.prepayMonths\) \? \(/);
  // The row: the column goes only with an offer, so a database before db/030 is never sent it.
  assert.equal(kvAppToRow(app).prepay_months, 3);
  assert.equal('prepay_months' in kvAppToRow({ ...app, offer: { prepayMonths: null } }), false); assert.equal('prepay_months' in kvAppToRow({ applicationNumber: 'RL-1' }), false);
  for (const bad of [-1, 13, '2.5', 'x', '']) assert.equal('prepay_months' in kvAppToRow({ ...app, offer: { prepayMonths: bad } }), false, String(bad));
  assert.ok(OPTIONAL_COLUMNS.includes('prepay_months')); assert.ok(UNSHARED_COLUMNS.includes('prepay_months'), 'a referred copy never carries it');
  // The submit route stores it by the same rule, and the profile never keeps it in its facts.
  assert.match(src('pages/api/generate.js'), /offer: \{ prepayMonths: applicationPrepay\(prepayMonths\) \},/);
  assert.equal(S.cleanFacts({ fullName: 'Priya Sharma', prepayMonths: '6' }).prepayMonths, '', 'an application\'s answer is never kept in a profile\'s facts');
  assert.equal(S.factsFromApplication(app).prepayMonths, '');
  // Fit: byte identical with and without the offer, and with and without every newer listing fact.
  const listing = { id: 'L1', monthly_rent: 2600, pref_rent_to_income_max_pct: 40, pref_requires_landlord_reference: true, pref_requires_employer_verification: true };
  const application = { full_name: 'Applicant', annual_income: 92000, employer: 'Employer', years_at_job: '3', prev_landlord_name: 'A. Owner', years_at_previous: 2 };
  const fit = (a, l) => JSON.stringify(computeFit({ application: a, listing: l, verification: null, confirmations: {}, now: Date.parse('2026-10-27T12:00:00Z') }));
  for (const m of [1, 6, 12]) assert.equal(fit({ ...application, prepay_months: m }, listing), fit(application, listing), `Fit does not move with an offer of ${m} months`);
  assert.equal(fit(application, { ...listing, dens: 2, square_feet: 750, available_now: true, description: 'Bright.', parking_details: 'One spot', parking_included: 'yes' }), fit(application, listing), 'nor with the listing\'s newer facts');
  for (const f of ['lib/fitScore.js', 'lib/deriveScorecard.js', 'lib/applicantAnalysis.js', 'lib/applicantSynthesis.js']) assert.doesNotMatch(src(f), /prepay|square_feet|available_now|parking_details|\bdens\b/, `${f} names none of them`);
});

test('the landlord report: the application\'s offer before the profile\'s, in the same words; the unit\'s newer facts', () => {
  const now = new Date('2026-11-30T17:00:00Z');
  const listing = { id: 'L1', name: '210 Carlaw Ave, Unit 4', address: '210 Carlaw Ave, Unit 4, Toronto', monthly_rent: 2600, bedrooms: '2', dens: 1, square_feet: 750, available_now: true, parking_included: 'yes', parking_details: '1 underground spot, included', landlord_name: 'Marco Rossi', pref_rent_to_income_max_pct: 40 };
  const applicant = (id, name, over = {}, extra = {}) => ({ linkId: id, decision_status: 'none', application: { id, full_name: name, annual_income: 90000, employer: 'Employer', job_title: 'Analyst', years_at_job: '3', ...over }, confirmations: {}, ...extra });
  const profile = { full_name: 'Sarah Chen', brokerage: 'Demo Realty' };
  const snap = buildSnapshot({ listing, profile, now, applicants: [
    applicant('J1', 'Applied Three', { prepay_months: 3 }),
    applicant('J2', 'Both Six', { prepay_months: 6 }, { tenantWords: { about: 'My own words.', prepayMonths: 3 } }),
    applicant('J3', 'Profile Two', {}, { tenantWords: { about: null, prepayMonths: 2 } }),
    applicant('J4', 'No Offer'),
    applicant('J6', 'None Over Profile', { prepay_months: 0 }, { tenantWords: { about: null, prepayMonths: 3 } }),
    applicant('J7', 'None With Words', { prepay_months: 0 }, { tenantWords: { about: 'A few words.', prepayMonths: 12 } }),
    applicant('J8', 'None Alone', { prepay_months: 0 }),
    applicant('J9', 'Unanswered', { prepay_months: null }, { tenantWords: { about: null, prepayMonths: 3 } }),
    applicant('J5', 'Referred Copy', { prepay_months: 4, referral_meta: { id: 'R1' }, profile_revision: 0 }),
  ] });
  const by = Object.fromEntries(snap.applicants.map((a) => [a.name, a.tenant]));
  assert.deepEqual(by['Applied Three'], { about: null, offer: 'Open to prepaying 3 months of rent', offerLabel: 'Offered by the tenant' }, 'the application\'s answer, with no profile shared');
  assert.equal(by['Both Six'].offer, 'Open to prepaying 6 months of rent', 'the application\'s answer comes before the profile\'s'); assert.equal(by['Both Six'].about, 'My own words.');
  assert.equal(by['Profile Two'].offer, 'Open to prepaying 2 months of rent', 'the profile\'s offer fills in when the application has none');
  // The three answers: 0 (None) shows nothing and the profile never fills in; null falls back to
  // the profile's offer; 1 to 12 shows the application's own.
  assert.equal(by['None Over Profile'], null, 'None on the application: the profile\'s offer of 3 months never shows');
  assert.deepEqual(by['None With Words'], { about: 'A few words.', offer: null, offerLabel: null }, 'None keeps the tenant\'s words and shows no offer');
  assert.equal(by['None Alone'], null);
  assert.equal(by['Unanswered'].offer, 'Open to prepaying 3 months of rent', 'no answer (null) falls back to the profile\'s offer');
  assert.equal(by['No Offer'], null); assert.equal(by['Referred Copy'], null, 'a referred copy does not carry the answer given to another realtor\'s listing');
  assert.doesNotMatch(JSON.stringify(snap), /Can prepay|deposit/i, 'always the tenant\'s offer in the tenant\'s terms, never a deposit');
  // The unit: the dens, and when it is available, its square footage and its parking.
  assert.equal(snap.listing.bedroomsLabel, '2 bed + den');
  assert.deepEqual(snap.listing.unitFacts, ['Available now', '750 sq ft', 'Parking: 1 underground spot, included']);
  assert.deepEqual(buildSnapshot({ listing: { ...listing, available_now: false, possession_date: '2027-01-15', square_feet: null, parking_included: 'no' }, profile, now, applicants: [] }).listing.unitFacts, ['Available Jan 15', 'No parking']);
  const { dens, square_feet, available_now, parking_details, ...old } = listing;
  const older = buildSnapshot({ listing: old, profile, now, applicants: [] });
  assert.equal('unitFacts' in older.listing, false, 'a listing read before db/030 has none of them'); assert.equal(older.listing.bedroomsLabel, '2 bed');
  // The PDF and the pasted text say the same.
  assert.equal(reportLines(snap).header.unitLine, '$2,600 per month · 2 bed + den · Available now · 750 sq ft · Parking: 1 underground spot, included');
  assert.equal(reportLines(older).header.unitLine, '$2,600 per month · 2 bed', 'a report frozen before this reads as it did');
  const pasted = reportText(snap);
  assert.match(pasted, /Applied Three[^\n]*\n(?:[^\n]*\n)*? {3}Offered by the tenant: open to prepaying 3 months of rent/);
  assert.equal((pasted.match(/Offered by the tenant/g) || []).length, 4, 'the three with an offer and the one with no answer and a profile offer; none of the three who chose None');
  for (const name of ['None Over Profile', 'None With Words', 'None Alone']) assert.doesNotMatch(pasted.split(`${name},`)[1].split(/\n\d+\. /)[0], /prepay/i, `${name}: nothing about prepaying in the pasted text`);
  for (const name of ['None Over Profile', 'None With Words', 'None Alone']) assert.equal((reportLines(snap).blocks.find((b) => b.name === name).tenant || []).some((line) => /prepay/i.test(line)), false, `${name}: nor in the PDF`);
  // The pasted text says the unit as the page and the PDF do, then the description; a report from before has neither.
  assert.equal(pasted.split('\n')[3], 'The unit: $2,600 per month · 2 bed + den · Available now · 750 sq ft · Parking: 1 underground spot, included');
  assert.equal(pasted.split('\n')[4], '', 'no description, no line for one');
  const described = reportText(buildSnapshot({ listing: { ...listing, description: '  Bright corner unit, steps to the streetcar.  ' }, profile, now, applicants: [] }));
  assert.deepEqual(described.split('\n').slice(3, 6), ['The unit: $2,600 per month · 2 bed + den · Available now · 750 sq ft · Parking: 1 underground spot, included', 'Bright corner unit, steps to the streetcar.', '']);
  assert.doesNotMatch(reportText(older), /The unit:/, 'a report frozen before db/030 reads as it did');
  assert.doesNotMatch(pasted, /[\u2013\u2014]| - /, 'no dash as punctuation');
  assert.ok(reportLines(snap).blocks.find((b) => b.name === 'Both Six').tenant.some((line) => line === 'Offered by the tenant: open to prepaying 6 months of rent'));
});

test('the name in two parts: split at the last space, and the three kept in step in one place', () => {
  assert.deepEqual(T.splitFullName('Maya Lee Okafor'), { firstName: 'Maya Lee', lastName: 'Okafor' });
  assert.deepEqual(T.splitFullName('Cher'), { firstName: 'Cher', lastName: '' }, 'one word goes to the first name');
  assert.deepEqual(T.splitFullName('  Ana   Maria  Silva '), { firstName: 'Ana Maria', lastName: 'Silva' }, 'runs of spaces count as one');
  assert.deepEqual(T.splitFullName(''), { firstName: '', lastName: '' }); assert.deepEqual(T.splitFullName(null), { firstName: '', lastName: '' });
  assert.equal(T.joinName('Maya', 'Okafor'), 'Maya Okafor'); assert.equal(T.joinName(' Maya ', ''), 'Maya'); assert.equal(T.joinName('', 'Okafor'), 'Okafor'); assert.equal(T.joinName('', ''), '');
  // Parts present: the full name is rebuilt from them. Parts absent: they are split from it.
  assert.deepEqual(T.withName({ fullName: 'Old Name', firstName: 'Maya', lastName: 'Okafor Lee', phone: '1' }), { fullName: 'Maya Okafor Lee', firstName: 'Maya', lastName: 'Okafor Lee', phone: '1' });
  assert.deepEqual(T.withName({ fullName: 'Maya Lee Okafor', employer: 'Shopify' }), { fullName: 'Maya Lee Okafor', employer: 'Shopify', firstName: 'Maya Lee', lastName: 'Okafor' });
  assert.deepEqual(T.withName({ fullName: '  Ana   Silva ' }), { fullName: '  Ana   Silva ', firstName: 'Ana', lastName: 'Silva' }, 'a full name is never rewritten by a split');
  assert.deepEqual(T.withName({ fullName: '', firstName: '', lastName: '' }), { fullName: '', firstName: '', lastName: '' });
  assert.equal(T.withName(null), null); assert.deepEqual(T.withName([]), []);
  // A save judged against what the profile held: a new full name with the parts as they were
  // (a page opened before the two fields) changes the name; a change to a part wins otherwise.
  const held = { fullName: 'Maya Okafor', firstName: 'Maya', lastName: 'Okafor' };
  assert.deepEqual(T.withName({ ...held, fullName: 'Maya Okafor Adeyemi' }, held), { fullName: 'Maya Okafor Adeyemi', firstName: 'Maya Okafor', lastName: 'Adeyemi' });
  assert.deepEqual(T.withName({ ...held, lastName: 'Adeyemi' }, held), { fullName: 'Maya Adeyemi', firstName: 'Maya', lastName: 'Adeyemi' });
  assert.deepEqual(T.withName({ ...held, lastName: 'Adeyemi', fullName: 'Something Else' }, held), { fullName: 'Maya Adeyemi', firstName: 'Maya', lastName: 'Adeyemi' }, 'the parts the form sent win over a full name that disagrees');
  assert.deepEqual(T.withName(held, held), held);
  // Every step is its own fixed point: nothing drifts on a second pass.
  for (const facts of [{ fullName: 'Maya Lee Okafor' }, { firstName: 'Maya', lastName: 'Okafor' }, { fullName: 'Cher' }, { fullName: 'A B', firstName: 'X', lastName: '' }]) assert.deepEqual(T.withName(T.withName(facts)), T.withName(facts));
  // The one place: the store calls it on every save and every read, and no other file builds a full name.
  const store = src('lib/tenantProfileStore.js');
  assert.match(store, /if \(profile\.facts\) profile\.facts = withName\(profile\.facts\);/, 'on every save');
  assert.match(store, /facts: p\.facts \? \{ \.\.\.withName\(p\.facts\), email: p\.email \} : null/, 'and on what the profile page reads');
  assert.deepEqual(S.cleanFacts({ fullName: 'Maya Lee Okafor' }).firstName, 'Maya Lee');
  assert.deepEqual([S.cleanFacts({ firstName: 'Maya', lastName: 'Okafor', fullName: 'stale' }).fullName, S.cleanFacts({ ...held, fullName: 'New Name Here' }, held).lastName], ['Maya Okafor', 'Here']);
  // An application keeps the two parts beside its full name (name-and-birthdate): the full name is
  // still first name, one space, last name, and it is the one the applications row reads.
  const app = T.buildApplicationFromForm({}, { ...T.EMPTY_FORM, email: 'a@example.com', fullName: 'Maya Okafor Lee', firstName: 'Maya', lastName: 'Okafor Lee', jobTitle: 'Nurse', employer: 'Sunnybrook', annualIncome: '85000' });
  assert.deepEqual(Object.keys(app.tenant).sort(), ['firstName', 'fullName', 'lastName', 'phone']); assert.equal(app.tenant.fullName, 'Maya Okafor Lee'); assert.equal(kvAppToRow(app).full_name, 'Maya Okafor Lee');
  assert.deepEqual([app.tenant.firstName, app.tenant.lastName], ['Maya', 'Okafor Lee'], 'the two parts as typed, a last name of two words whole');
  assert.equal(`${app.tenant.firstName} ${app.tenant.lastName}`, app.tenant.fullName, 'the full name is the first name, one space, the last name');
  assert.equal('firstName' in kvAppToRow(app) || 'first_name' in kvAppToRow(app) || 'last_name' in kvAppToRow(app), false, 'the applications row keeps the one full name');
  // A form that sends only the one name (a page from before the two fields) stores that name alone.
  const whole = T.buildApplicationFromForm({}, { ...T.EMPTY_FORM, email: 'a@example.com', fullName: 'Maya Okafor Lee', jobTitle: 'Nurse', employer: 'Sunnybrook', annualIncome: '85000' });
  assert.deepEqual(Object.keys(whole.tenant).sort(), ['fullName', 'phone']); assert.equal(whole.tenant.fullName, 'Maya Okafor Lee');
  assert.match(src('pages/apply/[token].js'), /firstName: String\(form\.firstName \|\| ''\)\.trim\(\), lastName: String\(form\.lastName \|\| ''\)\.trim\(\), fullName: joinName\(form\.firstName, form\.lastName\)/, 'the apply page sends the two parts and the full name they make');
  // The share's facts and the landlord report still read fullName: no whitelist changed.
  assert.doesNotMatch(src('lib/profileFacts.js'), /firstName|lastName/);
});

test('Leased, not Rented: every label a person reads, and the stored value untouched', () => {
  assert.equal(STAGES[5], 'Leased'); assert.equal(STAGES.includes('Rented'), false);
  assert.equal(listingStateLabel(LISTING_STATE.RENTED), 'Leased');
  assert.equal(LISTING_STATE.RENTED, 'rented'); assert.equal(LEGACY_LISTING_STATUS.RENTED, 'rented', 'the stored status and state are still rented');
  assert.equal(listingStateLine({ status: 'rented', closed_at: '2026-11-26T15:00:00Z', rented_link_id: null }, []), 'Leased · Nov 26');
  assert.equal(eventTitle({ type: 'applicant_not_selected', payload: { applicantName: 'Priya Sharma', listingName: '210 Carlaw Ave' } }), 'You let Priya Sharma know 210 Carlaw Ave was leased');
  assert.ok(isDestructive({ textContent: 'Mark as leased', getAttribute: () => null, hasAttribute: () => false, closest: () => null }) || /leased/.test(src('lib/motion.js').match(/const DESTRUCTIVE = .*/)[0]), 'Mark as leased is still treated as an act that cannot be undone lightly');
  // No page or component says Rented or "rent it" to a person any more.
  const said = /(>|'|"|`)(?:[^'"`<>{}\n]*\b)?(Rented|rent it)\b/;
  for (const f of ['components/dashboard/ListingCard.js', 'components/dashboard/ListingView.js', 'components/dashboard/HomeView.js', 'components/dashboard/board.js', 'components/dashboard/PeopleList.js', 'pages/apply/[token].js', 'lib/listingStateLine.js', 'lib/eventTypes.js']) {
    const lines = src(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\{\/\*)/.test(l) && said.test(l) && !/I have rented before/.test(l));
    assert.deepEqual(lines, [], `${f} still says Rented`);
  }
  assert.match(src('components/dashboard/ListingView.js'), />Mark as leased</); assert.match(src('pages/apply/[token].js'), /This unit has been leased\./);
});

test('db/030: one idempotent file, no dash, verified with its second run, and written down', () => {
  const sql = src('db/030-listing-feedback.sql');
  assert.equal(/[—–]/.test(sql), false, 'no dash in the SQL');
  for (const c of ['dens smallint', 'available_now boolean', 'description text', 'parking_details text', 'square_feet integer']) assert.match(sql, new RegExp(`ALTER TABLE public\\.listings ADD COLUMN IF NOT EXISTS ${c};`), c);
  assert.match(sql, /ALTER TABLE public\.applications ADD COLUMN IF NOT EXISTS prepay_months smallint;/);
  assert.doesNotMatch(sql, /ADD COLUMN IF NOT EXISTS parking_included|ALTER TABLE public\.tenant_profiles ADD COLUMN|DROP COLUMN|deposit_\w+ =/, 'parking_included is reused, tenant_profiles gains no column, no column is dropped and no deposit is touched');
  // One constraint is ever dropped: the offer's own check where an earlier copy of this file made it
  // 1 to 12, replaced in the same statement by 0 to 12 so that None (0) is kept.
  assert.deepEqual(sql.match(/DROP CONSTRAINT \w+/g), ['DROP CONSTRAINT applications_prepay_months_range']);
  // Whether the check found is the old one is decided by what it does (its own expression on the
  // value 0), never by comparing its text.
  assert.match(sql, /EXECUTE 'SELECT \(' \|\| held \|\| '\) IS NOT FALSE FROM \(SELECT 0::smallint AS prepay_months\) AS probe' INTO admits_none;/);
  assert.match(sql, /IF admits_none IS FALSE THEN\s+(?:--[^\n]*\n\s+)*ALTER TABLE public\.applications\s+DROP CONSTRAINT applications_prepay_months_range,/);
  assert.doesNotMatch(sql, /pg_get_constraintdef/, 'no comparison of the definition as text');
  assert.match(sql, /DROP CONSTRAINT applications_prepay_months_range,\s+ADD CONSTRAINT applications_prepay_months_range CHECK \(prepay_months IS NULL OR prepay_months BETWEEN 0 AND 12\);/);
  assert.equal((sql.match(/BETWEEN 1 AND 12/g) || []).length, 0, 'no check of 1 to 12 is ever made');
  for (const name of ['listings_dens_check', 'listings_description_check', 'listings_parking_details_check', 'listings_square_feet_check', 'applications_prepay_months_range']) {
    assert.match(sql, new RegExp(`IF NOT EXISTS \\(SELECT 1 FROM pg_constraint WHERE conname = '${name}' AND conrelid = 'public\\.(listings|applications)'::regclass\\) THEN\\s+ALTER TABLE public\\.(listings|applications) ADD CONSTRAINT ${name} CHECK`), `${name} is added only when absent by name`);
    assert.match(src('db/schema-reference.sql'), new RegExp(name), `db/schema-reference.sql documents ${name}`);
  }
  // None of its constraint names is one production already holds on these tables.
  for (const held of ['listings_status_check', 'listings_allows_smoking_check', 'listings_parking_included_check', 'listings_allows_pets_check', 'listings_property_type_check', 'listings_pets_note_check', 'listings_rent_share_cap_check', 'applications_prefill_source_check', 'applications_prefill_profile_pair', 'applications_prefill_record_whole', 'tenant_profiles_no_fit_result']) assert.equal(new RegExp(`ADD CONSTRAINT ${held}\\b`).test(sql), false, `${held} is not added again`);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.tenant_name_split_030/); assert.match(sql, /ALTER TABLE public\.tenant_name_split_030 ENABLE ROW LEVEL SECURITY;/); assert.match(sql, /REVOKE ALL ON public\.tenant_name_split_030 FROM anon, authenticated;/);
  assert.doesNotMatch(sql, /CREATE POLICY/, 'no policy: service role only');
  assert.match(sql, /INSERT INTO public\.listing_details_028_changes/, 'each den change is recorded where db/028 records its own');
  const verify = src('scripts/verify-migrations.mjs');
  assert.match(verify, /m030: 'db\/030-listing-feedback\.sql'/); assert.match(verify, /await run030\(db, 'A26'\);/); assert.match(verify, /\(030 again\)/, 'the second run is checked');
  assert.match(src('db/schema-reference.sql'), /tenant_name_split_030/);
});
