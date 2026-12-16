// Before you apply, walked in WebKit and in Chrome on the real apply page and the realtor's
// listing page over the fake stack in production (components/apply/Prescreen.js, lib/prescreen.js,
// pages/apply/[token].js, pages/api/generate.js, pages/api/applications/mirror.js,
// components/dashboard/ListingView.js, db/040-prescreen.sql):
//   0. the step: the listing's own terms before the application, each with a real Yes and a real
//      No button and nothing to type in; Start my application asks for every answer first
//   1. before db/040 has run: every term Yes, the application is made as ever, nothing is kept and
//      the realtor's card says nothing
//   2. db/040 has run, every term Yes: the realtor reads one plain line on the applicant
//   3. a No: the step says "You can still apply, the realtor will see this." and the tenant applies
//      all the same; the realtor reads which terms were confirmed and which were not; Fit is the
//      same as the applicant who said Yes to everything; the landlord's report says nothing of it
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
import { readPage, pageProblems } from '../helpers/textLines.mjs';
import { INVITE_TOKEN } from './fixture.mjs';
import { pickDob } from '../helpers/dob.mjs';
import { fillName } from '../helpers/names.mjs';
import { passPrescreen } from '../helpers/prescreen.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3222; const BASE = process.env.PRESCREEN_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.PRESCREEN_BASE) return;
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
  if (!process.env.PRESCREEN_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = walkTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const rows = async (table) => (await T.fake(`/__fake/rows?table=${table}`)).rows;
const shot = async (page, name, sel = null) => { if (!SHOTS) return; if (sel && await page.locator(sel).count()) await page.locator(sel).first().screenshot({ path: `${SHOTS}/${name}.png` }); else await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
// The line rule on what this work drew: the tenant's step and the realtor's line, and the page's width.
const lines = async (page) => pageProblems(await readPage(page)).filter((p) => /data-prescreen|^the page/.test(p));
const until = async (fn, what, ms = 30000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail(what); await new Promise((r) => setTimeout(r, 200)); } };
const LABELS = ['Move in date', 'Lease length', 'Monthly rent', 'Pets', 'Smoking'];
const KEYS = ['moveIn', 'lease', 'rent', 'pets', 'smoking'];
const STILL = 'You can still apply, the realtor will see this.';
const ALL_YES = 'Confirmed before applying: the move in date, the lease length, the monthly rent, the pets rule and the smoking rule.';
const SOME = ['Confirmed before applying: the move in date, the monthly rent and the smoking rule.', 'Did not confirm: the lease length and the pets rule.'];
const next = async (page) => { await page.getByRole('button', { name: 'Continue', exact: true }).click(); await page.waitForTimeout(200); };
const stepIs = (page, title) => page.locator('.mp-step').filter({ hasText: title }).waitFor({ timeout: 15000 });
// The apply link, opened, with the listing's card and the step on the page.
const arrive = async (page) => {
  await T.open(page, `/apply/${INVITE_TOKEN}`); await page.locator('.mp-ink').waitFor({ timeout: 60000 });
  await page.locator('[data-prescreen]').waitFor({ timeout: 30000 });
  await T.settle(page);
};
// The application's own form, from its first step to Submit, for one invented person.
async function apply(page, { email, name, phone }) {
  const start = page.getByRole('button', { name: 'Start fresh' }); if (await start.count()) await start.click();
  await page.getByLabel('Email').fill(email); await next(page);
  await fillName(page, name); await pickDob(page, '1990-05-05'); await page.getByLabel('Phone').fill(phone); await next(page);
  await page.getByLabel('Job title').fill('Analyst'); await page.getByLabel('Employer').fill('Example Co'); await page.getByLabel('Annual income before tax (CAD)').fill('70000'); await next(page);
  await next(page); await stepIs(page, 'Your move');
  await page.getByLabel('Desired move in date').fill('2027-03-01'); await next(page); await next(page); await next(page); await stepIs(page, 'Review');
  await T.settle(page);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: /You are all set/ }).waitFor({ timeout: 60000 });
}
const answer = async (page, key, yes) => page.locator(`[data-prescreen-term="${key}"] ${yes ? '[data-prescreen-yes]' : '[data-prescreen-no]'}`).click();
const answers = (page) => page.locator('[data-prescreen-term]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-prescreen-term'), e.getAttribute('data-prescreen-answer'), e.querySelector('[data-prescreen-yes]').getAttribute('aria-pressed'), e.querySelector('[data-prescreen-no]').getAttribute('aria-pressed')]));
// The applicant the application became: its row and its place on the listing.
const applicantOf = async (email) => {
  const app = await until(async () => (await rows('applications')).filter((a) => a.email === email).at(-1), `the application of ${email}`);
  const link = await until(async () => (await rows('listing_applicants')).find((j) => String(j.application_id) === String(app.id)), `${email} on the listing`);
  return { app, link: link.id };
};
const kept = async (id) => ((await T.fake('/__fake/prescreen')).rows.find((r) => String(r.id) === String(id)) || {}).prescreen || null;
// The applicant's open card on the listing page, with its reads done.
const card = (page, link) => T.applicant(page, link);
const said = (page, link) => page.locator(`#applicant-${link}-body [data-prescreen-said]`).allInnerTexts().then((all) => all.map(flat));
const fitOf = (page, link) => page.locator(`[aria-controls="applicant-${link}-body"] [data-fit-number]`).first().getAttribute('aria-label');

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  const n = tag === 'wk' ? 1 : 2;
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    // The listing: all five terms, in its own row.
    const invite = await fetch(`${BASE}/api/listings/invite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) });
    assert.equal(invite.status, 200, 'the listing has its apply link');
    const moveIn = new Date(Date.now() + 75 * 86400000).toISOString().slice(0, 10);
    await T.fake('/__fake/state?feedback=1&pets=restricted&listing=L1');
    await T.fake(`/__fake/state?listing=L1&set=${encodeURIComponent(JSON.stringify({ monthly_rent: 2600, status: 'active', available_now: false, possession_date: moveIn, lease_term_months: 12, allows_smoking: 'no', pets_note: 'One cat' }))}`);
    assert.equal((await T.fake('/__fake/prescreen?on=0')).on, false);

    // ── 0. The step ──
    walkStep(`${tag}: the step before the application`);
    let phone = await T.context(browser, 390, { phone: true, height: 844 }); let tenant = await phone.newPage(); watch(tenant);
    const desk = await T.context(browser, 1440); const page = await desk.newPage(); watch(page);
    await arrive(tenant);
    const step = tenant.locator('[data-prescreen]');
    assert.equal(flat(await step.locator('.mp-step').innerText()).toLowerCase(), 'before you apply', `${tag}: the step's name`);
    assert.equal(flat(await step.locator('h2').innerText()), 'Do these terms work for you?');
    assert.deepEqual(await step.locator('[data-prescreen-term]').evaluateAll((els) => els.map((e) => e.getAttribute('data-prescreen-term'))), KEYS, `${tag}: the listing's five terms, in order`);
    assert.deepEqual((await step.locator('[data-prescreen-term] > div:first-child').allTextContents()).map(flat), LABELS);
    const values = (await step.locator('[data-prescreen-value]').allInnerTexts()).map(flat);
    assert.match(values[0], /^Available [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/); assert.deepEqual(values.slice(1), ['12 months', '$2,600 a month', 'Pets allowed with restrictions: One cat', 'No smoking'], `${tag}: in the listing's own words`);
    // Nothing of the application shows yet, and nothing here can be typed in.
    assert.equal(await tenant.getByLabel('Email').count(), 0, `${tag}: the application has not started`);
    assert.equal(await step.locator('input, textarea, select, [contenteditable], a').count(), 0, `${tag}: no field and no link in the step`);
    assert.equal(await step.locator('button').count(), 11, `${tag}: a Yes and a No a term, and Start my application`);
    for (const b of [step.locator('[data-prescreen-yes]').first(), step.locator('[data-prescreen-no]').first(), step.locator('[data-prescreen-start]')]) assert.deepEqual(await T.look(b), { tag: 'BUTTON', line: 'none', h: true, surface: true }, `${tag}: a real button`);
    assert.deepEqual((await step.locator('[data-prescreen-yes], [data-prescreen-no]').allInnerTexts()).map(flat), KEYS.flatMap(() => ['Yes', 'No']));
    assert.doesNotMatch(flat(await step.innerText()), /\b(age|born|birth|family|children|kids|religion|disab\w*|income|origin|citizen\w*|gender|married)\b/i, `${tag}: nothing personal is asked`);
    assert.deepEqual(await lines(tenant), [], `${tag}: the step at 390`);
    await shot(tenant, `prescreen-${tag}-390-step`);
    // Pressed early, the button asks for every answer and goes nowhere.
    await step.locator('[data-prescreen-start]').click();
    assert.equal(flat(await step.locator('[data-prescreen-unanswered]').innerText()), 'Answer each term with Yes or No to go on.');
    assert.equal(await step.locator('[data-prescreen-unanswered]').getAttribute('role'), 'alert');
    assert.equal(await tenant.getByLabel('Email').count(), 0);
    await answer(tenant, 'rent', true);
    await step.locator('[data-prescreen-start]').click();
    assert.equal(await step.count(), 1, `${tag}: one answer of five is not every answer`);
    // By the keyboard: Space on a focused No, then on Yes, changes the answer.
    await step.locator('[data-prescreen-term="lease"] [data-prescreen-no]').focus(); await tenant.keyboard.press('Space');
    assert.deepEqual((await answers(tenant)).find((a) => a[0] === 'lease'), ['lease', 'no', 'false', 'true'], `${tag}: Space answers No`);
    assert.equal(flat(await step.locator('[data-prescreen-still]').innerText()), STILL, `${tag}: a No says the one plain line`);
    await step.locator('[data-prescreen-term="lease"] [data-prescreen-yes]').focus(); await tenant.keyboard.press('Space');
    assert.equal(await step.locator('[data-prescreen-still]').count(), 0, `${tag}: and it goes when the answer is Yes`);

    // ── 1. Before db/040: every term Yes, and the application is made as ever ──
    walkStep(`${tag}: every term Yes, before db/040`);
    const early = { email: `early.${tag}@example.com`, name: 'Early Applicant', phone: `41655503${n}0` };
    for (const key of KEYS) await answer(tenant, key, true);
    assert.deepEqual(await answers(tenant), KEYS.map((k) => [k, 'yes', 'true', 'false']));
    assert.equal(await step.locator('[data-prescreen-still], [data-prescreen-unanswered]').count(), 0);
    await step.locator('[data-prescreen-start]').click();
    await step.waitFor({ state: 'detached', timeout: 30000 });
    await tenant.getByLabel('Email').waitFor({ timeout: 30000 });
    await apply(tenant, early);
    const first = await applicantOf(early.email);
    assert.equal(await kept(first.app.id), null, `${tag}: nothing is kept before db/040`);
    await card(page, first.link);
    assert.equal(await page.locator('[data-prescreen-line]').count(), 0, `${tag}: and the realtor's card says nothing`);
    assert.deepEqual(errors, [], `${tag}: nothing broke before db/040`);
    await phone.close();

    // ── 2. db/040 has run: every term Yes ──
    walkStep(`${tag}: every term Yes`);
    assert.equal((await T.fake('/__fake/prescreen?on=1')).on, true);
    phone = await T.context(browser, 390, { phone: true, height: 844 }); tenant = await phone.newPage(); watch(tenant);
    const willing = { email: `willing.${tag}@example.com`, name: 'Willing Applicant', phone: `41655503${n}1` };
    await arrive(tenant);
    assert.deepEqual(await passPrescreen(tenant), KEYS);
    await apply(tenant, willing);
    const yes = await applicantOf(willing.email);
    const yesKept = await until(() => kept(yes.app.id), `${tag}: the answers on the application's row`);
    assert.deepEqual(yesKept.terms.map((t) => [t.key, t.answer]), KEYS.map((k) => [k, 'yes']));
    assert.deepEqual(yesKept.terms.map((t) => t.value).slice(1), ['12 months', '$2,600 a month', 'Pets allowed with restrictions: One cat', 'No smoking'], `${tag}: in the listing's words`);
    assert.deepEqual(Object.keys(yesKept).sort(), ['at', 'terms', 'v']);
    await card(page, yes.link);
    assert.deepEqual(await said(page, yes.link), [ALL_YES], `${tag}: the realtor reads one plain line`);
    await phone.close();

    // ── 3. A No still applies, and shows on the realtor's side ──
    walkStep(`${tag}: a No that still applies`);
    phone = await T.context(browser, 390, { phone: true, height: 844 }); tenant = await phone.newPage(); watch(tenant);
    const other = { email: `other.${tag}@example.com`, name: 'Other Applicant', phone: `41655503${n}2` };
    await arrive(tenant);
    await answer(tenant, 'moveIn', true); await answer(tenant, 'lease', false);
    assert.equal(flat(await tenant.locator('[data-prescreen-still]').innerText()), STILL, `${tag}: said at the first No`);
    assert.equal(await tenant.locator('[data-prescreen-still]').getAttribute('role'), 'status');
    await answer(tenant, 'rent', true); await answer(tenant, 'pets', false); await answer(tenant, 'smoking', true);
    assert.deepEqual((await answers(tenant)).map((a) => a[1]), ['yes', 'no', 'yes', 'no', 'yes']);
    assert.equal(await tenant.locator('[data-prescreen-still]').count(), 1, `${tag}: one line, however many were No`);
    // A No is not an error: nothing of the step is red.
    const red = await tenant.locator('[data-prescreen]').evaluate((el) => { const rgb = (v) => (String(v).match(/\d+(\.\d+)?/g) || []).slice(0, 4).map(Number); const isRed = ([r, g, b, a = 1]) => a > 0 && r > 150 && g < 80 && b < 80; let hits = 0; for (const e of [el, ...el.querySelectorAll('*')]) { if (e.matches('[data-prescreen-start]')) continue; const c = getComputedStyle(e); if (isRed(rgb(c.color)) || isRed(rgb(c.backgroundColor)) || isRed(rgb(c.borderTopColor))) hits++; } return hits; });
    assert.equal(red, 0, `${tag}: no red on a No`);
    assert.equal(await tenant.locator('[data-prescreen-start]').isEnabled(), true, `${tag}: the button is never held back`);
    assert.deepEqual(await lines(tenant), [], `${tag}: the step with a No at 390`);
    await shot(tenant, `prescreen-${tag}-390-with-a-no`);
    await tenant.locator('[data-prescreen-start]').click();
    await tenant.locator('[data-prescreen]').waitFor({ state: 'detached', timeout: 30000 });
    await apply(tenant, other); // the same form, the same Submit, the same You are all set
    const no = await applicantOf(other.email);
    const noKept = await until(() => kept(no.app.id), `${tag}: the answers on the application's row`);
    assert.deepEqual(noKept.terms.map((t) => [t.key, t.answer]), [['moveIn', 'yes'], ['lease', 'no'], ['rent', 'yes'], ['pets', 'no'], ['smoking', 'yes']]);
    await card(page, no.link);
    assert.deepEqual(await said(page, no.link), SOME, `${tag}: which terms were confirmed and which were not`);
    // Plain text on paper, in its own place: no red, no icon, no button, and not inside Verification.
    const block = page.locator(`#applicant-${no.link}-body [data-prescreen-line]`);
    assert.equal(flat(await block.locator('div').first().textContent()), 'The listing\'s terms');
    const drawn = await block.evaluate((el) => { const rgb = (v) => (String(v).match(/\d+(\.\d+)?/g) || []).slice(0, 4).map(Number); const isRed = ([r, g, b, a = 1]) => a > 0 && r > 150 && g < 80 && b < 80; const dark = ([r, g, b, a = 1]) => a > 0.5 && r < 40 && g < 40 && b < 40; const out = { red: 0, ink: 0, icons: el.querySelectorAll('svg, img').length, buttons: el.querySelectorAll('button, a').length, inVerification: !!el.closest('[data-verification]'), inFit: !!el.closest('[data-fit-section]') }; for (const e of [el, ...el.querySelectorAll('*')]) { const c = getComputedStyle(e); if (isRed(rgb(c.color)) || isRed(rgb(c.backgroundColor))) out.red++; if (dark(rgb(c.backgroundColor))) out.ink++; } return out; });
    assert.deepEqual(drawn, { red: 0, ink: 0, icons: 0, buttons: 0, inVerification: false, inFit: false }, `${tag}: a plain line in a place of its own`);
    assert.deepEqual(await lines(page), [], `${tag}: the realtor's line at 1440`);
    await shot(page, `prescreen-${tag}-1440-realtor`, `#applicant-${no.link}-body [data-prescreen-line]`);
    // The rank: the same Fit as the applicant who said Yes to everything, and the same application otherwise.
    const [fitYes, fitNo] = [await fitOf(page, yes.link), await fitOf(page, no.link)];
    assert.ok(fitNo && /^Fit \d/.test(fitNo), `${tag}: the Fit of the applicant who said No (${fitNo})`);
    assert.equal(fitNo, fitYes, `${tag}: a No moved nothing of Fit`);
    const bare = (a) => { const { id, prescreen, application_number, owner_token, email, full_name, phone: ph, tenant_profile_id, created_at, updated_at, submitted_at, ...rest } = a; return JSON.stringify(rest); };
    const fresh = await rows('applications');
    assert.equal(bare(fresh.find((a) => a.id === no.app.id)), bare(fresh.find((a) => a.id === yes.app.id)), `${tag}: the same application but for the answers`);
    // The landlord: nothing of it in the snapshot or on the page.
    const sent = await page.evaluate(async () => { const r = await fetch('/api/listings/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) }); return { status: r.status, body: await r.json().catch(() => null) }; });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const HIDDEN = /prescreen|Confirmed before applying|Did not confirm|the pets rule|the lease length|the smoking rule|the move in date|Before you apply/i;
    assert.doesNotMatch(JSON.stringify(sent.body), HIDDEN, `${tag}: the snapshot carries nothing of the answers`);
    await T.open(page, `/r/${sent.body.snapshot.token}`);
    await page.locator('h1').first().waitFor({ timeout: 60000 });
    assert.match(flat(await page.locator('body').innerText()), /Other Applicant|Willing Applicant/, `${tag}: the report holds the applicants`);
    assert.doesNotMatch(flat(await page.locator('body').innerText()), HIDDEN, `${tag}: the landlord's page says nothing of it`);
    assert.equal(await page.locator('[data-prescreen-line], [data-prescreen-said], [data-prescreen]').count(), 0);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    await phone.close();

    // ── 4. The words at 320, 390, 1440 and 1920 ──
    walkStep(`${tag}: the lines`);
    for (const w of [320, 390, 1440, 1920]) {
      const c = await T.context(browser, w, w < 600 ? { phone: true, height: w === 320 ? 568 : 844 } : {}); const p = await c.newPage(); watch(p);
      await arrive(p);
      assert.deepEqual(await lines(p), [], `${tag} ${w}: the step`);
      await p.locator('[data-prescreen-start]').click(); // the line that asks for every answer
      await answer(p, 'pets', false);                     // and the line a No says
      await p.locator('[data-prescreen-still]').waitFor({ timeout: 15000 });
      assert.deepEqual(await lines(p), [], `${tag} ${w}: the step with both of its lines`);
      await shot(p, `prescreen-${tag}-${w}-lines`);
      await card(p, no.link);
      assert.deepEqual(await said(p, no.link), SOME);
      assert.deepEqual(await lines(p), [], `${tag} ${w}: the realtor's line`);
      if (w === 390) await shot(p, `prescreen-${tag}-390-realtor`, `#applicant-${no.link}-body [data-prescreen-line]`);
      await c.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error at any width`);
    await desk.close();
  } finally { await browser.close(); }
}

test('Before you apply: the listing\'s terms with real Yes and No buttons, a No that still applies and shows on the realtor\'s side, nothing for the landlord, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
