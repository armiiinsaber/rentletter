// No line, label, button or state of the source check uses a banned word (fake, fraud, forged,
// verified, AI), a dash as punctuation or the name of a province. Read from the copy itself
// (lib/sourceCheck/words.js), from every sentence the server can write for a finding, and from
// every string in the components, the routes and the library, the instructions to the model
// included. Import paths and the names of tables are not words anyone reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const W = await import('../lib/sourceCheck/words.js');
const P = await import('../lib/sourceCheck/prompt.js');
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const BANNED = /\b(fak(e|ed|es|ing)|fraud\w*|forg(e|ed|ery|eries|ing)|verif(y|ied|ies|ication)|unverified|ai)\b/i;
const DASH = /[—–]|\s-\s/;
const PROVINCE = /Ontario|British Columbia|\bBC\b/;
const strings = (code) => [...code.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^import [^\n]*$/gm, '').matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|>([^<>{}]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]).filter((s) => s && /[A-Za-z]{3}/.test(s));
// A name of the database or of a route, never read by a person.
const NAME = /^(verification_checks|verification_phones|[a-z_]+|\/api\/[A-Za-z/?=&]+)$/;

test('the banned words are the five asked for, and the test catches each', () => {
  assert.deepEqual([...W.BANNED_WORDS], ['fake', 'fraud', 'forged', 'verified', 'AI']);
  for (const w of W.BANNED_WORDS) assert.match(w, BANNED, w);
  for (const ok of ['said', 'again', 'paid', 'email', 'detail', 'Run again']) assert.doesNotMatch(ok, BANNED, ok);
});

test('no line of the copy uses one, a dash or a province', () => {
  const lines = W.allLines();
  assert.ok(lines.length > 25, `${lines.length} lines`);
  for (const line of lines) { assert.ok(line, 'a line'); assert.doesNotMatch(line, BANNED, line); assert.doesNotMatch(line, DASH, line); assert.doesNotMatch(line, PROVINCE, line); }
  assert.equal(W.SOURCE_LABEL, 'Source check');
  assert.equal(W.MISMATCH_LINE, "The number given doesn't match the business's public number.");
  assert.equal(W.PRIVATE_LINE, 'Private landlord, not researched');
  assert.deepEqual([W.RUN_LINES.failed, W.RUN_LINES.daily_limit], ["Source check didn't complete", 'Not run, daily limit']);
  assert.deepEqual([W.PANEL_COPY.use, W.PANEL_COPY.again, W.CALLED_SOURCE.independent], ['Use this number', 'Run again', 'Found independently']);
});

test('nor does any sentence the server can write for a finding, and a recent registration is a plain fact', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  let count = 0;
  for (const party of W.PARTIES) for (const kind of [...W.KINDS[party], ...W.SERVER_KINDS]) for (const confidence of W.CONFIDENCES) for (const registered of ['', '2014', '2026', '2026-06']) {
    const s = W.statementFor({ party, kind, confidence, phone: '416 555 0100', registered }, now);
    if (!s) continue;
    count += 1;
    assert.doesNotMatch(s, BANNED, s); assert.doesNotMatch(s, DASH, s); assert.doesNotMatch(s, PROVINCE, s);
    // Never a judgement.
    assert.doesNotMatch(s, /suspicious|warning|risk|caution|red flag|unusual|concern|beware|only|just|new business|shell|legitimate|real\b|genuine|trust/i, s);
    assert.ok(s.length <= 120, s);
  }
  assert.ok(count >= 20, `${count} sentences`);
  const lately = W.statementFor({ party: 'employer', kind: 'registered', confidence: 'found', registered: '2026-06' }, now);
  assert.match(lately, /registered/i); assert.match(lately, /12 months/);
});

test('nor does any string in the components, the routes or the library, the model\'s instructions included', () => {
  const files = [...readdirSync(new URL('../lib/sourceCheck/', import.meta.url)).map((f) => `lib/sourceCheck/${f}`), 'pages/api/sourceCheck/findings.js', 'pages/api/sourceCheck/office.js', 'components/sourceCheck/SourceCheckPanel.js', 'components/sourceCheck/SourceCheckItem.js'];
  assert.ok(files.length >= 14, `${files.length} files`);
  for (const f of files) {
    const own = strings(src(f)).filter((s) => !/^(fake|fraud|forged|verified|AI)$/.test(s) && !NAME.test(s));
    for (const s of own) { assert.doesNotMatch(s, BANNED, `${f}: ${s}`); assert.doesNotMatch(s, /[—–]/, `${f}: ${s}`); assert.doesNotMatch(s, PROVINCE, `${f}: ${s}`); }
  }
  const told = `${P.SYSTEM_PROMPT}\n${P.userMessage({ area: 'Toronto', employer: { research: true, name: 'Employer A1A1', role: 'Analyst' }, landlord: { research: false } })}`;
  assert.doesNotMatch(told, BANNED); assert.doesNotMatch(told, /[—–]/);
  // The comments too say nothing with a dash.
  for (const f of [...files, 'db/041-source-check.sql', 'tests/helpers/fakeSourceCheck.mjs', 'tests/sourceCheck.test.mjs', 'tests/routes/sourceCheck.test.mjs']) assert.doesNotMatch(src(f).replace(/DASH = [^\n]*/g, ''), /[—–]/, f);
});
