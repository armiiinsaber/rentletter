// Listing details from realtor feedback, on the tenant's side and through to the landlord, on the
// real pages over the fake stack (tests/helpers/fakeNextServer.mjs on 3202), in WebKit and in
// Chrome. db/030 has run (GET /__fake/state?feedback=1) except where a step says it has not.
//   the apply page with a cover photo: on a phone the cover runs from edge to edge at the very top,
//     under the bar, with square corners; from 640px it keeps its frame; the listing's short
//     description sits right under it, as plain text with its line breaks kept and no link; the
//     unit reads when it is available, its dens, its square footage and its parking, with the
//     parking details on a line of their own; and no deposit is named anywhere;
//   numbers as they are typed on the apply form: the income with its dollar sign and separators, the
//     caret staying on its digit, the number pad on a phone, and a plain number sent;
//   the question about paying rent upfront: optional, None and 1 to 6 and 12 months, the words that
//     say it is the tenant's own offer and that no landlord can require it; it starts from the offer
//     on the tenant's profile; the answer is stored with the application, shows on the realtor's
//     applicant view and on the landlord report (the page and the pasted text) as "Open to prepaying
//     3 months of rent", marked as offered by the tenant; the application's answer comes before the
//     profile's;
//   the tenant profile: the name asked as a first and a last name, a stored full name split at its
//     last space, the full name rebuilt from the two on a save; the income formatted as it is typed
//     with the monthly amount under it ("About $7,083 a month"); and the name through an
//     application to the realtor's listing and the landlord report as "First Last";
//   before db/030 has run: the apply page asks nothing about paying upfront;
//   and no line of the new words ends on a single word at 320, 390, 1440 and 1920.
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes the screenshots of the report there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { MEASURE_SOURCE } from '../helpers/measureLines.mjs';
import { INVITE_TOKEN } from './fixture.mjs';
import { pickDob } from '../helpers/dob.mjs';
import { fillName } from '../helpers/names.mjs';
import { passPrescreen } from '../helpers/prescreen.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3202; const BASE = process.env.FEEDBACK_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.FEEDBACK_BASE) return;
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
  if (!process.env.FEEDBACK_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
const rows = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
const context = async (browser, width, height, { phone = false, dark = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/supabase\.co\//, (r) => r.abort());
  if (dark) await ctx.addInitScript(() => { try { window.localStorage.setItem('rl-theme', 'dark'); } catch (e) { /* none */ } });
  return ctx;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const post = (page, url, body) => page.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, text: await r.text() }; }, [url, body]);
