// The application number and owner token: the generator and every validator agree, and the
// numbers minted before 4f5626d (hex segments) keep working.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isApplicationNumber, isOwnerToken, newApplicationNumber, newOwnerToken, ID_ALPHABET, LEGACY_NUMBER_RE } from '../lib/applicationIds.js';

test('new format: what the generator produces passes, including the real number that failed', () => {
  assert.equal(isApplicationNumber('RL-2026-MCKQ-PW9U'), true);
  for (let i = 0; i < 200; i++) { const n = newApplicationNumber(); assert.equal(isApplicationNumber(n), true, n); assert.match(n, new RegExp(`^RL-\\d{4}-[${ID_ALPHABET}]{4}-[${ID_ALPHABET}]{4}$`)); }
  assert.equal(isApplicationNumber(' rl-2026-mckq-pw9u '), true, 'normalizes case and whitespace');
});

test('old format: hex segments minted before 4f5626d still pass', () => {
  for (const n of ['RL-2026-E3E8-3349', 'RL-2026-16DD-2F40', 'RL-2026-137E-400C', 'RL-2025-0000-FFFF']) {
    assert.equal(LEGACY_NUMBER_RE.test(n), true, `${n} is the old format`);
    assert.equal(isApplicationNumber(n), true, n);
  }
});

test('junk is refused: wrong prefix, wrong length, the letters the alphabet skips, a missing segment', () => {
  for (const n of ['RL-2026-MCKQ', 'XX-2026-MCKQ-PW9U', 'RL-26-MCKQ-PW9U', 'RL-2026-MCKQ-PW9UU', 'RL-2026-IOL1-PW9U', 'RL-2026-MCK-PW9U', '', null, 'RL-2026-MCKQ-PW9U; drop']) {
    assert.equal(isApplicationNumber(n), false, String(n));
  }
});

test('owner token: 32 characters of the alphabet, new and old generators alike; anything else refused', () => {
  for (let i = 0; i < 50; i++) { const t = newOwnerToken(); assert.equal(t.length, 32); assert.equal(isOwnerToken(t), true); }
  const legacy = 'ABCDEFGHJKMNPQRSTUVWXYZ234567892'; // the pre 4f5626d generator used this alphabet with Math.random
  assert.equal(isOwnerToken(legacy), true);
  assert.equal(isOwnerToken(legacy.toLowerCase()), true, 'a pasted lower case key normalizes');
  assert.equal(isOwnerToken(legacy.slice(0, 31)), false);
  assert.equal(isOwnerToken(`${legacy}A`), false);
  assert.equal(isOwnerToken('ABCDEFGHJKMNPQRSTUVWXYZ23456789O'), false, 'O is not in the alphabet');
  assert.equal(isOwnerToken(''), false);
});

test('every validator reads the shared helper; no hex only regex remains', () => {
  const files = ['pages/my-application.js', 'pages/api/application/manage.js', 'pages/api/tenant/profile.js', 'pages/api/tenant/sync-application.js', 'pages/api/listings/add-applicant.js', 'pages/api/applications/mirror.js', 'pages/api/generate.js'];
  for (const f of files) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\[A-F0-9\]\{4\}/, `${f} still carries the hex regex`);
    assert.match(src, /lib\/applicationIds/, `${f} imports the helper`);
  }
});

