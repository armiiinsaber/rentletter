// TEST ONLY. What db/039-pilot-onboarding.sql holds in the database, for the fake database that
// runs no SQL (tests/helpers/fakeStack.mjs): the two tables, the columns the file adds with their
// defaults, the constraints and triggers it writes, and redeem_pilot_link. The real file is
// proved on a real Postgres by scripts/verify-migrations.mjs; this stands in for it where a test
// or a walk needs the application's own code to meet the same answers.
//   installPilot(stack, { on })   wires it into a fake stack; pilot.on() is the file having run
//                                 (the accounts already there are marked, as the file marks them),
//                                 pilot.off() is a database from before it
// Before the file: the two tables are not there (42P01), a read that names one of its columns is
// refused as Postgres refuses it (42703) and a write that carries one as PostgREST does (PGRST204).
export const PILOT_COLUMNS = Object.freeze({
  profiles: ['tour_seen_at', 'sample_state', 'screening_tool', 'screening_tool_other', 'screening_answered_at'],
  listings: ['is_sample'], applications: ['is_sample'], credit_ledger: ['pilot_link_id'],
});
const DEFAULTS = { is_sample: false };
const TOOLS = ['singlekey', 'frontlobby', 'certn', 'naborly', 'proptx_verify', 'bureau_direct', 'paper_email', 'other'];
const CODE = /^[a-z0-9]+(-[a-z0-9]+)*-[a-z2-9]{4}$/;
const refuse = (message, code = 'P0001') => ({ code, message });
const DAY = 86400000;

export const pilotTables = () => ({ pilot_links: [], pilot_signups: [] });

// A column the file adds reads its default on every row, as it does in Postgres.
function defaults(db) {
  for (const [table, cols] of Object.entries(PILOT_COLUMNS)) for (const row of db[table] || []) for (const c of cols) if (!(c in row)) row[c] = c in DEFAULTS ? DEFAULTS[c] : null;
  for (const l of db.pilot_links || []) { if (!('active' in l)) l.active = true; if (!('seen_at' in l)) l.seen_at = null; if (l.credits == null) l.credits = 100; if (l.days == null) l.days = 90; if (l.max_signups == null) l.max_signups = 5; }
}

export function pilotRules({ now = () => Date.now(), isOn = () => true } = {}) {
  const nextId = (db, table) => `${table}-${db[table].length + 1}`;
  return {
    rpc: {
      redeem_pilot_link: async ({ p_code, p_profile_id }, db) => {
        if (!db.pilot_links || !db.pilot_signups) return { data: null, error: { code: '42883', message: 'function redeem_pilot_link does not exist' } };
        defaults(db);
        if (!(db.profiles || []).some((p) => String(p.id) === String(p_profile_id))) return { data: { status: 'not_found' }, error: null };
        const l = db.pilot_links.find((x) => x.code === String(p_code || '').trim().toLowerCase());
        if (!l) return { data: { status: 'unknown' }, error: null };
        const had = db.pilot_signups.find((s) => String(s.link_id) === String(l.id) && String(s.profile_id) === String(p_profile_id));
        if (had) return { data: { status: 'already', link_id: l.id, company: l.company, grant_id: had.grant_id }, error: null };
        if (!l.active) return { data: { status: 'off', link_id: l.id }, error: null };
        if (db.pilot_signups.filter((s) => String(s.link_id) === String(l.id)).length >= l.max_signups) return { data: { status: 'full', link_id: l.id }, error: null };
        const at = new Date(now()).toISOString(); const ends = new Date(now() + l.days * DAY).toISOString();
        const grant = { id: nextId(db, 'credit_ledger'), created_at: at, profile_id: p_profile_id, delta: l.credits, reason: 'grant', actor: 'system', grant_id: null, check_id: null, expires_at: ends, note: `Pilot link ${l.code}`, pilot_link_id: l.id };
        db.credit_ledger.push(grant);
        db.pilot_signups.push({ id: nextId(db, 'pilot_signups'), link_id: l.id, profile_id: p_profile_id, grant_id: grant.id, created_at: at });
        return { data: { status: 'granted', link_id: l.id, company: l.company, credits: l.credits, days: l.days, expires_at: ends, grant_id: grant.id }, error: null };
      },
    },
    before(q, db, hit) {
      if (!isOn()) return null;
      defaults(db);
      const p = Array.isArray(q.payload) ? q.payload : [q.payload || {}];
      const writing = q.op === 'insert' || q.op === 'upsert';
      if (q.table === 'pilot_links' && writing) for (const r of p) {
        if (!CODE.test(String(r.code || '')) || String(r.code).length > 60) return refuse('new row for relation "pilot_links" violates check constraint "pilot_links_code_check"', '23514');
        if (db.pilot_links.some((x) => x.code === r.code)) return refuse('duplicate key value violates unique constraint "pilot_links_code_key"', '23505');
      }
      if (q.table === 'pilot_signups') {
        if (q.op === 'update') return refuse('pilot_signups: a sign up is never updated.');
        if (writing) for (const r of p) {
          const l = db.pilot_links.find((x) => String(x.id) === String(r.link_id));
          if (!l) return refuse('pilot_signups: the link is not there.');
          if (!l.active) return refuse('pilot_signups: the link is switched off.');
          if (db.pilot_signups.some((s) => String(s.link_id) === String(r.link_id) && String(s.profile_id) === String(r.profile_id))) return refuse('duplicate key value violates unique constraint "pilot_signups_one_per_account"', '23505');
          if (db.pilot_signups.filter((s) => String(s.link_id) === String(r.link_id)).length >= l.max_signups) return refuse('pilot_signups: the link is full.');
        }
      }
      if (q.table === 'credit_ledger' && writing) for (const r of p) {
        if (r.pilot_link_id == null) continue;
        if (r.reason !== 'grant' || r.actor !== 'system' || !r.expires_at) return refuse('new row for relation "credit_ledger" violates check constraint "credit_ledger_pilot_shape"', '23514');
        if ((db.credit_ledger || []).some((x) => x.pilot_link_id != null && String(x.pilot_link_id) === String(r.pilot_link_id) && String(x.profile_id) === String(r.profile_id))) return refuse('duplicate key value violates unique constraint "credit_ledger_one_grant_per_pilot_link"', '23505');
      }
      if (q.table === 'profiles' && q.op === 'update' && q.payload) {
        const v = q.payload;
        if ('sample_state' in v && v.sample_state !== null && !['seeded', 'removed', 'none'].includes(v.sample_state)) return refuse('new row for relation "profiles" violates check constraint "profiles_sample_state_check"', '23514');
        if ('screening_tool' in v && v.screening_tool !== null && !TOOLS.includes(v.screening_tool)) return refuse('new row for relation "profiles" violates check constraint "profiles_screening_tool_check"', '23514');
        if (v.screening_tool_other != null && (v.screening_tool !== 'other' || String(v.screening_tool_other).length > 120)) return refuse('new row for relation "profiles" violates check constraint "profiles_screening_tool_other_check"', '23514');
      }
      if (q.table === 'listings' || q.table === 'applications') {
        if (q.op === 'update' && q.payload && 'is_sample' in q.payload && hit.some((r) => (r.is_sample === true) !== (q.payload.is_sample === true))) return refuse(`${q.table}: is_sample never changes on a row.`);
        if (q.table === 'listings' && writing) for (const r of p) if (r.is_sample === true && db.listings.some((x) => x.is_sample === true && String(x.profile_id) === String(r.profile_id))) return refuse('duplicate key value violates unique constraint "listings_one_sample_per_profile"', '23505');
      }
      if (q.table === 'listing_applicants' && writing) for (const r of p) {
        const l = (db.listings || []).find((x) => String(x.id) === String(r.listing_id)); const a = (db.applications || []).find((x) => String(x.id) === String(r.application_id));
        if (((l && l.is_sample) === true) !== ((a && a.is_sample) === true)) return refuse('listing_applicants: a sample application sits only on a sample listing, and a real one never does.');
      }
      return null;
    },
    // What goes with a listing and with an application when one is deleted (ON DELETE CASCADE).
    after(q, db) {
      if (!isOn()) return;
      defaults(db); // a row just written reads its defaults at once, as it does in Postgres
      if (q.op !== 'delete') return;
      const keep = (table, test) => { if (!db[table]) return; const left = db[table].filter(test); db[table].length = 0; db[table].push(...left); };
      if (q.table === 'listings' || q.table === 'applications') {
        const listings = new Set((db.listings || []).map((l) => String(l.id))); const apps = new Set((db.applications || []).map((a) => String(a.id)));
        keep('listing_applicants', (k) => listings.has(String(k.listing_id)) && apps.has(String(k.application_id)));
        const links = new Set((db.listing_applicants || []).map((k) => String(k.id)));
        keep('applicant_documents', (d) => links.has(String(d.listing_applicant_id)));
        keep('document_checks', (c) => links.has(String(c.link_id)) && apps.has(String(c.application_id)));
      }
    },
  };
}

