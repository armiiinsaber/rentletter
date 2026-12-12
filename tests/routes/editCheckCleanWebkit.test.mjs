// A clean credit report, walked in WebKit and in Chrome on the real upload page and listing page
// over the fake stack in production (components/documentCheck/EditCheck.js, lib/documentCheck,
// pages/api/documents/checks.js). The report is synthetic (tests/fixtures/creditReports/build.mjs).
//   0. before db/037-document-checks.sql has run the tenant's upload works as it did, nothing of
//      the feature shows on the applicant and nothing breaks
//   1. after it, the tenant uploads a clean report and the realtor sees Checked for edits, "No
//      signs of editing found", with its reasons; a note stands apart and changes nothing; there
//      is no Ask for a fresh download; the block is its own, on paper, with no tick and no red,
//      under the Rentletter check's place and never inside the checklist
//   2. nothing of it is on the landlord's report
//   3. the words at 320, 390, 1440 and 1920: no line breaks to one word or a few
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
const PORT = 3214; const BASE = process.env.EDIT_CLEAN_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.EDIT_CLEAN_BASE) return;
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
  if (!process.env.EDIT_CLEAN_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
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

    // ── 0. Before db/037 has run ──
    walkStep(`${tag}: before db/037`);
    assert.equal((await T.fake('/__fake/checks?on=0')).on, false);
    await T.upload(tenant, link, await T.report('clean', `credit (${name}).pdf`));
    await T.applicant(page, link);
    assert.match(flat(await page.locator(`#checklist-${link} [data-credit-row="shared"]`).innerText()), /^credit shared by applicant/, `${tag}: the report is shared as before`);
    assert.equal(await page.locator('[data-edit-check]').count(), 0, `${tag}: no Checked for edits before db/037`);
    assert.equal(await page.getByText('Checked for edits').count(), 0);
    assert.deepEqual(await page.evaluate(async (l) => { const r = await fetch(`/api/documents/checks?linkId=${l}`); return [r.status, await r.json()]; }, link), [200, { ready: false, checks: [] }], `${tag}: the route says there is nothing`);
    assert.deepEqual(await page.evaluate(async (l) => { const r = await fetch('/api/documents/ask-fresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: l }) }); return [r.status, (await r.json()).code]; }, link), [503, 'migration_missing']);
    assert.deepEqual(errors, [], `${tag}: nothing broke before db/037`);

    // ── 1. A clean report, and what the realtor sees ──
    walkStep(`${tag}: a clean report`);
    assert.equal((await T.fake('/__fake/checks?on=1')).on, true);
    await T.upload(tenant, link, await T.report('clean', `credit (${name}).pdf`));
    const rows = (await T.fake('/__fake/checks')).rows.filter((r) => r.link_id === link);
    assert.equal(rows.length, 1, `${tag}: one check for the one upload`);
    assert.deepEqual([rows[0].result, rows[0].reasons], ['no_signs', ['made_once', 'one_set_of_fonts', 'nothing_over_text']]);
    assert.deepEqual(Object.keys(rows[0]).sort(), ['age_days', 'application_id', 'check_version', 'checked_at', 'created_at', 'document_id', 'id', 'link_id', 'mismatch', 'profile_id', 'reasons', 'result'], `${tag}: the row holds the answer and nothing of the file`);
    await T.applicant(page, link);
    const seen = await T.block(page, link);
    assert.equal(seen.eyebrow, 'Checked for edits'); assert.equal(seen.result, 'no_signs'); assert.equal(seen.count, 1);
    assert.deepEqual(seen.results, ['No signs of editing found']);
    assert.deepEqual(seen.reasons, ['Made once and not saved again', 'The numbers share the fonts of the page', 'Nothing is drawn over the text']);
    assert.deepEqual(seen.notes, ['Address differs from the application'], `${tag}: a note stands apart, and the result is still no signs`);
    assert.equal(seen.ask, 0, `${tag}: nothing to ask for`);
    assert.match(flat(await seen.el.locator('[data-edit-when]').innerText()), /^Uploaded [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/);
    const said = flat(await seen.el.innerText());
    assert.doesNotMatch(said, /\b(fake|fraud|forged|verified|AI)\b/i, `${tag}: none of the banned words`);
    await T.plainBlock(page, link);
    // Its own place: under the checklist, never inside it, and not inside a verified label's block.
    const place = await page.evaluate((l) => { const b = document.getElementById(`edit-check-${l}`); const c = document.getElementById(`checklist-${l}`); return { below: b.getBoundingClientRect().top >= c.getBoundingClientRect().bottom - 1, inside: c.contains(b), inResult: !!b.closest('[data-rentletter-result], [data-rentletter-check], [data-verified]') }; }, link);
    assert.deepEqual(place, { below: true, inside: false, inResult: false }, `${tag}: its own place under the checklist`);
    assert.deepEqual(await T.lines(page), [], `${tag}: the lines at 1440`);
    await shot(page, `clean-${tag}-1440`);

    // ── 2. Nothing of it on the landlord's report ──
    walkStep(`${tag}: the landlord's report`);
    const sent = await page.evaluate(async () => { const r = await fetch('/api/listings/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) }); return { status: r.status, body: await r.json().catch(() => null) }; });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.doesNotMatch(JSON.stringify(sent.body), /no_signs|made_once|Checked for edits|No signs of editing/, `${tag}: the snapshot carries nothing of the check`);
    await T.open(page, `/r/${sent.body.snapshot.token}`);
    await page.locator('[data-credit-row]').first().waitFor({ timeout: 60000 });
    const report = flat(await page.locator('body').innerText());
    assert.doesNotMatch(report, /Checked for edits|No signs of editing|Looks edited|Couldn't check|Made once|fresh download/i, `${tag}: the landlord's page says nothing of it`);
    assert.equal(await page.locator('[data-edit-check], [data-edit-result]').count(), 0);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await ctx.close(); await phone.close();

    // ── 3. The words at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const c = await T.context(browser, w); const p = await c.newPage();
      await T.applicant(p, link); await p.locator(`#edit-check-${link}`).waitFor({ timeout: 30000 });
      assert.deepEqual(await T.lines(p), [], `${tag} ${w}: a clean report`);
      await shot(p, `clean-${tag}-${w}`);
      await c.close();
    }
  } finally { await browser.close(); }
}

test('a clean credit report: nothing before db/037, then Checked for edits says No signs of editing found, for the realtor only, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
