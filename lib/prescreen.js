// lib/prescreen.js  PURE, isomorphic. Before you apply: the short step at the start of the apply
// link (pages/apply/[token].js, components/apply/Prescreen.js) that shows the listing's own terms
// and asks the tenant to answer each with Yes or No.
//
// What it may ask is fixed here and nowhere else: the listing's own terms, and only these five.
//   moveIn    when the unit is available
//   lease     the lease length
//   rent      the monthly rent
//   pets      the listing's pets rule
//   smoking   the listing's smoking rule
// A term shows only where the listing has it. There is no free text, and nothing about the tenant:
// never an age, a family, children, where anyone is from, a religion, a disability, where an
// income comes from, or any other ground of a human rights code. The question is always the same
// one, about the listing: does this term work for you.
//
// The rules, held by tests/prescreen.test.mjs:
//   - A No never blocks. Every term answered, with any mix of Yes and No, lets the tenant go on.
//   - The answers never reach Fit, a rank or a score: nothing that ranks reads them.
//   - The answers never reach a landlord: not the report page, the PDF, the pasted text or the
//     snapshot. The realtor alone reads them, as one plain line on the applicant.
//   - The server keeps Yes and No only, and reads each term's wording from the listing's own row
//     (pages/api/applications/mirror.js), never from what the browser sent.
// Stored on the application: applications.prescreen (db/040-prescreen.sql), a small record
//   { v, at, terms: [{ key, value, answer }] }
// Before that file has run nothing is stored, nothing shows on the realtor's side, and the tenant's
// step works as it always does.
import { petsChoice, PETS_ALLOWED, PETS_RESTRICTED, availabilityLabel, todayIso } from './unitRules.js';

export const PRESCREEN_VERSION = 1;
export const PRESCREEN_MIGRATION = 'db/040-prescreen.sql';
export const PRESCREEN_KEYS = Object.freeze(['moveIn', 'lease', 'rent', 'pets', 'smoking']);
export const YES = 'yes';
export const NO = 'no';

export const PRESCREEN_COPY = Object.freeze({
  step: 'Before you apply',
  heading: 'Do these terms work for you?',
  lead: 'These are the terms of this listing. Answer each one, then start your application.',
  yes: 'Yes',
  no: 'No',
  // Said once a term is answered No. A No never stops an application.
  stillApply: 'You can still apply, the realtor will see this.',
  start: 'Start my application',
  unanswered: 'Answer each term with Yes or No to go on.',
  labels: Object.freeze({ moveIn: 'Move in date', lease: 'Lease length', rent: 'Monthly rent', pets: 'Pets', smoking: 'Smoking' }),
  // The realtor's line names each term in a few plain words.
  names: Object.freeze({ moveIn: 'the move in date', lease: 'the lease length', rent: 'the monthly rent', pets: 'the pets rule', smoking: 'the smoking rule' }),
});

const money = (n) => `$${Math.round(Number(n)).toLocaleString('en-CA')}`;
const smokingLine = (v) => (v === 'yes' ? 'Smoking allowed' : v === 'outdoor' ? 'Smoking outdoors only' : v === 'no' ? 'No smoking' : '');
const petsLine = (v, note) => { const c = petsChoice(v); const n = String(note == null ? '' : note).trim(); return c === PETS_ALLOWED ? 'Pets allowed' : c === PETS_RESTRICTED ? (n ? `Pets allowed with restrictions: ${n}` : 'Pets allowed with restrictions') : ''; };

// The listing's terms, from the unit an invite link answers with (lib/inviteResolve.js
// inviteFromRow): [{ key, label, value }], in the fixed order, each only where the listing has it.
export function termsFromUnit(unit, { today = todayIso() } = {}) {
  const u = unit || {};
  const rent = Number(String(u.monthlyRent == null ? '' : u.monthlyRent).replace(/[^0-9.]/g, ''));
  const months = Number(u.leaseMonths);
  const available = availabilityLabel({ available_now: u.availableNow === true, possession_date: u.availableFrom || null }, today);
  const found = {
    moveIn: available,
    lease: Number.isInteger(months) && months > 0 ? (months === 1 ? '1 month' : `${months} months`) : '',
    rent: Number.isFinite(rent) && rent > 0 ? `${money(rent)} a month` : '',
    pets: petsLine(u.allowsPets, u.petsNote),
    smoking: smokingLine(u.allowsSmoking),
  };
  return PRESCREEN_KEYS.filter((k) => found[k]).map((key) => ({ key, label: PRESCREEN_COPY.labels[key], value: found[key] }));
}

