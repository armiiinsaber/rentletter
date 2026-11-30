// lib/numberFormat.js  PURE, isomorphic. Money and counts as a person types them, in one place.
// Every input in the app that takes an amount or a count shows it formatted while it is typed:
// thousands separators, a dollar sign for money, no decimals unless the field takes cents. The value
// the form holds and the server stores stays a plain number, as a string of digits ('85000', or
// '1234.5' where cents are taken). The input itself is components/ui.js NumberInput, which calls
// formatTyped on every keystroke and puts the caret back where the person left it.
//
//   plainNumber(text, { cents })            what was typed, as the plain number: '' | '85000' | '12.5'
//   formatNumber(plain, { money, cents })   the plain number as it is shown: '' | '85,000' | '$85,000'
//   formatTyped(text, caret, opts)          -> { text, caret, plain }: the field after a keystroke
//   numberInputMode({ cents })              the phone keyboard: 'numeric', or 'decimal' with cents
//   monthlyOf(annual), monthlyLine(annual)  a yearly amount by the month: 7083, 'About $7,083 a month'

const GROUP = /\B(?=(\d{3})+(?!\d))/g;
const group = (digits) => digits.replace(GROUP, ',');
// Leading zeros go ('007' is 7); a lone zero stays.
const whole = (digits) => digits.replace(/^0+(?=\d)/, '');

export function plainNumber(text, { cents = false } = {}) {
  const raw = String(text == null ? '' : text);
  if (!cents) return whole(raw.replace(/[^\d]/g, ''));
  // One decimal point and two places at most. A point typed first reads '0.'.
  const kept = raw.replace(/[^\d.]/g, '');
  const at = kept.indexOf('.');
  if (at < 0) return whole(kept);
  const int = whole(kept.slice(0, at).replace(/\./g, ''));
  const frac = kept.slice(at + 1).replace(/\./g, '').slice(0, 2);
  return `${int || '0'}.${frac}`;
}

export function formatNumber(plain, { money = false, cents = false } = {}) {
  const p = plainNumber(plain, { cents });
  if (!p) return '';
  const at = p.indexOf('.');
  const shown = at < 0 ? group(p) : `${group(p.slice(0, at))}${p.slice(at)}`;
  return money ? `$${shown}` : shown;
}

// The characters of a field that are the number itself: the digits, and the point where cents are taken.
const counts = (ch, cents) => (ch >= '0' && ch <= '9') || (cents && ch === '.');

// The field after a keystroke. text is what the input holds now and caret where its caret is; the
// answer is the formatted text and the caret in it, after the same number of digits it stood after
// before, so a separator that arrives or goes never moves the caret off the digit being typed.
export function formatTyped(text, caret, { money = false, cents = false } = {}) {
  const raw = String(text == null ? '' : text);
  const at = Math.max(0, Math.min(raw.length, Number.isFinite(caret) ? caret : raw.length));
  const plain = plainNumber(raw, { cents });
  const shown = formatNumber(plain, { money, cents });
  // How many of the kept characters stand before the caret. Zeros the number drops from its start
  // are not counted, and neither is a second point.
  const before = plainNumber(raw.slice(0, at), { cents });
  let want = before.length;
  if (cents && before === '0.' && !/\d/.test(raw.slice(0, at))) want = plain.startsWith('0.') ? 2 : 0;
  if (want > plain.length) want = plain.length;
  let seen = 0; let pos = money && shown ? 1 : 0;
  for (let i = 0; i < shown.length && seen < want; i++) {
    if (counts(shown[i], cents)) seen += 1;
    pos = i + 1;
  }
  return { text: shown, caret: Math.min(pos, shown.length), plain };
}

export const numberInputMode = ({ cents = false } = {}) => (cents ? 'decimal' : 'numeric');

// A yearly amount by the month, rounded to the dollar; null when there is no amount.
export function monthlyOf(annual) {
  const n = Number(plainNumber(annual, { cents: true }));
  return Number.isFinite(n) && n > 0 ? Math.round(n / 12) : null;
}
export const monthlyLine = (annual) => { const m = monthlyOf(annual); return m == null ? '' : `About ${formatNumber(String(m), { money: true })} a month`; };
