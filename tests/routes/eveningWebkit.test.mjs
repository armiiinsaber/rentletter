// The evening, in a real browser, in WebKit (Safari's engine) and in Chrome. The production server
// runs in UTC and a realtor's browser in Toronto: from about 7 in the evening the two are on
// different calendar days, and a page that reads a date on the clock of whatever machine draws it
// is drawn twice with different words (React reports a hydration mismatch). Every realtor screen
// reads its dates on the realtor's province's clock instead (lib/dates.js,
// components/dashboard/RealtorClock.js), and the year of an application number and the years a
// previous landlord is offered read Toronto's.
// The fake stack server runs in UTC, and its clock is moved to the moment the walk names
// (GET /__fake/clock, tests/helpers/fakeNextServer.mjs); the browser is in America/Toronto with its
// clock fixed at the same moment.
//   23:30 UTC (6:30 in the evening in Toronto, the same day) and 01:30 UTC (8:30 in the evening in
//   Toronto, the server already on the next day): a listing is leased at that moment, so its day
//   differs between the two zones; the dashboard, that listing, another listing and the profile
//   each hydrate with no page error and no console error, the leased day is Toronto's in the page
//   the server sent and in the browser, and the dashboard's date line is Toronto's day.
//   December 31, 9 in the evening in Toronto (the server already in the next year): the previous
//   landlord's form offers the years counted from Toronto's year, the same list from the server
//   and in the browser, with no hydration error.
// A WebKit walk fails, never skips, when the binary is missing (tests/helpers/browsers.mjs).
// The pages are served from the run's one production build (tests/helpers/fakeBuild.mjs), in this
// walk's own copy, on its own port, with service workers blocked.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin, WALK_TIMEZONE } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';
import { formatListingDate, WEEK_DATE, listingYear } from '../../lib/dates.js';

const PORT = 3209; const BASE = process.env.EVENING_BASE || `http://localhost:${PORT}`;
const ROOT = new URL('../..', import.meta.url).pathname;
const SHOTS = process.env.RL_SHOTS || '';
// Each moment: the server's day and Toronto's, said so the walk proves what it set up.
const EVENINGS = [
  { at: '2026-12-12T23:30:00Z', serverDay: '2026-12-12', torontoDay: '2026-12-12', line: 'Saturday, December 12' },
  { at: '2026-12-13T01:30:00Z', serverDay: '2026-12-13', torontoDay: '2026-12-12', line: 'Saturday, December 12' },
];
const NEW_YEARS_EVE = '2027-01-01T02:00:00Z'; // December 31, 2026, 9 in the evening in Toronto

let fake = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.EVENING_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true; // one walk at a time (tests/helpers/devServer.mjs)
  onStuck(() => { if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  // The server in UTC, as production runs, whatever zone this machine or the gate is in.
  fake = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fake, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fake.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); fake.on('exit', (c) => { clearTimeout(t); rej(new Error(`the fake stack server exited ${c}`)); }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (!process.env.EVENING_BASE) { try { await fetch(`${BASE}/__fake/clock?at=now`); } catch (e) { /* gone */ } }
  if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } }
  if (!process.env.EVENING_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const clock = async (at) => (await fetch(`${BASE}/__fake/clock?at=${encodeURIComponent(at)}`)).json();
const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForLoadState('networkidle', { timeout: 30000 }); await page.waitForTimeout(300); };
// A page, its clock fixed at the moment, with every page error and console error kept.
async function pageAt(browser, at, width = 390) {
  const ctx = await browser.newContext({ baseURL: BASE, serviceWorkers: 'block', viewport: { width, height: width < 700 ? 844 : 900 } });
  await blockSupabase(ctx);
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(at));
  const errors = []; page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { ctx, page, errors };
}

