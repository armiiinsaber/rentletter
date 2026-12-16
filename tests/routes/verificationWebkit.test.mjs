// The Verification section of a real applicant's open card, walked in WebKit and in Chrome on the
// realtor's listing page over the fake stack in production
// (components/verification/VerificationSection.js, RentletterCheck.js,
// components/dashboard/ApplicantDocIntel.js, components/documentCheck/EditCheck.js,
// components/dashboard/ListingView.js):
//   0. before db/036 and db/037 have run: the one heading, and Document matching alone under it
//   1. an applicant with nothing yet: the three items in order, the Rentletter check, Document
//      matching, Checked for edits, each under its own label with one plain line of what it is
//      and how it starts, and a real button where the realtor can start it
//   2. an applicant with a clean credit report and a consent: the same order with each item
//      filled in; the realtor's own Employer confirmed stays in the checklist above the section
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
import { readPage, pageProblems } from '../helpers/textLines.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3223; const BASE = process.env.VERIFICATION_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.VERIFICATION_BASE) return;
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
  if (!process.env.VERIFICATION_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = walkTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const shot = async (page, name, link) => { if (!SHOTS) return; const el = page.locator(`#applicant-${link}-body [data-verification]`); if (await el.count()) await el.screenshot({ path: `${SHOTS}/${name}.png` }); };
// The line rule on what the section holds, and the page's width.
const lines = async (page) => pageProblems(await readPage(page)).filter((p) => /data-verification|data-matching|data-edit|data-rentletter|^the page/.test(p));
const IDLE = {
  rentletter: 'Not requested yet. Rentletter phones the employer and the previous landlord this applicant listed.',
  matching: 'No documents read yet. They are read and matched against the application when the tenant uploads them, or when you add them.',
  edits: 'No credit report yet. One is checked for signs of editing when the tenant uploads it.',
};
// Never said anywhere in the section. "verified" is a label of its own, and the section is not one.
const NEVER = /\b(AI|fake\w*|fraud\w*|forg(ed|ery|ing)|verified|unverified)\b/i;
// What the section holds, read from the page: its heading, its items in the order they are drawn,
// each item's label, and where it all sits beside the checklist.
const section = (page, link) => page.evaluate((l) => {
  const body = document.getElementById(`applicant-${l}-body`);
  const all = body.querySelectorAll('[data-verification]');
  const s = all[0]; const h = s.querySelector('[data-verification-heading]');
  const top = (el) => Math.round(el.getBoundingClientRect().top);
  const shownItems = [...s.querySelectorAll('[data-verification-item]')].filter((el) => el.getBoundingClientRect().height > 0);
  const byPlace = [...shownItems].sort((a, b) => top(a) - top(b));
  const checklist = document.getElementById(`checklist-${l}`);
  const flatText = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const rgb = (v) => (String(v).match(/\d+(\.\d+)?/g) || []).slice(0, 4).map(Number);
  const isRed = ([r, g, b, a = 1]) => a > 0 && r > 150 && g < 80 && b < 80;
  let red = 0; for (const e of [h, ...s.querySelectorAll('[data-verification-label], [data-verification-idle]')]) { const c = getComputedStyle(e); if (isRed(rgb(c.color)) || isRed(rgb(c.backgroundColor))) red++; }
  return {
    sections: all.length,
    heading: flatText(h), headingTag: h.tagName, labelledBy: s.getAttribute('aria-labelledby') === h.id,
    items: shownItems.map((el) => el.getAttribute('data-verification-item')),
    drawn: byPlace.map((el) => el.getAttribute('data-verification-item')),
    headingFirst: byPlace.length ? top(h) < top(byPlace[0]) : true,
    labels: byPlace.map((el) => flatText(el.firstElementChild)),
    idle: Object.fromEntries([...s.querySelectorAll('[data-verification-idle]')].map((el) => [el.getAttribute('data-verification-idle'), flatText(el)])),
    underChecklist: checklist ? top(s) >= Math.round(checklist.getBoundingClientRect().bottom) - 1 : null,
    checklistInside: checklist ? s.contains(checklist) : null,
    marks: s.querySelectorAll('[data-verified], [data-verified-meaning]').length,
    red,
    text: flatText(s),
  };
}, link);
// Each engine has its own applicants: what the server holds for one is never the other's.
const WHO = { wk: { bare: 'J2', full: 'J4', name: 'Applicant D4D4' }, cr: { bare: 'J5', full: 'J2', name: 'Applicant B2B2' } };

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  const { bare, full, name } = WHO[tag];
  try {
    const phone = await T.context(browser, 390, { phone: true, height: 844 }); const tenant = await phone.newPage();
    const ctx = await T.context(browser, 1440); const page = await ctx.newPage();
    const errors = []; for (const p of [tenant, page]) p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });

    // ── 0. Before db/036 and db/037 ──
    walkStep(`${tag}: before db/036 and db/037`);
    await T.fake('/__fake/verification?on=0'); await T.fake('/__fake/checks?on=0');
    await T.applicant(page, bare);
    let seen = await section(page, bare);
    assert.equal(seen.sections, 1, `${tag}: one Verification section on the card`);
    assert.deepEqual([seen.heading, seen.headingTag, seen.labelledBy], ['Verification', 'H3', true], `${tag}: one real heading, which names the section`);
    assert.deepEqual(seen.drawn, ['matching'], `${tag}: before the two files, Document matching alone`);
    assert.deepEqual(seen.labels, ['Document matching']);
    assert.deepEqual(errors, [], `${tag}: nothing broke before the files`);

    // ── 1. An applicant with nothing yet ──
    walkStep(`${tag}: an applicant with nothing yet`);
    await T.fake('/__fake/verification?on=1&credits=3&days=90'); assert.equal((await T.fake('/__fake/checks?on=1')).on, true);
    await T.applicant(page, bare);
    await page.locator(`#applicant-${bare}-body [data-edit-idle]`).waitFor({ timeout: 30000 });
    await page.locator(`#applicant-${bare}-body [data-rentletter-check]`).waitFor({ timeout: 30000 });
    seen = await section(page, bare);
    assert.deepEqual(seen.drawn, ['rentletter', 'matching', 'edits'], `${tag}: the Rentletter check, Document matching, Checked for edits, in that order`);
    assert.deepEqual(seen.items, seen.drawn, `${tag}: drawn in the order they are written`);
    assert.equal(seen.headingFirst, true, `${tag}: under the one heading`);
    assert.deepEqual(seen.labels, ['Rentletter check', 'Document matching', 'Checked for edits'], `${tag}: each under its own label`);
    assert.deepEqual(seen.idle, IDLE, `${tag}: each says in one plain line what it is and how it starts`);
    assert.deepEqual([seen.underChecklist, seen.checklistInside, seen.marks, seen.red], [true, false, 0, 0], `${tag}: under the checklist, holding none of it, with no verified mark and no red`);
    assert.doesNotMatch(seen.text, NEVER, `${tag}: none of the words that are never said`);
    assert.doesNotMatch(seen.text, /Confirmed by Rentletter|Employer confirmed/, `${tag}: nothing is called confirmed before it happened`);
    // The actions are real buttons: Ask for consent and Request Rentletter check on the first item,
    // Add documents on the second. The third has none: the report is the tenant's to upload.
    const body = page.locator(`#applicant-${bare}-body`);
    for (const sel of ['[data-rentletter-request]', '[data-rentletter-ask]', '[data-matching-add]']) assert.deepEqual(await T.look(body.locator(sel)), { tag: 'BUTTON', line: 'none', h: true, surface: true }, `${tag}: ${sel} is a real button`);
    assert.equal(flat(await body.locator('[data-matching-add]').innerText()), 'Add documents');
    assert.equal(flat(await body.locator('[data-rentletter-ask]').innerText()), 'Ask for consent');
    assert.equal(await body.locator('[data-verification-item="edits"] button, [data-verification-item="edits"] a').count(), 0, `${tag}: no button on Checked for edits`);
    assert.equal(await body.locator('[data-verification] a').count(), 0, `${tag}: no link anywhere in the section`);
    assert.deepEqual(await lines(page), [], `${tag}: the lines at 1440`);
    await shot(page, `verification-${tag}-1440-idle`, bare);
    // Add documents opens the place the documents go, and its plain line goes with it.
    await body.locator('[data-matching-add]').click();
    await body.locator('[data-matching-add]').waitFor({ state: 'detached', timeout: 15000 });
    assert.deepEqual((await section(page, bare)).drawn, ['rentletter', 'matching', 'edits'], `${tag}: the order holds with the documents open`);

    // ── 2. An applicant with a consent and a clean credit report ──
    walkStep(`${tag}: an applicant with a consent and a clean report`);
    await T.fake(`/__fake/verification?consent=${full}`);
    await T.upload(tenant, full, await T.report('clean', `credit (${name}).pdf`));
    await T.applicant(page, full);
    await page.locator(`#edit-check-${full}`).waitFor({ timeout: 30000 });
    await page.locator(`#applicant-${full}-body [data-rentletter-request]`).waitFor({ timeout: 30000 });
    seen = await section(page, full);
    assert.deepEqual(seen.drawn, ['rentletter', 'matching', 'edits'], `${tag}: the same order with each item filled in`);
    assert.deepEqual(seen.labels, ['Rentletter check', 'Document matching', 'Checked for edits']);
    assert.equal(seen.idle.edits, undefined, `${tag}: Checked for edits has its result`); assert.equal(seen.idle.matching, undefined, `${tag}: Document matching has its documents`);
    assert.equal(seen.idle.rentletter, IDLE.rentletter, `${tag}: the Rentletter check has not been asked for`);
    const check = await T.block(page, full);
    assert.equal(check.eyebrow, 'Checked for edits'); assert.deepEqual(check.results, ['No signs of editing found']);
    await T.plainBlock(page, full); // on paper: no red, no ink surface, no icon and no tick
    assert.equal(await page.locator(`#applicant-${full}-body [data-rentletter-ask]`).count(), 0, `${tag}: consent is given, so nothing is asked`);
    assert.equal(await page.locator(`#applicant-${full}-body [data-rentletter-request]`).isEnabled(), true, `${tag}: and the check can be requested`);
    assert.deepEqual([seen.underChecklist, seen.checklistInside, seen.marks, seen.red], [true, false, 0, 0]);
    assert.doesNotMatch(seen.text, NEVER, `${tag}: none of the words that are never said`);
    assert.deepEqual(await lines(page), [], `${tag}: the lines at 1440, filled in`);
    await shot(page, `verification-${tag}-1440-filled`, full);
    // The realtor's own confirmation stays where the realtor's checks live: in the checklist, above
    // the section, and nothing of the section says it.
    await T.applicant(page, 'J1');
    const own = await page.evaluate(() => { const c = document.getElementById('checklist-J1'); const s = document.querySelector('#applicant-J1-body [data-verification]'); return { inChecklist: /confirmed/i.test(c.textContent), inSection: /Employer confirmed|confirmed by you/i.test(s.textContent), above: c.getBoundingClientRect().bottom <= s.getBoundingClientRect().top + 1, inside: s.contains(c) }; });
    assert.deepEqual(own, { inChecklist: true, inSection: false, above: true, inside: false }, `${tag}: Employer confirmed stays in the checklist`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await ctx.close(); await phone.close();

    // ── 3. The words at 320, 390 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1920]) {
      const c = await T.context(browser, w, w < 600 ? { phone: true, height: w === 320 ? 568 : 844 } : {}); const p = await c.newPage();
      p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
      for (const link of [full, bare]) {
        await T.applicant(p, link);
        await p.locator(`#applicant-${link}-body [data-verification-item="edits"]`).waitFor({ timeout: 30000 });
        await p.locator(`#applicant-${link}-body [data-rentletter-check]`).waitFor({ timeout: 30000 });
        const at = await section(p, link);
        assert.deepEqual(at.drawn, ['rentletter', 'matching', 'edits'], `${tag} ${w}: the order`);
        assert.equal(at.heading, 'Verification');
        assert.deepEqual(await lines(p), [], `${tag} ${w}: the lines (${link === full ? 'filled in' : 'nothing yet'})`);
        await shot(p, `verification-${tag}-${w}-${link === full ? 'filled' : 'idle'}`, link);
      }
      await c.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error at any width`);
  } finally { await browser.close(); }
}

test('the Verification section on a real applicant: one heading over the Rentletter check, Document matching and Checked for edits, in that order, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
