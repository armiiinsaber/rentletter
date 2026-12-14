// tests/helpers/fakeVerification.mjs  The rules db/036-verification.sql holds in the database,
// for the fake database (tests/helpers/fakeStack.mjs fakeDb, which runs no trigger and no
// function of its own). The real ones are proved against a real Postgres in
// scripts/verify-migrations.mjs and tests/verificationLedger.test.mjs; this keeps the routes and
// the walks honest on the same rules:
//   request_verification_check   one request, one check, one credit; a second request gets the
//                                first check back
//   the ledger                   never updated, never deleted
//   a check                      a finished one never changes; could_not_complete and withdrawn
//                                are refunded, once
//   a consent                    one in force an application; withdrawing stops its open checks
//   answers and attempts         only while the check is open; an employer's answer has no amount
// verificationRules() is one entry of fakeDb's `rules`; verificationTables() the five empty tables.
const OPEN = ['requested', 'in_progress'];
const DONE = ['done', 'could_not_complete', 'withdrawn'];
const AMOUNT = /(\$|\bCAD\b|\bdollars?\b|\d\s*[kK]\b|\d{2},\d{3})/;
const refuse = (message, code = 'P0001') => ({ code, message });

export const verificationTables = () => ({ verification_consents: [], credit_ledger: [], verification_checks: [], verification_answers: [], verification_attempts: [] });

const live = (g, now) => !g.expires_at || new Date(g.expires_at).getTime() > now;
const leftOn = (db, g) => db.credit_ledger.reduce((n, r) => (r === g || String(r.grant_id) === String(g.id) ? n + Number(r.delta) : n), 0);
const nextId = (db, table) => `${table}-${db[table].length + 1}`;

function refund(db, check) {
  const spent = db.credit_ledger.find((r) => r.reason === 'check_requested' && String(r.check_id) === String(check.id));
  if (!spent || db.credit_ledger.some((r) => r.reason === 'refund' && String(r.check_id) === String(check.id))) return;
  db.credit_ledger.push({ id: nextId(db, 'credit_ledger'), created_at: new Date().toISOString(), profile_id: check.profile_id, delta: 1, reason: 'refund', actor: check.status === 'withdrawn' ? 'tenant' : 'founder', grant_id: spent.grant_id, check_id: check.id, expires_at: null, note: null });
}

