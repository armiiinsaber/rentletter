// The name in two parts (lib/tenantProfile.js splitFullName, joinName, withName): the full name is
// the first name, one space, then the last name; a name that was only ever stored whole is split
// at its last space when a form opens it; and two parts that were typed are kept as typed, so an
// accent, an apostrophe, a hyphen and a last name of several words all come back as they went in.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { splitFullName, joinName, withName, nameFromForm, namePartsOf, namePartErrors, NAME_MAX } = await import('../lib/tenantProfile.js');
const { nameOnDocMatches } = await import('../lib/documentAuthority.js');
const { partyRowFromForm, partyFormErrors } = await import('../lib/parties.js');
const { PARTY_ROLE } = await import('../lib/application-state.js');

// first, last, the full name they make.
const TYPED = [
  ['José', 'García', 'José García'],
  ['Siobhán', "O'Brien", "Siobhán O'Brien"],
  ['Anne', 'Smith Jones', 'Anne Smith Jones'],
  ['Jan', 'van der Berg', 'Jan van der Berg'],
  ['Mary-Jane', 'Smith-Jones', 'Mary-Jane Smith-Jones'],
  ['Zoë', 'D’Angelo', 'Zoë D’Angelo'],
];

test('joining: first name, one space, last name', () => {
  for (const [first, last, full] of TYPED) assert.equal(joinName(first, last), full, `${first} + ${last}`);
  assert.equal(joinName('  José ', ' García  '), 'José García', 'the spaces around each part are dropped');
  assert.equal(joinName('Jan', 'van  der   Berg'), 'Jan van der Berg', 'a run of spaces inside a part is one space');
  assert.equal(joinName('José', ''), 'José', 'a first name alone has no space after it');
  assert.equal(joinName('', "O'Brien"), "O'Brien", 'a last name alone has no space before it');
  assert.equal(joinName('', ''), '');
  assert.equal(joinName(null, undefined), '');
});

test('splitting a name stored whole: at the last space', () => {
  assert.deepEqual(splitFullName('José García'), { firstName: 'José', lastName: 'García' });
  assert.deepEqual(splitFullName("Siobhán O'Brien"), { firstName: 'Siobhán', lastName: "O'Brien" }, 'an apostrophe is part of the word');
  assert.deepEqual(splitFullName('Mary-Jane Smith-Jones'), { firstName: 'Mary-Jane', lastName: 'Smith-Jones' }, 'a hyphen is part of the word');
  assert.deepEqual(splitFullName('Anne Smith Jones'), { firstName: 'Anne Smith', lastName: 'Jones' }, 'three words: the last one is the last name');
  assert.deepEqual(splitFullName('Jan van der Berg'), { firstName: 'Jan van der', lastName: 'Berg' }, 'four words: the last one is the last name, for the person to put right in the two fields');
  assert.deepEqual(splitFullName('José'), { firstName: 'José', lastName: '' }, 'one word is the first name whole');
  assert.deepEqual(splitFullName("O'Brien"), { firstName: "O'Brien", lastName: '' });
  assert.deepEqual(splitFullName('  José   García '), { firstName: 'José', lastName: 'García' }, 'spaces around and between count once');
  for (const v of ['', '   ', null, undefined]) assert.deepEqual(splitFullName(v), { firstName: '', lastName: '' }, `nothing: ${JSON.stringify(v)}`);
});

test('split then join gives the full name back, whatever it holds', () => {
  for (const [, , full] of TYPED) { const { firstName, lastName } = splitFullName(full); assert.equal(joinName(firstName, lastName), full, full); }
});

