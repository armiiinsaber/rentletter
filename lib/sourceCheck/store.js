// lib/sourceCheck/store.js  SERVER ONLY (takes the service role client). The writes of the
// source check (public.source_check_runs, db/041-source-check.sql), and whether that file has
// run. The reads are lib/sourceCheck/read.js.
//
//   sourceCheckAbsent(error)   db/041 has not run: said once in the server log, and from then on
//                              no source check runs and nothing of it shows
//   startRun(admin, ...)       the database's own function, which holds the limits under a lock:
//                              one run a check, one more when asked again, the daily cap
//   finishRun(admin, ...)      a running run ends as done or failed, once; the database refuses
//                              any other change
export const SOURCE_CHECK_MIGRATION = 'db/041-source-check.sql';
const NAMES = /(source_check_runs|start_source_check)/;

let absentLogged = false;
export function sourceCheckAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  const absent = error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883' || error.code === 'PGRST202'
    || (NAMES.test(m) && /(does not exist|could not find|not found|schema cache)/i.test(m));
  if (absent && !absentLogged) { absentLogged = true; console.warn(`[source check] table not set up (run ${SOURCE_CHECK_MIGRATION}); no source check runs and none is shown`); }
  return absent;
}

// -> { status: 'started', runId, runNumber } | { status: 'already' | 'no_more' | 'daily_limit' |
// 'closed' | 'not_found' | 'absent' }
export async function startRun(admin, { checkId, cap, again = false, model }) {
  const { data, error } = await admin.rpc('start_source_check', { p_check_id: checkId, p_cap: cap, p_again: again === true, p_model: model });
  if (error) { if (sourceCheckAbsent(error)) return { status: 'absent' }; throw error; }
  const r = data || {};
  return { status: r.status || 'not_found', runId: r.run_id || null, runNumber: r.run_number || null };
}

// result: lib/sourceCheck/run.js research. Only a done run keeps findings.
export async function finishRun(admin, runId, result) {
  const done = !!result && result.status === 'done';
  const row = {
    status: done ? 'done' : 'failed',
    findings: done ? result.findings || [] : [],
    sources: done ? result.sources || [] : [],
    searches: Math.max(0, Math.min(8, Number(result && result.searches) || 0)),
    finished_at: new Date().toISOString(),
  };
  const { error } = await admin.from('source_check_runs').update(row).eq('id', runId).eq('status', 'running');
  if (error) throw error;
  return row.status;
}
