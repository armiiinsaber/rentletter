// The browsers the walk files drive. WebKit is Safari's engine and the founder tests in Safari,
// so a WebKit walk never skips: when playwright-core or its WebKit binary is missing the walk
// FAILS with the install line. Chrome is the second engine; its walk skips when the app is not
// on this machine, as before.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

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
if (pw) {
  for (const engine of [pw.webkit, pw.chromium, pw.firefox]) {
    if (!engine || engine.__rlZoned) continue;
    const launch = engine.launch.bind(engine);
    engine.launch = async (options) => zoned(await launch(options));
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
