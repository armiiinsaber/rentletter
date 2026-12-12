// An edited credit report and Ask for a fresh download, walked in WebKit and in Chrome on the
// real upload page and listing page over the fake stack in production
// (components/documentCheck/EditCheck.js, pages/api/documents/ask-fresh.js). The reports are
// synthetic (tests/fixtures/creditReports/build.mjs): one saved again after it was made, then a
// clean one.
//   1. the tenant uploads the edited report; the realtor sees "Looks edited, ask for a fresh
//      download" with the reason in plain words, and Ask for a fresh download, a real button
//   2. the button opens a confirm sheet; opening and cancelling send nothing; the sheet's own
//      button sends the tenant one plain email with a new upload link, and a second ask inside
//      24 hours sends nothing and says so
//   3. the tenant opens the link in the email and uploads a clean report; it is checked again,
//      and the realtor sees both results, the first above the second, with nothing left to ask
//   4. the words at 320, 390, 1440 and 1920, the sheet's too: no line breaks to one word or a few
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { walkTools, flat, HOT } from '../helpers/editCheckWalk.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3215; const BASE = process.env.EDIT_FRESH_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.EDIT_FRESH_BASE) return;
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
  if (!process.env.EDIT_FRESH_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = walkTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
// The page whole, and what this work drew on it by itself: the block, and the sheet when it is open.
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  for (const [part, sel] of [['block', '[data-edit-check]'], ['sheet', '[data-edit-sheet]']]) if (await page.locator(sel).count()) await page.locator(sel).first().screenshot({ path: `${SHOTS}/${name}-${part}.png` });
};
// Each engine has its own applicant: what the server holds for one is never the other's.
const WHO = { wk: { link: 'J4', name: 'Applicant D4D4' }, cr: { link: 'J2', name: 'Applicant B2B2' } };

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  const { link, name } = WHO[tag];
  try {
    const phone = await T.context(browser, 390, { phone: true, height: 844 }); const tenant = await phone.newPage();
    const ctx = await T.context(browser, 1440); const page = await ctx.newPage();
    const errors = []; for (const p of [tenant, page]) p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    assert.equal((await T.fake('/__fake/checks?on=1')).on, true);
    const { email } = await T.fake(`/__fake/app?link=${link}`); // the address the tenant applied with

    // ── 1. An edited report, and what the realtor sees ──
    walkStep(`${tag}: an edited report`);
    await T.upload(tenant, link, await T.report('resaved', `credit (${name}).pdf`));
    await T.applicant(page, link);
    let seen = await T.block(page, link);
    assert.equal(seen.eyebrow, 'Checked for edits'); assert.equal(seen.result, 'looks_edited');
    assert.deepEqual(seen.results, ['Looks edited, ask for a fresh download']);
    assert.deepEqual(seen.reasons, ['Saved again after it was made'], `${tag}: the reason in plain words`);
    assert.equal(seen.ask, 1);
    const ask = page.locator('[data-edit-ask]');
    assert.deepEqual(await T.look(ask), { tag: 'BUTTON', line: 'none', h: true, surface: true }, `${tag}: Ask for a fresh download is a real button`);
    assert.equal(flat(await ask.innerText()), 'Ask for a fresh download');
    assert.equal(await ask.getAttribute('data-trent'), 'listing.askFresh', `${tag}: the id Trent never presses`);
    await T.plainBlock(page, link);
    assert.doesNotMatch(flat(await seen.el.innerText()), /\b(fake|fraud|forged|verified|AI)\b/i);
    assert.deepEqual(await T.lines(page), [], `${tag}: the lines at 1440`);
    await shot(page, `edited-${tag}-1440`);
    // The same at the other widths, and the sheet at the phone widths, before anything is sent.
    for (const w of [320, 390, 1920]) {
      const c = await T.context(browser, w); const p = await c.newPage();
      await T.applicant(p, link); await p.locator('[data-edit-ask]').waitFor({ timeout: 30000 });
      assert.deepEqual(await T.lines(p), [], `${tag} ${w}: an edited report`);
      if (w < 1024) { await p.locator('[data-edit-ask]').click(); await p.locator('[data-edit-sheet]').waitFor({ timeout: 30000 }); await T.settle(p); assert.deepEqual(await T.lines(p), [], `${tag} ${w}: the confirm sheet`); await shot(p, `sheet-${tag}-${w}`); }
      await c.close();
    }

    // ── 2. The confirm sheet, one email, and once in 24 hours ──
    walkStep(`${tag}: ask for a fresh download`);
    const before = (await T.mailTo(email)).length;
    await ask.click();
    const sheet = page.locator('[data-edit-sheet]'); await sheet.waitFor({ timeout: 30000 });
    const words = flat(await sheet.innerText());
    assert.match(words, /^Ask Applicant for a fresh download\?/);
    assert.match(words, /Applicant gets one email asking for a new copy of the credit report, downloaded straight from the bureau and uploaded as it comes\./);
    assert.match(words, /The email says what to do\. It says nothing about the last file\./);
    assert.deepEqual(await T.lines(page), [], `${tag}: the sheet's lines at 1440`);
    assert.equal((await T.mailTo(email)).length, before, `${tag}: opening the sheet sends nothing`);
    await sheet.getByRole('button', { name: 'Cancel', exact: true }).click();
    await sheet.waitFor({ state: 'detached', timeout: 30000 });
    assert.equal((await T.mailTo(email)).length, before, `${tag}: cancelling sends nothing`);
    await ask.click(); await sheet.waitFor({ timeout: 30000 });
    const confirm = page.locator('[data-edit-confirm]');
    assert.equal(flat(await confirm.innerText()), 'Send the email');
    assert.equal(await confirm.getAttribute('data-trent'), 'listing.confirmFresh');
    await confirm.click();
    await page.locator('[data-edit-asked]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-edit-asked]').innerText()), 'Asked. Applicant got one email with a link to upload a new report.');
    const mail = (await T.mailTo(email)).slice(before);
    assert.equal(mail.length, 1, `${tag}: one email to the tenant`);
    assert.equal(mail[0].subject, 'Sarah Chen asked for a new copy of your credit report');
    assert.match(mail[0].text, /download your report from their site/);
    assert.doesNotMatch(`${mail[0].subject} ${mail[0].text}`, /edited|looks|tamper|suspic|problem|wrong|\b(fake|fraud|forged|verified|AI)\b/i, `${tag}: plain, with no blame`);
    const path = new URL(mail[0].text.match(/https:\/\/\S+\/upload\/[a-f0-9]{32}/)[0]).pathname;
    assert.equal(await page.evaluate((t) => document.documentElement.innerHTML.includes(t), path.split('/').pop()), false, `${tag}: the tenant's link is nowhere on the realtor's page`);
    await ask.click(); await sheet.waitFor({ timeout: 30000 }); await confirm.click();
    await page.locator('[data-edit-error]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-edit-error]').innerText()), 'You asked in the last 24 hours. You can ask again tomorrow.');
    assert.equal((await T.mailTo(email)).length, before + 1, `${tag}: a second ask inside 24 hours sends nothing`);
    assert.deepEqual(await T.lines(page), [], `${tag}: the lines with the answer under the button`);

    // ── 3. The tenant uploads again from the email, and the realtor sees both ──
    walkStep(`${tag}: the tenant uploads again`);
    await T.upload(tenant, link, await T.report('clean', `credit new (${name}).pdf`), { at: path });
    const rows = (await T.fake('/__fake/checks')).rows.filter((r) => r.link_id === link);
    assert.deepEqual(rows.map((r) => r.result), ['looks_edited', 'no_signs'], `${tag}: the new upload was checked again`);
    assert.notEqual(rows[0].document_id, rows[1].document_id);
    await T.applicant(page, link);
    await page.locator(`#edit-check-${link}[data-edit-count="2"]`).waitFor({ timeout: 30000 });
    seen = await T.block(page, link);
    assert.deepEqual(seen.results, ['Looks edited, ask for a fresh download', 'No signs of editing found'], `${tag}: both results, the first above the second`);
    assert.equal(seen.result, 'no_signs'); assert.equal(seen.ask, 0, `${tag}: nothing left to ask for`);
    const order = await page.evaluate(() => [...document.querySelectorAll('[data-edit-result]')].map((el) => Math.round(el.getBoundingClientRect().top)));
    assert.ok(order[0] < order[1], `${tag}: in the order they were uploaded`);
    assert.deepEqual(await T.lines(page), [], `${tag}: two results, the lines at 1440`);
    await shot(page, `both-${tag}-1440`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await ctx.close(); await phone.close();

    // ── 4. Both results at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const c = await T.context(browser, w); const p = await c.newPage();
      await T.applicant(p, link); await p.locator(`#edit-check-${link}[data-edit-count="2"]`).waitFor({ timeout: 30000 });
      assert.deepEqual(await T.lines(p), [], `${tag} ${w}: two results`);
      await shot(p, `both-${tag}-${w}`);
      await c.close();
    }
  } finally { await browser.close(); }
}

test('an edited credit report: Looks edited, Ask for a fresh download behind its confirm, one email, the tenant uploads again and both results show, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
