// The business phone and the privacy policy where a credit bureau reviewer looks (contact-privacy):
//   the number is typed once, in lib/brand/contact.js, and nowhere else in the codebase: every
//   text file is read for it, whatever its separators (.env files are never read)
//   the number as people read it, and a tap to call link made from the same digits
//   the footer of every public page shows it (components/SiteFooter.js, the homepage's own), and
//   nothing of the signed in realtor app or of an email reads it
//   the FAQ ends on Contact: the email and the phone as real buttons, and the hours; a reply is
//   promised within one business day
//   the privacy policy carries its Last updated date from one constant, and the policy's own text
//   is left as counsel wrote it
//   the tenant's sign up and the apply form carry the Terms and Privacy line beside their button;
//   the realtor's sign up keeps its required box
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHONE, CONTACT_EMAIL, CONTACT_MAILTO, CONTACT_HOURS } from '../lib/brand/contact.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const src = (f) => readFileSync(join(ROOT, f), 'utf8');
// Comments say why the code is as it is.
const code = (f) => src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');

// Every text file of the codebase: the folders and the root, never a dot folder (.git, .next and the
// walks' builds), node_modules, a binary or a .env file.
const TEXT = /\.(js|mjs|cjs|jsx|json|md|sql|html|css|txt|svg|xml|yml|yaml|webmanifest|csv|sh)$/i;
function files(dir = ROOT, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out); else if (TEXT.test(e.name)) out.push(p);
  }
  return out;
}
// The number in any form: the area code, the exchange and the line, whatever stands between them.
const digits = PHONE.href.replace(/\D/g, '').slice(1);
const ANY_FORM = new RegExp(`${digits.slice(0, 3)}\\D{0,3}${digits.slice(3, 6)}\\D{0,3}${digits.slice(6)}`, 'g');

test('the phone is typed once, in lib/brand/contact.js, and nowhere else in the codebase', () => {
  const all = files();
  assert.ok(all.length > 900, `every text file is read (${all.length})`);
  assert.ok(all.some((f) => f.endsWith('/CLAUDE.md')) && all.some((f) => f.endsWith('/package.json')) && all.some((f) => /\/db\/.*\.sql$/.test(f)), 'the root, the docs and the database files are read too');
  assert.ok(!all.some((f) => /\/\.env/.test(f)), 'no .env file is read');
  const found = all.map((f) => [f.slice(ROOT.length + 1), (readFileSync(f, 'utf8').match(ANY_FORM) || []).length]).filter(([, n]) => n > 0);
  assert.deepEqual(found, [['lib/brand/contact.js', 1]]);
});

