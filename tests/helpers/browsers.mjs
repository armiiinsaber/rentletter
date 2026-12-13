// The browsers the walk files drive. WebKit is Safari's engine and the founder tests in Safari,
// so a WebKit walk never skips: when playwright-core or its WebKit binary is missing the walk
// FAILS with the install line. Chrome is the second engine; its walk skips when the app is not
// on this machine, as before.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isGoogleFontHost } from './fontHosts.mjs';

let pw = null; try { pw = await import('playwright-core'); } catch (e) { pw = null; }
let version = '';
try { version = createRequire(import.meta.url)('playwright-core/package.json').version; } catch (e) { version = ''; }

// EVERY WALK'S BROWSER READS ITS CLOCK IN AMERICA/TORONTO, whatever zone this machine is in: the
// gate runs the servers with TZ=America/Toronto, and a browser left on the machine's own clock
// (the founder's Mac is three and a half hours ahead of UTC) is on another calendar day for part
// of every night, which once failed about thirty walks at a time. A browser launched through
// playwright-core in a process that loaded this file opens every context, and every page opened
// straight from the browser, with timezoneId America/Toronto unless the walk names a zone of its
// own (the landlord page's walk and the evening walk do). The launch function of each engine is
// wrapped once, here; a walk that imports playwright-core itself gets the same engine objects, so
// it is covered too, and tests/lanes.test.mjs fails on a walk file that does not load this file.
export const WALK_TIMEZONE = 'America/Toronto';
const inToronto = (options) => ({ timezoneId: WALK_TIMEZONE, ...(options || {}) });
function zoned(browser) {
  if (!browser || browser.__rlZoned) return browser;
  const newContext = browser.newContext.bind(browser); const newPage = browser.newPage.bind(browser);
  browser.newContext = (options) => newContext(inToronto(options));
  browser.newPage = (options) => newPage(inToronto(options));
  browser.__rlZoned = true;
  return browser;
}
// EVERY WALK'S BROWSER STOPS GOOGLE'S FONT HOSTS, and a walk whose page asked one fails. The app
// serves every font itself (public/fonts, tests/helpers/fontHosts.mjs), so a page that still asks
// fonts.googleapis.com or fonts.gstatic.com would draw a font that depends on the network. Each
// context a launched browser opens, and each page opened straight from it, stops both hosts and
// writes down every request a page made for them; closing that context, or the browser, fails with
// the list when there is one, after the close itself. A layer of its own over zoned, wrapped once.
const FONT_HOSTS = /^https?:\/\/fonts\.(googleapis|gstatic)\.com(:\d+)?\//i;
const where = (url) => { try { const u = new URL(url); return u.hostname + u.pathname; } catch (e) { return String(url); } };
const fontsAsked = (asked) => new Error(`A page asked a Google font host: ${asked.join(', ')}. Every font is served by the app itself (public/fonts).`);
async function fontsStopped(ctx) {
  if (!ctx || ctx.__rlFonts) return ctx;
  const asked = []; ctx.__rlFonts = asked;
  ctx.on('request', (r) => { let host = ''; try { host = new URL(r.url()).hostname; } catch (e) { host = ''; } if (isGoogleFontHost(host)) asked.push(`${r.method()} ${where(r.url())}`); });
  await ctx.route(FONT_HOSTS, (route) => route.abort());
  const close = ctx.close.bind(ctx);
  ctx.close = async (options) => { const list = asked.splice(0); await close(options); if (list.length) throw fontsAsked(list); };
  return ctx;
}
function fontsGuarded(browser) {
  if (!browser || browser.__rlFonts) return browser;
  const newContext = browser.newContext.bind(browser); const newPage = browser.newPage.bind(browser); const close = browser.close.bind(browser);
  browser.newContext = async (options) => fontsStopped(await newContext(options));
  browser.newPage = async (options) => { const page = await newPage(options); await fontsStopped(page.context()); return page; };
  browser.close = async (options) => { const list = browser.contexts().flatMap((c) => (c.__rlFonts ? c.__rlFonts.splice(0) : [])); await close(options); if (list.length) throw fontsAsked(list); };
  browser.__rlFonts = true;
  return browser;
}
if (pw) {
  for (const engine of [pw.webkit, pw.chromium, pw.firefox]) {
    if (!engine || engine.__rlZoned) continue;
    const launch = engine.launch.bind(engine);
    engine.launch = async (options) => fontsGuarded(zoned(await launch(options)));
    engine.__rlZoned = true;
  }
}

export const playwright = pw;
export const webkitBin = pw ? pw.webkit.executablePath() : '';
export const chromeBin = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const haveWebkit = !!pw && !!webkitBin && existsSync(webkitBin);
export const haveChrome = !!pw && existsSync(chromeBin);

// The message a laptop without WebKit sees. The version pins the browser build playwright-core
// expects: a newer `npx playwright install` puts a build this copy of playwright-core does not look for.
export function webkitMissingMessage() {
  const pin = version ? `@${version}` : '';
  if (!pw) return `playwright-core is not installed. Run: npm install, then npx playwright${pin} install webkit`;
  return `The WebKit binary is missing at ${webkitBin || '(no path)'}. Install it with: npx playwright${pin} install webkit`;
}

// Call first in every WebKit walk: throws (the test fails) instead of skipping.
export function requireWebkit() {
  if (!haveWebkit) throw new Error(webkitMissingMessage());
  return pw.webkit;
}
