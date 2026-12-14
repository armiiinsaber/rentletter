// Pilot link codes (lib/pilot/code.js, lib/pilot/shape.js): the company's slug, a dash, then four
// random characters, in the one shape the database, the page and the sign up page all hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const K = await import('../lib/pilot/code.js');
const S = await import('../lib/pilot/shape.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a code is the company slug and four random characters, as the prompt asked: /pilot/dash-7k2q', () => {
  const picks = [5, 26, 9, 14]; let i = 0;
  const code = K.pilotCode('Dash', () => picks[i++]);
  assert.equal(code, `dash-${[5, 26, 9, 14].map((n) => K.CODE_ALPHABET[n]).join('')}`);
  assert.match(code, /^dash-[a-z2-9]{4}$/);
  assert.equal(K.pilotUrl('dash-7k2q'), 'https://rentletter.ca/pilot/dash-7k2q');
  assert.ok(S.isPilotCode('dash-7k2q'), 'the example in the prompt is a code');
});

test('the slug: lower case, accents folded, every run of other characters one dash, never empty', () => {
  for (const [name, slug] of [['Dash', 'dash'], ['Dash Realty Inc.', 'dash-realty-inc'], ['  North   Shore  ', 'north-shore'], ['Café Immobilier Ébène', 'cafe-immobilier-ebene'], ["O'Brien & Sons", 'o-brien-sons'], ['99 Homes', '99-homes'], ['!!!', 'pilot'], ['', 'pilot'], ['東京', 'pilot']]) assert.equal(K.companySlug(name), slug, name);
  const long = K.companySlug('A'.repeat(200)); assert.ok(long.length <= K.SLUG_MAX);
  assert.ok(!/-$/.test(K.companySlug(`${'ab '.repeat(13)}x`)), 'a slug cut at its limit does not end on a dash');
});

test('the four characters: from an alphabet with nothing that reads as something else, and random', () => {
  assert.equal(K.CODE_TAIL, 4);
  for (const ch of ['0', '1', 'i', 'l', 'o']) assert.ok(!K.CODE_ALPHABET.includes(ch), `${ch} is not in the alphabet`);
  assert.equal(new Set(K.CODE_ALPHABET).size, K.CODE_ALPHABET.length);
  assert.match(K.CODE_ALPHABET, /^[a-z2-9]+$/, 'every character is one the database check takes');
  const seen = new Set(); for (let n = 0; n < 400; n++) { const c = K.pilotCode('Dash'); assert.ok(S.isPilotCode(c), c); seen.add(c); }
  assert.ok(seen.size > 390, 'four hundred codes for one company are, but for a rare pair, four hundred different codes');
  assert.ok(K.CODE_ALPHABET.length ** K.CODE_TAIL > 900000, 'more than nine hundred thousand endings for a company: no guessing another link');
  assert.match(read('lib/pilot/code.js'), /import \{ randomInt \} from 'node:crypto';/, 'the random source is the system one, never Math.random');
  assert.doesNotMatch(read('lib/pilot/code.js'), /Math\.random/);
});

test('what is a code and what is not, the same on the server, on the sign up page and in the database', () => {
  for (const ok of ['dash-7k2q', 'north-shore-9xk4', '99-homes-abcd', 'a-2222']) assert.equal(S.isPilotCode(ok), true, ok);
  for (const bad of ['', 'dash', 'dash-7k2', 'Dash-7k2q', 'dash--7k2q', 'dash-7k2q-', '-dash-7k2q', 'dash 7k2q', 'dash-7k2q/x', 'dash-7k10', `${'a'.repeat(60)}-7k2q`, null, 7]) assert.equal(S.isPilotCode(bad), false, String(bad));
  assert.equal(S.normalizePilotCode('  DASH-7K2Q '), 'dash-7k2q');
  assert.ok(read('db/039-pilot-onboarding.sql').includes(`code ~ '${S.PILOT_CODE.source}'`), 'db/039 holds the very same pattern');
  assert.equal(K.PILOT_CODE, S.PILOT_CODE, 'one pattern, exported from both');
  // The sign up page is the browser's: it reads the shape from the file with nothing of the server in it.
  assert.match(read('pages/signup.js'), /from '\.\.\/lib\/pilot\/shape'/);
  assert.doesNotMatch(read('lib/pilot/shape.js'), /node:|require\(|import /);
});
