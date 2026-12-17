// Selling copy never names Ontario and BC (edit-check-copy): the landing page, the FAQ's general
// answers, meta and social tags, the emails and their footers, and the sign up flow say what a
// realtor gets without a place. The provinces stay wherever they are legal or functional: the
// terms, the privacy policy, the compliance page, the province pickers and the app's own rules.
// The founder's decisions (copy-cleanup): the FAQ's "Is it only for Ontario?" and its answer are
// gone, the hero keeps the red rule alone above the headline, the landing page's footer reads
// "© 2026 Rentletter · Canada · Not legal advice" (the year is the current one), and the emails'
// footers stay as they were. The footer of every other public page (components/SiteFooter.js,
// contact-privacy) reads the same three facts, the company's name in place of Rentletter on the
// terms and the privacy policy, and both footers show the business phone beside the email.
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
  'scripts/brand/kit.mjs', 'public/manifest.webmanifest', 'public/offline.html', 'components/SiteFooter.js', 'lib/brand/contact.js', 'pages/faq.js', ...emails,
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
  // and they stay as they were: the country is the landing page's footer alone.
  for (const f of [...emails, 'pages/api/send.js', 'lib/verification/emails.js', 'lib/documentCheck/emails.js']) assert.doesNotMatch(copyOf(src(f)), /Canada (&middot;|·)|(&middot;|·) Canada/, `${f}: the footer is as it was`);
  // The landing page's footer: three facts, the year, the country and the notice, a dot between each
  // two drawn in the gap (.lp-legal), so no line starts or ends with a dot.
  assert.match(home, /<div className="lp-legal"[^>]*>\n\s+<span>© \{new Date\(\)\.getFullYear\(\)\} Rentletter<\/span><span>Canada<\/span><span>Not legal advice<\/span>\n\s+<\/div>/);
  assert.match(home, /\.lp-legal > span \+ span::before \{ content: '·';/);
  // The other public pages' footer: the same three facts and the same dots, drawn from 480px.
  const site = src('components/SiteFooter.js');
  assert.match(site, /<div className="sf-legal"[^>]*>\n\s+<span>© \{new Date\(\)\.getFullYear\(\)\} \{company \? '1001557180 Ontario Inc\.' : 'Rentletter'\}<\/span><span>Canada<\/span><span>Not legal advice<\/span>\n\s+<\/div>/);
  assert.match(site, /\.sf-legal > span \+ span::before \{ content: '·';/);
  // Both footers: the phone beside the email, from the one constant.
  assert.match(home, /<FooterCol title="Contact" links=\{\[\[CONTACT_EMAIL, CONTACT_MAILTO, 'email'\], \[PHONE\.display, PHONE\.href, 'phone'\]\]\} \/>/);
  assert.match(site, /data-footer-link="email"[^>]*>\{CONTACT_EMAIL\}<\/a><\/li>\n\s+<li><a href=\{PHONE\.href\} data-footer-link="phone"/);
  // The hero: the red rule alone above the headline, no label and no place.
  const heroAt = home.indexOf('<div className="lp-hero-text">');
  const aboveHeadline = home.slice(heroAt, home.indexOf('<h1', heroAt));
  assert.ok(heroAt > 0 && /<span className="rl-rule-draw" style=\{\{ height: 2, background: C\.red,/.test(aboveHeadline), 'the red rule is above the headline');
  assert.equal(aboveHeadline.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/<[^>]*>/g, '').trim(), '', 'and nothing else is: no label');
  assert.doesNotMatch(aboveHeadline, /lp-eyebrow/, 'no eyebrow label');
});

test("the FAQ's general answers name no market, and the question about place is gone", () => {
  const faq = copyOf(src('pages/faq.js'));
  assert.match(faq, /send a co branded shortlist to your landlord client\. Built in Toronto\.',/);
  const pairs = faq.split('\n').filter((l) => PAIR.test(l));
  assert.deepEqual(pairs.map((l) => l.trim()), [], 'no line of the FAQ names the two');
  assert.doesNotMatch(faq, /Is it only for Ontario/, 'the question is gone');
  assert.doesNotMatch(faq, /No\. Ontario and British Columbia\./, 'and its answer with it');
  // The general group keeps its other three questions, in their order.
  const general = [...faq.matchAll(/category: 'General',\n\s+q: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(general, ['What is Rentletter?', 'Does it run credit or background checks?', 'Who is behind Rentletter?']);
});

test('the provinces stay where they are legal or functional', () => {
  for (const f of ['pages/terms.js', 'pages/privacy.js', 'pages/compliance.js', 'lib/provinces.js', 'lib/applyAge.js', 'lib/dates.js']) assert.match(src(f), /Ontario/, f);
  assert.match(src('pages/compliance.js'), /Screening for Ontario and BC\./, 'the compliance page keeps its heading');
  assert.match(src('components/dashboard/ProfileEditorBody.js'), /The province you operate in\. Sets rules like the tenant age of majority \(Ontario 18, BC 19\)\./, 'the province picker keeps its note');
  assert.match(src('components/listings/ListingSetupModal.js'), /Ontario's Human Rights Code prohibits screening tenants/, 'the HRTO warning stays');
});
