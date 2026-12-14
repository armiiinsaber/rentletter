// "What do you use to screen tenants today?", walked in WebKit and in Chrome over the fake stack in
// production (components/onboarding/ScreeningStep.js, lib/onboarding/compare.js, screening.js):
//   0. before db/039 has run a new realtor is not asked
//   1. a new realtor is asked before their dashboard, once: the eight choices and Skip, each a
//      real button, with no line broken to one word at 320, 390, 1440 and 1920
//   2. a tool whose entry is verified (the test only entry, there because this walk's server runs
//      with COMPARE_TEST_ENTRY=1): the card shows Rentletter beside it, each claim with its source,
//      what the other tool offers that Rentletter does not, and one button, Go to my dashboard
//   3. a tool whose entry is not verified (every real one, as shipped): no card, straight to the
//      dashboard, with the answer kept
//   4. Paper and email, and Something else with its short text box: the card about Rentletter,
//      with no other tool named
//   5. Skip: the dashboard, nothing asked again; and an account from before the file is never asked
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { pilotTools, flat, HOT, OFFICE_PASSWORD } from '../helpers/pilotWalk.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3221; const BASE = process.env.SCREENING_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.SCREENING_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, FAKE_AUTH: '1', ADMIN_PASSWORD: OFFICE_PASSWORD, COMPARE_TEST_ENTRY: '1' }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.SCREENING_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = pilotTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const REAL = ['SingleKey', 'FrontLobby', 'Certn', 'naborly', 'PropTx Verify', 'Equifax or TransUnion directly', 'Paper and email', 'Something else'];
const OTHERS = /SingleKey|FrontLobby|Certn|naborly|PropTx|Equifax|TransUnion|Test Tool/;

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    // A new realtor who has given their name and has not been asked yet.
    const fresh = async (who, width = 390) => { const r = await T.realtor(browser, width, { email: `ask.${who}.${tag}@harbourhomes.ca`, name: `Ana ${who}`, asked: false }); const page = await r.ctx.newPage(); watch(page); return { ...r, page }; };
    const kept = async (email) => { const p = await T.profileOf(email); return [p.screening_tool, p.screening_tool_other, !!p.screening_answered_at]; };
    const onDashboard = async (page) => { await page.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 }); assert.equal(await page.locator('[data-screening]').count(), 0); };

    // ── 0. Before db/039 ──
    if (tag === 'wk') {
      walkStep(`${tag}: before the file`);
      await T.migrated({ pilot: false });
      const early = await fresh('early');
      await T.open(early.page, '/dashboard'); await early.page.locator('[data-get-started]').waitFor({ timeout: 60000 });
      assert.equal(await early.page.locator('[data-screening], [data-compare-card]').count(), 0, `${tag}: before the file nobody is asked`);
      await early.ctx.close();
    }
    assert.equal(await T.migrated({ pilot: true }), true);

    // ── 1. The question ──
    walkStep(`${tag}: the question`);
    const a = await fresh('verified');
    await T.open(a.page, '/dashboard'); await a.page.locator('[data-screening-question]').waitFor({ timeout: 60000 }); await T.settle(a.page);
    assert.equal(await a.page.locator('[data-listings-home], [data-tour-card], [data-shell]').count(), 0, `${tag}: the question comes before the dashboard, on a screen of its own`);
    assert.equal(flat(await a.page.locator('h1').innerText()), 'What do you use to screen tenants today?');
    assert.deepEqual((await a.page.locator('[data-screening-choice]').allInnerTexts()).map(flat), [...REAL, 'Test Tool'], `${tag}: the eight choices in order (and, on this walk's server alone, the test only entry)`);
    for (const b of await a.page.locator('[data-screening-choice], [data-screening-skip]').all()) await T.isButton(b, `${tag}: ${flat(await b.innerText())}`);
    assert.equal(flat(await a.page.locator('[data-screening-skip]').innerText()), 'Skip');
    assert.equal(await a.page.locator('[data-screening-other]').count(), 0, `${tag}: the text box waits for Something else`);
    for (const w of [320, 390, 1440, 1920]) {
      await a.page.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await T.settle(a.page); await a.page.waitForTimeout(300);
      assert.deepEqual(await T.lines(a.page), [], `${tag} ${w}: no line of the question breaks to one word or a few`);
      assert.equal(await a.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, `${tag} ${w}: nothing runs off the side`);
      if (w === 390 && tag === 'wk') await shot(a.page, 'screening-question-wk-390');
    }
    assert.doesNotMatch(await a.page.locator('body').innerText(), /Ontario|British Columbia|\bBC\b/, `${tag}: no province named`);
    assert.deepEqual(await kept(a.email), [null, null, false], `${tag}: nothing is kept before an answer`);

    // ── 2. A verified entry ──
    walkStep(`${tag}: a verified entry shows its card`);
    await a.page.setViewportSize({ width: 390, height: 844 });
    await a.page.locator('[data-screening-choice="test_tool"]').click();
    const card = a.page.locator('[data-compare-card="compare"]'); await card.waitFor({ timeout: 60000 }); await T.settle(a.page);
    assert.equal(flat(await card.locator('h1').innerText()), 'Rentletter and Test Tool, side by side');
    assert.equal(await card.locator('[data-compare-row]').count(), 1);
    assert.match(flat(await card.locator('[data-compare-row]').innerText()), /^DOCUMENTS Rentletter The documents a tenant uploads are read and matched against the application\. Test Tool Test Tool stores the documents a tenant uploads\. Source$/i, `${tag}: a row says plainly what each side does`);
    assert.match(flat(await card.locator('[data-compare-they]').innerText()), /^WHAT TEST TOOL OFFERS THAT RENTLETTER DOES NOT Test Tool offers a test feature that Rentletter does not\. Source$/i, `${tag}: and where the other tool offers something Rentletter does not, it says so`);
    assert.equal(flat(await card.locator('[data-compare-checked]').innerText()), 'Checked against each source on December 14, 2026.');
    const sources = await card.locator('a[data-inline-link]').evaluateAll((els) => els.map((el) => [el.getAttribute('href'), el.target, el.rel]));
    assert.deepEqual(sources, [['https://example.com/test-tool/documents', '_blank', 'noopener noreferrer'], ['https://example.com/test-tool/feature', '_blank', 'noopener noreferrer']], `${tag}: every claim about the other tool carries its source, a page to read`);
    assert.equal(await card.locator('button').count(), 1, `${tag}: the card ends with one button`);
    await T.isButton(card.locator('[data-compare-done]'), `${tag}: Go to my dashboard`);
    assert.equal(flat(await card.locator('[data-compare-done]').innerText()), 'Go to my dashboard');
    for (const w of [320, 390, 1440, 1920]) {
      await a.page.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await T.settle(a.page); await a.page.waitForTimeout(300);
      assert.deepEqual(await T.lines(a.page), [], `${tag} ${w}: no line of the card breaks to one word or a few`);
      const sides = await card.locator('.sq-side').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
      assert.equal(sides[0] === sides[1], w >= 480, `${tag} ${w}: the two sides are side by side from 480, one under the other below`);
      if (w === 390 && tag === 'wk') await shot(a.page, 'screening-card-wk-390');
    }
    await a.page.setViewportSize({ width: 390, height: 844 });
    await card.locator('[data-compare-done]').click(); await onDashboard(a.page);
    assert.deepEqual(await kept(a.email), ['other', 'Test Tool', true], `${tag}: the answer is kept on the account`);
    await T.open(a.page, '/dashboard'); await onDashboard(a.page);
    await a.ctx.close();

    // ── 3. An entry that is not verified: every real tool, as shipped ──
    walkStep(`${tag}: an unverified entry shows no card`);
    for (const [key, who] of tag === 'wk' ? [['singlekey', 'sk'], ['frontlobby', 'fl'], ['certn', 'ce'], ['naborly', 'na'], ['proptx_verify', 'px'], ['bureau_direct', 'bu']] : [['singlekey', 'sk'], ['bureau_direct', 'bu']]) {
      const b = await fresh(who);
      let saw = false; b.page.on('framenavigated', () => {}); const seen = b.page.locator('[data-compare-card]');
      await T.open(b.page, '/dashboard'); await b.page.locator(`[data-screening-choice="${key}"]`).click({ timeout: 60000 });
      await b.page.locator('[data-listing-card][data-sample], [data-compare-card]').first().waitFor({ timeout: 60000 });
      saw = (await seen.count()) > 0;
      assert.equal(saw, false, `${tag}: ${key} is not verified, so no card is shown`);
      await onDashboard(b.page);
      assert.doesNotMatch(await b.page.locator('body').innerText(), /side by side/);
      assert.deepEqual(await kept(b.email), [key, null, true], `${tag}: ${key} is kept as the answer all the same`);
      await b.ctx.close();
    }

    // ── 4. Paper and email, and Something else ──
    walkStep(`${tag}: the answers that name no tool`);
    const p = await fresh('paper');
    await T.open(p.page, '/dashboard'); await p.page.locator('[data-screening-choice="paper_email"]').click({ timeout: 60000 });
    const own = p.page.locator('[data-compare-card="own"]'); await own.waitFor({ timeout: 60000 }); await T.settle(p.page);
    assert.equal(flat(await own.locator('h1').innerText()), 'What Rentletter does');
    assert.ok(await own.locator('.sq-row').count() >= 4);
    assert.doesNotMatch(await own.innerText(), OTHERS, `${tag}: no other tool is named`);
    assert.equal(await own.locator('a').count(), 0); assert.equal(await own.locator('button').count(), 1);
    for (const w of [320, 390, 1440, 1920]) { await p.page.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await T.settle(p.page); await p.page.waitForTimeout(300); assert.deepEqual(await T.lines(p.page), [], `${tag} ${w}: the card's lines read even`); }
    await own.locator('[data-compare-done]').click(); await onDashboard(p.page);
    assert.deepEqual(await kept(p.email), ['paper_email', null, true]);
    await p.ctx.close();
    const o = await fresh('other');
    await T.open(o.page, '/dashboard'); await o.page.locator('[data-screening-choice="other"]').click({ timeout: 60000 });
    const box = o.page.locator('[data-screening-other] input'); await box.waitFor({ timeout: 30000 });
    assert.equal(await box.evaluate((el) => document.activeElement === el && parseFloat(getComputedStyle(el).fontSize) >= 16 && el.maxLength === 120), true, `${tag}: a short text box, with the focus, that no phone zooms into`);
    assert.equal(await o.page.locator('[data-compare-card]').count(), 0, `${tag}: Something else waits for its words`);
    await box.fill('A spreadsheet and phone calls');
    await T.isButton(o.page.locator('[data-screening-other-save]'), `${tag}: Continue`);
    await o.page.locator('[data-screening-other-save]').click();
    await o.page.locator('[data-compare-card="own"]').waitFor({ timeout: 60000 });
    assert.doesNotMatch(await o.page.locator('[data-compare-card]').innerText(), OTHERS);
    await o.page.locator('[data-compare-done]').click(); await onDashboard(o.page);
    assert.deepEqual(await kept(o.email), ['other', 'A spreadsheet and phone calls', true]);
    await o.ctx.close();

    // ── 5. Skip, and an account from before the file ──
    walkStep(`${tag}: skipped, and never asked`);
    const s = await fresh('skip');
    await T.open(s.page, '/dashboard'); await s.page.locator('[data-screening-skip]').click({ timeout: 60000 });
    await onDashboard(s.page);
    assert.deepEqual(await kept(s.email), [null, null, true], `${tag}: a skip keeps no answer, only that the question was put`);
    await T.open(s.page, '/dashboard'); await onDashboard(s.page);
    assert.equal(await s.page.locator('[data-screening], [data-compare-card]').count(), 0, `${tag}: and it is not asked again`);
    await s.ctx.close();
    if (tag === 'wk') {
      const sc = await T.context(browser, 1440); await T.signedIn(sc, (await T.fake('/__fake/auth?token=sarah%40example.com')).token); const sp = await sc.newPage(); watch(sp);
      await T.open(sp, '/dashboard'); await sp.locator('[data-listing-card], [data-listing-row]').first().waitFor({ timeout: 60000 });
      assert.equal(await sp.locator('[data-screening], [data-compare-card]').count(), 0, `${tag}: an account from before the file is never asked`);
      await sc.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('the screening question: asked once before the dashboard, a verified entry shows its card with its sources, an unverified one shows none, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