export function installPilot(stack, { on = false, now = () => Date.now() } = {}) {
  const db = stack.db; const t = stack.tables || stack.db.tables;
  const state = { on: false };
  db.rules.push(pilotRules({ now, isOn: () => state.on }));
  const earlier = db.failWhen;
  db.failWhen = (q) => {
    const err = earlier ? earlier(q) : null; if (err) return err;
    if (state.on) { defaults(t); return null; }
    const cols = PILOT_COLUMNS[q.table] || [];
    if (!cols.length) return null;
    if (q.op === 'select') {
      const named = String(q.select).replace(/\w+:\w+\([^)]*\)/g, '').split(',').map((c) => c.trim()).find((c) => cols.includes(c));
      if (named) return { code: '42703', message: `column ${q.table}.${named} does not exist` };
      const filtered = (q.filters || []).map((f) => f[1]).find((c) => cols.includes(c));
      return filtered ? { code: '42703', message: `column ${q.table}.${filtered} does not exist` } : null;
    }
    if ((q.op === 'update' || q.op === 'insert' || q.op === 'upsert') && q.payload) {
      const bad = Object.keys(Array.isArray(q.payload) ? q.payload[0] || {} : q.payload).find((c) => cols.includes(c));
      if (bad) return { code: 'PGRST204', message: `Could not find the '${bad}' column of '${q.table}' in the schema cache` };
    }
    const filtered = (q.filters || []).map((f) => f[1]).find((c) => cols.includes(c));
    return filtered ? { code: '42703', message: `column ${q.table}.${filtered} does not exist` } : null;
  };
  const pilot = {
    get isOn() { return state.on; },
    // The file runs: its tables are there, and the accounts already there are marked.
    on() {
      if (state.on) return;
      for (const [name, rows] of Object.entries(pilotTables())) if (!t[name]) t[name] = rows;
      for (const p of t.profiles || []) if (!('sample_state' in p)) { p.sample_state = 'none'; p.tour_seen_at = new Date(now()).toISOString(); }
      state.on = true; defaults(t);
    },
    off() {
      state.on = false;
      for (const name of Object.keys(pilotTables())) delete t[name];
      for (const [table, cols] of Object.entries(PILOT_COLUMNS)) for (const row of t[table] || []) for (const c of cols) delete row[c];
    },
  };
  if (on) pilot.on();
  return pilot;
}