export function verificationRules({ now = () => Date.now() } = {}) {
  return {
    rpc: {
      request_verification_check: async ({ p_profile_id, p_link_id }, db) => {
        if (!db.verification_checks) return { data: null, error: { code: '42883', message: 'function request_verification_check does not exist' } };
        const link = (db.listing_applicants || []).find((j) => String(j.id) === String(p_link_id));
        const listing = link && (db.listings || []).find((l) => String(l.id) === String(link.listing_id));
        if (!link || !listing || String(listing.profile_id) !== String(p_profile_id)) return { data: { status: 'not_found' }, error: null };
        // db/039-pilot-onboarding.sql verification_checks_sample_never_checked: the insert raises.
        if ((db.applications || []).some((a) => String(a.id) === String(link.application_id) && a.is_sample === true)) return { data: null, error: { code: 'P0001', message: 'verification_checks: a sample application is never checked.' } };
        const open = db.verification_checks.find((c) => String(c.application_id) === String(link.application_id) && String(c.profile_id) === String(p_profile_id) && OPEN.includes(c.status));
        if (open) return { data: { status: 'already', check_id: open.id }, error: null };
        const consent = db.verification_consents.find((c) => String(c.application_id) === String(link.application_id) && !c.withdrawn_at);
        if (!consent) return { data: { status: 'no_consent' }, error: null };
        const grant = db.credit_ledger.filter((g) => g.reason === 'grant' && String(g.profile_id) === String(p_profile_id) && live(g, now()) && leftOn(db, g) >= 1)
          .sort((a, b) => String(a.expires_at || '9999').localeCompare(String(b.expires_at || '9999')) || String(a.created_at).localeCompare(String(b.created_at)))[0];
        if (!grant) return { data: { status: 'no_credit' }, error: null };
        const at = new Date(now()).toISOString();
        const check = { id: nextId(db, 'verification_checks'), profile_id: p_profile_id, application_id: link.application_id, listing_id: link.listing_id, link_id: link.id, consent_id: consent.id, status: 'requested', reason: null, employer_phone: null, employer_phone_source: null, landlord_phone: null, landlord_phone_source: null, requested_at: at, started_at: null, finished_at: null };
        db.verification_checks.push(check);
        db.credit_ledger.push({ id: nextId(db, 'credit_ledger'), created_at: at, profile_id: p_profile_id, delta: -1, reason: 'check_requested', actor: 'realtor', grant_id: grant.id, check_id: check.id, expires_at: null, note: null });
        return { data: { status: 'requested', check_id: check.id }, error: null };
      },
    },
    // (q, db, hit): hit is the rows an update or a delete would touch.
    before(q, db, hit) {
      const p = Array.isArray(q.payload) ? q.payload : [q.payload || {}];
      if (q.table === 'credit_ledger') {
        if (q.op === 'update') return refuse('credit_ledger is append only: a row is never updated.');
        if (q.op === 'delete') return refuse('credit_ledger is append only: a row is never deleted.');
        if (q.op === 'insert') for (const r of p) { if (r.reason !== 'grant') return refuse('credit_ledger: a spent or refunded credit names its check.'); if (!Number.isInteger(r.delta) || r.delta < 1 || r.delta > 10000) return refuse('new row for relation "credit_ledger" violates check constraint "credit_ledger_grant_shape"', '23514'); }
      }
      if (q.table === 'verification_checks' && q.op === 'update') {
        if (hit.some((c) => DONE.includes(c.status))) return refuse('verification_checks: a finished check never changes.');
        if (q.payload.status === 'could_not_complete' && !q.payload.reason) return refuse('new row for relation "verification_checks" violates check constraint "verification_checks_incomplete_reason"', '23514');
      }
      if (q.table === 'verification_consents') {
        if (q.op === 'insert' && p.some((r) => db.verification_consents.some((c) => String(c.application_id) === String(r.application_id) && !c.withdrawn_at))) return refuse('duplicate key value violates unique constraint "verification_consents_one_active"', '23505');
        if (q.op === 'update' && (Object.keys(q.payload).some((k) => k !== 'withdrawn_at') || hit.some((c) => c.withdrawn_at))) return refuse('verification_consents: a consent is never rewritten.');
      }
      if (q.table === 'verification_answers' || q.table === 'verification_attempts') {
        const ids = q.op === 'insert' || q.op === 'upsert' ? p.map((r) => r.check_id) : hit.map((r) => r.check_id);
        if (ids.some((id) => { const c = db.verification_checks.find((x) => String(x.id) === String(id)); return c && DONE.includes(c.status); })) return refuse('A finished check keeps its answers and attempts as they are.');
        if (q.table === 'verification_answers' && (q.op === 'insert' || q.op === 'upsert') && p.some((r) => r.party === 'employer' && AMOUNT.test(String(r.answer)))) return refuse('new row for relation "verification_answers" violates check constraint "verification_answers_no_amount"', '23514');
      }
      return null;
    },
    after(q, db) {
      if (q.table === 'verification_consents' && q.op === 'update') {
        for (const c of db.verification_consents.filter((x) => x.withdrawn_at)) {
          for (const check of db.verification_checks.filter((k) => String(k.consent_id) === String(c.id) && OPEN.includes(k.status))) { check.status = 'withdrawn'; check.finished_at = c.withdrawn_at; refund(db, check); }
        }
      }
      if (q.table === 'verification_checks' && q.op === 'update') {
        for (const check of db.verification_checks.filter((k) => k.status === 'could_not_complete' || k.status === 'withdrawn')) refund(db, check);
      }
      if (q.table === 'verification_consents' && q.op === 'insert') for (const c of db.verification_consents) { if (c.withdrawn_at === undefined) c.withdrawn_at = null; if (!c.consented_at) c.consented_at = c.created_at; }
      if (q.table === 'credit_ledger' && q.op === 'insert') for (const r of db.credit_ledger) { if (r.grant_id === undefined) r.grant_id = null; if (r.check_id === undefined) r.check_id = null; }
      if (q.table === 'verification_attempts' && q.op === 'insert') for (const r of db.verification_attempts) if (!r.attempted_at) r.attempted_at = r.created_at;
    },
  };
}
