// The name in two fields and the date of birth in three selects, walked in WebKit and in Chrome on
// the real apply form, the invite card, a co applicant's own form and the realtor's listing page,
// over the fake stack in production (components/apply/fields.js DobField,
// components/apply/birthDate.js, lib/tenantProfile.js nameFromForm, db/038-name-parts.sql).
//   0. the fields: First name and Last name, one under the other at 320 and 390 and side by side
//      on a desktop; Month, Day and Year, three real selects in one row at every width with
//      nothing chosen; each drawn as the fields beside it are (the height, the border, the corner,
//      the paper, the face and its size), in line with them at both edges, the longest month
//      inside its field; the move in date on the same form is a field of the same height; and no
//      line of the step breaks to one word or a few
//   1. the selects: the months by name, the days that follow the month and the leap years, the
//      day alone cleared when it no longer exists, and the years from the youngest age the rule
//      admits back a hundred, newest first
//   2. a tenant applies with a first name with an accent and a last name of three words: the date
//      never leaves the page, the record holds the two parts beside the full name they make, and
//      the realtor reads the full name exactly as before
//   3. a clean credit report in that name is kept as the applicant's own: the name on it still
//      matches the application
//   4. a co applicant invited by first and last name, before db/038 has run (the full name alone
//      is stored and nothing breaks) and after it (the two parts beside it); their own form opens
//      on both fields, takes the date from the selects, and the realtor reads their full name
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
import { pickDob, dobShown } from '../helpers/dob.mjs';
import { INVITE_TOKEN } from './fixture.mjs';
import { passPrescreen } from '../helpers/prescreen.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3217; const BASE = process.env.NAME_BIRTH_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.NAME_BIRTH_BASE) return;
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
  if (!process.env.NAME_BIRTH_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = walkTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const rows = async (table) => (await T.fake(`/__fake/rows?table=${table}`)).rows;
const shot = async (page, name, sel = null) => { if (!SHOTS) return; if (sel) await page.locator(sel).first().screenshot({ path: `${SHOTS}/${name}.png` }); else await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const next = async (page) => { await page.getByRole('button', { name: 'Continue', exact: true }).click(); await page.waitForTimeout(200); };
const stepIs = (page, title) => page.locator('.mp-step').filter({ hasText: title }).waitFor({ timeout: 15000 });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const options = (page, key) => page.locator(`[data-dob="${key}"] option`).allTextContents();
const first = (page) => page.getByLabel(/^First name/);
const last = (page) => page.getByLabel(/^Last name/);

// The apply form at its About you step, for a person who has typed nothing yet.
async function aboutYou(page, email) {
  await T.open(page, `/apply/${INVITE_TOKEN}`); await page.locator('.mp-ink').waitFor({ timeout: 60000 }); await passPrescreen(page);
  const start = page.getByRole('button', { name: 'Start fresh' }); if (await start.count()) await start.click();
  await page.getByLabel('Email').fill(email); await next(page); await stepIs(page, 'About you');
  await T.settle(page);
}
// How each field of the open step is drawn, and where: one entry a field, in the page's order.
const drawn = (page) => page.evaluate(() => [...document.querySelectorAll('.mp-form .mp-input')].map((el) => {
  const r = el.getBoundingClientRect(); const c = getComputedStyle(el);
  return {
    what: el.dataset.dob || el.dataset.field || el.type, tag: el.tagName, left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10, top: Math.round(r.top * 10) / 10, height: Math.round(r.height * 10) / 10,
    look: [c.borderTopWidth, c.borderBottomWidth, c.borderLeftWidth, c.borderRightWidth, c.borderTopStyle, c.borderTopColor, c.borderTopLeftRadius, c.borderBottomRightRadius, c.backgroundColor, c.fontSize, c.fontFamily, c.fontWeight].join(' | '),
    ink: c.color, quiet: getComputedStyle(el, '::placeholder').color,
    padY: [c.paddingTop, c.paddingBottom], padX: [c.paddingLeft, c.paddingRight], appearance: c.appearance || c.webkitAppearance, image: c.backgroundImage,
    // The widest words the field may hold, measured in its own face, against the room inside it.
    room: Math.floor(el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)),
    widest: el.tagName === 'SELECT' ? Math.ceil(Math.max(...[...el.options].map((o) => { const x = document.createElement('canvas').getContext('2d'); x.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return x.measureText(o.textContent).width; }))) : 0,
  };
}));

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  // Each engine has its own people: the server is one, and one phone on a listing is one person.
  const n = tag === 'wk' ? 1 : 2;
  const WHO = { first: 'José', last: 'van der Berg', full: 'José van der Berg', email: `jose.${tag}@example.com`, phone: `43755502${n}1` };
  const EARLY = { first: 'Siobhán', last: "O'Brien", full: "Siobhán O'Brien", email: `siobhan.${tag}@example.com` };
  const PARTY = { first: 'Anne', last: 'Smith Jones', full: 'Anne Smith Jones', email: `anne.${tag}@example.com` };
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const invite = await fetch(`${BASE}/api/listings/invite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L1' }) });
    assert.equal(invite.status, 200, 'the listing has its apply link');
    assert.equal((await T.fake('/__fake/checks?on=1')).on, true);

    // ── 0. The fields, at 320, 390 and on a desktop ──
    walkStep(`${tag}: the fields line up`);
    for (const w of [320, 390, 1440]) {
      const c = await T.context(browser, w); const p = await c.newPage(); watch(p);
      await aboutYou(p, `lines.${tag}.${w}@example.com`);
      const f = await drawn(p); const by = Object.fromEntries(f.map((x) => [x.what, x]));
      assert.deepEqual(f.map((x) => `${x.tag}:${x.what}`), ['INPUT:firstName', 'INPUT:lastName', 'SELECT:month', 'SELECT:day', 'SELECT:year', 'INPUT:tel'], `${tag} ${w}: First name, Last name, then Month, Day and Year as real selects, then the phone`);
      const phone = by.tel;
      // Drawn as the field beside them: the phone, which this work did not touch.
      for (const x of f) {
        assert.equal(x.height, phone.height, `${tag} ${w}: ${x.what} is as tall as the phone field`);
        assert.equal(x.look, phone.look, `${tag} ${w}: ${x.what} has the phone field's border, corner, paper, face and size`);
        assert.equal(x.padY[0], x.padY[1], `${tag} ${w}: ${x.what} has the same room above its words as below, so they sit on its middle line`);
      }
      assert.equal(phone.height, 44);
      // Nothing chosen reads in the grey of the other fields' placeholders.
      for (const k of ['month', 'day', 'year']) assert.equal(by[k].ink, phone.quiet, `${tag} ${w}: ${k}, with nothing chosen, is the colour of a placeholder`);
      for (const k of ['month', 'day', 'year']) {
        assert.equal(by[k].appearance, 'none', `${tag} ${w}: ${k} shows none of the engine's own select`);
        assert.equal(by[k].image, 'none', `${tag} ${w}: ${k} draws no arrow of its own`);
        assert.ok(by[k].widest <= by[k].room, `${tag} ${w}: the widest ${k} (${by[k].widest}px) fits inside its field (${by[k].room}px)`);
      }
      // One row, in order, edge to edge with the fields above and below.
      assert.ok(by.month.top === by.day.top && by.day.top === by.year.top, `${tag} ${w}: Month, Day and Year share one row`);
      assert.ok(by.month.right < by.day.left && by.day.right < by.year.left, `${tag} ${w}: in that order`);
      assert.equal(by.month.left, phone.left, `${tag} ${w}: the row starts at the fields' left edge`);
      assert.equal(by.year.right, phone.right, `${tag} ${w}: and ends at their right edge`);
      assert.equal(by.firstName.left, phone.left);
      assert.equal(by.lastName.right, phone.right);
      if (w >= 480) {
        assert.equal(by.firstName.top, by.lastName.top, `${tag} ${w}: First name and Last name side by side`);
        assert.ok(by.firstName.right < by.lastName.left);
        assert.equal(Math.round(by.firstName.right - by.firstName.left), Math.round(by.lastName.right - by.lastName.left), `${tag} ${w}: of one width`);
      } else {
        assert.ok(by.lastName.top > by.firstName.top + by.firstName.height, `${tag} ${w}: Last name under First name`);
        assert.deepEqual([by.firstName.left, by.firstName.right], [by.lastName.left, by.lastName.right], `${tag} ${w}: each the full width`);
        assert.equal(by.firstName.right, phone.right);
      }
      // The labels and the words under them.
      assert.deepEqual(await p.locator('.mp-form .mp-label').allTextContents(), ['First name*', 'Last name*', 'Date of birth*', 'Phone*'], `${tag} ${w}: both names and the date marked required`);
      assert.deepEqual(await dobShown(p), { month: '', day: '', year: '' }, `${tag} ${w}: nothing is chosen`);
      assert.deepEqual([(await options(p, 'month'))[0], (await options(p, 'day'))[0], (await options(p, 'year'))[0]], ['Month', 'Day', 'Year'], `${tag} ${w}: each says what it is`);
      assert.match(flat(await p.locator('.mp-form .mp-note').first().innerText()), /^You must be 18 or over to apply on your own in Ontario, or 16 or 17 if you have withdrawn from parental control\. The date stays on this device\.$/, `${tag} ${w}: the words under the date are as they were`);
      assert.equal(await p.locator('.mp-form input[type="date"]').count(), 0, `${tag} ${w}: no date field of the engine's own is left on the step`);
      assert.deepEqual(pageProblems(await readPage(p)), [], `${tag} ${w}: the lines of the step`);
      await shot(p, `fields-${tag}-${w}-empty`, '.mp-card:has(.mp-form)');
      // Filled: the same edges, and the longest month inside its field.
      await first(p).fill('Maximiliano'); await last(p).fill('Castellanos Ruiz'); await pickDob(p, '1991-09-28'); await p.getByLabel('Phone').fill('4165550142');
      const g = await drawn(p);
      for (const x of g) assert.equal(x.ink, g[g.length - 1].ink, `${tag} ${w}: ${x.what}, filled, is the colour of the phone number typed beside it`);
      assert.deepEqual(g.map((x) => [x.left, x.right, x.top - g[0].top, x.height]), f.map((x) => [x.left, x.right, x.top - f[0].top, x.height]), `${tag} ${w}: no field moves or grows when it is filled`);
      await shot(p, `fields-${tag}-${w}-filled`, '.mp-card:has(.mp-form)');
      // The other date of the form: a field of the same height and look, on the same edges.
      await next(p); await p.getByLabel('Job title').fill('Analyst'); await p.getByLabel('Employer').fill('Example Co'); await p.getByLabel('Annual income before tax (CAD)').fill('70000'); await next(p); await next(p); await stepIs(p, 'Your move');
      const move = (await drawn(p)).find((x) => x.what === 'date');
      assert.ok(move, `${tag} ${w}: the move in date is on its step`);
      assert.deepEqual([move.height, move.left, move.right, move.padY[0] === move.padY[1]], [phone.height, phone.left, phone.right, true], `${tag} ${w}: the move in date is as tall and as wide as the fields of the step before`);
      assert.equal(move.look, phone.look, `${tag} ${w}: and drawn as they are`);
      await c.close();
    }

    // ── 1. The selects ──
    walkStep(`${tag}: the selects`);
    const phoneCtx = await T.context(browser, 390, { phone: true, height: 844 }); const tenant = await phoneCtx.newPage(); watch(tenant);
    await aboutYou(tenant, WHO.email);
    assert.deepEqual((await options(tenant, 'month')).slice(1), MONTHS, `${tag}: the months by name, January to December`);
    const year = Number(await tenant.evaluate(() => new Date().getFullYear()));
    const years = (await options(tenant, 'year')).slice(1).map(Number);
    assert.deepEqual([years[0], years[years.length - 1], years.length], [year - 16, year - 116, 101], `${tag}: the years from the youngest age Ontario admits, back a hundred`);
    assert.deepEqual(years, [...years].sort((a, b) => b - a), `${tag}: newest first`);
    assert.equal((await options(tenant, 'day')).length - 1, 31, `${tag}: 31 days while no month is chosen`);
    const sel = (k) => tenant.locator(`[data-dob="${k}"]`);
    await sel('month').selectOption({ label: 'January' }); await sel('day').selectOption('31'); await sel('year').selectOption('1990');
    await sel('month').selectOption({ label: 'April' });
    assert.deepEqual(await dobShown(tenant), { month: '4', day: '', year: '1990' }, `${tag}: the 31st is cleared for April, and only the day`);
    assert.equal((await options(tenant, 'day')).length - 1, 30);
    await sel('month').selectOption({ label: 'February' });
    assert.equal((await options(tenant, 'day')).length - 1, 28, `${tag}: February of 1990 has 28 days`);
    await sel('year').selectOption('2004');
    assert.equal((await options(tenant, 'day')).length - 1, 29, `${tag}: February of 2004 has 29`);
    await sel('day').selectOption('29'); await sel('year').selectOption('2001');
    assert.deepEqual(await dobShown(tenant), { month: '2', day: '', year: '2001' }, `${tag}: the 29th is cleared for a year that is not a leap year`);
    // Leaving the three with one still open asks for the date; moving between them does not.
    await sel('month').focus(); await sel('day').focus(); await tenant.waitForTimeout(150);
    assert.equal(await tenant.locator('.mp-form .mp-alert').count(), 0, `${tag}: no complaint while the focus moves between the three`);
    await tenant.getByLabel('Phone').focus();
    await tenant.locator('.mp-form .mp-alert').filter({ hasText: 'Date of birth is required.' }).waitFor({ timeout: 10000 });
    // Continue with a name half typed asks for the other half.
    await first(tenant).fill(WHO.first); await pickDob(tenant, '1990-05-05'); await tenant.getByLabel('Phone').fill(WHO.phone);
    await next(tenant);
    await tenant.locator('.mp-form .mp-alert').filter({ hasText: 'Last name is required.' }).waitFor({ timeout: 10000 });
    assert.equal(await tenant.locator('.mp-step').filter({ hasText: 'About you' }).count(), 1, `${tag}: the step waits for the last name`);

    // ── 2. Applying ──
    walkStep(`${tag}: applying`);
    await last(tenant).fill(WHO.last);
    assert.deepEqual(await dobShown(tenant), { month: '5', day: '5', year: '1990' });
    await next(tenant);
    await tenant.getByLabel('Job title').fill('Analyst'); await tenant.getByLabel('Employer').fill('Example Co'); await tenant.getByLabel('Annual income before tax (CAD)').fill('70000'); await next(tenant);
    await next(tenant); await stepIs(tenant, 'Your move');
    await tenant.getByLabel('Desired move in date').fill('2027-03-01'); await next(tenant); await next(tenant); await next(tenant); await stepIs(tenant, 'Review');
    const review = flat(await tenant.locator('[id^="step-"]').innerText());
    assert.ok(review.toLowerCase().includes(`full name ${WHO.full}`.toLowerCase()), `${tag}: the review reads the full name (${review.slice(0, 160)})`);
    assert.ok(/age of majority Age requirement met/i.test(review), `${tag}: and the age answer, never the date`);
    const [sent] = await Promise.all([tenant.waitForRequest((r) => r.url().endsWith('/api/generate') && r.method() === 'POST'), tenant.getByRole('button', { name: 'Submit', exact: true }).click()]);
    const body = sent.postDataJSON();
    assert.deepEqual([body.firstName, body.lastName, body.fullName], [WHO.first, WHO.last, WHO.full], `${tag}: the form sends the two parts and the full name they make`);
    assert.equal('dateOfBirth' in body || 'age' in body, false, `${tag}: the date of birth stays on the device`);
    assert.doesNotMatch(sent.postData(), /1990-05-05|"1990"/, `${tag}: no part of the date is in what was sent`);
    assert.equal(body.ageConfirmed, true, `${tag}: only the answer travels`);
    const made = await (await sent.response()).json();
    await tenant.getByRole('heading', { level: 1, name: `You are all set, ${WHO.first}.` }).waitFor({ timeout: 60000 });
    const view = await (await fetch(`${BASE}/api/application/manage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ applicationNumber: made.applicationNumber, ownerToken: made.ownerToken, action: 'view' }) })).json();
    assert.deepEqual([view.profile.tenant.fullName, view.profile.tenant.firstName, view.profile.tenant.lastName], [WHO.full, WHO.first, WHO.last], `${tag}: the record holds the full name and the two parts beside it`);
    assert.equal(view.profile.tenant.fullName, `${WHO.first} ${WHO.last}`, `${tag}: first name, one space, last name`);
    assert.equal(JSON.stringify(view).includes('1990'), false, `${tag}: no date of birth in the record`);
    const app = (await rows('applications')).filter((a) => a.email === WHO.email).pop();
    assert.equal(app.full_name, WHO.full, `${tag}: the applications row reads the full name exactly`);
    assert.equal('first_name' in app || 'last_name' in app || 'firstName' in app, false, `${tag}: and holds no column of its own for the parts`);
    const link = (await rows('listing_applicants')).find((j) => j.application_id === app.id);
    assert.ok(link, `${tag}: the applicant is on the listing`);

    // The realtor reads the full name, as before.
    const desk = await T.context(browser, 1440); const page = await desk.newPage(); watch(page);
    await T.applicant(page, link.id);
    await page.getByText(WHO.full, { exact: true }).first().waitFor({ timeout: 30000 });
    assert.equal(await page.getByText(`${WHO.first} van der`, { exact: true }).count(), 0);
    await shot(page, `realtor-${tag}-1440`);

    // ── 3. A clean credit report in that name ──
    walkStep(`${tag}: the credit report's name`);
    const uploader = await phoneCtx.newPage(); watch(uploader);
    await T.upload(uploader, link.id, await T.report('clean', `credit (${WHO.full}).pdf`));
    await T.applicant(page, link.id);
    assert.match(flat(await page.locator(`#checklist-${link.id} [data-credit-row="shared"]`).innerText()), /^credit shared by applicant/, `${tag}: the report is kept as the applicant's own, so the name on it matched`);
    const check = (await T.fake('/__fake/checks')).rows.filter((r) => r.link_id === link.id);
    assert.equal(check.length, 1, `${tag}: one edit check for the one upload`);
    assert.equal(check[0].result, 'no_signs');
    assert.doesNotMatch(String(check[0].mismatch || ''), /name/, `${tag}: the edit check finds no name that differs`);
    const seen = await T.block(page, link.id);
    assert.deepEqual(seen.results, ['No signs of editing found']);
    assert.equal(seen.notes.some((x) => /^Name/.test(x)), false, `${tag}: and says nothing about the name (${seen.notes.join(', ')})`);
    await uploader.close();

    // ── 4. A co applicant, before db/038 and after it ──
    walkStep(`${tag}: a co applicant by first and last name`);
    const card = tenant.locator('[data-parties-card]'); await card.waitFor({ timeout: 60000 });
    const inviteParty = async (who) => {
      await card.getByRole('button', { name: /co applicant|Invite someone else/i }).first().click();
      const form = card.locator('[data-invite-form]'); await form.waitFor({ timeout: 15000 });
      const b = await form.locator('.mp-input').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.field || el.type, Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.height)]; }));
      assert.deepEqual(b.map((x) => x[0]), ['partyFirstName', 'partyLastName', 'email'], `${tag}: their first name, their last name, their email`);
      assert.ok(b[1][3] > b[0][3] && b[0][1] === b[1][1] && b[0][2] === b[2][2] && b[0][4] === b[2][4], `${tag}: one under the other at 390, on the email's edges and of its height`);
      await card.getByLabel(/^Their first name/).fill(who.first);
      await card.getByLabel('Their email').fill(who.email);
      await card.getByRole('button', { name: 'Send the invite' }).click();
      await card.locator('.mp-alert').filter({ hasText: 'Their last name.' }).waitFor({ timeout: 15000 });
      await card.getByLabel(/^Their last name/).fill(who.last);
      await card.getByRole('button', { name: 'Send the invite' }).click();
      await card.locator('li').filter({ hasText: who.full }).waitFor({ timeout: 30000 });
      return (await T.fake(`/__fake/parties?app=${app.id}`)).find((x) => x.email === who.email);
    };
    assert.equal((await T.fake('/__fake/state?names=0')) != null, true);
    const early = await inviteParty(EARLY);
    assert.equal(early.full_name, EARLY.full, `${tag}: before db/038 the full name is stored, the accent and the apostrophe with it`);
    assert.equal('first_name' in early || 'last_name' in early, false, `${tag}: and no column that is not there yet`);
    assert.deepEqual(errors, [], `${tag}: nothing broke before db/038`);
    await T.fake('/__fake/state?names=1');
    const party = await inviteParty(PARTY);
    assert.deepEqual([party.full_name, party.first_name, party.last_name], [PARTY.full, PARTY.first, PARTY.last], `${tag}: after db/038 the two parts are stored beside the full name`);
    // Their own form: both fields filled from what was stored, the date from the selects.
    const token = (await T.mailTo(PARTY.email)).map((x) => String(x.text).match(/\/party\/([A-Z2-9]{32})/)).find(Boolean)[1];
    const theirs = await phoneCtx.newPage(); watch(theirs);
    await T.open(theirs, `/party/${token}`); await theirs.locator('#party-step-1').waitFor({ timeout: 60000 });
    assert.deepEqual([await first(theirs).inputValue(), await last(theirs).inputValue()], [PARTY.first, PARTY.last], `${tag}: a last name of two words opens whole in its own field`);
    assert.deepEqual(await dobShown(theirs), { month: '', day: '', year: '' }, `${tag}: nothing chosen for their date of birth`);
    assert.equal(await theirs.locator('input[type="date"]').count(), 0);
    assert.deepEqual(pageProblems(await readPage(theirs)), [], `${tag}: the lines of their form at 390`);
    await shot(theirs, `party-${tag}-390`, '#party-step-1');
    await last(theirs).fill(''); await theirs.getByRole('button', { name: 'Continue' }).click();
    await theirs.locator('.mp-alert').filter({ hasText: 'Your last name, as on your ID.' }).waitFor({ timeout: 10000 });
    await theirs.locator('.mp-alert').filter({ hasText: 'Date of birth is required.' }).waitFor({ timeout: 10000 });
    await last(theirs).fill(PARTY.last); await pickDob(theirs, '1988-02-29'); await theirs.getByLabel('Phone').fill('416 555 0177');
    await theirs.getByRole('button', { name: 'Continue' }).click();
    await theirs.getByLabel('Annual income before tax (CAD)').fill('64000');
    await theirs.getByRole('button', { name: 'Continue' }).click();
    assert.ok(flat(await theirs.locator('.mp-facts').innerText()).toLowerCase().includes(`name ${PARTY.full}`.toLowerCase()), `${tag}: their review reads the full name`);
    await theirs.getByRole('checkbox').check();
    const [partySent] = await Promise.all([theirs.waitForRequest((r) => r.url().endsWith('/api/party/self') && r.method() === 'POST'), theirs.getByRole('button', { name: 'Send my form' }).click()]);
    assert.doesNotMatch(partySent.postData(), /1988|dateOfBirth":"/, `${tag}: their date of birth stays on their device`);
    await theirs.getByRole('heading', { level: 1, name: 'Your form is in.' }).waitFor({ timeout: 60000 });
    const done = (await T.fake(`/__fake/parties?app=${app.id}`)).find((x) => x.email === PARTY.email);
    assert.deepEqual([done.full_name, done.first_name, done.last_name, done.status], [PARTY.full, PARTY.first, PARTY.last, 'submitted'], `${tag}: their own form keeps the two parts and the full name they make`);
    await T.applicant(page, link.id);
    await page.getByText(PARTY.full, { exact: true }).first().waitFor({ timeout: 30000 });
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('first and last name and the date of birth selects: the fields line up, a tenant applies, the realtor reads the full name and the credit report still matches it, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
