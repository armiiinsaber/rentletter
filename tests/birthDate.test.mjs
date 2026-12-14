// The date of birth's three selects (components/apply/birthDate.js, drawn by
// components/apply/fields.js DobField): the months by name, the days each month holds with the
// leap years, the years on offer from the youngest age the age rule admits back a hundred years,
// the one value the forms keep (YYYY-MM-DD, as the date field before it gave), and the day alone
// cleared when a change leaves it without a month to be in.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const B = await import('../components/apply/birthDate.js');
const A = await import('../lib/applyAge.js');

test('the months are the twelve names, January first', () => {
  assert.deepEqual([...B.MONTHS], ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
});

test('the day list follows the month', () => {
  const last = (m, y) => { const d = B.dayChoices(m, y); assert.equal(d[0], 1, `month ${m}: the days start at 1`); assert.deepEqual(d, Array.from({ length: d.length }, (_, i) => i + 1), `month ${m}: every day in order`); return d[d.length - 1]; };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => last(m, 2001)), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], 'each month of a year that is not a leap year');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => last(String(m), '2004')), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], 'each month of a leap year, read from the selects own strings');
  assert.equal(last('', ''), 31, 'no month chosen: 31 days, so no real day is hidden');
  assert.equal(last('', '2001'), 31, 'a year and no month: 31 days');
});

test('February follows the leap years', () => {
  assert.equal(B.daysInMonth(2, 2004), 29, '2004 is a leap year');
  assert.equal(B.daysInMonth(2, 2001), 28, '2001 is not');
  assert.equal(B.daysInMonth(2, 1900), 28, '1900 is not: a century not divisible by 400');
  assert.equal(B.daysInMonth(2, 2000), 29, '2000 is: a century divisible by 400');
  assert.equal(B.daysInMonth(2, 2100), 28, '2100 is not');
  assert.equal(B.daysInMonth(2, ''), 29, 'no year chosen yet: the 29th stays on offer');
  assert.deepEqual([1900, 1996, 2000, 2001, 2024, 2100].map(B.isLeapYear), [false, true, true, false, true, false]);
});

test('a change that leaves the day without a month clears the day and nothing else', () => {
  assert.deepEqual(B.changePart({ month: '1', day: '31', year: '1990' }, 'month', '4'), { month: '4', day: '', year: '1990' }, 'the 31st, January to April');
  assert.deepEqual(B.changePart({ month: '1', day: '30', year: '1990' }, 'month', '4'), { month: '4', day: '30', year: '1990' }, 'the 30th stays in April');
  assert.deepEqual(B.changePart({ month: '2', day: '29', year: '2004' }, 'year', '2001'), { month: '2', day: '', year: '2001' }, 'the 29th of February, a leap year to one that is not');
  assert.deepEqual(B.changePart({ month: '2', day: '29', year: '2004' }, 'year', '2000'), { month: '2', day: '29', year: '2000' }, 'the 29th of February, one leap year to another');
  assert.deepEqual(B.changePart({ month: '2', day: '29', year: '' }, 'year', '1999'), { month: '2', day: '', year: '1999' }, 'the 29th chosen before the year');
  assert.deepEqual(B.changePart({ month: '3', day: '31', year: '1990' }, 'month', '2'), { month: '2', day: '', year: '1990' }, 'the 31st, March to February');
  assert.deepEqual(B.changePart({ month: '3', day: '31', year: '1990' }, 'month', ''), { month: '', day: '31', year: '1990' }, 'the month put back to nothing: the day stays');
  assert.deepEqual(B.changePart({ month: '', day: '', year: '' }, 'day', '31'), { month: '', day: '31', year: '' }, 'the day chosen first');
  assert.deepEqual(B.changePart({ month: '', day: '31', year: '' }, 'month', '6'), { month: '6', day: '', year: '' }, 'then a month of 30 days');
  const before = Object.freeze({ month: '1', day: '31', year: '1990' });
  B.changePart(before, 'month', '4');
  assert.deepEqual(before, { month: '1', day: '31', year: '1990' }, 'the choices passed in are not changed');
});

