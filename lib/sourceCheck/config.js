// lib/sourceCheck/config.js  SERVER ONLY. The source check's switch, its model and its limits,
// each in one place.
//
//   SOURCE_CHECK_ENABLED    the switch, read from the environment on every call. The feature is
//                           on only when it is exactly "1". Unset, or anything else: nothing
//                           runs, nothing shows and nothing is spent.
//   SOURCE_CHECK_DAILY_CAP  how many runs may start in any 24 hours, across every realtor.
//                           100 unless set to a whole number from 0 to 10,000.
//   SOURCE_CHECK_MODEL      THE MODEL, in one place. Change this line to switch it. Today it is
//                           the Sonnet model Trent uses (lib/trent/prompt.js TRENT_MODEL).
//   SOURCE_CHECK_REQUEST    how the model is asked: no thinking before the answer
//                           (between_tools is this model's off setting; a new SOURCE_CHECK_MODEL
//                           needs this line looked at too) and low effort, so a run fits its
//                           60 seconds.
// The limits of one run: 8 searches and 60 seconds. The limits of one check, one run and one
// more when the founder asks, are held by the database (db/041-source-check.sql
// start_source_check), and so is the daily cap.
export const SOURCE_CHECK_MODEL = 'claude-sonnet-5-5';
export const SOURCE_CHECK_MAX_TOKENS = 4000;
export const SOURCE_CHECK_REQUEST = Object.freeze({ thinking: Object.freeze({ type: 'between_tools' }), output_config: Object.freeze({ effort: 'low' }) });
export const MAX_SEARCHES = 8;
export const MAX_RUN_MS = 60000;
export const MAX_RUNS_A_CHECK = 2;
export const DEFAULT_DAILY_CAP = 100;
// A run still marked running after this long was cut short (the server stopped under it): it
// reads as one that did not complete. The same three minutes are in the database's function.
export const STALE_RUN_MS = 3 * 60 * 1000;
// The web search tool: the plain one, whose results come back as blocks that name each page, so
// a finding's source can be held to a page a search really returned (lib/sourceCheck/shape.js).
export const SEARCH_TOOL = Object.freeze({ type: 'web_search_20250305', name: 'web_search' });

export const sourceCheckOn = (env = process.env) => env.SOURCE_CHECK_ENABLED === '1';
export function dailyCap(env = process.env) {
  const raw = String(env.SOURCE_CHECK_DAILY_CAP == null ? '' : env.SOURCE_CHECK_DAILY_CAP).trim();
  if (!/^\d{1,5}$/.test(raw)) return DEFAULT_DAILY_CAP;
  const n = Number(raw);
  return n <= 10000 ? n : DEFAULT_DAILY_CAP;
}
