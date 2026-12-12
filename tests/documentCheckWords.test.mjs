// No result, label, reason, note, button or email of the edit check uses a banned word
// (lib/documentCheck/rules.js BANNED_WORDS: fake, fraud, forged, verified, AI), a dash as
// punctuation, or the name of a province. Read from the constants themselves, from every string
// in the component and the two routes, and from the email as it is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RULES = await import('../lib/documentCheck/rules.js');
const MAIL = await import('../lib/documentCheck/emails.js');
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// A banned word as a word of its own, in any case, and with an ending ("faked", "forgery" is
// caught by its stem below).
const BANNED = /\b(fak(e|ed|es|ing)|fraud\w*|forg(e|ed|ery|eries|ing)|verif(y|ied|ies|ication)|unverified|ai)\b/i;
const DASH = /[—–]|\s-\s/;
const strings = (code) => [...code.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}]+)</g)].map((m) => m[1] ?? m[2] ?? m[3]).filter((s) => s && /[A-Za-z]{3}/.test(s));

test('the banned words are the five asked for', () => {
  assert.deepEqual([...RULES.BANNED_WORDS], ['fake', 'fraud', 'forged', 'verified', 'AI']);
  for (const w of RULES.BANNED_WORDS) assert.match(w, BANNED, `the test catches ${w}`);
  for (const ok of ['said', 'again', 'paid', 'email', 'detail']) assert.doesNotMatch(ok, BANNED, ok);
});

test('no result, label, reason or note uses one', () => {
  const lines = [...RULES.ALL_LINES, ...Object.values(RULES.RESULT_LINES), ...RULES.REASON_CODES.map(RULES.reasonLine), RULES.ageNote(31), RULES.ageNote(400), ...RULES.MISMATCHES.map(RULES.mismatchNote), RULES.CHECK_LABEL, RULES.FRESH_LABEL];
  assert.ok(lines.length > 20);
  for (const line of lines) { assert.ok(line, 'a line'); assert.doesNotMatch(line, BANNED, line); assert.doesNotMatch(line, DASH, line); assert.doesNotMatch(line, /Ontario|British Columbia|\bBC\b/, line); }
  // Every reason reads as plain words, short enough for one line of a card.
  for (const code of RULES.REASON_CODES) assert.ok(RULES.reasonLine(code).length <= 72, RULES.reasonLine(code));
});

test('nor does the email, as it is sent', () => {
  const mail = MAIL.freshDownloadEmail({ realtorName: 'Sarah Chen', listingName: '210 Carlaw Ave, Unit 4', uploadUrl: 'https://rentletter.ca/upload/0123456789abcdef0123456789abcdef' });
  const seen = `${mail.subject}\n${mail.text}\n${mail.html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')}`;
  assert.doesNotMatch(seen, BANNED); assert.doesNotMatch(seen.replace(/https:\S+/g, ''), DASH); assert.doesNotMatch(seen, /Ontario|British Columbia/);
  for (const line of Object.values(MAIL.FRESH_COPY)) { const s = typeof line === 'function' ? line('Sarah Chen', ' for 210 Carlaw Ave') : line; assert.doesNotMatch(s, BANNED, s); assert.doesNotMatch(s, DASH, s); }
  // No blame: it asks, says how, and names nothing found in the last file.
  assert.doesNotMatch(seen, /edited|looks|tamper|altered|suspic|problem|wrong|issue|must|required|failed/i);
  assert.match(mail.text, /would like a new copy of your credit report/);
});

test('nor does any string in the component, the routes or the library', () => {
  for (const f of ['components/documentCheck/EditCheck.js', 'pages/api/documents/checks.js', 'pages/api/documents/ask-fresh.js', 'lib/documentCheck/rules.js', 'lib/documentCheck/emails.js', 'lib/documentCheck/store.js', 'lib/documentCheck/run.js', 'lib/documentCheck/check.js']) {
    const own = strings(src(f)).filter((s) => !/^(fake|fraud|forged|verified|AI)$/.test(s)); // the list of banned words itself
    assert.ok(own.length > 0, f);
    for (const s of own) assert.doesNotMatch(s, BANNED, `${f}: ${s}`);
  }
});