test('the number as people read it, and the tap to call link from the same digits', () => {
  assert.match(PHONE.display, /^\(\d{3}\) \d{3} \d{4}$/, 'the area code in brackets, spaces between the groups, no hyphen');
  assert.equal(PHONE.href, `tel:+1${PHONE.display.replace(/\D/g, '')}`, 'the link is the same digits with the country code');
  assert.ok(Object.isFrozen(PHONE));
  assert.equal(CONTACT_EMAIL, 'info@rentletter.ca'); assert.equal(CONTACT_MAILTO, 'mailto:info@rentletter.ca');
  assert.equal(CONTACT_HOURS, 'We answer Monday to Friday, 9 to 5 Eastern.');
  const c = src('lib/brand/contact.js');
  assert.equal((c.match(/PHONE_DISPLAY = '/g) || []).length, 1, 'written once');
  assert.doesNotMatch(c, /[—–]/, 'no dash');
});

test('every public page shows the footer, and nothing signed in or sent by email reads the phone', () => {
  // The shared footer: the pages to read, the email and the phone, and the legal line.
  const f = code('components/SiteFooter.js');
  assert.match(f, /import \{ CONTACT_EMAIL, CONTACT_MAILTO, PHONE \} from '\.\.\/lib\/brand\/contact';/);
  assert.match(f, /\['Privacy', '\/privacy', 'privacy'\]/, 'Privacy links to /privacy');
  assert.match(f, /<a href=\{CONTACT_MAILTO\} data-footer-link="email"[^>]*>\{CONTACT_EMAIL\}<\/a>/);
  assert.match(f, /<a href=\{PHONE\.href\} data-footer-link="phone"[^>]*>\{PHONE\.display\}<\/a>/, 'the phone, a tel link');
  const linkRule = (/\.sf-list a \{([^}]*)\}/.exec(f) || [])[1] || '';
  assert.match(linkRule, /text-decoration: none;/, 'a quiet footer link: never underlined');
  assert.doesNotMatch(linkRule, /font-weight/, 'and never bold');
  assert.doesNotMatch(f, /fontWeight|textDecoration: 'underline'|text-decoration: underline/);
  // Who draws it: each public page, itself or through its frame, and nobody else.
  const drawers = files(join(ROOT, 'pages')).concat(files(join(ROOT, 'components'))).map((p) => p.slice(ROOT.length + 1)).filter((p) => /\.js$/.test(p) && /import SiteFooter from/.test(src(p))).sort();
  assert.deepEqual(drawers, ['components/LegalPage.js', 'components/auth/AuthShell.js', 'components/tenant/AccountPage.js', 'pages/apply/[token].js', 'pages/compliance.js', 'pages/faq.js', 'pages/pilot/[code].js']);
  for (const p of drawers) assert.equal((code(p).match(/<SiteFooter( company)? \/>/g) || []).length, 1, `${p} draws the footer once`);
  assert.match(code('components/LegalPage.js'), /<SiteFooter company \/>/, 'the terms and the privacy policy name the company');
  for (const [page, frame] of [['pages/terms.js', 'LegalPage'], ['pages/privacy.js', 'LegalPage'], ['pages/signin.js', 'AuthShell'], ['pages/signup.js', 'AuthShell'], ['pages/tenant/signin.js', 'AccountPage'], ['pages/tenant/signup.js', 'AccountPage']]) assert.match(code(page), new RegExp(`<${frame}\\b`), `${page} is drawn in ${frame}`);
  // The pilot page keeps one action in main: the footer comes after it.
  assert.match(code('pages/pilot/[code].js'), /<\/main>\s*<SiteFooter \/>/);
  // The homepage keeps its own footer, the phone beside the email in Contact.
  const home = code('pages/index.js');
  assert.match(home, /<FooterCol title="Contact" links=\{\[\[CONTACT_EMAIL, CONTACT_MAILTO, 'email'\], \[PHONE\.display, PHONE\.href, 'phone'\]\]\} \/>/);
  assert.match(home, /\['Privacy', '\/privacy', 'privacy'\]/);
  assert.match(home, /<footer className="lp-foot" data-site-footer=""/);
  // Who reads the phone: the two footers and the FAQ, nothing signed in and no email.
  const readers = files(join(ROOT, 'pages')).concat(files(join(ROOT, 'components')), files(join(ROOT, 'lib'))).map((p) => p.slice(ROOT.length + 1)).filter((p) => /\.js$/.test(p) && /from '[./]*(?:\.\.\/)*lib\/brand\/contact'|from '\.\.\/brand\/contact'|from '\.\/contact'/.test(src(p))).sort();
  assert.deepEqual(readers, ['components/SiteFooter.js', 'pages/faq.js', 'pages/index.js']);
});

test('the FAQ ends on Contact: the email and the phone as real buttons, the hours, a reply within one business day', () => {
  const faq = code('pages/faq.js');
  assert.match(faq, /<section id="contact" data-faq-contact="" aria-labelledby="faq-contact"/);
  assert.match(faq, /<h2 id="faq-contact"[^>]*>\s*Contact\s*<\/h2>/);
  assert.match(faq, /<p data-faq-hours=""[^>]*>\s*\{noWidow\(CONTACT_HOURS\)\}\s*<\/p>/);
  assert.match(faq, /<a href=\{CONTACT_MAILTO\} data-faq-email="" className="rl-btn"/, 'the email, a real button');
  assert.match(faq, /<a href=\{PHONE\.href\} data-faq-phone="" className="rl-btn"/, 'the phone, a real button');
  assert.match(faq, /<Icon name="phone" size=\{16\} \/> \{PHONE\.display\}/);
  assert.doesNotMatch(faq, /(replies|responds|responses) within 24 hours/, 'no reply promised within 24 hours');
  assert.equal((faq.match(/within one business day/g) || []).length, 3, 'the intro, Who is behind Rentletter and Contact');
  assert.match(faq, /<\/main>\s*<SiteFooter \/>/);
});

test('the privacy policy: Last updated from one constant, at the top', () => {
  const p = src('pages/privacy.js');
  const m = /export const PRIVACY_UPDATED = '([^']+)';/.exec(p);
  assert.ok(m, 'one constant');
  const [, month, day, year] = /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})$/.exec(m[1]) || [];
  assert.ok(month, `written as it reads, "Month D, YYYY" (${m[1]})`);
  const d = new Date(Date.UTC(Number(year), ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(month), Number(day)));
  assert.equal(d.getUTCDate(), Number(day), 'a real day');
  assert.equal((p.match(/PRIVACY_UPDATED/g) || []).length, 2, 'written once, handed to the page once');
  assert.match(p, /updated=\{PRIVACY_UPDATED\}/);
  assert.match(p, /Effective date: ____________, 2026/, 'the policy\'s own text is counsel\'s, left as it is');
  const legal = code('components/LegalPage.js');
  assert.match(legal, /data-last-updated=""[^>]*>Last updated <span style=\{\{ whiteSpace: 'nowrap' \}\}>\{updated\}<\/span><\/p>/);
  assert.match(legal, /if \(!updated \|\| i !== 0\) return title;/, 'under the title, the first block');
  assert.doesNotMatch(code('pages/terms.js'), /updated=/, 'the terms carry none');
});

