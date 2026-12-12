// lib/verification/checks.js  SERVER ONLY (takes the service role client). A Rentletter check:
// the realtor's request, what the realtor reads of it, and the founder office's work on it.
//
// One request is one check and one credit. The database decides it, under a lock on the
// realtor's own row (public.request_verification_check, db/036-verification.sql): a second tap,
// or a second tab, gets the first check back and spends nothing. A check that could not complete,
// or whose tenant withdrew, is refunded by the database's own trigger; nothing here writes a
// refund.
//
// What a realtor is handed (checkForRealtor): the state, every answer, where each phone number
// came from and the attempts in summary. Never the founder's notes on an attempt, and never
// anything of another realtor's.
import { verificationAbsent } from './store.js';
import { activeConsent } from './consent.js';
import { QUESTIONS, PARTIES, PHONE_SOURCES, OUTCOMES, CHECK_STATUS, isOpen, cleanAnswer, answerRows, attemptsSummary, confirmedFacts, hasAmount, incompleteLine, WITHDRAWN_LINE } from './questions.js';

const CHECK_COLS = 'id, profile_id, application_id, listing_id, link_id, consent_id, status, reason, employer_phone, employer_phone_source, landlord_phone, landlord_phone_source, requested_at, started_at, finished_at';
const MISSING = { status: 503, body: { error: 'Not available yet.', code: 'migration_missing' } };

// ── the realtor ─────────────────────────────────────────────────────────────────────────────

// The request. -> { status: 'requested' | 'already' | 'no_consent' | 'no_credit' | 'not_found' |
// 'absent', checkId? }
export async function requestCheck(admin, { profileId, linkId }) {
  const { data, error } = await admin.rpc('request_verification_check', { p_profile_id: profileId, p_link_id: linkId });
  if (error) { if (verificationAbsent(error)) return { status: 'absent' }; throw error; }
  const r = data || {};
  return { status: r.status || 'not_found', checkId: r.check_id || null };
}

// A check as its realtor reads it.
export function checkForRealtor(check, answers = [], attempts = []) {
  if (!check) return null;
  const mine = (rows) => (rows || []).filter((r) => String(r.check_id) === String(check.id));
  const a = mine(answers); const t = mine(attempts);
  const full = { ...check, answers: a };
  return {
    id: check.id,
    status: check.status,
    statusLabel: CHECK_STATUS[check.status] || check.status,
    line: check.status === 'withdrawn' ? WITHDRAWN_LINE : check.status === 'could_not_complete' ? incompleteLine(check.reason) : '',
    requestedAt: check.requested_at,
    finishedAt: check.finished_at || null,
    parties: check.status === 'done' ? PARTIES.map((party) => ({
      party,
      phoneSource: check[`${party}_phone_source`] ? PHONE_SOURCES[check[`${party}_phone_source`]] : '',
      answers: answerRows(party, a),
      attempts: attemptsSummary(party, t),
    })) : [],
    facts: confirmedFacts(full),
  };
}

// Attaches to each applicant of a realtor what the listing page and the report need:
//   a.rentletter = { ready: true, consent: bool, check: checkForRealtor | null }
// or leaves it unset where db/036 has not run. The newest check of the applicant wins.
export async function attachChecks(admin, applicants, profileId) {
  const list = (applicants || []).filter((a) => a && a.application && a.application.id);
  if (!admin || !list.length || !profileId) return applicants;
  const appIds = [...new Set(list.map((a) => a.application.id))];
  try {
    const { data: checks, error } = await admin.from('verification_checks').select(CHECK_COLS).eq('profile_id', profileId).in('application_id', appIds).order('requested_at', { ascending: false });
    if (error) { if (verificationAbsent(error)) return applicants; throw error; }
    const { data: consents, error: cErr } = await admin.from('verification_consents').select('application_id').in('application_id', appIds).is('withdrawn_at', null);
    if (cErr) { if (verificationAbsent(cErr)) return applicants; throw cErr; }
    const latest = new Map();
    for (const c of checks || []) if (!latest.has(String(c.application_id))) latest.set(String(c.application_id), c);
    const doneIds = [...latest.values()].filter((c) => c.status === 'done').map((c) => c.id);
    let answers = []; let attempts = [];
    if (doneIds.length) {
      const [ans, att] = await Promise.all([
        admin.from('verification_answers').select('check_id, party, question, answer').in('check_id', doneIds),
        admin.from('verification_attempts').select('check_id, party, outcome, attempted_at').in('check_id', doneIds),
      ]);
      if (ans.error) throw ans.error; if (att.error) throw att.error;
      answers = ans.data || []; attempts = att.data || [];
    }
    const consented = new Set((consents || []).map((c) => String(c.application_id)));
    for (const a of list) {
      const id = String(a.application.id);
      a.rentletter = { ready: true, consent: consented.has(id), check: checkForRealtor(latest.get(id) || null, answers, attempts) };
    }
  } catch (e) {
    console.warn('[verification] checks not attached:', e && e.message ? e.message : e);
  }
  return applicants;
}

