// lib/sourceCheck/words.js  Every word of the source check, for the founder's panel and the
// realtor's item. Pure: no database, no browser, no network.
//
// A finding's sentence is written here, by this file, from a fixed list: the model answers in
// codes (which kind of finding, how sure, which page, which number) and never in words that are
// kept. So no text from a web page, and none from the model, is ever stored or shown.
//
// Never in any of it: the words on BANNED_WORDS, a dash as punctuation, the name of a province,
// or anything about the tenant (tests/sourceCheckWords.test.mjs).
// The edit check's own list (lib/documentCheck/rules.js), where the words are spelled in halves so
// that no file of the app writes them.
export { BANNED_WORDS } from '../documentCheck/rules.js';

export const SOURCE_LABEL = 'Source check';
export const PARTIES = Object.freeze(['employer', 'landlord']);
export const PARTY_WORD = Object.freeze({ employer: 'Employer', landlord: 'Previous landlord' });
export const CONFIDENCES = Object.freeze(['found', 'partial', 'not_found']);
export const CONFIDENCE_WORD = Object.freeze({ found: 'Found', partial: 'Partly found', not_found: 'Not found' });

// What the model may answer about each of the two, by code.
export const KINDS = Object.freeze({
  employer: Object.freeze(['registered', 'website', 'phone']),
  landlord: Object.freeze(['business_at_address', 'phone']),
});
// What the server adds itself, never the model.
export const SERVER_KINDS = Object.freeze(['phone_match', 'phone_mismatch', 'not_researched']);

export const MISMATCH_LINE = "The number given doesn't match the business's public number.";
export const MATCH_LINE = "The number given matches the business's public number.";
export const PRIVATE_LINE = 'Private landlord, not researched';
export const NOT_RESEARCHED = Object.freeze({
  private_landlord: PRIVATE_LINE,
  no_landlord: 'No previous landlord named, so none was researched.',
  no_employer: 'No employer named, so none was researched.',
  own_name: "The employer's name is the applicant's own, so it was not researched.",
});

// The state of a check's source check, in one line.
export const RUN_LINES = Object.freeze({
  none: 'No source check has run for this check yet.',
  running: 'The source check is running. It takes up to a minute.',
  failed: "Source check didn't complete",
  daily_limit: 'Not run, daily limit',
});
export const WORK_AS_TODAY = 'Work the check as today.';
export const PANEL_COPY = Object.freeze({
  intro: 'Looked up in public sources before you call. Open the source before you rely on a line.',
  use: 'Use this number',
  used: 'In use',
  again: 'Run again',
  first: 'Run source check',
  reload: 'Reload',
  numbers: 'Numbers found in public sources',
  noNumbers: 'No public number was found.',
  source: 'Source',
});
export const ITEM_COPY = Object.freeze({
  intro: 'What public sources said about the employer and the previous landlord, looked up before Rentletter called.',
  called: 'Numbers called',
  noCall: 'No number on record',
  source: 'Source',
});
// Where a called number came from, as the realtor reads it. The same two words the Rentletter
// check uses (lib/verification/questions.js PHONE_SOURCES).
export const CALLED_SOURCE = Object.freeze({ applicant: 'From the applicant', independent: 'Found independently' });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "2019", or "March 2026" when the month is known. '' for anything else.
export function registeredWords(registered) {
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(String(registered || ''));
  if (!m) return '';
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : '';
  return month ? `${month} ${m[1]}` : m[1];
}
// Whether a registration falls in the last 12 months. With a month, by the month; with a year
// alone, only when it is this year.
export function registeredLately(registered, now = Date.now()) {
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(String(registered || ''));
  if (!m) return false;
  const d = new Date(now); const y = d.getUTCFullYear(); const mo = d.getUTCMonth() + 1;
  if (!m[2]) return Number(m[1]) === y;
  const months = (y - Number(m[1])) * 12 + (mo - Number(m[2]));
  return months >= 0 && months <= 12;
}

// The sentence of one finding the model answered, by its codes. '' when the codes are not a
// finding this file knows.
export function statementFor({ party, kind, confidence, phone = '', registered = '' }, now = Date.now()) {
  if (party === 'employer' && kind === 'registered') {
    if (confidence === 'not_found') return 'No registered business by this name was found.';
    const when = registeredWords(registered);
    const head = confidence === 'found' ? 'A registered business by this name was found' : 'A registered business by a similar name was found';
    const line = when ? `${head}, registered about ${when}.` : `${head}.`;
    // Said plainly, as a fact about the date and nothing more.
    return registeredLately(registered, now) ? `${line} That is within the last 12 months.` : line;
  }
  if (party === 'employer' && kind === 'website') {
    if (confidence === 'found') return 'A public website for this business was found.';
    if (confidence === 'partial') return 'A public page that may be this business was found.';
    return 'No public website for this business was found.';
  }
  if (kind === 'phone' && PARTIES.includes(party)) {
    if (confidence === 'found') return `A public phone number for this business was found: ${phone}.`;
    if (confidence === 'partial') return `A phone number that may be this business was found: ${phone}.`;
    return 'No public phone number for this business was found.';
  }
  if (party === 'landlord' && kind === 'business_at_address') {
    if (confidence === 'found') return 'Public sources name this landlord as a business at this address.';
    if (confidence === 'partial') return 'Public sources name this landlord as a business, but not at this address.';
    return 'No public source names this landlord as a business at this address.';
  }
  return '';
}

// Every sentence this file can write, for the word rules' test.
export function allLines() {
  const out = [SOURCE_LABEL, MISMATCH_LINE, MATCH_LINE, WORK_AS_TODAY, ...Object.values(NOT_RESEARCHED), ...Object.values(RUN_LINES), ...Object.values(PANEL_COPY), ...Object.values(ITEM_COPY), ...Object.values(CALLED_SOURCE), ...Object.values(CONFIDENCE_WORD), ...Object.values(PARTY_WORD)];
  const at = Date.UTC(2026, 11, 17);
  for (const party of PARTIES) for (const kind of KINDS[party]) for (const confidence of CONFIDENCES) for (const registered of ['', '2019', '2026-09']) out.push(statementFor({ party, kind, confidence, phone: '416 555 0100', registered }, at));
  return [...new Set(out.filter(Boolean))];
}
