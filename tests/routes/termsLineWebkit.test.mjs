// The agreement beside the button that creates something, walked in WebKit and in Chrome over the
// fake stack in production: the realtor's sign up keeps its required box (pages/signup.js), and the
// tenant's sign up and the apply form's Submit carry one plain line, "By continuing you agree to
// our Terms and Privacy Policy." (components/tenant/TenantAuthForm.js TermsLine).
//   1. the realtor's sign up: the box starts unticked, its words name the Terms of Service and the
//      Privacy Policy, each a link inside the sentence to its page, opened in a new tab; it sits
//      just above Create account
//   2. the tenant's sign up (/tenant/signup): the line right under Create account; Terms leads to
//      /terms and Privacy Policy to /privacy, links inside the sentence (underlined, never bold),
//      each opened in a new tab so nothing typed is lost; pressed, Privacy Policy opens the policy
//      with its Last updated date and the form keeps what was typed
//   3. the apply form: the inline Create account on the apply page carries the same line, and on
//      the last step it sits right under Submit; pressed, Terms opens the terms in a new tab and
//      the application stays on its review
// Each at 320, 390, 1440 and 1920: no line breaks to one word or a few, and the line sits inside
// the screen. Both links answer.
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
import { walkTools, flat, HOT } from '../helpers/editCheckWalk.mjs';
import { readLines, assertBalanced } from '../helpers/textLines.mjs';
import { pickDob } from '../helpers/dob.mjs';
import { fillName } from '../helpers/names.mjs';
import { passPrescreen } from '../helpers/prescreen.mjs';
import { INVITE_TOKEN } from './fixture.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3225; const BASE = process.env.TERMS_LINE_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.TERMS_LINE_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.TERMS_LINE_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = walkTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const WIDTHS = [320, 390, 1440, 1920];
const LINE = 'By continuing you agree to our Terms and Privacy Policy.';
const UPDATED = (/export const PRIVACY_UPDATED = '([^']+)';/.exec(readFileSync(`${ROOT}pages/privacy.js`, 'utf8')) || [])[1];
const next = async (page) => { await page.getByRole('button', { name: 'Continue', exact: true }).click(); await page.waitForTimeout(200); };
const stepIs = (page, title) => page.locator('.mp-step').filter({ hasText: title }).waitFor({ timeout: 15000 });
// What a link inside the sentence is: where it goes, how it opens, how it is drawn.
const linkOf = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); return { text: el.textContent.trim(), href: el.getAttribute('href'), target: el.getAttribute('target'), rel: el.getAttribute('rel'), sentence: el.hasAttribute('data-inline-link'), underlined: /underline/.test(c.textDecorationLine), bold: Number(c.fontWeight) >= 600, tall: el.getBoundingClientRect().height >= 44 }; });
// The gap between the bottom of one box and the top of the next.
const gap = async (above, below) => { const [a, b] = await Promise.all([above.boundingBox(), below.boundingBox()]); return Math.round(b.y - (a.y + a.height)); };

// The line rule and the screen, at every width: the page is resized, the block measured.
async function acrossWidths(page, loc, what, shot = null, card = null) {
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await page.waitForTimeout(200);
    await loc.scrollIntoViewIfNeeded(); await T.settle(page);
    for (const b of await readLines(loc, { own: true })) assertBalanced(b, `${what} at ${w}`);
    const box = await loc.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= w + 0.5, `${what} at ${w}: inside the screen`);
    if (w === 390 && shot && SHOTS) await (card || loc).screenshot({ path: `${SHOTS}/${shot}.png` });
  }
}