const NEW_WORDS = /ap-about|mp-note|mp-ink|mp-p|lg-/;
const orphans = async (page) => (await page.evaluate(MEASURE_SOURCE)).orphans.filter((o) => NEW_WORDS.test(o));
const caretOf = (loc) => loc.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]);
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
// The page draws its labels in capitals: a phrase is looked for whatever its case.
const says = (text, phrase) => flat(text).toLowerCase().includes(String(phrase).toLowerCase());
const ABOUT = 'Bright corner unit, five minutes from the subway.\nSee https://example.com/tour for the tour.';
const OFFER_NOTE = 'Entirely your choice. A landlord can’t require it, and your rent deposit stays at one month.';
// The listing as a realtor filled it in: a cover and three more photos, every newer fact set.
const listed = async () => {
  await fake('/__fake/state?feedback=1&pets=yes&unit=reset&listing=L1');
  await fake(`/__fake/state?listing=L1&set=${encodeURIComponent(JSON.stringify({ monthly_rent: 2600, status: 'active', property_type: 'condo_apartment', bedrooms: '2', dens: 1, bathrooms: '1', square_feet: 750, available_now: true, possession_date: null, description: ABOUT, parking_included: 'yes', parking_details: '1 underground spot, included' }))}`);
  await fake('/__fake/photos?listing=L1&n=4');
  // The apply link as the realtor makes it (pages/api/listings/invite.js): its record is what a
  // submission is tagged against.
  const invite = await fetch(`${BASE}/api/listings/invite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) });
  assert.equal(invite.status, 200, 'the listing has its apply link');
};
const applyReady = async (page) => { await page.goto(`/apply/${INVITE_TOKEN}`, { waitUntil: 'load', timeout: 120000 }); await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await passPrescreen(page); await page.evaluate(() => window.scrollTo(0, 0)); /* Start my application brings the form into view; the walk reads the page from its top, as it loads */ await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300); };
const next = async (page) => { await page.getByRole('button', { name: 'Continue', exact: true }).click(); await page.waitForTimeout(200); };
const stepIs = (page, title) => page.locator('.mp-step').filter({ hasText: title }).waitFor({ timeout: 15000 });

// ── the apply page: the cover, the description, the unit ────────────────────────────────────────
async function coverWalk(browser, tag) {
  await listed();
  for (const [w, h, phone, dark] of [[390, 844, true, false], [390, 844, true, true], [320, 640, true, false], [1280, 900, false, false], [1280, 900, false, true], [1440, 900, false, false], [1920, 1080, false, false]]) {
    const ctx = await context(browser, w, h, { phone, dark }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await applyReady(page);
    const m = await page.evaluate(() => {
      const g = document.querySelector('[data-listing-gallery]'); const c = g.querySelector('[data-gallery-cover]'); const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
      const bar = document.querySelector('[data-tenant-bar]').getBoundingClientRect(); const d = document.querySelector('[data-listing-description]'); const dr = d.getBoundingClientRect();
      const row = g.querySelector('[data-gallery-row]'); const ink = document.querySelector('.mp-ink').getBoundingClientRect();
      return { bleed: g.hasAttribute('data-bleed'), left: Math.round(r.left), right: Math.round(window.innerWidth - r.right), top: Math.round(r.top + window.scrollY - (bar.bottom + window.scrollY)), radius: cs.borderTopLeftRadius, shadow: cs.boxShadow, img: c.querySelector('img').complete,
        descAfterCover: c.nextElementSibling === d.parentElement, descGap: Math.round(dr.top - r.bottom), descBeforeRow: !row || dr.bottom <= row.getBoundingClientRect().top + 1, descLeft: Math.round(dr.left), descSpace: getComputedStyle(d).whiteSpace, links: d.querySelectorAll('a').length, text: d.textContent, aboveInk: dr.bottom <= ink.top, wide: document.documentElement.scrollWidth <= window.innerWidth };
    });
    if (phone) {
      assert.deepEqual([m.left, m.right], [0, 0], `${tag} ${w}: on a phone the cover runs from edge to edge`);
      assert.equal(m.top, 0, `${tag} ${w}: at the very top of the page, right under the bar`);
      assert.equal(m.radius, '0px', `${tag} ${w}: with square corners`); assert.equal(m.shadow, 'none');
    } else {
      assert.ok(m.left >= 16 && m.right >= 16, `${tag} ${w}: from 640px the cover keeps its frame inside the page (${m.left}, ${m.right})`);
      assert.notEqual(m.radius, '0px', `${tag} ${w}: with rounded corners`);
    }
    assert.ok(m.bleed && m.wide, `${tag} ${w}: nothing runs past the screen`);
    assert.ok(m.descAfterCover && m.descGap >= 0 && m.descGap <= 24 && m.descBeforeRow && m.aboveInk, `${tag} ${w}: the description sits right under the cover photo, before the other photos (${JSON.stringify([m.descAfterCover, m.descGap, m.descBeforeRow, m.aboveInk])})`);
    assert.ok(m.descLeft >= 16, `${tag} ${w}: the description keeps the page's gutter (${m.descLeft})`);
    assert.equal(m.text, ABOUT, `${tag} ${w}: as it was written`);
    assert.equal(m.descSpace, 'pre-line', `${tag} ${w}: its line breaks kept`); assert.equal(m.links, 0, `${tag} ${w}: and a link in it is plain text`);
    const ink = flat(await page.locator('.mp-ink').innerText());
    for (const fact of ['$2,600 per month', 'Available now', '2 bed + den', '1 bath', '750 sq ft', 'Parking included']) assert.ok(ink.includes(fact), `${tag} ${w}: the unit says ${fact} (${ink})`);
    assert.equal(flat(await page.locator('[data-parking-details]').innerText()), 'Parking: 1 underground spot, included', `${tag} ${w}: the parking details on a line of their own`);
    assert.doesNotMatch(await page.locator('body').innerText(), /deposit/i, `${tag} ${w}: no deposit is named on the apply page`);
    assert.deepEqual(await orphans(page), [], `${tag} ${w}: no line of the new words ends on one word`);
    if (w === 390 || w === 1280) await shot(page, `${tag}-${w}-${dark ? 'dark' : 'light'}-apply-cover`);
    assert.deepEqual(errors, [], `${tag} ${w}: no page error`);
    await ctx.close();
  }
  // With no photos the description still leads, and there is no gallery.
  await fake('/__fake/photos?listing=L1&n=0');
  const ctx = await context(browser, 390, 844, { phone: true }); const page = await ctx.newPage();
  await applyReady(page);
  assert.equal(await page.locator('[data-listing-gallery]').count(), 0, `${tag}: no photos, no gallery`);
  assert.ok(await page.evaluate(() => document.querySelector('[data-listing-description]').getBoundingClientRect().bottom <= document.querySelector('.mp-ink').getBoundingClientRect().top), `${tag}: and the description still comes first`);
  await ctx.close();
}