async function walk(browserType, launch, tag) {
  const browser = await browserType.launch(launch);
  try {
    for (const eve of EVENINGS) {
      walkStep(`${tag}: the server at ${eve.at}, the browser in Toronto`);
      const server = await clock(eve.at);
      assert.equal(server.zone, 'UTC', `${tag}: the server runs in UTC`);
      assert.equal(server.now.slice(0, 10), eve.serverDay, `${tag}: the server's day`);
      // A date that falls on two days: a listing leased at that moment. At 01:30 UTC its day is the
      // 13th on the server and the 12th in Toronto, so a page that reads it on the clock of the
      // machine that draws it is drawn twice with different words. (The fixture's own dates are a
      // whole number of days before the server started, and for most of the day they read the same
      // in both zones: without this the walk could pass over the very code it is here to hold.)
      const leased = await fetch(`${BASE}/api/listings/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L2', status: 'rented' }) }).then((r) => r.json());
      assert.ok(leased.ok && leased.closedAt, `${tag}: the listing is leased at that moment (${JSON.stringify(leased).slice(0, 200)})`);
      assert.equal(String(leased.closedAt).slice(0, 10), eve.serverDay, `${tag}: on the server's day`);
      const leasedWords = `Leased ${formatListingDate(leased.closedAt, 'ON')}`;
      assert.equal(leasedWords, eve.torontoDay === '2026-12-12' ? 'Leased Dec 12' : leasedWords, `${tag}: which is December 12 in Toronto`);
      for (const width of [390, 1280]) {
        const who = `${tag} ${eve.at} ${width}`;
        const { ctx, page, errors } = await pageAt(browser, eve.at, width);
        const response = await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
        const html = await response.text();
        await page.locator('[data-status-board]').waitFor({ timeout: 60000 }); await settle(page);
        const there = await page.evaluate(() => ({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, day: new Date().toLocaleDateString('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }), utcDay: new Date().toISOString().slice(0, 10) }));
        assert.deepEqual(there, { zone: WALK_TIMEZONE, day: eve.torontoDay, utcDay: eve.serverDay }, `${who}: the browser is in Toronto at that moment`);
        // The date line: Toronto's day, the realtor's (the fixture's realtor is in Ontario).
        assert.equal((await page.locator('[data-board-date]').innerText()).trim(), eve.line, `${who}: the dashboard's date line is Toronto's day`);
        assert.equal(eve.line, formatListingDate(eve.at, 'ON', WEEK_DATE));
        // What the server sent holds no date line of its own for the browser to disagree with, and
        // every date it did draw is the one the browser draws: no hydration error of any kind.
        assert.ok(/data-status-board/.test(html), `${who}: the server drew the board`);
        assert.deepEqual(errors, [], `${who}: the dashboard hydrates with no page error and no console error`);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/evening-${tag}-${eve.at.slice(11, 13)}-${width}.png` });
        // The leased listing's own page: the day it was leased is Toronto's, in the page the server
        // sent and in the browser.
        {
          const p2 = await ctx.newPage(); await p2.clock.setFixedTime(new Date(eve.at));
          const errs = []; p2.on('pageerror', (e) => errs.push(String((e && e.message) || e))); p2.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
          const sent = await (await p2.goto('/listing/L2', { waitUntil: 'load', timeout: 120000 })).text(); await p2.locator('[data-shell]').waitFor({ timeout: 60000 }); await settle(p2);
          const drawn = (await p2.locator('body').innerText()).replace(/\s+/g, ' ');
          assert.ok(drawn.includes(leasedWords), `${who}: the listing page says ${leasedWords} (Toronto's day)`);
          const serverSaid = [...sent.replace(/<!-- -->/g, '').matchAll(/Leased (?:<[^>]+>)*([A-Z][a-z]{2} \d{1,2})/g)].map((m) => `Leased ${m[1]}`);
          assert.deepEqual(serverSaid.filter((x) => x !== leasedWords), [], `${who}: and the server never drew another day for it`);
          assert.deepEqual(errs, [], `${who}: /listing/L2 hydrates with no page error and no console error`);
          await p2.close();
        }
        // A listing and the profile, the same way.
        for (const path of ['/listing/L1', '/profile']) {
          const p2 = await ctx.newPage(); await p2.clock.setFixedTime(new Date(eve.at));
          const errs = []; p2.on('pageerror', (e) => errs.push(String((e && e.message) || e))); p2.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
          await p2.goto(path, { waitUntil: 'load', timeout: 120000 }); await p2.locator('[data-shell]').waitFor({ timeout: 60000 }); await settle(p2);
          assert.deepEqual(errs, [], `${who}: ${path} hydrates with no page error and no console error`);
          await p2.close();
        }
        noSupabaseLeft(ctx, who);
        await ctx.close();
      }
    }

    await fetch(`${BASE}/api/listings/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: 'L2', status: 'active' }) }); // open again, as the fixture has it
    // December 31, 9 in the evening in Toronto: the server is already in the next year.
    walkStep(`${tag}: December 31 in the evening, the previous landlord's years`);
    const server = await clock(NEW_YEARS_EVE);
    assert.equal(server.now.slice(0, 4), '2027', `${tag}: the server is in 2027`);
    assert.equal(listingYear('ON', new Date(NEW_YEARS_EVE)), 2026); assert.equal(listingYear('BC', new Date(NEW_YEARS_EVE)), 2026); assert.equal(listingYear(null, new Date(NEW_YEARS_EVE)), 2026);
    const { ctx, page, errors } = await pageAt(browser, NEW_YEARS_EVE);
    const response = await page.goto('/ref/demo-ref-open', { waitUntil: 'load', timeout: 120000 });
    const html = await response.text();
    await settle(page);
    assert.equal(await page.evaluate(() => new Date().getFullYear()), 2026, `${tag}: the browser is still in 2026`);
    // The Roughly when question shows once the first is answered Yes.
    await page.getByRole('button', { name: 'Yes', exact: true }).first().click();
    const from = page.locator('select[aria-label="From year"]'); await from.waitFor({ timeout: 15000 });
    const years = await from.locator('option').evaluateAll((els) => els.map((o) => o.value).filter(Boolean).map(Number));
    assert.equal(years[0], 2027, `${tag}: the newest year offered is next year on Toronto's clock, 2027`);
    assert.equal(years[years.length - 1], 1986, `${tag}: back 40 years from 2026`);
    assert.equal(years.length, 42); assert.ok(!years.includes(2028), `${tag}: never the year after the server's own next`);
    assert.equal(JSON.parse((/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html) || [])[1] || '{}').props.pageProps.year, 2026, `${tag}: the server handed Toronto's year to the page`);
    assert.deepEqual(errors, [], `${tag}: the form hydrates with no page error and no console error`);
    await ctx.close();
  } finally {
    try { await clock('now'); } catch (e) { /* the server is going */ }
    await browser.close();
  }
}

test('the evening: the server in UTC and the browser in Toronto draw the same dates, in WebKit', { timeout: 420000 }, async () => {
  requireWebkit(); // fails with the install line when the binary is missing, never skips
  await walk(pw.webkit, {}, 'wk');
});
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
