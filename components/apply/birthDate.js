// components/apply/birthDate.js  PURE, no React. The lists and the arithmetic behind the date of
// birth's three selects (components/apply/fields.js DobField): the months by name, the days a
// month holds, the years on offer, and the way between the three choices and the one value the
// forms have always kept, YYYY-MM-DD. The age rule itself is lib/applyAge.js and is not read here
// beyond the youngest age it admits, which the caller passes in.
export const MONTHS = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
// How far back the years run from the newest one.
export const YEARS_BACK = 100;

const whole = (v) => { const n = Number(v); return v !== '' && v != null && Number.isInteger(n) ? n : null; };
export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// The days of a month: 31 while no month is chosen, and February keeps its 29th until a year that
// is not a leap year is chosen, so the order the three are picked in never hides a real day.
export function daysInMonth(month, year) {
  const m = whole(month); const y = whole(year);
  if (m == null || m < 1 || m > 12) return 31;
  if (m === 2) return y == null || isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}
// The day select's choices for the month and the year chosen so far: 1 up to the month's last day.
export const dayChoices = (month, year) => Array.from({ length: daysInMonth(month, year) }, (_, i) => i + 1);

// The year select's choices, newest first: from the year in which someone of the youngest age the
// rule admits was born, back YEARS_BACK years.
export function yearChoices(thisYear, youngestAge) {
  const newest = Number(thisYear) - Number(youngestAge);
  return Array.from({ length: YEARS_BACK + 1 }, (_, i) => newest - i);
}

// The youngest age a form's age rule admits (lib/applyAge.js ageRuleFor): the age at which the s. 4
// question is asked where the rule has one, the age of majority anywhere else.
export const youngestAge = (rule, s4MinAge) => (rule && rule.s4 ? s4MinAge : rule ? rule.majority : 18);

// The three choices as the selects hold them: strings, '' for nothing chosen.
export const EMPTY_PARTS = Object.freeze({ month: '', day: '', year: '' });
// YYYY-MM-DD to the three choices; anything else is nothing chosen.
export function partsFromIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso == null ? '' : iso));
  if (!m) return { ...EMPTY_PARTS };
  return { year: String(Number(m[1])), month: String(Number(m[2])), day: String(Number(m[3])) };
}
// The three choices to YYYY-MM-DD, or '' until all three are chosen and name a real day.
export function isoFromParts(parts) {
  const p = parts || EMPTY_PARTS;
  const y = whole(p.year); const m = whole(p.month); const d = whole(p.day);
  if (y == null || m == null || d == null || m < 1 || m > 12 || d < 1 || d > daysInMonth(m, y)) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// One select changed. The day is cleared, and only the day, when the month or the year now chosen
// has no such day (the 31st of April, the 29th of February in a year that is not a leap year).
export function changePart(parts, key, value) {
  const next = { ...EMPTY_PARTS, ...(parts || {}), [key]: value == null ? '' : String(value) };
  const d = whole(next.day);
  if (d != null && d > daysInMonth(next.month, next.year)) next.day = '';
  return next;
}
