// lib/verification/questions.js  What Rentletter asks an employer and a previous landlord on a
// check, the call scripts the founder office reads from, the words for a check's state, and the
// plain facts a finished check gives the landlord's report. Pure: no database, no browser.
//
// Never asked, recorded or shown: what the person earns, the kind of income, or any document.
// The employer's four questions are whether the person works there now, since when, as what, and
// full time or part time. An answer that carries an amount is refused here and by the database
// (db/036-verification.sql verification_answers_no_amount).

export const PARTIES = Object.freeze(['employer', 'landlord']);
export const PARTY_LABEL = Object.freeze({ employer: 'Employer', landlord: 'Previous landlord' });

const YES_NO = Object.freeze([['yes', 'Yes'], ['no', 'No'], ['declined', 'Would not say']]);
// kind 'choice' is one of the listed answers; kind 'text' is a few words the founder types.
export const QUESTIONS = Object.freeze({
  employer: Object.freeze([
    Object.freeze({ key: 'works_there_now', label: 'Works there now', ask: 'Does this person work with you now?', kind: 'choice', choices: YES_NO }),
    Object.freeze({ key: 'start_date', label: 'Start date', ask: 'When did they start?', kind: 'text', hint: 'For example March 2023' }),
    Object.freeze({ key: 'role_title', label: 'Role', ask: 'What is their role title?', kind: 'text', hint: 'For example Shift supervisor' }),
    Object.freeze({ key: 'hours', label: 'Full time or part time', ask: 'Is the role full time or part time?', kind: 'choice', choices: Object.freeze([['full_time', 'Full time'], ['part_time', 'Part time'], ['declined', 'Would not say']]) }),
  ]),
  landlord: Object.freeze([
    Object.freeze({ key: 'rented_from', label: 'Rented from', ask: 'When did they start renting from you?', kind: 'text', hint: 'For example 2021' }),
    Object.freeze({ key: 'rented_to', label: 'Rented until', ask: 'When did they move out, or are they still there?', kind: 'text', hint: 'For example 2024, or now' }),
    Object.freeze({ key: 'paid_on_time', label: 'Rent paid on time', ask: 'Was the rent paid on time?', kind: 'choice', choices: YES_NO }),
    Object.freeze({ key: 'proper_notice', label: 'Proper notice given', ask: 'Did they give proper notice?', kind: 'choice', choices: YES_NO }),
    Object.freeze({ key: 'rent_again', label: 'Would rent to them again', ask: 'Would you rent to them again?', kind: 'choice', choices: YES_NO }),
    Object.freeze({ key: 'open_dispute', label: 'Open dispute', ask: 'Is there any open dispute you want to mention?', kind: 'text', hint: 'None, or a few words' }),
  ]),
});
const BY_KEY = new Map(PARTIES.flatMap((party) => QUESTIONS[party].map((q) => [q.key, { ...q, party }])));
export const questionOf = (key) => BY_KEY.get(key) || null;

// The call scripts, in plain words. {name} is the applicant's name.
export const SCRIPTS = Object.freeze({
  employer: Object.freeze({
    opening: 'Hello, this is the Rentletter office. {name} applied to rent a home and gave us permission to confirm their employment with you. It takes about a minute, and I will not ask anything about pay.',
    closing: 'That is everything. Thank you for your time.',
  }),
  landlord: Object.freeze({
    opening: 'Hello, this is the Rentletter office. {name} applied to rent a home, named you as their previous landlord and gave us permission to confirm their tenancy with you. It takes about two minutes.',
    closing: 'That is everything. Thank you for your time.',
  }),
});
export const scriptFor = (party, name) => ({ opening: SCRIPTS[party].opening.replace('{name}', name || 'The applicant'), closing: SCRIPTS[party].closing, questions: QUESTIONS[party].map((q) => q.ask) });

// Where a phone number came from, as the founder marks it and the realtor reads it.
export const PHONE_SOURCES = Object.freeze({ applicant: 'From the applicant', independent: 'Found independently' });
// How a call ended.
export const OUTCOMES = Object.freeze({ reached: 'Reached', voicemail: 'Voicemail', no_answer: 'No answer', wrong_number: 'Wrong number', declined: 'Declined to answer' });

// A check's state, in the words the realtor reads.
export const CHECK_STATUS = Object.freeze({ requested: 'Requested', in_progress: 'In progress', done: 'Done', could_not_complete: 'Could not complete', withdrawn: 'Withdrawn' });
export const OPEN_STATUSES = Object.freeze(['requested', 'in_progress']);
export const isOpen = (status) => OPEN_STATUSES.includes(status);
export const WITHDRAWN_LINE = 'The tenant withdrew consent, so the check stopped. Your credit was returned.';
export const incompleteLine = (reason) => `Could not complete: ${String(reason || 'the people named could not be reached').replace(/[.\s]+$/, '')}. Your credit was returned.`;

// An amount of money, however it is written. An employer's answer or note never carries one.
const AMOUNT = /(\$|\bCAD\b|\bdollars?\b|\d\s*[kK]\b|\d{2},\d{3})/;
export const hasAmount = (text) => AMOUNT.test(String(text == null ? '' : text));

