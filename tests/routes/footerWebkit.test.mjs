// The footer of every public page, walked in WebKit and in Chrome over the fake stack in production
// (components/SiteFooter.js, the homepage's own footer in pages/index.js, lib/brand/contact.js):
// a credit bureau reviewing the site looks for a privacy policy that is clearly linked and a phone
// number a customer can call, on every public page.
//   1. each public page at 320, 390, 1440 and 1920: the homepage, the FAQ, the compliance page, the
//      terms, the privacy policy, the realtor's sign in and sign up, the tenant's sign in and sign
//      up, a pilot link's page and the tenant's apply page. Its footer shows the business phone as
//      a tap to call link (from lib/brand/contact.js, never typed here), the email, and a Privacy
//      link to /privacy that answers; the phone is drawn as the email beside it is (never bold,
//      never underlined); the legal line keeps the year, the country and the notice (the company's
//      name on the terms and the privacy policy); everything sits inside the screen, and no line of
//      the footer breaks to one word or a few
//   2. the Privacy link, pressed at each width: the privacy policy opens, with its Last updated
//      date at the top, read from the one constant (pages/privacy.js PRIVACY_UPDATED)
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { pilotTools, flat, HOT, OFFICE_PASSWORD } from '../helpers/pilotWalk.mjs';
import { readLines, assertBalanced } from '../helpers/textLines.mjs';
import { INVITE_TOKEN } from './fixture.mjs';
import { PHONE, CONTACT_EMAIL, CONTACT_MAILTO } from '../../lib/brand/contact.js';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3224; const BASE = process.env.FOOTER_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.FOOTER_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, ADMIN_PASSWORD: OFFICE_PASSWORD }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.FOOTER_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = pilotTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const WIDTHS = [320, 390, 1440, 1920];
// The date at the top of the privacy policy, from its one constant.
const UPDATED = (/export const PRIVACY_UPDATED = '([^']+)';/.exec(readFileSync(`${ROOT}pages/privacy.js`, 'utf8')) || [])[1];
const YEAR = new Date().getFullYear();
const COMPANY = new Set(['/terms', '/privacy']);
// The page's footer, scrolled into view.
const footerOf = async (page) => { const f = page.locator('[data-site-footer]'); assert.equal(await f.count(), 1, 'one footer'); await f.scrollIntoViewIfNeeded(); await page.waitForTimeout(150); return f; };
// How a link is drawn: what a person sees of it.
const drawn = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const r = el.getBoundingClientRect(); return { color: c.color, size: c.fontSize, weight: Number(c.fontWeight), line: c.textDecorationLine, left: r.left, right: r.right, width: r.width, height: r.height }; });

async function checkFooter(ctx, page, path, w, tag) {
  const what = `${tag} ${w} ${path}`;
  const footer = await footerOf(page);
  assert.ok(await footer.isVisible(), `${what}: the footer is on the page`);
  // The phone: a tap to call link, the number as people read it, both from the one constant.
  const phone = footer.locator('a[data-footer-link="phone"]');
  assert.equal(await phone.count(), 1, `${what}: one phone link`);
  assert.equal(await phone.getAttribute('href'), PHONE.href, `${what}: the phone is a tel link`);
  assert.match(PHONE.href, /^tel:\+1\d{10}$/);
  assert.equal(flat(await phone.innerText()), PHONE.display, `${what}: the number as people read it`);
  // The email beside it.
  const email = footer.locator('a[data-footer-link="email"]');
  assert.equal(await email.getAttribute('href'), CONTACT_MAILTO, `${what}: the email is a mailto link`);
  assert.equal(flat(await email.innerText()), CONTACT_EMAIL);
  // Drawn as the footer's other items are: the email's colour, size and weight, never bold, never underlined.
  const [p, e] = [await drawn(phone), await drawn(email)];
  assert.deepEqual({ color: p.color, size: p.size, weight: p.weight }, { color: e.color, size: e.size, weight: e.weight }, `${what}: the phone is drawn as the email is`);
  assert.ok(p.weight < 600, `${what}: the phone is not bold (${p.weight})`);
  assert.equal(p.line, 'none', `${what}: the phone is not underlined`);
  assert.ok(p.height >= 16 && p.width > 40, `${what}: the phone has a size to press`);
  // The shared footer's links are each a whole 44px target (the homepage keeps its own footer's rows).
  if (path !== '/') for (const a of await footer.locator('a').all()) { const d = await drawn(a); assert.ok(d.height >= 44 && d.width >= 44, `${what}: "${flat(await a.innerText())}" is a 44px target (${Math.round(d.width)}x${Math.round(d.height)})`); }
  // Privacy: a link to /privacy that answers.
  const privacy = footer.locator('a[data-footer-link="privacy"]');
  assert.equal(await privacy.count(), 1, `${what}: one Privacy link`);
  assert.equal(flat(await privacy.innerText()), 'Privacy');
  assert.equal(await privacy.getAttribute('href'), '/privacy');
  assert.equal((await drawn(privacy)).line, 'none', `${what}: Privacy is a quiet footer link`);
  const answer = await ctx.request.get(`${BASE}/privacy`);
  assert.equal(answer.status(), 200, `${what}: the privacy policy answers`);
  // The legal line: the year, the country and the notice; the company's name on the two legal pages.
  const legal = await footer.locator('[data-footer-legal] > span, .lp-legal > span').allInnerTexts();
  assert.deepEqual(legal.map(flat), [`© ${YEAR} ${COMPANY.has(path) ? '1001557180 Ontario Inc.' : 'Rentletter'}`, 'Canada', 'Not legal advice'], `${what}: the legal line`);
  // Inside the screen, and no line of the footer broken to one word or a few.
  const box = await footer.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, links: [...el.querySelectorAll('a')].map((a) => a.getBoundingClientRect().right) }));
  assert.ok(box.scroll <= box.client + 1, `${what}: the footer is no wider than the screen (${box.scroll} of ${box.client})`);
  for (const r of box.links) assert.ok(r <= w + 0.5, `${what}: every footer link inside the screen (${Math.round(r)} of ${w})`);
  const blocks = await readLines(page.locator('[data-site-footer], [data-site-footer] *'), { own: true });
  for (const b of blocks) if (b.lines.length) assertBalanced(b, `${what}: "${b.text}"`);
}

