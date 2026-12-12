// lib/documentCheck/rules.js  PURE, isomorphic. The words and the rules of the edit check on a
// credit report a tenant uploads (lib/documentCheck/check.js reads the file, this file decides).
//
// One of three results, each with plain reasons:
//   no_signs          "No signs of editing found"
//   looks_edited      "Looks edited, ask for a fresh download"
//   could_not_check   "Couldn't check this file"
// The check is conservative: only a clear signal says looks_edited. A weak or unclear signal, a
// photo, a scan and a file that cannot be read all say could_not_check.
//
// Two notes stand apart from the result and never change it: how old the report is (past 30 days)
// and whether the name or the address on it differs from the application.
//
// What the words never say: the result is about the file, never about the person, and no result,
// label, reason, note or email uses a word on BANNED_WORDS (tests/documentCheckWords.test.mjs).
// It is never a verified label: its own block on paper, with no tick, no red and no ink surface
// (components/documentCheck/EditCheck.js).

export const CHECK_VERSION = 1;
export const CHECK_LABEL = 'Checked for edits';
export const FRESH_LABEL = 'Ask for a fresh download';
export const MAX_AGE_DAYS = 30;
// Spelled in halves, so the words themselves are written nowhere in lib, pages or components
// (tests/documentIntegrity.test.mjs holds that for three of them on every surface).
export const BANNED_WORDS = Object.freeze([['fa', 'ke'], ['fr', 'aud'], ['for', 'ged'], ['veri', 'fied'], ['A', 'I']].map((halves) => halves.join('')));

export const RESULT = Object.freeze({ NONE: 'no_signs', EDITED: 'looks_edited', UNCHECKED: 'could_not_check' });
export const RESULTS = Object.freeze(Object.values(RESULT));
export const RESULT_LINES = Object.freeze({
  no_signs: 'No signs of editing found',
  looks_edited: 'Looks edited, ask for a fresh download',
  could_not_check: "Couldn't check this file",
});

// Every reason, by its code: the strength it carries and the words the realtor reads.
//   clear    on its own it says looks_edited
//   unclear  it says could_not_check, unless a clear one stands beside it
//   passed   what was looked at and found in order, the reasons of no_signs
export const REASONS = Object.freeze({
  saved_again: { strength: 'clear', line: 'Saved again after it was made' },
  different_font: { strength: 'clear', line: 'One number uses a different font' },
  covered: { strength: 'clear', line: 'Something is drawn over part of the text' },
  history_unclear: { strength: 'unclear', line: 'The file history is unclear' },
  font_unclear: { strength: 'unclear', line: 'A number is set apart from the rest, with too little to compare it to' },
  cover_unclear: { strength: 'unclear', line: 'A shape sits over some text' },
  picture_page: { strength: 'unclear', line: 'A page is only a picture, with no text to read' },
  photo: { strength: 'unclear', line: 'This is a photo or a scan, not the file the bureau made' },
  no_text: { strength: 'unclear', line: 'There is no text in the file to read' },
  not_opened: { strength: 'unclear', line: 'The file could not be opened' },
  too_long: { strength: 'unclear', line: 'The file is too long to read in full' },
  made_once: { strength: 'passed', line: 'Made once and not saved again' },
  one_set_of_fonts: { strength: 'passed', line: 'The numbers share the fonts of the page' },
  nothing_over_text: { strength: 'passed', line: 'Nothing is drawn over the text' },
});
export const REASON_CODES = Object.freeze(Object.keys(REASONS));
export const PASSED_REASONS = Object.freeze(['made_once', 'one_set_of_fonts', 'nothing_over_text']);
export const reasonLine = (code) => (REASONS[code] ? REASONS[code].line : null);

export const MISMATCH = Object.freeze({ NAME: 'name', ADDRESS: 'address', BOTH: 'name_address' });
export const MISMATCHES = Object.freeze(Object.values(MISMATCH));
const MISMATCH_LINES = Object.freeze({
  name: 'Name differs from the application',
  address: 'Address differs from the application',
  name_address: 'Name and address differ from the application',
});

// The result from the signals found: a clear one says looks_edited and is the only kind listed
// with it; else an unclear one says could_not_check; else no_signs with what was looked at.
export function resolve(codes) {
  const found = [...new Set((codes || []).filter((c) => REASONS[c]))];
  const clear = found.filter((c) => REASONS[c].strength === 'clear');
  if (clear.length) return { result: RESULT.EDITED, reasons: clear };
  const unclear = found.filter((c) => REASONS[c].strength === 'unclear');
  if (unclear.length) return { result: RESULT.UNCHECKED, reasons: unclear };
  return { result: RESULT.NONE, reasons: [...PASSED_REASONS] };
}

// The two notes. Each is null when there is nothing to say.
export const ageNote = (days) => (Number.isFinite(days) && days > MAX_AGE_DAYS ? `Report is ${Math.round(days)} days old` : null);
export const mismatchNote = (mismatch) => MISMATCH_LINES[mismatch] || null;
export const mismatchOf = (nameDiffers, addressDiffers) => (nameDiffers && addressDiffers ? MISMATCH.BOTH : nameDiffers ? MISMATCH.NAME : addressDiffers ? MISMATCH.ADDRESS : null);

// The realtor may ask for a fresh download when the file looks edited or the report is past 30 days.
export const canAskFresh = (check) => !!check && (check.result === RESULT.EDITED || (Number.isFinite(check.ageDays) && check.ageDays > MAX_AGE_DAYS));

// One stored check as the realtor's screen reads it: words only, built here so every surface
// says the same thing.  -> { id, at, result, line, reasons: string[], notes: string[], canAskFresh, version }
export function checkView(row) {
  if (!row || !RESULT_LINES[row.result]) return null;
  const ageDays = Number.isFinite(row.age_days) ? row.age_days : Number.isFinite(row.ageDays) ? row.ageDays : null;
  const reasons = (Array.isArray(row.reasons) ? row.reasons : []).map(reasonLine).filter(Boolean);
  const notes = [ageNote(ageDays), mismatchNote(row.mismatch)].filter(Boolean);
  return { id: row.id || null, at: row.checked_at || row.at || null, result: row.result, line: RESULT_LINES[row.result], reasons, notes, canAskFresh: canAskFresh({ result: row.result, ageDays }), version: row.check_version || row.version || CHECK_VERSION };
}

// Every line this feature can put on a screen or in an email, for the test of the banned words.
export const ALL_LINES = Object.freeze([CHECK_LABEL, FRESH_LABEL, ...Object.values(RESULT_LINES), ...Object.values(REASONS).map((r) => r.line), ...Object.values(MISMATCH_LINES), ageNote(45)]);
