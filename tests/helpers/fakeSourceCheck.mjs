// tests/helpers/fakeSourceCheck.mjs  The source check's stand ins: the rules
// db/041-source-check.sql holds in the database, for the fake database (tests/helpers/
// fakeStack.mjs fakeDb, which runs no trigger and no function of its own), and the web a run
// searches, which no test ever reaches. The real file is proved against a real Postgres in
// scripts/verify-migrations.mjs; this keeps the routes and the walk honest on the same rules:
//   start_source_check   one run a check, one more when asked again, the cap in any 24 hours;
//                        past the cap one row that says so and nothing started
//   a run                a finished one never changes; a running one changes only by finishing
// sourceCheckRules() is one entry of fakeDb's `rules`; sourceCheckTables() the one empty table.
//
// webAnswer({ pages, findings, searches }) is a message as the Anthropic API returns one after
// web searches: the search blocks, the result blocks that name each page, then the answer's
// text. answerWith(stack, fn) lets a test answer a source check's request and leaves every
// other request to the fake it already had.
const refuse = (message, code = 'P0001') => ({ code, message });
const OPEN = ['requested', 'in_progress'];

export const sourceCheckTables = () => ({ source_check_runs: [] });

export function sourceCheckRules({ now = () => Date.now() } = {}) {
  return {
    rpc: {
      start_source_check: async ({ p_check_id, p_cap, p_again, p_model }, db) => {
        if (!db.source_check_runs) return { data: null, error: { code: '42883', message: 'function start_source_check does not exist' } };
        const check = (db.verification_checks || []).find((c) => String(c.id) === String(p_check_id));
        if (!check) return { data: { status: 'not_found' }, error: null };
        if (!OPEN.includes(check.status)) return { data: { status: 'closed' }, error: null };
        const mine = db.source_check_runs.filter((r) => String(r.check_id) === String(p_check_id));
        const made = mine.filter((r) => r.run_number > 0).length;
        if (made >= 2) return { data: { status: 'no_more' }, error: null };
        if (made === 1 && p_again !== true) return { data: { status: 'already' }, error: null };
        if (mine.some((r) => r.status === 'running' && now() - new Date(r.started_at).getTime() < 180000)) return { data: { status: 'already' }, error: null };
        const used = db.source_check_runs.filter((r) => r.run_number > 0 && now() - new Date(r.started_at).getTime() < 86400000).length;
        const at = new Date(now()).toISOString();
        const row = (over) => ({ id: `source_check_runs-${db.source_check_runs.length + 1}`, check_id: p_check_id, findings: [], sources: [], searches: 0, model: null, started_at: at, finished_at: null, ...over });
        if (used >= Math.max(0, p_cap == null ? 100 : p_cap)) {
          if (!mine.some((r) => r.run_number === 0)) db.source_check_runs.push(row({ run_number: 0, status: 'daily_limit', finished_at: at }));
          return { data: { status: 'daily_limit' }, error: null };
        }
        const run = row({ run_number: made + 1, status: 'running', model: p_model || null });
        db.source_check_runs.push(run);
        return { data: { status: 'started', run_id: run.id, run_number: run.run_number }, error: null };
      },
    },
    before(q, db, hit) {
      if (q.table !== 'source_check_runs') return null;
      if (q.op === 'update') {
        if (hit.some((r) => r.status !== 'running')) return refuse('source_check_runs: a finished run never changes.');
        if (!['done', 'failed'].includes(q.payload.status)) return refuse('source_check_runs: a running run changes only by finishing.');
        if (q.payload.status !== 'done' && ((q.payload.findings || []).length || (q.payload.sources || []).length)) return refuse('new row for relation "source_check_runs" violates check constraint "source_check_runs_empty_unless_done"', '23514');
        if ((q.payload.findings || []).length > 16) return refuse('new row for relation "source_check_runs" violates check constraint "source_check_runs_findings_shape"', '23514');
      }
      return null;
    },
  };
}

// pages: [{ url, title }] the searches returned. findings: what the answer's JSON holds (or
// text: the answer as written, when a test wants words of its own). searches: how many were made.
export function webAnswer({ pages = [], findings = [], searches = 1, text = null, stop = 'end_turn' } = {}) {
  const content = [];
  for (let i = 0; i < searches; i += 1) {
    content.push({ type: 'server_tool_use', id: `srvtoolu_${i}`, name: 'web_search', input: { query: `search ${i + 1}` } });
    content.push({ type: 'web_search_tool_result', tool_use_id: `srvtoolu_${i}`, content: i === 0 ? pages.map((p) => ({ type: 'web_search_result', url: p.url, title: p.title || 'A page', encrypted_content: 'x', page_age: null })) : [] });
  }
  content.push({ type: 'text', text: text == null ? JSON.stringify({ findings }) : text });
  return { id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', content, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: searches } } };
}

// Whether a request body is a source check's: it carries the web search tool.
export const isSourceCheckRequest = (body) => !!body && Array.isArray(body.tools) && body.tools.some((t) => t && t.name === 'web_search');

// answer(body) -> a message, or throws. Every other request goes to the answer the stack had.
export function answerWith(stack, answer) {
  const before = stack.anthropic.answer;
  const seen = [];
  stack.anthropic.answer = async (body) => {
    if (isSourceCheckRequest(body)) { seen.push(body); return answer(body); }
    return before ? before(body) : undefined;
  };
  return seen;
}

// A client handed straight to lib/sourceCheck/run.js research, for the unit tests.
export function fakeClient(answer) {
  const calls = [];
  return { calls, messages: { create: async (body, options) => { calls.push({ body, options }); return answer(body, options, calls.length); } } };
}