// The FAQ's Contact: its heading, the hours, and the email and the phone as real buttons.
async function checkContact(page, what) {
  const contact = page.locator('#contact[data-faq-contact]');
  await contact.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
  assert.equal(flat(await contact.locator('h2').innerText()), 'Contact', `${what}: the FAQ's Contact section`);
  assert.equal(flat(await contact.locator('[data-faq-hours]').innerText()), 'We answer Monday to Friday, 9 to 5 Eastern.', `${what}: the hours`);
  const email = contact.locator('[data-faq-email]'); const phone = contact.locator('[data-faq-phone]');
  assert.equal(await email.getAttribute('href'), CONTACT_MAILTO); assert.equal(flat(await email.innerText()), CONTACT_EMAIL);
  assert.equal(await phone.getAttribute('href'), PHONE.href); assert.equal(flat(await phone.innerText()), PHONE.display);
  await T.isButton(email, `${what}: the email`, { tag: 'A' });
  await T.isButton(phone, `${what}: the phone`, { tag: 'A' });
  assert.doesNotMatch(await page.locator('main').textContent(), /(replies|responds|responses) within 24 hours/, `${what}: a reply is promised within one business day`);
  for (const b of await readLines(page.locator('#contact, #contact *'), { own: true })) if (b.lines.length) assertBalanced(b, `${what}: "${b.text}"`);
}

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    assert.ok(UPDATED, 'pages/privacy.js names its Last updated date');
    // Tenant accounts are on (db/031 has run), so the tenant's sign in and sign up are pages of their own.
    await T.fake('/__fake/state?accounts=1');
    // A pilot link to visit: db/039 has run and the founder makes one.
    await T.migrated({ pilot: true });
    const founder = await T.office();
    const made = await founder.post('/api/pilot/links', { action: 'create', company: `Footer ${tag === 'wk' ? 'West' : 'East'}` });
    assert.equal(made.status, 200, `${tag}: the founder makes a pilot link`);
    const PAGES = ['/', '/faq', '/compliance', '/terms', '/privacy', '/signin', '/signup', '/tenant/signin', '/tenant/signup', `/pilot/${made.body.link.code}`, `/apply/${INVITE_TOKEN}`];

    for (const w of WIDTHS) {
      walkStep(`${tag}: every public page at ${w}`);
      const ctx = await T.context(browser, w); const page = await ctx.newPage(); watch(page);
      for (const path of PAGES) {
        const r = await page.goto(path, { waitUntil: 'load', timeout: 120000 });
        assert.equal(r.status(), 200, `${tag} ${w} ${path}: the page answers`);
        assert.equal(new URL(page.url()).pathname, path, `${tag} ${w} ${path}: the page stays where it is`);
        await page.locator('html[data-landed]').waitFor({ timeout: 60000 }).catch(() => {});
        await T.settle(page);
        await checkFooter(ctx, page, path, w, tag);
        if (path === '/faq') await checkContact(page, `${tag} ${w}`);
        if (w === 390 && path === '/' && SHOTS) await page.locator('[data-site-footer]').screenshot({ path: `${SHOTS}/footer-home-${tag}-390.png` });
        if (w === 390 && path === '/faq' && SHOTS) await page.locator('[data-faq-contact]').screenshot({ path: `${SHOTS}/faq-contact-${tag}-390.png` });
        if (SHOTS && (path === '/signup' || path === '/privacy')) await page.locator('[data-site-footer]').screenshot({ path: `${SHOTS}/footer-${path.slice(1)}-${tag}-${w}.png` });
      }
      // The Privacy link, pressed from the homepage: the policy opens with its Last updated date at the top.
      walkStep(`${tag}: the Privacy link at ${w}`);
      await T.open(page, '/'); const footer = await footerOf(page);
      await Promise.all([page.waitForURL(/\/privacy$/, { timeout: 60000 }), footer.locator('a[data-footer-link="privacy"]').click()]);
      const updated = page.locator('[data-last-updated]');
      await updated.waitFor({ timeout: 60000 });
      assert.equal(flat(await updated.innerText()), `Last updated ${UPDATED}`, `${tag} ${w}: the policy's Last updated date`);
      const [at, title, first] = await Promise.all([updated.evaluate((el) => el.getBoundingClientRect().top + window.scrollY), page.locator('main h1').evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY), page.locator('main h2').first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY)]);
      assert.ok(at >= title && at < first, `${tag} ${w}: Last updated sits at the top, under the title and above the first section`);
      const [line] = await readLines(updated, { own: true });
      assertBalanced(line, `${tag} ${w}: the Last updated line`);
      await ctx.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('every public page shows the phone as a tel link, the email and a working Privacy link in its footer, and the privacy policy its Last updated date, in WebKit', { timeout: 480000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 480000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
