// Selling copy never names Ontario and BC (edit-check-copy): the landing page, the FAQ's general
// answers, meta and social tags, the emails and their footers, and the sign up flow say what a
// realtor gets without a place. The provinces stay wherever they are legal or functional: the
// terms, the privacy policy, the compliance page, the province pickers and the app's own rules.
// One sentence cannot be said without a place and waits for the founder's decision: the FAQ's
// "Is it only for Ontario?" and its answer, held here as they are so the decision is one change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const src = (f) => readFileSync(join(ROOT, f), 'utf8');
const PAIR = /Ontario\s*(and|&amp;|&|or|,|\/)\s*(BC\b|B\.C\.|British Columbia)|(BC\b|B\.C\.|British Columbia)\s*(and|&amp;|&|or|,|\/)\s*Ontario|\bON\s*(and|&amp;|&|or)\s*BC\b/i;
// Comments say why the code is as it is and are not copy.
const copyOf = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/ .*$/gm, '$1');

const emails = readdirSync(join(ROOT, 'lib')).filter((f) => /Emails\.js$/.test(f)).map((f) => `lib/${f}`);
const SELLING = [
  'pages/index.js', 'pages/signup.js', 'pages/signin.js', 'pages/join/index.js', 'pages/join/[code].js', 'pages/realtors.js', 'pages/landlord.js',
  'pages/onboarding.js', 'pages/billing.js', 'pages/demo.js', 'pages/_app.js', 'pages/_document.js', 'pages/forgot-password.js', 'pages/reset-password.js',
  'components/dashboard/Paywall.js', 'components/ui.js', 'pages/api/send.js', 'lib/nudges.js', 'lib/verification/emails.js', 'lib/documentCheck/emails.js',
  'scripts/brand/kit.mjs', 'public/manifest.webmanifest', 'public/offline.html', ...emails,
].filter((f) => existsSync(join(ROOT, f)));

test('no selling page, meta tag, social tag or email names Ontario and BC', () => {
  assert.ok(SELLING.length >= 16 && emails.length >= 4, `the files were found (${SELLING.length}, ${emails.length} email files)`);
  for (const f of SELLING) assert.doesNotMatch(copyOf(src(f)), PAIR, f);
  const home = src('pages/index.js');
  assert.match(home, /const META_DESCRIPTION = 'Tenants apply from one link and Rentletter reads every document before you open it, ranked against your listing\. Built for realtors\.';/);
  assert.match(home, /<meta name="description" content=\{META_DESCRIPTION\} \/>/); assert.match(home, /<meta property="og:description" content=\{META_DESCRIPTION\} \/>/);
  assert.doesNotMatch(copyOf(home), /Ontario|British Columbia|\bBC\b/, 'the landing page names no province at all');
  // The emails' footers: the name and the address, nothing between them.
  for (const f of emails) if (/rentletter\.ca<\/p>/.test(src(f))) assert.match(src(f), /Rentletter &middot; rentletter\.ca<\/p>/, f);
  assert.match(src('pages/api/send.js'), /\n\s+Not legal advice\n/);
});

test("the FAQ's general answers name no market, and the one question about place waits for a decision", () => {
  const faq = copyOf(src('pages/faq.js'));
  assert.match(faq, /send a co branded shortlist to your landlord client\. Built in Toronto\.',/);
  const pairs = faq.split('\n').filter((l) => PAIR.test(l));
  assert.deepEqual(pairs.map((l) => l.trim()), ["a: 'No. Ontario and British Columbia.',"], 'only the answer to "Is it only for Ontario?" names the two');
  assert.match(faq, /q: 'Is it only for Ontario\?',\n\s+a: 'No\. Ontario and British Columbia\.',/);
});

test('the provinces stay where they are legal or functional', () => {
  for (const f of ['pages/terms.js', 'pages/privacy.js', 'pages/compliance.js', 'lib/provinces.js', 'lib/applyAge.js', 'lib/dates.js']) assert.match(src(f), /Ontario/, f);
  assert.match(src('pages/compliance.js'), /Screening for Ontario and BC\./, 'the compliance page keeps its heading');
  assert.match(src('components/dashboard/ProfileEditorBody.js'), /The province you operate in\. Sets rules like the tenant age of majority \(Ontario 18, BC 19\)\./, 'the province picker keeps its note');
  assert.match(src('components/listings/ListingSetupModal.js'), /Ontario's Human Rights Code prohibits screening tenants/, 'the HRTO warning stays');
});