// The tenant's line: its words, its two links, where it sits.
async function checkLine(ctx, line, what) {
  assert.equal(flat(await line.innerText()), LINE, `${what}: the line's words`);
  const links = line.locator('a');
  assert.equal(await links.count(), 2, `${what}: two links`);
  const [terms, privacy] = [await linkOf(links.nth(0)), await linkOf(links.nth(1))];
  assert.deepEqual(terms, { text: 'Terms', href: '/terms', target: '_blank', rel: 'noopener noreferrer', sentence: true, underlined: true, bold: false, tall: true }, `${what}: Terms, a 44px target`);
  assert.deepEqual(privacy, { text: 'Privacy Policy', href: '/privacy', target: '_blank', rel: 'noopener noreferrer', sentence: true, underlined: true, bold: false, tall: true }, `${what}: Privacy Policy, a 44px target`);
  // The links' reach leaves the sentence's lines where they are: two lines of the note's own height.
  const [lh, h] = await line.evaluate((el) => [parseFloat(getComputedStyle(el).lineHeight), el.getBoundingClientRect().height]);
  const [read] = await readLines(line, { own: true });
  assert.ok(Number.isFinite(lh) && read.lines.length >= 1 && h <= lh * read.lines.length + 1, `${what}: the sentence keeps its line height (${Math.round(h)}px for ${read.lines.length} lines of ${lh}px)`);
  for (const href of ['/terms', '/privacy']) assert.equal((await ctx.request.get(`${BASE}${href}`)).status(), 200, `${what}: ${href} answers`);
}

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    assert.ok(UPDATED, 'pages/privacy.js names its Last updated date');
    // Tenant accounts are on (db/031 has run): the tenant's sign up is a page of its own, and the
    // apply page offers Create account.
    await T.fake('/__fake/state?accounts=1');

    // ── 1. The realtor's sign up: the required box ──
    walkStep(`${tag}: the realtor's sign up`);
    const rc = await T.context(browser, 390); const rp = await rc.newPage(); watch(rp);
    await T.open(rp, '/signup');
    const agree = rp.locator('label:has(input[type="checkbox"])');
    assert.equal(await agree.count(), 1, `${tag}: one agreement on the realtor's sign up`);
    assert.equal(flat(await agree.innerText()), 'I agree to the Terms of Service and Privacy Policy.', `${tag}: its words`);
    assert.equal(await agree.locator('input[type="checkbox"]').isChecked(), false, `${tag}: the box starts unticked`);
    const rl = agree.locator('a');
    const [rTerms, rPrivacy] = [await linkOf(rl.nth(0)), await linkOf(rl.nth(1))];
    assert.deepEqual({ text: rTerms.text, href: rTerms.href, target: rTerms.target, sentence: rTerms.sentence, underlined: rTerms.underlined }, { text: 'Terms of Service', href: '/terms', target: '_blank', sentence: true, underlined: true }, `${tag}: Terms of Service`);
    assert.deepEqual({ text: rPrivacy.text, href: rPrivacy.href, target: rPrivacy.target, sentence: rPrivacy.sentence, underlined: rPrivacy.underlined }, { text: 'Privacy Policy', href: '/privacy', target: '_blank', sentence: true, underlined: true }, `${tag}: Privacy Policy`);
    const create = rp.getByRole('button', { name: /Create account/ });
    const above = await gap(agree, create);
    assert.ok(above >= 0 && above <= 40, `${tag}: the agreement sits just above Create account (${above}px)`);
    for (const href of ['/terms', '/privacy']) assert.equal((await rc.request.get(`${BASE}${href}`)).status(), 200, `${tag}: ${href} answers`);
    await acrossWidths(rp, agree, `${tag}: the realtor's agreement`, `signup-realtor-agreement-${tag}-390`, rp.locator('.rl-auth-card'));
    await rc.close();

    // ── 2. The tenant's sign up ──
    walkStep(`${tag}: the tenant's sign up`);
    const tc = await T.context(browser, 390); const tp = await tc.newPage(); watch(tp);
    await T.open(tp, '/tenant/signup');
    assert.equal(new URL(tp.url()).pathname, '/tenant/signup', `${tag}: the tenant's sign up opens`);
    const form = tp.locator('[data-tenant-auth="signup"]'); await form.waitFor({ timeout: 30000 });
    const tline = form.locator('[data-terms-line]');
    assert.equal(await tline.count(), 1, `${tag}: one line on the tenant's sign up`);
    await checkLine(tc, tline, `${tag}: the tenant's sign up`);
    const go = form.getByRole('button', { name: 'Create account' });
    assert.equal(await tline.evaluate((el) => el.previousElementSibling && el.previousElementSibling.getAttribute('type')), 'submit', `${tag}: the line comes right after Create account`);
    const under = await gap(go, tline);
    assert.ok(under >= 0 && under <= 40, `${tag}: the line sits just under Create account (${under}px)`);
    await acrossWidths(tp, tline, `${tag}: the tenant's sign up line`, `signup-tenant-line-${tag}-390`, tp.locator('[data-account-card]'));
    // Pressed: the policy opens in a new tab, with its Last updated date; the form keeps what was typed.
    await tp.setViewportSize({ width: 390, height: 844 });
    await tp.getByLabel(/^First name/).fill('Noor');
    const [policy] = await Promise.all([tc.waitForEvent('page'), tline.getByRole('link', { name: 'Privacy Policy' }).click()]);
    await policy.waitForLoadState('load'); watch(policy);
    await policy.locator('[data-last-updated]').waitFor({ timeout: 60000 });
    assert.equal(flat(await policy.locator('[data-last-updated]').innerText()), `Last updated ${UPDATED}`, `${tag}: the policy opens with its Last updated date`);
    assert.equal(new URL(policy.url()).pathname, '/privacy');
    await policy.close();
    assert.equal(await tp.getByLabel(/^First name/).inputValue(), 'Noor', `${tag}: the sign up keeps what was typed`);
    await tc.close();

    // ── 3. The apply form: the inline Create account, then the last step under Submit ──
    walkStep(`${tag}: the apply page's Create account`);
    const ac = await T.context(browser, 390);
    const arrive = async () => { const p = await ac.newPage(); watch(p); await T.open(p, `/apply/${INVITE_TOKEN}`); await p.locator('.mp-ink').waitFor({ timeout: 60000 }); await passPrescreen(p, { wait: 30000 }); await p.getByLabel('Email').waitFor({ timeout: 30000 }); return p; };
    const sp = await arrive();
    await sp.locator('[data-apply-signup]').click();
    const inline = sp.locator('[data-apply-account] [data-tenant-auth="signup"] [data-terms-line]');
    await inline.waitFor({ timeout: 30000 });
    await checkLine(ac, inline, `${tag}: the apply page's Create account`);
    await acrossWidths(sp, inline, `${tag}: the apply page's Create account line`);
    await sp.close();
    // The application itself, to its last step, as a person fills it.
    walkStep(`${tag}: the apply form's last step`);
    const ap = await arrive();
    const start = ap.getByRole('button', { name: 'Start fresh' }); if (await start.count()) await start.click();
    await ap.getByLabel('Email').fill(`terms.${tag}@example.com`); await next(ap);
    await fillName(ap, 'Noor Haddad'); await pickDob(ap, '1991-03-09'); await ap.getByLabel('Phone').fill('4165550177'); await next(ap);
    await ap.getByLabel('Job title').fill('Analyst'); await ap.getByLabel('Employer').fill('Example Co'); await ap.getByLabel('Annual income before tax (CAD)').fill('72000'); await next(ap);
    await next(ap); await stepIs(ap, 'Your move');
    await ap.getByLabel('Desired move in date').fill('2027-03-01'); await next(ap); await next(ap); await next(ap); await stepIs(ap, 'Review');
    await T.settle(ap);
    const submit = ap.getByRole('button', { name: 'Submit', exact: true });
    const aline = ap.locator('.mp-card:has(.mp-step) [data-terms-line]');
    assert.equal(await aline.count(), 1, `${tag}: one line on the last step`);
    await checkLine(ac, aline, `${tag}: the apply form`);
    assert.equal(await aline.evaluate((el) => { const p = el.previousElementSibling; return !!(p && p.classList.contains('mp-actions') && [...p.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Submit')); }), true, `${tag}: the line comes right after Submit`);
    const below = await gap(submit, aline);
    assert.ok(below >= 0 && below <= 48, `${tag}: the line sits just under Submit (${below}px)`);
    await acrossWidths(ap, aline, `${tag}: the apply form's line`, `apply-line-${tag}-390`, ap.locator('.mp-card:has(.mp-step)'));
    // Pressed: the terms open in a new tab, and the application stays on its review.
    await ap.setViewportSize({ width: 390, height: 844 });
    const [terms] = await Promise.all([ac.waitForEvent('page'), aline.getByRole('link', { name: 'Terms' }).click()]);
    await terms.waitForLoadState('load'); watch(terms);
    assert.equal(new URL(terms.url()).pathname, '/terms', `${tag}: Terms opens the terms`);
    await terms.close();
    assert.ok(await submit.isVisible(), `${tag}: the application is still on its review`);
    await ac.close();

    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('the realtor sign up keeps its required box, and the tenant sign up and the apply form carry the Terms and Privacy line, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