// ── an application: the numbers as typed, the offer to pay upfront, through to the landlord ─────
async function applyWalk(browser, tag) {
  await listed();
  const email = `priya.${tag}.${Date.now()}@example.com`;
  const ctx = await context(browser, 390, 844, { phone: true }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await applyReady(page);
  const start = page.getByRole('button', { name: 'Start fresh' }); if (await start.count()) await start.click();
  await page.getByLabel('Email').fill(email); await next(page);
  // A phone of her own: an applicant with another applicant's phone is folded as the same person (lib/duplicates.js).
  await fillName(page, 'Priya Sharma'); await pickDob(page, '1994-03-02'); await page.getByLabel('Phone').fill(tag === 'webkit' ? '6475550181' : '6475550182'); await next(page);
  await stepIs(page, 'Employment');
  await page.getByLabel('Employment type').selectOption('full-time'); await page.getByLabel('Job title').fill('Registered Nurse'); await page.getByLabel('Employer').fill('Sunnybrook Health Sciences Centre');
  // The income as it is typed: the dollar sign, the separators, the caret on its digit, the number pad.
  const income = page.getByLabel('Annual income before tax (CAD)');
  assert.equal(await income.getAttribute('inputmode'), 'numeric', `${tag}: the income opens the number pad`);
  assert.equal(await income.getAttribute('type'), 'text', `${tag}: a text field, so the amount can show formatted`);
  await income.click(); await page.keyboard.type('85000');
  assert.deepEqual(await caretOf(income), ['$85,000', 7, 7], `${tag}: 85000 reads $85,000 as it is typed, the caret at the end`);
  await income.evaluate((el) => el.setSelectionRange(2, 2)); await page.keyboard.type('1');
  assert.deepEqual(await caretOf(income), ['$815,000', 3, 3], `${tag}: a digit typed after the 8 lands there and the caret stays after it`);
  await page.keyboard.press('Backspace');
  assert.deepEqual(await caretOf(income), ['$85,000', 2, 2], `${tag}: deleting it puts the caret back`);
  await page.keyboard.type('k');
  assert.deepEqual(await caretOf(income), ['$85,000', 2, 2], `${tag}: a letter changes nothing and does not move the caret`);
  const net = page.getByLabel('Estimated after tax income (CAD per year)');
  assert.match(await net.inputValue(), /^\$\d{2},\d{3}$/, `${tag}: the estimate under it is formatted the same way`);
  assert.equal(await net.getAttribute('inputmode'), 'numeric');
  await next(page); await stepIs(page, 'Rental history');
  const rent = page.getByLabel('Current rent (CAD per month)');
  await rent.click(); await page.keyboard.type('2200');
  assert.equal(await rent.inputValue(), '$2,200', `${tag}: the rent paid now is formatted too`); assert.equal(await rent.getAttribute('inputmode'), 'numeric');
  await next(page); await stepIs(page, 'Your move');
  await page.getByLabel('Desired move in date').fill('2027-03-01');

  // The offer to pay rent upfront: optional, the tenant's own, never required.
  const offer = page.locator('select[data-field="prepayMonths"]');
  assert.equal(flat(await page.locator(`label[for="${await offer.getAttribute('id')}"]`).textContent()), 'Months of rent you can pay upfront (optional)', `${tag}: the question, marked optional`);
  assert.deepEqual(await offer.locator('option').allTextContents(), ['Choose', 'None', '1 month', '2 months', '3 months', '4 months', '5 months', '6 months', '12 months'], `${tag}: unanswered, None, 1 to 6, and 12`);
  assert.equal(await offer.inputValue(), '', `${tag}: unanswered until the tenant chooses`);
  assert.equal(await offer.locator('option', { hasText: 'None' }).getAttribute('value'), '0', `${tag}: None is an answer of its own, 0`);
  const said = flat(await offer.evaluate((el) => el.parentElement.innerText));
  assert.ok(said.includes(OFFER_NOTE), `${tag}: the words under it say it is the tenant's choice and that a landlord can't require it`);
  assert.doesNotMatch(said, /\bmust\b|\brequired\b|\bneed to\b/i, `${tag}: nothing says it is required`);
  await offer.scrollIntoViewIfNeeded(); await shot(page, `${tag}-390-apply-offer`);
  assert.deepEqual(await orphans(page), [], `${tag}: no line of the new words ends on one word at 390`);
  // Left unanswered, Continue goes on: it is not a required field.
  await next(page); await stepIs(page, 'Household and pets');
  await page.getByRole('button', { name: 'Back', exact: true }).click(); await stepIs(page, 'Your move');
  await page.locator('select[data-field="prepayMonths"]').selectOption('3');
  await next(page); await stepIs(page, 'Household and pets');
  const occupants = page.getByLabel('Total occupants');
  assert.equal(await occupants.getAttribute('inputmode'), 'numeric', `${tag}: a count opens the number pad`);
  await occupants.fill('2');
  await next(page); await next(page); await stepIs(page, 'Review');
  const review = flat(await page.locator('[id^="step-"]').innerText());
  assert.ok(says(review, 'Your offer Open to prepaying 3 months of rent'), `${tag}: the review says the offer in the tenant's own terms (${review.slice(0, 400)})`);
  assert.ok(says(review, '$85,000/yr'), `${tag}: and the income formatted`);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByText('Your application number').first().waitFor({ timeout: 60000 });
  await page.getByRole('heading', { level: 1, name: /You are all set/ }).waitFor({ timeout: 60000 });
  // What was stored: plain numbers, and the months offered.
  const app = (await rows('applications')).find((a) => a.email === email);
  assert.ok(app, `${tag}: the application reached the realtor's listing`);
  assert.deepEqual([app.annual_income, app.current_rent, app.number_of_occupants, app.prepay_months, app.full_name], [85000, 2200, '2', 3, 'Priya Sharma'], `${tag}: the amounts are stored as plain numbers and the offer as 3 months`);
  const link = (await rows('listing_applicants')).find((j) => j.application_id === app.id && j.listing_id === 'L1');
  assert.ok(link, `${tag}: linked to the listing`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();

  // The realtor's applicant view.
  const rctx = await context(browser, 1280, 900); const rp = await rctx.newPage();
  const rerrors = []; rp.on('pageerror', (e) => rerrors.push(e.message));
  await rp.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  const head = rp.locator(`[aria-controls="applicant-${link.id}-body"]`);
  await head.waitFor({ timeout: 60000 });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  const living = rp.locator(`[aria-controls="applicant-${link.id}-living"]`);
  await living.waitFor({ timeout: 15000 });
  if ((await living.getAttribute('aria-expanded')) !== 'true') await living.click();
  const card = flat(await rp.locator(`#applicant-${link.id}-living`).innerText());
  assert.ok(says(card, 'Offered by the tenant') && says(card, 'Open to prepaying 3 months of rent'), `${tag}: the realtor's applicant view shows the offer, as the tenant's own (${card})`);
  assert.doesNotMatch(card, /Can prepay|deposit|required/i, `${tag}: in the tenant's words, never as a deposit or a requirement`);
  await rp.locator(`#applicant-${link.id}-living`).scrollIntoViewIfNeeded(); await shot(rp, `${tag}-1280-applicant-offer`);

  // The landlord report: the page and the pasted text.
  const sent = await rp.evaluate(async () => { const r = await fetch('/api/listings/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) }); return { status: r.status, body: await r.json().catch(() => null) }; });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const text = await post(rp, '/api/listings/report-text', { listingId: 'L1' });
  assert.equal(text.status, 200, text.text.slice(0, 200));
  assert.match(JSON.parse(text.text).text || text.text, /Priya Sharma[^\n]*\n(?:[^\n]*\n)*?\s+Offered by the tenant: open to prepaying 3 months of rent/, `${tag}: the pasted text carries the offer under the applicant`);
  assert.ok((JSON.parse(text.text).text || text.text).split('\n').includes('The unit: $2,600 per month · 2 bed + den · Available now · 750 sq ft · Parking: 1 underground spot, included'), `${tag}: and the unit, as the report says it (${(JSON.parse(text.text).text || text.text).slice(0, 400)})`);
  // The landlord's page, in a tab of its own (the listing page keeps its own address in step).
  const lp = await rctx.newPage(); lp.on('pageerror', (e) => rerrors.push(e.message));
  await lp.goto(`/r/${sent.body.snapshot.token}`, { waitUntil: 'load', timeout: 120000 });
  const block = lp.locator('section.rl-card', { hasText: 'Priya Sharma' }).first();
  await block.waitFor({ timeout: 60000 });
  const report = flat(await block.innerText());
  assert.ok(says(report, 'Offered by the tenant Open to prepaying 3 months of rent'), `${tag}: the landlord report shows the offer, marked as the tenant's (${report.slice(0, 300)})`);
  const top = flat(await lp.locator('body').innerText());
  for (const fact of ['$2,600 per month', '2 bed + den', 'Available now', '750 sq ft', 'Parking: 1 underground spot, included']) assert.ok(says(top, fact), `${tag}: the report's unit says ${fact} (${top.slice(0, 300)})`);
  assert.doesNotMatch(top, /deposit/i, `${tag}: and names no deposit`);
  assert.doesNotMatch(top, /Can prepay/i);
  await block.scrollIntoViewIfNeeded(); await shot(lp, `${tag}-1280-report-offer`);
  assert.deepEqual(rerrors, [], `${tag}: no page error`);
  await rctx.close();
}

// ── the tenant profile: a first and a last name, the income with its monthly amount ─────────────
async function profileWalk(browser, tag) {
  await listed();
  const who = tag === 'webkit' ? 71 : 72;
  const { token } = await fake(`/__fake/tenant?who=${who}&facts=full&personal=1`);
  const emailOf = `m.castellanos${who}@outlook.com`;
  const stored = async () => (await rows('tenant_profiles')).find((r) => r.email === emailOf);
  const signIn = async (w, h, opts) => { const ctx = await context(browser, w, h, opts); await ctx.addCookies([{ name: 'rl_tenant', value: encodeURIComponent(token), url: BASE, httpOnly: true, sameSite: 'Lax' }]); return ctx; };
  const openProfile = async (page) => { await page.goto('/my-application', { waitUntil: 'load', timeout: 120000 }); await page.locator('[data-section="contact"]').waitFor({ timeout: 60000 }); await page.locator('[data-vault-documents]').waitFor({ timeout: 30000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.evaluate(() => document.fonts.ready); };
  assert.equal((await stored()).facts.firstName, undefined, `${tag}: the stored profile has one full name and no parts yet`);

  for (const [w, h, phone, dark, first] of [[390, 844, true, false, true], [390, 844, true, true, false], [1280, 900, false, false, false], [1280, 900, false, true, false], [320, 640, true, false, false], [1440, 900, false, false, false], [1920, 1080, false, false, false]]) {
    const ctx = await signIn(w, h, { phone, dark }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await openProfile(page);
    // The name: two fields, the stored full name split at its last space.
    await page.locator('[data-section-edit="contact"]').click();
    const form = page.locator('[data-section-form="contact"]');
    await form.waitFor({ timeout: 15000 });
    const firstName = form.locator('input[data-field="firstName"]'); const lastName = form.locator('input[data-field="lastName"]');
    assert.equal(await form.locator('input[data-field="fullName"]').count(), 0, `${tag} ${w}: the one full name field is gone`);
    assert.deepEqual([flat(await page.locator(`label[for="${await firstName.getAttribute('id')}"]`).textContent()), flat(await page.locator(`label[for="${await lastName.getAttribute('id')}"]`).textContent())], ['First name*', 'Last name*'], `${tag} ${w}: First name and Last name, both required`);
    assert.deepEqual([await firstName.getAttribute('autocomplete'), await lastName.getAttribute('autocomplete')], ['given-name', 'family-name']);
    if (first) {
      assert.deepEqual([await firstName.inputValue(), await lastName.inputValue()], ['Maximiliano Castellanos', 'Ruiz'], `${tag}: a stored full name is split at its last space`);
      await firstName.fill(''); await lastName.fill('');
      await form.locator('[data-section-save="contact"]').click();
      await page.getByText('Your name is required.').first().waitFor({ timeout: 15000 });
      // A first name alone is not saved either: both parts, as the apply form asks.
      await firstName.fill('Maya');
      await form.locator('[data-section-save="contact"]').click();
      await page.getByText('Your last name is required.').first().waitFor({ timeout: 15000 });
      assert.equal((await stored()).facts.fullName, 'Maximiliano Castellanos Ruiz', `${tag}: the stored name is not rewritten by a save that was refused`);
      await lastName.fill('Okafor Lee');
      await form.locator('[data-section-save="contact"]').click();
      await form.waitFor({ state: 'detached', timeout: 30000 });
      const facts = (await stored()).facts;
      assert.deepEqual([facts.firstName, facts.lastName, facts.fullName], ['Maya', 'Okafor Lee', 'Maya Okafor Lee'], `${tag}: the two parts are stored and the full name is rebuilt from them`);
      assert.ok(flat(await page.locator('[data-section="contact"]').innerText()).includes('Maya Okafor Lee'), `${tag}: the profile reads First Last`);
      await page.locator('[data-section-edit="contact"]').click(); await form.waitFor({ timeout: 15000 });
    }
    assert.deepEqual([await firstName.inputValue(), await lastName.inputValue()], ['Maya', 'Okafor Lee'], `${tag} ${w}: the form opens with the two parts`);
    assert.deepEqual(await orphans(page), [], `${tag} ${w}: no line of the new words ends on one word (the name)`);
    await page.locator('[data-section="contact"]').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -90));
    if (w === 390 || w === 1280) await shot(page, `${tag}-${w}-${dark ? 'dark' : 'light'}-profile-name`);
    await form.getByRole('button', { name: 'Cancel' }).click();

    // The income: formatted as it is typed, the monthly amount under it.
    await page.locator('[data-section-edit="employment"]').click();
    const work = page.locator('[data-section-form="employment"]'); await work.waitFor({ timeout: 15000 });
    const income = work.locator('input[data-field="annualIncome"]');
    assert.equal(await income.getAttribute('inputmode'), 'numeric', `${tag} ${w}: the income opens the number pad`);
    const under = work.locator('[data-field-under="annualIncome"]');
    if (first) {
      assert.equal(await income.inputValue(), '$118,000', `${tag}: the stored income shows formatted`);
      assert.equal(flat(await under.innerText()), 'About $9,833 a month', `${tag}: with the monthly amount under it`);
      await income.fill(''); assert.equal(await under.count(), 0, `${tag}: no line with no amount`);
      await income.click(); await page.keyboard.type('85000');
      assert.deepEqual(await caretOf(income), ['$85,000', 7, 7], `${tag}: formatted while it is typed, the caret at the end`);
      assert.equal(flat(await under.innerText()), 'About $7,083 a month', `${tag}: and the monthly amount follows each key`);
      await income.evaluate((el) => el.setSelectionRange(3, 3)); await page.keyboard.type('9');
      assert.deepEqual(await caretOf(income), ['$859,000', 4, 4], `${tag}: the caret stays on its digit in the middle`);
      await page.keyboard.press('Backspace');
      assert.equal(await under.evaluate((el) => getComputedStyle(el).fontSize) <= await income.evaluate((el) => getComputedStyle(el).fontSize), true);
      await work.locator('[data-section-save="employment"]').click();
      await work.waitFor({ state: 'detached', timeout: 30000 });
      assert.equal((await stored()).facts.annualIncome, '85000', `${tag}: the stored income is the plain number`);
      await page.locator('[data-section-edit="employment"]').click(); await work.waitFor({ timeout: 15000 });
    }
    assert.equal(await income.inputValue(), '$85,000'); assert.equal(flat(await under.innerText()), 'About $7,083 a month', `${tag} ${w}: the monthly amount under the income`);
    assert.deepEqual(await orphans(page), [], `${tag} ${w}: no line of the new words ends on one word (the income)`);
    await income.scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -160));
    if (w === 390 || w === 1280) await shot(page, `${tag}-${w}-${dark ? 'dark' : 'light'}-profile-income`);
    assert.deepEqual(errors, [], `${tag} ${w}: no page error`);
    await ctx.close();
  }

  // An application made with the profile carries the name as First Last, and starts the question
  // about paying upfront from the offer on the profile (3 months); the tenant makes it 6, then
  // chooses None: an explicit no, stored as 0, which the profile's offer never stands in for.
  const ctx = await signIn(390, 844, { phone: true }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await applyReady(page);
  await page.locator('[data-one-tap-apply]').click();
  await stepIs(page, 'Review');
  let review = flat(await page.locator('[id^="step-"]').innerText());
  assert.ok(says(review, 'Full name Maya Okafor Lee'), `${tag}: the application's name is First Last (${review.slice(0, 200)})`);
  assert.ok(says(review, 'Your offer Open to prepaying 3 months of rent'), `${tag}: the question starts from the offer on the profile`);
  await page.locator('[id^="step-"]').getByRole('button', { name: 'Edit' }).nth(4).click(); await stepIs(page, 'Your move');
  assert.equal(await page.locator('select[data-field="prepayMonths"]').inputValue(), '3');
  await page.locator('select[data-field="prepayMonths"]').selectOption('6');
  await next(page); await stepIs(page, 'Review');
  review = flat(await page.locator('[id^="step-"]').innerText());
  assert.ok(says(review, 'Your offer Open to prepaying 6 months of rent'));
  await page.locator('[id^="step-"]').getByRole('button', { name: 'Edit' }).nth(4).click(); await stepIs(page, 'Your move');
  assert.equal(await page.locator('select[data-field="prepayMonths"]').inputValue(), '6');
  await page.locator('select[data-field="prepayMonths"]').selectOption({ label: 'None' });
  await next(page); await stepIs(page, 'Review');
  review = flat(await page.locator('[id^="step-"]').innerText());
  assert.doesNotMatch(review, /Your offer Open|Open to prepaying/i, `${tag}: with None chosen the review shows no offer`);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: /You are all set, Maya/ }).waitFor({ timeout: 60000 });
  const app = (await rows('applications')).filter((a) => a.email === emailOf).pop();
  assert.deepEqual([app.full_name, app.prepay_months], ['Maya Okafor Lee', 0], `${tag}: the application holds First Last and its own answer, None, stored as 0`);
  assert.equal('firstName' in app || 'first_name' in app, false, `${tag}: an application keeps the one full name`);
  assert.equal((await stored()).prepay_months, 3, `${tag}: the offer on the profile is not changed by an application`);
  assert.equal('prepayMonths' in (await stored()).facts && (await stored()).facts.prepayMonths !== '', false, `${tag}: and the answer is never kept in the profile's facts`);
  const link = (await rows('listing_applicants')).find((j) => j.application_id === app.id && j.listing_id === 'L1');
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();

  // The realtor's listing and the landlord report: First Last, and no offer at all: the applicant
  // chose None, so the 3 months on the profile show nowhere.
  const rctx = await context(browser, 1280, 900); const rp = await rctx.newPage();
  await rp.goto('/listing/L1', { waitUntil: 'load', timeout: 120000 });
  const head = rp.locator(`[aria-controls="applicant-${link.id}-body"]`);
  await head.waitFor({ timeout: 60000 });
  assert.ok(flat(await head.innerText()).includes('Maya Okafor Lee'), `${tag}: the realtor's listing reads First Last`);
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  const body = rp.locator(`#applicant-${link.id}-body`);
  const living = rp.locator(`[aria-controls="applicant-${link.id}-living"]`);
  await living.waitFor({ timeout: 15000 });
  if ((await living.getAttribute('aria-expanded')) !== 'true') await living.click();
  await rp.locator(`#applicant-${link.id}-living`).waitFor({ timeout: 15000 });
  assert.doesNotMatch(flat(await body.innerText()), /Offered by the tenant|Open to prepaying/i, `${tag}: the realtor's applicant view shows no offer after None`);
  const sent = await rp.evaluate(async () => { const r = await fetch('/api/listings/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) }); return { status: r.status, body: await r.json().catch(() => null) }; });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const lp = await rctx.newPage();
  await lp.goto(`/r/${sent.body.snapshot.token}`, { waitUntil: 'load', timeout: 120000 });
  const block = lp.locator('section.rl-card', { hasText: 'Maya Okafor Lee' }).first();
  await block.waitFor({ timeout: 60000 });
  const report = flat(await block.innerText());
  assert.ok(report.includes('Maya Okafor Lee'), `${tag}: the landlord report reads First Last`);
  assert.doesNotMatch(report, /Offered by the tenant|Open to prepaying/i, `${tag}: None on the application: the landlord report never shows the profile's 3 months (${report.slice(0, 300)})`);
  const pasted = await post(rp, '/api/listings/report-text', { listingId: 'L1' });
  assert.equal(pasted.status, 200, pasted.text.slice(0, 200));
  const maya = (JSON.parse(pasted.text).text || pasted.text).split(/\n(?=\d+\. )/).find((b) => b.includes('Maya Okafor Lee')) || '';
  assert.ok(maya, `${tag}: the pasted text lists the applicant`); assert.doesNotMatch(maya.split('\n\n')[0], /prepay/i, `${tag}: and says nothing about prepaying under them`);
  const pdf = await rp.evaluate(async () => { const r = await fetch('/api/listings/report-pdf?listingId=L1'); return { status: r.status, type: r.headers.get('content-type'), bytes: (await r.arrayBuffer()).byteLength }; });
  assert.ok(pdf.status === 200 && /pdf/.test(pdf.type) && pdf.bytes > 2000, `${tag}: the PDF is made from the same report (${JSON.stringify(pdf)})`);
  await rctx.close();
}

// ── before db/030 has run: the apply page asks nothing about paying upfront ─────────────────────
async function beforeWalk(browser, tag) {
  await fake('/__fake/state?feedback=0&details=1&unit=reset&listing=L1&pets=yes'); await fake('/__fake/photos?listing=L1&n=0');
  const ctx = await context(browser, 390, 844, { phone: true }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await applyReady(page);
  assert.equal(await page.locator('[data-listing-description]').count(), 0, `${tag}: before db/030 the apply page has no description`);
  const start = page.getByRole('button', { name: 'Start fresh' }); if (await start.count()) await start.click();
  await page.getByLabel('Email').fill(`before.${tag}@example.com`); await next(page);
  await fillName(page, 'Before Migration'); await pickDob(page, '1990-05-05'); await page.getByLabel('Phone').fill('4165550199'); await next(page);
  await page.getByLabel('Job title').fill('Analyst'); await page.getByLabel('Employer').fill('Example Co'); await page.getByLabel('Annual income before tax (CAD)').fill('70000'); await next(page);
  await next(page); await stepIs(page, 'Your move');
  assert.equal(await page.locator('select[data-field="prepayMonths"]').count(), 0, `${tag}: and asks nothing about paying upfront`);
  await page.getByLabel('Desired move in date').fill('2027-03-01'); await next(page); await next(page); await next(page); await stepIs(page, 'Review');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: /You are all set/ }).waitFor({ timeout: 60000 });
  const app = (await rows('applications')).find((a) => a.email === `before.${tag}@example.com`);
  assert.ok(app && !('prepay_months' in app) && app.annual_income === 70000, `${tag}: the application is saved as before, with no column the database does not have`);
  assert.deepEqual(errors, [], `${tag}: no page error`);
  await ctx.close();
  await fake('/__fake/state?feedback=1&unit=reset&listing=L1');
}

// FEEDBACK_ONLY=cover,apply... runs those parts alone (for working on one); unset, all of them.
const ONLY = String(process.env.FEEDBACK_ONLY || '').split(',').filter(Boolean);
const PARTS = [['cover', 'the apply page with a cover', coverWalk], ['apply', 'an application with an offer', applyWalk], ['profile', 'the tenant profile', profileWalk], ['before', 'before db/030', beforeWalk]];
async function walk(type, launch, tag) {
  const browser = await type.launch(launch);
  try {
    for (const [key, step, part] of PARTS) { if (ONLY.length && !ONLY.includes(key)) continue; walkStep(step); await part(browser, tag); }
  } finally { await browser.close(); }
}

test('listing details from realtor feedback on the tenant side in WebKit', async () => { requireWebkit(); await walk(pw.webkit, {}, 'webkit'); });
test('listing details from realtor feedback on the tenant side in Chrome', { skip: haveChrome ? false : 'Chrome binary absent' }, () => walk(pw.chromium, { executablePath: chromeBin }, 'chrome'));
