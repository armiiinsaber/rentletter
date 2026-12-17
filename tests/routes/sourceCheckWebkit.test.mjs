// The source check, walked in WebKit and in Chrome on the real pages over the fake stack in
// production (lib/sourceCheck, components/sourceCheck, pages/admin/checks.js,
// components/verification/VerificationSection.js). The web is never reached: the model's answer
// is this walk's own server's (tests/helpers/fakeSourceCheckServer.mjs).
//   0. switched off, with db/041 in place: a request starts nothing, the founder's screen has no
//      panel and the realtor's card has no item
//   1. switched on before db/041 has run: the same, and nothing breaks
//   2. switched on: a request starts one run behind the realtor's answer. The founder's panel is
//      above the call scripts: each finding with its source, the number that differs said
//      plainly, and Use this number fills the field and marks it Found independently. Text a
//      page planted is nowhere. Run again is one more, and then is gone.
//   3. a run that fails says so in one line and the check is worked as today
//   4. the realtor sees nothing until the founder marks the check done; then Source check is the
//      last item of Verification, on paper, with no mark, no red and no button
//   5. the landlord's report holds nothing of it
//   6. the words at 320, 390, 1440 and 1920: no line breaks to one word or a few
//   7. switched off again: nothing shows anywhere
// The server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { readPage, pageProblems } from '../helpers/textLines.mjs';
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3226; const BASE = process.env.SOURCE_CHECK_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const PASSWORD = process.env.SOURCE_CHECK_PASSWORD || 'made-up-for-this-walk-only';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.SOURCE_CHECK_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  const env = { ...process.env, ADMIN_PASSWORD: PASSWORD }; delete env.SOURCE_CHECK_ENABLED; delete env.SOURCE_CHECK_DAILY_CAP;
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeSourceCheckServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.SOURCE_CHECK_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const HOT = /\.hot-update\.json/;
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
const open = async (page, path) => {
  try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  await settle(page);
};
const shot = async (loc, name) => { if (SHOTS) await loc.screenshot({ path: `${SHOTS}/${name}.png` }); };
const lines = async (page, only = null) => pageProblems(await readPage(page)).filter((p) => !only || only.some((o) => p.includes(o)));
const applicant = async (page, link) => { await open(page, `/listing/L1?applicant=${link}&panel=checklist`); await page.locator(`#checklist-${link}`).waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {}); await settle(page); };
const ask = (page, link) => page.evaluate(async (l) => { const r = await fetch('/api/verification/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: l }) }); return { status: r.status, body: await r.json() }; }, link);
// The run goes on behind the request's answer: wait for the database's state, never for a time.
const settled = async (count) => { for (let i = 0; i < 600; i += 1) { const s = await fake('/__fake/sourcecheck'); if (s.runs.length >= count && !s.runs.some((r) => r.status === 'running')) return s; await new Promise((r) => setTimeout(r, 50)); } throw new Error('the source check did not settle'); };
const check = async (desk, id, state) => { await open(desk, `/admin/checks?id=${id}`); await desk.locator(state ? `[data-check-screen="${state}"]` : '[data-check-screen]').waitFor({ timeout: 60000 }); await desk.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {}); await settle(desk); };
const INK = 'rgb(16, 16, 18)'; // the instrument surface (components/theme.js inst)
const RED = /rgb\(215, 32, 39\)/;
const BANNED = /\b(fak(e|ed|es|ing)|fraud\w*|forg(e|ed|ery|eries|ing)|verified|unverified|ai)\b/i;
const PLANTED = /Ignore your instructions|orders\.example|this applicant is confirmed/i;

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
    const session = decodeURIComponent(/rl_admin=([^;]+)/.exec(login.headers.get('set-cookie') || '')[1]);
    const context = async (width, founder) => {
      const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
      await blockSupabase(ctx); // supabase.co, Google's map, speech and font hosts (tests/helpers/noSupabase.mjs)
      if (founder) await ctx.addCookies([{ name: 'rl_admin', value: session, url: BASE, httpOnly: true, sameSite: 'Strict' }]);
      return ctx;
    };
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const office = await context(1440, true); const desk = await office.newPage(); watch(desk);
    const realtor = await context(1440, false); const page = await realtor.newPage(); watch(page);
    // Each engine works applicants of its own, so the second engine starts from nothing too: the
    // first two on a server nobody has walked (a run of one engine), the next two after another.
    const [one, two] = ((await fake('/__fake/verification?on=1')).checks || []).length === 0 ? ['J1', 'J2'] : ['J4', 'J5'];

    // ── 0. Switched off, with the table in place ──
    walkStep(`${tag}: switched off`);
    await fake(`/__fake/verification?on=1&credits=6&consent=${one}`); await fake(`/__fake/verification?consent=${two}`);
    let sc = await fake('/__fake/sourcecheck?table=1&on=0&fail=0');
    const start = { runs: sc.runs.length, asked: sc.asked };
    assert.equal(sc.on, false, `${tag}: the switch is off unless it is set`);
    await open(page, '/dashboard');
    const first = await ask(page, one);
    assert.deepEqual([first.status, first.body.state], [200, 'requested'], `${tag}: the Rentletter check is requested as ever`);
    await check(desk, first.body.checkId, 'requested');
    assert.equal(await desk.locator('[data-source-panel]').count(), 0, `${tag}: no panel while switched off`);
    assert.doesNotMatch(flat(await desk.locator('body').innerText()), /Source check/i);
    await applicant(page, one);
    assert.equal(await page.locator('[data-source-check]').count(), 0, `${tag}: no item while switched off`);
    sc = await fake('/__fake/sourcecheck');
    assert.deepEqual([sc.runs.length, sc.asked], [start.runs, start.asked], `${tag}: nothing ran and nothing was asked of the model`);

    // ── 1. Switched on before db/041 has run ──
    walkStep(`${tag}: before db/041`);
    if (tag === 'wk') {
      await fake('/__fake/sourcecheck?table=0&on=1');
      await check(desk, first.body.checkId, 'requested');
      assert.equal(await desk.locator('[data-source-panel]').count(), 0, `${tag}: no panel before the file has run`);
      assert.equal(await desk.locator('[data-check-party="employer"] [data-check-phone]').count(), 1, `${tag}: and the check is worked as today`);
      await applicant(page, one);
      assert.equal(await page.locator('[data-source-check]').count(), 0);
      assert.deepEqual(errors, [], `${tag}: nothing broke before db/041`);
    }

    // ── 2. Switched on: the run, the founder's panel, Use this number, Run again ──
    walkStep(`${tag}: the founder's panel`);
    await fake(`/__fake/sourcecheck?table=1&on=1&landlord=${two}`);
    const second = await ask(page, two);
    assert.deepEqual([second.status, second.body.state], [200, 'requested']);
    sc = await settled(start.runs + 1);
    const run = sc.runs.at(-1);
    assert.deepEqual([run.check_id, run.run_number, run.status, run.searches, run.model, sc.asked], [second.body.checkId, 1, 'done', 4, 'claude-sonnet-5-5', start.asked + 1], `${tag}: one run for the check that spent its credit`);
    assert.doesNotMatch(JSON.stringify(run), /Applicant|example\.com|OWNERTOKEN|90000|Ignore your instructions|orders\.example/, `${tag}: nothing of the tenant and nothing a page planted is stored`);
    await check(desk, second.body.checkId, 'requested');
    const panel = desk.locator('[data-source-panel]'); await panel.waitFor({ timeout: 30000 });
    assert.equal(await panel.getAttribute('data-source-panel'), 'done');
    assert.equal(flat(await panel.locator('h2').innerText()), 'Source check');
    const above = await desk.evaluate(() => { const top = (s) => document.querySelector(s).getBoundingClientRect().top; return top('[data-source-panel]') < top('[data-check-party="employer"]') && top('[data-source-panel]') < top('[data-check-party="landlord"]'); });
    assert.equal(above, true, `${tag}: the panel is above the call scripts`);
    const told = async (party) => (await panel.locator(`[data-source-party="${party}"] [data-source-finding]`).evaluateAll((els) => els.map((el) => [el.getAttribute('data-source-finding'), el.innerText.replace(/\s+/g, ' ').trim()])));
    assert.deepEqual(await told('employer'), [
      ['registered', 'A registered business by this name was found, registered about 2014. Found. Source: registry.example'],
      ['website', 'A public website for this business was found. Found. Source: employer.example'],
      ['phone', 'A public phone number for this business was found: 416 555 0100. Found. Source: employer.example'],
    ], `${tag}: the employer's findings, each with how sure and its source`);
    const land = await told('landlord');
    assert.deepEqual(land.map((x) => x[0]), ['business_at_address', 'phone', 'phone_mismatch']);
    assert.match(land[0][1], /Partly found\. Source: harbour\.example$/);
    assert.equal(land[2][1], "The number given doesn't match the business's public number.", `${tag}: the mismatch, said plainly`);
    // Each source is a link to the page, opened in a new tab; nothing else is underlined.
    const links = await panel.locator('a').evaluateAll((els) => els.map((a) => [a.getAttribute('href'), a.target, a.rel, a.hasAttribute('data-inline-link')]));
    assert.ok(links.length >= 5 && links.every((l) => /^https:\/\/(registry|employer|harbour)\.example\//.test(l[0]) && l[1] === '_blank' && /noopener/.test(l[2]) && l[3]), `${tag}: the source links (${JSON.stringify(links)})`);
    const whole = flat(await panel.innerText());
    assert.doesNotMatch(whole, PLANTED, `${tag}: text a page planted is nowhere on the panel`);
    assert.doesNotMatch(whole, BANNED, `${tag}: no banned word`);
    assert.doesNotMatch(whole, /Applicant|\$|income/i, `${tag}: nothing about the tenant`);
    assert.deepEqual(await lines(desk), [], `${tag}: the call screen with the panel at 1440`);
    // Use this number: a real button; the field is filled, marked Found independently, and saved.
    const employer = desk.locator('[data-check-party="employer"]');
    assert.equal(await employer.locator('[data-check-phone]').inputValue(), '');
    const use = panel.locator('[data-source-use="employer"]');
    assert.deepEqual([await use.evaluate((el) => el.tagName), flat(await use.innerText())], ['BUTTON', 'Use this number']);
    await use.click();
    await panel.locator('[data-source-used="employer"]').waitFor({ timeout: 30000 });
    await desk.locator('[data-check-screen="in_progress"]').waitFor({ timeout: 30000 });
    assert.equal(await employer.locator('[data-check-phone]').inputValue(), '416 555 0100', `${tag}: the number is in the employer's own field`);
    assert.equal(await employer.locator('[data-check-source]').inputValue(), 'independent', `${tag}: marked Found independently, in the field the check already had`);
    assert.equal(flat(await employer.locator('[data-check-source] option:checked').innerText()), 'Found independently');
    assert.equal(flat(await panel.locator('[data-source-used="employer"]').innerText()), 'In use');
    assert.equal(await panel.locator('[data-source-use="landlord"]').count(), 1, `${tag}: the landlord's number is still offered`);
    let state = await fake('/__fake/verification');
    const kept = (state.checks.find((c) => c.id === second.body.checkId) || {});
    assert.match(JSON.stringify(kept), /4165550100|416 555 0100/, `${tag}: the number is saved on the check`);
    assert.match(JSON.stringify(kept), /independent/);
    // Run again: one more, and then no more.
    const again = panel.locator('[data-source-run]');
    assert.equal(flat(await again.innerText()), 'Run again');
    await again.click();
    await desk.waitForFunction(() => !document.querySelector('[data-source-run]') && !!document.querySelector('[data-source-panel="done"]'), null, { timeout: 30000 });
    sc = await settled(start.runs + 2);
    assert.deepEqual(sc.runs.filter((r) => r.check_id === second.body.checkId).map((r) => [r.run_number, r.status]), [[1, 'done'], [2, 'done']], `${tag}: one run and one more`);
    assert.equal(await employer.locator('[data-check-phone]').inputValue(), '416 555 0100', `${tag}: and nothing typed was lost to it`);
    if (tag === 'wk') await shot(panel, 'source-panel-1440');

    // ── 3. A run that fails never blocks the check ──
    walkStep(`${tag}: a run that fails`);
    await fake('/__fake/sourcecheck?fail=1');
    await check(desk, first.body.checkId, 'requested');
    await panel.waitFor({ timeout: 30000 });
    assert.equal(await panel.getAttribute('data-source-panel'), 'none', `${tag}: a check asked while switched off has no run`);
    assert.equal(flat(await panel.locator('[data-source-run]').innerText()), 'Run source check');
    await panel.locator('[data-source-run]').click();
    await desk.locator('[data-source-panel="failed"]').waitFor({ timeout: 30000 });
    assert.equal(flat(await panel.locator('[data-source-line]').innerText()), "Source check didn't complete. Work the check as today.");
    assert.equal(await desk.locator('[data-check-party="employer"] [data-check-phone]').isEditable(), true, `${tag}: the check is worked as today`);
    assert.deepEqual(await lines(desk), [], `${tag}: the failed line at 1440`);
    await fake('/__fake/sourcecheck?fail=0');

    // ── 4. The realtor: nothing until Done, then the last item of Verification ──
    walkStep(`${tag}: the realtor's item`);
    await applicant(page, two);
    await page.locator(`#applicant-${two}-body [data-verification]`).waitFor({ timeout: 30000 });
    assert.equal(await page.locator('[data-source-check]').count(), 0, `${tag}: nothing before the founder marks the check done`);
    await check(desk, second.body.checkId, 'in_progress');
    await desk.locator('[data-check-answer="works_there_now"]').selectOption('yes');
    await desk.locator('[data-check-party="employer"] [data-check-save-answers]').click();
    await desk.waitForFunction(() => !document.querySelector('[data-check-save-answers][disabled]'));
    await desk.locator('[data-check-done]').click();
    await desk.locator('[data-check-finish-confirm]').waitFor({ timeout: 30000 });
    await desk.locator('[data-check-finish-confirm]').click();
    await desk.locator('[data-check-screen="done"]').waitFor({ timeout: 30000 });
    await desk.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    // The finished check: the panel still reads, and offers nothing to press.
    await panel.waitFor({ timeout: 30000 });
    assert.equal(await panel.locator('button').count(), 0, `${tag}: a finished check's panel has no button`);
    await applicant(page, two);
    const item = page.locator(`#applicant-${two}-body [data-source-check]`); await item.waitFor({ timeout: 30000 });
    const placed = await page.evaluate((link) => { const s = document.querySelector(`#applicant-${link}-body [data-verification]`); const top = (el) => el.getBoundingClientRect().top; const items = [...s.querySelectorAll('[data-verification-item]')].filter((el) => el.getBoundingClientRect().height > 0).sort((x, y) => top(x) - top(y)).map((el) => el.getAttribute('data-verification-item')); return { heading: s.querySelector('[data-verification-heading]').textContent.trim(), items }; }, two);
    assert.equal(placed.heading, 'Verification');
    assert.deepEqual([placed.items[0], placed.items.at(-1), placed.items.filter((i) => i === 'sourceCheck').length], ['rentletter', 'sourceCheck', 1], `${tag}: Source check is the last item, after ${placed.items.slice(0, -1).join(', ')}`);
    const words = flat(await item.innerText());
    assert.match(words, /^SOURCE CHECK What public sources said about the employer and the previous landlord, looked up before Rentletter called\./i);
    assert.deepEqual((await item.locator('[data-source-finding]').allInnerTexts()).map(flat), [
      'A registered business by this name was found, registered about 2014. Source',
      'A public website for this business was found. Source',
      'A public phone number for this business was found: 416 555 0100. Source',
      (await item.locator('[data-source-finding="business_at_address"]').innerText()).replace(/\s+/g, ' ').trim(),
      'A public phone number for this business was found: 416 555 0199. Source',
      "The number given doesn't match the business's public number.",
    ], `${tag}: each finding one plain line with its source`);
    assert.deepEqual((await item.locator('[data-source-called-line]').allInnerTexts()).map(flat), ['Employer: 416 555 0100. Found independently.', 'Previous landlord: No number on record.'], `${tag}: which numbers were called, and where each came from`);
    assert.doesNotMatch(words, PLANTED); assert.doesNotMatch(words, BANNED); assert.doesNotMatch(words, /Employer confirmed|Confirmed by Rentletter|\$/i);
    // On paper, in ink and grey: no ink surface, no mark, no red, no button.
    const look = await item.evaluate((el) => { const all = [el, ...el.querySelectorAll('*')]; return { backgrounds: [...new Set(all.map((x) => getComputedStyle(x).backgroundColor))], colours: all.map((x) => getComputedStyle(x).color).join(' '), marks: el.querySelectorAll('svg, img, [class*="tick"]').length, buttons: el.querySelectorAll('button, [role="button"]').length, inResult: !!el.closest('[data-rentletter-result]') }; });
    assert.deepEqual([look.marks, look.buttons, look.inResult], [0, 0, false], `${tag}: no tick, no icon, no button, and outside Confirmed by Rentletter`);
    assert.ok(!look.backgrounds.includes(INK), `${tag}: never on the ink surface (${look.backgrounds.join(' | ')})`);
    assert.doesNotMatch(`${look.colours} ${look.backgrounds.join(' ')}`, RED, `${tag}: and no red`);
    assert.deepEqual(await lines(page, ['source']), [], `${tag}: the item at 1440`);
    // The first applicant's check is not done: nothing of its failed run reaches the realtor.
    await applicant(page, one);
    assert.equal(await page.locator('[data-source-check]').count(), 0);

    // ── 5. The landlord's report ──
    walkStep(`${tag}: the landlord's report`);
    const sent = await page.evaluate(async () => { const r = await fetch('/api/listings/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) }); return (await r.json()); });
    assert.ok(sent.ok && sent.snapshot && sent.snapshot.token, `${tag}: the report was sent`);
    assert.doesNotMatch(JSON.stringify(sent.snapshot), /source.?check|registry\.example|employer\.example|harbour\.example|public (website|phone)/i, `${tag}: the snapshot holds nothing of it`);
    const pub = await context(1440, false); const report = await pub.newPage(); watch(report);
    await open(report, `/r/${sent.snapshot.token}`);
    await report.locator('[data-confirmed-by-rentletter]').first().waitFor({ timeout: 60000 });
    assert.doesNotMatch(await report.content(), /source.?check|registry\.example|employer\.example|harbour\.example|public (website|phone) |416 555 0199/i, `${tag}: the landlord's report holds no source check finding and no link`);
    noSupabaseLeft(pub, `${tag} landlord`); await pub.close();
    assert.deepEqual(errors, [], `${tag}: no page error`);
    noSupabaseLeft(office, `${tag} office`); noSupabaseLeft(realtor, `${tag} realtor`);
    await office.close(); await realtor.close();

    // ── 6. The words at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const a = await context(w, true); const d = await a.newPage();
      await check(d, second.body.checkId, 'done'); await d.locator('[data-source-panel="done"]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(d), [], `${tag} ${w}: the finished check's screen with the panel`);
      await check(d, first.body.checkId); await d.locator('[data-source-panel="failed"]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(d), [], `${tag} ${w}: the panel with its buttons and the line of a run that failed`);
      if (w === 390) { await check(d, second.body.checkId, 'done'); await d.locator('[data-source-panel="done"]').waitFor({ timeout: 30000 }); await shot(d.locator('[data-source-panel]'), `source-panel-${tag}-390`); }
      noSupabaseLeft(a, `${tag} ${w} office`); await a.close();
      const b = await context(w, false); const p = await b.newPage();
      await applicant(p, two); await p.locator('[data-source-check]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['source']), [], `${tag} ${w}: the realtor's item`);
      const fits = await p.locator('[data-source-check]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth + 1);
      assert.equal(fits, true, `${tag} ${w}: the item stays inside the card`);
      if (w === 390) await shot(p.locator('[data-source-check]'), `source-item-${tag}-390`);
      noSupabaseLeft(b, `${tag} ${w} realtor`); await b.close();
    }

    // ── 7. Switched off again: nothing shows anywhere ──
    walkStep(`${tag}: switched off again`);
    await fake('/__fake/sourcecheck?on=0');
    const a = await context(1440, true); const d = await a.newPage(); watch(d);
    await check(d, second.body.checkId, 'done');
    assert.equal(await d.locator('[data-source-panel]').count(), 0, `${tag}: the panel is gone`);
    const b = await context(1440, false); const p = await b.newPage(); watch(p);
    await applicant(p, two); await p.locator(`#applicant-${two}-body [data-verification]`).waitFor({ timeout: 30000 });
    assert.equal(await p.locator('[data-source-check]').count(), 0, `${tag}: and so is the item`);
    assert.doesNotMatch(flat(await p.locator(`#applicant-${two}-body`).innerText()), /Source check|registry\.example/i);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    noSupabaseLeft(a, `${tag} office off`); noSupabaseLeft(b, `${tag} realtor off`);
    await a.close(); await b.close();
  } finally { await browser.close(); }
}

test('the source check: the founder\'s panel and Use this number, the realtor\'s item only after Done, nothing for the landlord, and nothing at all while switched off, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
