// The sample listing, walked in WebKit and in Chrome over the fake stack in production
// (lib/onboarding/sample.js, components/onboarding/SampleTag.js, db/039-pilot-onboarding.sql):
//   0. before db/039 has run a new account has no sample, and nothing breaks
//   1. a new account's dashboard holds one sample listing, tagged Sample in its own spot, in a
//      style that is no status: dashed, square cornered, not red, not on ink
//   2. its page: the listing, each of its three applicants and its report are tagged; the
//      applicants are ranked strongest first; the strongest shows a clean edit check and a
//      finished sample Rentletter check, with no way to ask for one
//   3. it cannot send, share or spend: Send, Download PDF, Copy text, Get invite link and the
//      card's share button each say plainly that it is a sample, and the browser calls no route
//      that sends a report, makes an apply link or asks for a check
//   4. it is not in the founder's numbers: the office counts no listing and no application for
//      the realtor
//   5. Remove sample listing is a real button with a confirm step; removed, it is gone from the
//      dashboard and the database and does not come back
//   6. an existing account has none until the founder adds one for that realtor on the Checks tab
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
const PORT = 3219; const BASE = process.env.SAMPLE_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.SAMPLE_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, FAKE_AUTH: '1', ADMIN_PASSWORD: OFFICE_PASSWORD }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.SAMPLE_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = pilotTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
// How the tag is drawn.
const tagLook = (loc) => loc.evaluate((el) => {
  const c = getComputedStyle(el); const rgb = (v) => (v.match(/[\d.]+/g) || []).map(Number);
  const [r, g, b] = rgb(c.color); const [br, bg, bb] = rgb(c.borderTopColor);
  const red = (x, y, z) => x > 150 && y < 90 && z < 90;
  return { text: el.textContent, border: c.borderTopStyle, radius: parseFloat(c.borderTopLeftRadius), clear: c.backgroundColor === 'rgba(0, 0, 0, 0)' || c.backgroundColor === 'transparent', red: red(r, g, b) || red(br, bg, bb), icon: el.querySelectorAll('svg, img').length, inLink: !!el.closest('a, .lc-link, .lc-facts, .lc-status, .rl-pill, [data-rentletter-result]') };
});
const SENDING = /\/api\/(listings\/(send-report|report-pdf|report-text|invite|status)|verification\/(request|ask-consent)|documents\/ask-fresh|applicants\/request-documents|references\/request)/;

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const founder = await T.office();

    // ── 0. Before db/039 ──
    if (tag === 'wk') {
      walkStep(`${tag}: before the file`);
      await T.migrated({ pilot: false });
      const early = await T.realtor(browser, 390, { email: `early.${tag}@harbourhomes.ca`, name: 'Erin Early' });
      const ep = await early.ctx.newPage(); watch(ep);
      await T.open(ep, '/dashboard'); await ep.locator('[data-get-started]').waitFor({ timeout: 60000 });
      assert.equal(await ep.locator('[data-listing-card], [data-sample-tag], [data-sample-row], [data-tour-card], [data-screening]').count(), 0, `${tag}: before the file there is no sample, no tour and no question`);
      assert.equal((await T.rows('listings')).filter((l) => l.is_sample).length, 0);
      await early.ctx.close();
    }
    assert.equal(await T.migrated({ pilot: true }), true);

    // ── 1. A new account's dashboard ──
    walkStep(`${tag}: a new account starts with the sample`);
    const me = await T.realtor(browser, 390, { email: `sam.${tag}@harbourhomes.ca`, name: 'Sam Sample Owner' });
    const page = await me.ctx.newPage(); watch(page);
    const called = []; page.on('request', (r) => { if (SENDING.test(r.url())) called.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await T.open(page, '/dashboard');
    const card = page.locator('[data-listing-card][data-sample]'); await card.waitFor({ timeout: 60000 }); await T.settle(page);
    assert.equal(await page.locator('[data-listing-card]').count(), 1, `${tag}: one listing, the sample`);
    assert.equal(flat(await card.locator('.lc-link').innerText()), 'Sample listing');
    assert.match(flat(await card.locator('.lc-narrow').innerText()), /3 applicants$/);
    const look = await tagLook(card.locator('[data-sample-tag]'));
    assert.deepEqual(look, { text: 'Sample', border: 'dashed', radius: 4, clear: true, red: false, icon: 0, inLink: false }, `${tag}: the tag is a dashed, square cornered word, not red, with no icon, in a spot of its own`);
    const me0 = await T.profileOf(me.email);
    assert.equal(me0.sample_state, 'seeded');
    const sample = (await T.rows('listings')).find((l) => l.profile_id === me0.id && l.is_sample);
    assert.ok(sample && !sample.invite_token, `${tag}: the sample has no apply link`);
    const mineLinks = (await T.rows('listing_applicants')).filter((k) => k.listing_id === sample.id).map((k) => k.application_id);
    const apps = (await T.rows('applications')).filter((a) => mineLinks.includes(a.id));
    assert.ok(apps.length === 3 && apps.every((a) => a.is_sample === true) && apps.every((a) => a.email === null && a.owner_token === null), `${tag}: no sample applicant has an email address`);
    if (tag === 'wk') await shot(page, 'sample-dashboard-wk-390');
    // The card's share button says it is a sample, and copies nothing.
    await card.locator('[data-sample-share]').click();
    await page.locator('[data-sample-note]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-sample-line]').innerText()), 'This is the sample listing, so it has no apply link to share. Create a listing of your own to get one.');
    assert.deepEqual(await T.lines(page, /data-sample-note/), [], `${tag}: the line reads even`);
    await T.isButton(page.locator('[data-sample-ok]'), `${tag}: Got it`);
    await page.locator('[data-sample-ok]').click(); await page.locator('[data-sample-note]').waitFor({ state: 'detached', timeout: 30000 });
    await T.isButton(page.locator('[data-sample-row] [data-remove-sample]'), `${tag}: Remove sample listing, on the dashboard`);
    assert.deepEqual(await T.lines(page, /data-sample-row/), []);

    // ── 2. Its page ──
    walkStep(`${tag}: the sample listing's page`);
    for (const w of [320, 390, 1440, 1920]) {
      const c = await T.context(browser, w); await T.signedIn(c, me.token); const p = await c.newPage(); watch(p);
      await T.open(p, `/listing/${sample.id}`); await p.locator('[data-ranked-list]').waitFor({ timeout: 60000 }); await T.settle(p);
      assert.deepEqual((await p.locator('[data-ranked-list] .lv-name-row').allTextContents()).map(flat), ['Jordan SampleSample', 'Casey ExampleSample', 'Riley PlaceholderSample'], `${tag} ${w}: three applicants, strongest first, each tagged`);
      assert.equal(await p.locator('[data-sample-banner] [data-sample-tag]').count(), 1, `${tag} ${w}: the listing is tagged`);
      assert.equal(await p.locator('#report [data-sample-tag]').count(), 1, `${tag} ${w}: and so is its report`);
      for (const t of await p.locator('[data-sample-tag]').all()) { const l = await tagLook(t); assert.deepEqual([l.text, l.border, l.clear, l.red, l.icon, l.inLink], ['Sample', 'dashed', true, false, 0, false], `${tag} ${w}: every tag is drawn the one way`); }
      assert.deepEqual(await T.lines(p, /data-sample-banner/), [], `${tag} ${w}: the sample's own lines read even`);
      await c.close();
    }
    await T.open(page, `/listing/${sample.id}`); await page.locator('[data-ranked-list]').waitFor({ timeout: 60000 }); await T.settle(page);
    const fits = (await page.locator('[data-ranked-list] .lv-fit-row').allInnerTexts()).map((t) => Number((flat(t).match(/\d\.\d/) || [0])[0]));
    assert.ok(fits[0] > fits[1] && fits[1] > fits[2], `${tag}: three different strengths, ranked: ${fits.join(', ')}`);
    // The story: the applicant who ranks first holds the credit report that looks edited, under
    // Verification, and shows no Rentletter check. The ranking is as it was.
    await page.locator('[data-ranked-list] .lv-head').first().click();
    await page.locator('[data-edit-check]').waitFor({ timeout: 60000 });
    assert.equal(await page.locator('[data-edit-check]').getAttribute('data-edit-check'), 'looks_edited', `${tag}: the edit check on the first sample applicant's credit report`);
    assert.match(flat(await page.locator('[data-edit-check]').innerText()), /Looks edited, ask for a fresh download/);
    assert.deepEqual((await page.locator('[data-edit-check] [data-edit-reason]').allInnerTexts()).map(flat).length > 0, true, `${tag}: with its reasons in plain words`);
    assert.equal(await page.locator('[data-verification-sample="edited"] [data-edit-check]').count(), 1, `${tag}: inside the first applicant's Verification section`);
    assert.equal(await page.locator('[data-sample-check]').count(), 0, `${tag}: the first applicant shows no Rentletter check`);
    assert.equal(await page.locator('[data-rentletter-request], [data-rentletter-confirm]').count(), 0, `${tag}: and no button asks for a check of a sample applicant`);
    assert.deepEqual((await page.locator('[data-ranked-list] .lv-name-row').allTextContents()).map(flat), ['Jordan SampleSample', 'Casey ExampleSample', 'Riley PlaceholderSample'], `${tag}: the edit check moved nobody`);
    // The second: a clean report, and the finished sample Rentletter check, first under Verification.
    await page.locator('[data-ranked-list] .lv-head').nth(1).click();
    await page.locator('[data-edit-check="no_signs"]').waitFor({ timeout: 60000 });
    assert.match(flat(await page.locator('[data-edit-check]').innerText()), /No signs of editing found/);
    const check = page.locator('[data-sample-check]'); await check.waitFor({ timeout: 30000 });
    assert.equal(await check.locator('[data-sample-tag]').count(), 1, `${tag}: the sample Rentletter check is tagged`);
    assert.match(flat(await check.locator('[data-rentletter-result]').innerText()), /Confirmed by Rentletter/i);
    assert.equal(await check.locator('[data-rentletter-party]').count(), 2, `${tag}: the employer and the previous landlord, finished`);
    assert.deepEqual(await page.locator('[data-verification-sample="checked"] [data-verification-item]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.getAttribute('data-verification-item'))), ['rentletter', 'matching', 'edits'], `${tag}: Verification in its order on the second applicant`);
    assert.equal(flat(await page.locator('[data-verification-sample="checked"] [data-verification-heading]').innerText()), 'Verification');
    assert.equal(await page.locator('[data-rentletter-request], [data-rentletter-confirm]').count(), 0, `${tag}: and no button asks for a check of a sample applicant`);
    assert.match((await page.locator('[data-ranked-list]').innerText()), /Sample file/, `${tag}: its documents are held as sample files`);
    if (tag === 'wk') await shot(page, 'sample-listing-wk-390');

    // ── 3. It cannot send, share or spend ──
    walkStep(`${tag}: the sample cannot send, share or spend`);
    await page.locator('[data-send-open]').click();
    const sheet = page.locator('[data-send-sample]'); await sheet.waitFor({ timeout: 30000 });
    assert.equal(flat(await sheet.locator('.srs-title').innerText()), 'Sample report');
    assert.equal(await sheet.locator('[data-sample-tag]').count(), 1, `${tag}: the report is tagged`);
    assert.deepEqual((await sheet.locator('[data-send-name]').allInnerTexts()).map(flat), ['Jordan Sample', 'Casey Example', 'Riley Placeholder'], `${tag}: its ranked shortlist`);
    assert.equal(flat(await sheet.locator('[data-sample-line]').innerText()), 'This is the sample listing, so its report is not sent to anyone. Create a listing of your own to send one.');
    assert.equal(await page.locator('[data-send-confirm], [data-send-preview], [data-send-add-email]').count(), 0, `${tag}: no Send, no preview link and no landlord to add`);
    assert.deepEqual(await T.lines(page, /data-send-sample/), [], `${tag}: the sheet's lines read even`);
    await sheet.locator('[data-send-cancel]').click(); await sheet.waitFor({ state: 'detached', timeout: 30000 });
    for (const [name, line] of [['Download PDF', 'its report is not sent to anyone'], ['Copy text', 'its report is not sent to anyone'], ['Get invite link', 'it has no apply link to share']]) {
      await page.getByRole('button', { name, exact: true }).click();
      await page.locator('[data-sample-note]').waitFor({ timeout: 30000 });
      assert.ok(flat(await page.locator('[data-sample-line]').innerText()).includes(line), `${tag}: ${name} says it is a sample`);
      await page.locator('[data-sample-ok]').click(); await page.locator('[data-sample-note]').waitFor({ state: 'detached', timeout: 30000 });
    }
    // The first applicant's credit report looks edited: Ask for a fresh download says it is a sample, and opens no confirm.
    await page.locator('[data-ranked-list] .lv-head').first().click();
    await page.locator('[data-edit-check="looks_edited"]').waitFor({ timeout: 60000 });
    const ask = page.locator('[data-edit-ask]'); await ask.scrollIntoViewIfNeeded();
    await T.isButton(ask, `${tag}: Ask for a fresh download`);
    await ask.click();
    await page.locator('[data-sample-note]').waitFor({ timeout: 30000 });
    assert.equal(flat(await page.locator('[data-sample-line]').innerText()), 'This is a sample applicant, so nobody is emailed.');
    assert.equal(await page.locator('[data-edit-sheet], [data-edit-confirm]').count(), 0, `${tag}: no confirm opens`);
    await page.locator('[data-sample-ok]').click(); await page.locator('[data-sample-note]').waitFor({ state: 'detached', timeout: 30000 });
    // And asked directly, past the page, the server refuses each one for the sample.
    for (const [path, body] of [['/api/listings/send-report', { listingId: sample.id }], ['/api/listings/report-text', { listingId: sample.id }], ['/api/listings/invite', { listingId: sample.id }], ['/api/listings/status', { listingId: sample.id, status: 'rented' }]]) {
      const r = await me.ctx.request.post(`${BASE}${path}`, { data: body }); const j = await r.json();
      assert.deepEqual([r.status(), j.code], [409, 'sample'], `${tag}: ${path} refuses the sample`);
    }
    assert.equal((await me.ctx.request.get(`${BASE}/api/listings/report-pdf?listingId=${sample.id}`)).status(), 409, `${tag}: and so does the report's PDF`);
    assert.deepEqual(called, [], `${tag}: the browser called no route that sends, shares or spends`);
    assert.equal((await T.rows('credit_ledger')).filter((r) => r.profile_id === me0.id).length, 0, `${tag}: no credit moved`);
    assert.equal((await T.fake('/__fake/verification')).checks.length, 0, `${tag}: and no check is in the founder's queue`);
    assert.equal((await T.rows('listings')).find((l) => l.id === sample.id).invite_token || null, null, `${tag}: the sample still has no apply link`);

    // ── 4. Not in the founder's numbers ──
    walkStep(`${tag}: the sample is not counted`);
    const overview = (await founder.get('/api/admin/overview')).body;
    const mine = overview.realtors.find((r) => r.id === me0.id);
    assert.deepEqual([mine.listings, mine.applications], [0, 0], `${tag}: the office counts no listing and no application for the realtor`);
    assert.equal(overview.counts.listings, (await T.rows('listings')).filter((l) => !l.is_sample).length, `${tag}: and its totals leave every sample out`);

    // ── 5. Removed ──
    walkStep(`${tag}: the sample is removed`);
    const remove = page.locator('[data-sample-banner] [data-remove-sample]');
    await T.isButton(remove, `${tag}: Remove sample listing`);
    assert.equal(flat(await remove.innerText()), 'Remove sample listing');
    await remove.click();
    const confirm = page.locator('[data-sheet] [data-destructive]').filter({ hasText: 'Remove sample listing' }); await confirm.waitFor({ timeout: 30000 });
    assert.match(flat(await page.locator('[data-sheet]').last().innerText()), /Remove the sample listing\? The sample listing, its three sample applicants and their sample documents are removed\. It does not come back\./, `${tag}: a confirm step first`);
    assert.equal((await T.rows('listings')).filter((l) => l.id === sample.id).length, 1, `${tag}: nothing is removed before the confirm`);
    await page.getByRole('button', { name: 'Keep it', exact: true }).click();
    await confirm.waitFor({ state: 'detached', timeout: 30000 });
    assert.equal((await T.rows('listings')).filter((l) => l.id === sample.id).length, 1, `${tag}: Keep it keeps it`);
    await remove.click(); await confirm.waitFor({ timeout: 30000 });
    await Promise.all([page.waitForURL(/\/dashboard/, { timeout: 60000 }), confirm.click()]);
    await page.locator('[data-get-started]').waitFor({ timeout: 60000 });
    assert.equal(await page.locator('[data-listing-card], [data-sample-tag], [data-sample-row]').count(), 0, `${tag}: the dashboard has no sample`);
    assert.equal((await T.rows('listings')).filter((l) => l.profile_id === me0.id).length, 0);
    assert.equal((await T.rows('applications')).filter((a) => apps.some((x) => x.id === a.id)).length, 0, `${tag}: its applications are gone`);
    assert.equal((await T.rows('applicant_documents')).filter((d) => d.profile_id === me0.id).length, 0, `${tag}: its files are gone`);
    assert.equal((await T.profileOf(me.email)).sample_state, 'removed');
    await T.open(page, '/dashboard'); await page.locator('[data-get-started]').waitFor({ timeout: 60000 });
    assert.equal(await page.locator('[data-listing-card]').count(), 0, `${tag}: and it does not come back on the next load`);
    assert.equal((await T.rows('listings')).filter((l) => l.profile_id === me0.id).length, 0);
    await me.ctx.close();

    // ── 6. An existing account, and the founder's Add sample listing ──
    if (tag === 'wk') {
      walkStep(`${tag}: an existing account`);
      const sarah = (await T.rows('profiles')).find((p) => p.id === 'realtor-1');
      assert.equal(sarah.sample_state, 'none', `${tag}: an account from before the file is marked as having none`);
      const sc = await T.context(browser, 1440); await T.signedIn(sc, (await T.fake('/__fake/auth?token=sarah%40example.com')).token); const sp = await sc.newPage(); watch(sp);
      await T.open(sp, '/dashboard'); await sp.locator('[data-listing-card], [data-listing-row]').first().waitFor({ timeout: 60000 });
      assert.equal(await sp.locator('[data-sample], [data-sample-tag], [data-tour-card], [data-screening]').count(), 0, `${tag}: it has no sample, and is offered neither the tour nor the question`);
      const desk = await T.context(browser, 1440); await founder.into(desk); const office = await desk.newPage(); watch(office);
      await T.open(office, '/admin/checks'); await office.locator('[data-sample-add]').waitFor({ timeout: 60000 });
      await office.locator('[data-sample-realtor]').selectOption('realtor-1');
      await T.isButton(office.locator('[data-sample-add-button]'), `${tag}: Add sample listing`);
      await office.locator('[data-sample-add-button]').click();
      await office.locator('[data-sample-add-note]').waitFor({ timeout: 60000 });
      assert.match(flat(await office.locator('[data-sample-add-note]').innerText()), /^The sample listing was added for Sarah Chen\.$/);
      assert.equal((await T.rows('listings')).filter((l) => l.profile_id === 'realtor-1' && l.is_sample).length, 1);
      await T.open(sp, '/dashboard'); await sp.locator('[data-sample]').first().waitFor({ timeout: 60000 });
      assert.equal(await sp.locator('[data-sample-tag]').count() >= 1, true, `${tag}: the realtor now has the sample, tagged, beside their own listings`);
      await office.locator('[data-sample-add-button]').click();
      await office.locator('[data-sample-add-error]').waitFor({ timeout: 60000 });
      assert.match(flat(await office.locator('[data-sample-add-error]').innerText()), /already has the sample listing/, `${tag}: one sample a realtor`);
      await sc.close(); await desk.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('the sample listing: there for a new account, tagged, unable to send, share or spend, out of the founder\'s numbers, then removed for good, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
