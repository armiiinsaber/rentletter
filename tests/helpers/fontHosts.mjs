// tests/helpers/fontHosts.mjs  PURE. Google's font hosts. The app serves every font itself
// (public/fonts: Inter and Fraunces, a realtor's brand faces under public/fonts/brand and the
// commitment page's under public/fonts/commitment), so no page asks either host for anything. A gate
// once failed because walks loaded fonts from them and the machine went offline. Two guards keep
// them out: no test server sends to one (tests/helpers/testEnv.mjs), and a run refuses to start
// while a page, a component, a library file or a served stylesheet names one (scripts/test-run.mjs).
// tests/selfHostedFonts.test.mjs holds both.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GOOGLE_FONT_HOSTS = /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com)$/i;
export const isGoogleFontHost = (host) => GOOGLE_FONT_HOSTS.test(String(host || ''));

const NAMED = /fonts\.(googleapis|gstatic)\.com/i;
const SOURCE = /\.(js|mjs|css|html|json)$/;
const FOLDERS = ['pages', 'components', 'lib', 'public'];
function walk(dir, out) {
  let rows = [];
  try { rows = readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const r of rows) {
    const p = join(dir, r.name);
    if (r.isDirectory()) walk(p, out); else if (SOURCE.test(r.name)) out.push(p);
  }
  return out;
}
// The files of the app that name a Google font host, as paths from the root.  -> string[]
export function filesNamingFontHosts(root) {
  const bad = [];
  for (const folder of FOLDERS) for (const file of walk(join(root, folder), [])) {
    if (NAMED.test(readFileSync(file, 'utf8'))) bad.push(file.slice(root.length).replace(/^\//, ''));
  }
  return bad.sort();
}
export function refuseFontHosts(root) {
  const bad = filesNamingFontHosts(root);
  if (bad.length) throw new Error(`Refusing to start: ${bad.join(', ')} ${bad.length === 1 ? 'names' : 'name'} a Google font host. Every font is served by the app itself (public/fonts); nothing was started.`);
}