test('the Terms and Privacy line beside the button: the tenant\'s sign up and the apply form; the realtor\'s box stays', () => {
  const form = code('components/tenant/TenantAuthForm.js');
  // The line's words, and its two links inside the sentence to the pages to read, each in a new tab.
  const line = /export function TermsLine\(\{ style = null \}\) \{[\s\S]*?\n\}/.exec(form);
  assert.ok(line, 'one TermsLine');
  const words = line[0].replace(/\{' '\}/g, ' ').replace(/<[^>]+>/g, '').replace(/[\s\S]*?return \(/, '').replace(/\);\s*\}$/, '').replace(/\s+/g, ' ').trim();
  assert.equal(words, 'By continuing you agree to our Terms and Privacy Policy.');
  assert.match(line[0], /<a href="\/terms" target="_blank" rel="noopener noreferrer" data-inline-link=""[^>]*>Terms<\/a>/);
  assert.match(line[0], /<a href="\/privacy" target="_blank" rel="noopener noreferrer" data-inline-link=""[^>]*>Privacy Policy<\/a>/);
  assert.doesNotMatch(line[0], /fontWeight|C\.red/, 'never bold, never red');
  // Right under the button that creates the account, and right under Submit.
  assert.match(form, /\{AUTH_COPY\.signUpButton\}<\/Pending><\/button>\s*<TermsLine \/>/);
  assert.equal((form.match(/<TermsLine/g) || []).length, 1, 'the sign up only, not the sign in');
  const apply = code('pages/apply/[token].js');
  assert.match(apply, /import TenantAuthForm, \{ TermsLine \} from '\.\.\/\.\.\/components\/tenant\/TenantAuthForm';/);
  assert.match(apply, />Submit<\/Pending><\/button>[\s\S]{0,200}<\/div>\s*\) : \([\s\S]*?\{last && <TermsLine style=\{\{ marginTop: 'var\(--gap-card\)' \}\} \/>\}/);
  // The realtor's sign up keeps its required box with the same two pages.
  const signup = code('pages/signup.js');
  assert.match(signup, /const \[agreed, setAgreed\] = useState\(false\);/);
  assert.match(signup, /if \(!agreed\) return;/);
  assert.match(signup, /I agree to the\{' '\}\s*<a href="\/terms" target="_blank" rel="noopener noreferrer" data-inline-link=""[^>]*>Terms of Service<\/a>\{' '\}\s*and\{' '\}\s*<a href="\/privacy" target="_blank" rel="noopener noreferrer" data-inline-link=""[^>]*>Privacy Policy<\/a>\./);
  assert.doesNotMatch(signup, /By continuing you agree/, 'one agreement on the realtor\'s sign up');
});
