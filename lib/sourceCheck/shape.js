// lib/sourceCheck/shape.js  The one door between what came back from the web and what is kept.
// Pure: no database, no network.
//
// Everything a run brings back is untrusted: the pages a search returned, and the model's
// answer, which was written after reading them. Nothing of it is kept as it came. The model is
// asked for one JSON object in a fixed shape (lib/sourceCheck/prompt.js):
//   { "findings": [{ "party", "kind", "confidence", "source_url", "phone", "registered" }] }
// and readFindings keeps a finding only when every part of it is in that shape:
//   party        employer or landlord, and one this run was allowed to research
//   kind         a code from the list for that party (lib/sourceCheck/words.js KINDS)
//   confidence   found, partial or not_found
//   source_url   for found and partial: a page address that a search of this run returned,
//                character for character. An address the model made up, or read off a page, is
//                not one and the finding is dropped. For not_found: none.
//   phone        only on a phone finding: ten digits of a North American number, written in
//                digits and the marks a number is written with, and nothing after it
//   registered   only on the registered finding: YYYY or YYYY-MM, not in the future
//   any other key, or a value of another type: the whole finding is dropped
// No sentence is read from the answer at all. The words kept are written by
// lib/sourceCheck/words.js statementFor from the codes, so text on a web page cannot put a
// sentence, an instruction or a name in front of the founder or the realtor, and cannot change
// what is saved or who is called.
// The server then adds its own lines: whether the number the tenant gave matches the public
// one, and the line for a subject that was never researched.
import { KINDS, CONFIDENCES, statementFor, MISMATCH_LINE, MATCH_LINE } from './words.js';
import { phoneDigits, phoneWords, notResearchedFindings } from './subjects.js';

const KEYS = ['party', 'kind', 'confidence', 'source_url', 'phone', 'registered'];
export const MAX_FINDINGS = 12;
const MAX_URL = 400;

// A page address as it is compared: trimmed, with no fragment and no slash at the very end.
export function urlKey(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || text.length > MAX_URL || !/^https?:\/\//i.test(text) || /[\s<>"'`\\]/.test(text)) return '';
  let u; try { u = new URL(text); } catch (e) { return ''; }
  if (u.username || u.password) return '';
  u.hash = '';
  return u.toString().replace(/\/$/, '');
}
export const hostOf = (value) => { try { return new URL(value).hostname.replace(/^www\./i, '').toLowerCase(); } catch (e) { return ''; } };

// The pages the searches of a run returned, and how many searches it made, read from the
// response's own blocks (never from its text).
export function readSearches(messages) {
  const urls = new Map(); let searches = 0;
  for (const message of Array.isArray(messages) ? messages : [messages]) {
    for (const block of (message && Array.isArray(message.content) ? message.content : [])) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'server_tool_use' && block.name === 'web_search') searches += 1;
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const r of block.content) { if (r && r.type === 'web_search_result') { const key = urlKey(r.url); if (key && !urls.has(key)) urls.set(key, key); } }
      }
    }
  }
  return { urls: [...urls.keys()], searches };
}

// The answer's text: the text blocks of the last message, joined.
export function answerText(message) {
  return (message && Array.isArray(message.content) ? message.content : []).filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('');
}

// The one JSON object in a text, or null. The outermost braces, parsed; nothing is repaired.
export function parseObject(text) {
  const s = String(text == null ? '' : text); const from = s.indexOf('{'); const to = s.lastIndexOf('}');
  if (from < 0 || to <= from) return null;
  try { const v = JSON.parse(s.slice(from, to + 1)); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; }
}