test('the years start at the youngest age the age rule admits and run back a hundred years, newest first', () => {
  const y = B.yearChoices(2026, 16);
  assert.equal(y[0], 2010, 'the newest year: 16 years back');
  assert.equal(y[y.length - 1], 1910, 'the oldest: a hundred years before it');
  assert.equal(y.length, 101);
  assert.deepEqual(y, [...y].sort((a, b) => b - a), 'newest first, none twice');
  assert.equal(new Set(y).size, y.length);
  // The youngest age, from the rule itself (lib/applyAge.js): the s. 4 age where it is asked, the age of majority elsewhere.
  const young = (province, role) => B.youngestAge(A.ageRuleFor(province, role), A.S4_MIN_AGE);
  assert.equal(young('ON', A.AGE_ROLE.APPLICANT), 16, 'Ontario, the applicant: 16, with the s. 4 question');
  assert.equal(young('ON', A.AGE_ROLE.CO_APPLICANT), 16, 'Ontario, a co applicant: 16');
  assert.equal(young('ON', A.AGE_ROLE.GUARANTOR), 18, 'Ontario, a guarantor: 18');
  assert.equal(young('BC', A.AGE_ROLE.APPLICANT), 19, 'British Columbia, the applicant: 19');
  assert.equal(young('BC', A.AGE_ROLE.CO_APPLICANT), 19, 'British Columbia, a co applicant: 19');
  assert.equal(young('BC', A.AGE_ROLE.GUARANTOR), 19, 'British Columbia, a guarantor: 19');
  assert.equal(B.yearChoices(2026, young('BC', A.AGE_ROLE.APPLICANT))[0], 2007);
});

test('the value is the one the date field gave: YYYY-MM-DD, and nothing until all three are chosen', () => {
  assert.equal(B.isoFromParts({ month: '3', day: '2', year: '1994' }), '1994-03-02', 'padded as a date field writes it');
  assert.equal(B.isoFromParts({ month: '12', day: '31', year: '1990' }), '1990-12-31');
  assert.equal(B.isoFromParts({ month: '2', day: '29', year: '2004' }), '2004-02-29');
  for (const p of [{ month: '', day: '2', year: '1994' }, { month: '3', day: '', year: '1994' }, { month: '3', day: '2', year: '' }, { month: '', day: '', year: '' }, null, undefined]) assert.equal(B.isoFromParts(p), '', `not all three: ${JSON.stringify(p)}`);
  assert.equal(B.isoFromParts({ month: '2', day: '29', year: '2001' }), '', 'a day the month does not hold is no date');
  assert.equal(B.isoFromParts({ month: '4', day: '31', year: '1990' }), '');
  assert.equal(B.isoFromParts({ month: '13', day: '1', year: '1990' }), '');
  assert.deepEqual(B.partsFromIso('1994-03-02'), { month: '3', day: '2', year: '1994' });
  for (const v of ['', null, undefined, '1994-3-2', 'March 2', '19940302']) assert.deepEqual(B.partsFromIso(v), { month: '', day: '', year: '' }, `not a date: ${v}`);
  for (const iso of ['1994-03-02', '2004-02-29', '1926-12-31', '2008-01-01']) assert.equal(B.isoFromParts(B.partsFromIso(iso)), iso, `${iso} there and back`);
  // The age rule reads the value as it always has.
  const T = new Date(); const z = (v) => String(v).padStart(2, '0');
  const thirty = B.isoFromParts({ month: String(T.getMonth() + 1), day: String(T.getDate() === 29 && T.getMonth() === 1 ? 28 : T.getDate()), year: String(T.getFullYear() - 30) });
  assert.match(thirty, new RegExp(`^${T.getFullYear() - 30}-${z(T.getMonth() + 1)}-\\d\\d$`));
  assert.equal(A.ageBand({ dateOfBirth: thirty }, A.ageRuleFor('ON', A.AGE_ROLE.APPLICANT)), 'of_age', 'a date chosen with the selects passes the age rule as a typed one did');
  assert.equal(A.ageBand({ dateOfBirth: B.isoFromParts({ month: '3', day: '', year: '1994' }) }, A.ageRuleFor('ON', A.AGE_ROLE.APPLICANT)), null, 'two of three chosen: no date entered, so the rule asks for it');
});
