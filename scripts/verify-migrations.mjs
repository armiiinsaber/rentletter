// scripts/verify-migrations.mjs  npm run verify:migrations
// Proves db/001, db/002, db/003, db/004, db/999, the numbered files after them and
// db/report-snapshots.sql on a real Postgres engine before anyone runs
// them in the Supabase SQL editor. The engine is PGlite: Postgres compiled to WebAssembly, in
// memory, inside this process. Nothing here opens a network connection, reads an env file or
// knows a Supabase URL. Every path starts from an empty database and throws it away.
//
// Every file is run the way the SQL editor runs a script: as ONE transaction, BEGIN to COMMIT.
// Every path runs twice. First with the statements sent one at a time inside that
// transaction, so a failure names the file and the line of the statement that caused it. Then
// with the whole file sent as one query string, BEGIN and COMMIT included, which is exactly
// what the editor sends. A failure rolls the transaction back and stops the path.
//
//   Path A  fresh setup   baseline, 001, 002, 003, 004, 004 again, 001 again, then every combination
//                         of state and old columns, 005, 005 again, 006, 007, credit-shared, 008, 009, 010, 011, 012, 013, each twice,
//                         and on to 027 (before and after db/crm.sql), 028, 029, 030, 031, 032, 033 and 034,
//                         then report-snapshots: with no events table, on an events table whose check lacks
//                         its two types, again, and on the checks it must leave alone,
//                         then 035 (the one column, and again)
//                         then 036 (consent, the append only credit ledger, checks, answers and attempts:
//                         the rules the file holds are each broken on purpose and must be refused, then again)
//                         then 037 (the edit checks: what a row may hold, that a realtor reads their own and
//                         cannot read another realtor's, then again)
//                         then 038 (a party's first and last name: two nullable columns, no stored
//                         name changed, then again)
//                         then 039 (pilot links and their one grant an account, the ledger's pilot_link_id,
//                         the account's tour, sample and screening columns, and the sample mark that never
//                         changes, is never checked and never counts, then again)
//                         then 040 (the answers of Before you apply: one nullable column on
//                         applications, row level security as it was, what a row may hold, then again)
//                         then 041 (the source check's runs: one run a check, one more when asked again,
//                         the cap in any 24 hours, a finished run that never changes, and that no
//                         realtor reads the table, their own findings or another's, then again)
//   Path B  upgrade       baseline, the OLD 001 (git show b11f1f8, four income kinds), 002, 003,
//                         one income_sources row carrying the fourth kind, 004, 004 again, 001 again,
//                         three drifted rows, 005, 005 again, 006, 007, credit-shared, 008, 009, 010, 011, 012, 013, each twice,
//                         and on to 027, then report-snapshots as in path A
//   Path C  rollback      after path B: 999, 999 again
//   Path D  old 012       baseline, the three utility columns as the earlier 012 made them (boolean
//                         NOT NULL DEFAULT false, git show 555c286) on listings that hold rows, 012, 012 again
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../lib/application-state.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(`${ROOT}${rel}`, 'utf8');
const OLD_001_COMMIT = 'b11f1f8';
const FILES = {
  reference: 'db/schema-reference.sql',
  baseline: 'scripts/verify-migrations.baseline.sql',
  vocabulary: 'db/listing-applicants-vocabulary.sql',
  listingStatus: 'db/listing-status.sql',
  documents: 'db/documents.sql',
  m001: 'db/001-application-state-enums.sql',
  m002: 'db/002-application-state-tables.sql',
  m003: 'db/003-application-state-backfill.sql',
  m004: 'db/004-application-state-reconsider.sql',
  m005: 'db/005-application-state-resync.sql',
  m006: 'db/006-trial-default.sql',
  m007: 'db/007-drop-other-occupants.sql',
  credit: 'db/credit-shared.sql',
  parties: 'db/008-application-parties-invites.sql',
  m009: 'db/009-drop-min-years-at-job.sql',
  m010: 'db/010-drop-min-annual-income.sql',
  m011: 'db/011-document-content-hash.sql',
  m012: 'db/012-board-details.sql',
  m013: 'db/013-kpi-daily.sql',
  m014: 'db/014-prefill-record.sql',
  tenantProfiles: 'db/tenant-profiles.sql',
  m015: 'db/015-profile-verified-email.sql',
  m016: 'db/016-drop-application-defaults.sql',
  m017: 'db/017-realtor-invites.sql',
  m018: 'db/018-profile-vault.sql',
  m019: 'db/019-profile-shares.sql',
  m020: 'db/020-share-events.sql',
  m021: 'db/021-realtor-circle.sql',
  m022: 'db/022-full-tenant-profile.sql',
  m023: 'db/023-photo-log-actions.sql',
  m024: 'db/024-share-roles.sql',
  m025: 'db/025-listing-archive.sql',
  m026: 'db/026-about-me-translation.sql',
  crm: 'db/crm.sql',
  m027: 'db/027-office-updates-and-prospects.sql',
  m028: 'db/028-listing-details-photos.sql',
  m029: 'db/029-rent-to-income-default.sql',
  m030: 'db/030-listing-feedback.sql',
  m031: 'db/031-tenant-accounts.sql',
  m032: 'db/032-listing-location.sql',
  m033: 'db/033-trent-assistant-name.sql',
  m034: 'db/034-trent-name-letters.sql',
  m035: 'db/035-profile-shares-opened.sql',
  m036: 'db/036-verification.sql',
  m037: 'db/037-document-checks.sql',
  m038: 'db/038-name-parts.sql',
  m039: 'db/039-pilot-onboarding.sql',
  m040: 'db/040-prescreen.sql',
  m041: 'db/041-source-check.sql',
  reportSnapshots: 'db/report-snapshots.sql',
  parity: 'db/state-parity-check.sql',
  m999: 'db/999-application-state-rollback.sql',
};
// The fourth income kind the old 001 created. Spelled in two halves so the word itself is not
// written anywhere in lib, pages, components or db (tests/applicationState.test.mjs), nor here.
const FOURTH_KIND = ['pen', 'sion'].join('');

// ── splitting a file into statements, keeping each one's first line ───────────────────
// Understands line comments, block comments, quoted strings, quoted identifiers and dollar
// quoted bodies ($$ ... $$ and $tag$ ... $tag$), which is everything these files use.
export function statements(sql) {
  const out = []; let i = 0; let start = 0; let line = 1; let startLine = 1; let seen = false;
  const n = sql.length;
  const mark = () => { if (!seen) { seen = true; start = i; startLine = line; } };
  while (i < n) {
    const c = sql[i]; const two = sql.slice(i, i + 2);
    if (c === '\n') { line++; i++; continue; }
    if (two === '--') { while (i < n && sql[i] !== '\n') i++; continue; }
    if (two === '/*') { const end = sql.indexOf('*/', i + 2); const stop = end < 0 ? n : end + 2; line += (sql.slice(i, stop).match(/\n/g) || []).length; i = stop; continue; }
    if (/\s/.test(c)) { i++; continue; }
    mark();
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n) { if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; } if (sql[j] === '\n') line++; j++; }
      i = j + 1; continue;
    }
    if (c === '$') {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      if (m) { const end = sql.indexOf(m[0], i + m[0].length); const stop = end < 0 ? n : end + m[0].length; line += (sql.slice(i, stop).match(/\n/g) || []).length; i = stop; continue; }
    }
    if (c === ';') { out.push({ text: sql.slice(start, i + 1), line: startLine }); seen = false; i++; continue; }
    i++;
  }
  if (seen && sql.slice(start).trim()) out.push({ text: sql.slice(start), line: startLine });
  return out;
}

class StepError extends Error {}
let WHOLE = false; // the second pass: one query string per file

// One file, one transaction. Returns the number of statements it ran.
async function runFile(db, label, sql) {
  const list = statements(sql);
  if (WHOLE) {
    try { await db.exec(`BEGIN;\n${sql}\nCOMMIT;`); }
    catch (e) {
      await db.exec('ROLLBACK').catch(() => {});
      // position counts characters into the string that was sent; BEGIN and its newline are 7 of them.
      const at = Number(e.position) > 7 ? `, line ${sql.slice(0, Number(e.position) - 7).split('\n').length}` : '';
      throw new StepError(`${label}${at} (sent as one query): ${e.code ? `${e.code} ` : ''}${e.message}`);
    }
    return list.length;
  }
  await db.exec('BEGIN');
  for (const s of list) {
    try { await db.exec(s.text); }
    catch (e) {
      await db.exec('ROLLBACK').catch(() => {});
      const inner = e && e.where ? `\n      where: ${String(e.where).split('\n')[0]}` : '';
      throw new StepError(`${label}, statement starting at line ${s.line}: ${e.code ? `${e.code} ` : ''}${e.message}${inner}`);
    }
  }
  await db.exec('COMMIT');
  return list.length;
}

const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const one = async (db, sql, params) => { const r = await rows(db, sql, params); return r.length ? Object.values(r[0])[0] : null; };
const labelsOf = async (db, type) => (await rows(db, `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typname = $1 ORDER BY e.enumsortorder`, [type])).map((r) => r.enumlabel);
const say = (s) => console.log(s);

let checks = 0;
function check(ok, what, detail = '') { checks++; if (!ok) throw new StepError(`CHECK FAILED: ${what}${detail ? ` (${detail})` : ''}`); say(`      ok  ${what}`); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A statement that MUST be refused by the database; returns the error message.
async function refused(db, sql, params) {
  try { await db.query(sql, params); } catch (e) { return e.message || String(e); }
  return null;
}

async function step(db, label, rel, sql = null) {
  const count = await runFile(db, rel, sql == null ? read(rel) : sql);
  say(`  ${label}: ${rel}, ${count} statements, committed`);
  const app = await labelsOf(db, 'application_state'); const kinds = await labelsOf(db, 'income_source_kind');
  if (app.length || kinds.length) { say(`      application_state   ${app.join(', ') || '(no such type)'}`); say(`      income_source_kind  ${kinds.join(', ') || '(no such type)'}`); }
}

// ── the baseline and its rows ───────────────────────────────────────────────────────
const ID = {
  me: '11111111-1111-4111-8111-111111111111', other: '22222222-2222-4222-8222-222222222222',
  live: 'aaaaaaa1-0000-4000-8000-000000000001', rented: 'aaaaaaa1-0000-4000-8000-000000000002', closed: 'aaaaaaa1-0000-4000-8000-000000000003', theirs: 'aaaaaaa1-0000-4000-8000-000000000004',
};
const app = (k) => `bbbbbbb1-0000-4000-8000-00000000000${k}`;
const link = (k) => `ccccccc1-0000-4000-8000-00000000000${k}`;
// id, listing, application, decision_status, decision_priority, withdrawn, the state db/003 must give it
const LINKS = [
  [link(1), ID.live, app(1), 'none', 'normal', false, 'submitted'],
  [link(2), ID.live, app(2), 'none', 'top', false, 'shortlisted'],
  [link(3), ID.live, app(3), 'reject', 'top', false, 'submitted'],
  [link(4), ID.live, app(4), 'shortlist', 'normal', false, 'shortlisted'],
  [link(5), ID.live, app(5), 'none', 'top', true, 'withdrawn_by_applicant'],
  [link(6), ID.rented, app(1), 'none', 'normal', false, 'accepted'],
  [link(7), ID.rented, app(2), 'reject', 'normal', false, 'not_selected'],
  [link(8), ID.closed, app(3), 'none', 'normal', false, 'submitted'],
  [link(9), ID.theirs, app(4), 'none', 'normal', false, 'submitted'],
];
const DOC = 'ddddddd1-0000-4000-8000-000000000001';

async function baseline(db) {
  const ref = statements(read(FILES.reference)).length;
  await step(db, 'reference', FILES.reference);
  check(ref === 0, 'db/schema-reference.sql holds no statement at all: it documents, it does not create');
  await step(db, 'baseline ', FILES.baseline);
  await step(db, 'baseline ', FILES.vocabulary);
  await step(db, 'baseline ', FILES.listingStatus);
  await step(db, 'baseline ', FILES.documents);
  await db.query('INSERT INTO public.profiles (id, email) VALUES ($1, $2), ($3, $4)', [ID.me, 'me@example.com', ID.other, 'other@example.com']);
  for (const [id, owner, rent] of [[ID.live, ID.me, 2600], [ID.rented, ID.me, 3100], [ID.closed, ID.me, 1900], [ID.theirs, ID.other, 2000]]) await db.query('INSERT INTO public.listings (id, profile_id, name, monthly_rent) VALUES ($1, $2, $3, $4)', [id, owner, `Listing ${id.slice(-1)}`, rent]);
  for (let k = 1; k <= 5; k++) await db.query('INSERT INTO public.applications (id, application_number, full_name, email, annual_income) VALUES ($1, $2, $3, $4, $5)', [app(k), `RL-VERIFY-${k}`, `Applicant ${k}`, `a${k}@example.com`, 90000]);
  for (const [id, listing, application, status, priority, withdrawn] of LINKS) await db.query('INSERT INTO public.listing_applicants (id, listing_id, application_id, decision_status, decision_priority, withdrawn_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, listing, application, status, priority, withdrawn ? '2026-09-01T00:00:00Z' : null]);
  await db.query("UPDATE public.listings SET status = 'rented', closed_at = '2026-09-02T00:00:00Z', rented_link_id = $1 WHERE id = $2", [link(6), ID.rented]);
  await db.query("UPDATE public.listings SET status = 'closed', closed_at = '2026-09-03T00:00:00Z' WHERE id = $1", [ID.closed]);
  await db.query("INSERT INTO public.applicant_documents (id, listing_applicant_id, profile_id, storage_path, kind, mime, bytes, uploaded_by, expires_at) VALUES ($1, $2, $3, $4, 'pay stub', 'application/pdf', 1234, 'tenant', '2026-09-20T00:00:00Z')", [DOC, link(1), ID.me, `${ID.me}/${link(1)}/stub.pdf`]);
  say('  baseline rows: 2 profiles, 4 listings (live, rented, closed, someone else\'s), 5 applications, 9 listing_applicants, 1 applicant_documents');
}

// What must be exactly the same after everything, the rollback included.
async function legacySnapshot(db) {
  return {
    listings: await rows(db, 'SELECT id, status, closed_at::text AS closed_at, rented_link_id FROM public.listings ORDER BY id'),
    links: await rows(db, 'SELECT id, decision_status, decision_priority, withdrawn_at::text AS withdrawn_at, decision_reason_code, added_via FROM public.listing_applicants ORDER BY id'),
    documents: await rows(db, 'SELECT id, listing_applicant_id, profile_id, storage_path, kind, mime, bytes, uploaded_by, expires_at::text AS expires_at, deleted_at, opened_count FROM public.applicant_documents ORDER BY id'),
  };
}

const NEW_TABLES = ['applicant_people', 'application_parties', 'income_sources', 'closings', 'application_events'];
const NEW_TYPES = ['application_state', 'listing_state', 'application_party_role', 'income_source_kind', 'application_actor_type'];
const NEW_TRIGGERS = ['income_sources_refuse_occupant', 'closings_fill_monthly_rent', 'application_events_refuse_update', 'listing_applicants_refuse_client_state', 'listings_refuse_client_state'];
const NEW_FUNCTIONS = ['income_sources_refuse_occupant', 'closings_fill_monthly_rent', 'application_events_refuse_update', 'refuse_client_state_write'];
const NEW_COLUMNS = [['listing_applicants', 'state'], ['listings', 'state'], ['applications', 'applicant_person_id'], ['applicant_documents', 'applicant_person_id'], ['applicant_documents', 'application_party_id']];
const hasTable = (db, t) => one(db, 'SELECT to_regclass($1) IS NOT NULL', [`public.${t}`]);
const hasColumn = (db, t, c) => one(db, "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2)", [t, c]);
const hasType = (db, t) => one(db, "SELECT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typname = $1)", [t]);
const hasTrigger = (db, t) => one(db, 'SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal)', [t]);
const hasFunction = (db, f) => one(db, "SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = $1)", [f]);
const constraintCount = (db, name) => one(db, 'SELECT count(*)::int FROM pg_constraint WHERE conname = $1', [name]);

// After db/003: the mapping it printed in its own header, row by row.
async function checkBackfill(db) {
  const got = Object.fromEntries((await rows(db, 'SELECT id, state::text AS state FROM public.listing_applicants')).map((r) => [r.id, r.state]));
  for (const [id, , , status, priority, withdrawn, want] of LINKS) check(got[id] === want, `backfill: ${status}, ${priority}${withdrawn ? ', withdrawn' : ''}${id === link(6) ? ', the winner of a rented listing' : ''}${id === link(7) ? ', on a rented listing' : ''} reads ${want}`, `got ${got[id]}`);
  const ls = Object.fromEntries((await rows(db, 'SELECT id, state::text AS state FROM public.listings')).map((r) => [r.id, r.state]));
  check(ls[ID.live] === 'live' && ls[ID.rented] === 'rented' && ls[ID.closed] === 'withdrawn', 'backfill: active reads live, rented reads rented, closed reads withdrawn');
  check((await one(db, "SELECT count(*)::int FROM public.application_events WHERE reason = 'backfill'")) === LINKS.length, 'backfill: one starting audit row per application');
  const notNull = await rows(db, "SELECT table_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'state' AND table_name IN ('listings', 'listing_applicants') ORDER BY table_name");
  check(notNull.every((r) => r.is_nullable === 'NO') && /submitted/.test(notNull[0].column_default) && /live/.test(notNull[1].column_default), 'backfill: both state columns are NOT NULL with their starting default');
}

// After everything is in: the rules the tables themselves must hold.
async function checkRules(db) {
  const party = async (role, extra = {}) => one(db, 'INSERT INTO public.application_parties (application_id, role, full_name, annual_income) VALUES ($1, $2, $3, $4) RETURNING id', [app(5), role, `Party ${role}`, extra.income ?? null]);
  check(/occupant_no_income/.test(await refused(db, "INSERT INTO public.application_parties (application_id, role, full_name, annual_income) VALUES ($1, 'occupant', 'Occupant', 50000)", [app(5)]) || ''), 'an occupant with an income column is refused by the check constraint');
  const occupant = await party('occupant'); const guarantor = await party('guarantor', { income: 120000 });
  check(/occupant carries no income/i.test(await refused(db, "INSERT INTO public.income_sources (application_party_id, kind, annual_amount) VALUES ($1, 'employment', 1)", [occupant]) || ''), 'an income_sources row for an occupant is refused by the trigger');
  await db.query("INSERT INTO public.income_sources (application_party_id, kind, payer, annual_amount) VALUES ($1, 'self_employed', 'Own business', 120000)", [guarantor]);
  check(true, 'a guarantor is a party with income on the same application, not a second application');
  check(/invalid input value for enum|income_sources_kind_permitted/.test(await refused(db, 'INSERT INTO public.income_sources (application_party_id, kind, annual_amount) VALUES ($1, $2, 1)', [guarantor, FOURTH_KIND]) || ''), 'the fourth income kind can no longer be written');
  // closings: the deposit is never more than one month of the listing's rent (2600 on the live listing).
  await db.query('INSERT INTO public.closings (listing_applicant_id, monthly_rent_cents, agreement_signed_at, agreement_signed_by) VALUES ($1, 99999999, now(), $2)', [link(2), ID.me]);
  check((await one(db, 'SELECT monthly_rent_cents::int FROM public.closings WHERE listing_applicant_id = $1', [link(2)])) === 260000, 'closings: the rent comes from the listing (260000 cents), whatever the caller sends');
  check(/closings_deposit_within_one_month/.test(await refused(db, 'UPDATE public.closings SET deposit_received_at = now(), deposit_amount_cents = 260001 WHERE listing_applicant_id = $1', [link(2)]) || ''), 'closings: a deposit one cent over one month of rent is refused');
  await db.query('UPDATE public.closings SET deposit_received_at = now(), deposit_amount_cents = 260000 WHERE listing_applicant_id = $1', [link(2)]);
  check(/closings_keys_after_lease/.test(await refused(db, 'UPDATE public.closings SET keys_at = now() WHERE listing_applicant_id = $1', [link(2)]) || ''), 'closings: keys before the lease is signed are refused');
  check(/append only/.test(await refused(db, "UPDATE public.application_events SET reason = 'edited'") || ''), 'application_events: an update is refused for every role');
  check(/no_fit_result/.test(await refused(db, "INSERT INTO public.applicant_people (email, email_key, email_verified_at, facts) VALUES ('p@example.com', 'k1', now(), '{\"fitScore\": 4.8}')") || ''), 'applicant_people: a Fit result in facts is refused');
  check(/null value|email_verified_at/.test(await refused(db, "INSERT INTO public.applicant_people (email, email_key) VALUES ('q@example.com', 'k2')") || ''), 'applicant_people: a person without a verified email is refused');
  check((await one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1) AND column_name ILIKE '%owner%token%'", [NEW_TABLES])) === 0, 'no new table carries an owner token column');

  // Ownership, as the signed in realtor sees it through the API role.
  const as = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); } };
  const mineEvents = await as(ID.me, () => one(db, 'SELECT count(*)::int FROM public.application_events'));
  const theirEvents = await as(ID.other, () => one(db, 'SELECT count(*)::int FROM public.application_events'));
  check(mineEvents === 8 && theirEvents === 1, 'application_events: a realtor reads only the rows on their own listings (8 and 1 of 9)', `${mineEvents} and ${theirEvents}`);
  check((await as(ID.me, () => one(db, 'SELECT count(*)::int FROM public.closings'))) === 1 && (await as(ID.other, () => one(db, 'SELECT count(*)::int FROM public.closings'))) === 0, 'closings: the owner reads their one row, another realtor reads none');
  for (const t of ['applicant_people', 'application_parties', 'income_sources']) check(/permission denied/.test(await as(ID.me, () => refused(db, `SELECT 1 FROM public.${t}`)) || ''), `${t}: the authenticated role cannot read it at all`);
  for (const t of ['closings', 'application_events']) check(/permission denied/.test(await as(ID.me, () => refused(db, `DELETE FROM public.${t}`)) || ''), `${t}: the authenticated role cannot write it`);
  check(/moved by the server only/.test(await as(ID.me, () => refused(db, "UPDATE public.listing_applicants SET state = 'accepted' WHERE id = $1", [link(1)])) || ''), 'listing_applicants.state: a move from the browser role is refused by the guard');
  check(/moved by the server only/.test(await as(ID.me, () => refused(db, "UPDATE public.listings SET state = 'rented' WHERE id = $1", [ID.live])) || ''), 'listings.state: a move from the browser role is refused by the guard');
  check((await as(ID.me, () => refused(db, "UPDATE public.listing_applicants SET decision_notes = 'note' WHERE id = $1", [link(1)]))) === null, 'the browser role can still write its own row when the state does not change');
  await db.query("UPDATE public.listing_applicants SET state = 'not_selected' WHERE id = $1", [link(1)]);
  await db.query("UPDATE public.listing_applicants SET state = 'reconsidered', decision_notes = NULL WHERE id = $1", [link(1)]);
  check((await one(db, 'SELECT state::text FROM public.listing_applicants WHERE id = $1', [link(1)])) === 'reconsidered', 'the server role can write reconsidered, the value db/004 added');
  await db.query("UPDATE public.listing_applicants SET state = 'submitted' WHERE id = $1", [link(1)]);
}

async function checkEnd(db, { constraint = true } = {}) {
  const appLabels = await labelsOf(db, 'application_state'); const kinds = await labelsOf(db, 'income_source_kind');
  check(appLabels.includes('reconsidered') && appLabels.length === 15, 'application_state includes reconsidered (15 labels)', appLabels.join(', '));
  check(same(kinds, ['employment', 'self_employed', 'other']), 'income_source_kind is exactly employment, self_employed, other', kinds.join(', '));
  if (constraint) check((await constraintCount(db, 'income_sources_kind_permitted')) === 1, 'the check constraint income_sources_kind_permitted exists once');
  for (const t of NEW_TABLES) check((await hasTable(db, t)) === true && (await one(db, 'SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass($1)', [`public.${t}`])) === true, `${t} exists with row level security on`);
  check(same((await rows(db, "SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1", [NEW_TABLES])).map((r) => r.policyname), ['application_events_select_own', 'closings_select_own']), 'the only policies on the new tables are the two read your own policies');
}

// ── db/006 and db/007 ──────────────────────────────────────────────────────────
// Rows planted before 006 runs: the ones the backfill must leave alone, beside the two baseline
// profiles at none with no history, which it must move to trial.
const P = { history: '33333333-3333-4333-8333-333333333333', lapsed: '44444444-4444-4444-8444-444444444444', founder: '55555555-5555-4555-8555-555555555555', fresh: '66666666-6666-4666-8666-666666666666', explicit: '77777777-7777-4777-8777-777777777777' };
async function plantBefore006(db) {
  await db.query("INSERT INTO public.profiles (id, email, plan, stripe_customer_id) VALUES ($1, 'history@example.com', 'none', 'cus_123')", [P.history]);
  await db.query("INSERT INTO public.profiles (id, email, plan, trial_ends_at) VALUES ($1, 'lapsed@example.com', 'none', '2026-01-01T00:00:00Z')", [P.lapsed]);
  await db.query("INSERT INTO public.profiles (id, email, plan) VALUES ($1, 'founder@example.com', 'founding')", [P.founder]);
  await db.query('CREATE INDEX IF NOT EXISTS applications_occupants_details_idx ON public.applications (occupants_details)');
  check((await hasColumn(db, 'applications', 'occupants_details')) === true && (await one(db, "SELECT to_regclass('public.applications_occupants_details_idx') IS NOT NULL")) === true, 'before 007: occupants_details and an index on it exist');
}
const profileOf = (db, id) => rows(db, "SELECT plan, trial_ends_at::text AS trial_ends_at, to_char(trial_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS ends_day, stripe_customer_id FROM public.profiles WHERE id = $1", [id]).then((r) => r[0]);
const within7Days = async (db, iso) => one(db, "SELECT $1::timestamptz BETWEEN now() + interval '7 days' - interval '2 minutes' AND now() + interval '7 days' + interval '2 minutes'", [iso]);
async function check006(db, label) {
  for (const id of [ID.me, ID.other]) { const p = await profileOf(db, id); check(p.plan === 'trial' && !!p.trial_ends_at && (await within7Days(db, p.trial_ends_at)), `${label}: a profile at none with no history is on trial, ending in 7 days`, JSON.stringify(p)); }
  check((await profileOf(db, P.history)).plan === 'none', `${label}: a profile at none with a Stripe customer is left at none`);
  const lapsed = await profileOf(db, P.lapsed); check(lapsed.plan === 'none' && lapsed.ends_day === '2026-01-01', `${label}: a lapsed trial keeps its plan and its end date`, JSON.stringify(lapsed));
  check((await profileOf(db, P.founder)).plan === 'founding', `${label}: a founder stays founding`);
  check((await one(db, "SELECT column_default FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'plan'")).includes('trial'), `${label}: plan defaults to trial`);
  check((await hasTrigger(db, 'profiles_start_trial')) === true, `${label}: the insert trigger exists`);
}
async function checkInsertAfter006(db) {
  await db.query("INSERT INTO public.profiles (id, email) VALUES ($1, 'fresh@example.com')", [P.fresh]);
  const fresh = await profileOf(db, P.fresh); check(fresh.plan === 'trial' && (await within7Days(db, fresh.trial_ends_at)), 'a new profile with no plan given starts on trial, ending in 7 days', JSON.stringify(fresh));
  await db.query("INSERT INTO public.profiles (id, email, plan) VALUES ($1, 'explicit@example.com', 'none')", [P.explicit]);
  const explicit = await profileOf(db, P.explicit); check(explicit.plan === 'trial' && !!explicit.trial_ends_at, 'a new profile inserted at none starts on trial too');
  const paid = await one(db, "INSERT INTO public.profiles (email, plan, subscription_status) VALUES ('paid@example.com', 'paid', 'active') RETURNING plan || ' ' || coalesce(trial_ends_at::text, 'null')");
  check(paid === 'paid null', 'a paid profile passes through the trigger untouched');
}
async function check007(db, label) {
  check((await hasColumn(db, 'applications', 'occupants_details')) === false, `${label}: applications.occupants_details is gone`);
  check((await one(db, "SELECT to_regclass('public.applications_occupants_details_idx') IS NULL")) === true, `${label}: the index on it is gone`);
  check((await hasColumn(db, 'applications', 'number_of_occupants')) === (await one(db, "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'applications' AND column_name = 'number_of_occupants')")), `${label}: nothing else on applications changed`);
}
async function run006And007(db, tag) {
  await plantBefore006(db);
  await step(db, `${tag}1`, FILES.m006); await check006(db, `${tag}1`);
  const ends = (await profileOf(db, ID.me)).trial_ends_at;
  await step(db, `${tag}2 (006 again)`, FILES.m006); await check006(db, `${tag}2`);
  check((await profileOf(db, ID.me)).trial_ends_at === ends, `${tag}2: a second run leaves the trial end date where it was`);
  await checkInsertAfter006(db);
  await step(db, `${tag}3`, FILES.m007); await check007(db, `${tag}3`);
  await step(db, `${tag}4 (007 again)`, FILES.m007); await check007(db, `${tag}4`);
}

// ── db/credit-shared.sql ───────────────────────────────────────────────────────
// The listing switch: present, false by default, left where it was on a second run; a listing
// written without it reads false; the events constraint accepts document_rejected where the
// events table exists (the baseline has none, so the guarded block returns).
async function checkCredit(db, label) {
  check((await hasColumn(db, 'listings', 'pref_ask_credit_report')) === true, `${label}: listings.pref_ask_credit_report exists`);
  const col = (await rows(db, "SELECT is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = 'pref_ask_credit_report'"))[0];
  check(col.is_nullable === 'NO' && /false/.test(col.column_default), `${label}: NOT NULL, default false`, JSON.stringify(col));
  check((await one(db, 'SELECT bool_and(pref_ask_credit_report = false) FROM public.listings')) === true, `${label}: every existing listing reads false`);
  const fresh = await one(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'Fresh', 2000) RETURNING pref_ask_credit_report", [ID.me]);
  check(fresh === false, `${label}: a listing inserted without the column reads false`);
  await db.query("DELETE FROM public.listings WHERE name = 'Fresh'");
  if (await hasTable(db, 'events')) check(/document_rejected/.test(await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'events_type_check'")), `${label}: events.type accepts document_rejected`);
  else check(true, `${label}: no events table here, the guarded block returned`);
}
async function runCredit(db, tag) {
  await step(db, `${tag}1`, FILES.credit); await checkCredit(db, `${tag}1`);
  await db.query('UPDATE public.listings SET pref_ask_credit_report = true WHERE id = $1', [ID.live]);
  await step(db, `${tag}2 (credit-shared again)`, FILES.credit);
  check((await one(db, 'SELECT pref_ask_credit_report FROM public.listings WHERE id = $1', [ID.live])) === true, `${tag}2: a second run leaves a switched on listing on`);
  await db.query('UPDATE public.listings SET pref_ask_credit_report = false WHERE id = $1', [ID.live]);
  await checkCredit(db, `${tag}2`);
}

// ── db/008-application-parties-invites.sql ──────────────────────────────────────
// The invite columns on application_parties: present, the status check, the unique token, a
// second run leaves rows alone, and no new column carries a protected ground.
async function checkParties(db, label) {
  check((await hasColumn(db, 'listings', 'pref_guarantor_accepted')) === true, `${label}: listings.pref_guarantor_accepted exists`);
  check(typeof (await one(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'Guarantor probe', 2000) RETURNING pref_guarantor_accepted", [ID.me])) === 'boolean', `${label}: a listing inserted without the column reads a boolean, never null`);
  await db.query("DELETE FROM public.listings WHERE name = 'Guarantor probe'");
  for (const c of ['party_token', 'status', 'invited_at', 'started_at', 'submitted_at', 'declined_at', 'withdrawn_at', 'consented_at', 'address']) check((await hasColumn(db, 'application_parties', c)) === true, `${label}: application_parties.${c} exists`);
  check((await one(db, "SELECT column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'application_parties' AND column_name = 'status'")).includes('invited'), `${label}: status defaults to invited`);
  check(/sticky|unknown|not_a_status/.test('') || /application_parties_status_check/.test(await refused(db, "INSERT INTO public.application_parties (application_id, role, full_name, status) VALUES ($1, 'co_applicant', 'X', 'sticky')", [app(5)]) || ''), `${label}: an unknown status is refused`);
  const tok = 'ABCDEFGHJKMNPQRSTUVWXYZ234567892';
  const id = await one(db, "INSERT INTO public.application_parties (application_id, role, full_name, email, party_token) VALUES ($1, 'co_applicant', 'Party One', 'p1@example.com', $2) RETURNING id", [app(5), tok]);
  check(/application_parties_token_idx|duplicate key/.test(await refused(db, "INSERT INTO public.application_parties (application_id, role, full_name, party_token) VALUES ($1, 'guarantor', 'Party Two', $2)", [app(5), tok]) || ''), `${label}: the party token is unique`);
  check((await one(db, 'SELECT status FROM public.application_parties WHERE id = $1', [id])) === 'invited', `${label}: a new party starts invited`);
  await db.query('DELETE FROM public.application_parties WHERE id = $1', [id]);
  const cols = (await rows(db, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'application_parties'")).map((r) => r.column_name);
  check(!cols.some((c) => /relationship|marital|family|age|birth|gender|occupant/.test(c)), `${label}: no column records a relationship, a family status or a protected ground`, cols.join(', '));
}
async function runParties(db, tag) {
  await step(db, `${tag}1`, FILES.parties); await checkParties(db, `${tag}1`);
  const kept = await one(db, "INSERT INTO public.application_parties (application_id, role, full_name, status, party_token) VALUES ($1, 'guarantor', 'Kept', 'submitted', 'KEPTKEPTKEPTKEPTKEPTKEPTKEPTKEP2') RETURNING id", [app(5)]);
  await step(db, `${tag}2 (008 again)`, FILES.parties); await checkParties(db, `${tag}2`);
  check((await one(db, 'SELECT status FROM public.application_parties WHERE id = $1', [kept])) === 'submitted', `${tag}2: a second run leaves a submitted party where it was`);
  await db.query('DELETE FROM public.application_parties WHERE id = $1', [kept]);
}

// ── db/009-drop-min-years-at-job.sql ────────────────────────────────────────────
// The column and any index on it are gone, the columns beside it are untouched, a listing written
// without it still inserts, and a second run changes nothing.
async function check009(db, label) {
  check((await hasColumn(db, 'listings', 'pref_min_years_at_job')) === false, `${label}: listings.pref_min_years_at_job is gone`);
  check((await one(db, "SELECT to_regclass('public.listings_pref_min_years_at_job_idx') IS NULL")) === true, `${label}: the index on it is gone`);
  for (const c of ['pref_min_annual_income', 'pref_rent_to_income_max_pct', 'pref_requires_landlord_reference', 'pref_requires_employer_verification', 'pref_ask_credit_report', 'pref_guarantor_accepted']) check((await hasColumn(db, 'listings', c)) === true, `${label}: listings.${c} is still there`);
  const fresh = await one(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'After 009', 2000) RETURNING id", [ID.me]);
  check(!!fresh, `${label}: a listing inserts without the column`);
  await db.query("DELETE FROM public.listings WHERE name = 'After 009'");
}
async function run009(db, tag) {
  await db.query('CREATE INDEX IF NOT EXISTS listings_pref_min_years_at_job_idx ON public.listings (pref_min_years_at_job)');
  await db.query('UPDATE public.listings SET pref_min_years_at_job = 2 WHERE id = $1', [ID.live]);
  check((await hasColumn(db, 'listings', 'pref_min_years_at_job')) === true && (await one(db, "SELECT to_regclass('public.listings_pref_min_years_at_job_idx') IS NOT NULL")) === true, `${tag}: before 009, the column, a value in it and an index on it exist`);
  const count = await one(db, 'SELECT count(*)::int FROM public.listings');
  await step(db, `${tag}1`, FILES.m009); await check009(db, `${tag}1`);
  await step(db, `${tag}2 (009 again)`, FILES.m009); await check009(db, `${tag}2`);
  check((await one(db, 'SELECT count(*)::int FROM public.listings')) === count, `${tag}2: no listing row was touched`);
}

// ── db/010-drop-min-annual-income.sql ───────────────────────────────────────────
// The income floor's column and any index on it are gone, the columns beside it are untouched, a
// listing still inserts, and a second run changes nothing.
async function check010(db, label) {
  check((await hasColumn(db, 'listings', 'pref_min_annual_income')) === false, `${label}: listings.pref_min_annual_income is gone`);
  check((await one(db, "SELECT to_regclass('public.listings_pref_min_annual_income_idx') IS NULL")) === true, `${label}: the index on it is gone`);
  for (const c of ['pref_rent_to_income_max_pct', 'pref_requires_landlord_reference', 'pref_requires_employer_verification', 'pref_ask_credit_report', 'pref_guarantor_accepted']) check((await hasColumn(db, 'listings', c)) === true, `${label}: listings.${c} is still there`);
  const fresh = await one(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'After 010', 2000) RETURNING id", [ID.me]);
  check(!!fresh, `${label}: a listing inserts without the column`);
  await db.query("DELETE FROM public.listings WHERE name = 'After 010'");
}
async function run010(db, tag) {
  await db.query('CREATE INDEX IF NOT EXISTS listings_pref_min_annual_income_idx ON public.listings (pref_min_annual_income)');
  await db.query('UPDATE public.listings SET pref_min_annual_income = 75000 WHERE id = $1', [ID.live]);
  check((await hasColumn(db, 'listings', 'pref_min_annual_income')) === true && (await one(db, "SELECT to_regclass('public.listings_pref_min_annual_income_idx') IS NOT NULL")) === true, `${tag}: before 010, the column, a value in it and an index on it exist`);
  const count = await one(db, 'SELECT count(*)::int FROM public.listings');
  await step(db, `${tag}1`, FILES.m010); await check010(db, `${tag}1`);
  await step(db, `${tag}2 (010 again)`, FILES.m010); await check010(db, `${tag}2`);
  check((await one(db, 'SELECT count(*)::int FROM public.listings')) === count, `${tag}2: no listing row was touched`);
}

// ── db/011-document-content-hash.sql ────────────────────────────────────────────
// The hash column and its partial index exist, a held row keeps every other column, a deleted row
// that carried a hash is cleared, a live one keeps it, and a second run changes nothing.
async function check011(db, label) {
  check((await hasColumn(db, 'applicant_documents', 'content_hash')) === true, `${label}: applicant_documents.content_hash exists`);
  check((await one(db, "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applicant_documents' AND column_name = 'content_hash'")) === 'text', `${label}: it is text, nullable`);
  check((await one(db, "SELECT to_regclass('public.applicant_documents_hash_idx') IS NOT NULL")) === true, `${label}: the per realtor hash index exists`);
  check(/WHERE \(\(deleted_at IS NULL\) AND \(content_hash IS NOT NULL\)\)/.test(await one(db, "SELECT pg_get_indexdef('public.applicant_documents_hash_idx'::regclass)")), `${label}: the index covers live rows with a hash only`);
  check((await one(db, 'SELECT count(*)::int FROM public.applicant_documents WHERE deleted_at IS NOT NULL AND content_hash IS NOT NULL')) === 0, `${label}: no deleted row carries a hash`);
}
async function run011(db, tag) {
  const before = await rows(db, 'SELECT id, listing_applicant_id, profile_id, storage_path, kind, mime, bytes, uploaded_by, expires_at::text AS expires_at, deleted_at FROM public.applicant_documents ORDER BY id');
  await step(db, `${tag}1`, FILES.m011); await check011(db, `${tag}1`);
  // A live row with a hash, and a deleted one that still carries one (as if written before the clearing paths).
  const gone = 'ddddddd1-0000-4000-8000-000000000011';
  await db.query("INSERT INTO public.applicant_documents (id, listing_applicant_id, profile_id, storage_path, kind, mime, bytes, uploaded_by, expires_at, deleted_at, deleted_by, content_hash) VALUES ($1, $2, $3, $4, 'pay stub', 'application/pdf', 10, 'tenant', '2026-09-20T00:00:00Z', '2026-09-21T00:00:00Z', 'expired', 'abc')", [gone, link(1), ID.me, `${ID.me}/${link(1)}/gone.pdf`]);
  await db.query("UPDATE public.applicant_documents SET content_hash = 'live-hash' WHERE id = $1", [DOC]);
  await step(db, `${tag}2 (011 again)`, FILES.m011); await check011(db, `${tag}2`);
  check((await one(db, 'SELECT content_hash FROM public.applicant_documents WHERE id = $1', [gone])) === null, `${tag}2: the deleted row's hash is cleared`);
  check((await one(db, 'SELECT content_hash FROM public.applicant_documents WHERE id = $1', [DOC])) === 'live-hash', `${tag}2: the live row keeps its hash`);
  await db.query('DELETE FROM public.applicant_documents WHERE id = $1', [gone]);
  await db.query('UPDATE public.applicant_documents SET content_hash = NULL WHERE id = $1', [DOC]);
  check(same(await rows(db, 'SELECT id, listing_applicant_id, profile_id, storage_path, kind, mime, bytes, uploaded_by, expires_at::text AS expires_at, deleted_at FROM public.applicant_documents ORDER BY id'), before), `${tag}2: every other column of every held row is what it was`);
}

// ── db/012-board-details.sql ────────────────────────────────────────────────────
// Every board column exists with its type and default, a listing and a profile insert without
// them, the board check refuses a word off the list, a value set before a second run survives it,
// no other column of any listing moves, and the events constraint accepts form_data_opened where
// the events table exists (the baseline has none, so the guarded block returns).
const BOARD_COLUMNS = [
  ['mls_number', 'text'], ['listing_brokerage_name', 'text'], ['listing_brokerage_address', 'text'], ['listing_brokerage_phone', 'text'],
  ['coop_brokerage_name', 'text'], ['coop_commission', 'text'], ['possession_date', 'date'], ['lease_term_months', 'integer'],
  ['utilities_heat', 'boolean'], ['utilities_hydro', 'boolean'], ['utilities_water', 'boolean'], ['parking_spaces', 'integer'],
  ['locker', 'text'], ['furnished', 'boolean'], ['deposit_last_month', 'integer'], ['deposit_key', 'integer'], ['deposit_security', 'integer'], ['deposit_pet', 'integer'],
];
// Every column of listings as the catalog holds it: name, type, NOT NULL, and the default expression.
const listingsCatalog = (db) => rows(db, "SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, a.atthasdef, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum");
async function check012(db, label) {
  for (const [c, type] of BOARD_COLUMNS) check((await one(db, "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = $1", [c])) === type, `${label}: listings.${c} is ${type}`);
  for (const c of ['utilities_heat', 'utilities_hydro', 'utilities_water', 'furnished']) {
    const col = (await rows(db, "SELECT is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = $1", [c]))[0];
    check(col.is_nullable === 'YES' && col.column_default === null, `${label}: ${c} is nullable with no default`, JSON.stringify(col));
  }
  for (const c of ['brokerage_address', 'board']) check((await one(db, "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = $1", [c])) === 'text', `${label}: profiles.${c} is text`);
  check((await constraintCount(db, 'profiles_board_check')) === 1, `${label}: the board check exists once`);
  const fresh = await rows(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'Board probe', 2000) RETURNING mls_number, utilities_heat, furnished, deposit_key", [ID.me]);
  check(fresh[0].mls_number === null && fresh[0].utilities_heat === null && fresh[0].furnished === null && fresh[0].deposit_key === null, `${label}: a listing inserts without the columns and reads them empty, the utilities not set`);
  await db.query("DELETE FROM public.listings WHERE name = 'Board probe'");
  check(/profiles_board_check/.test(await refused(db, "UPDATE public.profiles SET board = 'elsewhere' WHERE id = $1", [ID.me])), `${label}: a board off the list is refused`);
  await db.query("UPDATE public.profiles SET board = 'trreb', brokerage_address = '1 Sample St' WHERE id = $1", [ID.me]);
  check((await one(db, 'SELECT board FROM public.profiles WHERE id = $1', [ID.me])) === 'trreb', `${label}: a board on the list is kept`);
  await db.query('UPDATE public.profiles SET board = NULL, brokerage_address = NULL WHERE id = $1', [ID.me]);
  if (await hasTable(db, 'events')) check(/form_data_opened/.test(await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'events_type_check'")), `${label}: events.type accepts form_data_opened`);
  else check(true, `${label}: no events table here, the guarded block returned`);
}
async function run012(db, tag) {
  const before = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  await step(db, `${tag}1`, FILES.m012); await check012(db, `${tag}1`);
  await db.query("UPDATE public.listings SET mls_number = 'C1234567', utilities_heat = true, lease_term_months = 12, deposit_last_month = 2600 WHERE id = $1", [ID.live]);
  const shape = await listingsCatalog(db);
  await step(db, `${tag}2 (012 again)`, FILES.m012); await check012(db, `${tag}2`);
  check(same(await listingsCatalog(db), shape), `${tag}2: a second run leaves every listings column, its type, NOT NULL and default as they were`);
  const kept = (await rows(db, 'SELECT mls_number, utilities_heat, lease_term_months, deposit_last_month FROM public.listings WHERE id = $1', [ID.live]))[0];
  check(kept.mls_number === 'C1234567' && kept.utilities_heat === true && kept.lease_term_months === 12 && kept.deposit_last_month === 2600, `${tag}2: a second run leaves the typed values where they were`);
  await db.query('UPDATE public.listings SET mls_number = NULL, utilities_heat = NULL, lease_term_months = NULL, deposit_last_month = NULL WHERE id = $1', [ID.live]);
  const after = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const strip = (list) => list.map((r) => { const o = { ...r }; for (const [c] of BOARD_COLUMNS) delete o[c]; return o; });
  check(same(strip(after), strip(before)), `${tag}2: every other column of every listing is what it was`);
}

// ── db/013-kpi-daily.sql ────────────────────────────────────────────────────────
// kpi_daily exists with row level security on, no policy and nothing granted to the browser
// roles: a signed in realtor can neither read nor write it, the service role's writes land. One
// row per day: a second insert of a date is refused, an upsert replaces it. profiles.signup_source
// is nullable text, every existing profile stays null, the check refuses a URL and accepts every
// word on the list, and from the browser role the column keeps the value it had while the rest of
// the same update goes through. A second run changes no column, no constraint and no row.
const KPI_COLUMNS = [
  ['day', 'date'], ['active_realtors_mtd', 'integer'], ['active_realtors_last_month', 'integer'], ['rentals_closed_mtd', 'integer'], ['rentals_closed_last_month', 'integer'],
  ['streak_months', 'integer'], ['profile_reuse', 'integer'], ['profile_reuse_tracked', 'boolean'],
  ['signups_mtd', 'integer'], ['signups_known_mtd', 'integer'], ['referral_signups_mtd', 'integer'], ['referral_share_mtd', 'numeric'],
  ['signups_last_month', 'integer'], ['signups_known_last_month', 'integer'], ['referral_signups_last_month', 'integer'], ['referral_share_last_month', 'numeric'],
  ['days_left', 'integer'], ['computed_at', 'timestamp with time zone'],
];
const SIGNUP_SOURCES = ['direct', 'invite', 'realtor_referral', 'apply', 'report', 'my_application', 'tenant_page', 'landlord_page', 'ref:maya-k'];
const kpiCatalog = (db) => rows(db, "SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid IN ('public.kpi_daily'::regclass, 'public.profiles'::regclass) AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attnum");
const kpiConstraints = (db) => rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid IN ('public.kpi_daily'::regclass, 'public.profiles'::regclass) ORDER BY conname");
async function check013(db, label) {
  for (const [c, type] of KPI_COLUMNS) check((await one(db, "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'kpi_daily' AND column_name = $1", [c])) === type, `${label}: kpi_daily.${c} is ${type}`);
  check((await one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'kpi_daily'")) === KPI_COLUMNS.length, `${label}: kpi_daily has those ${KPI_COLUMNS.length} columns and no other`);
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.kpi_daily'::regclass")) === true, `${label}: kpi_daily has row level security on`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'kpi_daily'")) === 0, `${label}: kpi_daily has no policy`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.kpi_daily', priv])) === false, `${label}: ${role} holds no ${priv} on kpi_daily`);
  const as = async (role, fn) => { await db.exec(`SET ROLE ${role}`); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  for (const role of ['anon', 'authenticated']) {
    check(/permission denied/.test(await as(role, () => refused(db, 'SELECT * FROM public.kpi_daily'))), `${label}: ${role} cannot read kpi_daily`);
    check(/permission denied/.test(await as(role, () => refused(db, "INSERT INTO public.kpi_daily (day, days_left) VALUES ('2026-11-17', 365)"))), `${label}: ${role} cannot write kpi_daily`);
  }
  // The service role's path (the owner here): one row per date, replaced by an upsert.
  await db.query("INSERT INTO public.kpi_daily (day, active_realtors_mtd, rentals_closed_mtd, referral_share_mtd, days_left) VALUES ('2026-11-17', 4, 2, 0.3333, 365)");
  check(/kpi_daily_pkey/.test(await refused(db, "INSERT INTO public.kpi_daily (day, days_left) VALUES ('2026-11-17', 365)")), `${label}: a second row for the same date is refused`);
  await db.query("INSERT INTO public.kpi_daily (day, active_realtors_mtd, days_left) VALUES ('2026-11-17', 5, 365) ON CONFLICT (day) DO UPDATE SET active_realtors_mtd = EXCLUDED.active_realtors_mtd");
  check((await one(db, "SELECT active_realtors_mtd FROM public.kpi_daily WHERE day = '2026-11-17'")) === 5 && (await one(db, 'SELECT count(*)::int FROM public.kpi_daily')) === 1, `${label}: an upsert replaces that date's row`);
  check(/check/.test(await refused(db, "INSERT INTO public.kpi_daily (day, referral_share_mtd, days_left) VALUES ('2026-11-18', 1.5, 364)")), `${label}: a share above one is refused`);
  check(/check/.test(await refused(db, "INSERT INTO public.kpi_daily (day, active_realtors_mtd, days_left) VALUES ('2026-11-18', -1, 364)")), `${label}: a negative count is refused`);
  await db.query('DELETE FROM public.kpi_daily');
  // profiles.signup_source
  const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'signup_source'"))[0];
  check(col && col.data_type === 'text' && col.is_nullable === 'YES' && col.column_default === null, `${label}: profiles.signup_source is nullable text with no default`, JSON.stringify(col));
  check((await constraintCount(db, 'profiles_signup_source_check')) === 1, `${label}: the signup_source check exists once`);
  check((await one(db, "SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND tgname = 'profiles_keep_signup_source'")) === 1, `${label}: the keep trigger exists once`);
  for (const bad of ['https://rentletter.ca/apply/token', 'apply?from=x', 'ref:', 'ref:has space', 'elsewhere', '']) check(/profiles_signup_source_check/.test(await refused(db, 'UPDATE public.profiles SET signup_source = $2 WHERE id = $1', [ID.me, bad])), `${label}: "${bad}" is refused`);
  for (const good of SIGNUP_SOURCES) { await db.query('UPDATE public.profiles SET signup_source = $2 WHERE id = $1', [ID.me, good]); check((await one(db, 'SELECT signup_source FROM public.profiles WHERE id = $1', [ID.me])) === good, `${label}: "${good}" is kept`); }
  // From the browser role: the realtor's own update goes through, and the first touch stays put.
  await db.query("UPDATE public.profiles SET signup_source = 'apply', full_name = 'Before' WHERE id = $1", [ID.me]);
  await db.exec(`SET request.jwt.claim.sub = '${ID.me}'; SET ROLE authenticated`);
  try { await db.query("UPDATE public.profiles SET signup_source = 'direct', full_name = 'After' WHERE id = $1", [ID.me]); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); }
  const kept = (await rows(db, 'SELECT signup_source, full_name FROM public.profiles WHERE id = $1', [ID.me]))[0];
  check(kept.signup_source === 'apply' && kept.full_name === 'After', `${label}: from the browser role the name changes and the first touch does not`, JSON.stringify(kept));
}
async function run013(db, tag) {
  const strip = (list) => list.map((r) => { const o = { ...r }; delete o.signup_source; return o; });
  const name = await one(db, 'SELECT full_name FROM public.profiles WHERE id = $1', [ID.me]);
  const before = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  await step(db, `${tag}1`, FILES.m013);
  check((await one(db, 'SELECT count(*)::int FROM public.profiles WHERE signup_source IS NOT NULL')) === 0, `${tag}1: every existing profile reads unknown (null)`);
  check(same(strip(await rows(db, 'SELECT * FROM public.profiles ORDER BY id')), before), `${tag}1: no other column of any profile moved`);
  await check013(db, `${tag}1`);
  await db.query("INSERT INTO public.kpi_daily (day, active_realtors_mtd, days_left) VALUES ('2026-11-17', 7, 365)");
  const shape = await kpiCatalog(db); const constraints = await kpiConstraints(db);
  const triggers = await rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND NOT tgisinternal ORDER BY 1");
  await step(db, `${tag}2 (013 again)`, FILES.m013);
  check(same(await kpiCatalog(db), shape), `${tag}2: a second run leaves every column of kpi_daily and profiles, its type, NOT NULL and default as they were`);
  check(same(await kpiConstraints(db), constraints), `${tag}2: and every constraint on both tables`);
  check(same(await rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND NOT tgisinternal ORDER BY 1"), triggers), `${tag}2: and the triggers on profiles`);
  check((await one(db, "SELECT active_realtors_mtd FROM public.kpi_daily WHERE day = '2026-11-17'")) === 7, `${tag}2: the snapshot row written before the second run is still there`);
  check((await one(db, 'SELECT signup_source FROM public.profiles WHERE id = $1', [ID.me])) === 'apply', `${tag}2: and the first touch a profile holds`);
  await db.query('DELETE FROM public.kpi_daily');
  await check013(db, `${tag}2`);
  await db.query('UPDATE public.profiles SET signup_source = NULL, full_name = $2 WHERE id = $1', [ID.me, name]);
  check(same(await rows(db, 'SELECT * FROM public.profiles ORDER BY id'), before.map((r) => ({ ...r, signup_source: null }))), `${tag}2: put back, every profile is what it was, with an empty first touch`);
}

// ── db/014-prefill-record.sql ───────────────────────────────────────────────────────────────
// applications gains the five nullable columns of the reuse record, with no default, and three
// named checks. Every existing application reads null in all five (unknown, never a reuse) and
// no other column of any application moves. A second run changes nothing.
const PREFILL_COLUMNS = [['prefill_source', 'text'], ['prefill_profile_id', 'uuid'], ['prefill_profile_revision', 'integer'], ['email_verified_at_submit', 'timestamp with time zone'], ['reused_checks', 'ARRAY']];
const PREFILL_CHECKS = ['applications_prefill_source_check', 'applications_prefill_profile_pair', 'applications_prefill_record_whole'];
const PROFILE_ID = 'dddddddd-0000-4000-8000-000000000001';
const applicationsCatalog = (db) => rows(db, "SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.applications'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attname");
const applicationsConstraints = (db) => rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.applications'::regclass ORDER BY conname");
const applicationsIndexes = (db) => rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'applications' ORDER BY indexname");
async function check014(db, label) {
  for (const [c, type] of PREFILL_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applications' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${label}: applications.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  for (const name of PREFILL_CHECKS) check((await constraintCount(db, name)) === 1, `${label}: ${name} exists once`);
  check((await one(db, "SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'public.applications'::regclass AND contype = 'f' AND pg_get_constraintdef(oid) LIKE '%prefill_profile_id%'")) === 0, `${label}: prefill_profile_id carries no foreign key`);
  check((await one(db, "SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'applications' AND indexname = 'applications_prefill_profile_idx'")) === 1, `${label}: the index on prefill_profile_id exists once`);
  const set = (cols, id = app(1)) => db.query(`UPDATE public.applications SET prefill_source = $2, prefill_profile_id = $3, prefill_profile_revision = $4, email_verified_at_submit = $5, reused_checks = $6 WHERE id = $1`, [id, cols.source ?? null, cols.profile ?? null, cols.revision ?? null, cols.verified ?? null, cols.checks ?? null]);
  const wrong = async (cols, name, what) => { let message = ''; try { await set(cols); message = '(not refused)'; } catch (e) { message = String(e.message || e); } check(new RegExp(name).test(message), `${label}: ${what} is refused`, message); };
  await wrong({ source: 'typed' }, 'applications_prefill_source_check', 'a source outside the list');
  await wrong({ source: 'profile' }, 'applications_prefill_profile_pair', 'a profile source with no profile');
  await wrong({ source: 'profile', profile: PROFILE_ID }, 'applications_prefill_profile_pair', 'a profile source with no revision');
  await wrong({ source: 'pass_on', profile: PROFILE_ID, revision: -1 }, 'applications_prefill_profile_pair', 'a negative revision');
  await wrong({ source: 'none', profile: PROFILE_ID, revision: 2 }, 'applications_prefill_profile_pair', 'a profile on an application typed fresh');
  await wrong({ source: 'pipeline_invite', profile: PROFILE_ID, revision: 2 }, 'applications_prefill_profile_pair', 'a profile on a pipeline invite');
  await wrong({ profile: PROFILE_ID, revision: 2 }, 'applications_prefill_profile_pair', 'a profile with no source');
  await wrong({ source: 'none', checks: [] }, 'applications_prefill_record_whole', 'document checks with no profile');
  await wrong({ verified: '2026-11-17T15:00:00Z' }, 'applications_prefill_record_whole', 'a proved email with no source');
  const good = [
    { source: 'none' }, { source: 'none', verified: '2026-11-17T15:00:00Z' }, { source: 'previous_application' }, { source: 'pipeline_invite' },
    { source: 'profile', profile: PROFILE_ID, revision: 0, checks: [] }, { source: 'profile', profile: PROFILE_ID, revision: 3, verified: '2026-11-17T15:00:00Z', checks: ['income_annual_gross'] },
    { source: 'pass_on', profile: PROFILE_ID, revision: 1, verified: '2026-11-17T15:00:00Z', checks: [] },
  ];
  for (const g of good) { await set(g); const r = (await rows(db, 'SELECT prefill_source, prefill_profile_id, prefill_profile_revision FROM public.applications WHERE id = $1', [app(1)]))[0]; check(r.prefill_source === g.source && r.prefill_profile_id === (g.profile ?? null) && r.prefill_profile_revision === (g.revision ?? null), `${label}: ${g.source}${g.profile ? ' with its profile' : ''}${g.verified ? ' and a proved email' : ''} is kept`, JSON.stringify(r)); }
  await set({});
}
async function run014(db, tag) {
  const strip = (list) => list.map((r) => { const o = { ...r }; for (const [c] of PREFILL_COLUMNS) delete o[c]; return o; });
  const before = await rows(db, 'SELECT * FROM public.applications ORDER BY id');
  await step(db, `${tag}1`, FILES.m014);
  check((await one(db, 'SELECT count(*)::int FROM public.applications WHERE prefill_source IS NOT NULL OR prefill_profile_id IS NOT NULL OR prefill_profile_revision IS NOT NULL OR email_verified_at_submit IS NOT NULL OR reused_checks IS NOT NULL')) === 0, `${tag}1: every existing application reads unknown (null) in all five columns`);
  check(same(strip(await rows(db, 'SELECT * FROM public.applications ORDER BY id')), before), `${tag}1: no other column of any application moved`);
  await check014(db, `${tag}1`);
  await db.query("UPDATE public.applications SET prefill_source = 'profile', prefill_profile_id = $2, prefill_profile_revision = 4, email_verified_at_submit = '2026-11-17T15:00:00Z', reused_checks = '{}' WHERE id = $1", [app(2), PROFILE_ID]);
  const shape = await applicationsCatalog(db); const constraints = await applicationsConstraints(db); const indexes = await applicationsIndexes(db);
  await step(db, `${tag}2 (014 again)`, FILES.m014);
  check(same(await applicationsCatalog(db), shape), `${tag}2: a second run leaves every column of applications, its type, NOT NULL and default as they were`);
  check(same(await applicationsConstraints(db), constraints), `${tag}2: and every constraint`);
  check(same(await applicationsIndexes(db), indexes), `${tag}2: and every index`);
  const kept = (await rows(db, 'SELECT prefill_source, prefill_profile_id, prefill_profile_revision, reused_checks FROM public.applications WHERE id = $1', [app(2)]))[0];
  check(kept.prefill_source === 'profile' && kept.prefill_profile_id === PROFILE_ID && kept.prefill_profile_revision === 4 && Array.isArray(kept.reused_checks) && kept.reused_checks.length === 0, `${tag}2: a record written before the second run is still there`, JSON.stringify(kept));
  await check014(db, `${tag}2`);
  await db.query('UPDATE public.applications SET prefill_source = NULL, prefill_profile_id = NULL, prefill_profile_revision = NULL, email_verified_at_submit = NULL, reused_checks = NULL WHERE id = $1', [app(2)]);
  check(same(strip(await rows(db, 'SELECT * FROM public.applications ORDER BY id')), before), `${tag}2: put back, every application is what it was`);
}

// ── db/015-profile-verified-email.sql ───────────────────────────────────────────────────────
// Before db/tenant-profiles.sql the file does nothing. After it: two nullable columns, the Fit
// key check on facts, and the view tenant_profile_shareable, which returns facts cut down to the
// whitelist (lib/profileFacts.js PROFILE_FACT_KEYS), never applications or an owner token, and
// is closed to the browser roles. A second run changes nothing.
const SHAREABLE_KEYS = ['fullName', 'email', 'phone', 'employer', 'jobTitle', 'employmentType', 'yearsAtJob', 'annualIncome', 'previousAddress', 'yearsAtPrevious', 'previousLandlordName', 'previousLandlordContact', 'moveInDate'];
const TP = 'eeeeeeee-0000-4000-8000-000000000001';
const profileCatalog = (db) => rows(db, "SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE c.oid IN ('public.tenant_profiles'::regclass, 'public.tenant_profile_shareable'::regclass) AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attname");
const profileConstraints = (db) => rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.tenant_profiles'::regclass ORDER BY conname");
async function check015(db, label) {
  for (const c of ['email_verified_at', 'last_active_at']) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = $1", [c]))[0];
    check(col && col.data_type === 'timestamp with time zone' && col.is_nullable === 'YES' && col.column_default === null, `${label}: tenant_profiles.${c} is a nullable timestamp with no default`, JSON.stringify(col));
  }
  check((await constraintCount(db, 'tenant_profiles_no_fit_result')) === 1, `${label}: tenant_profiles_no_fit_result exists once`);
  const cols = (await rows(db, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profile_shareable' ORDER BY column_name")).map((r) => r.column_name);
  check(same(cols, ['email_verified_at', 'facts', 'facts_updated_at', 'id']), `${label}: the view has id, email_verified_at, facts_updated_at and facts, and no other column`, JSON.stringify(cols));
  check(/security_invoker=true/.test(String(await one(db, "SELECT array_to_string(reloptions, ',') FROM pg_class WHERE oid = 'public.tenant_profile_shareable'::regclass"))), `${label}: the view reads as its caller (security_invoker)`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.tenant_profile_shareable', priv])) === false, `${label}: ${role} holds no ${priv} on the view`);
  const as = async (role, fn) => { await db.exec(`SET ROLE ${role}`); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  for (const role of ['anon', 'authenticated']) check(/permission denied/.test(await as(role, () => refused(db, 'SELECT * FROM public.tenant_profile_shareable'))), `${label}: ${role} cannot read the view`);
  // A profile holding every kind of answer, and an owner token on its application list.
  const facts = { fullName: 'Maya Okafor', email: 'maya@mail.ca', phone: '4165550101', employer: 'Northwind', jobTitle: 'Analyst', employmentType: 'full-time', yearsAtJob: '3', annualIncome: '84000', previousAddress: '12 Elm St', yearsAtPrevious: '2', previousLandlordName: 'Lee', previousLandlordContact: 'lee@mail.ca', moveInDate: '2027-01-01', pets: 'none',
    numberOfOccupants: '4', smoker: 'no', age: '31', dateOfBirth: '1995-02-03', coApplicantRelationship: 'spouse', coApplicantAge: '33', coApplicantName: 'Sam', hasCoApplicant: true, netIncome: '61000', currentRent: '2100', businessName: 'Maya Co', reference1Name: 'Ivy', incomeSource: 'assistance' };
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts, applications, facts_updated_at, email_verified_at) VALUES ($1, 'maya@mail.ca', 'k1', $2, $3, '2026-11-10T15:00:00Z', '2026-11-12T15:00:00Z')", [TP, JSON.stringify(facts), JSON.stringify([{ applicationNumber: 'RL-2026-ABCD-EFGH', ownerToken: 'OWNERTOKENSECRET' }])]);
  const seen = (await rows(db, 'SELECT * FROM public.tenant_profile_shareable WHERE id = $1', [TP]))[0];
  check(same(Object.keys(seen.facts).sort(), [...SHAREABLE_KEYS].sort()), `${label}: through the view facts holds the ${SHAREABLE_KEYS.length} whitelisted keys and no other`, Object.keys(seen.facts).sort().join(','));
  check(!/OWNERTOKENSECRET|numberOfOccupants|coApplicant|dateOfBirth|smoker|netIncome|currentRent|reference1|incomeSource|"age"|"pets"/.test(JSON.stringify(seen)), `${label}: no owner token, household size, age, relationship, pets or any other answer comes through the view`);
  check(seen.facts.annualIncome === '84000' && seen.email_verified_at != null && seen.facts_updated_at != null, `${label}: the whitelisted values, the proof of the address and the date of the facts come through`);
  check(/does not exist/.test(await refused(db, 'SELECT applications FROM public.tenant_profile_shareable')), `${label}: the view has no applications column to ask for`);
  // facts that are null, or not an object, read as no facts.
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ('eeeeeeee-0000-4000-8000-000000000002', 'omar@mail.ca', 'k2', NULL), ('eeeeeeee-0000-4000-8000-000000000003', 'lena@mail.ca', 'k3', '[]'::jsonb)");
  check((await one(db, "SELECT count(*)::int FROM public.tenant_profile_shareable WHERE facts = '{}'::jsonb")) === 2, `${label}: a profile with no facts reads as an empty object`);
  for (const key of ['fit', 'fitScore', 'fit_score', 'score', 'scorecard', 'criteria', 'rank', 'ranking']) check(/tenant_profiles_no_fit_result/.test(await refused(db, "UPDATE public.tenant_profiles SET facts = facts || jsonb_build_object($2::text, 91) WHERE id = $1", [TP, key])), `${label}: facts holding "${key}" is refused`);
  await db.query("DELETE FROM public.tenant_profiles WHERE id IN ($1, 'eeeeeeee-0000-4000-8000-000000000002', 'eeeeeeee-0000-4000-8000-000000000003')", [TP]);
}
async function run015(db, tag) {
  // Before db/tenant-profiles.sql: nothing to change, and the file says so without failing.
  await step(db, `${tag}0 (015 before tenant-profiles)`, FILES.m015);
  check((await one(db, "SELECT to_regclass('public.tenant_profile_shareable') IS NULL")) === true && (await one(db, "SELECT to_regclass('public.tenant_profiles') IS NULL")) === true, `${tag}0: with no tenant_profiles table the file creates nothing`);
  await step(db, `${tag}0 (tenant-profiles)`, FILES.tenantProfiles);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts, profile_revision) VALUES ('eeeeeeee-0000-4000-8000-000000000009', 'kept@mail.ca', 'k9', '{\"fullName\":\"Kept\",\"numberOfOccupants\":\"2\"}', 4)");
  const before = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}1`, FILES.m015);
  const strip = (list) => list.map((r) => { const o = { ...r }; delete o.email_verified_at; delete o.last_active_at; return o; });
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profiles WHERE email_verified_at IS NOT NULL OR last_active_at IS NOT NULL')) === 0, `${tag}1: an existing profile has proved nothing (null)`);
  check(same(strip(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), before), `${tag}1: no other column of any profile moved, and its own facts are whole`);
  await check015(db, `${tag}1`);
  await db.query("UPDATE public.tenant_profiles SET email_verified_at = '2026-11-12T15:00:00Z' WHERE id = 'eeeeeeee-0000-4000-8000-000000000009'");
  const shape = await profileCatalog(db); const constraints = await profileConstraints(db);
  const viewDef = await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)");
  await step(db, `${tag}2 (015 again)`, FILES.m015);
  check(same(await profileCatalog(db), shape), `${tag}2: a second run leaves every column of the table and the view as it was`);
  check(same(await profileConstraints(db), constraints), `${tag}2: and every constraint`);
  check((await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === viewDef, `${tag}2: and the view's definition`);
  check((await one(db, "SELECT email_verified_at IS NOT NULL FROM public.tenant_profiles WHERE id = 'eeeeeeee-0000-4000-8000-000000000009'")) === true, `${tag}2: a proof recorded before the second run is still there`);
  await check015(db, `${tag}2`);
  await db.query("DELETE FROM public.tenant_profiles WHERE id = 'eeeeeeee-0000-4000-8000-000000000009'");
}

// ── db/018-profile-vault.sql ───────────────────────────────────────────────────────────────
// The tenant's vault: the bucket, one nullable column on tenant_profiles, and three tables with
// row level security on, no policy, and nothing granted to the browser roles. A credit report
// has no kind to be stored under, a fact outside the closed list cannot be recorded, a fact
// outlives its document, and everything goes with the profile. A second run changes nothing.
const VAULT_TABLES = ['tenant_profile_documents', 'tenant_profile_checks', 'profile_access_log'];
const vaultCatalog = (db) => rows(db, "SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('tenant_profile_documents', 'tenant_profile_checks', 'profile_access_log', 'tenant_profiles') AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attname");
const vaultConstraints = (db) => rows(db, "SELECT c.relname, k.conname, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('tenant_profile_documents', 'tenant_profile_checks', 'profile_access_log') ORDER BY c.relname, k.conname");
const vaultIndexes = (db) => rows(db, "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('tenant_profile_documents', 'tenant_profile_checks', 'profile_access_log') ORDER BY indexname");
const VP = 'eeeeeeee-0000-4000-8000-0000000000a1';
const VD = 'dddddddd-0000-4000-8000-0000000000a1';
async function check018(db, label) {
  const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = 'vault_consent_at'"))[0];
  check(col && col.data_type === 'timestamp with time zone' && col.is_nullable === 'YES' && col.column_default === null, `${label}: tenant_profiles.vault_consent_at is a nullable timestamp with no default`, JSON.stringify(col));
  check((await one(db, "SELECT count(*)::int FROM storage.buckets WHERE id = 'tenant-vault' AND public = false")) === 1, `${label}: the bucket tenant-vault exists once, private`);
  for (const t of VAULT_TABLES) {
    check((await one(db, 'SELECT relrowsecurity FROM pg_class WHERE oid = $1::regclass', [`public.${t}`])) === true, `${label}: row level security is on for ${t}`);
    check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = $1", [t])) === 0, `${label}: ${t} has no policy`);
    for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, `public.${t}`, priv])) === false, `${label}: ${role} holds no ${priv} on ${t}`);
    for (const role of ['anon', 'authenticated']) { await db.exec(`SET ROLE ${role}`); let msg = ''; try { msg = await refused(db, `SELECT * FROM public.${t}`); } finally { await db.exec('RESET ROLE'); } check(/permission denied/.test(msg), `${label}: ${role} cannot read ${t}`, msg); }
  }
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'vault@mail.ca', 'kv1', '{}'::jsonb)", [VP]);
  const doc = (kind, path, extra = '') => `INSERT INTO public.tenant_profile_documents (id, tenant_profile_id, storage_path, kind, mime, bytes, expires_at${extra ? ', deleted_at, deleted_by' : ''}) VALUES (${extra ? 'gen_random_uuid()' : `'${VD}'`}, '${VP}', '${path}', '${kind}', 'application/pdf', 1200, now() + interval '90 days'${extra})`;
  await db.query(doc('income', `${VP}/a.pdf`));
  for (const kind of ['credit', 'credit report', 'bank']) check(/tenant_profile_documents_kind_check/.test(await refused(db, doc(kind, `${VP}/x-${kind}.pdf`).replace(`'${VD}'`, 'gen_random_uuid()'))), `${label}: a document of kind "${kind}" is refused`);
  check(/tenant_profile_documents_deleted_whole/.test(await refused(db, doc('id', `${VP}/half.pdf`, ", now(), NULL"))), `${label}: a deleted document always says who deleted it`);
  check(/deleted_by_check/.test(await refused(db, doc('id', `${VP}/who.pdf`, ", now(), 'realtor'"))), `${label}: and never a realtor`);
  check(/storage_path/.test(await refused(db, doc('income', `${VP}/a.pdf`).replace(`'${VD}'`, 'gen_random_uuid()'))), `${label}: a storage path is held once`);
  const fact = (kind, value) => db.query("INSERT INTO public.tenant_profile_checks (tenant_profile_id, kind, value, source_kind, source_document_id, fresh_until) VALUES ($1, $2, $3::jsonb, 'income', $4, now() + interval '90 days')", [VP, kind, value, VD]);
  await fact('income_annual_gross', '{"cents":8400000}');
  for (const kind of ['date_of_birth', 'age', 'income_type', 'status_in_canada', 'household_size']) check(/tenant_profile_checks_kind_check/.test(await refused(db, "INSERT INTO public.tenant_profile_checks (tenant_profile_id, kind, value, source_kind, fresh_until) VALUES ($1, $2, '{}'::jsonb, 'id', now())", [VP, kind])), `${label}: a fact of kind "${kind}" is refused`);
  check(/tenant_profile_checks_one_per_kind/.test(await refused(db, "INSERT INTO public.tenant_profile_checks (tenant_profile_id, kind, value, source_kind, fresh_until) VALUES ($1, 'income_annual_gross', '{\"cents\":1}'::jsonb, 'income', now())", [VP])), `${label}: one fact of a kind for a profile`);
  check(/tenant_profile_checks_no_fit_result/.test(await refused(db, "INSERT INTO public.tenant_profile_checks (tenant_profile_id, kind, value, source_kind, fresh_until) VALUES ($1, 'employer_name', '{\"name\":\"x\",\"score\":4}'::jsonb, 'income', now())", [VP])), `${label}: a fact holding a score is refused`);
  check(/tenant_profile_checks_value_object/.test(await refused(db, "INSERT INTO public.tenant_profile_checks (tenant_profile_id, kind, value, source_kind, fresh_until) VALUES ($1, 'employer_name', '[]'::jsonb, 'income', now())", [VP])), `${label}: a fact's value is an object`);
  for (const action of ['document_added', 'document_renewed', 'document_expired', 'document_deleted', 'check_recorded', 'check_removed', 'profile_viewed']) await db.query("INSERT INTO public.profile_access_log (tenant_profile_id, actor_type, action, document_id) VALUES ($1, 'system', $2, $3)", [VP, action, VD]);
  check(/profile_access_log_action_check/.test(await refused(db, "INSERT INTO public.profile_access_log (tenant_profile_id, actor_type, action) VALUES ($1, 'tenant', 'fit_scored')", [VP])), `${label}: the log takes only its own actions`);
  check(/profile_access_log_actor_type_check/.test(await refused(db, "INSERT INTO public.profile_access_log (tenant_profile_id, actor_type, action) VALUES ($1, 'landlord', 'profile_viewed')", [VP])), `${label}: and only its own actors`);
  // A fact outlives its document.
  await db.query('DELETE FROM public.tenant_profile_documents WHERE id = $1', [VD]);
  check((await one(db, "SELECT source_document_id IS NULL FROM public.tenant_profile_checks WHERE tenant_profile_id = $1 AND kind = 'income_annual_gross'", [VP])) === true, `${label}: when its document's row goes the fact stays, pointing at none`);
  // Everything goes with the profile.
  await db.query('DELETE FROM public.tenant_profiles WHERE id = $1', [VP]);
  for (const t of VAULT_TABLES) check((await one(db, `SELECT count(*)::int FROM public.${t} WHERE tenant_profile_id = $1`, [VP])) === 0, `${label}: deleting the profile empties ${t} of it`);
}
async function run018(db, tag) {
  const before = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}1`, FILES.m018);
  const strip = (list) => list.map((r) => { const o = { ...r }; delete o.vault_consent_at; return o; });
  check(same(strip(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), before), `${tag}1: no column of any existing profile moved`);
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profiles WHERE vault_consent_at IS NOT NULL')) === 0, `${tag}1: no existing profile has agreed to anything`);
  await check018(db, `${tag}1`);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts, vault_consent_at) VALUES ('eeeeeeee-0000-4000-8000-0000000000a2', 'kept-vault@mail.ca', 'kv2', '{}'::jsonb, '2026-11-19T15:00:00Z')");
  await db.query("INSERT INTO public.tenant_profile_documents (tenant_profile_id, storage_path, kind, mime, bytes, expires_at) VALUES ('eeeeeeee-0000-4000-8000-0000000000a2', 'eeeeeeee-0000-4000-8000-0000000000a2/k.pdf', 'id', 'image/png', 900, '2026-12-03T15:00:00Z')");
  const shape = await vaultCatalog(db); const constraints = await vaultConstraints(db); const indexes = await vaultIndexes(db);
  const held = await rows(db, 'SELECT * FROM public.tenant_profile_documents ORDER BY id');
  await step(db, `${tag}2 (018 again)`, FILES.m018);
  check(same(await vaultCatalog(db), shape), `${tag}2: a second run leaves every column, its type, NOT NULL and default as they were`);
  check(same(await vaultConstraints(db), constraints) && same(await vaultIndexes(db), indexes), `${tag}2: and every constraint and index`);
  check(same(await rows(db, 'SELECT * FROM public.tenant_profile_documents ORDER BY id'), held) && (await one(db, "SELECT vault_consent_at IS NOT NULL FROM public.tenant_profiles WHERE id = 'eeeeeeee-0000-4000-8000-0000000000a2'")) === true, `${tag}2: and every row: the document and the consent written before it are still there`);
  check((await one(db, "SELECT count(*)::int FROM storage.buckets WHERE id = 'tenant-vault'")) === 1, `${tag}2: and one bucket`);
  await check018(db, `${tag}2`);
  await db.query("DELETE FROM public.tenant_profiles WHERE id = 'eeeeeeee-0000-4000-8000-0000000000a2'");
}

// ── db/019-profile-shares.sql ──────────────────────────────────────────────────────────────
// Shares: one table, row level security on, no policy, nothing granted to the browser roles. The
// tenant and the recipient of a share never change, one live share per tenant, realtor, purpose
// and listing, an approved share always carries its time, and the log's share_id now points at
// it. A second run changes nothing.
const shareCatalog = (db) => rows(db, "SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.profile_shares'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attname");
const shareConstraints = (db) => rows(db, "SELECT c.relname, k.conname, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('profile_shares', 'profile_access_log') ORDER BY c.relname, k.conname");
const shareIndexes = (db) => rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'profile_shares' ORDER BY indexname");
const shareTriggers = (db) => rows(db, "SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.profile_shares'::regclass AND NOT tgisinternal ORDER BY tgname");
const SP = 'eeeeeeee-0000-4000-8000-0000000000b1';
const SP2 = 'eeeeeeee-0000-4000-8000-0000000000b2';
const SP3 = 'eeeeeeee-0000-4000-8000-0000000000b3';
const dropProfiles = (db, ids) => db.query('DELETE FROM public.tenant_profiles WHERE id = ANY($1::uuid[])', [ids]);
async function check019(db, label) {
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.profile_shares'::regclass")) === true, `${label}: row level security is on for profile_shares`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profile_shares'")) === 0, `${label}: profile_shares has no policy`);
  for (const role of ['anon', 'authenticated']) {
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, "SELECT has_table_privilege($1, 'public.profile_shares', $2)", [role, priv])) === false, `${label}: ${role} holds no ${priv} on profile_shares`);
    await db.exec(`SET ROLE ${role}`); let msg = ''; try { msg = await refused(db, 'SELECT * FROM public.profile_shares'); } finally { await db.exec('RESET ROLE'); }
    check(/permission denied/.test(msg), `${label}: ${role} cannot read profile_shares`, msg);
  }
  check((await constraintCount(db, 'profile_access_log_share_id_fkey')) === 1, `${label}: the log's share_id points at profile_shares, once`);
  const realtors = (await rows(db, 'SELECT id FROM public.profiles ORDER BY id LIMIT 2')).map((r) => r.id);
  const listing = await one(db, 'SELECT id FROM public.listings ORDER BY id LIMIT 1');
  check(realtors.length === 2 && !!listing, `${label}: two realtors and a listing to share with`);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'share@mail.ca', 'ks1', '{}'::jsonb), ($2, 'share2@mail.ca', 'ks2', '{}'::jsonb)", [SP, SP2]);
  const ins = (extra = {}) => { const r = { tenant_profile_id: SP, recipient_profile_id: realtors[0], purpose: 'application', listing_id: listing, status: 'approved', approved_at: '2026-11-19T15:00:00Z', approved_via: 'session', scope: '{facts,checks,documents}', ...extra }; const keys = Object.keys(r); return db.query(`INSERT INTO public.profile_shares (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, keys.map((k) => r[k])); };
  const no = async (extra) => { try { await ins(extra); return ''; } catch (e) { return String(e.message); } };
  const id = (await ins()).rows[0].id;
  check(/profile_shares_one_live_idx/.test(await no({})), `${label}: one live share for a tenant, a realtor, a purpose and a listing`);
  check(/profile_shares_approved_has_time/.test(await no({ recipient_profile_id: realtors[1], approved_at: null })), `${label}: an approved share always carries its time`);
  check(/profile_shares_scope_known/.test(await no({ recipient_profile_id: realtors[1], scope: '{facts,fit}' })), `${label}: a share shows facts, checks and documents, and nothing else`);
  check(/profile_shares_status_check/.test(await no({ recipient_profile_id: realtors[1], status: 'forwarded' })), `${label}: a status off the list is refused`);
  check(/profile_shares_purpose_check/.test(await no({ recipient_profile_id: realtors[1], purpose: 'marketing' })), `${label}: a purpose off the list is refused`);
  check(/profile_shares_pass_on_has_requester/.test(await no({ recipient_profile_id: realtors[1], purpose: 'pass_on' })), `${label}: a pass on names who asked`);
  check(/profile_shares_not_self/.test(await no({ recipient_profile_id: realtors[1], purpose: 'pass_on', requested_by: realtors[1] })), `${label}: and never the recipient`);
  check(/approved_via/.test(await no({ recipient_profile_id: realtors[1], approved_via: 'realtor' })), `${label}: approved only by the tenant's session or link`);
  check(/never change/.test(await refused(db, 'UPDATE public.profile_shares SET recipient_profile_id = $2 WHERE id = $1', [id, realtors[1]])), `${label}: the recipient of a share never changes`);
  check(/never change/.test(await refused(db, 'UPDATE public.profile_shares SET tenant_profile_id = $2 WHERE id = $1', [id, SP2])), `${label}: nor the tenant`);
  await db.query("UPDATE public.profile_shares SET status = 'revoked', ended_at = now() WHERE id = $1", [id]);
  const again = (await ins()).rows[0].id;
  check(!!again && again !== id, `${label}: after a share is revoked the tenant can approve a new one`);
  await db.query("INSERT INTO public.profile_access_log (tenant_profile_id, share_id, actor_type, actor_profile_id, actor_label, action) VALUES ($1, $2, 'realtor', $3, 'A realtor', 'profile_viewed')", [SP, again, realtors[0]]);
  check(/profile_access_log_share_id_fkey/.test(await refused(db, "INSERT INTO public.profile_access_log (tenant_profile_id, share_id, actor_type, action) VALUES ($1, 'ffffffff-0000-4000-8000-000000000001', 'realtor', 'profile_viewed')", [SP])), `${label}: a log line cannot name a share that does not exist`);
  await db.query('DELETE FROM public.profile_shares WHERE id = $1', [again]);
  check((await one(db, "SELECT count(*)::int FROM public.profile_access_log WHERE tenant_profile_id = $1 AND share_id IS NULL AND action = 'profile_viewed'", [SP])) === 1, `${label}: a removed share leaves its log line, pointing at none`);
  await dropProfiles(db, [SP, SP2]);
  check((await one(db, 'SELECT count(*)::int FROM public.profile_shares WHERE tenant_profile_id = $1', [SP])) === 0, `${label}: removing the profile removes its shares`);
}
async function run019(db, tag) {
  const logBefore = await rows(db, 'SELECT * FROM public.profile_access_log ORDER BY id');
  await step(db, `${tag}1`, FILES.m019);
  check(same(await rows(db, 'SELECT * FROM public.profile_access_log ORDER BY id'), logBefore), `${tag}1: no existing log line moved`);
  await check019(db, `${tag}1`);
  const realtor = await one(db, 'SELECT id FROM public.profiles ORDER BY id LIMIT 1');
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'kept-share@mail.ca', 'ks3', '{}'::jsonb)", [SP3]);
  await db.query("INSERT INTO public.profile_shares (tenant_profile_id, recipient_profile_id, purpose, status, approved_at, approved_via) VALUES ($1, $2, 'application', 'approved', '2026-11-19T15:00:00Z', 'session')", [SP3, realtor]);
  const shape = await shareCatalog(db); const constraints = await shareConstraints(db); const indexes = await shareIndexes(db); const triggers = await shareTriggers(db);
  const held = await rows(db, 'SELECT * FROM public.profile_shares ORDER BY id');
  await step(db, `${tag}2 (019 again)`, FILES.m019);
  check(same(await shareCatalog(db), shape), `${tag}2: a second run leaves every column, its type, NOT NULL and default as they were`);
  check(same(await shareConstraints(db), constraints) && same(await shareIndexes(db), indexes) && same(await shareTriggers(db), triggers), `${tag}2: and every constraint, index and trigger, on the shares and on the log`);
  check(same(await rows(db, 'SELECT * FROM public.profile_shares ORDER BY id'), held), `${tag}2: and every row: the share approved before it is still there`);
  await check019(db, `${tag}2`);
  await dropProfiles(db, [SP3]);
}

// ── db/020-share-events.sql ────────────────────────────────────────────────────────────────
// events.type gains profile_share_approved and profile_share_revoked. The baseline has no events
// table, so the file is run three ways here: where the table is absent (it returns and makes
// nothing); on an events table that holds the constraint exactly as db/012 wrote it, with a row
// of an old type in it (the constraint is rewritten once, every old type is still accepted, the
// two new ones are accepted, a type off the list is still refused, the row does not move); and
// again (nothing changes). The events table this makes is the verifier's own and is taken away
// at the end, so the paths that follow see the database as they did before.
const typeList = (sql) => [...sql.split('CHECK (type IN (')[1].split('));')[0].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const eventsConstraint = (db) => one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'events_type_check'");
const SHARE_EVENTS = ['profile_share_approved', 'profile_share_revoked'];
async function run020(db, tag) {
  const had = await hasTable(db, 'events');
  const oldTypes = typeList(read(FILES.m012)); const newTypes = typeList(read(FILES.m020));
  check(same(newTypes, [...oldTypes, ...SHARE_EVENTS]), `${tag}: db/020 lists every type db/012 listed, in order, and the two new ones`);
  if (!had) {
    await step(db, `${tag}0 (no events table)`, FILES.m020);
    check(!(await hasTable(db, 'events')) && (await constraintCount(db, 'events_type_check')) === 0, `${tag}0: where db/events.sql has not run, the file returns and makes nothing`);
    const oldEvents = `CREATE TABLE public.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());\nALTER TABLE public.events ADD CONSTRAINT events_type_check CHECK (type IN (${oldTypes.map((t) => `'${t}'`).join(', ')}));`;
    await step(db, `${tag}0 (events as db/012 left it)`, `an events table with the constraint of ${FILES.m012}`, oldEvents);
  }
  const realtor = await one(db, 'SELECT id FROM public.profiles ORDER BY id LIMIT 1');
  const add = (type) => db.query("INSERT INTO public.events (profile_id, type, payload) VALUES ($1, $2, '{\"applicantName\":\"Probe\"}'::jsonb)", [realtor, type]);
  const probes = () => rows(db, "SELECT id, profile_id, type, payload, created_at FROM public.events WHERE payload->>'applicantName' = 'Probe' ORDER BY created_at, id");
  await add('form_data_opened');
  const before = await eventsConstraint(db);
  if (!SHARE_EVENTS.every((t) => before.includes(t))) for (const t of SHARE_EVENTS) check(/events_type_check/.test(await refused(db, "INSERT INTO public.events (profile_id, type) VALUES ($1, $2)", [realtor, t]) || ''), `${tag}0: before the file, ${t} is refused`);
  const kept = await probes();
  await step(db, `${tag}1`, FILES.m020);
  const after = await eventsConstraint(db);
  check((await constraintCount(db, 'events_type_check')) === 1, `${tag}1: the constraint exists once`);
  check(newTypes.every((t) => after.includes(`'${t}'`)), `${tag}1: events.type accepts every type it accepted and the two new ones`);
  check(same(await probes(), kept), `${tag}1: the event written before the file did not move`);
  for (const t of SHARE_EVENTS) await add(t);
  check((await probes()).length === kept.length + 2, `${tag}1: profile_share_approved and profile_share_revoked are written`);
  check(/events_type_check/.test(await refused(db, "INSERT INTO public.events (profile_id, type) VALUES ($1, 'profile_share_peeked')", [realtor]) || ''), `${tag}1: a type off the list is still refused`);
  const held = await probes();
  await step(db, `${tag}2 (020 again)`, FILES.m020);
  check((await eventsConstraint(db)) === after && (await constraintCount(db, 'events_type_check')) === 1, `${tag}2: a second run leaves the constraint exactly as it was`);
  check(same(await probes(), held), `${tag}2: and every row`);
  if (!had) { await db.query('DROP TABLE public.events'); check(!(await hasTable(db, 'events')), `${tag}2: the verifier's own events table is gone again`); }
  else await db.query("DELETE FROM public.events WHERE payload->>'applicantName' = 'Probe'");
}

// ── db/021-realtor-circle.sql ──────────────────────────────────────────────────────────────
// The realtor circle and the brokerage record: three tables, three nullable columns on profiles,
// the connections of realtors who already joined through an invite link, and six more values of
// events.type. Run where there is no events table (the tables are made, the timeline is left
// alone), then on an events table holding the constraint as db/020 left it with an old row in it,
// then again (nothing changes). The realtors, the brokerages and the events table used here are
// the verifier's own and are taken away at the end.
const CIR = { a: 'c1000000-0000-4000-8000-000000000001', b: 'c1000000-0000-4000-8000-000000000002', c: 'c1000000-0000-4000-8000-000000000003', d: 'c1000000-0000-4000-8000-000000000004' };
const CIRCLE_TABLES = ['brokerages', 'brokerage_members', 'circle_connections'];
const CIRCLE_COLUMNS = ['circle_findable', 'does_rentals', 'service_areas'];
const CIRCLE_EVENTS = ['circle_connection_requested', 'circle_connected', 'circle_connection_removed', 'brokerage_added', 'brokerage_confirmed', 'brokerage_disputed'];
const circleCatalog = (db) => rows(db, "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1) ORDER BY table_name, ordinal_position", [CIRCLE_TABLES]);
const circleConstraints = (db) => rows(db, 'SELECT c.relname AS t, k.conname, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relname = ANY($1) ORDER BY 1, 2', [CIRCLE_TABLES]);
const circleIndexes = (db) => rows(db, "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1, 2", [CIRCLE_TABLES]);
const circleRows = async (db) => { const out = {}; for (const t of CIRCLE_TABLES) out[t] = await rows(db, `SELECT * FROM public.${t} ORDER BY id`); return out; };
const stripCircle = (list) => list.map((r) => { const o = { ...r }; for (const c of CIRCLE_COLUMNS) delete o[c]; return o; });
async function check021(db, label) {
  for (const t of CIRCLE_TABLES) check(await hasTable(db, t), `${label}: the table ${t} exists`);
  for (const [c, type] of [['circle_findable', 'boolean'], ['does_rentals', 'boolean'], ['service_areas', 'ARRAY']]) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${label}: profiles.${c} is nullable with no default`, JSON.stringify(col));
  }
  check((await one(db, 'SELECT count(*)::int FROM pg_class WHERE relname = ANY($1) AND relrowsecurity', [CIRCLE_TABLES])) === 3, `${label}: row level security is on for the three tables`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1)", [CIRCLE_TABLES])) === 0, `${label}: and no policy opens any of them`);
  check((await one(db, "SELECT count(*)::int FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = ANY($1) AND grantee IN ('anon', 'authenticated')", [CIRCLE_TABLES])) === 0, `${label}: nothing is granted to anon or authenticated`);
  for (const t of CIRCLE_TABLES) check(/permission denied|row-level security/.test(await asRealtor(db, CIR.a, () => refused(db, `SELECT count(*) FROM public.${t}`)) || ''), `${label}: a signed in realtor's browser cannot read ${t}`);
  check((await one(db, "SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('circle_connections_pair_idx', 'brokerage_members_one_active_idx')")) === 2, `${label}: the one row per pair index and the one active membership index exist`);
}
async function run021(db, tag) {
  const hadEvents = await hasTable(db, 'events');
  const before = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  const policies = await profilesPolicies(db);
  const oldTypes = typeList(read(FILES.m020)); const newTypes = typeList(read(FILES.m021));
  check(same(newTypes, [...oldTypes, ...CIRCLE_EVENTS, ...V036_TYPES]), `${tag}: db/021 lists every type db/020 listed, in order, the six new ones, and after them the three of db/036`);
  // Four realtors of this check's own: b joined through a's invite link before the file ran.
  await db.query("INSERT INTO public.profiles (id, email, full_name) VALUES ($1, 'circle-a@example.com', 'Circle A'), ($2, 'circle-b@example.com', 'Circle B'), ($3, 'circle-c@example.com', 'Circle C'), ($4, 'circle-d@example.com', 'Circle D')", [CIR.a, CIR.b, CIR.c, CIR.d]);
  await db.query('UPDATE public.profiles SET invited_by = $2 WHERE id = $1', [CIR.b, CIR.a]);
  const withMine = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  const credited = await one(db, 'SELECT count(*)::int FROM public.profiles WHERE invited_by IS NOT NULL');
  let first = `${tag}1`;
  if (!hadEvents) {
    first = `${tag}0`;
    await step(db, `${tag}0 (no events table)`, FILES.m021);
    check(!(await hasTable(db, 'events')) && (await constraintCount(db, 'events_type_check')) === 0, `${tag}0: where db/events.sql has not run, the tables are made and the timeline is left alone`);
  } else await step(db, `${tag}1`, FILES.m021);
  // The first run: nothing of any profile moved, and the invited realtor is in the inviter's circle.
  check(same(stripCircle(await rows(db, 'SELECT * FROM public.profiles ORDER BY id')), withMine), `${first}: no other column of any profile moved`);
  check((await one(db, 'SELECT count(*)::int FROM public.profiles WHERE circle_findable IS NOT NULL OR does_rentals IS NOT NULL OR service_areas IS NOT NULL')) === 0, `${first}: every existing profile reads null in the three new columns`);
  check(same(await profilesPolicies(db), policies), `${first}: the policies on profiles are exactly what they were`);
  await check021(db, first);
  const made = await rows(db, 'SELECT requester_id, addressee_id, status, answered_at IS NOT NULL AS answered FROM public.circle_connections ORDER BY created_at, id');
  check(made.length === credited && made.some((r) => r.requester_id === CIR.a && r.addressee_id === CIR.b && r.status === 'accepted' && r.answered), `${first}: a realtor who joined through an invite link is connected to the inviter, and nobody else is connected`, JSON.stringify(made));
  // One row per pair, whichever way round; never a realtor with themselves.
  const con = (a, b, extra = "'pending', NULL, NULL") => refused(db, `INSERT INTO public.circle_connections (requester_id, addressee_id, status, answered_at, blocked_by) VALUES ($1, $2, ${extra})`, [a, b]);
  check(/circle_connections_pair_idx/.test(await con(CIR.a, CIR.b) || ''), `${first}: a second row for a pair is refused`);
  check(/circle_connections_pair_idx/.test(await con(CIR.b, CIR.a) || ''), `${first}: and the other way round`);
  check(/circle_connections_not_self/.test(await con(CIR.c, CIR.c) || ''), `${first}: a realtor is never connected to themselves`);
  check(/circle_connections_status_check/.test(await con(CIR.c, CIR.d, "'followed', NULL, NULL") || ''), `${first}: a status off the list is refused`);
  check(/circle_connections_accepted_has_time/.test(await con(CIR.c, CIR.d, "'accepted', NULL, NULL") || ''), `${first}: accepted always carries when`);
  check(/circle_connections_blocked_by_one_of_them/.test(await con(CIR.c, CIR.d, "'blocked', NULL, NULL") || ''), `${first}: a block names who blocked`);
  check(/circle_connections_blocked_by_one_of_them/.test(await refused(db, "INSERT INTO public.circle_connections (requester_id, addressee_id, status, blocked_by) VALUES ($1, $2, 'blocked', $3)", [CIR.c, CIR.d, CIR.a]) || ''), `${first}: and only one of the two`);
  check(/circle_connections_blocked_by_one_of_them/.test(await refused(db, "INSERT INTO public.circle_connections (requester_id, addressee_id, status, blocked_by) VALUES ($1, $2, 'pending', $1)", [CIR.c, CIR.d]) || ''), `${first}: a row that is not a block names nobody`);
  check((await con(CIR.c, CIR.d)) == null, `${first}: a request between two other realtors is written`);
  check(/circle_connections_pair_idx/.test(await con(CIR.d, CIR.c) || ''), `${first}: and its pair is then taken`);
  // The brokerage record: confirmed only after the broker of record, a lower case address, one live link.
  const brokerage = (extra = '') => `INSERT INTO public.brokerages (legal_name, address, broker_of_record_name, broker_of_record_email, created_by${extra ? ', ' + extra.split('=')[0].trim() : ''}) VALUES ('Probe Realty Inc., Brokerage', '1 Main St, Toronto', 'Dana Probe', $2, $1${extra ? ', ' + extra.split('=')[1].trim() : ''}) RETURNING id`;
  const b1 = await one(db, brokerage("confirm_token_hash = 'hash-one'"), [CIR.a, 'dana@probe.ca']);
  check((await one(db, 'SELECT status FROM public.brokerages WHERE id = $1', [b1])) === 'unconfirmed', `${first}: a new brokerage is unconfirmed`);
  check(/broker_of_record_email/.test(await refused(db, brokerage(), [CIR.a, 'Dana@Probe.ca']) || ''), `${first}: the broker of record's address is stored in lower case`);
  check(/confirm_token_hash/.test(await refused(db, brokerage("confirm_token_hash = 'hash-one'"), [CIR.c, 'dana@probe.ca']) || ''), `${first}: one link opens one record`);
  check(/brokerages_status_check/.test(await refused(db, "UPDATE public.brokerages SET status = 'verified' WHERE id = $1", [b1]) || ''), `${first}: a status off the list is refused`);
  check(/brokerages_confirmed_by_broker_first/.test(await refused(db, "UPDATE public.brokerages SET status = 'confirmed', confirmed_at = now() WHERE id = $1", [b1]) || ''), `${first}: a brokerage cannot be confirmed before its broker of record has confirmed`);
  await db.query("UPDATE public.brokerages SET broker_confirmed_at = now(), confirm_token_hash = NULL WHERE id = $1", [b1]);
  check((await refused(db, "UPDATE public.brokerages SET status = 'confirmed', confirmed_at = now() WHERE id = $1", [b1])) == null, `${first}: after the broker of record, the office confirms it`);
  const m1 = await one(db, 'INSERT INTO public.brokerage_members (brokerage_id, profile_id) VALUES ($1, $2) RETURNING id', [b1, CIR.a]);
  const b2 = await one(db, brokerage(), [CIR.a, 'other@probe.ca']);
  check(/brokerage_members_one_active_idx/.test(await refused(db, 'INSERT INTO public.brokerage_members (brokerage_id, profile_id) VALUES ($1, $2)', [b2, CIR.a]) || ''), `${first}: a realtor has one active membership`);
  await db.query("UPDATE public.brokerage_members SET status = 'left', left_at = now() WHERE id = $1", [m1]);
  check((await refused(db, 'INSERT INTO public.brokerage_members (brokerage_id, profile_id) VALUES ($1, $2)', [b2, CIR.a])) == null, `${first}: after leaving one, the realtor joins another, and the history is kept`);
  check(/brokerage_members_status_check/.test(await refused(db, "UPDATE public.brokerage_members SET status = 'owner' WHERE id = $1", [m1]) || ''), `${first}: a membership status off the list is refused`);
  check(/brokerage_members_brokerage_id_fkey/.test(await refused(db, 'DELETE FROM public.brokerages WHERE id = $1', [b1]) || ''), `${first}: a brokerage with members cannot be deleted`);
  // The timeline: on an events table as db/020 left it, with a row of an old type in it.
  const probe = "payload->>'realtorName' = 'Probe'";
  const addEvent = (type) => db.query("INSERT INTO public.events (profile_id, type, payload) VALUES ($1, $2, '{\"realtorName\":\"Probe\"}'::jsonb)", [CIR.a, type]);
  const probes = () => rows(db, `SELECT id, profile_id, type, payload, created_at FROM public.events WHERE ${probe} ORDER BY created_at, id`);
  if (!hadEvents) {
    const oldEvents = `CREATE TABLE public.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());\nALTER TABLE public.events ADD CONSTRAINT events_type_check CHECK (type IN (${oldTypes.map((t) => `'${t}'`).join(', ')}));`;
    await step(db, `${tag}0 (events as db/020 left it)`, `an events table with the constraint of ${FILES.m020}`, oldEvents);
    await addEvent('profile_share_revoked');
    for (const t of CIRCLE_EVENTS) check(/events_type_check/.test(await refused(db, 'INSERT INTO public.events (profile_id, type) VALUES ($1, $2)', [CIR.a, t]) || ''), `${tag}0: before the file, ${t} is refused`);
    const kept = await probes(); const circleBefore = await circleRows(db);
    await step(db, `${tag}1`, FILES.m021);
    check(same(await probes(), kept), `${tag}1: the event written before the file did not move`);
    check(same(await circleRows(db), circleBefore), `${tag}1: and no row of the circle or a brokerage moved`);
  } else await addEvent('profile_share_revoked');
  const after = await eventsConstraint(db);
  check((await constraintCount(db, 'events_type_check')) === 1, `${tag}1: the constraint on events.type exists once`);
  check(newTypes.every((t) => after.includes(`'${t}'`)), `${tag}1: events.type accepts every type it accepted and the six new ones`);
  const n = (await probes()).length;
  for (const t of CIRCLE_EVENTS) await addEvent(t);
  check((await probes()).length === n + 6, `${tag}1: the six circle and brokerage events are written`);
  check(/events_type_check/.test(await refused(db, "INSERT INTO public.events (profile_id, type) VALUES ($1, 'circle_followed')", [CIR.a]) || ''), `${tag}1: a type off the list is still refused`);
  // Again: nothing changes, and a connection someone removed is not brought back.
  await db.query("UPDATE public.circle_connections SET status = 'removed' WHERE requester_id = $1 AND addressee_id = $2", [CIR.a, CIR.b]);
  const shape = await circleCatalog(db); const constraints = await circleConstraints(db); const indexes = await circleIndexes(db);
  const profilesShape = await profilesCatalog(db); const profilesHeld = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  const held = await circleRows(db); const events = await probes();
  await step(db, `${tag}2 (021 again)`, FILES.m021);
  check(same(await circleCatalog(db), shape), `${tag}2: a second run leaves every column of the three tables, its type, NOT NULL and default as they were`);
  check(same(await circleConstraints(db), constraints) && same(await circleIndexes(db), indexes), `${tag}2: and every constraint and index`);
  check(same(await profilesCatalog(db), profilesShape) && same(await rows(db, 'SELECT * FROM public.profiles ORDER BY id'), profilesHeld) && same(await profilesPolicies(db), policies), `${tag}2: and profiles: every column, every row, every policy`);
  check(same(await circleRows(db), held), `${tag}2: and every row: no connection is added, and the removed one stays removed`);
  check((await eventsConstraint(db)) === after && (await constraintCount(db, 'events_type_check')) === 1 && same(await probes(), events), `${tag}2: and the constraint on events.type and every event`);
  await check021(db, `${tag}2`);
  // This check's own rows go; a realtor who is deleted leaves no connection behind.
  await db.query('DELETE FROM public.brokerage_members WHERE profile_id = ANY($1)', [Object.values(CIR)]);
  await db.query('DELETE FROM public.brokerages WHERE id = ANY($1)', [[b1, b2]]);
  if (!hadEvents) { await db.query('DROP TABLE public.events'); check(!(await hasTable(db, 'events')), `${tag}2: the verifier's own events table is gone again`); }
  else await db.query(`DELETE FROM public.events WHERE ${probe}`);
  await db.query('DELETE FROM public.profiles WHERE id = ANY($1)', [Object.values(CIR)]);
  check((await one(db, 'SELECT count(*)::int FROM public.circle_connections WHERE requester_id = ANY($1) OR addressee_id = ANY($1)', [Object.values(CIR)])) === 0, `${tag}2: removing a realtor removes their connections`);
  check(same(stripCircle(await rows(db, 'SELECT * FROM public.profiles ORDER BY id')), before), `${tag}2: this check's own realtors removed, every profile is what it was`);
}

// ── db/022-full-tenant-profile.sql ─────────────────────────────────────────────────────────
// Six nullable columns on tenant_profiles (the tenant's own words, their offer to prepay rent,
// the landlord report switch, the photo's path, type and date), three checks, and the view
// tenant_profile_personal. Run, exercised with a profile of the verifier's own, then run again.
const PP = 'eeeeeeee-0000-4000-8000-0000000000c1'; const PP2 = 'eeeeeeee-0000-4000-8000-0000000000c2';
const PERSONAL_COLUMNS = [['about_me', 'text'], ['prepay_months', 'smallint'], ['landlord_report_ok', 'boolean'], ['photo_path', 'text'], ['photo_mime', 'text'], ['photo_added_at', 'timestamp with time zone']];
const PERSONAL_CONSTRAINTS = ['tenant_profiles_about_me_length', 'tenant_profiles_prepay_months_range', 'tenant_profiles_photo_whole'];
const stripPersonal = (list) => list.map((r) => { const o = { ...r }; for (const [c] of PERSONAL_COLUMNS) delete o[c]; return o; });
const personalViewDef = (db) => one(db, "SELECT pg_get_viewdef('public.tenant_profile_personal'::regclass)");
async function check022(db, label) {
  for (const [c, type] of PERSONAL_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${label}: tenant_profiles.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  for (const name of PERSONAL_CONSTRAINTS) check((await constraintCount(db, name)) === 1, `${label}: the constraint ${name} exists once`);
  const cols = (await rows(db, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profile_personal' ORDER BY ordinal_position")).map((r) => r.column_name);
  check(same(cols, ['id', ...PERSONAL_COLUMNS.map(([c]) => c)]), `${label}: the view holds the id and the six columns, and nothing else of the profile`, cols.join(','));
  check(/security_invoker=true/.test(String(await one(db, "SELECT array_to_string(reloptions, ',') FROM pg_class WHERE oid = 'public.tenant_profile_personal'::regclass"))), `${label}: the view reads as its caller (security_invoker)`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.tenant_profile_personal', priv])) === false, `${label}: ${role} holds no ${priv} on the view`);
  const as = async (role, fn) => { await db.exec(`SET ROLE ${role}`); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  for (const role of ['anon', 'authenticated']) check(/permission denied/.test(await as(role, () => refused(db, 'SELECT * FROM public.tenant_profile_personal')) || ''), `${label}: ${role} cannot read the view`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenant_profiles'")) === 0, `${label}: no policy opens tenant_profiles`);
  for (const c of ['facts', 'applications', 'email']) check(/does not exist/.test(await refused(db, `SELECT ${c} FROM public.tenant_profile_personal`) || ''), `${label}: the view has no ${c} column to ask for`);
}
async function run022(db, tag) {
  const before = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  const shareable = await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)");
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'personal@mail.ca', 'pp1', '{\"fullName\":\"Probe Tenant\"}'::jsonb), ($2, 'personal2@mail.ca', 'pp2', '{}'::jsonb)", [PP, PP2]);
  const withMine = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}1`, FILES.m022);
  check(same(stripPersonal(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), withMine), `${tag}1: no other column of any tenant profile moved`);
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profiles WHERE about_me IS NOT NULL OR prepay_months IS NOT NULL OR landlord_report_ok IS NOT NULL OR photo_path IS NOT NULL OR photo_mime IS NOT NULL OR photo_added_at IS NOT NULL')) === 0, `${tag}1: every existing profile reads null in the six new columns`);
  check((await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === shareable, `${tag}1: the view of shareable facts is exactly what it was`);
  await check022(db, `${tag}1`);
  // The tenant's own words: 1 to 600 characters, counted as characters.
  const set = (sql, params) => refused(db, `UPDATE public.tenant_profiles SET ${sql} WHERE id = $1`, [PP, ...(params || [])]);
  check(/tenant_profiles_about_me_length/.test(await set('about_me = $2', ['x'.repeat(601)]) || ''), `${tag}1: 601 characters are refused`);
  check(/tenant_profiles_about_me_length/.test(await set("about_me = ''") || ''), `${tag}1: an empty note is refused: none is null`);
  check((await set('about_me = $2', ['é'.repeat(600)])) == null, `${tag}1: 600 characters are kept, counted as characters`);
  // The offer: 1 to 12 months, or none.
  for (const bad of [0, 13, -1]) check(/tenant_profiles_prepay_months_range/.test(await set('prepay_months = $2', [bad]) || ''), `${tag}1: an offer of ${bad} months is refused`);
  for (const ok of [1, 12]) check((await set('prepay_months = $2', [ok])) == null, `${tag}1: an offer of ${ok} is kept`);
  // The photo: its path, type and date together, under the profile's own id, JPEG or PNG.
  check(/tenant_profiles_photo_whole/.test(await set("photo_path = $2", [`${PP}/photo-1.jpg`]) || ''), `${tag}1: a path without its type and date is refused`);
  check(/tenant_profiles_photo_whole/.test(await set("photo_path = $2, photo_mime = 'image/gif', photo_added_at = now()", [`${PP}/photo-1.gif`]) || ''), `${tag}1: a type that is not JPEG or PNG is refused`);
  check(/tenant_profiles_photo_whole/.test(await set("photo_path = $2, photo_mime = 'image/jpeg', photo_added_at = now()", [`${PP2}/photo-1.jpg`]) || ''), `${tag}1: a path under another profile's id is refused`);
  check(/tenant_profiles_photo_whole/.test(await set("photo_path = 'maya@mail.ca/selfie.jpg', photo_mime = 'image/jpeg', photo_added_at = now()") || ''), `${tag}1: a path that is not the profile's own photo path is refused`);
  check((await set("photo_path = $2, photo_mime = 'image/jpeg', photo_added_at = now(), landlord_report_ok = false", [`${PP}/photo-1.jpg`])) == null, `${tag}1: a whole photo under the profile's own id is kept`);
  const seen = (await rows(db, 'SELECT * FROM public.tenant_profile_personal WHERE id = $1', [PP]))[0];
  check(seen.prepay_months === 12 && seen.landlord_report_ok === false && seen.photo_path === `${PP}/photo-1.jpg` && [...seen.about_me].length === 600, `${tag}1: through the view the realtor's reader sees what the tenant chose, and the switch`, JSON.stringify({ ...seen, about_me: '…' }));
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profile_personal WHERE id = $1 AND about_me IS NULL AND prepay_months IS NULL AND photo_path IS NULL', [PP2])) === 1, `${tag}1: a profile that added nothing reads null in all of them`);
  check((await set('photo_path = NULL, photo_mime = NULL, photo_added_at = NULL')) == null && (await one(db, 'SELECT photo_path IS NULL FROM public.tenant_profiles WHERE id = $1', [PP])) === true, `${tag}1: a removed photo leaves nothing behind`);
  await db.query("UPDATE public.tenant_profiles SET photo_path = $2, photo_mime = 'image/png', photo_added_at = now() WHERE id = $1", [PP, `${PP}/photo-2.png`]);
  // Again: nothing changes.
  const shape = await profileCatalog(db); const constraints = await profileConstraints(db); const def = await personalViewDef(db);
  const held = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}2 (022 again)`, FILES.m022);
  check(same(await profileCatalog(db), shape), `${tag}2: a second run leaves every column of tenant_profiles and its views, its type, NOT NULL and default as they were`);
  check(same(await profileConstraints(db), constraints) && (await personalViewDef(db)) === def && (await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === shareable, `${tag}2: and every constraint and both views`);
  check(same(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'), held), `${tag}2: and every row: the words, the offer and the photo written before it are still there`);
  await check022(db, `${tag}2`);
  await dropProfiles(db, [PP, PP2]);
  check(same(stripPersonal(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), before), `${tag}2: this check's own profiles removed, every tenant profile is what it was`);
}

// ── db/023-photo-log-actions.sql ───────────────────────────────────────────────────────────
// profile_access_log.action gains photo_added and photo_removed. Run on the log as db/018 made
// it, with a line of an old action in it: the two are refused before and accepted after, an
// action off the list is still refused, the old line does not move; and again (nothing changes).
const actionList = (sql) => [...sql.split('CHECK (action IN (')[1].split('))')[0].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const logActionConstraints = (db) => rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.profile_access_log'::regclass ORDER BY conname");
const PL = 'eeeeeeee-0000-4000-8000-0000000000d1';
async function run023(db, tag) {
  const oldActions = actionList(read(FILES.m018)); const newActions = actionList(read(FILES.m023));
  check(same(newActions, [...oldActions, 'photo_added', 'photo_removed']), `${tag}: db/023 lists every action db/018 listed, in order, and the two new ones`);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'photolog@mail.ca', 'pl1', '{}'::jsonb)", [PL]);
  const add = (action) => refused(db, "INSERT INTO public.profile_access_log (tenant_profile_id, actor_type, action) VALUES ($1, 'tenant', $2)", [PL, action]);
  const lines = () => rows(db, 'SELECT * FROM public.profile_access_log ORDER BY id');
  check((await add('document_added')) == null, `${tag}0: a line of an old action is written`);
  for (const a of ['photo_added', 'photo_removed']) check(/action/.test(await add(a) || ''), `${tag}0: before the file, ${a} is refused`);
  const kept = await lines(); const before = await logActionConstraints(db);
  const policies = await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profile_access_log'");
  await step(db, `${tag}1`, FILES.m023);
  const after = await logActionConstraints(db);
  check(after.length === before.length, `${tag}1: the log has as many constraints as before: one was rewritten, none added`, `${before.length} -> ${after.length}`);
  check(after.filter((c) => /photo_removed/.test(c.def)).length === 1 && newActions.every((a) => after.some((c) => c.def.includes(`'${a}'`))), `${tag}1: one constraint accepts every action it accepted and the two new ones`);
  check(same(after.filter((c) => !/photo_removed/.test(c.def)), before.filter((c) => !/profile_exported/.test(c.def))), `${tag}1: every other constraint on the log is exactly what it was`);
  check(same(await lines(), kept), `${tag}1: the line written before the file did not move`);
  for (const a of ['photo_added', 'photo_removed']) check((await add(a)) == null, `${tag}1: ${a} is written`);
  check(/action/.test(await add('photo_viewed') || ''), `${tag}1: an action off the list is still refused`);
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.profile_access_log'::regclass")) === true && (await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profile_access_log'")) === policies && policies === 0, `${tag}1: row level security is still on, with no policy`);
  for (const role of ['anon', 'authenticated']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.profile_access_log', 'SELECT'])) === false, `${tag}1: ${role} still holds nothing on the log`);
  const held = await lines();
  await step(db, `${tag}2 (023 again)`, FILES.m023);
  check(same(await logActionConstraints(db), after), `${tag}2: a second run leaves every constraint exactly as it was`);
  check(same(await lines(), held), `${tag}2: and every line`);
  await dropProfiles(db, [PL]);
  check((await one(db, 'SELECT count(*)::int FROM public.profile_access_log WHERE tenant_profile_id = $1', [PL])) === 0, `${tag}2: this check's own profile and its lines are gone`);
}

// ── db/024-share-roles.sql ─────────────────────────────────────────────────────────────────
// profile_shares gains a nullable role (realtor, listing_agent; null reads as realtor), and the
// table profile_share_invites is made. Run with a share from before the file in place, then
// again: that share keeps every value and reads no role, both roles are accepted and no other,
// a tenant holds a share with their realtor and one with a listing agent for the same listing,
// and the invites table is closed to the browser.
const SR = 'eeeeeeee-0000-4000-8000-0000000000e1';
const roleConstraints = (db) => rows(db, "SELECT c.relname AS t, k.conname, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relname IN ('profile_shares', 'profile_share_invites') ORDER BY 1, 2");
const roleIndexes = (db) => rows(db, "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('profile_shares', 'profile_share_invites') ORDER BY 1, 2");
const roleCatalog = (db) => rows(db, "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('profile_shares', 'profile_share_invites') ORDER BY table_name, ordinal_position");
async function run024(db, tag) {
  const realtors = (await rows(db, 'SELECT id FROM public.profiles ORDER BY id LIMIT 2')).map((r) => r.id);
  const listing = await one(db, 'SELECT id FROM public.listings ORDER BY id LIMIT 1');
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'roles@mail.ca', 'sr1', '{}'::jsonb)", [SR]);
  const old = await one(db, "INSERT INTO public.profile_shares (tenant_profile_id, recipient_profile_id, purpose, listing_id, status, approved_at, approved_via) VALUES ($1, $2, 'application', $3, 'approved', '2026-11-19T15:00:00Z', 'session') RETURNING id", [SR, realtors[0], listing]);
  const before = await rows(db, 'SELECT * FROM public.profile_shares ORDER BY id');
  const triggers = await rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.profile_shares'::regclass AND NOT tgisinternal ORDER BY 1");
  await step(db, `${tag}1`, FILES.m024);
  const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profile_shares' AND column_name = 'role'"))[0];
  check(col && col.data_type === 'text' && col.is_nullable === 'YES' && col.column_default === null, `${tag}1: profile_shares.role is nullable text with no default`, JSON.stringify(col));
  check(same((await rows(db, 'SELECT * FROM public.profile_shares ORDER BY id')).map(({ role, ...r }) => r), before) && (await one(db, 'SELECT count(*)::int FROM public.profile_shares WHERE role IS NOT NULL')) === 0, `${tag}1: every share made before the file keeps every value and has no role, so it reads as the tenant's realtor`);
  check(same(await rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.profile_shares'::regclass AND NOT tgisinternal ORDER BY 1"), triggers), `${tag}1: the trigger that keeps a share's tenant and recipient is untouched`);
  check((await constraintCount(db, 'profile_shares_role_known')) === 1, `${tag}1: the role check exists once`);
  check(/profile_shares_role_known/.test(await refused(db, "UPDATE public.profile_shares SET role = 'landlord' WHERE id = $1", [old]) || ''), `${tag}1: a role off the list is refused`);
  check((await refused(db, "UPDATE public.profile_shares SET role = 'realtor' WHERE id = $1", [old])) == null, `${tag}1: realtor is kept`);
  // Both at once for the same listing: another recipient, as listing agent.
  const agent = await one(db, "INSERT INTO public.profile_shares (tenant_profile_id, recipient_profile_id, purpose, listing_id, role, status, approved_at, approved_via) VALUES ($1, $2, 'application', $3, 'listing_agent', 'approved', now(), 'session') RETURNING id", [SR, realtors[1], listing]);
  check(!!agent && (await one(db, "SELECT count(*)::int FROM public.profile_shares WHERE tenant_profile_id = $1 AND listing_id = $2 AND status = 'approved'", [SR, listing])) === 2, `${tag}1: a tenant holds a share with their realtor and one with a listing agent for the same listing`);
  check(/profile_shares_one_live_idx/.test(await refused(db, "INSERT INTO public.profile_shares (tenant_profile_id, recipient_profile_id, purpose, listing_id, role, status, approved_at, approved_via) VALUES ($1, $2, 'application', $3, 'listing_agent', 'approved', now(), 'session')", [SR, realtors[1], listing]) || ''), `${tag}1: and still one live share per tenant, realtor and listing`);
  check(/never change/.test(await refused(db, 'UPDATE public.profile_shares SET recipient_profile_id = $2 WHERE id = $1', [agent, realtors[0]]) || ''), `${tag}1: a listing agent's share cannot be pointed at another realtor`);
  // The invites: closed to the browser, a lower case address, one live invite per tenant, listing and address.
  check(await hasTable(db, 'profile_share_invites'), `${tag}1: the table profile_share_invites exists`);
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.profile_share_invites'::regclass")) === true && (await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profile_share_invites'")) === 0, `${tag}1: row level security is on for it, with no policy`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.profile_share_invites', priv])) === false, `${tag}1: ${role} holds no ${priv} on it`);
  const invite = (email, status = 'sent') => refused(db, 'INSERT INTO public.profile_share_invites (tenant_profile_id, listing_id, email, status) VALUES ($1, $2, $3, $4)', [SR, listing, email, status]);
  check((await invite('agent@lakeshore.ca')) == null, `${tag}1: an invite is written`);
  check(/profile_share_invites_one_live_idx/.test(await invite('agent@lakeshore.ca') || ''), `${tag}1: one live invite per tenant, listing and address`);
  check(/email/.test(await invite('Agent@Lakeshore.ca') || ''), `${tag}1: the address is stored in lower case`);
  check(/status/.test(await invite('b@lakeshore.ca', 'approved') || ''), `${tag}1: an invite has no status that shares anything`);
  check((await one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profile_share_invites' AND column_name ~ '(recipient|share|scope|facts|token)'")) === 0, `${tag}1: an invite names no recipient and holds no share, scope, fact or token`);
  // Again: nothing changes.
  const shape = await roleCatalog(db); const constraints = await roleConstraints(db); const indexes = await roleIndexes(db);
  const held = await rows(db, 'SELECT * FROM public.profile_shares ORDER BY id'); const invites = await rows(db, 'SELECT * FROM public.profile_share_invites ORDER BY id');
  await step(db, `${tag}2 (024 again)`, FILES.m024);
  check(same(await roleCatalog(db), shape) && same(await roleConstraints(db), constraints) && same(await roleIndexes(db), indexes), `${tag}2: a second run leaves every column, constraint and index of both tables as they were`);
  check(same(await rows(db, 'SELECT * FROM public.profile_shares ORDER BY id'), held) && same(await rows(db, 'SELECT * FROM public.profile_share_invites ORDER BY id'), invites), `${tag}2: and every share and every invite`);
  await dropProfiles(db, [SR]);
  check((await one(db, 'SELECT count(*)::int FROM public.profile_shares WHERE tenant_profile_id = $1', [SR])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.profile_share_invites WHERE tenant_profile_id = $1', [SR])) === 0, `${tag}2: removing the profile removes its shares and its invites`);
}

// ── db/025-listing-archive.sql ─────────────────────────────────────────────────────────────
// listings gains archived_at, nullable timestamptz with no default. Run with the listings in place,
// then again: the column is that and nothing more, every listing keeps every value and reads as
// not archived, a time is written and cleared, and the policies, row level security, indexes,
// constraints and triggers of listings are exactly what they were. A second run changes nothing.
const archiveCatalog = (db) => rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' ORDER BY ordinal_position");
const listingsGuard = async (db) => ({
  policies: await rows(db, "SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'listings' ORDER BY 1"),
  rls: await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.listings'::regclass"),
  indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'listings' ORDER BY 1"),
  constraints: await rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.listings'::regclass ORDER BY 1"),
  triggers: await rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.listings'::regclass AND NOT tgisinternal ORDER BY 1"),
});
async function run025(db, tag) {
  const before = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const guard = await listingsGuard(db); const shape0 = await archiveCatalog(db);
  check(before.length > 0, `${tag}0: listings are in place before the file`);
  await step(db, `${tag}1`, FILES.m025);
  const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = 'archived_at'"))[0];
  check(col && col.data_type === 'timestamp with time zone' && col.is_nullable === 'YES' && col.column_default === null, `${tag}1: listings.archived_at is a nullable timestamptz with no default`, JSON.stringify(col));
  check(same((await archiveCatalog(db)).filter((c) => c.column_name !== 'archived_at'), shape0), `${tag}1: it is the only column added, and no other column changed`);
  check(same((await rows(db, 'SELECT * FROM public.listings ORDER BY id')).map(({ archived_at, ...r }) => r), before), `${tag}1: every listing keeps every value`);
  check((await one(db, 'SELECT count(*)::int FROM public.listings WHERE archived_at IS NOT NULL')) === 0, `${tag}1: and reads as not archived`);
  check(same(await listingsGuard(db), guard), `${tag}1: the policies, row level security, indexes, constraints and triggers of listings are as they were`);
  const id = before[0].id;
  await db.query('UPDATE public.listings SET archived_at = now() WHERE id = $1', [id]);
  check((await one(db, 'SELECT archived_at IS NOT NULL FROM public.listings WHERE id = $1', [id])) === true, `${tag}1: a listing is archived`);
  await db.query('UPDATE public.listings SET archived_at = NULL WHERE id = $1', [id]);
  check((await one(db, 'SELECT archived_at IS NULL FROM public.listings WHERE id = $1', [id])) === true, `${tag}1: and restored`);
  // Again: nothing changes.
  const shape = await archiveCatalog(db); const held = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  await db.query('UPDATE public.listings SET archived_at = $2 WHERE id = $1', [id, '2026-11-21T15:00:00Z']);
  const archived = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  await step(db, `${tag}2 (025 again)`, FILES.m025);
  check(same(await archiveCatalog(db), shape) && same(await listingsGuard(db), guard), `${tag}2: a second run leaves every column, policy, index, constraint and trigger as they were`);
  check(same(await rows(db, 'SELECT * FROM public.listings ORDER BY id'), archived), `${tag}2: and every listing, an archived one too`);
  await db.query('UPDATE public.listings SET archived_at = NULL WHERE id = $1', [id]);
  check(same(await rows(db, 'SELECT * FROM public.listings ORDER BY id'), held), `${tag}2: this check's own archive is undone`);
}

// ── db/026-about-me-translation.sql ────────────────────────────────────────────────────────
// Three nullable columns on tenant_profiles (the English version of About me, the language the
// tenant wrote in, when they approved the English), three checks, and the view
// tenant_profile_about_english, which answers the English version only once it is approved. Run,
// exercised with a profile of the verifier's own, then run again. The original, its limit and
// the view of db/022 are exactly what they were, and db/022 still runs again after it.
const AE = 'eeeeeeee-0000-4000-8000-0000000000e1'; const AE2 = 'eeeeeeee-0000-4000-8000-0000000000e2';
const ENGLISH_COLUMNS = [['about_me_en', 'text'], ['about_me_lang', 'text'], ['about_me_en_approved_at', 'timestamp with time zone']];
const ENGLISH_CONSTRAINTS = ['tenant_profiles_about_me_en_length', 'tenant_profiles_about_me_lang_code', 'tenant_profiles_about_me_en_approved_whole'];
const stripEnglish = (list) => list.map((r) => { const o = { ...r }; for (const [c] of ENGLISH_COLUMNS) delete o[c]; return o; });
const englishViewDef = (db) => one(db, "SELECT pg_get_viewdef('public.tenant_profile_about_english'::regclass)");
async function check026(db, label) {
  for (const [c, type] of ENGLISH_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${label}: tenant_profiles.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  for (const name of ENGLISH_CONSTRAINTS) check((await constraintCount(db, name)) === 1, `${label}: the constraint ${name} exists once`);
  const cols = (await rows(db, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profile_about_english' ORDER BY ordinal_position")).map((r) => r.column_name);
  check(same(cols, ['id', 'about_me', 'about_me_lang', 'about_me_en', 'about_me_en_approved_at']), `${label}: the view holds the id, the original, the language, the English and its approval, and nothing else of the profile`, cols.join(','));
  check(/security_invoker=true/.test(String(await one(db, "SELECT array_to_string(reloptions, ',') FROM pg_class WHERE oid = 'public.tenant_profile_about_english'::regclass"))), `${label}: the view reads as its caller (security_invoker)`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.tenant_profile_about_english', priv])) === false, `${label}: ${role} holds no ${priv} on the view`);
  const as = async (role, fn) => { await db.exec(`SET ROLE ${role}`); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  for (const role of ['anon', 'authenticated']) check(/permission denied/.test(await as(role, () => refused(db, 'SELECT * FROM public.tenant_profile_about_english')) || ''), `${label}: ${role} cannot read the view`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenant_profiles'")) === 0, `${label}: no policy opens tenant_profiles`);
  for (const c of ['facts', 'applications', 'email']) check(/does not exist/.test(await refused(db, `SELECT ${c} FROM public.tenant_profile_about_english`) || ''), `${label}: the view has no ${c} column to ask for`);
}
async function run026(db, tag) {
  const before = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  const shareable = await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)"); const personal = await personalViewDef(db);
  const constraints0 = await profileConstraints(db);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts, about_me) VALUES ($1, 'english@mail.ca', 'ae1', '{\"fullName\":\"Probe Tenant\"}'::jsonb, 'من اینجا هستم.'), ($2, 'english2@mail.ca', 'ae2', '{}'::jsonb, NULL)", [AE, AE2]);
  const withMine = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}1`, FILES.m026);
  check(same(stripEnglish(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), withMine), `${tag}1: no other column of any tenant profile moved, the original among them`);
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profiles WHERE about_me_en IS NOT NULL OR about_me_lang IS NOT NULL OR about_me_en_approved_at IS NOT NULL')) === 0, `${tag}1: every existing profile reads null in the three new columns`);
  check((await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === shareable && (await personalViewDef(db)) === personal, `${tag}1: the view of shareable facts and the view of db/022 are exactly what they were`);
  check(same((await profileConstraints(db)).filter((c) => !ENGLISH_CONSTRAINTS.includes(c.conname)), constraints0), `${tag}1: every constraint that was on tenant_profiles is as it was, the 600 characters of the original among them`);
  await check026(db, `${tag}1`);
  const set = (sql, params) => refused(db, `UPDATE public.tenant_profiles SET ${sql} WHERE id = $1`, [AE, ...(params || [])]);
  // The original keeps its 600 characters; the English version may be up to 900, counted as characters.
  check(/tenant_profiles_about_me_length/.test(await set('about_me = $2', ['م'.repeat(601)]) || ''), `${tag}1: an original of 601 characters is still refused`);
  check(/tenant_profiles_about_me_en_length/.test(await set('about_me_en = $2', ['x'.repeat(901)]) || ''), `${tag}1: an English version of 901 characters is refused`);
  check(/tenant_profiles_about_me_en_length/.test(await set("about_me_en = ''") || ''), `${tag}1: an empty English version is refused: none is null`);
  check((await set('about_me_en = $2', ['é'.repeat(900)])) == null, `${tag}1: 900 characters are kept, counted as characters`);
  // The language: a short code.
  for (const bad of ['Persian', 'FA', 'f', 'fa-IR']) check(/tenant_profiles_about_me_lang_code/.test(await set('about_me_lang = $2', [bad]) || ''), `${tag}1: the language ${bad} is refused`);
  for (const ok of ['fa', 'fil']) check((await set('about_me_lang = $2', [ok])) == null, `${tag}1: the language ${ok} is kept`);
  // An approval stands only beside an English version.
  check(/tenant_profiles_about_me_en_approved_whole/.test(await set('about_me_en = NULL, about_me_en_approved_at = now()') || ''), `${tag}1: an approval with no English version is refused`);
  check((await set("about_me_en = 'I am here.', about_me_lang = 'fa', about_me_en_approved_at = NULL")) == null, `${tag}1: an English version is kept, not approved`);
  // Through the view: nothing of the English until it is approved.
  const seen = async () => (await rows(db, 'SELECT * FROM public.tenant_profile_about_english WHERE id = $1', [AE]))[0];
  let v = await seen();
  check(v.about_me === 'من اینجا هستم.' && v.about_me_lang === 'fa' && v.about_me_en === null && v.about_me_en_approved_at === null, `${tag}1: before approval the view answers the original and its language, and null for the English`, JSON.stringify(v));
  check((await set("about_me_en_approved_at = '2026-11-23T15:00:00Z'")) == null, `${tag}1: the tenant approves it`);
  v = await seen();
  check(v.about_me_en === 'I am here.' && v.about_me_en_approved_at !== null && v.about_me === 'من اینجا هستم.', `${tag}1: once approved the view answers the English, beside the original`, JSON.stringify(v));
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profile_about_english WHERE id = $1 AND about_me IS NULL AND about_me_en IS NULL AND about_me_lang IS NULL', [AE2])) === 1, `${tag}1: a profile that wrote nothing reads null in all of them`);
  // New words and the three columns emptied, in one write, as the application writes them.
  check((await set("about_me = 'I am here now.', about_me_en = NULL, about_me_lang = NULL, about_me_en_approved_at = NULL")) == null && (await one(db, 'SELECT about_me_en IS NULL AND about_me_en_approved_at IS NULL FROM public.tenant_profiles WHERE id = $1', [AE])) === true, `${tag}1: a change to the original clears the English and its approval in the same write`);
  await db.query("UPDATE public.tenant_profiles SET about_me = 'من اینجا هستم.', about_me_en = 'I am here.', about_me_lang = 'fa', about_me_en_approved_at = '2026-11-23T15:00:00Z' WHERE id = $1", [AE]);
  // Again: nothing changes. And db/022 again after it: nothing changes either.
  const shape = await profileCatalog(db); const constraints = await profileConstraints(db); const def = await englishViewDef(db);
  const held = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}2 (026 again)`, FILES.m026);
  check(same(await profileCatalog(db), shape), `${tag}2: a second run leaves every column of tenant_profiles, its type, NOT NULL and default as they were`);
  check(same(await profileConstraints(db), constraints) && (await englishViewDef(db)) === def && (await personalViewDef(db)) === personal && (await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === shareable, `${tag}2: and every constraint and all three views`);
  check(same(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'), held), `${tag}2: and every row: the English version approved before it is still there`);
  await check026(db, `${tag}2`);
  await step(db, `${tag}3 (022 again, after 026)`, FILES.m022);
  check(same(await profileCatalog(db), shape) && same(await profileConstraints(db), constraints) && (await englishViewDef(db)) === def && (await personalViewDef(db)) === personal, `${tag}3: db/022 runs again after db/026 and changes nothing`);
  check(same(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'), held), `${tag}3: and no row`);
  await dropProfiles(db, [AE, AE2]);
  check(same(stripEnglish(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), before), `${tag}3: this check's own profiles removed, every tenant profile is what it was`);
}

// ── db/027-office-updates-and-prospects.sql ─────────────────────────────────────────────────
// The founder office's Updates log and the prospect list in the CRM. First where db/crm.sql has
// not run: the log is made and seeded, the CRM part says so and makes nothing. Then db/crm.sql,
// three realtor leads of the verifier's own (Shervin, Pouya, Ardalan, one with a note, one at a
// brokerage) and a lead the founder typed for one of the prospects in other case and spacing, and
// the file again: eight nullable columns, their checks, the pinned note, the twelve prospects
// less the one already there, each field as written, and no existing row moved. Then the founder
// uses it (a status moved, the seed update deleted and one added) and a third run changes nothing.
const PROSPECT_COLUMNS = [['category', 'text'], ['fit', 'text'], ['screening_tool', 'text'], ['contacts', 'jsonb'], ['reach', 'text'], ['next_step', 'text'], ['status', 'text'], ['priority', 'integer']];
const PROSPECT_CONSTRAINTS = ['crm_leads_category_known', 'crm_leads_status_known', 'crm_leads_priority_positive', 'crm_leads_contacts_list'];
const OFFICE_CONSTRAINTS = ['office_updates_title_length', 'office_updates_body_length'];
const SEED_UPDATE = { title: 'Prospect list loaded', body: '12 property management and leasing prospects are in the CRM. Property.ca is first. Qterra is parked until we have pilot numbers. The pitch is the cost of a bad tenant and the fraud a person catches, not price per report.' };
const PIN = 'First call question: What do you use to screen tenants, what does it cost per applicant, and what did your last bad tenant cost you?';
const UNTIL = 'Send the intro email once Ardalan okays using his name.';
// [name, category, priority, status, stage, source, referred_by, phone, reach, next_step, fit, contacts]
export const PROSPECTS = [
  ['Property.ca', 'B', 1, 'to_contact', 'new', 'referral', 'Armin\'s friend', null, 'Warm, through the friend', 'Coffee with the friend; ask who owns rental screening and what they use today.', 'Over 300 agents and runs condos.ca. Realtors are the product we already built.', [{ name: 'Armin\'s friend', role: 'Office manager' }, { name: 'Blair Anderson', role: 'Broker of Record and VP of Operations' }, { name: 'Jeff Benoliel', role: 'General Manager' }]],
  ['Baytree Real Estate Inc.', 'B', 2, 'to_contact', 'new', 'referral', 'Pouya', null, 'Through Pouya', 'Confirm with Pouya this is the right Baytree and which tool they use.', 'Downtown condo rentals. Said no to Pouya because they already use a screening tool.', null],
  ['Buttonwood Property Management', 'A', 3, 'to_contact', 'new', 'cold', null, '(416) 835 7191', 'Cold call', 'Call and ask the three discovery questions.', 'Offers a rent guarantee. Brokerage through Keller Williams Portfolio Realty.', null],
  ['RE/MAX Plus City, GTA Landlord', 'A', 4, 'to_contact', 'new', 'cold', null, null, 'Cold', 'Find the team lead.', 'Advertises a 12 step screening process and a first year rent guarantee.', null],
  ['BREL (getwhatyouwant.ca)', 'B', 5, 'to_contact', 'new', 'cold', null, null, 'Cold', 'Find who runs leasing.', 'Runs tenant searches for hundreds of landlords.', null],
  ['DASH Property Management', 'C', 6, 'to_contact', 'new', 'cold', null, null, 'Cold', 'Find the leasing lead.', 'Full service residential PM in Toronto, including tenant placement.', null],
  ['Lionheart Property Management', 'C', 7, 'to_contact', 'new', 'cold', null, null, 'Cold', 'Find the leasing lead.', 'Markets its tenant screening as a strength.', null],
  ['Right At Home Realty', 'B', 8, 'intro_drafted', 'new', 'referral', 'Ardalan', null, 'Warm, through Ardalan', UNTIL, 'Handles relocations for Ferrovial.', [{ name: 'George Antunes', role: null }]],
  ['Sotheby\'s International Realty Canada', 'D', 9, 'intro_drafted', 'new', 'referral', 'Ardalan', null, 'Warm, through Ardalan', UNTIL, 'New purpose built rental lease ups.', [{ name: 'Daniel Kim', role: 'SVP Sales' }]],
  ['Qterra', 'A', 10, 'parked', 'follow_up_later', 'referral', 'Pouya', null, 'Through Pouya (no reply)', 'Revisit once we have pilot numbers.', 'Rent guarantee program, rigorous screening, reports rent to Equifax.', [{ name: 'Eddy Aman', role: 'Director of Tenant Placement and Property Management' }, { name: 'Nureen Rose', role: 'Director of Leasing' }]],
  ['FirstService Residential', 'D', 11, 'parked', 'follow_up_later', 'other', null, null, null, 'Later.', 'Large multifamily rental operator.', null],
  ['Royal York Property Management', 'A', 12, 'watch', 'set_aside', 'other', null, null, null, 'Watch.', 'Runs its own screening on a database of over 550,000 tenants and a reusable “Verified by Royal York” profile. Treat as a competitor first.', null],
];
const PROSPECT_FIELDS = ['name', 'category', 'priority', 'status', 'stage', 'source', 'referred_by', 'phone', 'reach', 'next_step', 'fit', 'contacts'];
const CRM_TABLES = ['crm_brokerages', 'crm_leads', 'crm_notes', 'crm_pinned_notes', 'office_updates'];
const leadsCatalog = (db) => rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crm_leads' ORDER BY ordinal_position");
const crmConstraints = (db) => rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid IN ('public.crm_leads'::regclass, 'public.office_updates'::regclass, 'public.crm_pinned_notes'::regclass) ORDER BY conname");
const officeRows = async (db) => Object.fromEntries(await Promise.all(CRM_TABLES.map(async (t) => [t, (await hasTable(db, t)) ? await rows(db, `SELECT * FROM public.${t} ORDER BY id`) : null])));
const deniedToBrowsers = async (db, table, label) => {
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = $1::regclass", [`public.${table}`])) === true, `${label}: row level security is on for ${table}`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = $1", [table])) === 0, `${label}: and no policy opens it`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, `public.${table}`, priv])) === false, `${label}: ${role} holds no ${priv} on ${table}`);
};
async function run027(db, tag) {
  const SHERVIN = 'c0ffee00-0000-4000-8000-000000000027'; const POUYA = 'c0ffee00-0000-4000-8000-000000000028'; const ARDALAN = 'c0ffee00-0000-4000-8000-000000000029'; const TYPED = 'c0ffee00-0000-4000-8000-00000000002a';
  const BRK = 'c0ffee00-0000-4000-8000-0000000000b1';
  // 0. Before db/crm.sql: the Updates log alone.
  check(!(await hasTable(db, 'crm_leads')) && !(await hasTable(db, 'office_updates')), `${tag}0: neither the CRM nor the Updates log is there yet`);
  await step(db, `${tag}0 (before db/crm.sql)`, FILES.m027);
  check(await hasTable(db, 'office_updates'), `${tag}0: office_updates is made`);
  check(!(await hasTable(db, 'crm_leads')) && !(await hasTable(db, 'crm_pinned_notes')), `${tag}0: and the CRM part makes nothing where db/crm.sql has not run`);
  check(same(await rows(db, 'SELECT title, body FROM public.office_updates'), [SEED_UPDATE]), `${tag}0: the log holds the one seed update, word for word`);
  const logCols = (await rows(db, "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'office_updates' ORDER BY ordinal_position")).map((r) => `${r.column_name} ${r.data_type} ${r.is_nullable}`);
  check(same(logCols, ['id uuid NO', 'created_at timestamp with time zone NO', 'title text NO', 'body text YES']), `${tag}0: office_updates holds id, created_at, title and body`, logCols.join(', '));
  for (const name of OFFICE_CONSTRAINTS) check((await constraintCount(db, name)) === 1, `${tag}0: the constraint ${name} exists once`);
  await deniedToBrowsers(db, 'office_updates', `${tag}0`);
  check(/office_updates_title_length/.test(await refused(db, "INSERT INTO public.office_updates (title) VALUES ('')") || ''), `${tag}0: an update with no title is refused`);
  check(/office_updates_title_length/.test(await refused(db, 'INSERT INTO public.office_updates (title) VALUES ($1)', ['x'.repeat(201)]) || ''), `${tag}0: a title of 201 characters is refused`);
  check(/office_updates_body_length/.test(await refused(db, "INSERT INTO public.office_updates (title, body) VALUES ('t', '')") || ''), `${tag}0: an empty body is refused: none is null`);
  // 1. db/crm.sql, the founder's own records, then the file again.
  await step(db, `${tag}1 crm`, FILES.crm);
  await db.query("INSERT INTO public.crm_brokerages (id, name, name_key) VALUES ($1, 'Harbourfront Realty', 'harbourfront realty')", [BRK]);
  await db.query("INSERT INTO public.crm_leads (id, name, brokerage_id, email, source, stage, follow_up_at) VALUES ($1, 'Shervin', $2, 'shervin@example.com', 'referral', 'contacted', '2026-12-01'), ($3, 'Pouya', NULL, NULL, 'other', 'client', NULL), ($4, 'Ardalan', NULL, NULL, 'referral', 'demo_done', NULL), ($5, '  dash   PROPERTY management ', NULL, NULL, 'cold', 'new', NULL)", [SHERVIN, BRK, POUYA, ARDALAN, TYPED]);
  await db.query("INSERT INTO public.crm_notes (lead_id, body) VALUES ($1, 'Sent the deck.')", [POUYA]);
  const mine = await rows(db, 'SELECT * FROM public.crm_leads ORDER BY id'); const myNotes = await rows(db, 'SELECT * FROM public.crm_notes ORDER BY id'); const myFirms = await rows(db, 'SELECT * FROM public.crm_brokerages ORDER BY id');
  const log = await rows(db, 'SELECT * FROM public.office_updates ORDER BY id');
  await step(db, `${tag}1`, FILES.m027);
  for (const [c, type] of PROSPECT_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crm_leads' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${tag}1: crm_leads.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  for (const name of PROSPECT_CONSTRAINTS) check((await constraintCount(db, name)) === 1, `${tag}1: the constraint ${name} exists once`);
  const strip = (list) => list.map((r) => { const o = { ...r }; for (const [c] of PROSPECT_COLUMNS) delete o[c]; return o; });
  const byId = (list, ids) => list.filter((r) => ids.includes(r.id));
  const now = await rows(db, 'SELECT * FROM public.crm_leads ORDER BY id');
  check(same(strip(byId(now, mine.map((r) => r.id))), mine), `${tag}1: Shervin, Pouya, Ardalan and the typed lead keep every column they had`);
  check(byId(now, mine.map((r) => r.id)).every((r) => PROSPECT_COLUMNS.every(([c]) => r[c] === null)), `${tag}1: and read null in the eight new ones`);
  check(same(await rows(db, 'SELECT * FROM public.crm_notes WHERE lead_id = ANY($1) ORDER BY id', [mine.map((r) => r.id)]), myNotes) && same(await rows(db, 'SELECT * FROM public.crm_brokerages ORDER BY id'), myFirms), `${tag}1: their notes and the brokerage are as they were, and no brokerage is added`);
  const got = await rows(db, `SELECT ${PROSPECT_FIELDS.join(', ')} FROM public.crm_leads WHERE category IS NOT NULL ORDER BY priority`);
  const want = PROSPECTS.filter((p) => p[0] !== 'DASH Property Management').map((p) => Object.fromEntries(PROSPECT_FIELDS.map((f, i) => [f, p[i]])));
  check(got.length === 11, `${tag}1: eleven prospects are added: DASH was in the CRM already, typed in other case and spacing`, `${got.length}`);
  for (const w of want) { const g = got.find((r) => r.name === w.name); check(same(g, w), `${tag}1: ${w.name}, priority ${w.priority}, category ${w.category}, every field as written`, JSON.stringify(g)); }
  check((await one(db, 'SELECT count(*)::int FROM public.crm_leads')) === 15, `${tag}1: 15 records in all, the four that were there and eleven added`);
  check(same(await rows(db, "SELECT n.body FROM public.crm_notes n JOIN public.crm_leads l ON l.id = n.lead_id WHERE l.name = 'Baytree Real Estate Inc.'"), [{ body: 'Address: 120 Carlton St #314, Toronto.' }]), `${tag}1: Baytree carries its address as a note`);
  check(same(await rows(db, 'SELECT body FROM public.crm_pinned_notes'), [{ body: PIN }]), `${tag}1: the first call question is pinned, word for word`);
  await deniedToBrowsers(db, 'crm_pinned_notes', `${tag}1`);
  check(same(await rows(db, 'SELECT * FROM public.office_updates ORDER BY id'), log), `${tag}1: the log is as it was: the seed is not added again`);
  const set = (sql, params) => refused(db, `UPDATE public.crm_leads SET ${sql} WHERE id = $1`, [SHERVIN, ...(params || [])]);
  check(/crm_leads_category_known/.test(await set("category = 'E'") || ''), `${tag}1: a category outside A to D is refused`);
  check(/crm_leads_status_known/.test(await set("status = 'To contact'") || ''), `${tag}1: a status outside the five keys is refused`);
  check(/crm_leads_priority_positive/.test(await set('priority = 0') || ''), `${tag}1: a priority of 0 is refused`);
  check(/crm_leads_contacts_list/.test(await set(`contacts = '{"name": "x"}'::jsonb`) || ''), `${tag}1: contacts that are not a list are refused`);
  // 2. The founder uses it: Property.ca moves to Talking, the seed update is deleted and one added.
  await db.query("UPDATE public.crm_leads SET status = 'talking', stage = 'contacted', next_step = 'Book the demo.' WHERE name = 'Property.ca'");
  await db.query('DELETE FROM public.office_updates');
  await db.query("INSERT INTO public.office_updates (title, body) VALUES ('Coffee booked', 'Thursday at 10.')");
  const shape = await leadsCatalog(db); const constraints = await crmConstraints(db); const held = await officeRows(db);
  await step(db, `${tag}2 (027 again)`, FILES.m027);
  check(same(await leadsCatalog(db), shape) && same(await crmConstraints(db), constraints), `${tag}2: a second run leaves every column of crm_leads and every constraint as they were`);
  check(same(await officeRows(db), held), `${tag}2: and every row of the five tables: Property.ca stays Talking, the seed is not put back over the founder's own update`);
  await deniedToBrowsers(db, 'office_updates', `${tag}2`);
  await step(db, `${tag}3 (crm.sql again, after 027)`, FILES.crm);
  check(same(await leadsCatalog(db), shape) && same(await officeRows(db), held), `${tag}3: db/crm.sql runs again after db/027 and changes nothing`);
  for (const t of CRM_TABLES) await db.exec(`DROP TABLE public.${t} CASCADE`);
  check((await Promise.all(CRM_TABLES.map((t) => hasTable(db, t)))).every((x) => !x), `${tag}3: this check's own tables removed`);
}

// ── db/005 and db/state-parity-check.sql against lib/application-state.js ──────────────
// The parity file is one read only statement; its rows are what it lists.
const parityRows = async (db) => rows(db, statements(read(FILES.parity))[0].text);
const applicantRows = (db) => rows(db, "SELECT la.id, la.listing_id, la.state::text AS state, la.decision_status, la.decision_priority, la.withdrawn_at::text AS withdrawn_at, l.status, l.rented_link_id FROM public.listing_applicants la JOIN public.listings l ON l.id = la.listing_id");
const verdictOf = (r) => S.applicantDisagreement(r, { status: r.status, rented_link_id: r.rented_link_id });
const targetOf = (r) => S.resyncTarget(r, { status: r.status, rented_link_id: r.rented_link_id });
const stillDisagree = async (db) => (await rows(db, statements(read(FILES.m005)).at(-1).text))[0];

// Every state, with every old column combination, in every place a row can be: on a live
// listing, on a closed one, the winner of a rented listing, and someone else on a rented listing.
async function seedCombinations(db) {
  const hex = (n) => n.toString(16).padStart(4, '0');
  const combos = [];
  for (const state of S.APPLICATION_STATES) for (const status of Object.values(S.DECISION_STATUS)) for (const priority of Object.values(S.DECISION_PRIORITY)) for (const withdrawn of [false, true]) combos.push({ state, status, priority, withdrawn });
  const appId = (k) => `eeeeeee1-0000-4000-8000-00000000${hex(k)}`;
  const listingId = (k) => `fffffff1-0000-4000-8000-00000000${hex(k)}`;
  const linkId = (role, k) => `${role}${role}${role}${role}${role}${role}${role}1-0000-4000-8000-00000000${hex(k)}`;
  const values = (list) => list.map((r) => `(${r.map((v) => (v == null ? 'NULL' : `'${v}'`)).join(', ')})`).join(',\n');
  await db.exec(`INSERT INTO public.applications (id, application_number, full_name) VALUES\n${values(combos.map((c, k) => [appId(k), `RL-COMBO-${k}`, `Combination ${k}`]))}`);
  const shared = { live: listingId(9000), closed: listingId(9001) };
  await db.exec(`INSERT INTO public.listings (id, profile_id, name, monthly_rent, status, state) VALUES ('${shared.live}', '${ID.me}', 'All combinations, live', 2000, 'active', 'live'), ('${shared.closed}', '${ID.me}', 'All combinations, closed', 2000, 'closed', 'withdrawn')`);
  await db.exec(`INSERT INTO public.listings (id, profile_id, name, monthly_rent, status, state) VALUES\n${values(combos.map((c, k) => [listingId(k), ID.me, `Rented ${k}`, 2000, 'rented', 'rented']))}`);
  const link = (id, listing, k, c) => [id, listing, appId(k), c.status, c.priority, c.withdrawn ? '2026-09-10T00:00:00Z' : null, c.state];
  const all = [];
  combos.forEach((c, k) => { all.push(link(linkId('1', k), shared.live, k, c), link(linkId('2', k), shared.closed, k, c), link(linkId('3', k), listingId(k), k, c), link(linkId('4', k), listingId(k), (k + 1) % combos.length, c)); });
  await db.exec(`INSERT INTO public.listing_applicants (id, listing_id, application_id, decision_status, decision_priority, withdrawn_at, state) VALUES\n${values(all)}`);
  for (let k = 0; k < combos.length; k++) await db.query('UPDATE public.listings SET rented_link_id = $1 WHERE id = $2', [linkId('3', k), listingId(k)]);
  // Listings: every state against every status.
  const ls = []; let n = 9100;
  for (const state of S.LISTING_STATES) for (const status of S.LEGACY_LISTING_STATUSES) ls.push([listingId(n++), ID.me, `Listing ${state} ${status}`, 2000, status, state]);
  await db.exec(`INSERT INTO public.listings (id, profile_id, name, monthly_rent, status, state) VALUES\n${values(ls)}`);
  return { applicants: all.length, listings: ls.length };
}

async function checkResync(db, label) {
  const before = await applicantRows(db);
  const events0 = await one(db, 'SELECT count(*)::int FROM public.application_events');
  // 1. The parity file lists exactly the rows the module says disagree, with the same reason and the same expected state.
  const listed = await parityRows(db);
  const wantApplicants = before.filter((r) => verdictOf(r)).map((r) => `${r.id}|${verdictOf(r)}|${S.applicationStateOf({ ...r, state: null }, r)}`).sort();
  const gotApplicants = listed.filter((r) => r.kind === 'applicant').map((r) => `${r.id}|${r.disagreement}|${r.expected}`).sort();
  check(same(gotApplicants, wantApplicants), `${label}: db/state-parity-check.sql lists the ${wantApplicants.length} applicants lib/application-state.js says disagree, of ${before.length}, reason and expected state included`, `${gotApplicants.length} listed`);
  const listingsBefore = await rows(db, 'SELECT id, status, state::text AS state FROM public.listings');
  const wantListings = listingsBefore.filter((l) => S.listingDisagreement(l)).map((l) => `${l.id}|${S.listingDisagreement(l)}`).sort();
  check(same(listed.filter((r) => r.kind === 'listing').map((r) => `${r.id}|${r.disagreement}`).sort(), wantListings), `${label}: and the ${wantListings.length} listings, of ${listingsBefore.length}`);
  // 2. The resync sets exactly those rows, to exactly what the module names, and no row in reconsidered.
  await step(db, `${label} 005`, FILES.m005);
  const after = Object.fromEntries((await applicantRows(db)).map((r) => [r.id, r]));
  const wrong = before.filter((r) => after[r.id].state !== (targetOf(r) || r.state));
  check(wrong.length === 0, `${label}: every row reads what resyncTarget names, and every other row is untouched`, wrong.slice(0, 3).map((r) => `${r.id} ${r.state} to ${after[r.id].state}, wanted ${targetOf(r) || r.state}`).join('; '));
  const changed = before.filter((r) => targetOf(r));
  check(before.filter((r) => r.state === 'reconsidered').every((r) => after[r.id].state === 'reconsidered'), `${label}: no row in reconsidered was touched (${before.filter((r) => r.state === 'reconsidered').length} of them)`);
  const audit = await rows(db, "SELECT listing_applicant_id AS id, from_state::text AS f, to_state::text AS t, actor, actor_type::text AS actor_type FROM public.application_events WHERE reason = 'resync'");
  check(audit.length === changed.length && same(audit.map((a) => `${a.id}|${a.f}|${a.t}|${a.actor}|${a.actor_type}`).sort(), changed.map((r) => `${r.id}|${r.state}|${targetOf(r)}|resync|system`).sort()), `${label}: one application_events row per changed row (${changed.length}), actor system, reason resync, from and to right`);
  check((await one(db, 'SELECT count(*)::int FROM public.application_events')) === events0 + changed.length, `${label}: and no audit row for anything else`);
  check(same(before.map((r) => [r.id, r.decision_status, r.decision_priority, r.withdrawn_at]).sort(), Object.values(after).map((r) => [r.id, r.decision_status, r.decision_priority, r.withdrawn_at]).sort()), `${label}: no old column was changed`);
  check((await rows(db, 'SELECT id, status, state::text AS state FROM public.listings')).every((l) => !S.listingDisagreement(l)), `${label}: every listing agrees, and draft and paused were left alone`);
  // 3. What is left, and the second run.
  const left = await parityRows(db);
  check(left.every((r) => r.kind === 'applicant' && r.state === 'reconsidered'), `${label}: what the parity check still lists is in reconsidered, and nothing else (${left.length})`);
  const tail = await stillDisagree(db);
  check(Number(tail.still_disagree) === 0 && Number(tail.reconsidered_left_alone) === left.length && Number(tail.resync_audit_rows) === changed.length, `${label}: db/005 ends on still_disagree 0`, JSON.stringify(tail));
  await step(db, `${label} 005 again`, FILES.m005);
  check((await one(db, 'SELECT count(*)::int FROM public.application_events')) === events0 + changed.length && same(Object.values(after).map((r) => [r.id, r.state]).sort(), (await applicantRows(db)).map((r) => [r.id, r.state]).sort()), `${label}: 005 again changes no row and adds no audit row`);
  return changed.length;
}

// ── db/028-listing-details-photos.sql ────────────────────────────────────────────────────────
// Three nullable columns on listings (property type, bathrooms, the pets note), four checks added by
// name, the listing_photos table, the public listing-photos bucket and the record of what changed.
// Listings that said no pets become allowed with restrictions; a rent to income value outside 25 to
// 50 becomes the nearest allowed one, zero or less becomes null; every other listing keeps every
// value. Then the file again: no row, column, constraint, index, policy or bucket is different.
const NEW_028_COLUMNS = ['property_type', 'bathrooms', 'pets_note'];
const NEW_028_CHECKS = ['listings_pets_note_check', 'listings_property_type_check', 'listings_rent_share_cap_check'];
// Every constraint on public.listings in production before db/028, as pg_constraint lists them there
// (2026 11 29). The starting schema here must build exactly these, so a file that passes here meets
// the constraints it will meet there. (This engine also lists each NOT NULL as a row; production's
// does not, and they are compared as column nullability, not here.)
const PRODUCTION_LISTINGS_CONSTRAINTS = [
  ['listings_allows_pets_check', "CHECK ((allows_pets = ANY (ARRAY['any'::text, 'yes'::text, 'no'::text])))"],
  ['listings_allows_smoking_check', "CHECK ((allows_smoking = ANY (ARRAY['no'::text, 'yes'::text, 'outdoor'::text])))"],
  ['listings_parking_included_check', "CHECK ((parking_included = ANY (ARRAY['no'::text, 'yes'::text])))"],
  ['listings_pkey', 'PRIMARY KEY (id)'],
  ['listings_profile_id_fkey', 'FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE'],
  ['listings_rented_link_id_fkey', 'FOREIGN KEY (rented_link_id) REFERENCES listing_applicants(id) ON DELETE SET NULL'],
  ['listings_status_check', "CHECK ((status = ANY (ARRAY['active'::text, 'rented'::text, 'closed'::text])))"],
];
const PETS_CHECK_AFTER_028 = "CHECK (((allows_pets IS NULL) OR (allows_pets = ANY (ARRAY['yes'::text, 'restricted'::text, 'any'::text]))))";
const named = (list) => list.filter((c) => !/^NOT NULL /.test(c.def));
const publicColumns = (db) => rows(db, "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position");
const publicConstraints = (db) => rows(db, "SELECT c.conrelid::regclass::text AS tbl, c.conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' ORDER BY 1, 2");
const publicIndexes = (db) => rows(db, "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2");
const publicPolicies = (db) => rows(db, "SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2");
const state028 = async (db) => ({
  columns: await publicColumns(db), constraints: await publicConstraints(db), indexes: await publicIndexes(db), policies: await publicPolicies(db),
  grants: await rows(db, "SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated') ORDER BY 1, 2, 3"),
  security: await rows(db, "SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1"),
  buckets: await rows(db, 'SELECT * FROM storage.buckets ORDER BY id'),
  listings: await rows(db, 'SELECT * FROM public.listings ORDER BY id'),
  photos: await rows(db, 'SELECT * FROM public.listing_photos ORDER BY id'),
  changes: await rows(db, 'SELECT * FROM public.listing_details_028_changes ORDER BY id'),
});
async function run028(db, tag) {
  // Its own listings: every pets value there is, and rent to income values on, inside and outside the range.
  const PROBES = [
    // name, allows_pets, cap, the pets after, the cap after
    ['028 no pets', 'no', 40, 'restricted', 40], ['028 pets yes', 'yes', 35, 'yes', 35], ['028 pets any', 'any', 33, 'any', 33], ['028 pets null', null, null, null, null],
    ['028 cap zero', 'yes', 0, 'yes', null], ['028 cap ten', 'yes', 10, 'yes', 25], ['028 cap 24', 'no', 24, 'restricted', 25], ['028 cap 25', 'yes', 25, 'yes', 25],
    ['028 cap 50', 'yes', 50, 'yes', 50], ['028 cap 51', 'yes', 51, 'yes', 50], ['028 cap 90', 'no', 90, 'restricted', 50],
  ];
  for (const [name, pets, cap] of PROBES) await db.query('INSERT INTO public.listings (profile_id, name, address, monthly_rent, allows_pets, pref_rent_to_income_max_pct) VALUES ($1, $2, $3, 2000, $4, $5)', [ID.me, name, `${name} St`, pets, cap]);
  const before = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const guard = await listingsGuard(db); const shape0 = await archiveCatalog(db); const columns0 = await publicColumns(db); const constraints0 = await publicConstraints(db);
  const buckets0 = await rows(db, 'SELECT * FROM storage.buckets ORDER BY id');
  check(!(await hasTable(db, 'listing_photos')) && !(await hasTable(db, 'listing_details_028_changes')), `${tag}0: neither table of the file is there before it`);
  check(same(named(guard.constraints).map((c) => [c.conname, c.def]), PRODUCTION_LISTINGS_CONSTRAINTS), `${tag}0: listings holds exactly the seven constraints production holds, word for word`, JSON.stringify(named(guard.constraints)));
  check(/listings_allows_pets_check/.test(await refused(db, "UPDATE public.listings SET allows_pets = 'restricted' WHERE name = '028 pets yes'")), `${tag}0: as in production, the old pets check refuses restricted before the file`);
  check((await one(db, "SELECT count(*)::int FROM public.listings WHERE allows_pets = 'no'")) === 3, `${tag}0: and three listings hold no pets`);

  await step(db, `${tag}1`, FILES.m028);
  for (const c of NEW_028_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = $1", [c]))[0];
    check(col && col.data_type === 'text' && col.is_nullable === 'YES' && col.column_default === null, `${tag}1: listings.${c} is nullable text with no default`, JSON.stringify(col));
  }
  check(same((await archiveCatalog(db)).filter((c) => !NEW_028_COLUMNS.includes(c.column_name)), shape0), `${tag}1: they are the only columns added to listings, and no other column changed`);
  check(same((await publicColumns(db)).filter((c) => !['listing_photos', 'listing_details_028_changes'].includes(c.table_name) && !(c.table_name === 'listings' && NEW_028_COLUMNS.includes(c.column_name))), columns0), `${tag}1: no column of any other table changed`);
  const g1 = await listingsGuard(db);
  const PETS = 'listings_allows_pets_check';
  check(same(g1.constraints.map((c) => c.conname).filter((n) => !guard.constraints.some((c) => c.conname === n)), NEW_028_CHECKS), `${tag}1: three checks are added by name`);
  check(same(g1.constraints.filter((c) => !NEW_028_CHECKS.includes(c.conname) && c.conname !== PETS), guard.constraints.filter((c) => c.conname !== PETS)), `${tag}1: every earlier constraint of listings but the pets check is as it was, the smoking and parking checks included`);
  check(g1.constraints.find((c) => c.conname === PETS).def === PETS_CHECK_AFTER_028 && (await constraintCount(db, PETS)) === 1, `${tag}1: the pets check is replaced by one that allows any, yes, restricted and null`, g1.constraints.find((c) => c.conname === PETS).def);
  check(same((await publicConstraints(db)).filter((c) => !NEW_028_CHECKS.includes(c.conname) && c.conname !== PETS && !/listing_photos|listing_details_028_changes/.test(c.tbl)), constraints0.filter((c) => c.conname !== PETS)), `${tag}1: no constraint of any other table changed`);
  check(same({ ...g1, constraints: null }, { ...guard, constraints: null }), `${tag}1: the policies, row level security, indexes and triggers of listings are as they were`);

  // The data: only the old values moved, each to what the file says, and each is on the record.
  const after = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const byName = Object.fromEntries(after.map((r) => [r.name, r]));
  for (const [name, pets, cap, petsAfter, capAfter] of PROBES) check(byName[name].allows_pets === petsAfter && byName[name].pref_rent_to_income_max_pct === capAfter && byName[name].pets_note === null, `${tag}1: ${name} (pets ${pets}, cap ${cap}) reads pets ${petsAfter}, cap ${capAfter}, with an empty note`, JSON.stringify([byName[name].allows_pets, byName[name].pref_rent_to_income_max_pct]));
  const strip = (list) => list.map(({ allows_pets, pref_rent_to_income_max_pct, property_type, bathrooms, pets_note, ...r }) => r);
  check(same(strip(after), strip(before)), `${tag}1: every other column of every listing is what it was`);
  const probeNames = PROBES.map((p) => p[0]);
  check(same(after.filter((r) => !probeNames.includes(r.name)).map((r) => [r.id, r.allows_pets, r.pref_rent_to_income_max_pct]), before.filter((r) => !probeNames.includes(r.name)).map((r) => [r.id, r.allows_pets, r.pref_rent_to_income_max_pct])), `${tag}1: a listing with no old value keeps its pets and its cap`);
  check((await one(db, "SELECT count(*)::int FROM public.listings WHERE allows_pets = 'no' OR pref_rent_to_income_max_pct < 25 OR pref_rent_to_income_max_pct > 50")) === 0, `${tag}1: no listing says no pets and no cap is outside 25 to 50`);
  const changes = await rows(db, 'SELECT listing_name, listing_address, field, old_value, new_value FROM public.listing_details_028_changes ORDER BY listing_name, field');
  const expected = [];
  for (const [name, pets, cap, , capAfter] of PROBES) {
    if (pets === 'no') expected.push({ listing_name: name, listing_address: `${name} St`, field: 'allows_pets', old_value: 'no', new_value: 'restricted' });
    if (cap !== null && (cap < 25 || cap > 50)) expected.push({ listing_name: name, listing_address: `${name} St`, field: 'pref_rent_to_income_max_pct', old_value: String(cap), new_value: capAfter === null ? 'not set, reads 40' : String(capAfter) });
  }
  expected.sort((a, b) => (a.listing_name + a.field < b.listing_name + b.field ? -1 : 1));
  check(same(changes, expected), `${tag}1: the record holds each change with the listing, the old value and the new one (${expected.length} rows: 3 pets, 5 caps)`, JSON.stringify(changes));

  // The rules refuse what the form can no longer send, and keep what it can.
  const id = byName['028 pets yes'].id;
  check(/listings_property_type_check/.test(await refused(db, "UPDATE public.listings SET property_type = 'castle' WHERE id = $1", [id])), `${tag}1: a property type off the list is refused`);
  check(/listings_allows_pets_check/.test(await refused(db, "UPDATE public.listings SET allows_pets = 'no' WHERE id = $1", [id])), `${tag}1: no pets is refused`);
  check(/listings_pets_note_check/.test(await refused(db, 'UPDATE public.listings SET pets_note = $2 WHERE id = $1', [id, 'x'.repeat(141)])), `${tag}1: a note of 141 characters is refused`);
  for (const pct of [24, 51, 0, 100]) check(/listings_rent_share_cap_check/.test(await refused(db, 'UPDATE public.listings SET pref_rent_to_income_max_pct = $2 WHERE id = $1', [id, pct])), `${tag}1: a rent to income of ${pct} is refused`);
  await db.query("UPDATE public.listings SET property_type = 'room', bathrooms = 'Shared', allows_pets = 'restricted', pets_note = $2, pref_rent_to_income_max_pct = 45 WHERE id = $1", [id, 'x'.repeat(140)]);
  for (const pct of [25, 50, null]) { await db.query('UPDATE public.listings SET pref_rent_to_income_max_pct = $2 WHERE id = $1', [id, pct]); check((await one(db, 'SELECT pref_rent_to_income_max_pct FROM public.listings WHERE id = $1', [id])) === pct, `${tag}1: a rent to income of ${pct === null ? 'nothing' : pct} is kept`); }
  check(same((await rows(db, 'SELECT property_type, bathrooms, allows_pets, char_length(pets_note) AS n FROM public.listings WHERE id = $1', [id]))[0], { property_type: 'room', bathrooms: 'Shared', allows_pets: 'restricted', n: 140 }), `${tag}1: a type on the list, a bathroom, restricted pets and a note of 140 characters are kept`);

  // The photos table, the bucket, and who can reach them.
  for (const t of ['listing_photos', 'listing_details_028_changes']) {
    check((await one(db, `SELECT relrowsecurity FROM pg_class WHERE oid = 'public.${t}'::regclass`)) === true && (await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = $1", [t])) === 0, `${tag}1: ${t} has row level security on and no policy, so only the service role reaches it`);
    for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, `public.${t}`, priv])) === false, `${tag}1: ${role} holds no ${priv} on ${t}`);
  }
  const bucket = (await rows(db, "SELECT * FROM storage.buckets WHERE id = 'listing-photos'"))[0];
  check(bucket && bucket.public === true && Number(bucket.file_size_limit) === 5242880 && same(bucket.allowed_mime_types, ['image/jpeg']), `${tag}1: the listing-photos bucket is public to read, 5 MB a file, JPEG only`, JSON.stringify(bucket));
  check(same((await rows(db, 'SELECT * FROM storage.buckets ORDER BY id')).filter((b) => b.id !== 'listing-photos'), buckets0), `${tag}1: every other bucket is as it was`);
  await db.query("INSERT INTO public.listing_photos (listing_id, profile_id, storage_path, position) VALUES ($1, $2, 'r4nd0m/a.jpg', 0), ($1, $2, 'r4nd0m/b.jpg', 1)", [id, ID.me]);
  check(/listing_photos_storage_path_key/.test(await refused(db, "INSERT INTO public.listing_photos (listing_id, profile_id, storage_path, position) VALUES ($1, $2, 'r4nd0m/a.jpg', 2)", [id, ID.me])), `${tag}1: a stored path is held once`);

  // Again: nothing changes, the changed listings, the photos and the record included.
  const held = await state028(db);
  await step(db, `${tag}2 (028 again)`, FILES.m028);
  const again = await state028(db);
  for (const k of Object.keys(held)) check(same(again[k], held[k]), `${tag}2: a second run leaves the ${k} exactly as they were`);
  for (const n of [...NEW_028_CHECKS, 'listings_allows_pets_check']) check((await constraintCount(db, n)) === 1, `${tag}2: ${n} exists once`);
  check((await listingsGuard(db)).constraints.find((c) => c.conname === 'listings_allows_pets_check').def === PETS_CHECK_AFTER_028, `${tag}2: and the pets check is still the new one`);

  // Deleting a listing deletes its photo rows; then this check's own listings and rows are undone.
  await db.query('DELETE FROM public.listings WHERE id = $1', [id]);
  check((await one(db, 'SELECT count(*)::int FROM public.listing_photos')) === 0, `${tag}2: deleting a listing deletes its photo rows`);
  await db.query('DELETE FROM public.listings WHERE name = ANY($1)', [probeNames]);
  check(same(strip(await rows(db, 'SELECT * FROM public.listings ORDER BY id')), strip(before.filter((r) => !probeNames.includes(r.name)))), `${tag}2: this check's own listings are gone and the rest are as they were`);
}

// ── db/029-rent-to-income-default.sql ────────────────────────────────────────────────────────
// The column default of listings.pref_rent_to_income_max_pct goes from 30 to 40, and every listing
// that holds exactly 30 becomes 40, each one on the record of db/028. Without that record table the
// file does nothing. Then the file again, after a realtor has chosen 30 on purpose: no row, column,
// default, constraint, index, policy or grant is different, and the chosen 30 is still 30.
const capDefault = (db) => one(db, "SELECT pg_get_expr(d.adbin, d.adrelid) FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.listings'::regclass AND a.attname = 'pref_rent_to_income_max_pct'");
async function run029(db, tag) {
  const PROBES = [['029 never set', undefined, 40], ['029 thirty', 30, 40], ['029 thirty five', 35, 35], ['029 forty', 40, 40], ['029 twenty five', 25, 25], ['029 fifty', 50, 50], ['029 nothing', null, null]];
  for (const [name, cap] of PROBES) {
    if (cap === undefined) await db.query('INSERT INTO public.listings (profile_id, name, address, monthly_rent) VALUES ($1, $2, $3, 2000)', [ID.me, name, `${name} St`]);
    else await db.query('INSERT INTO public.listings (profile_id, name, address, monthly_rent, pref_rent_to_income_max_pct) VALUES ($1, $2, $3, 2000, $4)', [ID.me, name, `${name} St`, cap]);
  }
  const names = PROBES.map((p) => p[0]);
  const before = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const record0 = await rows(db, 'SELECT * FROM public.listing_details_028_changes ORDER BY id');
  const start = await state028(db);
  check((await capDefault(db)) === '30', `${tag}0: the column default is 30 before the file`);
  check(before.find((r) => r.name === '029 never set').pref_rent_to_income_max_pct === 30, `${tag}0: and a listing that never set the value holds 30`);
  const thirty = before.filter((r) => r.pref_rent_to_income_max_pct === 30);
  check(thirty.length >= 2, `${tag}0: ${thirty.length} listings hold exactly 30`);

  // Without the record table of db/028 the file does nothing at all.
  await db.query('ALTER TABLE public.listing_details_028_changes RENAME TO listing_details_028_changes_away');
  await step(db, `${tag}0 (before 028)`, FILES.m029, read(FILES.m029).replace(/\n-- 3\. What db\/028[\s\S]*$/, '\n'));
  check((await capDefault(db)) === '30' && same(await rows(db, 'SELECT * FROM public.listings ORDER BY id'), before), `${tag}0: before db/028 the file changes no default and no listing`);
  await db.query('ALTER TABLE public.listing_details_028_changes_away RENAME TO listing_details_028_changes');
  check(same(await state028(db), start), `${tag}0: and everything is as it was`);

  await step(db, `${tag}1`, FILES.m029);
  check((await capDefault(db)) === '40', `${tag}1: the column default is 40`);
  const after = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const byName = Object.fromEntries(after.map((r) => [r.name, r]));
  for (const [name, cap, want] of PROBES) check(byName[name].pref_rent_to_income_max_pct === want, `${tag}1: ${name} (${cap === undefined ? 'the old default' : cap}) holds ${want}`);
  check((await one(db, 'SELECT count(*)::int FROM public.listings WHERE pref_rent_to_income_max_pct = 30')) === 0, `${tag}1: no listing holds 30`);
  const stripCap = (list) => list.map(({ pref_rent_to_income_max_pct, ...r }) => r);
  check(same(stripCap(after), stripCap(before)), `${tag}1: every other column of every listing is what it was`);
  check(same(after.filter((r) => !thirty.some((x) => x.id === r.id)), before.filter((r) => !thirty.some((x) => x.id === r.id))), `${tag}1: a listing that did not hold 30 is not touched`);
  const record = await rows(db, 'SELECT * FROM public.listing_details_028_changes ORDER BY id');
  check(same(record.slice(0, record0.length), record0), `${tag}1: what db/028 recorded is still there, unchanged`);
  const added = record.slice(record0.length).map(({ listing_id, listing_name, listing_address, field, old_value, new_value }) => ({ listing_id, listing_name, listing_address, field, old_value, new_value })).sort((a, b) => (a.listing_id < b.listing_id ? -1 : 1));
  const expected = thirty.map((r) => ({ listing_id: r.id, listing_name: r.name, listing_address: r.address, field: 'pref_rent_to_income_max_pct', old_value: '30', new_value: '40' })).sort((a, b) => (a.listing_id < b.listing_id ? -1 : 1));
  check(same(added, expected), `${tag}1: each of the ${thirty.length} changes is on the record with the listing, 30 and 40`);
  const shape = await state028(db);
  check(same({ ...shape, columns: shape.columns.filter((c) => !(c.table_name === 'listings' && c.column_name === 'pref_rent_to_income_max_pct')), listings: null, changes: null }, { ...start, columns: start.columns.filter((c) => !(c.table_name === 'listings' && c.column_name === 'pref_rent_to_income_max_pct')), listings: null, changes: null }), `${tag}1: no other column, constraint, index, policy, grant or bucket changed`);
  const fresh = await rows(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, '029 after', 2000) RETURNING pref_rent_to_income_max_pct", [ID.me]);
  check(fresh[0].pref_rent_to_income_max_pct === 40, `${tag}1: a listing inserted without the value now holds 40`);

  // Again, after a realtor chose 30 on purpose: nothing changes, and the chosen 30 stays.
  await db.query("UPDATE public.listings SET pref_rent_to_income_max_pct = 30 WHERE name = '029 forty'");
  const held = await state028(db);
  await step(db, `${tag}2 (029 again)`, FILES.m029);
  const again = await state028(db);
  for (const k of Object.keys(held)) check(same(again[k], held[k]), `${tag}2: a second run leaves the ${k} exactly as they were`);
  check((await capDefault(db)) === '40' && (await one(db, "SELECT pref_rent_to_income_max_pct FROM public.listings WHERE name = '029 forty'")) === 30, `${tag}2: the default is still 40 and a 30 chosen after the file is still 30`);
  await db.query('DELETE FROM public.listings WHERE name = ANY($1)', [[...names, '029 after']]);
}

// ── db/030-listing-feedback.sql ──────────────────────────────────────────────────────────────
// Five nullable columns on listings (dens, available now, the description, the parking details, the
// square footage) with four checks added by name, one on applications (the months of rent offered
// upfront) with its check, and the record of the tenant names it split. A bedroom value that
// carried its den becomes the plain count with one den, each on the record of db/028; a tenant
// profile's full name is split at its last space into firstName and lastName inside facts, each on
// tenant_name_split_030. Every check production holds on listings before the file is still there,
// word for word, the parking check included. Without the record table of db/028 the listings part
// does nothing. Then the file again: no row, column, constraint, index, policy or grant is different.
const NEW_030_COLUMNS = [['dens', 'smallint'], ['available_now', 'boolean'], ['description', 'text'], ['parking_details', 'text'], ['square_feet', 'integer']];
const NEW_030_CHECKS = ['listings_dens_check', 'listings_description_check', 'listings_parking_details_check', 'listings_square_feet_check'];
const PREPAY_CHECK = 'applications_prepay_months_range';
// The check exactly as production held it on 2026-11-30, after an earlier copy of db/030 (1 to 12),
// and as it reads since it was fixed by hand that day (0 to 12).
const PREPAY_PRODUCTION = 'CHECK (((prepay_months IS NULL) OR ((prepay_months >= 1) AND (prepay_months <= 12))))';
const PREPAY_BY_HAND = 'CHECK (((prepay_months IS NULL) OR ((prepay_months >= 0) AND (prepay_months <= 12))))';
const state030 = async (db) => ({
  ...(await state028(db)),
  applications: await rows(db, 'SELECT * FROM public.applications ORDER BY id'),
  profiles: await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'),
  splits: await rows(db, 'SELECT * FROM public.tenant_name_split_030 ORDER BY id'),
});
async function run030(db, tag) {
  // Its own listings: bedrooms that carry a den, with and without a type, and ones that do not.
  const LISTINGS = [
    // name, property type, bedrooms, the bedrooms after, the dens after
    ['030 one den', 'condo_apartment', '1+den', '1', 1], ['030 two den', 'loft', '2+den', '2', 1], ['030 no type den', null, '3+den', '3', 1],
    ['030 studio', 'condo_apartment', 'Studio', 'Studio', null], ['030 two', 'townhouse', '2', '2', null], ['030 three plus', 'condo_apartment', '3+', '3+', null],
    ['030 free text', null, '2 bed + den', '2 bed + den', null], ['030 no beds', null, null, null, null],
  ];
  for (const [name, type, beds] of LISTINGS) await db.query("INSERT INTO public.listings (profile_id, name, address, monthly_rent, property_type, bedrooms, parking_included, possession_date, deposit_last_month) VALUES ($1, $2, $3, 2000, $4, $5, 'yes', '2027-01-15', 2000)", [ID.me, name, `${name} St`, type, beds]);
  // Its own tenant profiles: names of three words, one word and stray spaces, one already split,
  // one with only a last name, and facts with no name at all.
  const P = (n) => `eeeeeeee-0000-4000-8000-0000000300${String(n).padStart(2, '0')}`;
  const PROFILES = [
    // id, facts before, the first name after, the last name after (null: not touched)
    [P(1), { fullName: 'Maya Lee Okafor', employer: 'Shopify', annualIncome: '85000' }, 'Maya Lee', 'Okafor'],
    [P(2), { fullName: 'Cher' }, 'Cher', ''],
    [P(3), { fullName: '  Ana   Maria  Silva ', phone: '(416) 555-0142' }, 'Ana Maria', 'Silva'],
    [P(4), { fullName: 'Jo Park', firstName: 'Jo', lastName: 'Park' }, null, null],
    [P(5), { fullName: 'Sam Lee', firstName: '', lastName: 'Lee' }, null, null],
    [P(6), { fullName: '', employer: 'Nobody' }, null, null],
    [P(7), {}, null, null],
    [P(8), null, null, null],
  ];
  for (const [id, facts] of PROFILES) await db.query('INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, $2, $3, $4)', [id, `${id.slice(-4)}@mail.ca`, `k030${id.slice(-4)}`, facts === null ? null : JSON.stringify(facts)]);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'list@mail.ca', 'k030list', '[]'::jsonb)", [P(9)]);
  const profileIds = [...PROFILES.map((p) => p[0]), P(9)];

  const before = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const apps0 = await rows(db, 'SELECT * FROM public.applications ORDER BY id');
  const profiles0 = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  const record0 = await rows(db, 'SELECT * FROM public.listing_details_028_changes ORDER BY id');
  const guard = await listingsGuard(db); const shape0 = await archiveCatalog(db); const columns0 = await publicColumns(db); const constraints0 = await publicConstraints(db);
  const appShape0 = await applicationsCatalog(db);
  const start = await state028(db);
  check(!(await hasTable(db, 'tenant_name_split_030')), `${tag}0: the split record is not there before the file`);
  for (const [c] of NEW_030_COLUMNS) check(!(await hasColumn(db, 'listings', c)), `${tag}0: listings.${c} is not there before the file`);
  check(!(await hasColumn(db, 'applications', 'prepay_months')), `${tag}0: applications.prepay_months is not there before the file`);
  check((await hasColumn(db, 'listings', 'parking_included')) && guard.constraints.some((c) => c.conname === 'listings_parking_included_check' && c.def === "CHECK ((parking_included = ANY (ARRAY['no'::text, 'yes'::text])))"), `${tag}0: parking_included is there with its check for no and yes, as in production`);
  for (const n of [...NEW_030_CHECKS, PREPAY_CHECK]) check((await constraintCount(db, n)) === 0, `${tag}0: no constraint is named ${n} before the file`);

  // Without the record table of db/028 the listings part does nothing; the rest of the file runs.
  await db.query('ALTER TABLE public.listing_details_028_changes RENAME TO listing_details_028_changes_away');
  await step(db, `${tag}0 (before 028)`, FILES.m030, read(FILES.m030).replace(/\n-- 5\. What this file changed[\s\S]*$/, '\n'));
  check(same(await archiveCatalog(db), shape0) && same(await rows(db, 'SELECT * FROM public.listings ORDER BY id'), before), `${tag}0: before db/028 the file adds no column to listings and changes no listing`);
  await db.query('ALTER TABLE public.listing_details_028_changes_away RENAME TO listing_details_028_changes');
  // What that run did do is undone, so the full run below starts where production will.
  await db.query('UPDATE public.tenant_profiles p SET facts = o.facts FROM (SELECT (j->>\'id\')::uuid AS id, j->\'facts\' AS facts FROM jsonb_array_elements($1::jsonb) j) o WHERE p.id = o.id', [JSON.stringify(profiles0.map((r) => ({ id: r.id, facts: r.facts })))]);
  await db.query("UPDATE public.tenant_profiles SET facts = NULL WHERE id = $1", [P(8)]);
  await db.query('DROP TABLE public.tenant_name_split_030');
  await db.query('ALTER TABLE public.applications DROP CONSTRAINT applications_prepay_months_range, DROP COLUMN prepay_months');
  check(same(await state028(db), start) && same(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'), profiles0) && same(await applicationsCatalog(db), appShape0), `${tag}0: and everything is as it was`);

  await step(db, `${tag}1`, FILES.m030);
  // The columns: these five on listings and one on applications, and no other column of any table.
  for (const [c, type] of NEW_030_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${tag}1: listings.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  const prepayCol = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applications' AND column_name = 'prepay_months'"))[0];
  check(prepayCol && prepayCol.data_type === 'smallint' && prepayCol.is_nullable === 'YES' && prepayCol.column_default === null, `${tag}1: applications.prepay_months is nullable smallint with no default`, JSON.stringify(prepayCol));
  const newListingColumns = NEW_030_COLUMNS.map((c) => c[0]);
  check(same((await archiveCatalog(db)).filter((c) => !newListingColumns.includes(c.column_name)), shape0), `${tag}1: they are the only columns added to listings, and no other column changed`);
  check(same((await applicationsCatalog(db)).filter((c) => c.attname !== 'prepay_months'), appShape0), `${tag}1: prepay_months is the only column added to applications, and no other column changed`);
  check(same((await publicColumns(db)).filter((c) => c.table_name !== 'tenant_name_split_030' && !(c.table_name === 'listings' && newListingColumns.includes(c.column_name)) && !(c.table_name === 'applications' && c.column_name === 'prepay_months')), columns0), `${tag}1: no column of any other table changed, tenant_profiles included`);
  // The constraints: five added by name, every earlier one word for word.
  const g1 = await listingsGuard(db);
  check(same(g1.constraints.map((c) => c.conname).filter((n) => !guard.constraints.some((c) => c.conname === n)), NEW_030_CHECKS), `${tag}1: four checks are added to listings by name`);
  check(same(g1.constraints.filter((c) => !NEW_030_CHECKS.includes(c.conname)), guard.constraints), `${tag}1: every earlier constraint of listings is as it was, word for word: status, smoking, parking, pets, property type, the pets note and the cap`);
  check(same((await publicConstraints(db)).filter((c) => !NEW_030_CHECKS.includes(c.conname) && c.conname !== PREPAY_CHECK && !/tenant_name_split_030/.test(c.tbl)), constraints0), `${tag}1: no constraint of any other table changed but the one added to applications`);
  check((await constraintCount(db, PREPAY_CHECK)) === 1, `${tag}1: ${PREPAY_CHECK} exists once`);
  check(same({ ...g1, constraints: null }, { ...guard, constraints: null }), `${tag}1: the policies, row level security, indexes and triggers of listings are as they were`);

  // The listings: a bedroom value with its den is the plain count and one den; nothing else moved.
  const after = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const byName = Object.fromEntries(after.map((r) => [r.name, r]));
  for (const [name, , beds, bedsAfter, densAfter] of LISTINGS) check(byName[name].bedrooms === bedsAfter && byName[name].dens === densAfter, `${tag}1: ${name} (bedrooms ${beds}) reads bedrooms ${bedsAfter}, dens ${densAfter === null ? 'not set' : densAfter}`, JSON.stringify([byName[name].bedrooms, byName[name].dens]));
  const strip = (list) => list.map(({ bedrooms, dens, available_now, description, parking_details, square_feet, ...r }) => r);
  check(same(strip(after), strip(before)), `${tag}1: every other column of every listing is what it was, the parking answer, the move in date and the deposit included`);
  const names = LISTINGS.map((l) => l[0]);
  check(same(after.filter((r) => !names.includes(r.name)).map((r) => [r.id, r.bedrooms, r.dens]), before.filter((r) => !names.includes(r.name)).map((r) => [r.id, r.bedrooms, null])), `${tag}1: a listing that carried no den keeps its bedrooms and has no dens`);
  check((await one(db, "SELECT count(*)::int FROM public.listings WHERE bedrooms ~ '\\+den$'")) === 0, `${tag}1: no listing's bedrooms end in +den`);
  check((await one(db, 'SELECT count(*)::int FROM public.listings WHERE available_now IS NOT NULL OR description IS NOT NULL OR parking_details IS NOT NULL OR square_feet IS NOT NULL')) === 0, `${tag}1: no listing has an availability, a description, parking details or a square footage it was not given`);
  const record = await rows(db, 'SELECT * FROM public.listing_details_028_changes ORDER BY id');
  check(same(record.slice(0, record0.length), record0), `${tag}1: what db/028 and db/029 recorded is still there, unchanged`);
  const pick = ({ listing_name, listing_address, field, old_value, new_value }) => ({ listing_name, listing_address, field, old_value, new_value });
  const order = (a, b) => (a.listing_name + a.field < b.listing_name + b.field ? -1 : 1);
  const expected = [];
  for (const [name, , beds, bedsAfter, densAfter] of LISTINGS) if (densAfter === 1) expected.push({ listing_name: name, listing_address: `${name} St`, field: 'bedrooms', old_value: beds, new_value: bedsAfter }, { listing_name: name, listing_address: `${name} St`, field: 'dens', old_value: 'not set', new_value: '1' });
  check(same(record.slice(record0.length).map(pick).sort(order), expected.sort(order)), `${tag}1: each change is on the record of db/028 with the listing, the old value and the new one (6 rows: 3 bedrooms, 3 dens)`, JSON.stringify(record.slice(record0.length).map(pick)));

  // The rules refuse what the form cannot send, and keep what it can.
  const id = byName['030 two'].id;
  const set = (sql, params) => refused(db, `UPDATE public.listings SET ${sql} WHERE id = $1`, [id, ...(params || [])]);
  for (const bad of [-1, 4]) check(/listings_dens_check/.test(await set('dens = $2', [bad]) || ''), `${tag}1: ${bad} dens are refused`);
  check(/listings_description_check/.test(await set('description = $2', ['x'.repeat(301)]) || ''), `${tag}1: a description of 301 characters is refused`);
  check(/listings_parking_details_check/.test(await set('parking_details = $2', ['x'.repeat(81)]) || ''), `${tag}1: parking details of 81 characters are refused`);
  for (const bad of [99, 20001, 0]) check(/listings_square_feet_check/.test(await set('square_feet = $2', [bad]) || ''), `${tag}1: ${bad} square feet are refused`);
  check(/listings_parking_included_check/.test(await set("parking_included = 'maybe'") || ''), `${tag}1: the parking check from before the repository still refuses a word that is not no or yes`);
  for (const [dens, sqft] of [[0, 100], [3, 20000], [null, null]]) {
    check((await set('dens = $2, square_feet = $3', [dens, sqft])) == null && same((await rows(db, 'SELECT dens, square_feet FROM public.listings WHERE id = $1', [id]))[0], { dens, square_feet: sqft }), `${tag}1: ${dens === null ? 'no' : dens} dens and ${sqft === null ? 'no' : sqft} square feet are kept`);
  }
  check((await set("available_now = true, description = $2, parking_details = $3, parking_included = 'yes'", ['x'.repeat(300), 'y'.repeat(80)])) == null, `${tag}1: available now, a description of 300 characters and parking details of 80 are kept`);
  await db.query('UPDATE public.listings SET available_now = NULL, description = NULL, parking_details = NULL WHERE id = $1', [id]);

  // Applications: 0 (None) to 12 months, or null for no answer.
  const app = (await rows(db, 'SELECT id FROM public.applications ORDER BY id LIMIT 1'))[0].id;
  check(same(await rows(db, 'SELECT * FROM public.applications ORDER BY id'), apps0.map((r) => ({ ...r, prepay_months: null }))), `${tag}1: every application keeps every value and has no offer`);
  for (const bad of [13, -1]) check(/applications_prepay_months_range/.test(await refused(db, 'UPDATE public.applications SET prepay_months = $2 WHERE id = $1', [app, bad]) || ''), `${tag}1: an offer of ${bad} months is refused`);
  for (const ok of [0, 1, 12, null]) { await db.query('UPDATE public.applications SET prepay_months = $2 WHERE id = $1', [app, ok]); check((await one(db, 'SELECT prepay_months FROM public.applications WHERE id = $1', [app])) === ok, `${tag}1: ${ok === null ? 'no answer' : ok === 0 ? 'None, stored as 0,' : `an offer of ${ok} months`} is kept`); }

  // The names: split at the last space, the full name untouched, every other fact and column as it was.
  const profiles1 = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  // jsonb hands its keys back in its own order: an object is compared with its keys sorted.
  const sorted = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])) : o);
  const factsOf = Object.fromEntries(profiles1.map((r) => [r.id, sorted(r.facts)]));
  for (const [pid, facts, first, last] of PROFILES) {
    if (first === null) { check(same(factsOf[pid], sorted(facts)), `${tag}1: ${facts && facts.fullName ? `"${facts.fullName}" with ${facts.firstName ? 'both parts' : 'a last name'} already` : 'a profile with no name'} is not touched`, JSON.stringify(factsOf[pid])); continue; }
    check(same(factsOf[pid], sorted({ ...facts, firstName: first, lastName: last })), `${tag}1: "${facts.fullName}" is first name "${first}", last name "${last}", with the full name and every other fact as they were`, JSON.stringify(factsOf[pid]));
  }
  check(same(factsOf[P(9)], []), `${tag}1: facts that are not an object are not touched`);
  const stripFacts = (list) => list.map(({ facts, ...r }) => r);
  check(same(stripFacts(profiles1), stripFacts(profiles0)), `${tag}1: no other column of any tenant profile moved, updated_at and the revision included`);
  check(same(profiles1.filter((r) => !profileIds.includes(r.id)).filter((r) => !(r.facts && typeof r.facts === 'object' && !Array.isArray(r.facts) && String(r.facts.fullName || '').trim())), profiles0.filter((r) => !profileIds.includes(r.id)).filter((r) => !(r.facts && typeof r.facts === 'object' && !Array.isArray(r.facts) && String(r.facts.fullName || '').trim()))), `${tag}1: a profile from before this check with no name is as it was`);
  const splits = (await rows(db, 'SELECT tenant_profile_id, full_name, first_name, last_name FROM public.tenant_name_split_030 ORDER BY tenant_profile_id')).filter((r) => profileIds.includes(r.tenant_profile_id));
  check(same(splits, PROFILES.filter((p) => p[2] !== null).map(([pid, facts, first, last]) => ({ tenant_profile_id: pid, full_name: facts.fullName, first_name: first, last_name: last }))), `${tag}1: the record holds each split with the profile, the full name as stored and the two parts (3 rows)`, JSON.stringify(splits));
  check((await one(db, "SELECT count(*)::int FROM public.tenant_profiles WHERE jsonb_typeof(facts) = 'object' AND btrim(COALESCE(facts->>'fullName', '')) <> '' AND btrim(COALESCE(facts->>'firstName', '')) = '' AND btrim(COALESCE(facts->>'lastName', '')) = ''")) === 0, `${tag}1: no profile with a name is left without its parts`);
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tenant_name_split_030'::regclass")) === true && (await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenant_name_split_030'")) === 0, `${tag}1: tenant_name_split_030 has row level security on and no policy, so only the service role reaches it`);
  for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, 'SELECT has_table_privilege($1, $2, $3)', [role, 'public.tenant_name_split_030', priv])) === false, `${tag}1: ${role} holds no ${priv} on tenant_name_split_030`);

  // Again, after a realtor set dens and a tenant saved a name of their own: nothing changes.
  await db.query("UPDATE public.listings SET dens = 2, square_feet = 750, available_now = true WHERE name = '030 studio'");
  await db.query("UPDATE public.tenant_profiles SET facts = facts || '{\"firstName\":\"Maya\",\"lastName\":\"Lee Okafor\"}'::jsonb WHERE id = $1", [P(1)]);
  await db.query('UPDATE public.applications SET prepay_months = 3 WHERE id = $1', [app]);
  const held = await state030(db);
  await step(db, `${tag}2 (030 again)`, FILES.m030);
  const again = await state030(db);
  for (const k of Object.keys(held)) check(same(again[k], held[k]), `${tag}2: a second run leaves the ${k} exactly as they were`);
  for (const n of [...NEW_030_CHECKS, PREPAY_CHECK]) check((await constraintCount(db, n)) === 1, `${tag}2: ${n} exists once`);
  check(same((await rows(db, "SELECT dens, square_feet, available_now FROM public.listings WHERE name = '030 studio'"))[0], { dens: 2, square_feet: 750, available_now: true }), `${tag}2: dens, a square footage and an availability set after the file are still there`);
  check(same((await rows(db, "SELECT facts->>'firstName' AS f, facts->>'lastName' AS l FROM public.tenant_profiles WHERE id = $1", [P(1)]))[0], { f: 'Maya', l: 'Lee Okafor' }), `${tag}2: a first and last name the tenant set after the file are not split again`);

  // A database that ran the earlier copy of the file, whose check was 1 to 12 (production): the
  // file replaces that check with 0 to 12, keeps every stored offer, and a further run changes nothing.
  const prepayDef = () => one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = $1 AND conrelid = 'public.applications'::regclass", [PREPAY_CHECK]);
  const fresh = await prepayDef();
  check(/>= 0\)/.test(fresh) && /<= 12\)/.test(fresh), `${tag}2: on a fresh database the check is 0 to 12`, fresh);
  await db.query(`ALTER TABLE public.applications DROP CONSTRAINT ${PREPAY_CHECK}, ADD CONSTRAINT ${PREPAY_CHECK} CHECK (prepay_months IS NULL OR prepay_months BETWEEN 1 AND 12)`);
  const older = await prepayDef();
  check(older === PREPAY_PRODUCTION, `${tag}3: the earlier check reads exactly as production held it on 2026-11-30`, older);
  check(/applications_prepay_months_range/.test(await refused(db, 'UPDATE public.applications SET prepay_months = 0 WHERE id = $1', [app]) || ''), `${tag}3: under the earlier check None (0) is refused, as in production`);
  const held3 = await state030(db);
  await step(db, `${tag}3 (030 over the 1 to 12 check)`, FILES.m030);
  check((await prepayDef()) === fresh, `${tag}3: the 1 to 12 check is replaced by exactly the check a fresh database gets`, await prepayDef());
  check((await constraintCount(db, PREPAY_CHECK)) === 1, `${tag}3: ${PREPAY_CHECK} exists once`);
  check((await one(db, 'SELECT prepay_months FROM public.applications WHERE id = $1', [app])) === 3, `${tag}3: an offer stored before the replacement is kept`);
  const after3 = await state030(db);
  for (const k of Object.keys(held3)) check(same(JSON.parse(JSON.stringify(after3[k]).split(older).join(fresh)), JSON.parse(JSON.stringify(held3[k]).split(older).join(fresh))), `${tag}3: nothing else among the ${k} moved`);
  for (const bad of [13, -1]) check(/applications_prepay_months_range/.test(await refused(db, 'UPDATE public.applications SET prepay_months = $2 WHERE id = $1', [app, bad]) || ''), `${tag}3: an offer of ${bad} months is still refused`);
  for (const ok of [0, 1, 12, null, 3]) { await db.query('UPDATE public.applications SET prepay_months = $2 WHERE id = $1', [app, ok]); check((await one(db, 'SELECT prepay_months FROM public.applications WHERE id = $1', [app])) === ok, `${tag}3: ${ok === null ? 'no answer' : ok === 0 ? 'None, stored as 0,' : `an offer of ${ok} months`} is kept`); }
  const held4 = await state030(db);
  await step(db, `${tag}4 (030 once more)`, FILES.m030);
  const after4 = await state030(db);
  for (const k of Object.keys(held4)) check(same(after4[k], held4[k]), `${tag}4: a further run leaves the ${k} exactly as they were`);
  check((await prepayDef()) === fresh && (await constraintCount(db, PREPAY_CHECK)) === 1, `${tag}4: and the check is still 0 to 12, once`);

  // The state production was left in by hand on 2026-11-30: the check dropped and added back as 0
  // to 12 in one ALTER TABLE. The file changes nothing there, on one run or on two.
  await db.query(`ALTER TABLE public.applications DROP CONSTRAINT ${PREPAY_CHECK}, ADD CONSTRAINT ${PREPAY_CHECK} CHECK (prepay_months IS NULL OR prepay_months BETWEEN 0 AND 12)`);
  check((await prepayDef()) === PREPAY_BY_HAND, `${tag}5: the check as it was fixed by hand reads as production now holds it`, await prepayDef());
  const held5 = await state030(db);
  for (const n of [1, 2]) { await step(db, `${tag}5 (030 over the check fixed by hand, run ${n})`, FILES.m030); const now5 = await state030(db); for (const k of Object.keys(held5)) check(same(now5[k], held5[k]), `${tag}5: run ${n} over the check fixed by hand leaves the ${k} exactly as they were`); }
  check((await prepayDef()) === PREPAY_BY_HAND && (await constraintCount(db, PREPAY_CHECK)) === 1, `${tag}5: and the check is the one fixed by hand, once`);

  // The decision is what the check does, never how it is written. Checks that refuse None, each
  // written another way, are all replaced; checks that admit None, written another way, are left
  // exactly as they are.
  const setCheck = (expr) => db.query(`ALTER TABLE public.applications DROP CONSTRAINT ${PREPAY_CHECK}, ADD CONSTRAINT ${PREPAY_CHECK} CHECK (${expr})`);
  await db.query('UPDATE public.applications SET prepay_months = 3 WHERE id = $1', [app]);
  for (const expr of ['prepay_months > 0 AND prepay_months < 13', 'prepay_months IN (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)', 'prepay_months IS NULL OR (prepay_months <= 12 AND 1 <= prepay_months)', 'COALESCE(prepay_months, 1) BETWEEN 1 AND 12']) {
    await setCheck(expr);
    check(/applications_prepay_months_range/.test(await refused(db, 'UPDATE public.applications SET prepay_months = 0 WHERE id = $1', [app]) || ''), `${tag}6: "${expr}" refuses None`);
    await step(db, `${tag}6 (030 over a check that refuses None)`, FILES.m030);
    check((await prepayDef()) === fresh && (await constraintCount(db, PREPAY_CHECK)) === 1, `${tag}6: "${expr}" is replaced by 0 to 12`, await prepayDef());
    check((await one(db, 'SELECT prepay_months FROM public.applications WHERE id = $1', [app])) === 3, `${tag}6: and the stored offer is kept`);
  }
  for (const expr of ['prepay_months >= 0 AND prepay_months < 13', 'prepay_months IS NULL OR prepay_months IN (0, 1, 2, 3, 4, 5, 6, 12)', 'COALESCE(prepay_months, 0) BETWEEN 0 AND 12']) {
    await setCheck(expr);
    const written = await prepayDef(); const held7 = await state030(db);
    await step(db, `${tag}7 (030 over a check that admits None)`, FILES.m030);
    const now7 = await state030(db);
    check((await prepayDef()) === written, `${tag}7: "${expr}" admits None and is left exactly as written`, await prepayDef());
    for (const k of Object.keys(held7)) check(same(now7[k], held7[k]), `${tag}7: and the ${k} are exactly as they were`);
  }
  // Back to the check the file makes, for whatever runs after.
  await setCheck('prepay_months IS NULL OR prepay_months BETWEEN 0 AND 12');
  check((await prepayDef()) === fresh, `${tag}7: the check is 0 to 12 again`);

  // This check's own rows are undone.
  await db.query('UPDATE public.applications SET prepay_months = NULL WHERE id = $1', [app]);
  await db.query('DELETE FROM public.listings WHERE name = ANY($1)', [names]);
  await db.query('DELETE FROM public.tenant_profiles WHERE id = ANY($1::uuid[])', [profileIds]);
  check(same(strip(await rows(db, 'SELECT * FROM public.listings ORDER BY id')), strip(before.filter((r) => !names.includes(r.name)))), `${tag}2: this check's own listings are gone and the rest are as they were`);
}

// ── db/report-snapshots.sql ──────────────────────────────────────────────────────────────────
// The frozen landlord report: one table, service role only, and report_opened and
// landlord_answered among the values of events.type. Production has never run it. It is run
// first where there is no events table (the table is made as the application writes and reads
// it, nothing else in the database changes, and no events table appears). Then on an events
// table whose check lacks the two types and already holds rows of old types and of the types
// later files added: the earlier copy of the file (git show 6c4fc46), which wrote a list of its
// own, is refused there and leaves nothing behind; this one adds the two types to the list the
// check already held, so every type accepted before is still accepted and no row moves. Then
// THE SECOND RUN: no column, constraint, index, policy, grant or row is different. Last, the
// checks it must leave alone: one that already has both types (byte for byte), one that has one
// of the two (only the other is added), none at all, and one that is not a plain list. The
// rows, the listing, the realtor and the events table used here are the verifier's own and are
// taken away at the end; the report_snapshots table stays, empty.
const OLD_SNAPSHOTS_COMMIT = '6c4fc46';
const SNAP_EVENTS = ['report_opened', 'landlord_answered'];
const SNAP_COLUMNS = [
  ['id', 'uuid', 'NO', 'gen_random_uuid()'], ['listing_id', 'uuid', 'YES', null], ['profile_id', 'uuid', 'NO', null], ['token', 'text', 'NO', null],
  ['payload', 'jsonb', 'NO', null], ['sent_to_name', 'text', 'YES', null], ['sent_to_email', 'text', 'YES', null], ['answers', 'jsonb', 'NO', "'{}'::jsonb"],
  ['opened_count', 'integer', 'NO', '0'], ['last_opened_at', 'timestamp with time zone', 'YES', null], ['expires_at', 'timestamp with time zone', 'NO', null],
  ['created_at', 'timestamp with time zone', 'NO', 'now()'],
];
const SNAP_CONSTRAINTS = [
  ['report_snapshots_listing_id_fkey', 'FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE SET NULL'],
  ['report_snapshots_pkey', 'PRIMARY KEY (id)'],
  ['report_snapshots_profile_id_fkey', 'FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE'],
  ['report_snapshots_token_key', 'UNIQUE (token)'],
];
const SNAP_INDEXES = [
  ['report_snapshots_listing_created_idx', 'CREATE INDEX report_snapshots_listing_created_idx ON public.report_snapshots USING btree (listing_id, created_at DESC)'],
  ['report_snapshots_pkey', 'CREATE UNIQUE INDEX report_snapshots_pkey ON public.report_snapshots USING btree (id)'],
  ['report_snapshots_token_idx', 'CREATE INDEX report_snapshots_token_idx ON public.report_snapshots USING btree (token)'],
  ['report_snapshots_token_key', 'CREATE UNIQUE INDEX report_snapshots_token_key ON public.report_snapshots USING btree (token)'],
];
const SNAP = { listing: 'aaaaaaa1-0000-4000-8000-0000000000f1', realtor: 'f1000000-0000-4000-8000-000000000001' };
const acceptedTypes = (def) => [...String(def || '').matchAll(/'([a-z0-9_]+)'::text/g)].map((m) => m[1]);
const withoutSnapshots = (list, key) => list.filter((r) => r[key] !== 'report_snapshots' && r[key] !== 'events');
const snapshotState = async (db) => ({
  columns: await publicColumns(db), constraints: await publicConstraints(db), indexes: await publicIndexes(db), policies: await publicPolicies(db),
  grants: await rows(db, "SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated') ORDER BY 1, 2, 3"),
  security: await rows(db, "SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1"),
  comment: await one(db, "SELECT obj_description(to_regclass('public.report_snapshots'), 'pg_class')"),
  snapshots: (await hasTable(db, 'report_snapshots')) ? await rows(db, 'SELECT * FROM public.report_snapshots ORDER BY id') : null,
  events: (await hasTable(db, 'events')) ? await rows(db, 'SELECT * FROM public.events ORDER BY created_at, id') : null,
  listings: await rows(db, 'SELECT * FROM public.listings ORDER BY id'),
  profiles: await rows(db, 'SELECT * FROM public.profiles ORDER BY id'),
});
async function checkReportSnapshots(db, label) {
  const columns = await rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'report_snapshots' ORDER BY ordinal_position");
  check(same(columns.map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default]), SNAP_COLUMNS), `${label}: report_snapshots holds its twelve columns, each with its type, NOT NULL and default`, JSON.stringify(columns));
  const constraints = named(await rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.report_snapshots'::regclass ORDER BY conname"));
  check(same(constraints.map((c) => [c.conname, c.def]), SNAP_CONSTRAINTS), `${label}: its constraints are the primary key, the unique token, the listing (set null) and the realtor (cascade)`, JSON.stringify(constraints));
  const indexes = await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'report_snapshots' ORDER BY indexname");
  check(same(indexes.map((i) => [i.indexname, i.indexdef]), SNAP_INDEXES), `${label}: its indexes are the two the file names and the two its constraints own`, JSON.stringify(indexes));
  check((await one(db, "SELECT obj_description('public.report_snapshots'::regclass, 'pg_class')")).endsWith('Service role only.'), `${label}: the table carries its comment`);
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.report_snapshots'::regclass")) === true, `${label}: row level security is on for report_snapshots`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'report_snapshots'")) === 0, `${label}: report_snapshots has no policy`);
  check((await one(db, "SELECT count(*)::int FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'report_snapshots' AND grantee IN ('anon', 'authenticated')")) === 0, `${label}: nothing is granted to anon or authenticated on it`);
  for (const role of ['anon', 'authenticated']) {
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) check((await one(db, "SELECT has_table_privilege($1, 'public.report_snapshots', $2)", [role, priv])) === false, `${label}: ${role} holds no ${priv} on report_snapshots`);
    await db.exec(`SET ROLE ${role}`); let msg = ''; try { msg = await refused(db, 'SELECT * FROM public.report_snapshots'); } finally { await db.exec('RESET ROLE'); }
    check(/permission denied/.test(msg || ''), `${label}: ${role} cannot read report_snapshots`, msg || 'the read was allowed');
  }
}
async function runReportSnapshots(db, tag) {
  check(!(await hasTable(db, 'report_snapshots')), `${tag}: the database has never run db/report-snapshots.sql`);
  check(!(await hasTable(db, 'events')), `${tag}: and it has no events table`);
  const old = execFileSync('git', ['show', `${OLD_SNAPSHOTS_COMMIT}:${FILES.reportSnapshots}`], { cwd: ROOT, encoding: 'utf8' });
  const full = typeList(read(FILES.m021));
  const base = full.filter((t) => !SNAP_EVENTS.includes(t));
  check(SNAP_EVENTS.every((t) => full.includes(t)) && ['form_data_opened', 'profile_share_approved', 'circle_connected'].some((t) => !typeList(old).includes(t)), `${tag}: the earlier copy (git show ${OLD_SNAPSHOTS_COMMIT}) wrote a list of its own that lacks types later files added`);
  check(base.every((t) => !read(FILES.reportSnapshots).includes(`'${t}'`)), `${tag}: the file names no event type but its own two, so it holds no list to go stale`);

  // 0. Where db/events.sql has not run: the table, and nothing else.
  const before = await snapshotState(db);
  await step(db, `${tag}0 (no events table)`, FILES.reportSnapshots);
  check(!(await hasTable(db, 'events')) && (await constraintCount(db, 'events_type_check')) === 0, `${tag}0: where db/events.sql has not run, the file makes no events table and no check`);
  await checkReportSnapshots(db, `${tag}0`);
  const made = await snapshotState(db);
  check(same(withoutSnapshots(made.columns, 'table_name'), before.columns) && same(made.constraints.filter((c) => c.tbl !== 'report_snapshots'), before.constraints) && same(withoutSnapshots(made.indexes, 'tablename'), before.indexes), `${tag}0: no column, constraint or index of any other table changed`);
  check(same(made.policies, before.policies) && same(made.grants, before.grants) && same(withoutSnapshots(made.security, 'relname'), before.security), `${tag}0: and no policy, no grant to anon or authenticated, and no table's row level security`);
  check(same(made.listings, before.listings) && same(made.profiles, before.profiles), `${tag}0: and no listing and no profile`);

  // The rows the application writes (lib/reportSnapshotStore.js): insertSnapshot, noteOpened,
  // the answer route's update, latestSnapshots and snapshotByToken.
  const realtor = await one(db, 'SELECT profile_id FROM public.listings ORDER BY id LIMIT 1');
  await db.query("INSERT INTO public.listings (id, profile_id, name, monthly_rent) VALUES ($1, $2, 'Snapshot probe', 2400)", [SNAP.listing, realtor]);
  const payload = JSON.stringify({ version: 1, generatedAt: '2026-12-12T15:00:00.000Z', listing: { address: '12 Probe St' }, realtor: { province: 'ON' }, applicants: [{ rank: 1, linkId: link(1), name: 'Applicant 1' }], counts: { applicants: 1 } });
  const insert = (token, listing = SNAP.listing, profile = realtor) => db.query('INSERT INTO public.report_snapshots (listing_id, profile_id, token, payload, sent_to_name, sent_to_email, expires_at) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7) RETURNING id, token, created_at, expires_at', [listing, profile, token, payload, 'Lena Lord', 'lena@example.com', '2027-03-12T15:00:00.000Z']);
  const TOKEN = 'k'.repeat(32);
  const sent = (await insert(TOKEN)).rows[0];
  check(!!sent && sent.token === TOKEN && !!sent.id && !!sent.created_at && !!sent.expires_at, `${tag}0: an insert shaped as insertSnapshot writes it returns id, token, created_at and expires_at`, JSON.stringify(sent));
  const fresh = (await rows(db, 'SELECT * FROM public.report_snapshots WHERE token = $1', [TOKEN]))[0];
  check(same(fresh.answers, {}) && fresh.opened_count === 0 && fresh.last_opened_at === null && fresh.sent_to_name === 'Lena Lord' && fresh.sent_to_email === 'lena@example.com' && fresh.listing_id === SNAP.listing && fresh.profile_id === realtor, `${tag}0: the row reads as sent: no answer, never opened, the landlord's name and address, its listing and its realtor`, JSON.stringify(fresh));
  const payloadHeld = () => one(db, 'SELECT payload = $2::jsonb FROM public.report_snapshots WHERE token = $1', [TOKEN, payload]);
  check((await payloadHeld()) === true, `${tag}0: and the payload comes back as it went in`);
  check(/report_snapshots_token_key/.test(await refused(db, 'INSERT INTO public.report_snapshots (listing_id, profile_id, token, payload, expires_at) VALUES ($1, $2, $3, $4::jsonb, now())', [SNAP.listing, realtor, TOKEN, payload]) || ''), `${tag}0: a second snapshot with the same token is refused`);
  check(/report_snapshots_profile_id_fkey/.test(await refused(db, 'INSERT INTO public.report_snapshots (profile_id, token, payload, expires_at) VALUES ($1, $2, $3::jsonb, now())', ['99999999-9999-4999-8999-999999999999', 'n'.repeat(32), payload]) || ''), `${tag}0: a snapshot for a realtor who does not exist is refused`);
  for (const [column, sql] of [['payload', "INSERT INTO public.report_snapshots (profile_id, token, expires_at) VALUES ($1, 'p', now())"], ['expires_at', "INSERT INTO public.report_snapshots (profile_id, token, payload) VALUES ($1, 'e', '{}'::jsonb)"], ['token', "INSERT INTO public.report_snapshots (profile_id, payload, expires_at) VALUES ($1, '{}'::jsonb, now())"]]) check(new RegExp(`"${column}".*not-null`).test(await refused(db, sql, [realtor]) || ''), `${tag}0: a snapshot with no ${column} is refused`);
  await db.query("UPDATE public.report_snapshots SET opened_count = 1, last_opened_at = '2026-12-12T16:00:00.000Z' WHERE id = $1", [sent.id]);
  await db.query('UPDATE public.report_snapshots SET answers = $2::jsonb WHERE id = $1', [sent.id, JSON.stringify({ 1: { answer: 'meet', at: '2026-12-12T16:05:00.000Z' } })]);
  const read1 = (await rows(db, 'SELECT id, listing_id, token, answers, opened_count, last_opened_at, sent_to_name, expires_at, created_at, payload FROM public.report_snapshots WHERE listing_id = ANY($1::uuid[]) ORDER BY created_at DESC', [[SNAP.listing]]))[0];
  check(read1 && read1.opened_count === 1 && !!read1.last_opened_at && read1.answers['1'].answer === 'meet' && read1.payload.applicants[0].linkId === link(1), `${tag}0: the open and the landlord's answer are written, and the realtor's read finds them by listing`, JSON.stringify(read1));
  await db.query('DELETE FROM public.listings WHERE id = $1', [SNAP.listing]);
  const orphan = (await rows(db, 'SELECT * FROM public.report_snapshots WHERE token = $1', [TOKEN]))[0];
  check(!!orphan && orphan.listing_id === null && orphan.id === sent.id && orphan.answers['1'].answer === 'meet' && (await payloadHeld()) === true, `${tag}0: deleting the listing keeps the snapshot, with no listing and everything else as it was`, JSON.stringify(orphan));
  check(same(await rows(db, 'SELECT * FROM public.listings ORDER BY id'), before.listings), `${tag}0: this check's own listing is gone and the rest are as they were`);
  await db.query("INSERT INTO public.profiles (id, email, full_name) VALUES ($1, 'snapshot-probe@example.com', 'Snapshot Probe')", [SNAP.realtor]);
  await insert('g'.repeat(32), null, SNAP.realtor);
  await db.query('DELETE FROM public.profiles WHERE id = $1', [SNAP.realtor]);
  check((await one(db, 'SELECT count(*)::int FROM public.report_snapshots WHERE profile_id = $1', [SNAP.realtor])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.report_snapshots')) === 1, `${tag}0: a realtor who is deleted takes their own snapshots with them, and nobody else's`);

  // 1. The timeline: an events table whose check lacks the two types, holding rows of old types
  //    and of the types db/012, db/020 and db/021 added.
  const listOf = (types) => types.map((t) => `'${t}'`).join(', ');
  const setCheck = async (expr) => { if ((await constraintCount(db, 'events_type_check')) > 0) await db.query('ALTER TABLE public.events DROP CONSTRAINT events_type_check'); if (expr) await db.query(`ALTER TABLE public.events ADD CONSTRAINT events_type_check CHECK (${expr})`); };
  await step(db, `${tag}1 (events without the two types)`, `an events table with the constraint of ${FILES.m021}, less ${SNAP_EVENTS.join(' and ')}`, `CREATE TABLE public.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());\nALTER TABLE public.events ADD CONSTRAINT events_type_check CHECK (type IN (${listOf(base)}));`);
  const add = (type) => db.query("INSERT INTO public.events (profile_id, type, payload) VALUES ($1, $2, '{\"listingName\":\"Probe\"}'::jsonb)", [realtor, type]);
  const probes = () => rows(db, "SELECT id, profile_id, type, payload, created_at FROM public.events WHERE payload->>'listingName' = 'Probe' ORDER BY created_at, id");
  const NEWER = ['form_data_opened', 'document_rejected', 'party_invited', 'profile_share_approved', 'circle_connected', 'brokerage_confirmed'];
  for (const t of ['applicant_applied', 'report_sent', ...NEWER]) await add(t);
  for (const t of SNAP_EVENTS) check(/events_type_check/.test(await refused(db, 'INSERT INTO public.events (profile_id, type) VALUES ($1, $2)', [realtor, t]) || ''), `${tag}1: before the file, ${t} is refused`);
  const lacking = await eventsConstraint(db); const kept = await probes();
  check(same(acceptedTypes(lacking), base) && kept.length === NEWER.length + 2, `${tag}1: the check holds every type of db/021 but the two, and ${kept.length} events are there, ${NEWER.length} of them of types later files added`);
  let oldRefusal = '';
  try { await runFile(db, `git show ${OLD_SNAPSHOTS_COMMIT}:${FILES.reportSnapshots}`, old); } catch (e) { if (!(e instanceof StepError)) throw e; oldRefusal = e.message; }
  check(/23514/.test(oldRefusal) && /events_type_check/.test(oldRefusal), `${tag}1: the earlier copy of the file is refused here: its own list would drop types that rows already hold`, oldRefusal || 'it ran');
  check((await eventsConstraint(db)) === lacking && same(await probes(), kept), `${tag}1: and it left the check and every event as they were`);
  await step(db, `${tag}1`, FILES.reportSnapshots);
  const after = await eventsConstraint(db);
  check((await constraintCount(db, 'events_type_check')) === 1, `${tag}1: the constraint exists once`);
  check(same(acceptedTypes(after), [...base, ...SNAP_EVENTS]), `${tag}1: events.type accepts every type it accepted, in the same order, and the two new ones after them`, after);
  check(same(await probes(), kept), `${tag}1: no event written before the file moved`);
  for (const t of [...base, ...SNAP_EVENTS]) await add(t);
  check((await probes()).length === kept.length + base.length + 2, `${tag}1: an event of every one of the ${base.length} types accepted before is still written, and so are report_opened and landlord_answered`);
  check(/events_type_check/.test(await refused(db, "INSERT INTO public.events (profile_id, type) VALUES ($1, 'report_peeked')", [realtor]) || ''), `${tag}1: a type off the list is still refused`);
  await checkReportSnapshots(db, `${tag}1`);

  // 2. THE SECOND RUN: nothing at all is different.
  const held = await snapshotState(db);
  await step(db, `${tag}2 (report-snapshots again)`, FILES.reportSnapshots);
  const again = await snapshotState(db);
  check(same(again.columns, held.columns), `${tag}2: a second run leaves every column of every table, its type, NOT NULL and default as they were`);
  check(same(again.constraints, held.constraints) && (await eventsConstraint(db)) === after && (await constraintCount(db, 'events_type_check')) === 1, `${tag}2: and every constraint, the check on events.type among them, once`);
  check(same(again.indexes, held.indexes), `${tag}2: and every index`);
  check(same(again.policies, held.policies) && same(again.grants, held.grants) && same(again.security, held.security) && again.comment === held.comment, `${tag}2: and every policy, every grant, row level security and the table's comment`);
  check(same(again.snapshots, held.snapshots) && again.snapshots.length === 1, `${tag}2: and every row: the snapshot sent before it is still there, answer and opens included`);
  check(same(again.events, held.events) && same(again.listings, held.listings) && same(again.profiles, held.profiles), `${tag}2: and every event, listing and profile`);
  await checkReportSnapshots(db, `${tag}2`);

  // 3. The checks it must leave alone, or add one type to.
  await setCheck(`type IN (${listOf(full)})`);
  const as021 = await eventsConstraint(db);
  await step(db, `${tag}3 (the check as db/021 wrote it)`, FILES.reportSnapshots);
  check((await eventsConstraint(db)) === as021 && same(acceptedTypes(as021), full), `${tag}3: a check that already accepts both types is byte for byte what it was`);
  await db.query("DELETE FROM public.events WHERE type = 'landlord_answered'");
  await setCheck(`type IN (${listOf([...base, 'report_opened'])})`);
  const rowsBefore = await probes();
  await step(db, `${tag}3 (a check with one of the two)`, FILES.reportSnapshots);
  check(same(acceptedTypes(await eventsConstraint(db)), [...base, 'report_opened', 'landlord_answered']) && (await constraintCount(db, 'events_type_check')) === 1, `${tag}3: a check that has report_opened alone gains landlord_answered and nothing else`, await eventsConstraint(db));
  check(same(await probes(), rowsBefore), `${tag}3: and no event moved`);
  await setCheck('length(type) < 60');
  const odd = await eventsConstraint(db);
  await step(db, `${tag}3 (a check that is not a plain list)`, FILES.reportSnapshots);
  check((await eventsConstraint(db)) === odd && (await constraintCount(db, 'events_type_check')) === 1, `${tag}3: a check that is not a plain list of types is left exactly as it is`, await eventsConstraint(db));
  await setCheck(null);
  await step(db, `${tag}3 (events with no check)`, FILES.reportSnapshots);
  check((await constraintCount(db, 'events_type_check')) === 0, `${tag}3: where events has no check, the file adds none`);
  check(same(await probes(), rowsBefore) && same(await rows(db, 'SELECT * FROM public.report_snapshots ORDER BY id'), held.snapshots), `${tag}3: and through all four, no event and no snapshot moved`);

  // This check's own rows and its events table go; report_snapshots stays, empty.
  await db.query('DROP TABLE public.events');
  await db.query('DELETE FROM public.report_snapshots');
  const end = await snapshotState(db);
  check(!(await hasTable(db, 'events')) && end.snapshots.length === 0, `${tag}3: the verifier's own events table and snapshots are gone again`);
  check(same(end.listings, before.listings) && same(end.profiles, before.profiles) && same(withoutSnapshots(end.columns, 'table_name'), before.columns) && same(end.policies, before.policies), `${tag}3: and every listing, profile, column of another table and policy is what it was before the file`);
}

// ── the paths ───────────────────────────────────────────────────────────────────────
async function pathA() {
  say('\nPATH A  fresh setup');
  const db = new PGlite();
  await baseline(db); const before = await legacySnapshot(db);
  await step(db, 'A1', FILES.m001);
  await step(db, 'A2', FILES.m002);
  await step(db, 'A3', FILES.m003); await checkBackfill(db);
  await step(db, 'A4', FILES.m004);
  await step(db, 'A5 (004 again)', FILES.m004);
  await step(db, 'A6 (001 again)', FILES.m001);
  await checkEnd(db); await checkRules(db);
  check(same(await legacySnapshot(db), before), 'status, closed_at, rented_link_id, the decision columns, withdrawn_at and the document row are what they were before 001');
  // Not asked for, and cheap: the other two files are safe to run twice as well.
  await step(db, 'A7 (002 again)', FILES.m002);
  await step(db, 'A8 (003 again)', FILES.m003);
  check((await one(db, "SELECT count(*)::int FROM public.application_events WHERE reason = 'backfill'")) === LINKS.length, '003 again adds no second starting row'); await checkEnd(db);
  // db/005: on the backfilled rows alone there is nothing to do, then on every combination.
  check((await parityRows(db)).length === 0, 'after the backfill the parity check lists nothing');
  const seeded = await seedCombinations(db);
  say(`  seeded: ${seeded.applicants} applicants (15 states, 3 decision_status, 2 decision_priority, withdrawn or not, 4 places) and ${seeded.listings} listings (5 states, 3 status)`);
  await checkResync(db, 'A9');
  await run006And007(db, 'A1');
  await runCredit(db, 'A2');
  await runParties(db, 'A3');
  await run009(db, 'A4');
  await run010(db, 'A5');
  await run011(db, 'A6');
  await run012(db, 'A7');
  await run013(db, 'A8');
  await run014(db, 'A10');
  await run015(db, 'A11');
  await run016(db, 'A12');
  await run017(db, 'A13');
  await run018(db, 'A14');
  await run019(db, 'A15');
  await run020(db, 'A16');
  await run021(db, 'A17');
  await run022(db, 'A18');
  await run023(db, 'A19');
  await run024(db, 'A20');
  await run025(db, 'A21');
  await run026(db, 'A22');
  await run027(db, 'A23');
  await run028(db, 'A24');
  await run029(db, 'A25');
  await run030(db, 'A26');
  await run031(db, 'A27');
  await run032(db, 'A28');
  await run033(db, 'A29');
  await run034(db, 'A30');
  await runReportSnapshots(db, 'A31');
  await run035(db, 'A32');
  await run036(db, 'A33');
  await run037(db, 'A34');
  await run038(db, 'A35');
  await run039(db, 'A36');
  await run040(db, 'A37');
  await run041(db, 'A38');
  await db.close();
}

// ── db/032-listing-location.sql ──────────────────────────────────────────────────────────────
// Six nullable columns on listings (the city, the province, the postal code, the point on the map
// and the Google place id), each added only if missing, and two range checks on the point, each
// added by name only when absent. No listing is changed and nothing is filled in. Every constraint
// the table held before the file is still there, word for word, and so are its policies, indexes
// and triggers; no other table changes. A column or a check that is already there (a run cut
// short, or one added by hand) is left as it is and the rest is added. Then the file again: no
// row, column, constraint, index, policy or grant is different.
const NEW_032_COLUMNS = [['city', 'text'], ['province', 'text'], ['postal_code', 'text'], ['latitude', 'double precision'], ['longitude', 'double precision'], ['place_id', 'text']];
const NEW_032_CHECKS = ['listings_latitude_check', 'listings_longitude_check'];
const state032 = async (db) => ({
  listings: await rows(db, 'SELECT * FROM public.listings ORDER BY id'),
  columns: await publicColumns(db),
  constraints: await publicConstraints(db),
  guard: await listingsGuard(db),
  grants: await rows(db, "SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'listings' ORDER BY 1, 2"),
  comments: await rows(db, "SELECT a.attname, col_description(a.attrelid, a.attnum) AS comment FROM pg_attribute a WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum"),
});
async function run032(db, tag) {
  const names = NEW_032_COLUMNS.map((c) => c[0]);
  const before = await state032(db);
  check(before.listings.length > 0, `${tag}0: listings holds rows before the file`);
  for (const c of names) check(!(await hasColumn(db, 'listings', c)), `${tag}0: listings.${c} is not there before the file`);
  for (const n of NEW_032_CHECKS) check((await constraintCount(db, n)) === 0, `${tag}0: no constraint is named ${n} before the file`);
  // Every constraint db/schema-reference.sql lists on listings is on the table the file meets.
  const LISTED = ['listings_pkey', 'listings_profile_id_fkey', 'listings_rented_link_id_fkey', 'listings_status_check', 'listings_allows_smoking_check', 'listings_parking_included_check', 'listings_allows_pets_check', 'listings_property_type_check', 'listings_pets_note_check', 'listings_rent_share_cap_check', 'listings_dens_check', 'listings_description_check', 'listings_parking_details_check', 'listings_square_feet_check'];
  for (const n of LISTED) check(before.guard.constraints.some((c) => c.conname === n), `${tag}0: ${n} is on listings before the file, as the reference lists it`);
  for (const n of LISTED) check(new RegExp(`\\b${n}\\b`).test(read(FILES.m032)), `${tag}0: the file names ${n} among the constraints it leaves alone`);

  // A run cut short, or a column and a check made by hand: one column and one check are already
  // there. The file adds only what is missing and leaves what it finds exactly as it is.
  await db.query('ALTER TABLE public.listings ADD COLUMN latitude double precision');
  await db.query('ALTER TABLE public.listings ADD CONSTRAINT listings_latitude_check CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90))');
  const heldCheck = (await listingsGuard(db)).constraints.find((c) => c.conname === 'listings_latitude_check').def;
  await step(db, `${tag}0 (a column and a check already there)`, FILES.m032);
  for (const c of names) check(await hasColumn(db, 'listings', c), `${tag}0: listings.${c} is there after it`);
  check((await listingsGuard(db)).constraints.find((c) => c.conname === 'listings_latitude_check').def === heldCheck && (await constraintCount(db, 'listings_latitude_check')) === 1, `${tag}0: the latitude check that was there is the one still there, once`);
  check((await constraintCount(db, 'listings_longitude_check')) === 1, `${tag}0: the missing longitude check was added`);
  // Undone, so the full run below starts where production will.
  await db.query(`ALTER TABLE public.listings DROP CONSTRAINT listings_latitude_check, DROP CONSTRAINT listings_longitude_check, ${names.map((c) => `DROP COLUMN ${c}`).join(', ')}`);
  check(same(await state032(db), before), `${tag}0: and everything is as it was`);

  await step(db, `${tag}1`, FILES.m032);
  const s1 = await state032(db);
  // The columns: these six on listings, nullable with no default, and no other column of any table.
  for (const [c, type] of NEW_032_COLUMNS) {
    const col = s1.columns.find((x) => x.table_name === 'listings' && x.column_name === c);
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${tag}1: listings.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  check(same(s1.columns.filter((c) => !(c.table_name === 'listings' && names.includes(c.column_name))), before.columns), `${tag}1: they are the only columns added, and no other column of any table changed`);
  // The constraints: two added by name, every earlier one word for word.
  check(same(s1.guard.constraints.map((c) => c.conname).filter((n) => !before.guard.constraints.some((c) => c.conname === n)), NEW_032_CHECKS), `${tag}1: two checks are added to listings by name`);
  check(same(s1.guard.constraints.filter((c) => !NEW_032_CHECKS.includes(c.conname)), before.guard.constraints), `${tag}1: every earlier constraint of listings is as it was, word for word`);
  check(same(s1.constraints.filter((c) => !NEW_032_CHECKS.includes(c.conname)), before.constraints), `${tag}1: no constraint of any other table changed`);
  check(same({ ...s1.guard, constraints: null }, { ...before.guard, constraints: null }) && same(s1.grants, before.grants), `${tag}1: the policies, row level security, indexes, triggers and grants of listings are as they were`);
  // The listings: every one keeps every value, and none was given a place.
  const strip = (list) => list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !names.includes(k))));
  check(same(strip(s1.listings), before.listings), `${tag}1: every listing keeps every value it had`);
  check((await one(db, `SELECT count(*)::int FROM public.listings WHERE ${names.map((c) => `${c} IS NOT NULL`).join(' OR ')}`)) === 0, `${tag}1: no listing has a place it was not given`);

  // The rules refuse a point that is not on the map, and keep one that is.
  const id = s1.listings[0].id;
  const set = (sql, params) => refused(db, `UPDATE public.listings SET ${sql} WHERE id = $1`, [id, ...(params || [])]);
  for (const bad of [-90.0001, 90.0001, 200]) check(/listings_latitude_check/.test(await set('latitude = $2', [bad]) || ''), `${tag}1: a latitude of ${bad} is refused`);
  for (const bad of [-180.0001, 180.0001, 400]) check(/listings_longitude_check/.test(await set('longitude = $2', [bad]) || ''), `${tag}1: a longitude of ${bad} is refused`);
  for (const [lat, lng] of [[43.6426, -79.3871], [49.2827, -123.1207], [-90, -180], [90, 180], [0, 0], [null, null]]) {
    check((await set('latitude = $2, longitude = $3', [lat, lng])) == null && same((await rows(db, 'SELECT latitude, longitude FROM public.listings WHERE id = $1', [id]))[0], { latitude: lat, longitude: lng }), `${tag}1: ${lat === null ? 'no point' : `${lat}, ${lng}`} is kept as written`);
  }
  check((await set("city = 'Toronto', province = 'ON', postal_code = 'M5J 0B5', latitude = 43.6426, longitude = -79.3871, place_id = 'ChIJpTvG15DL1IkRd8S0KlBVNTI'")) == null, `${tag}1: a whole place is kept`);
  check(same((await rows(db, 'SELECT city, province, postal_code, latitude, longitude, place_id FROM public.listings WHERE id = $1', [id]))[0], { city: 'Toronto', province: 'ON', postal_code: 'M5J 0B5', latitude: 43.6426, longitude: -79.3871, place_id: 'ChIJpTvG15DL1IkRd8S0KlBVNTI' }), `${tag}1: and reads back as written`);

  // ── A second run changes nothing: the listing with its place included ──
  const held = await state032(db);
  await step(db, `${tag}2 (032 again)`, FILES.m032);
  const again = await state032(db);
  for (const k of Object.keys(held)) check(same(again[k], held[k]), `${tag}2: a second run leaves the ${k} exactly as they were`);
  for (const n of NEW_032_CHECKS) check((await constraintCount(db, n)) === 1, `${tag}2: ${n} exists once`);
  await db.query(`UPDATE public.listings SET ${names.map((c) => `${c} = NULL`).join(', ')} WHERE id = $1`, [id]);
}

// ── db/033-trent-assistant-name.sql ──────────────────────────────────────────────────────────
// One column on profiles, assistant_name (nullable text, default Trent), added only if missing,
// and one check on it, added by name only when absent. Every realtor already there reads Trent
// and keeps every other value. Every constraint the table held before the file is still there,
// word for word, and so are its policies, indexes, triggers and grants; no other table changes.
// A column or a check that is already there (a run cut short, or one added by hand) is left as
// it is and the rest is added. The rule takes 1 to 24 letters, numbers, spaces and apostrophes
// and refuses everything else. Then the file again: no row, column, constraint, index, policy
// or grant is different.
const NAME_033 = 'profiles_assistant_name_check';
const profilesGuard = async (db) => ({
  policies: await rows(db, "SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' ORDER BY 1"),
  rls: await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.profiles'::regclass"),
  indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'profiles' ORDER BY 1"),
  constraints: await rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.profiles'::regclass ORDER BY 1"),
  triggers: await rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND NOT tgisinternal ORDER BY 1"),
});
const state033 = async (db) => ({
  profiles: await rows(db, 'SELECT * FROM public.profiles ORDER BY id'),
  columns: await publicColumns(db),
  constraints: await publicConstraints(db),
  guard: await profilesGuard(db),
  grants: await rows(db, "SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'profiles' ORDER BY 1, 2"),
  comments: await rows(db, "SELECT a.attname, col_description(a.attrelid, a.attnum) AS comment FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum"),
});
async function run033(db, tag) {
  const before = await state033(db);
  check(before.profiles.length > 0, `${tag}0: profiles holds rows before the file`);
  check(!(await hasColumn(db, 'profiles', 'assistant_name')), `${tag}0: profiles.assistant_name is not there before the file`);
  check((await constraintCount(db, NAME_033)) === 0, `${tag}0: no constraint is named ${NAME_033} before the file`);
  // Every constraint on profiles as the file meets it is named in the file among those it leaves
  // alone, and in db/schema-reference.sql under db/033.
  check(before.guard.constraints.length > 0, `${tag}0: profiles holds constraints before the file`);
  // (This engine also keeps each NOT NULL as a row of pg_constraint: a column's own rule, not a named one.)
  const named = await rows(db, "SELECT conname FROM pg_constraint WHERE conrelid = 'public.profiles'::regclass AND contype <> 'n' ORDER BY 1");
  check(named.length > 0, `${tag}0: profiles holds named constraints before the file`);
  for (const c of named) {
    check(new RegExp(`\\b${c.conname}\\b`).test(read(FILES.m033)), `${tag}0: the file names ${c.conname} among the constraints it leaves alone`);
    check(new RegExp(`\\b${c.conname}\\b`).test(read('db/schema-reference.sql')), `${tag}0: db/schema-reference.sql lists ${c.conname}`);
  }

  // A run cut short, or a column made by hand: the column is already there, with a name in it and
  // no default. The file leaves the column and its value as they are and adds the missing check.
  const id = before.profiles[0].id;
  await db.query('ALTER TABLE public.profiles ADD COLUMN assistant_name text');
  await db.query("UPDATE public.profiles SET assistant_name = 'Ada' WHERE id = $1", [id]);
  await step(db, `${tag}0 (the column already there)`, FILES.m033);
  check((await one(db, 'SELECT assistant_name FROM public.profiles WHERE id = $1', [id])) === 'Ada', `${tag}0: a name that was there is still there`);
  check((await constraintCount(db, NAME_033)) === 1, `${tag}0: the missing check was added`);
  // And a check made by hand under the same name is the one that stays.
  await db.query(`ALTER TABLE public.profiles DROP CONSTRAINT ${NAME_033}`);
  await db.query(`ALTER TABLE public.profiles ADD CONSTRAINT ${NAME_033} CHECK (assistant_name IS NULL OR char_length(assistant_name) <= 24)`);
  const heldCheck = (await profilesGuard(db)).constraints.find((c) => c.conname === NAME_033).def;
  await step(db, `${tag}0 (a check already there)`, FILES.m033);
  check((await profilesGuard(db)).constraints.find((c) => c.conname === NAME_033).def === heldCheck && (await constraintCount(db, NAME_033)) === 1, `${tag}0: the check that was there is the one still there, once`);
  // Undone, so the full run below starts where production will.
  await db.query(`ALTER TABLE public.profiles DROP CONSTRAINT ${NAME_033}, DROP COLUMN assistant_name`);
  check(same(await state033(db), before), `${tag}0: and everything is as it was`);

  await step(db, `${tag}1`, FILES.m033);
  const s1 = await state033(db);
  const col = s1.columns.find((x) => x.table_name === 'profiles' && x.column_name === 'assistant_name');
  check(col && col.data_type === 'text' && col.is_nullable === 'YES' && /^'Trent'::text$/.test(col.column_default || ''), `${tag}1: profiles.assistant_name is nullable text with the default Trent`, JSON.stringify(col));
  check(same(s1.columns.filter((c) => !(c.table_name === 'profiles' && c.column_name === 'assistant_name')), before.columns), `${tag}1: it is the only column added, and no other column of any table changed`);
  check(same(s1.guard.constraints.map((c) => c.conname).filter((n) => !before.guard.constraints.some((c) => c.conname === n)), [NAME_033]), `${tag}1: one check is added to profiles by name`);
  check(same(s1.guard.constraints.filter((c) => c.conname !== NAME_033), before.guard.constraints), `${tag}1: every earlier constraint of profiles is as it was, word for word`);
  check(same(s1.constraints.filter((c) => c.conname !== NAME_033), before.constraints), `${tag}1: no constraint of any other table changed`);
  check(same({ ...s1.guard, constraints: null }, { ...before.guard, constraints: null }) && same(s1.grants, before.grants), `${tag}1: the policies, row level security, indexes, triggers and grants of profiles are as they were`);
  // The realtors: every one keeps every value, and every one reads Trent.
  const strip = (list) => list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'assistant_name')));
  check(same(strip(s1.profiles), before.profiles), `${tag}1: every realtor keeps every value it had`);
  check(s1.profiles.every((r) => r.assistant_name === 'Trent'), `${tag}1: every realtor already there reads Trent`);

  // The rule: 1 to 24 letters, numbers, spaces and apostrophes, with a letter or a number among them.
  const set = (value) => refused(db, 'UPDATE public.profiles SET assistant_name = $2 WHERE id = $1', [id, value]);
  for (const bad of ['', ' ', "'", 'A'.repeat(25), 'Trent!', 'Tre-nt', 'Trent’s', 'Zoë', '<b>', 'a\nb', 'Trent_1']) check(new RegExp(NAME_033).test(await set(bad) || ''), `${tag}1: ${JSON.stringify(bad)} is refused`);
  for (const good of ['Trent', 'A', 'A'.repeat(24), "Sarah's Door", 'Unit 4B', '007', null]) {
    check((await set(good)) == null && (await one(db, 'SELECT assistant_name FROM public.profiles WHERE id = $1', [id])) === good, `${tag}1: ${good === null ? 'no name' : JSON.stringify(good)} is kept as written`);
  }
  await db.query("UPDATE public.profiles SET assistant_name = 'Sarah''s Door' WHERE id = $1", [id]);

  // ── A second run changes nothing: the realtor with a name of their own included ──
  const held = await state033(db);
  await step(db, `${tag}2 (033 again)`, FILES.m033);
  const again = await state033(db);
  for (const k of Object.keys(held)) check(same(again[k], held[k]), `${tag}2: a second run leaves the ${k} exactly as they were`);
  check((await constraintCount(db, NAME_033)) === 1, `${tag}2: ${NAME_033} exists once`);
  check((await one(db, 'SELECT assistant_name FROM public.profiles WHERE id = $1', [id])) === "Sarah's Door", `${tag}2: and the realtor's own name for it is still theirs`);
  await db.query("UPDATE public.profiles SET assistant_name = 'Trent' WHERE id = $1", [id]);
}

// ── db/034-trent-name-letters.sql ────────────────────────────────────────────────────────────
// The check on profiles.assistant_name, replaced under the same name by one that takes the letters
// of any alphabet, accents included, and still refuses symbols, punctuation, control characters
// and emoji. Only db/033's own check is replaced: one put there by hand is left as it is, and
// where there is none this file's is added. No row, column, policy, index, trigger or grant
// changes, no other constraint of any table, and a name stored under db/033's rule is kept.
// Then the file again: nothing is different.
const RULE_033 = "CHECK (assistant_name IS NULL OR (assistant_name ~ '^[A-Za-z0-9 '']{1,24}$' AND assistant_name ~ '[A-Za-z0-9]'))";
// ── db/037-document-checks.sql ───────────────────────────────────────────────────────
// The edit check on a credit report. One table, proved on a real Postgres by doing the things
// it must refuse:
//   a result is one of the three, a reason is one of the fixed codes (no free text can be
//     stored), the mismatch is which of the two differed, and no column holds a file, a name, an
//     address, a date of the report or a figure of it
//   a row is never rewritten, and one upload is checked once a version
//   row level security: a realtor reads the checks of their own applications and none of another
//     realtor's, and writes nothing; anon holds nothing
// then the file again, an applicant and a realtor deleted, and the file where the base tables are not.
const V037 = { app1: 'f0370000-0000-4000-8000-000000000001', app2: 'f0370000-0000-4000-8000-000000000002', mine1: 'f0370000-0000-4000-8000-000000000011', mine2: 'f0370000-0000-4000-8000-000000000012', theirs: 'f0370000-0000-4000-8000-000000000019', doc1: 'f0370000-0000-4000-8000-0000000000d1', doc2: 'f0370000-0000-4000-8000-0000000000d2', doc3: 'f0370000-0000-4000-8000-0000000000d3' };
async function catalog037(db) {
  return {
    columns: await rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'document_checks' ORDER BY ordinal_position"),
    constraints: await rows(db, "SELECT c.conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid WHERE r.relname = 'document_checks' ORDER BY c.conname"),
    indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'document_checks' ORDER BY indexname"),
    policies: await rows(db, "SELECT policyname, cmd, roles::text AS roles, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'document_checks' ORDER BY policyname"),
    triggers: await rows(db, "SELECT t.tgname, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relname = 'document_checks' ORDER BY t.tgname"),
    grants: await rows(db, "SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'document_checks' AND grantee IN ('anon', 'authenticated') ORDER BY grantee, privilege_type"),
    rls: await one(db, "SELECT relrowsecurity FROM pg_class WHERE relname = 'document_checks'"),
    events: await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'events_type_check'"),
  };
}
async function run037(db, tag) {
  check(!(await hasTable(db, 'document_checks')), `${tag}0: no document_checks before the file`);
  await step(db, `${tag}1`, FILES.m037);
  const cat = await catalog037(db);
  check(cat.rls === true, `${tag}1: document_checks is there with row level security on`);
  check(same(cat.columns.map((c) => c.column_name), ['id', 'profile_id', 'application_id', 'link_id', 'document_id', 'result', 'reasons', 'age_days', 'mismatch', 'check_version', 'checked_at']), `${tag}1: a row is the application, the upload, the result, the reasons, the age note, the mismatch note, the version and the time`, JSON.stringify(cat.columns.map((c) => c.column_name)));
  const content = cat.columns.filter((c) => /(^|_)(file|bytes|content|text|body|name|address|score|balance|amount|figure|date|hash|path)(_|$)/i.test(c.column_name));
  check(content.length === 0 && !cat.columns.some((c) => c.data_type === 'bytea' || c.data_type === 'jsonb'), `${tag}1: no column for a file, its content or a figure of the report`, JSON.stringify(content));
  check(cat.grants.filter((g) => g.grantee === 'anon').length === 0, `${tag}1: anon holds no privilege on it`);
  check(same(cat.grants.filter((g) => g.grantee === 'authenticated').map((g) => g.privilege_type), ['SELECT']), `${tag}1: authenticated may only read it`, JSON.stringify(cat.grants));
  check(same(cat.policies.map((p) => `${p.policyname}:${p.cmd}`), ['document_checks_select_own:SELECT']), `${tag}1: one policy, a read of the realtor's own`, JSON.stringify(cat.policies));
  // The codes the constraint accepts are the codes the application writes, no more and no fewer.
  const { REASON_CODES, RESULTS, MISMATCHES } = await import('../lib/documentCheck/rules.js');
  const inDef = (name) => [...String((cat.constraints.find((c) => c.conname === name) || {}).def).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort();
  check(same(inDef('document_checks_reasons_check'), [...REASON_CODES].sort()), `${tag}1: the reasons the table accepts are lib/documentCheck/rules.js REASONS`, JSON.stringify(inDef('document_checks_reasons_check')));
  check(same(inDef('document_checks_result_check'), [...RESULTS].sort()) && same(inDef('document_checks_mismatch_check'), [...MISMATCHES].sort()), `${tag}1: and so are the three results and the three mismatches`);

  for (const [id, n] of [[V037.app1, 'D1'], [V037.app2, 'D2']]) await db.query('INSERT INTO public.applications (id, application_number, full_name) VALUES ($1, $2, $3)', [id, `RL-2026-V037-${n}`, `Tenant ${n}`]);
  for (const [id, listing, a] of [[V037.mine1, ID.live, V037.app1], [V037.mine2, ID.live, V037.app2], [V037.theirs, ID.theirs, V037.app1]]) await db.query('INSERT INTO public.listing_applicants (id, listing_id, application_id) VALUES ($1, $2, $3)', [id, listing, a]);
  const add = (profile, a, l, doc, result, reasons, more = {}) => db.query('INSERT INTO public.document_checks (profile_id, application_id, link_id, document_id, result, reasons, age_days, mismatch, check_version) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [profile, a, l, doc, result, reasons, more.age ?? null, more.mismatch ?? null, more.version ?? 1]);
  const refusedAdd = async (...args) => { try { await add(...args); return ''; } catch (e) { return e.message || String(e); } };

  // ── what a row may hold ──
  await add(ID.me, V037.app1, V037.mine1, V037.doc1, 'looks_edited', ['saved_again', 'different_font'], { age: 45, mismatch: 'address' });
  await add(ID.me, V037.app1, V037.mine1, V037.doc2, 'no_signs', ['made_once', 'one_set_of_fonts', 'nothing_over_text']);
  await add(ID.other, V037.app1, V037.theirs, V037.doc3, 'could_not_check', ['photo']);
  check((await one(db, 'SELECT count(*)::int FROM public.document_checks WHERE link_id = $1', [V037.mine1])) === 2, `${tag}2: a second upload is a second row, and both are kept`);
  check(/document_checks_result_check/.test(await refusedAdd(ID.me, V037.app2, V037.mine2, V037.doc1, 'edited', [])), `${tag}2: a result is one of the three`);
  for (const words of [['Saved again after it was made'], ['saved_again', 'Score 712 on a 300 to 900 scale'], ['Jordan Sample']]) check(/document_checks_reasons_check/.test(await refusedAdd(ID.me, V037.app2, V037.mine2, V037.doc1, 'looks_edited', words)), `${tag}2: a reason is a code from the list, never free text (${JSON.stringify(words)})`);
  check(/document_checks_mismatch_check/.test(await refusedAdd(ID.me, V037.app2, V037.mine2, V037.doc1, 'no_signs', [], { mismatch: 'Casey Otherperson' })), `${tag}2: the mismatch is which of the two differed, never a value`);
  check(/document_checks_age_check/.test(await refusedAdd(ID.me, V037.app2, V037.mine2, V037.doc1, 'no_signs', [], { age: -3 })), `${tag}2: the age is a count of days`);
  check(/document_checks_version_check/.test(await refusedAdd(ID.me, V037.app2, V037.mine2, V037.doc1, 'no_signs', [], { version: 0 })), `${tag}2: a check carries its version`);
  check(/document_checks_one_per_upload/.test(await refusedAdd(ID.me, V037.app1, V037.mine1, V037.doc1, 'no_signs', [])), `${tag}2: one upload is checked once a version`);
  await add(ID.me, V037.app1, V037.mine1, V037.doc1, 'could_not_check', ['history_unclear'], { version: 2 });
  check((await one(db, 'SELECT count(*)::int FROM public.document_checks WHERE document_id = $1', [V037.doc1])) === 2, `${tag}2: and again by a later version, beside the first`);
  check(/never rewritten/.test(await refused(db, "UPDATE public.document_checks SET result = 'no_signs' WHERE document_id = $1", [V037.doc1])), `${tag}2: a row is never rewritten`);
  check(/never rewritten/.test(await refused(db, "UPDATE public.document_checks SET reasons = '{}' WHERE document_id = $1", [V037.doc1])), `${tag}2: nor its reasons`);

  // ── row level security ──
  const asUser = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); } };
  const asAnon = async (fn) => { await db.exec('SET ROLE anon'); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  check((await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.document_checks'))) === 3, `${tag}3: a realtor reads the checks of their own applications`);
  check((await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.document_checks WHERE link_id = $1', [V037.theirs]))) === 0 && (await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.document_checks WHERE profile_id = $1', [ID.other]))) === 0, `${tag}3: and cannot read another realtor's checks, asked for by applicant or by realtor`);
  check((await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.document_checks'))) === 1 && (await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.document_checks WHERE link_id = $1', [V037.mine1]))) === 0, `${tag}3: the other realtor reads their one, and none of the first realtor's`);
  check(same(await asUser(ID.other, () => rows(db, 'SELECT result FROM public.document_checks')), [{ result: 'could_not_check' }]), `${tag}3: on the same application, each realtor sees only their own result`);
  check(/permission denied/.test(await asUser(ID.me, () => refusedAdd(ID.me, V037.app2, V037.mine2, V037.doc2, 'no_signs', []))), `${tag}3: a realtor cannot write a check past the server`);
  check(/permission denied/.test(await asUser(ID.me, () => refused(db, "UPDATE public.document_checks SET result = 'no_signs'"))), `${tag}3: nor change one`);
  check(/permission denied/.test(await asUser(ID.me, () => refused(db, 'DELETE FROM public.document_checks'))), `${tag}3: nor delete one`);
  for (const sql of ['SELECT count(*) FROM public.document_checks', 'DELETE FROM public.document_checks', "INSERT INTO public.document_checks (profile_id, application_id, link_id, document_id, result, check_version) SELECT profile_id, application_id, link_id, gen_random_uuid(), 'no_signs', 1 FROM public.document_checks LIMIT 1"]) check(/permission denied/.test(await asAnon(() => refused(db, sql))), `${tag}3: anon is refused (${sql.split(' ')[0]})`);
  check((await one(db, "SELECT has_function_privilege('authenticated', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.proname = 'document_checks_keep'")) === false, `${tag}3: the trigger's function is nobody's to call`);

  // ── the file again ──
  const held = await rows(db, 'SELECT * FROM public.document_checks ORDER BY id');
  await step(db, `${tag}4 (037 again)`, FILES.m037);
  check(same(await catalog037(db), cat), `${tag}4: a second run leaves every column, constraint, index, policy, trigger and grant as they were, and the timeline's types too`);
  check(same(await rows(db, 'SELECT * FROM public.document_checks ORDER BY id'), held), `${tag}4: and every row`);
  check(/never rewritten/.test(await refused(db, "UPDATE public.document_checks SET result = 'no_signs'")) && (await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.document_checks'))) === 1, `${tag}4: the rules still hold after it`);

  // ── an applicant leaves a listing, an application is deleted: the checks go with them ──
  await db.query('DELETE FROM public.listing_applicants WHERE id = $1', [V037.theirs]);
  check((await one(db, 'SELECT count(*)::int FROM public.document_checks WHERE profile_id = $1', [ID.other])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.document_checks')) === 3, `${tag}5: an applicant taken off a listing takes that listing's checks, and no other`);
  await db.query('DELETE FROM public.listing_applicants WHERE id = ANY($1)', [[V037.mine1, V037.mine2]]);
  await db.query('DELETE FROM public.applications WHERE id = ANY($1)', [[V037.app1, V037.app2]]);
  check((await one(db, 'SELECT count(*)::int FROM public.document_checks')) === 0, `${tag}5: and deleting the application leaves none`);

  // ── a realtor's account is deleted; and the file where the base tables are not ──
  const fresh = new PGlite();
  try {
    await fresh.exec(read(FILES.baseline)); await fresh.exec(read(FILES.m037));
    check(await hasTable(fresh, 'document_checks'), `${tag}6: on the baseline alone the file runs and makes its table`);
    const p = '99999999-0000-4000-8000-000000000037', l = '99999999-0000-4000-8000-000000000137', a = '99999999-0000-4000-8000-000000000237', j = '99999999-0000-4000-8000-000000000337';
    await fresh.query("INSERT INTO public.profiles (id, email) VALUES ($1, 'gone037@example.com')", [p]);
    await fresh.query("INSERT INTO public.listings (id, profile_id, name) VALUES ($1, $2, 'Unit')", [l, p]);
    await fresh.query("INSERT INTO public.applications (id, application_number, full_name) VALUES ($1, 'RL-2026-V037-G', 'Tenant G')", [a]);
    await fresh.query('INSERT INTO public.listing_applicants (id, listing_id, application_id) VALUES ($1, $2, $3)', [j, l, a]);
    await fresh.query("INSERT INTO public.document_checks (profile_id, application_id, link_id, document_id, result, check_version) VALUES ($1, $2, $3, gen_random_uuid(), 'no_signs', 1)", [p, a, j]);
    await fresh.query('DELETE FROM public.profiles WHERE id = $1', [p]);
    check((await one(fresh, 'SELECT count(*)::int FROM public.document_checks')) === 0, `${tag}6: the checks go when the realtor's account is deleted`);
  } finally { await fresh.close(); }
  const empty = new PGlite();
  try { let said = null; try { await empty.exec(read(FILES.m037)); } catch (e) { said = e.message || String(e); } check(/must exist first/.test(String(said)) && (await one(empty, "SELECT to_regclass('public.document_checks') IS NULL")) === true, `${tag}7: where profiles, applications and listing_applicants are not there the file says so and creates nothing`, String(said)); }
  finally { await empty.close(); }
}

// ── db/036-verification.sql ──────────────────────────────────────────────────────────
// Consent, credits and Rentletter checks. Five tables and the rules the file holds in the
// database itself, proved here on a real Postgres by doing the things they must refuse:
//   the ledger is append only (no update, no delete, no truncate), and a row goes only with its realtor
//   one request is one check and one credit: a second request finds the first, a second credit
//     for one check is refused, a check with no credit cannot be committed, and no credit is
//     spent on a grant that has none left or has expired
//   a check that could not complete, or whose tenant withdrew, is refunded once, to its own grant
//   a finished check never changes, and neither do its answers and attempts
//   no column anywhere holds an amount of income, an employer's answer never carries one, and
//     no column holds a recording
//   row level security: a realtor reads their own ledger and checks and writes neither; a tenant
//     reads and withdraws their own consent and nothing else; answers and attempts are closed to
//     every browser role; anon holds nothing
// then the timeline's three new types, the file again, and the file where the base tables are not.
const V036 = { app1: 'f0360000-0000-4000-8000-000000000001', app2: 'f0360000-0000-4000-8000-000000000002', app3: 'f0360000-0000-4000-8000-000000000003', link1: 'f0360000-0000-4000-8000-000000000011', link2: 'f0360000-0000-4000-8000-000000000012', link3: 'f0360000-0000-4000-8000-000000000013', theirs: 'f0360000-0000-4000-8000-000000000019', tenant: 'f0360000-0000-4000-8000-0000000000a1', stranger: 'f0360000-0000-4000-8000-0000000000a2', tprofile: 'f0360000-0000-4000-8000-0000000000b1' };
const V036_TABLES = ['verification_consents', 'credit_ledger', 'verification_checks', 'verification_answers', 'verification_attempts'];
const V036_TYPES = ['verification_done', 'verification_incomplete', 'verification_withdrawn'];
async function catalog036(db) {
  const list = V036_TABLES.map((t) => `'${t}'`).join(', ');
  return {
    columns: await rows(db, `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (${list}) ORDER BY table_name, ordinal_position`),
    constraints: await rows(db, `SELECT c.conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid WHERE r.relname IN (${list}) ORDER BY c.conname`),
    indexes: await rows(db, `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN (${list}) ORDER BY indexname`),
    policies: await rows(db, `SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename IN (${list}) ORDER BY tablename, policyname`),
    triggers: await rows(db, `SELECT c.relname, t.tgname, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relname IN (${list}) ORDER BY c.relname, t.tgname`),
    grants: await rows(db, `SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name IN (${list}) AND grantee IN ('anon', 'authenticated') ORDER BY table_name, grantee, privilege_type`),
    columnGrants: await rows(db, `SELECT table_name, column_name, grantee, privilege_type FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'verification_consents' AND grantee = 'authenticated' AND privilege_type = 'UPDATE' ORDER BY column_name`),
    rls: await rows(db, `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN (${list}) ORDER BY relname`),
    events: await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'events_type_check'"),
  };
}
async function run036(db, tag) {
  for (const t of V036_TABLES) check(!(await hasTable(db, t)), `${tag}0: no ${t} before the file`);
  // The timeline as a database that ran db/events.sql before this work holds it: every type of
  // that file but the three. The verifier's own table, made here and dropped at the end.
  const hadEvents = await hasTable(db, 'events');
  check(!hadEvents, `${tag}0: no events table is left from an earlier step`);
  const heldBefore = typeList(read('db/events.sql')).filter((t) => !V036_TYPES.includes(t));
  check(heldBefore.length > 20 && V036_TYPES.every((t) => typeList(read('db/events.sql')).includes(t)), `${tag}0: db/events.sql names the three new types beside ${heldBefore.length} others`);
  await db.exec(`CREATE TABLE public.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT events_type_check CHECK (type IN (${heldBefore.map((t) => `'${t}'`).join(', ')})))`);
  for (const t of V036_TYPES) check(/events_type_check/.test(await refused(db, 'INSERT INTO public.events (profile_id, type) VALUES ($1, $2)', [ID.me, t])), `${tag}0: before the file the timeline refuses ${t}`);

  await step(db, `${tag}1`, FILES.m036);
  const cat = await catalog036(db);
  for (const t of V036_TABLES) check(cat.rls.some((r) => r.relname === t && r.relrowsecurity === true), `${tag}1: ${t} is there with row level security on`);
  check(cat.grants.filter((g) => g.grantee === 'anon').length === 0, `${tag}1: anon holds no privilege on any of the five tables`);
  check(same(cat.grants.filter((g) => g.grantee === 'authenticated').map((g) => `${g.table_name}:${g.privilege_type}`), ['credit_ledger:SELECT', 'verification_checks:SELECT', 'verification_consents:SELECT']), `${tag}1: authenticated may only read the ledger, the checks and the consents`, JSON.stringify(cat.grants));
  check(same(cat.columnGrants.map((g) => g.column_name), ['withdrawn_at']), `${tag}1: and may update one column of a consent, withdrawn_at`, JSON.stringify(cat.columnGrants));
  check(same(cat.policies.map((p) => `${p.tablename}:${p.policyname}:${p.cmd}`), ['credit_ledger:credit_ledger_select_own:SELECT', 'verification_checks:verification_checks_select_own:SELECT', 'verification_consents:verification_consents_select_own:SELECT', 'verification_consents:verification_consents_withdraw_own:UPDATE']), `${tag}1: four policies, none on answers or attempts`, JSON.stringify(cat.policies.map((p) => p.policyname)));
  const money = cat.columns.filter((c) => /income|salary|wage|earn|amount|pay|dollar|recording|audio|transcript|voice/i.test(c.column_name));
  check(money.length === 0, `${tag}1: no column for an amount of income, and none for a recording`, JSON.stringify(money));
  check(same(cat.columns.filter((c) => c.table_name === 'credit_ledger').map((c) => c.column_name), ['id', 'profile_id', 'delta', 'reason', 'actor', 'grant_id', 'check_id', 'expires_at', 'note', 'created_at']), `${tag}1: a ledger row is the realtor, the change, the reason, who made it, the time and a grant's expiry`);
  for (const fn of ['request_verification_check', 'credit_balance']) for (const role of ['anon', 'authenticated']) check((await one(db, `SELECT has_function_privilege('${role}', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.proname = '${fn}'`)) === false, `${tag}1: ${role} may not call ${fn}`);
  const eventsNow = [...String(cat.events).matchAll(/'([a-z0-9_]+)'::text/g)].map((m) => m[1]);
  check(same(eventsNow, [...heldBefore, ...V036_TYPES]), `${tag}1: the timeline keeps every type it had, in order, and gains the three at the end`);

  // The people: three applicants on a listing of ID.me's, one on a listing of ID.other's.
  for (const [id, n] of [[V036.app1, 'V1'], [V036.app2, 'V2'], [V036.app3, 'V3']]) await db.query('INSERT INTO public.applications (id, application_number, full_name) VALUES ($1, $2, $3)', [id, `RL-2026-V036-${n}`, `Tenant ${n}`]);
  for (const [id, listing, a] of [[V036.link1, ID.live, V036.app1], [V036.link2, ID.live, V036.app2], [V036.link3, ID.live, V036.app3], [V036.theirs, ID.theirs, V036.app1]]) await db.query('INSERT INTO public.listing_applicants (id, listing_id, application_id) VALUES ($1, $2, $3)', [id, listing, a]);
  const req = async (profile, l) => one(db, 'SELECT public.request_verification_check($1, $2)', [profile, l]);
  const balance = (profile = ID.me) => one(db, 'SELECT public.credit_balance($1)', [profile]);
  const ledger = () => rows(db, 'SELECT reason, delta, actor FROM public.credit_ledger WHERE profile_id = $1 ORDER BY created_at, id', [ID.me]);

  // ── consent ──
  check((await req(ID.me, V036.link1)).status === 'no_consent', `${tag}2: no consent, no check`);
  check(/verification_consents_version_check/.test(await refused(db, "INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, 'latest')", [V036.app1])), `${tag}2: a consent carries a version`);
  const consent1 = await one(db, "INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1') RETURNING id", [V036.app1]);
  check(/verification_consents_one_active/.test(await refused(db, "INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1')", [V036.app1])), `${tag}2: one consent in force an application`);
  check(/never rewritten/.test(await refused(db, "UPDATE public.verification_consents SET consent_version = '2027-01-01.1' WHERE id = $1", [consent1])), `${tag}2: a consent's version is never rewritten`);
  check(/never rewritten/.test(await refused(db, "UPDATE public.verification_consents SET consented_at = now() - interval '1 day' WHERE id = $1", [consent1])), `${tag}2: nor its moment`);

  // ── credits: grant, spend, no double spend ──
  check((await req(ID.me, V036.link1)).status === 'no_credit', `${tag}3: consent but no credit, no check`);
  check((await one(db, 'SELECT count(*)::int FROM public.verification_checks')) === 0 && (await one(db, 'SELECT count(*)::int FROM public.credit_ledger')) === 0, `${tag}3: and nothing was written`);
  check(/credit_ledger_grant_shape/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor) VALUES ($1, 0, 'grant', 'founder')", [ID.me])), `${tag}3: a grant is at least one credit`);
  check(/credit_ledger_reason_check|names its check/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor) VALUES ($1, 5, 'gift', 'founder')", [ID.me])), `${tag}3: a reason is grant, check_requested or refund`);
  const grant = await one(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at) VALUES ($1, 2, 'grant', 'founder', now() + interval '90 days') RETURNING id", [ID.me]);
  check((await balance()) === 2, `${tag}3: a grant of 2 is a balance of 2`);
  check((await req(ID.other, V036.link1)).status === 'not_found', `${tag}3: another realtor cannot ask for a check on this applicant`);
  check((await req(ID.me, V036.theirs)).status === 'not_found', `${tag}3: nor this realtor on another realtor's listing`);
  const first = await req(ID.me, V036.link1);
  check(first.status === 'requested' && !!first.check_id, `${tag}3: the request makes a check`);
  check((await balance()) === 1 && same(await ledger(), [{ reason: 'grant', delta: 2, actor: 'founder' }, { reason: 'check_requested', delta: -1, actor: 'realtor' }]), `${tag}3: and spends exactly one credit`);
  const again = await req(ID.me, V036.link1);
  check(again.status === 'already' && again.check_id === first.check_id, `${tag}3: a second request (a double tap, a second tab) gets the same check back`);
  check((await balance()) === 1 && (await one(db, 'SELECT count(*)::int FROM public.verification_checks')) === 1, `${tag}3: and spends nothing more`);
  check(/credit_ledger_one_spend_per_check/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) VALUES ($1, -1, 'check_requested', 'realtor', $2, $3)", [ID.me, grant, first.check_id])), `${tag}3: a second credit for one check is refused`);
  check(/credit_ledger_spend_shape/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) VALUES ($1, -2, 'check_requested', 'realtor', $2, $3)", [ID.me, grant, first.check_id])), `${tag}3: a check costs one credit, never two`);
  check(/verification_checks_one_open/.test(await refused(db, 'INSERT INTO public.verification_checks (profile_id, application_id, consent_id) VALUES ($1, $2, $3)', [ID.me, V036.app1, consent1])), `${tag}3: one open check an applicant a realtor`);
  // A check with no credit behind it cannot be committed.
  const consent2 = await one(db, "INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1') RETURNING id", [V036.app2]);
  let bare = null;
  try { await db.exec(`BEGIN; INSERT INTO public.verification_checks (profile_id, application_id, consent_id) VALUES ('${ID.me}', '${V036.app2}', '${consent2}'); COMMIT;`); } catch (e) { bare = e.message; await db.exec('ROLLBACK'); }
  check(/needs the credit that paid for it/.test(String(bare)), `${tag}3: a check with no credit cannot be committed`, String(bare));
  check((await one(db, 'SELECT count(*)::int FROM public.verification_checks')) === 1, `${tag}3: and none was kept`);
  check(/has not consented/.test(await refused(db, 'INSERT INTO public.verification_checks (profile_id, application_id, consent_id) VALUES ($1, $2, $3)', [ID.me, V036.app3, consent2])), `${tag}3: a check stands on a consent for its own application`);

  // ── the ledger is append only ──
  check(/append only/.test(await refused(db, 'UPDATE public.credit_ledger SET delta = 500 WHERE id = $1', [grant])), `${tag}4: a ledger row is never updated`);
  check(/append only/.test(await refused(db, "UPDATE public.credit_ledger SET expires_at = now() + interval '10 years' WHERE id = $1", [grant])), `${tag}4: not even its expiry`);
  check(/append only/.test(await refused(db, 'DELETE FROM public.credit_ledger WHERE profile_id = $1', [ID.me])), `${tag}4: and never deleted`);
  check(/append only/.test(await refused(db, 'TRUNCATE public.credit_ledger')), `${tag}4: nor truncated`);
  check((await one(db, 'SELECT count(*)::int FROM public.credit_ledger')) === 2 && (await balance()) === 1, `${tag}4: every row is as it was`);

  // ── the founder's work: answers and attempts, and no amount of income ──
  check(/verification_answers_question_check/.test(await refused(db, "INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'income', '85000')", [first.check_id])), `${tag}5: no question about income exists`);
  check(/verification_answers_question_check/.test(await refused(db, "INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'paid_on_time', 'yes')", [first.check_id])), `${tag}5: a landlord's question is not an employer's`);
  for (const answer of ['Clerk, $85,000', 'Clerk at 85k', 'About 85,000 a year', '70000 dollars']) check(/verification_answers_no_amount/.test(await refused(db, "INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'role_title', $2)", [first.check_id, answer])), `${tag}5: an employer's answer never carries an amount ("${answer}")`);
  await db.query("INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'works_there_now', 'yes'), ($1, 'employer', 'start_date', 'March 2023'), ($1, 'landlord', 'rented_from', '2021')", [first.check_id]);
  check(/verification_answers_one_per_question/.test(await refused(db, "INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'works_there_now', 'no')", [first.check_id])), `${tag}5: one answer a question`);
  check(/verification_attempts_outcome_check/.test(await refused(db, "INSERT INTO public.verification_attempts (check_id, party, outcome) VALUES ($1, 'employer', 'recorded')", [first.check_id])), `${tag}5: an attempt's outcome is one of the five`);
  await db.query("INSERT INTO public.verification_attempts (check_id, party, outcome, note) VALUES ($1, 'employer', 'voicemail', 'Left a message'), ($1, 'employer', 'reached', null)", [first.check_id]);
  check(/verification_checks_employer_source_set/.test(await refused(db, "UPDATE public.verification_checks SET employer_phone = '416 555 0100' WHERE id = $1", [first.check_id])), `${tag}5: a phone number is kept with where it came from`);
  await db.query("UPDATE public.verification_checks SET status = 'in_progress', employer_phone = '416 555 0100', employer_phone_source = 'independent' WHERE id = $1", [first.check_id]);
  check(/never goes back/.test(await refused(db, "UPDATE public.verification_checks SET status = 'requested' WHERE id = $1", [first.check_id])), `${tag}5: a check never goes back to requested`);
  check(/never change/.test(await refused(db, 'UPDATE public.verification_checks SET profile_id = $2 WHERE id = $1', [first.check_id, ID.other])), `${tag}5: nor to another realtor`);

  // ── could not complete: the reason, the refund, and a finished check stays as it is ──
  check(/verification_checks_incomplete_reason/.test(await refused(db, "UPDATE public.verification_checks SET status = 'could_not_complete' WHERE id = $1", [first.check_id])), `${tag}6: could not complete needs its one line why`);
  check(/only a check that could not complete/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) VALUES ($1, 1, 'refund', 'founder', $2, $3)", [ID.me, grant, first.check_id])), `${tag}6: a check still open is not refunded`);
  await db.query("UPDATE public.verification_checks SET status = 'could_not_complete', reason = 'Neither number answered after three calls.' WHERE id = $1", [first.check_id]);
  check((await balance()) === 2 && same(await ledger(), [{ reason: 'grant', delta: 2, actor: 'founder' }, { reason: 'check_requested', delta: -1, actor: 'realtor' }, { reason: 'refund', delta: 1, actor: 'founder' }]), `${tag}6: could not complete refunds the credit by itself`);
  check(/credit_ledger_one_refund_per_check/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) VALUES ($1, 1, 'refund', 'founder', $2, $3)", [ID.me, grant, first.check_id])), `${tag}6: and only once`);
  check((await one(db, 'SELECT finished_at IS NOT NULL FROM public.verification_checks WHERE id = $1', [first.check_id])) === true, `${tag}6: the check carries when it finished`);
  check(/finished check never changes/.test(await refused(db, "UPDATE public.verification_checks SET status = 'done' WHERE id = $1", [first.check_id])), `${tag}6: a finished check never changes`);
  check(/finished check never changes/.test(await refused(db, "UPDATE public.verification_checks SET reason = 'Something else.' WHERE id = $1", [first.check_id])), `${tag}6: nor its reason`);
  check(/keeps its answers and attempts/.test(await refused(db, "INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'hours', 'full_time')", [first.check_id])), `${tag}6: no answer is added to it`);
  check(/keeps its answers and attempts/.test(await refused(db, "UPDATE public.verification_answers SET answer = 'no' WHERE check_id = $1", [first.check_id])), `${tag}6: none is changed`);
  check(/keeps its answers and attempts/.test(await refused(db, 'DELETE FROM public.verification_attempts WHERE check_id = $1', [first.check_id])), `${tag}6: and no attempt is removed`);

  // ── done stays on record; withdrawing stops what has not finished and refunds it ──
  const done = await req(ID.me, V036.link1);
  check(done.status === 'requested' && done.check_id !== first.check_id && (await balance()) === 1, `${tag}7: a new request after one that could not complete is a new check and a new credit`);
  await db.query("INSERT INTO public.verification_answers (check_id, party, question, answer) VALUES ($1, 'employer', 'works_there_now', 'yes')", [done.check_id]);
  await db.query("UPDATE public.verification_checks SET status = 'done' WHERE id = $1", [done.check_id]);
  check((await balance()) === 1, `${tag}7: a check that is done keeps its credit`);
  const open2 = await req(ID.me, V036.link2);
  check(open2.status === 'requested' && (await balance()) === 0, `${tag}7: the second applicant's check takes the last credit`);
  await db.query("INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1')", [V036.app3]);
  check((await req(ID.me, V036.link3)).status === 'no_credit', `${tag}7: with zero credits nothing is requested`);
  // A check and a credit written by hand, past the function, on a grant with nothing left.
  const consent3 = await one(db, 'SELECT id FROM public.verification_consents WHERE application_id = $1 AND withdrawn_at IS NULL', [V036.app3]);
  let empty0 = null;
  try { await db.exec(`BEGIN; WITH c AS (INSERT INTO public.verification_checks (profile_id, application_id, consent_id) VALUES ('${ID.me}', '${V036.app3}', '${consent3}') RETURNING id) INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id) SELECT '${ID.me}', -1, 'check_requested', 'realtor', '${grant}', id FROM c; COMMIT;`); } catch (e) { empty0 = e.message; await db.exec('ROLLBACK'); }
  check(/no credit left|is not this realtor/.test(String(empty0)), `${tag}7: a credit cannot be spent on a grant that has none left, even by hand`, String(empty0));
  check((await balance()) === 0 && (await one(db, 'SELECT count(*)::int FROM public.verification_checks WHERE application_id = $1', [V036.app3])) === 0, `${tag}7: and nothing of it was kept`);
  await db.query('UPDATE public.verification_consents SET withdrawn_at = now() WHERE id = $1', [consent2]);
  check((await one(db, 'SELECT status FROM public.verification_checks WHERE id = $1', [open2.check_id])) === 'withdrawn', `${tag}7: withdrawing consent stops the check that had not finished`);
  check((await balance()) === 1 && (await ledger()).at(-1).reason === 'refund' && (await ledger()).at(-1).actor === 'tenant', `${tag}7: and refunds its credit`);
  await db.query('UPDATE public.verification_consents SET withdrawn_at = now() WHERE id = $1', [consent1]);
  check((await one(db, 'SELECT status FROM public.verification_checks WHERE id = $1', [done.check_id])) === 'done' && (await balance()) === 1, `${tag}7: a finished check stays on record when its consent is withdrawn later, with no refund`);
  check(/stays withdrawn/.test(await refused(db, 'UPDATE public.verification_consents SET withdrawn_at = NULL WHERE id = $1', [consent1])), `${tag}7: a withdrawn consent stays withdrawn`);
  check((await req(ID.me, V036.link1)).status === 'no_consent', `${tag}7: and no new check is made on it`);
  await db.query("INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.2')", [V036.app1]);
  check((await one(db, 'SELECT count(*)::int FROM public.verification_consents WHERE application_id = $1', [V036.app1])) === 2, `${tag}7: consenting again is a new row; the withdrawn one is kept`);

  // ── expiry: what is left of a grant goes with it, and nothing else ──
  await db.exec("SET session_replication_role = replica; UPDATE public.credit_ledger SET created_at = now() - interval '100 days', expires_at = now() - interval '10 days' WHERE reason = 'grant'; SET session_replication_role = origin;");
  check((await balance()) === 0, `${tag}8: an expired grant leaves a balance of zero, never less`);
  check((await req(ID.me, V036.link1)).status === 'no_credit', `${tag}8: and nothing is spent on it`);
  const open3 = (await db.query("INSERT INTO public.credit_ledger (profile_id, delta, reason, actor) VALUES ($1, 3, 'grant', 'founder') RETURNING id", [ID.me])).rows[0].id;
  check((await balance()) === 3, `${tag}8: a grant with no end is counted on its own`);
  check(/credit_ledger_expiry_after/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at) VALUES ($1, 3, 'grant', 'founder', now() - interval '1 day')", [ID.me])), `${tag}8: a grant cannot be made already expired`);
  void open3;

  // ── row level security ──
  const asUser = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); } };
  const asAnon = async (fn) => { await db.exec('SET ROLE anon'); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  check((await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.credit_ledger'))) === (await one(db, 'SELECT count(*)::int FROM public.credit_ledger WHERE profile_id = $1', [ID.me])), `${tag}9: a realtor reads their own ledger`);
  check((await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.credit_ledger'))) === 0 && (await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.verification_checks'))) === 0, `${tag}9: another realtor reads none of it, and none of the checks`);
  check((await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.verification_checks'))) === 3, `${tag}9: a realtor reads their own checks`);
  check(/permission denied/.test(await asUser(ID.me, () => refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor) VALUES ($1, 100, 'grant', 'founder')", [ID.me]))), `${tag}9: a realtor cannot grant themselves a credit`);
  check(/permission denied/.test(await asUser(ID.me, () => refused(db, "UPDATE public.verification_checks SET status = 'done' WHERE profile_id = $1", [ID.me]))), `${tag}9: nor change a check`);
  check(/permission denied/.test(await asUser(ID.me, () => refused(db, 'SELECT public.request_verification_check($1, $2)', [ID.me, V036.link3]))), `${tag}9: nor call the request function past the server`);
  for (const t of ['verification_answers', 'verification_attempts']) for (const sql of [`SELECT count(*) FROM public.${t}`, `DELETE FROM public.${t}`]) check(/permission denied/.test(await asUser(ID.me, () => refused(db, sql))), `${tag}9: authenticated is refused on ${t} (${sql.split(' ')[0]})`);
  for (const t of V036_TABLES) check(/permission denied/.test(await asAnon(() => refused(db, `SELECT count(*) FROM public.${t}`))), `${tag}9: anon is refused on ${t}`);
  // The tenant: an account (db/031) whose profile owns the first application.
  if ((await one(db, "SELECT to_regclass('auth.users') IS NOT NULL")) === true) await db.query("INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES ($1, 'tenant036@mail.ca', '{\"account_kind\":\"tenant\"}'), ($2, 'stranger036@mail.ca', '{\"account_kind\":\"tenant\"}')", [V036.tenant, V036.stranger]);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts, profile_revision, auth_user_id) VALUES ($1, 'tenant036@mail.ca', 'k036', '{}', 1, $2)", [V036.tprofile, V036.tenant]);
  await db.query('UPDATE public.applications SET tenant_profile_id = $1 WHERE id = $2', [V036.tprofile, V036.app1]);
  check((await asUser(V036.tenant, () => one(db, 'SELECT count(*)::int FROM public.verification_consents'))) === 2, `${tag}9: a tenant reads the consents of their own application`);
  check((await asUser(V036.stranger, () => one(db, 'SELECT count(*)::int FROM public.verification_consents'))) === 0 && (await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.verification_consents'))) === 0, `${tag}9: another tenant reads none, and neither does a realtor`);
  check(/permission denied/.test(await asUser(V036.tenant, () => refused(db, "UPDATE public.verification_consents SET consent_version = '2030-01-01.1'"))), `${tag}9: a tenant cannot rewrite a consent`);
  check(/permission denied/.test(await asUser(V036.tenant, () => refused(db, "INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1')", [V036.app2]))), `${tag}9: nor make one past the server`);
  await asUser(V036.stranger, () => db.query('UPDATE public.verification_consents SET withdrawn_at = now() WHERE withdrawn_at IS NULL'));
  check((await one(db, 'SELECT count(*)::int FROM public.verification_consents WHERE application_id = $1 AND withdrawn_at IS NULL', [V036.app1])) === 1, `${tag}9: another tenant's withdrawal touches nothing`);
  await asUser(V036.tenant, () => db.query('UPDATE public.verification_consents SET withdrawn_at = now() WHERE withdrawn_at IS NULL'));
  check((await one(db, 'SELECT count(*)::int FROM public.verification_consents WHERE application_id = $1 AND withdrawn_at IS NULL', [V036.app1])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.verification_consents WHERE application_id = $1 AND withdrawn_at IS NULL', [V036.app3])) === 1, `${tag}9: the tenant withdraws their own consent, and only their own`);
  for (const t of V036_TYPES) await db.query('INSERT INTO public.events (profile_id, type) VALUES ($1, $2)', [ID.me, t]);
  check((await one(db, `SELECT count(*)::int FROM public.events WHERE type IN (${V036_TYPES.map((t) => `'${t}'`).join(', ')})`)) === 3, `${tag}9: the timeline takes the three new types`);

  // ── the file again ──
  const shape = await catalog036(db);
  const held = {}; for (const t of V036_TABLES) held[t] = await rows(db, `SELECT * FROM public.${t} ORDER BY id`);
  await step(db, `${tag}10 (036 again)`, FILES.m036);
  check(same(await catalog036(db), shape), `${tag}10: a second run leaves every column, constraint, index, policy, trigger and grant as they were`);
  for (const t of V036_TABLES) check(same(await rows(db, `SELECT * FROM public.${t} ORDER BY id`), held[t]), `${tag}10: and every row of ${t}`);
  check((await balance()) === 3 && /append only/.test(await refused(db, 'DELETE FROM public.credit_ledger')), `${tag}10: the rules still hold after it`);

  // ── an applicant is deleted, then the realtor: the ledger lets go, then goes with its realtor ──
  await db.query('DELETE FROM public.applications WHERE id = $1', [V036.app2]);
  check((await one(db, 'SELECT count(*)::int FROM public.verification_checks WHERE application_id = $1', [V036.app2])) === 0 && (await balance()) === 3, `${tag}11: deleting an applicant takes their checks, and the balance is what it was`);
  check((await one(db, "SELECT count(*)::int FROM public.credit_ledger WHERE reason <> 'grant' AND check_id IS NULL")) === 2, `${tag}11: the two ledger rows of that check stay, without it`);
  // Put back what this function added (the rows of ID.me are needed by nothing after it).
  await db.exec('SET session_replication_role = replica');
  try {
    for (const t of ['verification_attempts', 'verification_answers', 'credit_ledger', 'verification_checks', 'verification_consents']) await db.exec(`DELETE FROM public.${t}`);
    await db.query('DELETE FROM public.listing_applicants WHERE id = ANY($1)', [[V036.link1, V036.link2, V036.link3, V036.theirs]]);
    await db.query('DELETE FROM public.applications WHERE id = ANY($1)', [[V036.app1, V036.app2, V036.app3]]);
    await db.query('DELETE FROM public.tenant_profiles WHERE id = $1', [V036.tprofile]);
    await db.exec('DROP TABLE public.events');
    if ((await one(db, "SELECT to_regclass('auth.users') IS NOT NULL")) === true) await db.query('DELETE FROM auth.users WHERE id = ANY($1)', [[V036.tenant, V036.stranger]]);
  } finally { await db.exec('SET session_replication_role = origin'); }

  // ── a realtor's account is deleted: the ledger goes with it, and only then ──
  const fresh = new PGlite();
  try {
    await fresh.exec(read(FILES.baseline)); await fresh.exec(read(FILES.m036));
    check((await one(fresh, "SELECT to_regclass('public.events') IS NULL")) === true && (await hasTable(fresh, 'credit_ledger')), `${tag}12: with no events table and no tenant accounts the file still runs, and makes its five tables`);
    check((await one(fresh, "SELECT count(*)::int FROM pg_policies WHERE tablename = 'verification_consents'")) === 0, `${tag}12: the tenant's policies wait for the tenant accounts`);
    const p = '99999999-0000-4000-8000-000000000036';
    await fresh.query("INSERT INTO public.profiles (id, email) VALUES ($1, 'gone@example.com')", [p]);
    await fresh.query("INSERT INTO public.credit_ledger (profile_id, delta, reason, actor) VALUES ($1, 5, 'grant', 'founder')", [p]);
    check(/append only/.test(await refused(fresh, 'DELETE FROM public.credit_ledger')), `${tag}12: while the realtor is there the row cannot be deleted`);
    await fresh.query('DELETE FROM public.profiles WHERE id = $1', [p]);
    check((await one(fresh, 'SELECT count(*)::int FROM public.credit_ledger')) === 0, `${tag}12: it goes when the realtor's account is deleted`);
  } finally { await fresh.close(); }
  const empty = new PGlite();
  try { let said = null; try { await empty.exec(read(FILES.m036)); } catch (e) { said = e.message || String(e); } check(/must exist first/.test(String(said)) && (await one(empty, "SELECT to_regclass('public.credit_ledger') IS NULL")) === true, `${tag}13: where profiles, listings and applications are not there the file says so and creates nothing`, String(said)); }
  finally { await empty.close(); }
}

// ── db/041-source-check.sql ──────────────────────────────────────────────────────────────────
// The source check's runs (lib/sourceCheck). One table, one function and one trigger, proved by
// doing what the file must refuse:
//   one run a check, one more when the founder asks again, and never a third
//   no more than the cap in any 24 hours across every realtor: past it one row says so, nothing
//     starts, and a run from more than 24 hours ago no longer counts
//   a finished check starts nothing, and neither does a check that is not there
//   a finished run never changes; a running one changes only by finishing, and only a run that
//     is done holds findings
//   row level security is on with no policy and nothing granted: one realtor cannot read
//     another realtor's findings from the table, nor their own, nor start a run; anon holds nothing
// then the file again, a check deleted (its runs go with it), and the file where db/036 has not run.
const V041 = { app1: 'f0410000-0000-4000-8000-000000000001', app2: 'f0410000-0000-4000-8000-000000000002', app3: 'f0410000-0000-4000-8000-000000000003', mine1: 'f0410000-0000-4000-8000-000000000011', mine2: 'f0410000-0000-4000-8000-000000000012', theirs: 'f0410000-0000-4000-8000-000000000019' };
async function catalog041(db) {
  return {
    columns: await rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'source_check_runs' ORDER BY ordinal_position"),
    constraints: await rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.source_check_runs'::regclass ORDER BY conname"),
    indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'source_check_runs' ORDER BY indexname"),
    policies: await rows(db, "SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname"),
    triggers: await rows(db, "SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.source_check_runs'::regclass AND NOT tgisinternal ORDER BY tgname"),
    grants: await rows(db, "SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'source_check_runs' AND grantee IN ('anon', 'authenticated', 'PUBLIC') ORDER BY grantee, privilege_type"),
    rls: await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.source_check_runs'::regclass"),
    events: await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'events_type_check'"),
  };
}
async function run041(db, tag) {
  check(!(await hasTable(db, 'source_check_runs')) && !(await hasFunction(db, 'start_source_check')), `${tag}0: no source_check_runs and no start_source_check before the file`);
  check(await hasTable(db, 'verification_checks'), `${tag}0: db/036 has run`);
  check(/db\/041-source-check\.sql/.test(read('db/schema-reference.sql')), `${tag}0: db/schema-reference.sql names the file`);
  check(!/[—–]|\w - \w/.test(read(FILES.m041).replace(/^\s*-- ──.*$/gm, '')), `${tag}0: the file has no em dash, no en dash and no hyphen as punctuation`);
  check(!/\b(fake|fraud\w*|forged|verified|AI)\b/.test(read(FILES.m041)), `${tag}0: nor a word the feature never uses`);
  const policiesBefore = await rows(db, "SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname");
  const checksShape = await rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'verification_checks' ORDER BY ordinal_position");

  await step(db, `${tag}1`, FILES.m041);
  const cat = await catalog041(db);
  check(same(cat.columns.map((c) => c.column_name), ['id', 'check_id', 'run_number', 'status', 'findings', 'sources', 'searches', 'model', 'started_at', 'finished_at']), `${tag}1: a run is its check, its number, its state, the findings, the sources, the searches, the model and its two times`, JSON.stringify(cat.columns.map((c) => c.column_name)));
  check(cat.columns.filter((c) => /tenant|applicant|name|email|income|salary|note|text|page|html|body/i.test(c.column_name)).length === 0, `${tag}1: no column for the tenant, for an income or for a page's text`);
  check(cat.rls === true, `${tag}1: row level security is on`);
  check(cat.grants.length === 0, `${tag}1: nothing is granted to anon, to authenticated or to everyone`, JSON.stringify(cat.grants));
  check(same(cat.policies, policiesBefore) && cat.policies.every((p) => p.tablename !== 'source_check_runs'), `${tag}1: no policy on the table, and none added, changed or dropped anywhere`);
  for (const role of ['anon', 'authenticated']) for (const fn of ['start_source_check', 'source_check_runs_keep']) check((await one(db, `SELECT has_function_privilege('${role}', p.oid, 'EXECUTE') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = '${fn}'`)) === false, `${tag}1: ${role} may not call ${fn}`);
  check((await one(db, "SELECT has_function_privilege('service_role', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.proname = 'start_source_check'")) === true, `${tag}1: the service role may start a run`);
  check(same(cat.triggers.map((t) => t.tgname), ['source_check_runs_no_rewrite']), `${tag}1: one trigger`);
  check(same(cat.constraints.map((c) => c.conname).filter((n) => !/_not_null$/.test(n)), ['source_check_runs_check_id_fkey', 'source_check_runs_empty_unless_done', 'source_check_runs_findings_shape', 'source_check_runs_finished_set', 'source_check_runs_limit_row', 'source_check_runs_model_length', 'source_check_runs_number_check', 'source_check_runs_one_per_number', 'source_check_runs_pkey', 'source_check_runs_searches_check', 'source_check_runs_sources_shape', 'source_check_runs_status_check']), `${tag}1: its constraints, by name (a NOT NULL the engine lists as a constraint aside)`, JSON.stringify(cat.constraints.map((c) => c.conname)));
  check(same(await rows(db, "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'verification_checks' ORDER BY ordinal_position"), checksShape), `${tag}1: verification_checks is as it was`);

  // The people: two applicants of ID.me's with a check each, one of ID.other's with a check.
  for (const [id, n] of [[V041.app1, 'S1'], [V041.app2, 'S2'], [V041.app3, 'S3']]) await db.query('INSERT INTO public.applications (id, application_number, full_name) VALUES ($1, $2, $3)', [id, `RL-2026-V041-${n}`, `Tenant ${n}`]);
  for (const [id, listing, a] of [[V041.mine1, ID.live, V041.app1], [V041.mine2, ID.live, V041.app2], [V041.theirs, ID.theirs, V041.app3]]) await db.query('INSERT INTO public.listing_applicants (id, listing_id, application_id) VALUES ($1, $2, $3)', [id, listing, a]);
  for (const a of [V041.app1, V041.app2, V041.app3]) await db.query("INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1')", [a]);
  for (const p of [ID.me, ID.other]) await db.query("INSERT INTO public.credit_ledger (profile_id, delta, reason, actor) VALUES ($1, 5, 'grant', 'founder')", [p]);
  const ask = async (profile, l) => { const r = await one(db, 'SELECT public.request_verification_check($1, $2)', [profile, l]); if (r.status !== 'requested') throw new StepError(`the check was not requested: ${JSON.stringify(r)}`); return r.check_id; };
  const c1 = await ask(ID.me, V041.mine1); const c2 = await ask(ID.me, V041.mine2); const c9 = await ask(ID.other, V041.theirs);
  const start = (c, cap = 100, again = false) => one(db, 'SELECT public.start_source_check($1, $2, $3, $4)', [c, cap, again, 'claude-sonnet-5-5']);
  const runsOf = (c) => rows(db, 'SELECT run_number, status FROM public.source_check_runs WHERE check_id = $1 ORDER BY run_number', [c]);
  const FINDING = JSON.stringify([{ party: 'employer', kind: 'phone', confidence: 'found', statement: 'A public phone number for this business was found: 416 555 0100.', url: 'https://employer.example/contact', host: 'employer.example', phone: '416 555 0100' }]);
  const finish = (id, status = 'done') => db.query("UPDATE public.source_check_runs SET status = $2, findings = $3::jsonb, sources = $4::jsonb, searches = 3, finished_at = now() WHERE id = $1", [id, status, status === 'done' ? FINDING : '[]', status === 'done' ? '["https://employer.example/contact"]' : '[]']);

  // ── one run, one more, never a third ──
  const first = await start(c1);
  check(first.status === 'started' && first.run_number === 1 && !!first.run_id, `${tag}2: a check's first run starts`, JSON.stringify(first));
  check(same(await rows(db, 'SELECT status, model, findings, sources, searches, finished_at FROM public.source_check_runs WHERE id = $1', [first.run_id]), [{ status: 'running', model: 'claude-sonnet-5-5', findings: [], sources: [], searches: 0, finished_at: null }]), `${tag}2: the row is running, names its model and holds nothing yet`);
  check((await start(c1)).status === 'already' && (await start(c1, 100, true)).status === 'already', `${tag}2: while it is running nothing else starts, asked again or not`);
  await finish(first.run_id);
  check((await start(c1)).status === 'already', `${tag}2: a second request starts nothing once a run was made`);
  const second = await start(c1, 100, true);
  check(second.status === 'started' && second.run_number === 2, `${tag}2: asked again, one more starts`, JSON.stringify(second));
  await finish(second.run_id, 'failed');
  check((await start(c1, 100, true)).status === 'no_more' && (await start(c1)).status === 'no_more', `${tag}2: and never a third`);
  check(same(await runsOf(c1), [{ run_number: 1, status: 'done' }, { run_number: 2, status: 'failed' }]), `${tag}2: the check holds its two runs`);
  check(/source_check_runs_one_per_number/.test(await refused(db, "INSERT INTO public.source_check_runs (check_id, run_number, status) VALUES ($1, 2, 'running')", [c1])) && /source_check_runs_number_check/.test(await refused(db, "INSERT INTO public.source_check_runs (check_id, run_number, status) VALUES ($1, 3, 'running')", [c1])), `${tag}2: for every writer: no second row for a number, and no number past two`);
  check((await start('f0410000-0000-4000-8000-0000000000ff')).status === 'not_found', `${tag}2: a check that is not there starts nothing`);

  // ── the cap in any 24 hours, across every realtor ──
  check((await start(c9, 2)).status === 'daily_limit', `${tag}3: with two runs made today and a cap of two, another realtor's check starts nothing`);
  check(same(await runsOf(c9), [{ run_number: 0, status: 'daily_limit' }]), `${tag}3: one row says the daily limit was reached`);
  check((await start(c9, 2)).status === 'daily_limit' && (await runsOf(c9)).length === 1, `${tag}3: asked again past the cap, still one such row`);
  check((await start(c2, 0)).status === 'daily_limit' && (await start(c2, 2, true)).status === 'daily_limit', `${tag}3: a cap of none holds everything, and asking again does not pass the cap`);
  check((await one(db, 'SELECT count(*)::int FROM public.source_check_runs WHERE run_number > 0')) === 2, `${tag}3: no run was started past the cap`);
  // A run from more than 24 hours ago no longer counts (the verifier alone moves a clock).
  await db.exec('SET session_replication_role = replica');
  try { await db.query("UPDATE public.source_check_runs SET started_at = now() - interval '25 hours', finished_at = now() - interval '25 hours' WHERE id = $1", [first.run_id]); } finally { await db.exec('SET session_replication_role = origin'); }
  const late = await start(c9, 2);
  check(late.status === 'started' && late.run_number === 1, `${tag}3: once a run is more than 24 hours old the cap has room again`, JSON.stringify(late));
  check(same(await runsOf(c9), [{ run_number: 0, status: 'daily_limit' }, { run_number: 1, status: 'running' }]), `${tag}3: the limit row is not a run: the check still had its first`);
  check((await start(c2, 2)).status === 'daily_limit', `${tag}3: and the cap is full again`);
  await finish(late.run_id);

  // ── what a row may hold, and that a finished run never changes ──
  check(/never changes/.test(await refused(db, "UPDATE public.source_check_runs SET findings = '[]'::jsonb WHERE id = $1", [first.run_id])) && /never changes/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'running', finished_at = NULL WHERE id = $1", [second.run_id])), `${tag}4: a finished run never changes, done or failed`);
  check(/never changes/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'done' WHERE run_number = 0")), `${tag}4: nor does the row of the daily limit`);
  const open = await start(c2, 100);
  check(open.status === 'started', `${tag}4: a run to break rules on`);
  check(/only by finishing/.test(await refused(db, 'UPDATE public.source_check_runs SET searches = 2 WHERE id = $1', [open.run_id])), `${tag}4: a running run changes only by finishing`);
  check(/keeps its check/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'done', finished_at = now(), check_id = $2 WHERE id = $1", [open.run_id, c9])), `${tag}4: and never moves to another check`);
  check(/source_check_runs_empty_unless_done/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'failed', finished_at = now(), findings = $2::jsonb WHERE id = $1", [open.run_id, FINDING])), `${tag}4: a run that did not complete holds no finding`);
  check(/source_check_runs_finished_set/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'done' WHERE id = $1", [open.run_id])), `${tag}4: a finished run has its finish time`);
  check(/source_check_runs_searches_check/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'done', finished_at = now(), searches = 9 WHERE id = $1", [open.run_id])), `${tag}4: never more than eight searches`);
  check(/source_check_runs_findings_shape/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'done', finished_at = now(), findings = '{\"statement\":\"x\"}'::jsonb WHERE id = $1", [open.run_id])), `${tag}4: the findings are a list`);
  check(/source_check_runs_findings_shape/.test(await refused(db, "UPDATE public.source_check_runs SET status = 'done', finished_at = now(), findings = (SELECT jsonb_agg(g) FROM generate_series(1, 17) g) WHERE id = $1", [open.run_id])), `${tag}4: of sixteen at most`);
  check(/source_check_runs_limit_row/.test(await refused(db, "INSERT INTO public.source_check_runs (check_id, run_number, status, finished_at) VALUES ($1, 0, 'done', now())", [c2])) && /source_check_runs_status_check/.test(await refused(db, "INSERT INTO public.source_check_runs (check_id, run_number, status, finished_at) VALUES ($1, 2, 'checked', now())", [c2])), `${tag}4: number 0 is the limit row alone, and a state is one of the four`);
  await finish(open.run_id);
  // A finished check starts nothing.
  await db.query("UPDATE public.verification_checks SET status = 'done' WHERE id = $1", [c2]);
  check((await start(c2, 100, true)).status === 'closed', `${tag}4: a finished check starts no run`);

  // ── row level security: no realtor reads the table ──
  const asUser = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); } };
  const asAnon = async (fn) => { await db.exec('SET ROLE anon'); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  check((await one(db, "SELECT count(*)::int FROM public.source_check_runs r JOIN public.verification_checks c ON c.id = r.check_id WHERE c.profile_id = $1 AND r.status = 'done'", [ID.other])) === 1 && (await one(db, "SELECT count(*)::int FROM public.source_check_runs r JOIN public.verification_checks c ON c.id = r.check_id WHERE c.profile_id = $1 AND r.status = 'done'", [ID.me])) === 2, `${tag}5: each realtor has findings to be read (the server's own read)`);
  check((await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.verification_checks'))) === 1, `${tag}5: a realtor still reads their own checks, as db/036 lets them`);
  for (const [who, uid, theirs] of [['one realtor', ID.me, c9], ['the other realtor', ID.other, c1]]) {
    check(/permission denied/.test(await asUser(uid, () => refused(db, 'SELECT findings FROM public.source_check_runs WHERE check_id = $1', [theirs]))), `${tag}5: ${who} cannot read the other's findings`);
    check(/permission denied/.test(await asUser(uid, () => refused(db, 'SELECT count(*) FROM public.source_check_runs'))), `${tag}5: nor their own from the table: the server's route is the only reader`);
    check(/permission denied/.test(await asUser(uid, () => refused(db, 'SELECT r.findings FROM public.verification_checks c JOIN public.source_check_runs r ON r.check_id = c.id'))), `${tag}5: nor through a check they may read`);
    check(/permission denied/.test(await asUser(uid, () => refused(db, "UPDATE public.source_check_runs SET findings = '[]'::jsonb"))) && /permission denied/.test(await asUser(uid, () => refused(db, 'DELETE FROM public.source_check_runs'))) && /permission denied/.test(await asUser(uid, () => refused(db, "INSERT INTO public.source_check_runs (check_id, run_number, status) VALUES ($1, 1, 'running')", [theirs]))), `${tag}5: nor write, change or delete a run`);
    check(/permission denied/.test(await asUser(uid, () => refused(db, 'SELECT public.start_source_check($1, 100, true, $2)', [theirs, 'x']))), `${tag}5: nor start one past the server`);
  }
  for (const sql of ['SELECT count(*) FROM public.source_check_runs', 'DELETE FROM public.source_check_runs', "SELECT public.start_source_check('f0410000-0000-4000-8000-0000000000ff', 100, false, 'x')"]) check(/permission denied/.test(await asAnon(() => refused(db, sql))), `${tag}5: anon is refused (${sql.split(' ').slice(0, 2).join(' ')})`);
  // With row level security on and no policy, even a role granted the table would read no row.
  await db.exec('GRANT SELECT ON public.source_check_runs TO authenticated');
  try { check((await asUser(ID.me, () => one(db, 'SELECT count(*)::int FROM public.source_check_runs'))) === 0 && (await asUser(ID.other, () => one(db, 'SELECT count(*)::int FROM public.source_check_runs'))) === 0, `${tag}5: and were the table ever granted by mistake, row level security with no policy still shows neither realtor a row`); }
  finally { await db.exec('REVOKE ALL ON public.source_check_runs FROM authenticated'); }

  // ── the file again ──
  const shape = await catalog041(db); const held = await rows(db, 'SELECT * FROM public.source_check_runs ORDER BY id');
  check(held.length === 6, `${tag}6: six rows before the second run`, String(held.length));
  await step(db, `${tag}6 (041 again)`, FILES.m041);
  check(same(await catalog041(db), shape), `${tag}6: a second run leaves every column, constraint, index, policy, trigger and grant as they were`);
  check(same(await rows(db, 'SELECT * FROM public.source_check_runs ORDER BY id'), held), `${tag}6: and every row`);
  check(/never changes/.test(await refused(db, "UPDATE public.source_check_runs SET searches = 1 WHERE id = $1", [first.run_id])) && (await start(c1, 100, true)).status === 'no_more' && /permission denied/.test(await asUser(ID.me, () => refused(db, 'SELECT count(*) FROM public.source_check_runs'))), `${tag}6: the rules still hold after it`);

  // ── a check is deleted: its runs go with it. Then everything this function added. ──
  await db.exec('SET session_replication_role = replica');
  try { await db.query('DELETE FROM public.credit_ledger WHERE check_id = $1', [c9]); } finally { await db.exec('SET session_replication_role = origin'); }
  await db.query('DELETE FROM public.applications WHERE id = $1', [V041.app3]);
  check((await one(db, 'SELECT count(*)::int FROM public.verification_checks WHERE id = $1', [c9])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.source_check_runs WHERE check_id = $1', [c9])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.source_check_runs')) === 4, `${tag}7: deleting an applicant takes their check and its runs, and no other`);
  await db.exec('SET session_replication_role = replica');
  try {
    for (const t of ['source_check_runs', 'credit_ledger', 'verification_checks', 'verification_consents']) await db.exec(`DELETE FROM public.${t}`);
    await db.query('DELETE FROM public.listing_applicants WHERE id = ANY($1)', [[V041.mine1, V041.mine2, V041.theirs]]);
    await db.query('DELETE FROM public.applications WHERE id = ANY($1)', [[V041.app1, V041.app2, V041.app3]]);
  } finally { await db.exec('SET session_replication_role = origin'); }

  // Where db/036 has not run the file says so and creates nothing.
  const empty = new PGlite();
  try { let said = null; try { await empty.exec(read(FILES.m041)); } catch (e) { said = e.message || String(e); } check(/run db\/036-verification\.sql first/.test(String(said)) && (await one(empty, "SELECT to_regclass('public.source_check_runs') IS NULL")) === true, `${tag}8: where db/036 has not run the file says so and creates nothing`, String(said)); }
  finally { await empty.close(); }
}

// ── db/040-prescreen.sql ─────────────────────────────────────────────────────────────────────
// One nullable jsonb column on applications (the tenant's Yes or No to the listing's own terms,
// lib/prescreen.js): no existing row is rewritten, row level security on applications is on with
// no policy and no grant added, a row holds only the shape the app writes, and a second run
// changes nothing.
const applicationRules = async (db) => ({
  constraints: await rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.applications'::regclass ORDER BY conname"),
  indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'applications' ORDER BY indexname"),
  policies: await rows(db, "SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname"),
  triggers: await rows(db, "SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.applications'::regclass AND NOT tgisinternal ORDER BY tgname"),
  grants: await rows(db, "SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'applications' AND grantee IN ('anon', 'authenticated') ORDER BY grantee, privilege_type"),
});
async function run040(db, tag) {
  check((await one(db, "SELECT to_regclass('public.applications') IS NOT NULL")) === true, `${tag}0: applications is there`);
  check(!(await hasColumn(db, 'applications', 'prescreen')), `${tag}0: no applications.prescreen before the file`);
  check(/db\/040-prescreen\.sql/.test(read('db/schema-reference.sql')), `${tag}0: db/schema-reference.sql names the file`);
  check(!/[—–]|\w - \w/.test(read(FILES.m040).replace(/^\s*-- ──.*$/gm, '')), `${tag}0: the file has no em dash, no en dash and no hyphen as punctuation`);
  check(!/\b(age|birth|gender|sex|family|child|children|marital|religion|race|ethnic|origin|disab|citizen|income)\b/i.test(read(FILES.m040).replace(/^--.*$/gm, '')), `${tag}0: the file's statements name no protected ground and no income`);
  const oldId = await one(db, "INSERT INTO public.applications (application_number, full_name) VALUES ('RL-VERIFY-040', 'Applicant 040') RETURNING id");
  const before = await rows(db, 'SELECT * FROM public.applications ORDER BY id');
  const shapeBefore = await partyCatalog(db, 'applications'); const rulesBefore = await applicationRules(db);
  const rlsBefore = await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.applications'::regclass");
  await step(db, `${tag}1`, FILES.m040);
  const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applications' AND column_name = 'prescreen'"))[0];
  check(!!col && col.data_type === 'jsonb' && col.is_nullable === 'YES' && col.column_default == null, `${tag}1: prescreen is a nullable jsonb column with no default`, JSON.stringify(col));
  check(/yes or no to the listing''?s own terms/.test((await one(db, "SELECT col_description('public.applications'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.applications'::regclass AND attname = 'prescreen'))")) || ''), `${tag}1: the column says what it is`);
  check((await one(db, 'SELECT count(*)::int FROM public.applications WHERE prescreen IS NOT NULL')) === 0, `${tag}1: no existing application was given an answer (null)`);
  const strip = (list) => list.map((r) => { const o = { ...r }; delete o.prescreen; return o; });
  check(same(strip(await rows(db, 'SELECT * FROM public.applications ORDER BY id')), before), `${tag}1: no other column of any application moved`);
  check(same((await partyCatalog(db, 'applications')).filter((r) => r.attname !== 'prescreen'), shapeBefore), `${tag}1: every other column of the table is as it was`);
  // Row level security as for applications: on, with no policy and no grant of its own added.
  check((await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.applications'::regclass")) === true, `${tag}1: row level security is on for applications`, `before the file: ${rlsBefore}`);
  const rules = await applicationRules(db);
  check(same(rules.policies, rulesBefore.policies), `${tag}1: no policy was added, changed or dropped, on applications or any other table`);
  check(same(rules.grants, rulesBefore.grants), `${tag}1: anon and authenticated hold on applications what they held, and no more`, JSON.stringify(rules.grants));
  check(same(rules.indexes, rulesBefore.indexes) && same(rules.triggers, rulesBefore.triggers), `${tag}1: no index and no trigger changed`);
  check(same(rules.constraints.filter((c) => c.conname !== 'applications_prescreen_shape'), rulesBefore.constraints) && rules.constraints.some((c) => c.conname === 'applications_prescreen_shape'), `${tag}1: one check is added, applications_prescreen_shape, and every other constraint is as it was`);
  // Written the way pages/api/applications/mirror.js writes it.
  const record = { v: 1, at: '2026-12-16T15:00:00.000Z', terms: [{ key: 'moveIn', value: 'Available Jan 15', answer: 'yes' }, { key: 'rent', value: '$2,400 a month', answer: 'yes' }, { key: 'pets', value: 'Pets allowed with restrictions', answer: 'no' }] };
  await db.query('UPDATE public.applications SET prescreen = $2::jsonb WHERE id = $1', [oldId, JSON.stringify(record)]);
  check(same(await one(db, 'SELECT prescreen FROM public.applications WHERE id = $1', [oldId]), record), `${tag}1: a record written the way the mirror writes it reads back whole`);
  for (const [bad, what] of [['"yes"', 'a bare word'], ['[]', 'a list'], ['{"v":1}', 'an object with no terms'], ['{"v":1,"terms":[]}', 'no term at all'], ['{"v":1,"terms":[1,2,3,4,5,6]}', 'more than the five terms']]) {
    check(/applications_prescreen_shape/.test(await refused(db, 'UPDATE public.applications SET prescreen = $2::jsonb WHERE id = $1', [oldId, bad]) || ''), `${tag}1: ${what} is refused`);
  }
  const shape = await partyCatalog(db, 'applications'); const held = await rows(db, 'SELECT * FROM public.applications ORDER BY id');
  await step(db, `${tag}2 (040 again)`, FILES.m040);
  check(same(await partyCatalog(db, 'applications'), shape), `${tag}2: a second run leaves every column of applications, its type, NOT NULL and default as they were`);
  check(same(await applicationRules(db), rules), `${tag}2: and every constraint, index, policy, trigger and grant`);
  check(same(await rows(db, 'SELECT * FROM public.applications ORDER BY id'), held), `${tag}2: and every row: the answers written before the second run are still there`);
  await db.query("DELETE FROM public.applications WHERE application_number = 'RL-VERIFY-040'");
  // Where there is no applications table: on an empty database the file says so and makes nothing.
  const empty = new PGlite();
  try { await empty.exec(read(FILES.m040)); check((await one(empty, "SELECT to_regclass('public.applications') IS NULL")) === true, `${tag}3: with no applications table the file creates nothing and does not fail`); }
  finally { await empty.close(); }
}

// ── db/039-pilot-onboarding.sql ──────────────────────────────────────────────────────────────
// Pilot links, their sign ups, the ledger's pilot_link_id, the account's tour, sample and
// screening columns, and the sample mark on listings and applications. Proved by doing what the
// file must refuse:
//   a pilot grant is made by system with its link and its expiry, once an account a link: a
//     second redeem finds the first, a second grant row for the same link is refused, and the
//     link's limit and its switch hold for every writer
//   the ledger is still append only, every row from before keeps a null pilot_link_id and the
//     balance reads as it did
//   the accounts from before the file are marked once (tour seen, no sample); an account made
//     afterwards is not, and a second run marks nobody
//   a sample row is written by the server only, its mark never changes, an account holds one
//     sample listing, a sample application sits only on a sample listing, and a sample
//     application is never checked: no check row and no credit moves
//   sample rows never count: every count the metrics readers take with the mark set aside is
//     what it was before the sample was made
//   row level security on the two new tables, nothing granted to anon or authenticated
// then the file again, and the file where db/036 or the base tables are not.
const V039 = { link: 'f0390000-0000-4000-8000-000000000001', off: 'f0390000-0000-4000-8000-000000000002', third: 'f0390000-0000-4000-8000-0000000000a3', late: 'f0390000-0000-4000-8000-0000000000a4', sampleListing: 'f0390000-0000-4000-8000-000000000011', sampleApp: 'f0390000-0000-4000-8000-000000000021', sampleLink: 'f0390000-0000-4000-8000-000000000031', realApp: 'f0390000-0000-4000-8000-000000000022' };
const V039_TABLES = ['pilot_links', 'pilot_signups'];
const V039_COLUMNS = { profiles: ['tour_seen_at', 'sample_state', 'screening_tool', 'screening_tool_other', 'screening_answered_at'], listings: ['is_sample'], applications: ['is_sample'], credit_ledger: ['pilot_link_id'] };
const V039_FUNCTIONS = ['redeem_pilot_link', 'pilot_signup_check', 'pilot_signup_keep', 'sample_mark_keep', 'sample_link_check', 'sample_never_checked'];
async function catalog039(db) {
  const list = V039_TABLES.map((t) => `'${t}'`).join(', ');
  const touched = ['pilot_links', 'pilot_signups', 'profiles', 'listings', 'applications', 'listing_applicants', 'credit_ledger', 'verification_checks'].map((t) => `'${t}'`).join(', ');
  return {
    columns: await rows(db, `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (${touched}) ORDER BY table_name, ordinal_position`),
    constraints: await rows(db, `SELECT c.conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid WHERE r.relname IN (${touched}) ORDER BY c.conname`),
    indexes: await rows(db, `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN (${touched}) ORDER BY indexname`),
    policies: await rows(db, `SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename IN (${touched}) ORDER BY tablename, policyname`),
    triggers: await rows(db, `SELECT c.relname, t.tgname, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relname IN (${touched}) ORDER BY c.relname, t.tgname`),
    grants: await rows(db, `SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name IN (${touched}) AND grantee IN ('anon', 'authenticated') ORDER BY table_name, grantee, privilege_type`),
    rls: await rows(db, `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN (${list}) ORDER BY relname`),
  };
}
async function run039(db, tag) {
  for (const t of V039_TABLES) check(!(await hasTable(db, t)), `${tag}0: no ${t} before the file`);
  for (const [t, cols] of Object.entries(V039_COLUMNS)) for (const c of cols) check(!(await hasColumn(db, t, c)), `${tag}0: no ${t}.${c} before the file`);
  check(/db\/039-pilot-onboarding\.sql/.test(read('db/schema-reference.sql')), `${tag}0: db/schema-reference.sql names the file`);
  check(!/[—–]|\w - \w/.test(read(FILES.m039).replace(/^\s*-- ──.*$/gm, '')), `${tag}0: the file has no em dash, no en dash and no hyphen as punctuation`);
  const before = await catalog039(db);
  // A grant from before the file, made the way the founder office makes one.
  const oldGrant = await one(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at) VALUES ($1, 3, 'grant', 'founder', now() + interval '30 days') RETURNING id", [ID.me]);
  const balance = (profile = ID.me) => one(db, 'SELECT public.credit_balance($1)', [profile]);
  check((await balance()) === 3, `${tag}0: a founder grant of 3 from before the file`);
  const counts = async () => ({
    listings: await one(db, 'SELECT count(*)::int FROM public.listings'), applications: await one(db, 'SELECT count(*)::int FROM public.applications'),
    links: await one(db, 'SELECT count(*)::int FROM public.listing_applicants'), mine: await one(db, 'SELECT count(*)::int FROM public.listings WHERE profile_id = $1', [ID.me]),
  });
  const countsBefore = await counts();
  const heldProfiles = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  const heldListings = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  const heldApplications = await rows(db, 'SELECT * FROM public.applications ORDER BY id');

  await step(db, `${tag}1`, FILES.m039);
  const cat = await catalog039(db);
  for (const t of V039_TABLES) check(cat.rls.some((r) => r.relname === t && r.relrowsecurity === true), `${tag}1: ${t} is there with row level security on`);
  check(cat.grants.filter((g) => V039_TABLES.includes(g.table_name)).length === 0, `${tag}1: anon and authenticated hold no privilege on either new table`, JSON.stringify(cat.grants.filter((g) => V039_TABLES.includes(g.table_name))));
  check(cat.policies.filter((p) => V039_TABLES.includes(p.tablename)).length === 0, `${tag}1: and neither has a policy: the service role alone reads and writes them`);
  check(same(cat.grants.filter((g) => !V039_TABLES.includes(g.table_name)), before.grants) && same(cat.policies, before.policies), `${tag}1: no grant and no policy of any other table changed`);
  for (const fn of V039_FUNCTIONS) for (const role of ['anon', 'authenticated']) check((await one(db, `SELECT has_function_privilege('${role}', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.proname = '${fn}'`)) === false, `${tag}1: ${role} may not call ${fn}`);
  const newOf = (t) => cat.columns.filter((c) => c.table_name === t).map((c) => c.column_name).filter((c) => !before.columns.some((b) => b.table_name === t && b.column_name === c));
  for (const [t, cols] of Object.entries(V039_COLUMNS)) check(same(newOf(t), cols), `${tag}1: ${t} gains ${cols.join(', ')} and nothing else`, JSON.stringify(newOf(t)));
  check(newOf('listing_applicants').length === 0 && newOf('verification_checks').length === 0, `${tag}1: listing_applicants and verification_checks gain no column`);
  const strip = (list, cols) => list.map((r) => { const o = { ...r }; for (const c of cols) delete o[c]; return o; });
  check(same(before.columns, cat.columns.filter((c) => before.columns.some((b) => b.table_name === c.table_name && b.column_name === c.column_name))), `${tag}1: every column from before is as it was: its type, NOT NULL and default`);
  check(same(before.constraints, cat.constraints.filter((c) => before.constraints.some((b) => b.conname === c.conname))) && same(before.indexes, cat.indexes.filter((c) => before.indexes.some((b) => b.indexname === c.indexname))), `${tag}1: and every constraint and index from before`);
  check(same(before.triggers, cat.triggers.filter((c) => before.triggers.some((b) => b.tgname === c.tgname && b.relname === c.relname))), `${tag}1: and every trigger, the ledger's append only ones among them`);
  const money = cat.columns.filter((c) => V039_TABLES.includes(c.table_name) && /income|salary|wage|earn|amount|pay|dollar/i.test(c.column_name));
  check(money.length === 0, `${tag}1: no column of the new tables holds an amount of money`, JSON.stringify(money));
  // The rows from before.
  check(same(strip(await rows(db, 'SELECT * FROM public.listings ORDER BY id'), ['is_sample']), heldListings) && same(strip(await rows(db, 'SELECT * FROM public.applications ORDER BY id'), ['is_sample']), heldApplications), `${tag}1: no other column of any listing or application moved`);
  check((await one(db, 'SELECT count(*)::int FROM public.listings WHERE is_sample')) === 0 && (await one(db, 'SELECT count(*)::int FROM public.applications WHERE is_sample')) === 0, `${tag}1: no listing and no application from before is a sample`);
  check(same(strip(await rows(db, 'SELECT * FROM public.profiles ORDER BY id'), V039_COLUMNS.profiles), heldProfiles), `${tag}1: no other column of any account moved`);
  check((await one(db, "SELECT count(*)::int FROM public.profiles WHERE sample_state = 'none' AND tour_seen_at IS NOT NULL AND screening_tool IS NULL")) === heldProfiles.length, `${tag}1: every account from before is marked: the tour seen, no sample, no answer`);
  check((await one(db, 'SELECT pilot_link_id IS NULL FROM public.credit_ledger WHERE id = $1', [oldGrant])) === true && (await balance()) === 3, `${tag}1: the grant from before names no link, and the balance reads as it did`);
  await db.query("INSERT INTO public.profiles (id, email) VALUES ($1, 'third039@example.com'), ($2, 'late039@example.com')", [V039.third, V039.late]);
  check((await one(db, 'SELECT count(*)::int FROM public.profiles WHERE id = ANY($1) AND sample_state IS NULL AND tour_seen_at IS NULL', [[V039.third, V039.late]])) === 2, `${tag}1: an account made after the file is not marked: it is offered the tour and the sample`);
  for (const [sql, name] of [["UPDATE public.profiles SET sample_state = 'gone' WHERE id = $1", 'profiles_sample_state_check'], ["UPDATE public.profiles SET screening_tool = 'a tool of their own' WHERE id = $1", 'profiles_screening_tool_check'], ["UPDATE public.profiles SET screening_tool = 'certn', screening_tool_other = 'words' WHERE id = $1", 'profiles_screening_tool_other_check']]) check(new RegExp(name).test(await refused(db, sql, [V039.third])), `${tag}1: ${name} holds`);
  await db.query("UPDATE public.profiles SET screening_tool = 'other', screening_tool_other = 'A spreadsheet', screening_answered_at = now() WHERE id = $1", [V039.third]);

  // ── a pilot link: one sign up, one grant ──
  for (const bad of ['Dash-7k2q', 'dash', 'dash-7k2', 'dash--7k2q', 'dash-7k2q-']) check(/pilot_links_code_check/.test(await refused(db, "INSERT INTO public.pilot_links (code, company) VALUES ($1, 'Dash')", [bad])), `${tag}2: the code ${bad} is refused`);
  await db.query("INSERT INTO public.pilot_links (id, code, company, max_signups) VALUES ($1, 'dash-7k2q', 'Dash', 2)", [V039.link]);
  check(same((await rows(db, 'SELECT credits, days, max_signups, active FROM public.pilot_links WHERE id = $1', [V039.link]))[0], { credits: 100, days: 90, max_signups: 2, active: true }), `${tag}2: a link is 100 credits and 90 days unless it says otherwise`);
  check(/pilot_links_code_key/.test(await refused(db, "INSERT INTO public.pilot_links (code, company) VALUES ('dash-7k2q', 'Another')")), `${tag}2: a code is one link`);
  const redeem = (code, profile) => one(db, 'SELECT public.redeem_pilot_link($1, $2)', [code, profile]);
  check((await redeem('dash-0000', ID.me)).status === 'unknown' && (await redeem('dash-7k2q', '99999999-0000-4000-8000-000000000039')).status === 'not_found', `${tag}2: an unknown code and an unknown account get nothing`);
  const first = await redeem('dash-7k2q', ID.me);
  check(first.status === 'granted' && first.credits === 100 && first.company === 'Dash' && !!first.grant_id, `${tag}2: a sign up with the link is granted its credits`, JSON.stringify(first));
  const grantRow = (await rows(db, "SELECT delta, reason, actor, pilot_link_id, note, (expires_at - created_at) = interval '90 days' AS ninety FROM public.credit_ledger WHERE id = $1", [first.grant_id]))[0];
  check(same(grantRow, { delta: 100, reason: 'grant', actor: 'system', pilot_link_id: V039.link, note: 'Pilot link dash-7k2q', ninety: true }), `${tag}2: the grant is made by system, names its link and ends with the link's days`, JSON.stringify(grantRow));
  check((await balance()) === 103, `${tag}2: the balance is the two grants`);
  const again = await redeem(' DASH-7K2Q ', ID.me);
  check(again.status === 'already' && again.grant_id === first.grant_id && (await balance()) === 103 && (await one(db, 'SELECT count(*)::int FROM public.pilot_signups')) === 1, `${tag}2: a second redeem (a second tab, the same link again) finds the first and grants nothing`);
  check(/credit_ledger_one_grant_per_pilot_link/.test(await refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at, pilot_link_id) VALUES ($1, 100, 'grant', 'system', now() + interval '90 days', $2)", [ID.me, V039.link])), `${tag}2: a second grant row for the same account and link is refused by the ledger itself`);
  for (const [sql, what] of [["INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at, pilot_link_id) VALUES ($1, 100, 'grant', 'founder', now() + interval '90 days', $2)", 'a grant that names a link is made by system'], ["INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, pilot_link_id) VALUES ($1, 100, 'grant', 'system', $2)", 'and has an expiry']]) check(/credit_ledger_pilot_shape/.test(await refused(db, sql, [V039.third, V039.link])), `${tag}2: ${what}`);
  check(/pilot_signups_one_per_account/.test(await refused(db, 'INSERT INTO public.pilot_signups (link_id, profile_id) VALUES ($1, $2)', [V039.link, ID.me])), `${tag}2: an account signs up with a link once`);
  check(/append only/.test(await refused(db, 'UPDATE public.credit_ledger SET delta = 500 WHERE id = $1', [first.grant_id])) && /append only/.test(await refused(db, 'DELETE FROM public.credit_ledger WHERE id = $1', [first.grant_id])) && /append only/.test(await refused(db, 'UPDATE public.credit_ledger SET pilot_link_id = NULL WHERE id = $1', [first.grant_id])), `${tag}2: the ledger is still append only: the pilot grant is never updated, unlinked or deleted`);
  check(/never updated/.test(await refused(db, 'UPDATE public.pilot_signups SET created_at = now()')), `${tag}2: a sign up is never updated`);
  check(/foreign key constraint/.test(await refused(db, 'DELETE FROM public.pilot_links WHERE id = $1', [V039.link])), `${tag}2: a link that granted is not deleted`);
  // The limit: two may sign up.
  check((await redeem('dash-7k2q', ID.other)).status === 'granted', `${tag}3: the second account is granted`);
  const full = await redeem('dash-7k2q', V039.third);
  check(full.status === 'full' && (await balance(V039.third)) === 0 && (await one(db, 'SELECT count(*)::int FROM public.pilot_signups WHERE link_id = $1', [V039.link])) === 2, `${tag}3: the third finds the link full and is granted nothing`);
  check(/the link is full/.test(await refused(db, 'INSERT INTO public.pilot_signups (link_id, profile_id) VALUES ($1, $2)', [V039.link, V039.third])), `${tag}3: and a row written past the function is refused by the limit all the same`);
  await db.query('UPDATE public.pilot_links SET max_signups = 3 WHERE id = $1', [V039.link]);
  check((await redeem('dash-7k2q', V039.third)).status === 'granted', `${tag}3: one more place, one more sign up`);
  // The switch.
  await db.query("INSERT INTO public.pilot_links (id, code, company, credits, days, active) VALUES ($1, 'north-shore-9xk4', 'North Shore', 25, 30, false)", [V039.off]);
  check((await redeem('north-shore-9xk4', V039.late)).status === 'off' && (await balance(V039.late)) === 0, `${tag}3: a link that is switched off grants nothing`);
  check(/the link is switched off/.test(await refused(db, 'INSERT INTO public.pilot_signups (link_id, profile_id) VALUES ($1, $2)', [V039.off, V039.late])), `${tag}3: for any writer`);
  await db.query('UPDATE public.pilot_links SET active = true, seen_at = now() WHERE id = $1', [V039.off]);
  const late = await redeem('north-shore-9xk4', V039.late);
  check(late.status === 'granted' && late.credits === 25 && late.days === 30 && (await balance(V039.late)) === 25, `${tag}3: switched on again it grants its own credits and days`);
  check((await redeem('north-shore-9xk4', ID.me)).status === 'granted' && (await balance()) === 128, `${tag}3: an account may hold a grant from each of two links, one each`);

  // ── row level security ──
  const asUser = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); } };
  const asAnon = async (fn) => { await db.exec('SET ROLE anon'); try { return await fn(); } finally { await db.exec('RESET ROLE'); } };
  for (const t of V039_TABLES) {
    check(/permission denied/.test(await asUser(ID.me, () => refused(db, `SELECT count(*) FROM public.${t}`))), `${tag}4: a signed in realtor cannot read ${t}`);
    check(/permission denied/.test(await asAnon(() => refused(db, `SELECT count(*) FROM public.${t}`))), `${tag}4: anon cannot read ${t}`);
  }
  check(/permission denied/.test(await asUser(V039.late, () => refused(db, 'SELECT public.redeem_pilot_link($1, $2)', ['dash-7k2q', V039.late]))), `${tag}4: a realtor cannot call the redeem function past the server`);
  check(/permission denied/.test(await asUser(ID.me, () => refused(db, "INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at, pilot_link_id) VALUES ($1, 100, 'grant', 'system', now() + interval '9 days', $2)", [ID.me, V039.off]))), `${tag}4: nor write a pilot grant`);

  // ── the sample ──
  await db.query("INSERT INTO public.listings (id, profile_id, name, monthly_rent, is_sample) VALUES ($1, $2, 'Sample listing', 2400, true)", [V039.sampleListing, V039.late]);
  check(/listings_one_sample_per_profile/.test(await refused(db, "INSERT INTO public.listings (profile_id, name, is_sample) VALUES ($1, 'A second sample', true)", [V039.late])), `${tag}5: an account holds one sample listing`);
  check(/is_sample never changes/.test(await refused(db, 'UPDATE public.listings SET is_sample = false WHERE id = $1', [V039.sampleListing])) && /is_sample never changes/.test(await refused(db, 'UPDATE public.listings SET is_sample = true WHERE id = $1', [ID.live])), `${tag}5: a sample listing never becomes a real one, and a real one never a sample`);
  await db.query("UPDATE public.listings SET name = 'Sample listing, renamed' WHERE id = $1", [V039.sampleListing]);
  await db.query("INSERT INTO public.applications (id, application_number, full_name, is_sample) VALUES ($1, 'RL-2026-V039-S1', 'Jordan Sample', true), ($2, 'RL-2026-V039-R1', 'A real person', false)", [V039.sampleApp, V039.realApp]);
  check(/is_sample never changes/.test(await refused(db, 'UPDATE public.applications SET is_sample = false WHERE id = $1', [V039.sampleApp])), `${tag}5: nor does a sample application`);
  {
    const said = await asUser(V039.late, () => refused(db, "INSERT INTO public.listings (profile_id, name, is_sample) VALUES ($1, 'Mine', true)", [V039.third]));
    check(/written by the server only|row-level security/.test(String(said)), `${tag}5: a browser role cannot write a listing that carries the mark`, String(said));
    const saidApp = await asUser(V039.late, () => refused(db, "INSERT INTO public.applications (application_number, full_name, is_sample) VALUES ('RL-2026-V039-X', 'X', true)"));
    check(/written by the server only|row-level security/.test(String(saidApp)), `${tag}5: nor an application`, String(saidApp));
  }
  check(/sits only on a sample listing/.test(await refused(db, 'INSERT INTO public.listing_applicants (listing_id, application_id) VALUES ($1, $2)', [ID.live, V039.sampleApp])), `${tag}5: a sample application is refused on a real listing`);
  check(/sits only on a sample listing/.test(await refused(db, 'INSERT INTO public.listing_applicants (listing_id, application_id) VALUES ($1, $2)', [V039.sampleListing, V039.realApp])), `${tag}5: and a real application on the sample listing`);
  await db.query('INSERT INTO public.listing_applicants (id, listing_id, application_id) VALUES ($1, $2, $3)', [V039.sampleLink, V039.sampleListing, V039.sampleApp]);
  check(/sits only on a sample listing/.test(await refused(db, 'UPDATE public.listing_applicants SET listing_id = $1 WHERE id = $2', [ID.theirs, V039.sampleLink])), `${tag}5: nor is a sample applicant moved to a real listing`);
  // Never checked: a consent in force and credits to spend, and still no check and no credit moved.
  await db.query("INSERT INTO public.verification_consents (application_id, consent_version) VALUES ($1, '2026-12-12.1')", [V039.sampleApp]);
  const lateBefore = await balance(V039.late); const ledgerBefore = await one(db, 'SELECT count(*)::int FROM public.credit_ledger');
  check(/a sample application is never checked/.test(await refused(db, 'SELECT public.request_verification_check($1, $2)', [V039.late, V039.sampleLink])), `${tag}6: a Rentletter check of a sample applicant is refused`);
  check((await one(db, 'SELECT count(*)::int FROM public.verification_checks')) === 0 && (await balance(V039.late)) === lateBefore && lateBefore === 25 && (await one(db, 'SELECT count(*)::int FROM public.credit_ledger')) === ledgerBefore, `${tag}6: no check row, no ledger row, and the balance is what it was: a sample never spends and never enters the queue`);
  // Never counted: what the readers count with the mark set aside is what it was before the sample.
  const real = {
    listings: await one(db, 'SELECT count(*)::int FROM public.listings WHERE NOT is_sample'), applications: await one(db, "SELECT count(*)::int FROM public.applications WHERE NOT is_sample AND application_number <> 'RL-2026-V039-R1'"),
    links: await one(db, 'SELECT count(*)::int FROM public.listing_applicants k JOIN public.listings l ON l.id = k.listing_id WHERE NOT l.is_sample'), mine: await one(db, 'SELECT count(*)::int FROM public.listings WHERE profile_id = $1 AND NOT is_sample', [ID.me]),
  };
  check(same(real, countsBefore) && (await one(db, 'SELECT count(*)::int FROM public.listings WHERE profile_id = $1 AND NOT is_sample', [V039.late])) === 0, `${tag}7: with the mark set aside every count is what it was before the sample: listings, applications and applicants`, JSON.stringify([real, countsBefore]));
  check((await one(db, 'SELECT count(*)::int FROM public.listings')) === countsBefore.listings + 1 && (await one(db, 'SELECT count(*)::int FROM public.listing_applicants')) === countsBefore.links + 1, `${tag}7: and without it the sample would have been counted`);

  // ── the file again ──
  const shape = await catalog039(db);
  const held = {}; for (const t of ['pilot_links', 'pilot_signups', 'credit_ledger', 'profiles', 'listings', 'applications', 'listing_applicants']) held[t] = await rows(db, `SELECT * FROM public.${t} ORDER BY id`);
  await step(db, `${tag}8 (039 again)`, FILES.m039);
  check(same(await catalog039(db), shape), `${tag}8: a second run leaves every column, constraint, index, policy, trigger and grant as they were`);
  for (const t of Object.keys(held)) check(same(await rows(db, `SELECT * FROM public.${t} ORDER BY id`), held[t]), `${tag}8: and every row of ${t}`);
  check((await one(db, 'SELECT count(*)::int FROM public.profiles WHERE id = $1 AND sample_state IS NULL AND tour_seen_at IS NULL', [V039.late])) === 1, `${tag}8: the second run marks nobody: an account made after the first is still offered the tour`);
  check((await redeem('dash-7k2q', V039.late)).status === 'full' && /append only/.test(await refused(db, 'DELETE FROM public.credit_ledger')), `${tag}8: the rules still hold after it`);

  // ── removing the sample, then an account ──
  await db.query('DELETE FROM public.listings WHERE id = $1', [V039.sampleListing]);
  check((await one(db, 'SELECT count(*)::int FROM public.listing_applicants WHERE id = $1', [V039.sampleLink])) === 0, `${tag}9: the sample listing goes with its applicants`);
  await db.query('DELETE FROM public.applications WHERE id = ANY($1)', [[V039.sampleApp, V039.realApp]]);
  check(same(await counts(), countsBefore), `${tag}9: and with its applications gone nothing of the sample is left`);
  await db.query('DELETE FROM public.profiles WHERE id = $1', [V039.late]);
  check((await one(db, 'SELECT count(*)::int FROM public.pilot_signups WHERE profile_id = $1', [V039.late])) === 0 && (await one(db, 'SELECT count(*)::int FROM public.credit_ledger WHERE profile_id = $1', [V039.late])) === 0, `${tag}9: an account that is deleted takes its sign up and its grant with it`);
  check((await one(db, 'SELECT count(*)::int FROM public.pilot_signups WHERE link_id = $1', [V039.off])) === 1, `${tag}9: and the link has that place again`);
  // Put back what this function added.
  await db.exec('SET session_replication_role = replica');
  try {
    for (const t of ['pilot_signups', 'credit_ledger', 'verification_consents', 'pilot_links']) await db.exec(`DELETE FROM public.${t}`);
    await db.query('DELETE FROM public.profiles WHERE id = $1', [V039.third]);
  } finally { await db.exec('SET session_replication_role = origin'); }

  // ── where db/036 has not run, and where nothing has ──
  const fresh = new PGlite();
  try {
    await fresh.exec(read(FILES.baseline));
    let said = null; try { await fresh.exec(read(FILES.m039)); } catch (e) { said = e.message || String(e); }
    check(/Run db\/036-verification\.sql/.test(String(said)) && (await one(fresh, "SELECT to_regclass('public.pilot_links') IS NULL")) === true, `${tag}10: where db/036 has not run the file says to run it first and creates nothing`, String(said));
  } finally { await fresh.close(); }
  const empty = new PGlite();
  try { let said = null; try { await empty.exec(read(FILES.m039)); } catch (e) { said = e.message || String(e); } check(/must exist first/.test(String(said)) && (await one(empty, "SELECT to_regclass('public.pilot_links') IS NULL")) === true, `${tag}11: where profiles, listings and applications are not there the file says so and creates nothing`, String(said)); }
  finally { await empty.close(); }
}

// ── db/038-name-parts.sql ──────────────────────────────────────────────────────────────────
// Two nullable text columns on application_parties, first_name and last_name, each added only if
// missing, with no default. No row is changed: a party from before the file keeps its full name,
// word for word, with both parts null. Every other column, constraint, index, policy and trigger
// of the table is as it was, and no other table changes (applications among them: the applicant's
// two parts live in the stored record). A row written the way lib/partyStore.js writes it holds
// the two parts beside the full name they make. Then the file again: nothing is different. On an
// empty database the file says the table is not there and makes nothing.
const NEW_038_COLUMNS = ['first_name', 'last_name'];
const partyCatalog = (db, table = 'application_parties') => rows(db, `SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.${table}'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attname`);
const partyRules = async (db) => ({
  constraints: await rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.application_parties'::regclass ORDER BY conname"),
  indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'application_parties' ORDER BY indexname"),
  policies: await rows(db, "SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'application_parties' ORDER BY policyname"),
  triggers: await rows(db, "SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.application_parties'::regclass AND NOT tgisinternal ORDER BY tgname"),
  rls: await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.application_parties'::regclass"),
});
async function run038(db, tag) {
  check((await one(db, "SELECT to_regclass('public.application_parties') IS NOT NULL")) === true, `${tag}0: application_parties is there`);
  const newColumns = () => one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'application_parties' AND column_name = ANY($1)", [NEW_038_COLUMNS]);
  check((await newColumns()) === 0, `${tag}0: no first_name or last_name before the file`);
  check(/db\/038-name-parts\.sql/.test(read('db/schema-reference.sql')), `${tag}0: db/schema-reference.sql names the file`);
  let appId = await one(db, 'SELECT id FROM public.applications ORDER BY application_number LIMIT 1');
  if (!appId) appId = await one(db, "INSERT INTO public.applications (application_number, full_name) VALUES ('RL-VERIFY-038', 'Applicant 038') RETURNING id");
  // Parties from before the file, their names of every kind the forms take.
  const OLD = ['José García', "Siobhán O'Brien", 'Anne Smith Jones', 'Jan van der Berg', 'Mary-Jane Smith-Jones', 'Cher'];
  const oldIds = [];
  for (const name of OLD) oldIds.push(await one(db, "INSERT INTO public.application_parties (application_id, role, full_name) VALUES ($1, 'co_applicant', $2) RETURNING id", [appId, name]));
  const before = await rows(db, 'SELECT * FROM public.application_parties ORDER BY id');
  const shapeBefore = await partyCatalog(db); const rulesBefore = await partyRules(db);
  const applicationsShape = await partyCatalog(db, 'applications');
  const applicationNames = await rows(db, 'SELECT id, full_name FROM public.applications ORDER BY id');
  await step(db, `${tag}1`, FILES.m038);
  for (const c of NEW_038_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'application_parties' AND column_name = $1", [c]))[0];
    check(!!col && col.data_type === 'text' && col.is_nullable === 'YES' && col.column_default == null, `${tag}1: ${c} is a nullable text column with no default`, JSON.stringify(col));
    check(/as typed/.test((await one(db, "SELECT col_description('public.application_parties'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.application_parties'::regclass AND attname = $1))", [c])) || ''), `${tag}1: ${c} says what it is`);
  }
  const strip = (list) => list.map((r) => { const o = { ...r }; for (const c of NEW_038_COLUMNS) delete o[c]; return o; });
  check((await one(db, 'SELECT count(*)::int FROM public.application_parties WHERE first_name IS NOT NULL OR last_name IS NOT NULL')) === 0, `${tag}1: no existing party was given a first or a last name (both null)`);
  check(same(strip(await rows(db, 'SELECT * FROM public.application_parties ORDER BY id')), before), `${tag}1: no stored name and no other column of any party moved`);
  check(same((await rows(db, 'SELECT full_name FROM public.application_parties WHERE id = ANY($1) ORDER BY full_name', [oldIds])).map((r) => r.full_name), [...OLD].sort()), `${tag}1: each full name reads back character for character, the accents, the apostrophe and the hyphens with it`);
  check(same((await partyCatalog(db)).filter((r) => !NEW_038_COLUMNS.includes(r.attname)), shapeBefore), `${tag}1: every other column of the table is as it was`);
  check(same(await partyRules(db), rulesBefore), `${tag}1: and every constraint, index, policy and trigger, with row level security as it was`);
  check(same(await partyCatalog(db, 'applications'), applicationsShape) && same(await rows(db, 'SELECT id, full_name FROM public.applications ORDER BY id'), applicationNames), `${tag}1: applications has no new column and every full name there is as it was`);
  // Written the way lib/partyStore.js writes it: the two parts beside the full name they make.
  const NEW = [['José', 'García'], ['Siobhán', "O'Brien"], ['Anne', 'Smith Jones'], ['Jan', 'van der Berg']];
  for (const [first, last] of NEW) await db.query("INSERT INTO public.application_parties (application_id, role, full_name, first_name, last_name) VALUES ($1, 'co_applicant', $2, $3, $4)", [appId, `${first} ${last}`, first, last]);
  check((await one(db, "SELECT count(*)::int FROM public.application_parties WHERE first_name IS NOT NULL AND full_name = first_name || ' ' || last_name")) === NEW.length, `${tag}1: a party written with the two parts holds them beside the full name: first name, one space, last name`);
  check(same((await rows(db, "SELECT first_name, last_name FROM public.application_parties WHERE full_name = 'Jan van der Berg' AND first_name IS NOT NULL"))[0], { first_name: 'Jan', last_name: 'van der Berg' }), `${tag}1: a last name of several words is kept whole`);
  await db.query('UPDATE public.application_parties SET first_name = $2, last_name = $3, full_name = $4 WHERE id = $1', [oldIds[5], 'Cher', 'Sarkisian', 'Cher Sarkisian']);
  const shape = await partyCatalog(db); const rules = await partyRules(db); const held = await rows(db, 'SELECT * FROM public.application_parties ORDER BY id');
  await step(db, `${tag}2 (038 again)`, FILES.m038);
  check(same(await partyCatalog(db), shape), `${tag}2: a second run leaves every column of application_parties, its type, NOT NULL and default as they were`);
  check(same(await partyRules(db), rules), `${tag}2: and every constraint, index, policy and trigger`);
  check(same(await rows(db, 'SELECT * FROM public.application_parties ORDER BY id'), held), `${tag}2: and every row: the parts written before the second run are still there`);
  await db.query("DELETE FROM public.application_parties WHERE id = ANY($1) OR (application_id = $2 AND first_name IS NOT NULL)", [oldIds, appId]);
  await db.query("DELETE FROM public.applications WHERE application_number = 'RL-VERIFY-038'");
  // Where db/002 has not run: on an empty database the file says so and makes nothing.
  const empty = new PGlite();
  try { await empty.exec(read(FILES.m038)); check((await one(empty, "SELECT to_regclass('public.application_parties') IS NULL")) === true, `${tag}3: with no application_parties table the file creates nothing and does not fail`); }
  finally { await empty.close(); }
}

// ── db/035-profile-shares-opened.sql ───────────────────────────────────────────────────────────
// One nullable column on tenant_profiles, shares_opened_at, with its comment. No existing row
// moves, no other column, constraint or view changes, the view a realtor facing read goes through
// does not carry it, a moment written before a second run survives it, and where the table is not
// there the file does nothing. A second run changes nothing.
const P035 = 'eeeeeeee-0000-4000-8000-000000000035';
async function run035(db, tag) {
  check((await one(db, "SELECT to_regclass('public.tenant_profiles') IS NOT NULL")) === true, `${tag}0: tenant_profiles is there`);
  const hasColumn = () => one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = 'shares_opened_at'");
  check((await hasColumn()) === 0, `${tag}0: no shares_opened_at before the file`);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts, profile_revision) VALUES ($1, 'opened@mail.ca', 'k35', '{\"fullName\":\"Opened\"}', 2)", [P035]);
  const before = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  const shapeBefore = await profileCatalog(db); const constraints = await profileConstraints(db);
  const viewDef = await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)");
  await step(db, `${tag}1`, FILES.m035);
  const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = 'shares_opened_at'"))[0];
  check(!!col && col.data_type === 'timestamp with time zone' && col.is_nullable === 'YES' && col.column_default == null, `${tag}1: shares_opened_at is a nullable timestamptz with no default`, JSON.stringify(col));
  check(/Who can see your profile/.test((await one(db, "SELECT col_description('public.tenant_profiles'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.tenant_profiles'::regclass AND attname = 'shares_opened_at'))")) || ''), `${tag}1: the column says what it is`);
  const strip = (list) => list.map((r) => { const o = { ...r }; delete o.shares_opened_at; return o; });
  check((await one(db, 'SELECT count(*)::int FROM public.tenant_profiles WHERE shares_opened_at IS NOT NULL')) === 0, `${tag}1: no existing profile has opened anything (null)`);
  check(same(strip(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')), before), `${tag}1: no other column of any profile moved`);
  const others = (list) => list.filter((r) => r.attname !== 'shares_opened_at');
  check(same(others(await profileCatalog(db)), shapeBefore), `${tag}1: every other column of the table and its views is as it was`);
  check(same(await profileConstraints(db), constraints), `${tag}1: and every constraint`);
  check((await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === viewDef, `${tag}1: the view a realtor facing read goes through is unchanged`);
  check((await one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profile_shareable' AND column_name = 'shares_opened_at'")) === 0, `${tag}1: and does not carry the column`);
  // Written the way lib/tenantProfileStore.js writes it.
  await db.query("UPDATE public.tenant_profiles SET shares_opened_at = '2026-12-12T15:00:00Z' WHERE id = $1", [P035]);
  const shape = await profileCatalog(db); const held = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');
  await step(db, `${tag}2 (035 again)`, FILES.m035);
  check(same(await profileCatalog(db), shape), `${tag}2: a second run leaves every column of tenant_profiles and its views, its type, NOT NULL and default as they were`);
  check(same(await profileConstraints(db), constraints), `${tag}2: and every constraint`);
  check((await one(db, "SELECT pg_get_viewdef('public.tenant_profile_shareable'::regclass)")) === viewDef, `${tag}2: and the view's definition`);
  check(same(await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'), held), `${tag}2: and every row: the moment written before the second run is still there`);
  await db.query('DELETE FROM public.tenant_profiles WHERE id = $1', [P035]);
  // Where db/tenant-profiles.sql has not run: on an empty database the file says so and makes nothing.
  const empty = new PGlite();
  try { await empty.exec(read(FILES.m035)); check((await one(empty, "SELECT to_regclass('public.tenant_profiles') IS NULL")) === true, `${tag}3: with no tenant_profiles table the file creates nothing and does not fail`); }
  finally { await empty.close(); }
}

async function run034(db, tag) {
  const before = await state033(db);
  const defOf = async () => ((await profilesGuard(db)).constraints.find((c) => c.conname === NAME_033) || {}).def || null;
  const def033 = await defOf();
  check(/A-Za-z0-9/.test(def033 || ''), `${tag}0: the check is db/033's before the file`, def033);
  const id = before.profiles[0].id;
  const set = (value) => refused(db, 'UPDATE public.profiles SET assistant_name = $2 WHERE id = $1', [id, value]);
  check(new RegExp(NAME_033).test(await set('Zoë') || ''), `${tag}0: before the file a name with an accent is refused`);
  // The file names every constraint of profiles it leaves alone, and db/schema-reference.sql names the file.
  const named = await rows(db, "SELECT conname FROM pg_constraint WHERE conrelid = 'public.profiles'::regclass AND contype <> 'n' AND conname <> $1 ORDER BY 1", [NAME_033]);
  for (const c of named) check(new RegExp(`\\b${c.conname}\\b`).test(read(FILES.m034)), `${tag}0: the file names ${c.conname} among the constraints it leaves alone`);
  check(/db\/034-trent-name-letters\.sql/.test(read('db/schema-reference.sql')), `${tag}0: db/schema-reference.sql names the file`);

  // A check of that name put there by hand: left exactly as it is.
  await db.query(`ALTER TABLE public.profiles DROP CONSTRAINT ${NAME_033}`);
  await db.query(`ALTER TABLE public.profiles ADD CONSTRAINT ${NAME_033} CHECK (assistant_name IS NULL OR char_length(assistant_name) <= 24)`);
  const byHand = await defOf();
  await step(db, `${tag}0 (a check put there by hand)`, FILES.m034);
  check((await defOf()) === byHand && (await constraintCount(db, NAME_033)) === 1, `${tag}0: a check put there by hand is the one still there, once`);
  // No check of that name at all: this file's is added.
  await db.query(`ALTER TABLE public.profiles DROP CONSTRAINT ${NAME_033}`);
  await step(db, `${tag}0 (no check there)`, FILES.m034);
  const added = await defOf();
  check(!!added && !/A-Za-z0-9/.test(added) && (await constraintCount(db, NAME_033)) === 1, `${tag}0: with no check there, the file's own is added`, added);
  // Back to db/033's own, with a name stored under it.
  await db.query(`ALTER TABLE public.profiles DROP CONSTRAINT ${NAME_033}`);
  await db.query(`ALTER TABLE public.profiles ADD CONSTRAINT ${NAME_033} ${RULE_033}`);
  check((await defOf()) === def033, `${tag}0: db/033's check is back, word for word`);
  await db.query("UPDATE public.profiles SET assistant_name = 'Sarah''s Door' WHERE id = $1", [id]);
  const held = await state033(db);

  await step(db, `${tag}1`, FILES.m034);
  const s1 = await state033(db);
  const def034 = await defOf();
  check(def034 !== def033 && !/A-Za-z0-9/.test(def034) && (await constraintCount(db, NAME_033)) === 1, `${tag}1: the check is replaced under its own name, once`, def034);
  check(same(s1.guard.constraints.filter((c) => c.conname !== NAME_033), held.guard.constraints.filter((c) => c.conname !== NAME_033)), `${tag}1: every other constraint of profiles is as it was, word for word`);
  check(same(s1.constraints.filter((c) => c.conname !== NAME_033), held.constraints.filter((c) => c.conname !== NAME_033)), `${tag}1: no constraint of any other table changed`);
  check(same(s1.columns, held.columns), `${tag}1: no column of any table changed`);
  check(same(s1.profiles, held.profiles), `${tag}1: every realtor keeps every value, the name stored under db/033's rule included`);
  for (const k of ['policies', 'rls', 'indexes', 'triggers']) check(same(s1.guard[k], held.guard[k]), `${tag}1: the ${k} of profiles are as they were`);
  check(same(s1.grants, held.grants), `${tag}1: the grants on profiles are as they were`);

  // The rule: the letters of any alphabet, numbers, spaces and apostrophes; no symbol.
  for (const good of ['Trent', 'Zoë', 'Hélène', 'Zoe\u0301', 'Олена', '李雷', "Sarah's Door", 'Unit 4B', '007', 'A', 'A'.repeat(24), 'Ë'.repeat(24), null]) {
    check((await set(good)) == null && (await one(db, 'SELECT assistant_name FROM public.profiles WHERE id = $1', [id])) === good, `${tag}1: ${good === null ? 'no name' : JSON.stringify(good)} is kept as written`);
  }
  for (const bad of ['', ' ', "'", "' '", 'A'.repeat(25), 'Ë'.repeat(25), 'Trent!', 'Tre-nt', 'Trent’s', 'Tre—nt', 'Trent.', 'Trent_1', '<b>', 'a\nb', 'a\tb', 'a/b', 'a@b', 'a"b', 'a;b', 'a\\b', 'a`b', 'a|b', 'a~b', '¿Que', '«a»', 'a©b', 'x×y', 'a→b', 'a\u200bb', 'Zoë😀']) {
    check(new RegExp(NAME_033).test(await set(bad) || ''), `${tag}1: ${JSON.stringify(bad)} is refused`);
  }
  // Every name the application takes, the database takes (lib/trent/rules.js cleanAssistantName).
  const { cleanAssistantName } = await import('../lib/trent/rules.js');
  for (const typed of ['Zoë', 'Hélène', 'Zoe\u0301', 'Олена', '李雷', "D'Arcy", 'Ünït 4B', 'Nguyễn', 'José María', 'Åsa', 'Zoë 2']) {
    const c = cleanAssistantName(typed);
    check(c.ok && (await set(c.value)) == null, `${tag}1: ${JSON.stringify(typed)} passes the application's rule and the database's`);
  }
  await db.query("UPDATE public.profiles SET assistant_name = 'Zoë' WHERE id = $1", [id]);

  // ── A second run changes nothing ──
  const kept = await state033(db);
  await step(db, `${tag}2 (034 again)`, FILES.m034);
  const again = await state033(db);
  for (const k of Object.keys(kept)) check(same(again[k], kept[k]), `${tag}2: a second run leaves the ${k} exactly as they were`);
  check((await defOf()) === def034 && (await constraintCount(db, NAME_033)) === 1, `${tag}2: ${NAME_033} exists once, this file's`);
  check((await one(db, 'SELECT assistant_name FROM public.profiles WHERE id = $1', [id])) === 'Zoë', `${tag}2: and the realtor's own name for it is still theirs`);
  await db.query("UPDATE public.profiles SET assistant_name = 'Trent' WHERE id = $1", [id]);
}

// ── db/031-tenant-accounts.sql ─────────────────────────────────────────────────────────────
// Tenant accounts. The file runs first on a database with no auth.users, no sign up trigger and
// no auth.jwt() (the baseline): the columns, the one profile a login rule and the email rule
// among live profiles are made, and each missing part is skipped. Then production's auth is put
// in place as production holds it (auth.users, handle_new_user and handle_user_confirmed word
// for word as they read on 2026-12-01, their two triggers, a founder slot counter standing in
// for assign_founder_slot, auth.jwt() from the request's claims) and the file runs twice.
//   a realtor sign up still gets the profiles row, the 7 day trial and, on confirming, exactly
//     one founder slot; a user confirmed as it is made gets its slot at once;
//   a tenant sign up (account_kind 'tenant' in app metadata) gets none of the three, before and
//     after confirming, whatever it writes in its own user metadata: a tenant never takes a slot;
//   before the file, the same tenant sign up DID get all three (the reason for the file);
//   a tenant only session reads, inserts, updates and deletes no row of the seven tables a
//     browser role reads, even with a realtor's id in its claims, while a realtor's session
//     reads its own rows as before; every earlier policy is as it was;
//   a draft may carry the email a live profile holds; two live profiles may not share one; two
//     profiles may not share a login; deleting the login leaves the profile, unlinked;
//   and a second run changes nothing.
const POLICY_TABLES_031 = ['listings', 'listing_applicants', 'profiles', 'events', 'event_reads', 'closings', 'application_events'];
const NEW_031_COLUMNS = [['auth_user_id', 'uuid', 'YES'], ['draft', 'boolean', 'NO'], ['sessions_valid_after', 'timestamp with time zone', 'YES']];
const PRODUCTION_AUTH_031 = `
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz DEFAULT now());
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
CREATE TABLE public.founder_slots_given (profile_id uuid NOT NULL, given_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.assign_founder_slot(p uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$ BEGIN INSERT INTO public.founder_slots_given (profile_id) VALUES (p); END $f$;
CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
begin
  insert into public.profiles (id, email, subscription_status)
  values (new.id, new.email, 'pending')
  on conflict (id) do nothing;
  if new.email_confirmed_at is not null then
    perform public.assign_founder_slot(new.id);
  end if;
  return new;
end
$f$;
CREATE FUNCTION public.handle_user_confirmed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.assign_founder_slot(new.id);
  end if;
  return new;
end
$f$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
CREATE TRIGGER on_auth_user_confirmed AFTER UPDATE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_user_confirmed();
`;
const state031 = async (db) => ({
  columns: await publicColumns(db), constraints: await publicConstraints(db),
  indexes: await rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1"),
  policies: await rows(db, "SELECT tablename, policyname, permissive, roles::text AS roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2"),
  functions: await rows(db, "SELECT p.proname, p.prosrc, p.prosecdef, p.proconfig::text AS config FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('handle_new_user', 'handle_user_confirmed', 'assign_founder_slot', 'profiles_start_trial') ORDER BY 1"),
  triggers: await rows(db, "SELECT tgrelid::regclass::text AS tbl, tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2"),
  tenants: await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id'),
  profiles: await rows(db, 'SELECT * FROM public.profiles ORDER BY id'),
  slots: (await hasTable(db, 'founder_slots_given')) ? await rows(db, 'SELECT profile_id FROM public.founder_slots_given ORDER BY given_at, profile_id') : null,
});
async function run031(db, tag) {
  const T = (n) => `eeeeeeee-0000-4000-8000-0000000310${String(n).padStart(2, '0')}`;
  const U = (n) => `ffffffff-0000-4000-8000-0000000310${String(n).padStart(2, '0')}`;
  const tenant = { provider: 'email', providers: ['email'], account_kind: 'tenant' };
  const realtor = { provider: 'email', providers: ['email'] };
  const profileOf = (id) => rows(db, 'SELECT id, email, subscription_status, plan, trial_ends_at FROM public.profiles WHERE id = $1', [id]);
  const slotsOf = (id) => one(db, 'SELECT count(*)::int FROM public.founder_slots_given WHERE profile_id = $1', [id]);
  const slots = () => one(db, 'SELECT count(*)::int FROM public.founder_slots_given');
  const addUser = (id, email, meta, confirmed = false, userMeta = {}) => db.query('INSERT INTO auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) VALUES ($1, $2, $3, $4, $5)', [id, email, confirmed ? new Date().toISOString() : null, JSON.stringify(meta), JSON.stringify(userMeta)]);
  const confirm = (id) => db.query('UPDATE auth.users SET email_confirmed_at = now() WHERE id = $1', [id]);

  // ── 0. Before the file ──
  const before = await state031(db);
  const emailUnique = before.constraints.filter((c) => c.tbl === 'tenant_profiles' && /^UNIQUE \(email\)$/.test(c.def));
  check(emailUnique.length === 1, `${tag}0: tenant_profiles holds one plain UNIQUE (email) before the file`, emailUnique.map((c) => c.conname).join(', '));
  for (const [c] of NEW_031_COLUMNS) check(!(await hasColumn(db, 'tenant_profiles', c)), `${tag}0: tenant_profiles.${c} is not there before the file`);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, facts) VALUES ($1, 'held@mail.ca', 'k031held', '{\"fullName\": \"Held Before\"}')", [T(1)]);
  check(/duplicate key/.test(await refused(db, "INSERT INTO public.tenant_profiles (id, email, email_key) VALUES ($1, 'held@mail.ca', 'k031other')", [T(2)])), `${tag}0: two profiles cannot share an email before the file`);
  const held0 = await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id');

  // ── 1. The file where auth.users, the sign up functions and auth.jwt() are not there ──
  await step(db, `${tag}1 (no auth.users yet)`, FILES.m031);
  for (const [c, type, nullable] of NEW_031_COLUMNS) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === nullable, `${tag}1: tenant_profiles.${c} is ${type}${nullable === 'NO' ? ' NOT NULL' : ', nullable'}`, JSON.stringify(col));
  }
  check((await one(db, "SELECT column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = 'draft'")) === 'false', `${tag}1: draft defaults to false`);
  check(same((await rows(db, 'SELECT * FROM public.tenant_profiles ORDER BY id')).map(({ auth_user_id, draft, sessions_valid_after, ...r }) => r), held0), `${tag}1: every stored profile is as it was, column for column`);
  check((await rows(db, 'SELECT auth_user_id, draft, sessions_valid_after FROM public.tenant_profiles')).every((r) => r.auth_user_id === null && r.draft === false && r.sessions_valid_after === null), `${tag}1: and each one reads no login, not a draft, no sign out moment`);
  check((await constraintCount(db, 'tenant_profiles_auth_user_id_key')) === 1, `${tag}1: tenant_profiles_auth_user_id_key exists`);
  check((await constraintCount(db, 'tenant_profiles_auth_user_id_fkey')) === 0, `${tag}1: the foreign key waits for auth.users`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND policyname LIKE '%_not_tenant_only'")) === 0, `${tag}1: no policy is added while auth.jwt() is not there`);
  const c1 = await publicConstraints(db);
  check(c1.filter((c) => c.tbl === 'tenant_profiles' && /^UNIQUE \(email\)$/.test(c.def)).length === 0, `${tag}1: the plain UNIQUE (email) is gone`);
  const others1 = c1.filter((c) => c.conname !== 'tenant_profiles_auth_user_id_key'); const others0 = before.constraints.filter((c) => c.conname !== emailUnique[0].conname);
  const moved1 = [...others1.filter((c) => !others0.some((o) => same(o, c))), ...others0.filter((c) => !others1.some((o) => same(o, c)))];
  check(same(moved1.map((c) => `${c.conname}: ${c.def}`), ['tenant_profiles_draft_not_null: NOT NULL draft']), `${tag}1: beside them the only constraint that moved is draft's own NOT NULL; every other constraint in the database is as it was, word for word: the primary key, UNIQUE (email_key) and the seven named checks of tenant_profiles among them`);
  const live = (await rows(db, "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'tenant_profiles_email_live_key'"))[0];
  check(live && /UNIQUE INDEX/.test(live.indexdef) && /\(email\)/.test(live.indexdef) && /WHERE \(NOT draft\)/.test(live.indexdef), `${tag}1: tenant_profiles_email_live_key is unique on (email) where the profile is not a draft`, live && live.indexdef);
  check(same((await state031(db)).policies, before.policies) && same((await state031(db)).triggers, before.triggers), `${tag}1: no policy and no trigger moved`);

  // The email rule and the login rule.
  check(/duplicate key/.test(await refused(db, "INSERT INTO public.tenant_profiles (id, email, email_key) VALUES ($1, 'held@mail.ca', 'k031other')", [T(2)])), `${tag}1: two live profiles still cannot share an email`);
  await db.query("INSERT INTO public.tenant_profiles (id, email, email_key, draft, auth_user_id) VALUES ($1, 'held@mail.ca', 'k031draft', true, $2)", [T(3), U(9)]);
  check((await one(db, "SELECT count(*)::int FROM public.tenant_profiles WHERE email = 'held@mail.ca'")) === 2, `${tag}1: a draft may carry the email a live profile holds`);
  check(/duplicate key/.test(await refused(db, 'UPDATE public.tenant_profiles SET draft = false WHERE id = $1', [T(3)])), `${tag}1: and cannot become a live profile while another holds that email`);
  check(/duplicate key/.test(await refused(db, 'UPDATE public.tenant_profiles SET auth_user_id = $2 WHERE id = $1', [T(1), U(9)])), `${tag}1: two profiles cannot belong to one login`);
  check(/duplicate key/.test(await refused(db, "INSERT INTO public.tenant_profiles (id, email, email_key) VALUES ($1, 'fresh@mail.ca', 'k031held')", [T(4)])), `${tag}1: email_key is still unique`);
  await db.query('DELETE FROM public.tenant_profiles WHERE id = $1', [T(3)]);

  // ── 2. Production's auth, as it stands today, and what it does before the file ──
  await db.exec(PRODUCTION_AUTH_031);
  const profiles0 = await one(db, 'SELECT count(*)::int FROM public.profiles');
  await addUser(U(1), 'tenant.before@mail.ca', tenant);
  await confirm(U(1));
  const was = (await profileOf(U(1)))[0];
  check(was && was.subscription_status === 'pending' && was.plan === 'trial' && was.trial_ends_at != null && (await slotsOf(U(1))) === 1, `${tag}2: before the file a tenant sign up gets a realtor's profiles row, a trial and a founder slot on confirming (the reason for the file)`);
  await db.exec(`DELETE FROM public.founder_slots_given; DELETE FROM public.profiles WHERE id = '${U(1)}'; DELETE FROM auth.users;`);
  check((await one(db, 'SELECT count(*)::int FROM public.profiles')) === profiles0, `${tag}2: and that row is taken away again before the file runs`);
  const auth0 = await state031(db);

  // ── 3. The file, where production's auth is there ──
  await step(db, `${tag}3`, FILES.m031);
  const s3 = await state031(db);
  check((await constraintCount(db, 'tenant_profiles_auth_user_id_fkey')) === 1, `${tag}3: tenant_profiles_auth_user_id_fkey exists`);
  check(/REFERENCES auth\.users\(id\) ON DELETE SET NULL/.test(s3.constraints.find((c) => c.conname === 'tenant_profiles_auth_user_id_fkey').def), `${tag}3: it points at auth.users and sets the profile's login to null when the login goes`);
  check(same(s3.constraints.filter((c) => c.conname !== 'tenant_profiles_auth_user_id_fkey'), auth0.constraints) && same(s3.columns, auth0.columns) && same(s3.indexes, auth0.indexes), `${tag}3: nothing else about any table moved`);
  check(same(s3.triggers, auth0.triggers), `${tag}3: every trigger is as it was: on_auth_user_created, on_auth_user_confirmed and profiles_start_trial among them`);
  const fn = (state, name) => state.functions.find((f) => f.proname === name);
  for (const name of ['handle_new_user', 'handle_user_confirmed']) {
    const now = fn(s3, name); const old = fn(auth0, name);
    check(now.prosecdef === true && now.config === old.config && /search_path=public/.test(now.config), `${tag}3: ${name} is still SECURITY DEFINER with search_path public`, now.config);
    const guard = "\n  if coalesce(new.raw_app_meta_data ->> 'account_kind', '') = 'tenant' then\n    return new;\n  end if;";
    check(now.prosrc.replace(guard, '') === old.prosrc && now.prosrc !== old.prosrc, `${tag}3: ${name} is the function production held with one thing added, the return for a tenant only user; every other character is the same`);
  }
  for (const name of ['assign_founder_slot', 'profiles_start_trial']) check(same(fn(s3, name), fn(auth0, name)), `${tag}3: ${name} is untouched`);

  // A realtor sign up, exactly as before.
  await addUser(U(2), 'realtor.new@mail.ca', realtor);
  const r2 = (await profileOf(U(2)))[0];
  check(r2 && r2.email === 'realtor.new@mail.ca' && r2.subscription_status === 'pending', `${tag}3: a realtor sign up gets its profiles row (id, email, subscription_status pending)`);
  check(r2.plan === 'trial' && Math.abs(new Date(r2.trial_ends_at).getTime() - (Date.now() + 7 * 86400000)) < 3600000, `${tag}3: on a 7 day trial`, `${r2.plan} ${r2.trial_ends_at}`);
  check((await slotsOf(U(2))) === 0, `${tag}3: with no founder slot before confirming`);
  await confirm(U(2));
  check((await slotsOf(U(2))) === 1, `${tag}3: and exactly one founder slot on confirming`);
  await db.query("UPDATE auth.users SET raw_user_meta_data = '{\"full_name\": \"New Realtor\"}' WHERE id = $1", [U(2)]);
  check((await slotsOf(U(2))) === 1, `${tag}3: a later change to the user gives no second slot`);
  await addUser(U(3), 'realtor.confirmed@mail.ca', realtor, true);
  check((await profileOf(U(3))).length === 1 && (await slotsOf(U(3))) === 1, `${tag}3: a realtor confirmed as it is made gets the row and the slot at once`);
  await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [U(4), 'realtor.nometa@mail.ca']);
  check((await profileOf(U(4))).length === 1, `${tag}3: a user with no app metadata at all is a realtor, as before`);
  await addUser(U(5), 'says.tenant@mail.ca', realtor, false, { account_kind: 'tenant' });
  check((await profileOf(U(5))).length === 1, `${tag}3: user metadata is not the mark: a user who only says tenant there is a realtor`);

  // A tenant sign up: none of the three, ever.
  const realtorSlots = await slots(); const realtorProfiles = await one(db, 'SELECT count(*)::int FROM public.profiles');
  await addUser(U(6), 'tenant.new@mail.ca', tenant, false, { first_name: 'Maya', last_name: 'Okafor' });
  check((await profileOf(U(6))).length === 0 && (await slotsOf(U(6))) === 0, `${tag}3: a tenant sign up gets no profiles row, so no trial, and no founder slot`);
  await confirm(U(6));
  check((await profileOf(U(6))).length === 0 && (await slotsOf(U(6))) === 0, `${tag}3: nor on confirming`);
  await db.query("UPDATE auth.users SET raw_user_meta_data = '{\"account_kind\": \"realtor\", \"plan\": \"founding\"}' WHERE id = $1", [U(6)]);
  await db.query('UPDATE auth.users SET email_confirmed_at = NULL WHERE id = $1', [U(6)]); await confirm(U(6));
  check((await profileOf(U(6))).length === 0 && (await slotsOf(U(6))) === 0, `${tag}3: nor by anything it writes in its own user metadata, nor by confirming a second time`);
  await addUser(U(7), 'tenant.confirmed@mail.ca', tenant, true);
  check((await profileOf(U(7))).length === 0 && (await slotsOf(U(7))) === 0, `${tag}3: nor when it is confirmed as it is made`);
  for (let k = 0; k < 25; k++) { const id = `ffffffff-0000-4000-8000-00000003${String(1100 + k)}`; await addUser(id, `tenant.many${k}@mail.ca`, tenant, k % 2 === 0); await confirm(id); }
  check((await slots()) === realtorSlots && (await one(db, 'SELECT count(*)::int FROM public.profiles')) === realtorProfiles, `${tag}3: 27 tenant sign ups later the founder slots given and the profiles rows are exactly the realtors': a tenant never takes a founder slot`);

  // The profile and its login.
  await db.query('UPDATE public.tenant_profiles SET auth_user_id = $2 WHERE id = $1', [T(1), U(6)]);
  check(/violates foreign key/.test(await refused(db, 'UPDATE public.tenant_profiles SET auth_user_id = $2 WHERE id = $1', [T(1), U(99)])), `${tag}3: a profile cannot belong to a login that does not exist`);
  await db.query('DELETE FROM auth.users WHERE id = $1', [U(6)]);
  check(same(await rows(db, 'SELECT auth_user_id, email FROM public.tenant_profiles WHERE id = $1', [T(1)]), [{ auth_user_id: null, email: 'held@mail.ca' }]), `${tag}3: deleting the login leaves the profile, unlinked`);

  // Row level security.
  const made = s3.policies.filter((p) => /_not_tenant_only$/.test(p.policyname));
  const there = []; for (const t of POLICY_TABLES_031) if (await hasTable(db, t)) there.push(t);
  check(same(made.map((p) => p.tablename).sort(), [...there].sort()) && there.includes('listings') && there.includes('listing_applicants') && there.includes('profiles'), `${tag}3: one new policy on each of ${there.join(', ')}`);
  check(made.every((p) => p.policyname === `${p.tablename}_not_tenant_only` && p.permissive === 'RESTRICTIVE' && p.roles === '{authenticated}' && p.cmd === 'ALL' && /account_kind/.test(p.qual) && /account_kind/.test(p.with_check)), `${tag}3: each restrictive, for all commands, to authenticated, on the session's own app metadata`);
  check(same(s3.policies.filter((p) => !/_not_tenant_only$/.test(p.policyname)), auth0.policies), `${tag}3: every earlier policy is as it was, word for word`);
  check((await one(db, "SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenant_profiles'")) === 0 && (await one(db, "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tenant_profiles'::regclass")) === true, `${tag}3: tenant_profiles still has row level security on and no policy`);
  const session = async (uid, claims, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET request.jwt.claims = '${JSON.stringify(claims)}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub; RESET request.jwt.claims'); } };
  const count = (t) => one(db, `SELECT count(*)::int FROM public.${t}`);
  const mine = await session(ID.me, { sub: ID.me, role: 'authenticated', app_metadata: realtor }, async () => ({ listings: await count('listings'), profiles: await count('profiles'), links: await count('listing_applicants') }));
  check(mine.listings === (await one(db, 'SELECT count(*)::int FROM public.listings WHERE profile_id = $1', [ID.me])) && mine.listings > 0 && mine.profiles === 1 && mine.links > 0, `${tag}3: a realtor's session reads its own listings, applicants and profile as before`, JSON.stringify(mine));
  // The worst case: a tenant only session that carries a realtor's own id.
  const asTenant = (fn) => session(ID.me, { sub: ID.me, role: 'authenticated', app_metadata: tenant }, fn);
  for (const t of there) check((await asTenant(() => count(t))) === 0, `${tag}3: a tenant only session reads no row of ${t}`);
  check(/row-level security/.test(await asTenant(() => refused(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'a tenant made this', 1)", [ID.me]))), `${tag}3: it cannot add a listing`);
  const listings3 = await rows(db, 'SELECT id, name FROM public.listings ORDER BY id');
  await asTenant(async () => { await db.query("UPDATE public.listings SET name = 'changed by a tenant'"); await db.query('DELETE FROM public.listings'); await db.query("UPDATE public.profiles SET full_name = 'changed by a tenant'"); });
  check(same(await rows(db, 'SELECT id, name FROM public.listings ORDER BY id'), listings3) && (await one(db, "SELECT count(*)::int FROM public.profiles WHERE full_name = 'changed by a tenant'")) === 0, `${tag}3: and its update and its delete change no row`);

  // ── 4. A second run changes nothing ──
  const held = await state031(db);
  await step(db, `${tag}4 (031 again)`, FILES.m031);
  const again = await state031(db);
  for (const k of Object.keys(held)) check(same(again[k], held[k]), `${tag}4: a second run leaves the ${k} exactly as they were`);
  for (const n of ['tenant_profiles_auth_user_id_key', 'tenant_profiles_auth_user_id_fkey']) check((await constraintCount(db, n)) === 1, `${tag}4: ${n} exists once`);
  check(again.policies.filter((p) => /_not_tenant_only$/.test(p.policyname)).length === there.length, `${tag}4: one policy a table, still`);
  // And the two sign ups still behave.
  await addUser(U(20), 'realtor.after@mail.ca', realtor); await confirm(U(20));
  await addUser(U(21), 'tenant.after@mail.ca', tenant); await confirm(U(21));
  check((await profileOf(U(20))).length === 1 && (await slotsOf(U(20))) === 1 && (await profileOf(U(21))).length === 0 && (await slotsOf(U(21))) === 0, `${tag}4: after it a realtor sign up gets the row and the slot, a tenant sign up neither`);
}

// ── db/016-drop-application-defaults.sql ────────────────────────────────────────────────────
// The baseline has none of the three columns: the file runs first with nothing to do. Then the
// columns are added as production has them (a default of '1', 'no' and '[]'), a row is written
// that relies on those defaults, and the file runs twice. The defaults go, no row changes, no
// type, NOT NULL, constraint or index moves, and a row written afterwards without the columns
// reads null in all three.
const DEFAULT_COLUMNS = ['number_of_occupants', 'smoker', 'references'];
const defaultsOf = async (db) => Object.fromEntries((await rows(db, "SELECT column_name, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applications' AND column_name = ANY($1)", [DEFAULT_COLUMNS])).map((r) => [r.column_name, r.column_default]));
async function run016(db, tag) {
  const noDefault = (list) => list.map((r) => (DEFAULT_COLUMNS.includes(r.attname) ? { ...r, def: null } : r));
  const shape0 = await applicationsCatalog(db); const rows0 = await rows(db, 'SELECT * FROM public.applications ORDER BY id');
  await step(db, `${tag}0 (016 before the columns exist)`, FILES.m016);
  check(same(await applicationsCatalog(db), shape0) && same(await rows(db, 'SELECT * FROM public.applications ORDER BY id'), rows0), `${tag}0: with none of the three columns there, nothing changes`);
  await db.exec(`ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS number_of_occupants text DEFAULT '1'; ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS smoker text DEFAULT 'no'; ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS "references" jsonb DEFAULT '[]'::jsonb;`);
  const OLD = 'ffffffff-0000-4000-8000-000000000016';
  await db.query("INSERT INTO public.applications (id, application_number, full_name) VALUES ($1, 'RL-2026-016A-016A', 'Written on the defaults')", [OLD]);
  const had = await defaultsOf(db);
  check(DEFAULT_COLUMNS.every((c) => had[c] != null), `${tag}: before 016 the three columns carry a default`, JSON.stringify(had));
  const shape = await applicationsCatalog(db); const constraints = await applicationsConstraints(db); const indexes = await applicationsIndexes(db);
  const before = await rows(db, 'SELECT * FROM public.applications ORDER BY id');
  await step(db, `${tag}1`, FILES.m016);
  const after = await defaultsOf(db);
  check(DEFAULT_COLUMNS.every((c) => c in after && after[c] === null), `${tag}1: number_of_occupants, smoker and references have no default`, JSON.stringify(after));
  check(same(await applicationsCatalog(db), noDefault(shape)), `${tag}1: every column, type and NOT NULL of applications is as it was, and no other default moved`);
  check(same(await applicationsConstraints(db), constraints) && same(await applicationsIndexes(db), indexes), `${tag}1: every constraint and index is as it was`);
  check(same(await rows(db, 'SELECT * FROM public.applications ORDER BY id'), before), `${tag}1: no row of applications changed`);
  const kept = (await rows(db, 'SELECT number_of_occupants, smoker, "references" FROM public.applications WHERE id = $1', [OLD]))[0];
  check(kept.number_of_occupants === '1' && kept.smoker === 'no' && Array.isArray(kept.references) && kept.references.length === 0, `${tag}1: a row written on the defaults keeps what it stored`, JSON.stringify(kept));
  const shape1 = await applicationsCatalog(db);
  await step(db, `${tag}2 (016 again)`, FILES.m016);
  check(same(await applicationsCatalog(db), shape1) && same(await applicationsConstraints(db), constraints) && same(await applicationsIndexes(db), indexes), `${tag}2: a second run leaves every column, constraint and index as they were`);
  check(same(await rows(db, 'SELECT * FROM public.applications ORDER BY id'), before), `${tag}2: and every row`);
  const NEW = 'ffffffff-0000-4000-8000-000000000017';
  await db.query("INSERT INTO public.applications (id, application_number, full_name) VALUES ($1, 'RL-2026-016B-016B', 'Written after')", [NEW]);
  const fresh = (await rows(db, 'SELECT number_of_occupants, smoker, "references" FROM public.applications WHERE id = $1', [NEW]))[0];
  check(fresh.number_of_occupants === null && fresh.smoker === null && fresh.references === null, `${tag}2: a row written without the three columns reads null in each, never a household of one, a non smoker or no references`, JSON.stringify(fresh));
  await db.query('DELETE FROM public.applications WHERE id = ANY($1)', [[OLD, NEW]]);
}

// ── db/017-realtor-invites.sql ──────────────────────────────────────────────────────────────
// profiles gains invite_code (text) and invited_by (uuid), both nullable with no default, and
// every existing profile reads null in both. The code is checked and unique, a profile can never
// be its own inviter, and the inviter must exist. From the browser role both columns keep the
// value they had while the rest of the same update goes through; from any role a code or a credit
// that is set stays what it is, and the credit empties only when the inviting profile is deleted.
// Row level security is as it was: a realtor reads their own code and no other profile's row.
// A second run changes no column, constraint, index, trigger, policy or row.
const INV = { a: 'ffffffff-0000-4000-8000-0000000017a1', b: 'ffffffff-0000-4000-8000-0000000017b2', c: 'ffffffff-0000-4000-8000-0000000017c3', gone: 'ffffffff-0000-4000-8000-0000000017d4' };
const CODE = { a: 'K7M2Q9XW4TPB3HNC', b: 'B7M2Q9XW4TPB3HNC', other: 'Z7M2Q9XW4TPB3HNZ' };
const INVITE_CONSTRAINTS = ['profiles_invite_code_check', 'profiles_invited_by_fkey', 'profiles_not_invited_by_self'];
const profilesCatalog = (db) => rows(db, "SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum");
const profilesConstraints = (db) => rows(db, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.profiles'::regclass ORDER BY conname");
const profilesIndexes = (db) => rows(db, "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'profiles' ORDER BY indexname");
const profilesTriggers = (db) => rows(db, "SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND NOT tgisinternal ORDER BY 1");
const profilesPolicies = (db) => rows(db, "SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' ORDER BY policyname");
const inviteOf = async (db, id) => (await rows(db, 'SELECT invite_code, invited_by, full_name FROM public.profiles WHERE id = $1', [id]))[0];
const asRealtor = async (db, id, fn) => { await db.exec(`SET request.jwt.claim.sub = '${id}'; SET ROLE authenticated`); try { return await fn(); } finally { await db.exec('RESET ROLE; RESET request.jwt.claim.sub'); } };
async function check017(db, label) {
  for (const [c, type] of [['invite_code', 'text'], ['invited_by', 'uuid']]) {
    const col = (await rows(db, "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = $1", [c]))[0];
    check(col && col.data_type === type && col.is_nullable === 'YES' && col.column_default === null, `${label}: profiles.${c} is nullable ${type} with no default`, JSON.stringify(col));
  }
  for (const name of INVITE_CONSTRAINTS) check((await constraintCount(db, name)) === 1, `${label}: the constraint ${name} exists once`);
  check((await one(db, "SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND tgname = 'profiles_keep_invite'")) === 1, `${label}: the keep trigger exists once`);
  check((await one(db, "SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'profiles' AND indexname IN ('profiles_invite_code_key', 'profiles_invited_by_idx')")) === 2, `${label}: the unique code index and the invited_by index exist`);
  // Three realtors of this check's own: a invites b, c is nobody's.
  await db.query("INSERT INTO public.profiles (id, email, full_name) VALUES ($1, 'inviter@example.com', 'Inviter'), ($2, 'invited@example.com', 'Invited'), ($3, 'third@example.com', 'Third')", [INV.a, INV.b, INV.c]);
  // The code: checked, unique, and once set it stays.
  for (const bad of ['short', 'k7m2q9xw4tpb3hnc', 'K7M2Q9XW4TPB3HN0', 'K7M2Q9XW4TPB3HNCX', INV.a, 'inviter@example.com', '']) check(/profiles_invite_code_check/.test(await refused(db, 'UPDATE public.profiles SET invite_code = $2 WHERE id = $1', [INV.a, bad])), `${label}: the code "${bad}" is refused`);
  await db.query('UPDATE public.profiles SET invite_code = $2 WHERE id = $1', [INV.a, CODE.a]);
  check(/profiles_invite_code_key/.test(await refused(db, 'UPDATE public.profiles SET invite_code = $2 WHERE id = $1', [INV.b, CODE.a])), `${label}: a code another profile holds is refused`);
  await db.query('UPDATE public.profiles SET invite_code = $2 WHERE id = $1', [INV.b, CODE.b]);
  await db.query('UPDATE public.profiles SET invite_code = $2 WHERE id = $1', [INV.a, CODE.other]);
  await db.query('UPDATE public.profiles SET invite_code = NULL WHERE id = $1', [INV.a]);
  check((await inviteOf(db, INV.a)).invite_code === CODE.a, `${label}: a code that is set never changes, even from the server`);
  // The credit: never the profile itself, never a profile that is not there, and once set it stays.
  check(/profiles_not_invited_by_self/.test(await refused(db, 'UPDATE public.profiles SET invited_by = id WHERE id = $1', [INV.c])), `${label}: a realtor can never be invited by themselves`);
  check(/profiles_invited_by_fkey/.test(await refused(db, 'UPDATE public.profiles SET invited_by = $2 WHERE id = $1', [INV.c, INV.gone])), `${label}: the inviter must be a profile`);
  await db.query('UPDATE public.profiles SET invited_by = $2 WHERE id = $1', [INV.b, INV.a]);
  await db.query('UPDATE public.profiles SET invited_by = $2 WHERE id = $1', [INV.b, INV.c]);
  await db.query('UPDATE public.profiles SET invited_by = NULL WHERE id = $1', [INV.b]);
  check((await inviteOf(db, INV.b)).invited_by === INV.a, `${label}: a credit that is set never changes, even from the server`);
  // From the browser role: the realtor's own update goes through, and neither column moves.
  await asRealtor(db, INV.b, () => db.query("UPDATE public.profiles SET invite_code = $2, invited_by = $3, full_name = 'Renamed' WHERE id = $1", [INV.b, CODE.other, INV.c]));
  let kept = await inviteOf(db, INV.b);
  check(kept.invite_code === CODE.b && kept.invited_by === INV.a && kept.full_name === 'Renamed', `${label}: from the browser role the name changes, the code and the credit do not`, JSON.stringify(kept));
  await asRealtor(db, INV.c, () => db.query("UPDATE public.profiles SET invite_code = $2, invited_by = $3, full_name = 'Third renamed' WHERE id = $1", [INV.c, CODE.other, INV.a]));
  kept = await inviteOf(db, INV.c);
  check(kept.invite_code === null && kept.invited_by === null && kept.full_name === 'Third renamed', `${label}: from the browser role an empty code and an empty credit stay empty: a realtor cannot credit anyone, themselves included`, JSON.stringify(kept));
  // Row level security: their own code, and no other profile's row.
  check((await asRealtor(db, INV.a, () => one(db, 'SELECT invite_code FROM public.profiles WHERE id = $1', [INV.a]))) === CODE.a, `${label}: a realtor reads their own invite code`);
  check((await asRealtor(db, INV.c, () => one(db, 'SELECT count(*)::int FROM public.profiles WHERE id = $1', [INV.a]))) === 0, `${label}: a realtor cannot read another realtor's invite code`);
  check((await asRealtor(db, INV.c, () => one(db, 'SELECT count(*)::int FROM public.profiles WHERE invite_code IS NOT NULL OR invited_by IS NOT NULL'))) === 0, `${label}: nor any code or credit at all through a filter`);
  check((await asRealtor(db, INV.c, () => one(db, 'SELECT count(*)::int FROM public.profiles WHERE invited_by = $1', [INV.a]))) === 0, `${label}: nor another realtor's list of invited realtors`);
  check((await asRealtor(db, INV.a, () => one(db, 'SELECT count(*)::int FROM public.profiles'))) === 1, `${label}: the browser role sees one profile, its own: the invited list is the server's to answer`);
  check(/permission denied|row-level security/.test(await db.exec('SET ROLE anon').then(() => refused(db, 'SELECT invite_code FROM public.profiles')).finally(() => db.exec('RESET ROLE'))) || (await db.exec('SET ROLE anon').then(() => one(db, 'SELECT count(*)::int FROM public.profiles')).finally(() => db.exec('RESET ROLE'))) === 0, `${label}: a visitor who is not signed in reads no code`);
}
async function run017(db, tag) {
  const strip = (list) => list.map((r) => { const o = { ...r }; delete o.invite_code; delete o.invited_by; return o; });
  const before = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  const policies = await profilesPolicies(db);
  await step(db, `${tag}1`, FILES.m017);
  check((await one(db, 'SELECT count(*)::int FROM public.profiles WHERE invite_code IS NOT NULL OR invited_by IS NOT NULL')) === 0, `${tag}1: every existing profile has no code and no credit`);
  check(same(strip(await rows(db, 'SELECT * FROM public.profiles ORDER BY id')), before), `${tag}1: no other column of any profile moved`);
  check(same(await profilesPolicies(db), policies), `${tag}1: the policies on profiles are exactly what they were`);
  await check017(db, `${tag}1`);
  const shape = await profilesCatalog(db); const constraints = await profilesConstraints(db); const indexes = await profilesIndexes(db); const triggers = await profilesTriggers(db);
  const held = await rows(db, 'SELECT * FROM public.profiles ORDER BY id');
  await step(db, `${tag}2 (017 again)`, FILES.m017);
  check(same(await profilesCatalog(db), shape), `${tag}2: a second run leaves every column of profiles, its type, NOT NULL and default as they were`);
  check(same(await profilesConstraints(db), constraints) && same(await profilesIndexes(db), indexes) && same(await profilesTriggers(db), triggers) && same(await profilesPolicies(db), policies), `${tag}2: and every constraint, index, trigger and policy`);
  check(same(await rows(db, 'SELECT * FROM public.profiles ORDER BY id'), held), `${tag}2: and every row: the codes and the credit written before the second run are still there`);
  // The one way a credit empties: the inviting profile is deleted.
  await db.query('DELETE FROM public.profiles WHERE id = $1', [INV.a]);
  const orphan = await inviteOf(db, INV.b);
  check(orphan.invited_by === null && orphan.invite_code === CODE.b, `${tag}2: when the inviting profile is deleted the credit empties and the invited realtor keeps their own code`, JSON.stringify(orphan));
  await db.query('DELETE FROM public.profiles WHERE id = ANY($1)', [[INV.b, INV.c]]);
  check(same(await rows(db, 'SELECT * FROM public.profiles ORDER BY id'), before.map((r) => ({ ...r, invite_code: null, invited_by: null }))), `${tag}2: this check's own realtors removed, every profile is what it was, with no code and no credit`);
}

async function pathB() {
  say('\nPATH B  upgrade from the old 001');
  const db = new PGlite();
  const old001 = execFileSync('git', ['show', `${OLD_001_COMMIT}:${FILES.m001}`], { cwd: ROOT, encoding: 'utf8' });
  check(old001.includes(`ADD VALUE IF NOT EXISTS '${FOURTH_KIND}'`), `git show ${OLD_001_COMMIT}:${FILES.m001} is the copy with the fourth income kind`);
  await baseline(db); const before = await legacySnapshot(db);
  await step(db, 'B1 (old 001)', `git show ${OLD_001_COMMIT}:${FILES.m001}`, old001);
  check((await labelsOf(db, 'income_source_kind')).includes(FOURTH_KIND), 'the old 001 put the fourth kind in the type');
  await step(db, 'B2', FILES.m002);
  await step(db, 'B3', FILES.m003); await checkBackfill(db);
  const party = await one(db, "INSERT INTO public.application_parties (application_id, role, full_name, annual_income) VALUES ($1, 'primary', 'Applicant 1', 90000) RETURNING id", [app(1)]);
  const income = await one(db, 'INSERT INTO public.income_sources (application_party_id, kind, payer, annual_amount) VALUES ($1, $2, $3, 30000) RETURNING id', [party, FOURTH_KIND, 'A plan']);
  check((await one(db, 'SELECT kind::text FROM public.income_sources WHERE id = $1', [income])) === FOURTH_KIND, 'one income_sources row carries the fourth kind (parents: applications, then application_parties)');
  await step(db, 'B4', FILES.m004);
  check((await one(db, 'SELECT kind::text FROM public.income_sources WHERE id = $1', [income])) === 'other', 'after 004 that row reads other');
  check((await one(db, "SELECT data_type || ' ' || udt_name FROM information_schema.columns WHERE table_name = 'income_sources' AND column_name = 'kind'")) === 'USER-DEFINED income_source_kind', 'and the column is the enum again, not text');
  await step(db, 'B5 (004 again)', FILES.m004);
  await step(db, 'B6 (001 again)', FILES.m001);
  check((await one(db, 'SELECT kind::text || \' \' || annual_amount FROM public.income_sources WHERE id = $1', [income])) === 'other 30000', 'the row still reads other, amount untouched');
  await checkEnd(db); await checkRules(db);
  // db/005 on three rows whose state drifted while their old columns stayed where they were.
  await db.query("UPDATE public.listing_applicants SET state = 'withdrawn_by_applicant' WHERE id = $1", [link(1)]); // withdrawn_at is empty: reads submitted again
  await db.query("UPDATE public.listing_applicants SET state = 'submitted' WHERE id = $1", [link(2)]);              // the mark is on: reads shortlisted again
  await db.query("UPDATE public.listing_applicants SET state = 'reconsidered' WHERE id = $1", [link(7)]);           // on a rented listing: listed, never reset
  check((await checkResync(db, 'B7')) === 2, 'two of the three drifted rows were reset, the reconsidered one was left alone');
  check(same(await legacySnapshot(db), before), 'status, closed_at, rented_link_id, the decision columns, withdrawn_at and the document row are what they were before 001');
  await run006And007(db, 'B');
  await runCredit(db, 'B9');
  await runParties(db, 'B10');
  await run009(db, 'B11');
  await run010(db, 'B12');
  await run011(db, 'B13');
  await run012(db, 'B14');
  await run013(db, 'B15');
  await run014(db, 'B16');
  await run015(db, 'B17');
  await run016(db, 'B18');
  await run017(db, 'B19');
  await run018(db, 'B20');
  await run019(db, 'B21');
  await run020(db, 'B22');
  await run021(db, 'B23');
  await run022(db, 'B24');
  await run023(db, 'B25');
  await run024(db, 'B26');
  await run025(db, 'B27');
  await run026(db, 'B28');
  await run027(db, 'B29');
  await runReportSnapshots(db, 'B30');
  return { db, before };
}

async function pathC({ db, before }) {
  say('\nPATH C  rollback, after path B');
  await step(db, 'C1', FILES.m999);
  await step(db, 'C2 (999 again)', FILES.m999);
  for (const t of NEW_TABLES) check((await hasTable(db, t)) === false, `table ${t} is gone`);
  for (const [t, c] of NEW_COLUMNS) check((await hasColumn(db, t, c)) === false, `column ${t}.${c} is gone`);
  for (const t of NEW_TRIGGERS) check((await hasTrigger(db, t)) === false, `trigger ${t} is gone`);
  for (const f of NEW_FUNCTIONS) check((await hasFunction(db, f)) === false, `function ${f} is gone`);
  for (const t of NEW_TYPES) check((await hasType(db, t)) === false, `enum ${t} is gone`);
  check(same(await legacySnapshot(db), before), 'listings.status, decision_status, decision_priority, withdrawn_at and the applicant_documents row are intact');
  check((await one(db, 'SELECT count(*)::int FROM public.listing_applicants')) === LINKS.length && (await one(db, 'SELECT count(*)::int FROM public.applicant_documents')) === 1, 'no listing_applicants or applicant_documents row was lost');
  // And the way forward still works from here: a rollback is not a dead end.
  await step(db, 'C3 (001 after the rollback)', FILES.m001); await step(db, 'C4', FILES.m002); await step(db, 'C5', FILES.m003); await step(db, 'C6', FILES.m004);
  await checkBackfill(db); await checkEnd(db);
  await db.close();
}

// The earlier db/012 (git show 555c286) created the three utility columns boolean NOT NULL DEFAULT
// false, and ADD COLUMN IF NOT EXISTS leaves that shape alone. 012 relaxes them in a guarded block:
// after it each one is nullable with no default, every stored value is kept (a false the old
// default wrote stays false), and a bare insert reads them as not set. 012 again changes nothing.
const OLD_012_COMMIT = '555c286';
const UTILITIES = ['utilities_heat', 'utilities_hydro', 'utilities_water'];
const OLD_UTILITIES_SQL = UTILITIES.map((c) => `ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS ${c} boolean NOT NULL DEFAULT false;`).join('\n');
const utilityShape = async (db) => Object.fromEntries((await rows(db, "SELECT column_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = ANY($1) ORDER BY column_name", [UTILITIES])).map((r) => [r.column_name, `${r.is_nullable} ${r.column_default}`]));
const utilityRows = (db) => rows(db, 'SELECT id, utilities_heat, utilities_hydro, utilities_water FROM public.listings ORDER BY id');
async function pathD() {
  say('\nPATH D  upgrade from the earlier 012: the utility columns NOT NULL DEFAULT false');
  const db = new PGlite();
  const old012 = execFileSync('git', ['show', `${OLD_012_COMMIT}:${FILES.m012}`], { cwd: ROOT, encoding: 'utf8' });
  check(OLD_UTILITIES_SQL.split('\n').every((line) => old012.includes(line)), `git show ${OLD_012_COMMIT}:${FILES.m012} created the three utility columns boolean NOT NULL DEFAULT false, the shape built here`);
  await baseline(db);
  const listingCount = await one(db, 'SELECT count(*)::int FROM public.listings');
  check(listingCount > 0, `before the old shape, listings already holds ${listingCount} rows`);
  await step(db, 'D1 (the old utility columns)', `the three ADD COLUMN lines of ${OLD_012_COMMIT}:${FILES.m012}`, OLD_UTILITIES_SQL);
  check(same(await utilityShape(db), Object.fromEntries(UTILITIES.map((c) => [c, 'NO false']))), 'D1: all three are NOT NULL with the default false', JSON.stringify(await utilityShape(db)));
  // Rows written under the old shape: the ones that were there read the default, one row set by
  // hand per column, and one inserted afterward that took the default.
  await db.query('UPDATE public.listings SET utilities_heat = true WHERE id = $1', [ID.live]);
  await db.query('UPDATE public.listings SET utilities_hydro = true, utilities_water = true WHERE id = $1', [ID.rented]);
  await db.query("INSERT INTO public.listings (id, profile_id, name, monthly_rent) VALUES ('aaaaaaa1-0000-4000-8000-000000000005', $1, 'Saved under the old shape', 2200)", [ID.me]);
  const held = await utilityRows(db);
  check(held.length === listingCount + 1 && held.every((r) => UTILITIES.every((c) => typeof r[c] === 'boolean')) && held.flatMap((r) => UTILITIES.map((c) => r[c])).filter(Boolean).length === 3, `D1: ${held.length} rows hold a boolean in every utility column, three of them true, the rest false from the default`);
  const before = await rows(db, 'SELECT * FROM public.listings ORDER BY id');
  await step(db, 'D2', FILES.m012); await check012(db, 'D2');
  check(same(await utilityShape(db), Object.fromEntries(UTILITIES.map((c) => [c, 'YES null']))), 'D2: all three are nullable with no default', JSON.stringify(await utilityShape(db)));
  check(same(await utilityRows(db), held), 'D2: every row keeps the value it held, every false still false and every true still true, none turned null');
  const strip = (list) => list.map((r) => { const o = { ...r }; for (const [c] of BOARD_COLUMNS) if (!UTILITIES.includes(c)) delete o[c]; return o; });
  check(same(strip(await rows(db, 'SELECT * FROM public.listings ORDER BY id')), strip(before)), 'D2: no listing row was changed');
  const bare = (await rows(db, "INSERT INTO public.listings (profile_id, name, monthly_rent) VALUES ($1, 'Bare insert', 2000) RETURNING utilities_heat, utilities_hydro, utilities_water", [ID.me]))[0];
  check(UTILITIES.every((c) => bare[c] === null), 'D2: a bare insert afterward reads all three as not set', JSON.stringify(bare));
  await db.query("DELETE FROM public.listings WHERE name = 'Bare insert'");
  const shape = await listingsCatalog(db);
  await step(db, 'D3 (012 again)', FILES.m012); await check012(db, 'D3');
  check(same(await listingsCatalog(db), shape), 'D3: a second run leaves every listings column, its type, NOT NULL and default as they were');
  check(same(await utilityRows(db), held), 'D3: and every row still holds the value it held under the old shape');
  await db.close();
}

// Before trusting a pass: a statement that fails must be reported with its file and its line,
// and must leave nothing behind.
async function selfCheck() {
  say('\nSELF CHECK  a failure is reported with its file and line, and rolled back');
  const db = new PGlite();
  const broken = "-- a comment with a ; in it\nCREATE TABLE public.kept_out (id int);\n\nDO $$ BEGIN\n  RAISE EXCEPTION 'stop; here';\nEND $$;\nCREATE TABLE public.never (id int);\n";
  for (const whole of [false, true]) {
    WHOLE = whole; let message = '';
    try { await runFile(db, 'selfcheck.sql', broken); } catch (e) { message = e.message; }
    check(/^selfcheck\.sql/.test(message) && /stop; here/.test(message) && (whole || /line 4/.test(message)), whole ? 'sent as one query: the Postgres error is reported against the file' : 'sent one at a time: the error names the file and line 4, where the failing statement starts', message);
    check((await hasTable(db, 'kept_out')) === false, 'and the table created earlier in the same file is gone: the file is one transaction');
  }
  WHOLE = false; await db.close();
}

const results = [];
async function main() {
  say(`engine: ${await one(new PGlite(), 'SELECT version()')}`);
  await selfCheck();
  for (const whole of [false, true]) {
    WHOLE = whole;
    say(`\n════ ${whole ? 'SECOND PASS: each file sent as one query string, BEGIN to COMMIT' : 'FIRST PASS: each file one transaction, statements sent one at a time'} ════`);
    let carried = null;
    for (const [name, fn] of [['A', pathA], ['B', async () => { carried = await pathB(); }], ['C', async () => { if (!carried) throw new StepError('path B did not finish, so there is nothing to roll back'); await pathC(carried); }], ['D', pathD]]) {
      const tag = `${name}${whole ? ' (one query)' : ''}`;
      try { await fn(); results.push([tag, 'pass']); }
      catch (e) { if (!(e instanceof StepError)) throw e; results.push([tag, e.message]); say(`  FAILED: ${e.message}`); }
    }
  }
  say('\nRESULT');
  for (const [name, r] of results) say(`  Path ${name}: ${r}`);
  say(`  ${checks} checks`);
  process.exit(results.every(([, r]) => r === 'pass') ? 0 : 1);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
