// lib/sourceCheck/run.js  SERVER ONLY. One run of a source check: the model is asked once, with
// the web search tool, inside the run's two limits, and what comes back goes through
// lib/sourceCheck/shape.js before anything is kept.
//
//   8 searches    max_uses on the tool, so the API itself stops the ninth; the blocks of the
//                 answer are counted again here, and a run that shows more did not complete
//   60 seconds    one clock for the whole run, the paused turns it resumes included; past it
//                 the request is aborted and the run did not complete
// Nothing here throws into its caller: a run ends as { status: 'done', findings, sources,
// searches } or { status: 'failed', why }, where why is a code for the server's log and never a
// word of the subjects or of a page. A subject that may not be researched is never sent: when
// neither may be, no request is made at all and nothing is spent.
import Anthropic from '@anthropic-ai/sdk';
import { SOURCE_CHECK_MODEL, SOURCE_CHECK_MAX_TOKENS, SOURCE_CHECK_REQUEST, SEARCH_TOOL, MAX_SEARCHES, MAX_RUN_MS } from './config.js';
import { SYSTEM_PROMPT, userMessage } from './prompt.js';
import { readSearches, readFindings, answerText } from './shape.js';
import { notResearchedFindings } from './subjects.js';

const MAX_RESUMES = 3;
const failed = (why, searches = 0) => ({ status: 'failed', why, findings: [], sources: [], searches: Math.min(MAX_SEARCHES, searches) });

// subjects: lib/sourceCheck/subjects.js subjectsOf. client: an Anthropic client (the tests hand
// one in). maxMs and now are the clock, for the tests.
export async function research(subjects, { client = null, now = () => Date.now(), maxMs = MAX_RUN_MS } = {}) {
  const any = !!(subjects && ((subjects.employer && subjects.employer.research) || (subjects.landlord && subjects.landlord.research)));
  if (!any) return { status: 'done', findings: notResearchedFindings(subjects), sources: [], searches: 0 };
  if (!client && !process.env.ANTHROPIC_API_KEY) return failed('no_key');
  const started = now();
  const abort = new AbortController();
  // The clock stops the run even when the request itself never answers.
  let late = null;
  const clock = new Promise((resolve) => { late = resolve; });
  const timer = setTimeout(() => { abort.abort(); late(null); }, maxMs);
  try {
    const anthropic = client || new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const messages = [{ role: 'user', content: userMessage(subjects) }];
    const turns = [];
    for (let round = 0; round <= MAX_RESUMES; round += 1) {
      const used = readSearches(turns).searches;
      const left = maxMs - (now() - started);
      if (left <= 0 || abort.signal.aborted) return failed('too_long', used);
      if (used >= MAX_SEARCHES && round > 0) return failed('searches_spent', used);
      const asked = anthropic.messages.create({
        model: SOURCE_CHECK_MODEL,
        max_tokens: SOURCE_CHECK_MAX_TOKENS,
        ...SOURCE_CHECK_REQUEST,
        system: SYSTEM_PROMPT,
        tools: [{ ...SEARCH_TOOL, max_uses: MAX_SEARCHES - used }],
        messages,
      }, { timeout: left, maxRetries: 0, signal: abort.signal });
      // A request that fails after the clock has ended the run has nobody left to tell.
      const message = await Promise.race([clock, asked.then((m) => m, (e) => { if (abort.signal.aborted) return null; throw e; })]);
      if (message === null || abort.signal.aborted || now() - started > maxMs) return failed('too_long', readSearches(message ? [...turns, message] : turns).searches);
      turns.push(message);
      if (message && message.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: message.content }); continue; }
      const { urls, searches } = readSearches(turns);
      if (searches > MAX_SEARCHES) return failed('too_many_searches', searches);
      if (!message || message.stop_reason === 'refusal') return failed('declined', searches);
      const read = readFindings(answerText(message), { urls, subjects, now: now() });
      if (!read.ok) return failed('not_the_shape', searches);
      return { status: 'done', findings: read.findings, sources: read.sources, searches, dropped: read.dropped };
    }
    return failed('paused_too_often', readSearches(turns).searches);
  } catch (e) {
    return failed(abort.signal.aborted ? 'too_long' : `error:${String((e && (e.status || e.name)) || 'unknown').slice(0, 40)}`);
  } finally {
    clearTimeout(timer);
  }
}
