// lib/sourceCheck/start.js  SERVER ONLY (takes the service role client). A source check from
// start to finish, for one Rentletter check: the switch, the database's limits, who may be
// researched, the run, and what is kept.
//
// It never throws and never blocks the Rentletter check. Whatever goes wrong, the run is
// written down as one that did not complete, the server logs one line with a code (never a name,
// an address or a word from a page), and the founder works the check as today.
//
//   runSourceCheck(admin, checkId, { again })   awaited by the founder's own button
//   runInBackground(admin, checkId)             after the realtor's request has been answered:
//                                               the realtor never waits for it
import { sourceCheckOn, dailyCap, SOURCE_CHECK_MODEL } from './config.js';
import { startRun, finishRun, sourceCheckAbsent } from './store.js';
import { subjectsOf } from './subjects.js';
import { research } from './run.js';
import { keepAlive } from './background.js';
import { logServerError } from '../serverLog.js';

const APP_COLS = 'id, full_name, employer, business_name, job_title, employment_type, prev_address, prev_landlord_name, prev_landlord_contact';

// The two subjects of a check, read from its application and its listing.
async function subjectsFor(admin, checkId) {
  const { data: check, error } = await admin.from('verification_checks').select('id, application_id, listing_id').eq('id', checkId).maybeSingle();
  if (error) throw error;
  if (!check) return null;
  let { data: app, error: aErr } = await admin.from('applications').select(APP_COLS).eq('id', check.application_id).maybeSingle();
  // employment_type and business_name are newer columns: a database without them is read without.
  if (aErr && aErr.code === '42703') ({ data: app, error: aErr } = await admin.from('applications').select('id, full_name, employer, job_title, prev_address, prev_landlord_name, prev_landlord_contact').eq('id', check.application_id).maybeSingle());
  if (aErr) throw aErr;
  if (!app) return null;
  // A sample application is never researched (it is never checked either: db/039).
  let listing = null;
  if (check.listing_id) { const { data } = await admin.from('listings').select('*').eq('id', check.listing_id).maybeSingle(); listing = data || null; }
  if (app.is_sample === true || (listing && listing.is_sample === true)) return null;
  return subjectsOf(app, listing);
}

// -> { status: 'off' | 'absent' | 'already' | 'no_more' | 'daily_limit' | 'closed' | 'not_found'
//      | 'done' | 'failed' }
export async function runSourceCheck(admin, checkId, { again = false, client = null } = {}) {
  if (!sourceCheckOn()) return { status: 'off' };
  let runId = null;
  try {
    const started = await startRun(admin, { checkId, cap: dailyCap(), again, model: SOURCE_CHECK_MODEL });
    if (started.status !== 'started') return { status: started.status };
    runId = started.runId;
    const subjects = await subjectsFor(admin, checkId);
    const result = subjects ? await research(subjects, { client }) : { status: 'failed', why: 'no_subjects', searches: 0 };
    if (result.status !== 'done') console.warn(`[source check] a run did not complete (${result.why || 'unknown'})`);
    return { status: await finishRun(admin, runId, result) };
  } catch (e) {
    if (sourceCheckAbsent(e)) return { status: 'absent' };
    logServerError('[source check]', e, { checkId });
    if (runId) { try { await finishRun(admin, runId, { status: 'failed', searches: 0 }); } catch (e2) { /* the row reads as not completed once it is stale */ } }
    return { status: 'failed' };
  }
}

// Started after the realtor's request was answered, and not waited for. Off: nothing at all.
export function runInBackground(admin, checkId) {
  if (!sourceCheckOn() || !admin || !checkId) return null;
  const work = runSourceCheck(admin, checkId).catch(() => ({ status: 'failed' }));
  keepAlive(work);
  return work;
}