// One answer, cleaned for storing: { party, question, answer } or { error }. A choice keeps its
// key; a text answer is trimmed to 300 characters; an empty answer is no answer (null).
export function cleanAnswer(key, value) {
  const q = questionOf(key);
  if (!q) return { error: 'Not one of the questions.' };
  const raw = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  if (q.kind === 'choice') {
    if (!q.choices.some(([k]) => k === raw)) return { error: `${q.label}: pick one of the answers.` };
    return { party: q.party, question: q.key, answer: raw };
  }
  if (q.party === 'employer' && hasAmount(raw)) return { error: `${q.label}: an amount of money is never recorded.` };
  return { party: q.party, question: q.key, answer: raw.slice(0, 300) };
}

// An answer as it is shown: the choice's words, or the text as typed.
export function answerText(key, answer) {
  const q = questionOf(key);
  if (!q || answer == null || answer === '') return '';
  if (q.kind === 'choice') { const c = q.choices.find(([k]) => k === answer); return c ? c[1] : ''; }
  return String(answer);
}

// Every question of a party with its answer, for the realtor: [{ key, label, answer }] where
// answer is '' when none was recorded.
export function answerRows(party, answers) {
  const map = new Map((answers || []).filter((a) => a.party === party).map((a) => [a.question, a.answer]));
  return QUESTIONS[party].map((q) => ({ key: q.key, label: q.label, answer: answerText(q.key, map.get(q.key)) }));
}

// The attempts in one line a party: "2 calls: voicemail, then reached", or '' when none.
export function attemptsSummary(party, attempts) {
  const list = (attempts || []).filter((a) => a.party === party).sort((a, b) => String(a.attempted_at || a.at || '').localeCompare(String(b.attempted_at || b.at || '')));
  if (!list.length) return '';
  const words = list.map((a) => (OUTCOMES[a.outcome] || a.outcome).toLowerCase());
  return `${list.length === 1 ? '1 call' : `${list.length} calls`}: ${words.join(', then ')}`;
}

const none = (text) => /^(none|no|nothing|n\/a|na)\.?$/i.test(String(text || '').trim());
const tidy = (text) => String(text || '').replace(/[.\s]+$/, '').trim();

// The heading every surface uses for what a finished check found. Never the word verified.
export const CONFIRMED_HEADING = 'Confirmed by Rentletter';

// The plain facts of a finished check for the landlord's report: at most one line for the
// employer and one for the previous landlord, built only from the listed questions. No amount,
// no kind of income and no document is ever in them. [] unless the check is done.
export function confirmedFacts(check) {
  if (!check || check.status !== 'done') return [];
  const a = new Map((check.answers || []).map((x) => [x.question, x.answer]));
  const out = [];
  const works = a.get('works_there_now');
  if (works === 'yes' || works === 'no') {
    const bits = [works === 'yes' ? 'Currently employed there' : 'The employer said they do not work there now'];
    const start = tidy(a.get('start_date'));
    if (works === 'yes' && start && !hasAmount(start)) bits.push(`since ${start}`);
    const hours = a.get('hours');
    if (works === 'yes' && (hours === 'full_time' || hours === 'part_time')) bits.push(hours === 'full_time' ? 'full time' : 'part time');
    out.push(bits.join(', '));
  }
  const from = tidy(a.get('rented_from')); const to = tidy(a.get('rented_to'));
  const paid = a.get('paid_on_time'); const notice = a.get('proper_notice'); const again = a.get('rent_again');
  const bits = [];
  if (from && to) bits.push(/^(now|present|still there|current)$/i.test(to) ? `Renting since ${from}` : `Rented ${from} to ${to}`);
  else if (from) bits.push(`Rented from ${from}`);
  if (paid === 'yes') bits.push('paid on time'); else if (paid === 'no') bits.push('rent was not always on time');
  if (notice === 'yes') bits.push('proper notice given'); else if (notice === 'no') bits.push('proper notice was not given');
  if (again === 'yes') bits.push('would rent to them again'); else if (again === 'no') bits.push('would not rent to them again');
  const dispute = tidy(a.get('open_dispute'));
  if (dispute && !none(dispute)) bits.push('an open dispute was mentioned');
  if (bits.length) { const line = bits.join(', '); out.push(line.charAt(0).toUpperCase() + line.slice(1)); }
  return out;
}

// What a sent report keeps of a check, exactly as it was when sent: the heading's facts and the
// day it finished. Nothing else of the check enters a snapshot.
export function snapshotCheck(check) {
  if (!check || check.status !== 'done') return null;
  // The realtor's copy of a check already carries its facts (lib/verification/checks.js
  // checkForRealtor); a raw check is read from its answers. Either way a line with an amount in
  // it never enters a report.
  const facts = (Array.isArray(check.facts) ? check.facts : confirmedFacts(check)).filter((f) => typeof f === 'string' && f && !hasAmount(f));
  if (!facts.length) return null;
  return { facts, finishedAt: check.finished_at || check.finishedAt || null };
}

// A snapshot's check as the PDF prints it (the heading, then a line a fact) and as the pasted
// text says it (one line). [] and '' for a report with none, or frozen before there were any.
const factsOf = (rentletter) => (rentletter && Array.isArray(rentletter.facts) ? rentletter.facts.filter((f) => typeof f === 'string' && f) : []);
export const rentletterLines = (rentletter) => { const facts = factsOf(rentletter); return facts.length ? [CONFIRMED_HEADING, ...facts] : []; };
export const rentletterText = (rentletter) => { const facts = factsOf(rentletter); return facts.length ? `${CONFIRMED_HEADING}: ${facts.join('. ')}.` : ''; };