function cleanFinding(raw, { allowed, subjects, now }) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Object.keys(raw).some((k) => !KEYS.includes(k))) return null;
  const { party, kind, confidence } = raw;
  if (typeof party !== 'string' || !KINDS[party] || !subjects[party] || subjects[party].research !== true) return null;
  if (typeof kind !== 'string' || !KINDS[party].includes(kind)) return null;
  if (typeof confidence !== 'string' || !CONFIDENCES.includes(confidence)) return null;
  const has = (k) => raw[k] !== undefined && raw[k] !== null && raw[k] !== '';
  let url = null; let phone = ''; let registered = '';
  if (confidence === 'not_found') {
    if (has('source_url') || has('phone') || has('registered')) return null;
  } else {
    url = urlKey(raw.source_url);
    if (!url || !allowed.has(url)) return null;
    if (kind === 'phone') { if (typeof raw.phone !== 'string' || !/^[+\d(][\d\s().-]{6,20}$/.test(raw.phone.trim())) return null; phone = phoneDigits(raw.phone); if (!phone) return null; }
    else if (has('phone')) return null;
    if (kind === 'registered' && has('registered')) {
      if (typeof raw.registered !== 'string' || !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(raw.registered)) return null;
      const year = Number(raw.registered.slice(0, 4)); const d = new Date(now);
      if (year < 1800 || year > d.getUTCFullYear() || (year === d.getUTCFullYear() && raw.registered.length === 7 && Number(raw.registered.slice(5)) > d.getUTCMonth() + 1)) return null;
      registered = raw.registered;
    } else if (kind !== 'registered' && has('registered')) return null;
  }
  const statement = statementFor({ party, kind, confidence, phone: phoneWords(phone), registered }, now);
  if (!statement) return null;
  return { party, kind, confidence, statement, url, host: url ? hostOf(url) : null, phone: phone ? phoneWords(phone) : null };
}

// answer: the model's text. urls: the pages this run's searches returned (readSearches).
// subjects: lib/sourceCheck/subjects.js subjectsOf. -> { ok, findings, sources, dropped }
// ok is false when the answer is not the one object asked for; the run then did not complete.
export function readFindings(answer, { urls = [], subjects, now = Date.now() } = {}) {
  const fixed = notResearchedFindings(subjects);
  const body = parseObject(answer);
  if (!body || !Array.isArray(body.findings)) return { ok: false, findings: [], sources: [], dropped: 0 };
  const allowed = new Set(urls.map(urlKey).filter(Boolean));
  const kept = []; const seen = new Set(); let dropped = 0;
  for (const raw of body.findings.slice(0, 40)) {
    const f = cleanFinding(raw, { allowed, subjects: subjects || {}, now });
    if (!f || seen.has(`${f.party}:${f.kind}`) || kept.length >= MAX_FINDINGS - 4) { dropped += 1; continue; }
    seen.add(`${f.party}:${f.kind}`); kept.push(f);
  }
  dropped += Math.max(0, body.findings.length - 40);
  // The server's own line: the number the tenant gave beside the public one found for sure.
  const compared = [];
  for (const party of ['employer', 'landlord']) {
    const given = subjects && subjects[party] && subjects[party].research ? subjects[party].givenPhone : '';
    const found = kept.find((f) => f.party === party && f.kind === 'phone' && f.confidence === 'found');
    if (!given || !found) continue;
    const same = phoneDigits(found.phone) === given;
    compared.push({ party, kind: same ? 'phone_match' : 'phone_mismatch', confidence: null, statement: same ? MATCH_LINE : MISMATCH_LINE, url: null, host: null, phone: null });
  }
  const order = (f) => (f.party === 'employer' ? 0 : 1);
  const findings = [...kept, ...compared, ...fixed].sort((a, b) => order(a) - order(b));
  const sources = [...new Set(findings.map((f) => f.url).filter(Boolean))];
  return { ok: true, findings, sources, dropped };
}

// A stored row's findings, read back: only the seven parts this file writes, a sentence of a
// card's length and a page address in the form it is kept in. Anything else on a row is left out.
const SHOWN = ['party', 'kind', 'confidence', 'statement', 'url', 'host', 'phone'];
export function shownFindings(stored) {
  return (Array.isArray(stored) ? stored : []).filter((f) => f && typeof f === 'object' && KINDS[f.party] && typeof f.statement === 'string' && f.statement && f.statement.length <= 200 && (f.url == null || urlKey(f.url) === f.url))
    .slice(0, 16).map((f) => Object.fromEntries(SHOWN.map((k) => [k, f[k] == null ? null : f[k]])));
}