// ── the year ────────────────────────────────────────────────────────────────────────────────────
// December 31, 9 in the evening in Toronto: the server, in UTC, is already in January. The year of
// a new number is Toronto's (lib/dates.js listingYear), on any machine; in British Columbia the
// same moment is 6 in the evening, the same year. A number never changes once it is made.
test('the year of a new application number is the year in Toronto, on a server in UTC and on any machine', async (t) => {
  const { clockAt } = await import('./helpers/clockAt.mjs');
  const { applicationYear } = await import('../lib/applicationIds.js');
  const { listingYear } = await import('../lib/dates.js');
  const startTz = process.env.TZ;
  t.after(() => { if (startTz === undefined) delete process.env.TZ; else process.env.TZ = startTz; });
  const EVE = '2027-01-01T02:00:00Z'; // December 31, 2026, 21:00 in Toronto
  for (const zone of ['UTC', 'Asia/Tehran', 'Pacific/Kiritimati', 'America/Toronto', 'Pacific/Honolulu']) {
    process.env.TZ = zone;
    clockAt(t, EVE);
    assert.equal(new Date().getUTCFullYear(), 2027, 'the server is in 2027');
    assert.equal(applicationYear(), 2026, `${zone}: Toronto is still in 2026`);
    for (let i = 0; i < 20; i++) { const n = newApplicationNumber(); assert.match(n, /^RL-2026-/, `${zone}: ${n}`); assert.equal(isApplicationNumber(n), true); }
    assert.equal(applicationYear('BC'), 2026); assert.equal(applicationYear('ON'), 2026); assert.equal(applicationYear('QC'), 2026, 'a province not known reads Toronto');
  }
  // Five hours on it is the new year in Toronto, and three hours after that in Vancouver.
  assert.equal(listingYear('ON', new Date('2027-01-01T04:59:59Z')), 2026); assert.equal(listingYear('ON', new Date('2027-01-01T05:00:00Z')), 2027);
  assert.equal(listingYear('BC', new Date('2027-01-01T07:59:59Z')), 2026); assert.equal(listingYear('BC', new Date('2027-01-01T08:00:00Z')), 2027);
  assert.match(newApplicationNumber(2031), /^RL-2031-/, 'a year handed in is used as it is');
  // Existing numbers never change: every validator takes any year, and nothing rewrites one.
  for (const n of ['RL-2025-0000-FFFF', 'RL-2026-MCKQ-PW9U', 'RL-2027-ABCD-EFGH']) assert.equal(isApplicationNumber(n), true, n);
  const ids = readFileSync(new URL('../lib/applicationIds.js', import.meta.url), 'utf8');
  assert.ok(!/getFullYear\(\)/.test(ids), 'lib/applicationIds.js reads no year on the machine\'s clock');
  // A referred application's number (lib/referrals.js) takes the same year.
  const referrals = readFileSync(new URL('../lib/referrals.js', import.meta.url), 'utf8');
  assert.match(referrals, /const rl = `RL-\$\{applicationYear\(\)\}-/);
  assert.ok(!/RL-\$\{new Date\(\)\.getFullYear\(\)\}/.test(referrals));
});

test('a British Columbia listing takes its own year and its own day: the application number and the renewal email', async () => {
  const { applicationYear } = await import('../lib/applicationIds.js');
  // 9:30 in the evening in Vancouver on December 31: Toronto is already in the new year.
  const lateWest = new Date('2027-01-01T05:30:00Z');
  assert.equal(applicationYear('ON', lateWest), 2027); assert.equal(applicationYear('BC', lateWest), 2026, 'a BC listing is still in 2026');
  const generate = readFileSync(new URL('../pages/api/generate.js', import.meta.url), 'utf8');
  assert.match(generate, /applicationNumber = newApplicationNumber\(applicationYear\(province \|\| await submitProvince\(inviteToken, /, 'the number is minted with the listing\'s province\'s year');
  assert.ok(!/newApplicationNumber\(\);/.test(generate), 'never with the server\'s own');
  // The renewal email's last day reads on the listing's clock.
  const { renewalEmail } = await import('../lib/pipelineState.js');
  const ends = '2026-12-13T05:30:00Z'; // December 12 in the evening in Vancouver, already December 13 in Toronto
  const mail = (province) => renewalEmail({ realtorName: 'Sam', applicantName: 'Priya Shah', email: 'p@example.com', expiresAt: ends, keepUrl: 'https://rentletter.test/keep/x', province }).text;
  assert.match(mail('BC'), /ends on December 12, 2026\./); assert.match(mail('ON'), /ends on December 13, 2026\./); assert.match(mail(null), /ends on December 13, 2026\./, 'Toronto when the province is not known');
  const pipeline = readFileSync(new URL('../lib/pipeline.js', import.meta.url), 'utf8');
  assert.match(pipeline, /province: listingProvince\(place, prof\) \}\);/);
  assert.match(pipeline, /\.select\('id, full_name, email, province'\)/);
});
