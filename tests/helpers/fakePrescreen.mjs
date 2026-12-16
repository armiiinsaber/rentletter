// tests/helpers/fakePrescreen.mjs  TEST ONLY. What db/040-prescreen.sql holds, on the fake
// database: the one column applications.prescreen (the tenant's Yes or No to the listing's own
// terms, lib/prescreen.js). Until a test says the file has run, a write that carries the column is
// refused as PostgREST refuses one it does not know (PGRST204), and a read that names it as
// Postgres does (42703), so the application's own path for a file that has not run is the one
// tested. Once it has run, a row holds only the shape the file's check allows.
//   const prescreen = installPrescreen(stack, { on: false });  prescreen.on();  prescreen.off();
export const PRESCREEN_COLUMN = 'prescreen';

const shapeOk = (v) => v == null || (typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.terms) && v.terms.length >= 1 && v.terms.length <= 5);

export function installPrescreen(stack, { on = false } = {}) {
  const db = stack.db; const t = stack.tables || stack.db.tables;
  const state = { on: false };
  const earlier = db.failWhen;
  db.failWhen = (q) => {
    const err = earlier ? earlier(q) : null; if (err) return err;
    if (q.table !== 'applications') return null;
    const payload = (q.op === 'update' || q.op === 'insert' || q.op === 'upsert') && q.payload ? (Array.isArray(q.payload) ? q.payload : [q.payload]) : [];
    const carries = payload.some((row) => row && Object.prototype.hasOwnProperty.call(row, PRESCREEN_COLUMN));
    if (state.on) return carries && payload.some((row) => !shapeOk(row[PRESCREEN_COLUMN])) ? { code: '23514', message: 'new row for relation "applications" violates check constraint "applications_prescreen_shape"' } : null;
    if (carries) return { code: 'PGRST204', message: `Could not find the '${PRESCREEN_COLUMN}' column of 'applications' in the schema cache` };
    if (q.op === 'select') {
      const named = String(q.select || '').replace(/\w+:\w+\([^)]*\)/g, '').split(',').map((c) => c.trim()).includes(PRESCREEN_COLUMN);
      const filtered = (q.filters || []).some((f) => f[1] === PRESCREEN_COLUMN);
      if (named || filtered) return { code: '42703', message: `column applications.${PRESCREEN_COLUMN} does not exist` };
    }
    return null;
  };
  const api = {
    get isOn() { return state.on; },
    // The file runs: the column is there, null on every row already there.
    on() { state.on = true; for (const row of t.applications || []) if (!Object.prototype.hasOwnProperty.call(row, PRESCREEN_COLUMN)) row[PRESCREEN_COLUMN] = null; },
    // A database from before the file: no row holds the column.
    off() { state.on = false; for (const row of t.applications || []) delete row[PRESCREEN_COLUMN]; },
  };
  if (on) api.on();
  return api;
}
