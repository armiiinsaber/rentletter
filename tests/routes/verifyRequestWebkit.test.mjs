// The realtor's side of a Rentletter check, walked in WebKit and in Chrome on the real listing
// page and dashboard over the fake stack in production (components/verification/RentletterCheck.js,
// pages/api/verification):
//   0. before db/036-verification.sql has run nothing of the feature shows and nothing breaks;
//      after it, a realtor who was never granted a credit still sees nothing
//   1. zero credits: the request is off and says so in plain words, on the listing and on the
//      dashboard, and the route refuses
//   2. no consent: the request is off, says why, and offers Ask for consent, a real button; one
//      email goes to the tenant with a link back to the box, and a second ask sends nothing
//   3. the request: Request Rentletter check with 1 credit under it opens a confirm sheet that
//      says what is checked, that it uses 1 credit and how many are left; opening and cancelling
//      spend nothing; only the sheet's own button spends, once, for a double tap and for two tabs
//   4. the words at 320, 390, 1440 and 1920: no line breaks to one word or a few
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { readPage, pageProblems } from '../helpers/textLines.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3211; const BASE = process.env.VERIFY_REQUEST_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const OFFICE = 'office@example.com';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.VERIFY_REQUEST_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, VERIFICATION_EMAIL_TO: OFFICE }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.VERIFY_REQUEST_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const context = async (browser, width, height = 900) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  return ctx;
};
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
const open = async (page, path) => {
  try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  await page.locator('html[data-landed]').waitFor({ timeout: 60000 }).catch(() => {});
  await settle(page);
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
// The applicant's open card on the listing page, with the checklist in view.
const applicant = async (page, link) => { await open(page, `/listing/L1?applicant=${link}&panel=checklist`); await page.locator(`#checklist-${link}`).waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {}); await settle(page); };
// How a control is drawn: a button with a surface of its own, never bare or underlined text.
const look = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const clear = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent'; return { tag: el.tagName, line: c.textDecorationLine, h: Math.round(el.getBoundingClientRect().height) >= 44, surface: !clear(c.backgroundColor) || (c.borderTopStyle !== 'none' && parseFloat(c.borderTopWidth) > 0) }; });
// The line rule on what this work drew: no line of one word, none short beside its block.
const lines = async (page, only) => pageProblems(await readPage(page)).filter((p) => only.some((o) => p.includes(o)));
const mailTo = async (to) => (await fake(`/__fake/mail?to=${encodeURIComponent(to)}`));
// A dev server's own hot update request, cut short by a navigation (only when the walk is pointed
// at one by VERIFY_REQUEST_BASE): not the page's.
const HOT = /\.hot-update\.json/;
const spends = (state) => state.ledger.filter((r) => r.reason === 'check_requested').length;

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  // Each engine has its own applicant for the ask: the limit of one email in 24 hours is the server's.
  const ASK = tag === 'wk' ? 'J2' : 'J3';
  try {
    const ctx = await context(browser, 1440); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });

    // ── 0. Before db/036 has run, and for a realtor never granted a credit: nothing ──
    walkStep(`${tag}: before db/036`);
    await fake('/__fake/verification?on=0');
    await open(page, '/dashboard'); await page.locator('[data-listings-home]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    assert.equal(await page.locator('[data-credit-line]').count(), 0, `${tag}: no credit line before db/036`);
    await applicant(page, 'J1');
    assert.equal(await page.locator('[data-rentletter-check]').count(), 0, `${tag}: no Rentletter check on the applicant before db/036`);
    assert.equal(await page.getByText('Request Rentletter check').count(), 0);
    assert.deepEqual(await page.evaluate(async () => { const r = await fetch('/api/verification/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: 'J1' }) }); return [r.status, (await r.json()).code]; }), [503, 'migration_missing'], `${tag}: the route says the file has not run`);
    assert.deepEqual(errors, [], `${tag}: nothing broke on a page before db/036`);
    await fake('/__fake/verification?on=1');
    await applicant(page, 'J1');
    assert.equal(await page.locator('[data-rentletter-check]').count(), 0, `${tag}: a realtor who was never granted a credit sees nothing of it`);
    await open(page, '/dashboard'); await page.locator('[data-listings-home]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    assert.equal(await page.locator('[data-credit-line]').count(), 0);

    // ── 1. Zero credits: off, and said plainly ──
    walkStep(`${tag}: zero credits`);
    await fake('/__fake/verification?consent=J1&credits=1&days=5&expire=1'); // one credit, granted and run out
    await applicant(page, 'J1');
    const request = page.locator('[data-rentletter-request]');
    await request.waitFor({ timeout: 30000 });
    assert.equal(await request.isDisabled(), true, `${tag}: with zero credits the request is off`);
    assert.equal(flat(await request.innerText()), 'Request Rentletter check No credits left');
    assert.equal(flat(await page.locator('[data-rentletter-why="credits"]').innerText()), 'You have no credits left, so a check cannot be requested.');
    assert.equal(await page.locator('[data-rentletter-ask]').count(), 0, `${tag}: the tenant consented, so nothing is asked of them`);
    await request.click({ force: true }).catch(() => {});
    assert.equal(await page.locator('[data-rentletter-sheet]').count(), 0, `${tag}: no sheet opens from a request that is off`);
    assert.deepEqual(await page.evaluate(async () => { const r = await fetch('/api/verification/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: 'J1' }) }); return [r.status, (await r.json()).code]; }), [409, 'no_credit'], `${tag}: and the route refuses`);
    assert.equal(spends(await fake('/__fake/verification')), 0);
    assert.deepEqual(await lines(page, ['rentletter']), [], `${tag}: zero credits, the lines at 1440`);
    await shot(page, `zero-${tag}`);
    await open(page, '/dashboard'); await page.locator('[data-credit-line]').waitFor({ timeout: 60000 });
    assert.equal(flat(await page.locator('[data-credit-line]').innerText()), 'No Rentletter checks left.', `${tag}: the dashboard says it in plain words`);

    // ── 2. No consent: off, why, and Ask for consent ──
    walkStep(`${tag}: no consent`);
    await fake('/__fake/verification?credits=3&days=90');
    const tenant = await fake(`/__fake/app?link=${ASK}`); // the tenant's own application record, with its key
    await applicant(page, ASK);
    await request.waitFor({ timeout: 30000 });
    assert.equal(await request.isDisabled(), true, `${tag}: with no consent the request is off`);
    assert.equal(flat(await request.innerText()), 'Request Rentletter check 1 credit');
    assert.match(flat(await page.locator('[data-rentletter-why="consent"]').innerText()), /^Applicant has not consented to a Rentletter check, so one cannot be requested yet\.$/, `${tag}: and says why`);
    const ask = page.locator('[data-rentletter-ask]');
    assert.deepEqual(await look(ask), { tag: 'BUTTON', line: 'none', h: true, surface: true }, `${tag}: Ask for consent is a real button`);
    assert.equal(flat(await ask.innerText()), 'Ask for consent');
    assert.deepEqual(await lines(page, ['rentletter']), [], `${tag}: no consent, the lines at 1440`);
    const before = (await mailTo(tenant.email)).length;
    await ask.click();
    await page.locator('[data-rentletter-note]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-rentletter-note]').innerText()), 'Asked. Applicant got one email with a link to the consent box.');
    const sent = (await mailTo(tenant.email)).slice(before);
    assert.equal(sent.length, 1, `${tag}: one email to the tenant`);
    assert.equal(sent[0].subject, 'Sarah Chen asked for a Rentletter check');
    assert.ok(sent[0].text.includes(`/my-application?consent=${tenant.applicationNumber}&token=${tenant.ownerToken}`), `${tag}: with a link back to the box`);
    assert.equal(await page.evaluate((t) => document.documentElement.innerHTML.includes(t), tenant.ownerToken), false, `${tag}: the tenant's key is nowhere on the realtor's page`);
    await ask.click();
    await page.locator('[data-rentletter-error]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-rentletter-error]').innerText()), 'You asked in the last 24 hours. You can ask again tomorrow.');
    assert.equal((await mailTo(tenant.email)).length, before + 1, `${tag}: a second ask inside 24 hours sends nothing`);
    assert.equal(spends(await fake('/__fake/verification')), 0, `${tag}: asking spends nothing`);
    await shot(page, `noconsent-${tag}`);

    // ── 3. The request: the sheet, and one credit for a double tap and for two tabs ──
    walkStep(`${tag}: the request`);
    const officeBefore = (await mailTo(OFFICE)).length;
    await applicant(page, 'J1');
    await request.waitFor({ timeout: 30000 });
    assert.equal(await request.isDisabled(), false, `${tag}: consent and credits: the request is on`);
    assert.deepEqual(await look(request), { tag: 'BUTTON', line: 'none', h: true, surface: true });
    assert.equal(flat(await request.innerText()), 'Request Rentletter check 1 credit', `${tag}: 1 credit under the label`);
    const under = await page.evaluate(() => { const b = document.querySelector('[data-rentletter-request]'); const [label, cost] = [...b.children].map((x) => x.getBoundingClientRect()); return cost.top >= label.bottom - 1; });
    assert.equal(under, true, `${tag}: "1 credit" sits under the label`);
    await request.click();
    const sheet = page.locator('[data-rentletter-sheet]'); await sheet.waitFor({ timeout: 30000 });
    const said = flat(await sheet.innerText());
    assert.match(said, /^Request a Rentletter check on Applicant A1A1\?/);
    assert.match(said, /Rentletter calls the employer and the previous landlord this applicant listed\./, `${tag}: what will be checked`);
    assert.match(said, /We never ask about income\./);
    assert.equal(flat(await page.locator('[data-rentletter-remaining]').innerText()), 'This uses 1 credit. You have 3 now and 2 after.', `${tag}: it uses 1 credit, and how many are left`);
    assert.doesNotMatch(said, /verif/i, `${tag}: never called verified`);
    assert.deepEqual(await lines(page, ['rentletter']), [], `${tag}: the sheet's lines at 1440`);
    await shot(page, `sheet-${tag}`);
    assert.equal(spends(await fake('/__fake/verification')), 0, `${tag}: opening the sheet spends nothing`);
    await sheet.getByRole('button', { name: 'Cancel', exact: true }).click();
    await sheet.waitFor({ state: 'detached', timeout: 30000 });
    assert.equal(spends(await fake('/__fake/verification')), 0, `${tag}: cancelling spends nothing`);
    // A second tab on the same applicant, its sheet open too.
    const other = await ctx.newPage(); other.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    await applicant(other, 'J1');
    await other.locator('[data-rentletter-request]').click(); await other.locator('[data-rentletter-sheet]').waitFor({ timeout: 30000 });
    await request.click(); await sheet.waitFor({ timeout: 30000 });
    // Both tabs confirm, and the first is tapped twice.
    await Promise.all([page.locator('[data-rentletter-confirm]').dblclick(), other.locator('[data-rentletter-confirm]').click()]);
    await page.locator('[data-rentletter-check="requested"]').waitFor({ timeout: 30000 });
    await other.locator('[data-rentletter-sheet]').waitFor({ state: 'detached', timeout: 30000 });
    const after = await fake('/__fake/verification');
    assert.equal(after.checks.length, 1, `${tag}: one check, from two tabs and a double tap`);
    assert.equal(spends(after), 1, `${tag}: and one credit`);
    assert.equal(after.balance, 2);
    assert.equal(flat(await page.locator('[data-rentletter-status]').innerText()).startsWith('Requested, requested '), true, `${tag}: the applicant shows the check's status`);
    assert.equal(await page.locator('[data-rentletter-request]').count(), 0, `${tag}: and no second request is offered while it is open`);
    assert.equal((await mailTo(OFFICE)).length, officeBefore + 1, `${tag}: the founder got one email`);
    assert.equal((await mailTo(OFFICE)).at(-1).subject, 'New Rentletter check: Applicant A1A1');
    await other.close();
    await open(page, '/dashboard'); await page.locator('[data-credit-line]').waitFor({ timeout: 60000 });
    assert.match(flat(await page.locator('[data-credit-line]').innerText()), /^2 Rentletter checks left\. Your pilot ends [A-Z][a-z]+ \d{1,2}, \d{4}\.$/, `${tag}: the dashboard has the balance and the pilot's end date`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await ctx.close();

    // ── 4. The words at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const c = await context(browser, w); const p = await c.newPage();
      await applicant(p, 'J1'); await p.locator('[data-rentletter-check="requested"]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['rentletter']), [], `${tag} ${w}: an open check`);
      await applicant(p, ASK); await p.locator('[data-rentletter-why="consent"]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['rentletter']), [], `${tag} ${w}: no consent`);
      await open(p, '/dashboard'); await p.locator('[data-credit-line]').waitFor({ timeout: 60000 });
      assert.deepEqual(await lines(p, ['data-credit-line', 'hv-note']), [], `${tag} ${w}: the dashboard's line`);
      await shot(p, `lines-${tag}-${w}`);
      await c.close();
    }
    // The sheet at the two phone widths: a consenting applicant with credits (J4 consents now).
    await fake('/__fake/verification?consent=J4');
    for (const w of [320, 390]) {
      const c = await context(browser, w); const p = await c.newPage();
      await applicant(p, 'J4'); await p.locator('[data-rentletter-request]').click(); await p.locator('[data-rentletter-sheet]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['rentletter']), [], `${tag} ${w}: the confirm sheet`);
      await c.close();
    }
    assert.equal(spends(await fake('/__fake/verification')), 1, `${tag}: measuring spent nothing`);
  } finally { await browser.close(); }
}

test('the realtor asks for a Rentletter check: nothing before db/036, zero credits, no consent and Ask for consent, the confirm sheet, one credit, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
