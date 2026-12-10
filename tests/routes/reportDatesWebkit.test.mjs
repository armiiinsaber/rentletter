// The landlord page's dates in a real browser, wherever the landlord is, in WebKit (Safari's engine)
// and in Chrome. The page reads every date on the listing's own clock (lib/dates.js), so the
// landlord's browser draws the day the server drew. The fake stack server runs in UTC, as the
// production server does. The sandbox report (/r/demo-demo-carlaw, an Ontario listing) is built
// when it is asked for, so it reads now; it is opened with the browser's clock in Kiritimati
// (fourteen hours ahead of UTC) and in Honolulu (ten hours behind), and at any moment one of the
// two is on another day than Toronto. In each: the prepared line and every verified line the
// browser shows once the page is hydrated are the ones in the page the server sent, the prepared
// line is Toronto's day of the moment the report froze, and no page error and no console error is
// raised (a page that drew its own day would not hydrate cleanly). Across the two, the browser's own
// clock reads another day at least once, so a page reading it would have been caught.
// A WebKit walk fails, never skips, when the binary is missing (tests/helpers/browsers.mjs).
// The pages are served from the run's one production build (tests/helpers/fakeBuild.mjs), in this
// walk's own copy, on its own port, with service workers blocked.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';
import { WATCH, SHORT_TIMER, watchRequests, atRest } from '../helpers/atRest.mjs';
import { formatListingDate, LONG_DATE } from '../../lib/dates.js';

const PORT = 3206; const BASE = `http://localhost:${PORT}`;
const ROOT = new URL('../..', import.meta.url).pathname;
const REPORT = '/r/demo-demo-carlaw';
const WHERE = ['Pacific/Kiritimati', 'Pacific/Honolulu'];

let fake = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome)) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true; // one walk at a time (tests/helpers/devServer.mjs)
  // Stuck past the walk limit (devServer.mjs): the fake stack server goes with the file.
  onStuck(() => { if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  // The server in UTC, as production runs, whatever zone this machine is in.
  fake = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fake, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fake.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); fake.on('exit', (c) => { clearTimeout(t); rej(new Error(`the fake stack server exited ${c}`)); }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } }
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// Text as a reader sees it: no React text separators, entities read, one plain space between words.
const plain = (s) => String(s).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ').trim();
const served = (html) => ({
  prepared: plain((/<div data-prepared=""[^>]*>([\s\S]*?)<\/div>/.exec(html) || [])[1] || ''),
  verified: [...html.matchAll(/<div data-verified-meaning=""[^>]*>([\s\S]*?)<\/div>/g)].map((m) => plain(m[1])),
  payload: JSON.parse((/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html) || [])[1] || '{}').props.pageProps.payload,
});

async function walk(browserType, launch, tag) {
  await fetch(`${BASE}${REPORT}`).catch(() => null); // warm the route
  const browser = await browserType.launch(launch);
  const own = [];
  try {
    for (const zone of WHERE) {
      walkStep(`${tag}: the landlord page with the browser's clock in ${zone}`);
      const ctx = await browser.newContext({ serviceWorkers: 'block', baseURL: BASE, timezoneId: zone, viewport: { width: 390, height: 844 } });
      await blockSupabase(ctx);
      await ctx.addInitScript(WATCH, SHORT_TIMER);
      const page = watchRequests(await ctx.newPage());
      const errors = []; page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      const response = await page.goto(REPORT, { waitUntil: 'load', timeout: 120000 });
      const sent = served(await response.text());
      await atRest(page, { afterIdle: 500 });
      assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), zone, `${tag} ${zone}: the browser's clock is there`);
      const p = sent.payload;
      assert.ok(p && p.generatedAt && p.realtor, `${tag} ${zone}: the page carries the report it froze`);
      const day = formatListingDate(p.generatedAt, p.realtor.province, LONG_DATE);
      assert.match(sent.prepared, new RegExp(`^Prepared ${day}( for |$)`), `${tag} ${zone}: the server drew the listing's day (${sent.prepared})`);
      const shown = plain(await page.locator('[data-prepared]').textContent());
      assert.equal(shown, sent.prepared, `${tag} ${zone}: the browser shows the prepared line the server drew`);
      const shownVerified = (await page.locator('[data-verified-meaning]').allTextContents()).map(plain);
      assert.deepEqual(shownVerified, sent.verified, `${tag} ${zone}: and every verified line as the server drew it`);
      assert.deepEqual(errors, [], `${tag} ${zone}: no page error and no console error`);
      own.push(await page.evaluate((at) => new Date(at).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }), p.generatedAt) !== day);
      noSupabaseLeft(ctx, `${tag} ${zone}`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  assert.ok(own.some(Boolean), `${tag}: in one of the two places the browser's own clock reads another day than Toronto, so a page reading it would show`);
}

test('the landlord page draws the day the server drew, wherever the landlord is, in WebKit', { timeout: 300000 }, async () => {
  requireWebkit(); // fails with the install line when the binary is missing, never skips
  await walk(pw.webkit, {}, 'wk');
});
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 300000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