// ── the founder office ──────────────────────────────────────────────────────────────────────

const wait = (from, now) => Math.max(0, now - new Date(from).getTime());
// How long a request has waited, in plain words.
export function waited(from, now = Date.now()) {
  const m = Math.floor(wait(from, now) / 60000);
  if (m < 60) return m <= 1 ? '1 minute' : `${m} minutes`;
  const h = Math.floor(m / 60);
  if (h < 48) return h === 1 ? '1 hour' : `${h} hours`;
  const d = Math.floor(h / 24);
  return `${d} days`;
}

// The open requests, oldest first. -> { ready, checks: [{ id, status, requestedAt, waited,
// applicantName, realtorName, listingName }] }
export async function openChecks(admin, now = Date.now()) {
  const { data, error } = await admin.from('verification_checks').select(CHECK_COLS).in('status', ['requested', 'in_progress']).order('requested_at', { ascending: true });
  if (error) { if (verificationAbsent(error)) return { ready: false, checks: [] }; throw error; }
  const rows = data || [];
  const names = await namesFor(admin, rows);
  return { ready: true, checks: rows.map((c) => ({ id: c.id, status: c.status, statusLabel: CHECK_STATUS[c.status], requestedAt: c.requested_at, waited: waited(c.requested_at, now), ...(({ applicantName, realtorName, listingName }) => ({ applicantName, realtorName, listingName }))(names(c)) })) };
}

async function namesFor(admin, checks) {
  const ids = (key) => [...new Set(checks.map((c) => c[key]).filter(Boolean))];
  const read = async (table, cols, list) => { if (!list.length) return []; const { data, error } = await admin.from(table).select(cols).in('id', list); if (error) throw error; return data || []; };
  const [apps, profiles, listings] = await Promise.all([
    read('applications', 'id, full_name, employer, business_name, job_title, prev_landlord_name, prev_landlord_contact', ids('application_id')),
    read('profiles', 'id, full_name, email, brokerage', ids('profile_id')),
    read('listings', 'id, name, address', ids('listing_id')),
  ]);
  const by = (rows) => new Map(rows.map((r) => [String(r.id), r]));
  const A = by(apps); const P = by(profiles); const L = by(listings);
  return (c) => {
    const a = A.get(String(c.application_id)) || {}; const p = P.get(String(c.profile_id)) || {}; const l = L.get(String(c.listing_id)) || {};
    return { applicantName: a.full_name || 'An applicant', realtorName: p.full_name || p.email || 'A realtor', realtorEmail: p.email || null, listingName: l.name || l.address || '', application: a };
  };
}

// The phone in a contact string the tenant typed ("ruth@mail.ca · 416-555-0188"), or ''.
export function phoneIn(contact) {
  const m = /(\+?\d[\d\s().-]{6,}\d)/.exec(String(contact || ''));
  return m ? m[1].trim() : '';
}

// One request, for the founder's screen: the contacts the tenant gave, the scripts' questions,
// the numbers with their source, the attempts and the answers so far.
export async function checkDetail(admin, id, now = Date.now()) {
  const { data: c, error } = await admin.from('verification_checks').select(CHECK_COLS).eq('id', id).maybeSingle();
  if (error) { if (verificationAbsent(error)) return MISSING; throw error; }
  if (!c) return { status: 404, body: { error: 'No such check.' } };
  const names = (await namesFor(admin, [c]))(c);
  const [ans, att] = await Promise.all([
    admin.from('verification_answers').select('party, question, answer, recorded_at').eq('check_id', id),
    admin.from('verification_attempts').select('id, party, outcome, note, attempted_at').eq('check_id', id).order('attempted_at', { ascending: true }),
  ]);
  if (ans.error) throw ans.error; if (att.error) throw att.error;
  const a = names.application || {};
  return { status: 200, body: {
    id: c.id, status: c.status, statusLabel: CHECK_STATUS[c.status], reason: c.reason || '', open: isOpen(c.status),
    requestedAt: c.requested_at, waited: waited(c.requested_at, now), finishedAt: c.finished_at || null,
    applicantName: names.applicantName, realtorName: names.realtorName, listingName: names.listingName,
    // What the tenant gave. The employer is a name and a role: the application holds no employer
    // phone, so that number is found by the office. Never an amount of income.
    employer: { name: a.employer || a.business_name || '', role: a.job_title || '', phone: c.employer_phone || '', source: c.employer_phone_source || '' },
    landlord: { name: a.prev_landlord_name || '', contact: a.prev_landlord_contact || '', given: phoneIn(a.prev_landlord_contact), phone: c.landlord_phone || '', source: c.landlord_phone_source || '' },
    answers: (ans.data || []).map((r) => ({ party: r.party, question: r.question, answer: r.answer })),
    attempts: att.data || [],
  } };
}

