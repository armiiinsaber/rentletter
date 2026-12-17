// lib/sourceCheck/read.js  SERVER ONLY (takes the service role client). What the founder and
// the realtor are handed of a source check. Reads only: nothing here changes a row.
//
//   founderView(admin, checkId)             for the founder's call screen: the state in one
//                                           line, each finding with its page, the public numbers
//                                           found, and whether one more run may be asked for
//   realtorView(admin, { linkId, profileId })   for the realtor: only once their own check is
//                                           done and a run of it finished with findings. The
//                                           findings, and which numbers were called with where
//                                           each came from. Never another realtor's.
// Where the switch is off both answer { on: false } before any read. Where db/041 has not run
// they answer the same, and the server says so once (lib/sourceCheck/store.js).
import { sourceCheckOn, STALE_RUN_MS, MAX_RUNS_A_CHECK } from './config.js';
import { sourceCheckAbsent } from './store.js';
import { shownFindings } from './shape.js';
import { RUN_LINES, PARTIES, PARTY_WORD, CALLED_SOURCE } from './words.js';

const RUN_COLS = 'id, check_id, run_number, status, findings, sources, searches, model, started_at, finished_at';
const OFF = Object.freeze({ on: false });

async function runsOf(admin, checkId) {
  const { data, error } = await admin.from('source_check_runs').select(RUN_COLS).eq('check_id', checkId);
  if (error) { if (sourceCheckAbsent(error)) return null; throw error; }
  return [...(data || [])].sort((a, b) => Number(a.run_number) - Number(b.run_number));
}

// The state of a check's runs. real: the runs that ran (not the daily limit's row).
export function stateOf(rows, now = Date.now()) {
  const real = (rows || []).filter((r) => Number(r.run_number) > 0);
  const latest = real[real.length - 1] || null;
  const shown = [...real].reverse().find((r) => r.status === 'done') || null;
  let state = 'none';
  if (latest) {
    const stale = latest.status === 'running' && now - new Date(latest.started_at).getTime() > STALE_RUN_MS;
    state = latest.status === 'running' ? (stale ? 'failed' : 'running') : latest.status;
  } else if ((rows || []).some((r) => r.status === 'daily_limit')) state = 'daily_limit';
  return { state, made: real.length, shown, latest };
}

export async function founderView(admin, checkId, now = Date.now()) {
  if (!sourceCheckOn()) return OFF;
  const rows = await runsOf(admin, checkId);
  if (!rows) return OFF;
  const { data: check, error } = await admin.from('verification_checks').select('id, status').eq('id', checkId).maybeSingle();
  if (error) throw error;
  if (!check) return OFF;
  const { state, made, shown } = stateOf(rows, now);
  const findings = shown ? shownFindings(shown.findings) : [];
  const open = check.status === 'requested' || check.status === 'in_progress';
  return {
    on: true, state,
    // A run that did not complete, or never ran, leaves the check to be worked as today.
    line: state === 'done' ? '' : RUN_LINES[state] || '',
    findings,
    numbers: findings.filter((f) => f.kind === 'phone' && f.phone && f.confidence !== 'not_found').map((f) => ({ party: f.party, phone: f.phone, confidence: f.confidence, url: f.url, host: f.host })),
    ranAt: shown ? shown.finished_at : null,
    canRun: open && state !== 'running' && made < MAX_RUNS_A_CHECK,
    again: made > 0,
  };
}

const CHECK_COLS = 'id, profile_id, link_id, status, employer_phone, employer_phone_source, landlord_phone, landlord_phone_source, finished_at, requested_at';
export async function realtorView(admin, { linkId, profileId }) {
  if (!sourceCheckOn()) return OFF;
  const { data: checks, error } = await admin.from('verification_checks').select(CHECK_COLS).eq('link_id', String(linkId)).eq('profile_id', String(profileId)).eq('status', 'done');
  // db/036 itself not there: no check exists, so nothing shows.
  if (error) { if (error.code === '42P01' || error.code === 'PGRST205') return OFF; throw error; }
  const check = [...(checks || [])].sort((a, b) => String(b.finished_at || '').localeCompare(String(a.finished_at || '')))[0];
  if (!check) return { on: true, show: false };
  const rows = await runsOf(admin, check.id);
  if (!rows) return OFF;
  const { shown } = stateOf(rows);
  if (!shown) return { on: true, show: false };
  return {
    on: true, show: true,
    findings: shownFindings(shown.findings).map(({ party, kind, confidence, statement, url, host }) => ({ party, kind, confidence, statement, url, host })),
    called: PARTIES.map((party) => ({ party, label: PARTY_WORD[party], phone: check[`${party}_phone`] || '', source: check[`${party}_phone`] ? CALLED_SOURCE[check[`${party}_phone_source`]] || '' : '' })),
  };
}