test('two parts that were typed are kept as typed, and the full name follows them', () => {
  for (const [first, last, full] of TYPED) {
    assert.deepEqual(withName({ firstName: first, lastName: last }), { firstName: first, lastName: last, fullName: full }, full);
    // A full name left over from before does not win over the two parts.
    assert.deepEqual(withName({ firstName: first, lastName: last, fullName: 'Someone Else' }), { firstName: first, lastName: last, fullName: full }, `${full}, over an older full name`);
  }
  // The two the last space would get wrong stay right once they are typed in two fields.
  assert.equal(withName({ firstName: 'Anne', lastName: 'Smith Jones' }).lastName, 'Smith Jones');
  assert.equal(withName({ firstName: 'Jan', lastName: 'van der Berg' }).lastName, 'van der Berg');
});

test('a record with only a full name is split for the form and its full name is left as it was', () => {
  for (const [, , full] of TYPED) {
    const got = withName({ fullName: full, phone: '4165550142' });
    assert.equal(got.fullName, full, `${full}: the stored name is not rewritten`);
    assert.deepEqual({ firstName: got.firstName, lastName: got.lastName }, splitFullName(full));
    assert.equal(got.phone, '4165550142', 'nothing else in the record changes');
  }
  const stored = Object.freeze({ fullName: 'Jan van der Berg' });
  withName(stored);
  assert.deepEqual(stored, { fullName: 'Jan van der Berg' }, 'the record passed in is not changed');
});

test('the name a form sent: the two parts as typed and the full name they make, cut to the old 120 characters', () => {
  for (const [first, last, full] of TYPED) assert.deepEqual(nameFromForm({ firstName: first, lastName: last }), { fullName: full, firstName: first, lastName: last, parts: true }, full);
  assert.deepEqual(nameFromForm({ firstName: ' José ', lastName: ' van  der Berg ', fullName: 'stale' }), { fullName: 'José van der Berg', firstName: 'José', lastName: 'van der Berg', parts: true }, 'tidied, and the parts win over a full name that disagrees');
  // A form from before the two fields: the one name, untouched, and no part stored.
  assert.deepEqual(nameFromForm({ fullName: 'Jan van der Berg' }), { fullName: 'Jan van der Berg', firstName: '', lastName: '', parts: false });
  assert.deepEqual(nameFromForm({}), { fullName: '', firstName: '', lastName: '', parts: false });
  assert.deepEqual(nameFromForm(null), { fullName: '', firstName: '', lastName: '', parts: false });
  // A stored name the two parts still spell is kept exactly as stored; one they no longer spell is rebuilt.
  assert.equal(nameFromForm({ firstName: 'Jan van der', lastName: 'Berg' }, { kept: 'Jan  van der Berg' }).fullName, 'Jan  van der Berg', 'never rewritten by a save that did not change it');
  assert.equal(nameFromForm({ firstName: 'Jan', lastName: 'van der Berg' }, { kept: 'Jan van der Berg' }).fullName, 'Jan van der Berg');
  assert.equal(nameFromForm({ firstName: 'Johanna', lastName: 'van der Berg' }, { kept: 'Jan van der Berg' }).fullName, 'Johanna van der Berg');
  // The limits: 60 and 59, which with the space between is the 120 a full name was always cut to.
  assert.deepEqual([NAME_MAX.first, NAME_MAX.last, NAME_MAX.full, NAME_MAX.first + 1 + NAME_MAX.last], [60, 59, 120, 120]);
  const long = nameFromForm({ firstName: 'é'.repeat(80), lastName: 'ñ'.repeat(80) });
  assert.deepEqual([long.firstName.length, long.lastName.length, long.fullName.length], [60, 59, 120]);
  assert.equal(long.fullName, `${'é'.repeat(60)} ${'ñ'.repeat(59)}`);
  // Another pair of keys, for a co tenant.
  assert.deepEqual(nameFromForm({ coApplicantFirstName: 'Anne', coApplicantLastName: 'Smith Jones' }, { first: 'coApplicantFirstName', last: 'coApplicantLastName', full: 'coApplicantName' }), { fullName: 'Anne Smith Jones', firstName: 'Anne', lastName: 'Smith Jones', parts: true });
});