const openCheck = async (admin, id) => {
  const { data: c, error } = await admin.from('verification_checks').select(CHECK_COLS).eq('id', id).maybeSingle();
  if (error) { if (verificationAbsent(error)) return { out: MISSING }; throw error; }
  if (!c) return { out: { status: 404, body: { error: 'No such check.' } } };
  if (!isOpen(c.status)) return { out: { status: 409, body: { error: 'This check is finished and stays as it is.' } } };
  return { check: c };
};
// The first thing the office does to a request marks it in progress.
const begin = async (admin, c) => {
  if (c.status !== 'requested') return;
  const { error } = await admin.from('verification_checks').update({ status: 'in_progress', started_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'requested');
  if (error) throw error;
};

// A party's phone number and where it came from.
export async function setPhone(admin, id, { party, phone, source }) {
  if (!PARTIES.includes(party)) return { status: 400, body: { error: 'Employer or previous landlord.' } };
  const number = String(phone || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (number && !/^[+\d][\d\s().-]{5,}(?:\s*(?:x|ext\.?)\s*\d{1,6})?$/i.test(number)) return { status: 400, body: { error: 'That does not read as a phone number.' } };
  if (number && !PHONE_SOURCES[source]) return { status: 400, body: { error: 'Mark where the number came from.' } };
  const { check, out } = await openCheck(admin, id); if (out) return out;
  await begin(admin, check);
  const { error } = await admin.from('verification_checks').update({ [`${party}_phone`]: number || null, [`${party}_phone_source`]: number ? source : null }).eq('id', id);
  if (error) throw error;
  return { status: 200, body: { ok: true } };
}

// One call: to whom, how it ended and a short note. Nothing of the call itself is kept.
export async function addAttempt(admin, id, { party, outcome, note }) {
  if (!PARTIES.includes(party)) return { status: 400, body: { error: 'Employer or previous landlord.' } };
  if (!OUTCOMES[outcome]) return { status: 400, body: { error: 'Pick how the call ended.' } };
  const words = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (party === 'employer' && hasAmount(words)) return { status: 400, body: { error: 'An amount of money is never recorded.' } };
  const { check, out } = await openCheck(admin, id); if (out) return out;
  await begin(admin, check);
  const { error } = await admin.from('verification_attempts').insert({ check_id: id, party, outcome, note: words || null });
  if (error) throw error;
  return { status: 200, body: { ok: true } };
}

// The answers, each one of the listed questions. An empty answer removes what was recorded.
export async function saveAnswers(admin, id, answers) {
  const keys = Object.keys(answers || {});
  const known = PARTIES.flatMap((p) => QUESTIONS[p].map((q) => q.key));
  if (!keys.length || keys.some((k) => !known.includes(k))) return { status: 400, body: { error: 'Not one of the questions.' } };
  const cleaned = keys.map((k) => [k, cleanAnswer(k, answers[k])]);
  const bad = cleaned.find(([, c]) => c && c.error);
  if (bad) return { status: 400, body: { error: bad[1].error } };
  const { check, out } = await openCheck(admin, id); if (out) return out;
  await begin(admin, check);
  for (const [key, c] of cleaned) {
    if (!c) { const { error } = await admin.from('verification_answers').delete().eq('check_id', id).eq('question', key); if (error) throw error; continue; }
    const { error } = await admin.from('verification_answers').upsert({ check_id: id, party: c.party, question: c.question, answer: c.answer, recorded_at: new Date().toISOString() }, { onConflict: 'check_id,question' });
    if (error) throw error;
  }
  return { status: 200, body: { ok: true } };
}

// The end of the office's work: done, or could not complete with the one line the realtor
// reads. -> { status, body, check } with the finished row, so its realtor can be told.
export async function finishCheck(admin, id, { result, reason }) {
  if (result !== 'done' && result !== 'could_not_complete') return { status: 400, body: { error: 'Done, or could not complete.' } };
  const why = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (result === 'could_not_complete' && !why) return { status: 400, body: { error: 'Say why in one line. The realtor reads it.' } };
  if (hasAmount(why)) return { status: 400, body: { error: 'An amount of money is never recorded.' } };
  const { check, out } = await openCheck(admin, id); if (out) return out;
  if (result === 'done') {
    const { data: ans, error: aErr } = await admin.from('verification_answers').select('question').eq('check_id', id);
    if (aErr) throw aErr;
    if (!(ans || []).length) return { status: 400, body: { error: 'Record at least one answer before marking the check done.' } };
  }
  const { data, error } = await admin.from('verification_checks').update({ status: result, reason: result === 'could_not_complete' ? why : null, finished_at: new Date().toISOString() }).eq('id', id).in('status', ['requested', 'in_progress']).select(CHECK_COLS);
  if (error) throw error;
  if (!(data || []).length) return { status: 409, body: { error: 'That changed a moment ago. Reload.' } };
  return { status: 200, body: { ok: true, status: result }, check: data[0] };
}

// Whether the tenant of an applicant has a consent in force (the request button's own question).
export async function consentState(admin, applicationId) {
  const c = await activeConsent(admin, applicationId);
  if (c && c.absent) return { ready: false, consent: false };
  return { ready: true, consent: !!c };
}