// What the browser sent, cut down to what may be kept: a Yes or a No for a known term, and
// nothing else. No text of any kind survives.  -> { key: 'yes' | 'no' }
export function cleanAnswers(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of PRESCREEN_KEYS) if (raw[key] === YES || raw[key] === NO) out[key] = raw[key];
  return out;
}

// Every term shown has its answer. A No counts: it never blocks.
export const allAnswered = (terms, answers) => (terms || []).every((t) => answers && (answers[t.key] === YES || answers[t.key] === NO));
export const canContinue = allAnswered;
export const anyNo = (terms, answers) => (terms || []).some((t) => answers && answers[t.key] === NO);

// What the submit route keeps in the application's stored record (pages/api/generate.js): the
// answers, the invite link they were given under, and the moment. Null when nothing was answered.
export function prescreenStamp(raw, inviteToken, now = new Date()) {
  const answers = cleanAnswers(raw);
  if (!Object.keys(answers).length || !inviteToken) return null;
  return { v: PRESCREEN_VERSION, at: new Date(now).toISOString(), invite: String(inviteToken), answers };
}

// What the application's row holds (applications.prescreen): each of the listing's own terms the
// tenant answered, in the listing's words as the server reads them, with the answer. A term the
// listing does not have, or one with no answer, is left out. Null when there is nothing to keep,
// and when the stamp was given under another invite link.
export function prescreenRecord(stamp, terms, inviteToken) {
  if (!stamp || typeof stamp !== 'object' || !inviteToken || String(stamp.invite || '') !== String(inviteToken)) return null;
  const answers = cleanAnswers(stamp.answers);
  const kept = (terms || []).filter((t) => t && PRESCREEN_KEYS.includes(t.key) && answers[t.key]).map((t) => ({ key: t.key, value: String(t.value || '').slice(0, 200), answer: answers[t.key] }));
  if (!kept.length) return null;
  const at = new Date(stamp.at);
  return { v: PRESCREEN_VERSION, at: Number.isNaN(at.getTime()) ? null : at.toISOString(), terms: kept };
}

const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// What the realtor reads on the applicant: which terms the tenant confirmed and which they did
// not, in plain words.  -> { confirmed: [key], declined: [key], lines: [string], terms } | null
export function prescreenView(record) {
  const rows = record && Array.isArray(record.terms) ? record.terms.filter((t) => t && PRESCREEN_KEYS.includes(t.key) && (t.answer === YES || t.answer === NO)) : [];
  if (!rows.length) return null;
  const ordered = PRESCREEN_KEYS.map((k) => rows.find((t) => t.key === k)).filter(Boolean);
  const confirmed = ordered.filter((t) => t.answer === YES).map((t) => t.key);
  const declined = ordered.filter((t) => t.answer === NO).map((t) => t.key);
  const name = (k) => PRESCREEN_COPY.names[k];
  const lines = [];
  if (confirmed.length) lines.push(`Confirmed before applying: ${list(confirmed.map(name))}.`);
  if (declined.length) lines.push(`Did not confirm: ${list(declined.map(name))}.`);
  return { confirmed, declined, lines, terms: ordered.map((t) => ({ key: t.key, label: PRESCREEN_COPY.labels[t.key], value: String(t.value || ''), answer: t.answer })) };
}

// A write that named the column where db/040 has not run.
export function prescreenAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  return (error.code === '42703' || error.code === 'PGRST204' || /column|schema cache/i.test(m)) && /prescreen/.test(m);
}