test('a form opened on a record: the parts as stored, or a name stored whole split at its last space', () => {
  assert.deepEqual(namePartsOf({ fullName: 'Jan van der Berg', firstName: 'Jan', lastName: 'van der Berg' }), { firstName: 'Jan', lastName: 'van der Berg' }, 'stored parts are read as stored');
  assert.deepEqual(namePartsOf({ fullName: 'Jan van der Berg' }), { firstName: 'Jan van der', lastName: 'Berg' }, 'a name stored whole: its last word is the last name');
  assert.deepEqual(namePartsOf({ fullName: "Siobhán O'Brien", firstName: null, lastName: null }), { firstName: 'Siobhán', lastName: "O'Brien" }, 'null columns (a row from before db/038) are no parts');
  assert.deepEqual(namePartsOf({ fullName: 'José' }), { firstName: 'José', lastName: '' });
  for (const v of [null, undefined, {}, { fullName: '' }]) assert.deepEqual(namePartsOf(v), { firstName: '', lastName: '' });
});

test('both parts are required, and every kind of name passes', () => {
  for (const [first, last] of TYPED) assert.deepEqual(namePartErrors({ firstName: first, lastName: last }), {}, `${first} ${last}`);
  assert.deepEqual(namePartErrors({ firstName: 'José', lastName: '' }), { lastName: 'Last name is required.' });
  assert.deepEqual(namePartErrors({ firstName: '  ', lastName: "O'Brien" }), { firstName: 'First name is required.' });
  assert.deepEqual(namePartErrors({}), { firstName: 'First name is required.', lastName: 'Last name is required.' });
  // A co applicant's or a guarantor's own form (lib/parties.js): the same rule in its own words.
  const base = { annualIncome: '64000' };
  assert.deepEqual(partyFormErrors({ ...base, firstName: 'Anne', lastName: 'Smith Jones' }, PARTY_ROLE.CO_APPLICANT), {});
  assert.deepEqual(partyFormErrors({ ...base, firstName: 'Anne', lastName: '' }, PARTY_ROLE.CO_APPLICANT), { lastName: 'Your last name, as on your ID.' });
  assert.deepEqual(partyFormErrors({ ...base, firstName: '', lastName: 'Jones' }, PARTY_ROLE.CO_APPLICANT), { firstName: 'Your first name, as on your ID.' });
  assert.deepEqual(partyFormErrors({ ...base, fullName: 'Anne Smith Jones' }, PARTY_ROLE.CO_APPLICANT), {}, 'a form from before the two fields is taken with its one name');
  assert.deepEqual(partyFormErrors({ ...base }, PARTY_ROLE.CO_APPLICANT), { fullName: 'Your full name, as on your ID.' });
  // The row it writes: the full name in the old format, the two parts beside it.
  for (const [first, last, full] of TYPED) {
    const row = partyRowFromForm({ ...base, firstName: first, lastName: last, fullName: full }, PARTY_ROLE.CO_APPLICANT);
    assert.deepEqual([row.full_name, row.first_name, row.last_name], [full, first, last], full);
  }
  const whole = partyRowFromForm({ ...base, fullName: 'Anne Smith Jones' }, PARTY_ROLE.CO_APPLICANT);
  assert.equal(whole.full_name, 'Anne Smith Jones'); assert.equal('first_name' in whole || 'last_name' in whole, false, 'a form with the one name leaves the two columns alone');
});

test('the name on a credit report still matches the full name the two parts make', () => {
  for (const [first, last, full] of TYPED) {
    const built = nameFromForm({ firstName: first, lastName: last }).fullName;
    assert.equal(nameOnDocMatches(built, full), true, `${full}: a report in that name matches`);
    assert.equal(nameOnDocMatches(built, full.toUpperCase()), nameOnDocMatches(full, full.toUpperCase()), `${full}: and reads a report in capitals as the one full name always did`);
    assert.equal(nameOnDocMatches(built, 'Someone Else Entirely'), false, `${full}: a report in another name does not`);
  }
});
