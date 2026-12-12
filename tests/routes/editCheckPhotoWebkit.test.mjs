// A photo of a credit report, walked in WebKit and in Chrome on the real upload page and listing
// page over the fake stack in production (components/documentCheck/EditCheck.js, lib/documentCheck).
// The picture is synthetic (tests/fixtures/creditReports/build.mjs): grey, with nothing on it.
//   1. the tenant uploads a photo as their credit report; the realtor sees "Couldn't check this
//      file" with the reason in plain words, and nothing to ask for
//   2. a PDF whose page is only a picture says the same, with its own reason, beside the first
//   3. a photo of a report 45 days old carries the note "Report is 45 days old" beside the
//      result, and for that the realtor may ask for a fresh download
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
import { walkTools, flat, HOT } from '../helpers/editCheckWalk.mjs';
import { png } from '../fixtures/creditReports/build.mjs';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3216; const BASE = process.env.EDIT_PHOTO_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.EDIT_PHOTO_BASE) return;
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
  if (!process.env.EDIT_PHOTO_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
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

const photo = (name) => ({ name, mimeType: 'image/png', buffer: png(320, 420) });

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  const { link, name } = WHO[tag];
  try {
    const phone = await T.context(browser, 390, { phone: true, height: 844 }); const tenant = await phone.newPage();
    const ctx = await T.context(browser, 1440); const page = await ctx.newPage();
    const errors = []; for (const p of [tenant, page]) p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    assert.equal((await T.fake('/__fake/checks?on=1')).on, true);

    // ── 1. A photo ──
    walkStep(`${tag}: a photo`);
    await T.upload(tenant, link, photo(`credit (${name}).png`));
    await T.applicant(page, link);
    let seen = await T.block(page, link);
    assert.equal(seen.eyebrow, 'Checked for edits'); assert.equal(seen.result, 'could_not_check');
    assert.deepEqual(seen.results, ["Couldn't check this file"]);
    assert.deepEqual(seen.reasons, ['This is a photo or a scan, not the file the bureau made']);
    assert.equal(seen.ask, 0, `${tag}: a file that could not be checked is not a reason to ask`);
    await T.plainBlock(page, link);
    assert.doesNotMatch(flat(await seen.el.innerText()), /\b(fake|fraud|forged|verified|AI)\b|looks edited/i, `${tag}: never called edited`);
    assert.deepEqual(await T.lines(page), [], `${tag}: the lines at 1440`);
    await shot(page, `photo-${tag}-1440`);

    // ── 2. A PDF that is only a picture ──
    walkStep(`${tag}: a page that is only a picture`);
    await T.upload(tenant, link, await T.report('image', `credit scan (${name}).pdf`));
    await T.applicant(page, link);
    await page.locator(`#edit-check-${link}[data-edit-count="2"]`).waitFor({ timeout: 30000 });
    seen = await T.block(page, link);
    assert.deepEqual(seen.results, ["Couldn't check this file", "Couldn't check this file"]);
    assert.deepEqual(seen.reasons, ['This is a photo or a scan, not the file the bureau made', 'A page is only a picture, with no text to read']);
    assert.equal(seen.ask, 0);

    // ── 3. A photo of a report 45 days old ──
    walkStep(`${tag}: a report 45 days old`);
    await T.upload(tenant, link, photo(`credit aged (${name}).png`));
    await T.applicant(page, link);
    await page.locator(`#edit-check-${link}[data-edit-count="3"]`).waitFor({ timeout: 30000 });
    seen = await T.block(page, link);
    assert.equal(seen.result, 'could_not_check', `${tag}: the age never makes a file look edited`);
    assert.ok(seen.notes.includes('Report is 45 days old'), `${tag}: the age is its own note (${seen.notes.join(' | ')})`);
    assert.equal(seen.ask, 1, `${tag}: a report past 30 days may be asked for again`);
    assert.deepEqual(await T.look(page.locator('[data-edit-ask]')), { tag: 'BUTTON', line: 'none', h: true, surface: true });
    const rows = (await T.fake('/__fake/checks')).rows.filter((r) => r.link_id === link);
    assert.deepEqual(rows.map((r) => [r.result, r.reasons.join(), r.age_days]), [['could_not_check', 'photo', 10], ['could_not_check', 'picture_page', 10], ['could_not_check', 'photo', 45]]);
    assert.deepEqual(await T.lines(page), [], `${tag}: three results, the lines at 1440`);
    await shot(page, `aged-${tag}-1440`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await ctx.close(); await phone.close();

    // ── 4. The words at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const c = await T.context(browser, w); const p = await c.newPage();
      await T.applicant(p, link); await p.locator(`#edit-check-${link}[data-edit-count="3"]`).waitFor({ timeout: 30000 });
      assert.deepEqual(await T.lines(p), [], `${tag} ${w}: a photo`);
      await shot(p, `photo-${tag}-${w}`);
      await c.close();
    }
  } finally { await browser.close(); }
}

test("a photo of a credit report: Couldn't check this file, never looks edited, and the age as its own note, in WebKit", { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
