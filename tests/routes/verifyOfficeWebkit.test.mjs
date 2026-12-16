// The founder office's side of a Rentletter check and where its result shows, walked in WebKit
// and in Chrome on the real pages over the fake stack in production (pages/admin/checks.js,
// components/verification, pages/r/[token].js):
//   0. before db/036-verification.sql has run the Checks tab says so and nothing breaks
//   1. the founder grants the pilot (the preset button: 100 credits, 90 days) and the realtor's
//      request appears in the queue, oldest first, with how long it has waited
//   2. the request's screen: the employer and the previous landlord the tenant named, a call
//      script for each, the number used with where it came from, the attempts, the answers, and
//      never an amount of income; then Done
//   3. the realtor: every answer, the source of each number, the attempts in summary, the bell
//   4. the landlord's report: plain facts under Confirmed by Rentletter, with no income amount,
//      apart from the realtor's own confirmations in colour, icon and place, never called verified
//   5. could not complete: the realtor reads why in one line and the credit is back
//   6. the words at 320, 390, 1440 and 1920: no line breaks to one word or a few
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
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3212; const BASE = process.env.VERIFY_OFFICE_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
const PASSWORD = process.env.VERIFY_OFFICE_PASSWORD || 'made-up-for-this-walk-only';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.VERIFY_OFFICE_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, ADMIN_PASSWORD: PASSWORD }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.VERIFY_OFFICE_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const HOT = /\.hot-update\.json/; // a dev server's own request, only when VERIFY_OFFICE_BASE points at one
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
const open = async (page, path) => {
  try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
  await settle(page);
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const lines = async (page, only = null) => pageProblems(await readPage(page)).filter((p) => !only || only.some((o) => p.includes(o)));
const mailTo = async (to) => (await fake(`/__fake/mail?to=${encodeURIComponent(to)}`));
const applicant = async (page, link) => { await open(page, `/listing/L1?applicant=${link}&panel=checklist`); await page.locator(`#checklist-${link}`).waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {}); await settle(page); };
const ask = (page, link) => page.evaluate(async (l) => { const r = await fetch('/api/verification/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: l }) }); return { status: r.status, body: await r.json() }; }, link);
// A colour as the browser computed it, and whether a block holds any drawn mark.
const drawn = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); return { background: c.backgroundColor, color: c.color, marks: el.querySelectorAll('svg, img, [class*="tick"]').length }; });
const INK = 'rgb(16, 16, 18)'; // the instrument surface (components/theme.js inst), in both themes
const RED = /rgb\(215, 32, 39\)/;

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

    // ── 0. Before db/036 has run ──
    walkStep(`${tag}: the office before db/036`);
    await fake('/__fake/verification?on=0');
    await open(desk, '/admin/checks'); await desk.locator('[data-checks-migration]').waitFor({ timeout: 60000 });
    assert.match(flat(await desk.locator('[data-checks-migration]').innerText()), /Run db\/036-verification\.sql in the Supabase SQL editor once, then reload\./);
    assert.equal(await desk.locator('[data-checks-queue], [data-checks-grant], [data-checks-pilot]').count(), 0, `${tag}: nothing of the queue, the credits or the pilot before the file`);
    assert.ok((await desk.locator('a[href="/admin/checks"]', { hasText: 'Checks' }).count()) >= 1, `${tag}: the office has a Checks tab`);
    assert.deepEqual(errors, [], `${tag}: nothing broke before db/036`);
    // No founder session: the page sends to the sign in, and the route refuses.
    const out = await context(1440, false); const stranger = await out.newPage();
    await open(stranger, '/admin/checks');
    assert.match(new URL(stranger.url()).pathname + new URL(stranger.url()).search, /^\/admin\?next=(%2F|\/)admin(%2F|\/)checks$/, `${tag}: without the founder's session the page goes to the office sign in`);
    assert.equal(await stranger.evaluate(async () => (await fetch('/api/verification/office?view=queue')).status), 401, `${tag}: and the route answers 401 to a signed in realtor`);
    noSupabaseLeft(out, `${tag} stranger`); await out.close();

    // ── 1. The pilot is granted, and a request waits in the queue ──
    walkStep(`${tag}: the grant and the queue`);
    await fake('/__fake/verification?on=1&consent=J1');
    await desk.locator('[data-checks-migration] button').click();
    await desk.locator('[data-checks-grant]').waitFor({ timeout: 60000 });
    assert.match(flat(await desk.locator('.ad-h1').innerText()), /^0 open\.$/);
    const pilot = desk.locator('[data-grant-pilot]');
    assert.equal(flat(await pilot.innerText()), '90 day pilot, 100 credits', `${tag}: the preset button`);
    assert.equal(await pilot.isDisabled(), true, `${tag}: off until a realtor is chosen`);
    await desk.locator('[data-grant-realtor]').selectOption({ label: await desk.locator('[data-grant-realtor] option', { hasText: 'Sarah Chen' }).first().innerText() });
    const t0 = Date.now();
    await pilot.click();
    await desk.locator('[data-grant-note]').waitFor({ timeout: 30000 });
    assert.equal(flat(await desk.locator('[data-grant-note]').innerText()), 'Granted 100 credits to Sarah Chen, ending in 90 days.');
    let state = await fake('/__fake/verification');
    const grant = state.ledger.find((r) => r.reason === 'grant');
    assert.deepEqual([grant.delta, grant.actor, state.balance], [100, 'founder', 100]);
    assert.ok(Math.abs(new Date(grant.expires_at).getTime() - (t0 + 90 * 86400000)) < 120000, `${tag}: the credits end 90 days from the grant`);
    // A custom amount and end too.
    await desk.locator('[data-grant-amount]').fill('5'); await desk.locator('[data-grant-days]').fill('30');
    await desk.locator('[data-grant-custom]').click();
    await desk.locator('[data-grant-note]', { hasText: 'Granted 5 credits to Sarah Chen, ending in 30 days.' }).waitFor({ timeout: 30000 });
    assert.equal((await fake('/__fake/verification')).balance, 105);
    // The realtor asks; the office's queue holds it.
    await open(page, '/dashboard');
    assert.deepEqual([(await ask(page, 'J1')).body.state], ['requested']);
    await open(desk, '/admin/checks'); await desk.locator('[data-check-row]').waitFor({ timeout: 60000 });
    assert.match(flat(await desk.locator('.ad-h1').innerText()), /^1 open\.$/);
    const row = flat(await desk.locator('[data-check-row]').first().innerText());
    assert.match(row, /^Applicant A1A1 Sarah Chen, 210 Carlaw Ave, Unit 4 Requested\. Waited (1 minute|\d+ minutes)\. Open$/, `${tag}: the queue's row, with how long it has waited (${row})`);
    assert.deepEqual(await lines(desk), [], `${tag}: the queue, the grant and the pilot at 1440`);
    await shot(desk, `queue-${tag}`);

    // ── 2. The request's screen, to Done ──
    walkStep(`${tag}: the calls`);
    await desk.locator('[data-check-open]').first().click();
    await desk.locator('[data-check-screen]').waitFor({ timeout: 60000 });
    const employer = desk.locator('[data-check-party="employer"]'); const landlord = desk.locator('[data-check-party="landlord"]');
    assert.equal(flat(await employer.locator('[data-check-contact]').innerText()), 'Employer A1A1, Analyst', `${tag}: the employer the tenant named`);
    assert.match(flat(await landlord.locator('[data-check-contact]').innerText()), /^A\. Owner/, `${tag}: and the previous landlord`);
    const script = flat(await employer.innerText());
    for (const q of ['Does this person work with you now?', 'When did they start?', 'What is their role title?', 'Is the role full time or part time?']) assert.ok(script.includes(q), `${tag}: the employer's script asks: ${q}`);
    assert.ok(script.includes('I will not ask anything about pay.'));
    const lscript = flat(await landlord.innerText());
    for (const q of ['When did they start renting from you?', 'Was the rent paid on time?', 'Did they give proper notice?', 'Would you rent to them again?', 'Is there any open dispute you want to mention?']) assert.ok(lscript.includes(q), `${tag}: the landlord's script asks: ${q}`);
    const whole = flat(await desk.locator('[data-check-screen]').innerText());
    assert.doesNotMatch(whole, /\$|92,?000|income|salary|record(ing)?\b/i, `${tag}: no income amount and no recording anywhere on the screen`);
    assert.equal(await desk.locator('[data-check-screen] audio, [data-check-screen] video, [data-check-screen] input[type="file"]').count(), 0, `${tag}: nothing records a call`);
    assert.deepEqual(await lines(desk), [], `${tag}: the request's screen at 1440`);
    // The numbers and where each came from.
    await employer.locator('[data-check-phone]').fill('416 555 0100');
    await employer.locator('[data-check-source]').selectOption('independent');
    await employer.locator('[data-check-save-phone]').click();
    await desk.locator('[data-check-screen="in_progress"]').waitFor({ timeout: 30000 });
    // A read of the screen that lands while the founder types takes nothing typed. In the gate of
    // 2026-12-13 the read after the landlord's number answered inside the key that typed the note:
    // the screen was drawn again before that key was read, the note came back empty, and the note
    // with an amount was saved without it. The read is held here in the page and let go from inside
    // that key, so it lands there every time.
    await desk.evaluate(() => {
      const real = window.fetch; let go = null;
      window.__heldRead = 'waiting';
      window.fetch = async (input, init) => {
        const url = String(input && input.url ? input.url : input);
        if (window.__heldRead !== 'waiting' || !/\/api\/verification\/office\?view=check&/.test(url)) return real(input, init);
        window.__heldRead = 'reading';
        const r = await real(input, init); const body = await r.json();
        await new Promise((resolve) => { go = resolve; window.__heldRead = 'held'; });
        window.fetch = real;
        return { ok: r.ok, status: r.status, json: async () => body };
      };
      document.addEventListener('input', (e) => { if (go && e.target.matches('[data-check-party="employer"] [data-check-note]')) { const now = go; go = null; window.__heldRead = 'let go inside the key'; now(); } }, { capture: true });
    });
    await landlord.locator('[data-check-phone]').fill('416 555 0188');
    await landlord.locator('[data-check-source]').selectOption('applicant');
    await landlord.locator('[data-check-save-phone]').click();
    await desk.waitForFunction(() => document.querySelector('[data-check-party="landlord"] [data-check-source]').value === 'applicant' && !document.querySelector('[data-check-save-phone][disabled]'));
    await desk.waitForFunction(() => window.__heldRead === 'held', null, { timeout: 30000 });
    // The attempts: when and how each ended, with a short note; an amount in a note is refused.
    const log = async (party, outcome, note) => { await party.locator('[data-check-outcome]').selectOption(outcome); await party.locator('[data-check-note]').fill(note || ''); await party.locator('[data-check-log]').click(); };
    await log(employer, 'reached', 'Said the pay is $85,000');
    await desk.getByRole('alert').filter({ hasText: 'An amount of money is never recorded.' }).waitFor({ timeout: 30000 });
    assert.equal((await fake('/__fake/verification')).attempts.length, 0, `${tag}: nothing with an amount is kept`);
    assert.equal(await desk.evaluate(() => window.__heldRead), 'let go inside the key', `${tag}: the read landed inside the key that typed the note`);
    assert.equal(await employer.locator('[data-check-note]').inputValue(), 'Said the pay is $85,000', `${tag}: and the note is still as typed`);
    assert.equal(await employer.locator('[data-check-outcome]').inputValue(), 'reached', `${tag}: with how the call ended`);
    await desk.waitForFunction(() => document.querySelector('[data-check-party="landlord"] [data-check-phone]').value === '416 555 0188', null, { timeout: 30000 });
    await log(employer, 'voicemail', 'Left a message');
    await employer.locator('[data-check-attempts] li').first().waitFor({ timeout: 30000 });
    await log(employer, 'reached', 'HR confirmed');
    await desk.waitForFunction(() => document.querySelectorAll('[data-check-party="employer"] [data-check-attempts] li').length === 2);
    await log(landlord, 'reached', '');
    await landlord.locator('[data-check-attempts] li').first().waitFor({ timeout: 30000 });
    assert.match(flat(await employer.locator('[data-check-attempts]').innerText()), /: Voicemail\. Left a message .*: Reached\. HR confirmed$/, `${tag}: the attempts log, time and outcome`);
    // The answers.
    const answer = async (key, value, select) => { const el = desk.locator(`[data-check-answer="${key}"]`); if (select) await el.selectOption(value); else await el.fill(value); };
    await answer('works_there_now', 'yes', true); await answer('start_date', 'March 2023'); await answer('role_title', 'Analyst'); await answer('hours', 'full_time', true);
    await employer.locator('[data-check-save-answers]').click();
    await desk.waitForFunction(() => !document.querySelector('[data-check-save-answers][disabled]'));
    await answer('rented_from', '2021'); await answer('rented_to', '2024'); await answer('paid_on_time', 'yes', true); await answer('proper_notice', 'yes', true); await answer('rent_again', 'yes', true); await answer('open_dispute', 'None');
    await landlord.locator('[data-check-save-answers]').click();
    await desk.waitForFunction(() => !document.querySelector('[data-check-save-answers][disabled]'));
    assert.equal((await fake('/__fake/verification')).answers.length, 10, `${tag}: each answer recorded`);
    // Done, behind its own confirm.
    const mailBefore = (await mailTo('sarah@example.com')).length;
    await desk.locator('[data-check-done]').click();
    await desk.locator('[data-check-finish-confirm]').waitFor({ timeout: 30000 });
    assert.equal((await fake('/__fake/verification')).checks[0].status, 'in_progress', `${tag}: nothing is finished until the confirm`);
    await desk.locator('[data-check-finish-confirm]').click();
    await desk.locator('[data-check-screen="done"]').waitFor({ timeout: 30000 });
    assert.match(flat(await desk.locator('[data-check-state]').innerText()), /^Done\. Finished /);
    assert.equal(await desk.locator('[data-check-finish], [data-check-log], [data-check-save-answers], [data-check-save-phone]').count(), 0, `${tag}: a finished check offers nothing to change`);
    assert.equal(await desk.locator('[data-check-answer="hours"]').isDisabled(), true);
    await desk.locator('[data-check-back]').click();
    await desk.locator('[data-checks-pilot]').waitFor({ timeout: 60000 });
    // The tab reads the queue again on the way back: wait for that answer, then read it.
    await desk.locator('.ad-h1', { hasText: '0 open.' }).waitFor({ timeout: 30000 });
    await desk.waitForFunction(() => /105\s+1\s+1\s+0/.test((document.querySelector('[data-pilot-row]') || {}).innerText || ''), null, { timeout: 30000 });
    assert.match(flat(await desk.locator('.ad-h1').innerText()), /^0 open\.$/, `${tag}: the queue is empty again`);
    assert.match(flat(await desk.locator('[data-pilot-row]').innerText()), /^Sarah Chen 105 1 1 0 (Under a minute|\d+ minutes?) /, `${tag}: the pilot's numbers: granted, used, done, could not complete, the average`);
    assert.match(flat(await desk.locator('[data-pilot-totals]').innerText()), /^All realtors 105 1 1 0 /);
    state = await fake('/__fake/verification');
    assert.deepEqual([state.checks[0].status, state.balance], ['done', 104], `${tag}: done keeps its credit`);

    // ── 3. The realtor: the notice, the email, every answer, the sources, the attempts ──
    walkStep(`${tag}: the realtor's result`);
    const mail = (await mailTo('sarah@example.com')).slice(mailBefore);
    assert.deepEqual(mail.map((m) => m.subject), ['Rentletter check done: Applicant A1A1'], `${tag}: one email to the realtor`);
    await applicant(page, 'J1');
    const result = page.locator('[data-rentletter-result]'); await result.waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-rentletter-status]').innerText()), 'Done');
    const told = flat(await result.innerText());
    assert.match(told, /^CONFIRMED BY RENTLETTER/i);
    for (const piece of ['Works there now Yes', 'Start date March 2023', 'Role Analyst', 'Full time or part time Full time', 'Rented from 2021', 'Rented until 2024', 'Rent paid on time Yes', 'Proper notice given Yes', 'Would rent to them again Yes', 'Open dispute None']) assert.ok(told.toLowerCase().includes(piece.toLowerCase()), `${tag}: the realtor sees: ${piece}`);
    assert.deepEqual((await page.locator('[data-rentletter-source]').allInnerTexts()).map(flat), ['Found independently', 'From the applicant'], `${tag}: the source of each number`);
    assert.deepEqual((await page.locator('[data-rentletter-attempts]').allInnerTexts()).map(flat), ['2 calls: voicemail, then reached', '1 call: reached'], `${tag}: the attempts in summary`);
    assert.doesNotMatch(told, /416 555|Left a message|HR confirmed|verif|\$/i, `${tag}: no number, no founder's note, never verified`);
    // Apart from the realtor's own confirmation: the ink surface, no mark, no red.
    const mine = await drawn(result);
    assert.deepEqual([mine.background, mine.marks], [INK, 0], `${tag}: the result is the ink block with no tick or icon`);
    assert.doesNotMatch(await result.evaluate((el) => [...el.querySelectorAll('*')].map((x) => `${getComputedStyle(x).color} ${getComputedStyle(x).backgroundColor}`).join(' ')), RED, `${tag}: and no red`);
    const order = await page.evaluate(() => { const top = (s) => document.querySelector(s).getBoundingClientRect().top; return top('#checklist-J1') < top('[data-rentletter-result]'); });
    assert.equal(order, true, `${tag}: under the checklist, never inside it`);
    assert.equal(await page.locator('#checklist-J1 [data-rentletter-result], #checklist-J1 [data-rentletter-check]').count(), 0);
    // Inside the card's Verification section, in the first place, over Document matching; the
    // section's own heading is not put on the result, which stays headed Confirmed by Rentletter.
    const placed = await page.evaluate(() => { const s = document.querySelector('#applicant-J1-body [data-verification]'); const r = s && s.querySelector('[data-rentletter-result]'); const top = (el) => el.getBoundingClientRect().top; const items = s ? [...s.querySelectorAll('[data-verification-item]')].filter((el) => el.getBoundingClientRect().height > 0).sort((x, y) => top(x) - top(y)).map((el) => el.getAttribute('data-verification-item')) : []; return { inSection: !!r, heading: s ? s.querySelector('[data-verification-heading]').textContent.trim() : '', first: items[0], matchingAfter: items.indexOf('matching') > items.indexOf('rentletter'), resultSaysVerification: r ? /\bVerification\b|\bverified\b/i.test(r.textContent) : null }; });
    assert.deepEqual(placed, { inSection: true, heading: 'Verification', first: 'rentletter', matchingAfter: true, resultSaysVerification: false }, `${tag}: the finished check is the first item of Verification`);
    assert.deepEqual(await lines(page, ['rentletter']), [], `${tag}: the result at 1440`);
    await shot(page, `result-${tag}`);
    // The bell: one more to do, and a line in History.
    await open(page, '/dashboard'); await page.locator('[data-listings-home]').waitFor({ timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    const notices = await page.evaluate(async () => (await (await fetch('/api/verification/notices')).json()).items);
    assert.deepEqual(notices.map((i) => [i.title, i.name, i.linkId]), [['Rentletter check done', 'Applicant A1A1', 'J1']], `${tag}: the bell's Next list has the finished check`);
    const events = await fake('/__fake/events?type=verification_done');
    assert.ok(events.length >= 1 && events.at(-1).payload.applicantName === 'Applicant A1A1', `${tag}: and History has its line`);

    // ── 4. The landlord's report ──
    walkStep(`${tag}: the landlord's report`);
    const sent = await page.evaluate(async () => { const r = await fetch('/api/listings/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) }); return (await r.json()); });
    assert.ok(sent.ok && sent.snapshot && sent.snapshot.token, `${tag}: the report was sent`);
    const pub = await context(1440, false); const report = await pub.newPage(); watch(report);
    await open(report, `/r/${sent.snapshot.token}`);
    const block = report.locator('[data-confirmed-by-rentletter]'); await block.waitFor({ timeout: 60000 });
    assert.equal(await block.count(), 1, `${tag}: once, on the one applicant with a finished check`);
    const facts = (await block.locator('[data-rentletter-fact]').allInnerTexts()).map(flat);
    assert.deepEqual(facts, ['Currently employed there, since March 2023, full time', 'Rented 2021 to 2024, paid on time, proper notice given, would rent to them again'], `${tag}: plain facts only`);
    const words = flat(await block.innerText());
    assert.match(words, /^CONFIRMED BY RENTLETTER/i, `${tag}: under the heading`);
    assert.doesNotMatch(words, /\$|\d{5,}|92,?000|income|salary|Analyst|pay stub|employment letter|document|verif/i, `${tag}: no income amount, no kind of income, no document, never verified`);
    const theirs = await drawn(block);
    assert.deepEqual([theirs.background, theirs.marks], [INK, 0], `${tag}: the ink block, with no tick or icon`);
    assert.doesNotMatch(await block.evaluate((el) => [el, ...el.querySelectorAll('*')].map((x) => `${getComputedStyle(x).color} ${getComputedStyle(x).backgroundColor}`).join(' ')), RED, `${tag}: and no red`);
    // The realtor's own lines, for comparison: bold ink text above the numbers, and red ticks on the rules.
    const place = await report.evaluate(() => {
      const card = document.querySelector('[data-confirmed-by-rentletter]').parentElement;
      const top = (el) => el.getBoundingClientRect().top;
      const own = [...card.querySelectorAll('div')].find((d) => /^Confirmed by Sarah Chen/.test(d.textContent.trim()) && !d.querySelector('div'));
      const rules = card.querySelector('[aria-label="Against the criteria"]');
      const meaning = card.querySelector('[data-verified-meaning]');
      const ours = card.querySelector('[data-confirmed-by-rentletter]');
      return { own: own ? { top: top(own), background: getComputedStyle(own).backgroundColor, weight: getComputedStyle(own).fontWeight } : null, numbers: top(card.querySelector('.rl-nums')), rules: top(rules), ticks: rules.querySelectorAll('svg').length, meaning: meaning ? top(meaning) : null, ours: top(ours), answer: top(card.querySelector('.rl-ctrl-row')) };
    });
    assert.ok(place.own && place.own.top < place.numbers && place.numbers < place.rules && place.rules < place.ours && place.ours < place.answer, `${tag}: the realtor's confirmed line is above the numbers; ours is a block of its own under the rules (${JSON.stringify(place)})`);
    assert.ok(place.meaning != null && place.meaning < place.numbers, `${tag}: and nowhere near what verified means`);
    assert.notEqual(place.own.background, INK); assert.ok(place.ticks >= 1, `${tag}: the red tick stays on the realtor's rules`);
    assert.deepEqual(await lines(report), [], `${tag}: the report at 1440`);
    await shot(report, `report-${tag}`);
    // The whole page says nothing of the check's that is an amount: the only dollar figures are the listing's rent and the stated income the report already carried.
    const withBlock = flat(await report.locator('body').innerText());
    assert.equal(withBlock.split('Confirmed by Rentletter').length + withBlock.split('CONFIRMED BY RENTLETTER').length - 2, 1);

    // ── 5. Could not complete: one plain line, and the credit back ──
    walkStep(`${tag}: could not complete`);
    await fake('/__fake/verification?consent=J2');
    const second = await ask(page, 'J2');
    assert.deepEqual([second.body.state, second.body.balance], ['requested', 103]);
    await open(desk, `/admin/checks?id=${second.body.checkId}`); await desk.locator('[data-check-screen="requested"]').waitFor({ timeout: 60000 });
    await desk.locator('[data-check-incomplete]').click();
    const confirm = desk.locator('[data-check-finish-confirm]'); await confirm.waitFor({ timeout: 30000 });
    assert.equal(await confirm.isDisabled(), true, `${tag}: could not complete needs its one line`);
    assert.equal(flat(await confirm.innerText()), 'Return the credit');
    assert.deepEqual(await lines(desk, ['ad-sheet']), [], `${tag}: the finish sheet at 1440`);
    await desk.locator('[data-check-reason]').fill('Neither number answered after three calls on three days');
    const before2 = (await mailTo('sarah@example.com')).length;
    await confirm.click();
    await desk.locator('[data-check-screen="could_not_complete"]').waitFor({ timeout: 30000 });
    state = await fake('/__fake/verification');
    assert.equal(state.balance, 104, `${tag}: the credit came back by itself`);
    assert.deepEqual(state.ledger.filter((r) => r.reason === 'refund').map((r) => [r.check_id, r.delta]), [[second.body.checkId, 1]]);
    const why = (await mailTo('sarah@example.com')).slice(before2);
    assert.deepEqual(why.map((m) => m.subject), ['Rentletter check could not complete: Applicant B2B2']);
    assert.match(why[0].text, /Neither number answered after three calls on three days\.\n\nYour credit was returned\./);
    await applicant(page, 'J2');
    await page.locator('[data-rentletter-check="could_not_complete"]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-rentletter-status]').innerText()).startsWith('Could not complete'), true);
    assert.equal(flat(await page.locator('[data-rentletter-line]').innerText()), 'Could not complete: Neither number answered after three calls on three days. Your credit was returned.', `${tag}: the realtor is told why in one plain line`);
    assert.equal(await page.locator('[data-rentletter-request]').isDisabled(), false, `${tag}: and may ask again`);
    assert.deepEqual(await lines(page, ['rentletter']), [], `${tag}: could not complete at 1440`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    noSupabaseLeft(pub, `${tag} landlord`); noSupabaseLeft(office, `${tag} office`); noSupabaseLeft(realtor, `${tag} realtor`);
    await pub.close(); await office.close(); await realtor.close();

    // ── 6. The words at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const a = await context(w, true); const d = await a.newPage();
      await open(d, '/admin/checks'); await d.locator('[data-checks-pilot]').waitFor({ timeout: 60000 });
      assert.deepEqual(await lines(d), [], `${tag} ${w}: the Checks tab`);
      await open(d, `/admin/checks?id=${state.checks[0].id}`); await d.locator('[data-check-screen]').waitFor({ timeout: 60000 });
      assert.deepEqual(await lines(d), [], `${tag} ${w}: a request's screen`);
      noSupabaseLeft(a, `${tag} ${w} office`); await a.close();
      const b = await context(w, false); const p = await b.newPage();
      await applicant(p, 'J1'); await p.locator('[data-rentletter-result]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['rentletter']), [], `${tag} ${w}: the realtor's result`);
      await applicant(p, 'J2'); await p.locator('[data-rentletter-line]').waitFor({ timeout: 30000 });
      assert.deepEqual(await lines(p, ['rentletter']), [], `${tag} ${w}: could not complete`);
      await open(p, `/r/${sent.snapshot.token}`); await p.locator('[data-confirmed-by-rentletter]').waitFor({ timeout: 60000 });
      assert.deepEqual(await lines(p), [], `${tag} ${w}: the landlord's report`);
      await shot(p, `report-${tag}-${w}`);
      noSupabaseLeft(b, `${tag} ${w} realtor`); await b.close();
    }
  } finally { await browser.close(); }
}

test('the founder works a Rentletter check to done, the realtor reads it, and the landlord\'s report says Confirmed by Rentletter with no income, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
