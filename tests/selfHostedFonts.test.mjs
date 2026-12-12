// Every font is served by the app itself (public/fonts), so no page, walk or test needs the
// internet for one:
//   no page, component, library file or served stylesheet names a Google font host;
//   the brand stylesheet and the commitment page's name only files under /fonts, each one there
//   and a real woff2;
//   the brand stylesheet holds every family and weight a pairing uses, and the commitment page's
//   holds Archivo with its width axis and Newsreader 400 and 500;
//   a test server's request to a Google font host fails without leaving the machine;
//   and a run refuses to start while a file of the app names one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesNamingFontHosts, refuseFontHosts, isGoogleFontHost } from './helpers/fontHosts.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const PRELOAD = new URL('./helpers/testEnv.mjs', import.meta.url).href;
const src = (f) => readFileSync(join(ROOT, f), 'utf8');
const { FONT_PAIRINGS, BRAND_FONTS_HREF } = await import('../lib/brandFonts.js');

// The @font-face blocks of a stylesheet: { family, style, weight, url }.
function faces(css) {
  return [...css.matchAll(/@font-face\s*\{([^}]+)\}/g)].map(([, body]) => ({
    family: (body.match(/font-family:\s*'([^']+)'/) || [])[1],
    style: (body.match(/font-style:\s*([^;]+);/) || [])[1].trim(),
    weight: (body.match(/font-weight:\s*([^;]+);/) || [])[1].trim(),
    stretch: ((body.match(/font-stretch:\s*([^;]+);/) || [])[1] || '').trim(),
    url: (body.match(/url\(([^)]+)\)/) || [])[1],
  }));
}
const covers = (face, weight) => { const [lo, hi = lo] = face.weight.split(/\s+/).map(Number); return weight >= lo && weight <= hi; };

test('no page, component, library file or served stylesheet names a Google font host', () => {
  assert.deepEqual(filesNamingFontHosts(ROOT), []);
  assert.equal(BRAND_FONTS_HREF, '/fonts/brand/brand.css');
  assert.ok(src('components/dashboard/ProfileEditorBody.js').includes('<link rel="stylesheet" href={BRAND_FONTS_HREF} />'), 'the profile editor links the brand stylesheet');
  assert.ok(src('pages/admin/commitment.js').includes('<link rel="stylesheet" href="/fonts/commitment/commitment.css" />'), 'the commitment page links its own');
});

for (const sheet of ['public/fonts/brand/brand.css', 'public/fonts/commitment/commitment.css']) {
  test(`${sheet}: every face is a woff2 file under /fonts that is there`, () => {
    const all = faces(src(sheet));
    assert.ok(all.length > 0, 'it has faces');
    assert.ok(!/https?:/.test(src(sheet)), 'no address of another host');
    for (const f of all) {
      assert.match(f.url, /^\/fonts\/[a-z0-9/-]+\.woff2$/, `${f.family} ${f.weight}: a file under /fonts`);
      const file = join(ROOT, 'public', f.url);
      assert.ok(existsSync(file), `${f.url} is there`);
      assert.equal(readFileSync(file).subarray(0, 4).toString(), 'wOF2', `${f.url} is a woff2 file`);
    }
  });
}

test('the brand stylesheet holds every family and weight a pairing uses', () => {
  const all = faces(src('public/fonts/brand/brand.css'));
  for (const p of FONT_PAIRINGS) for (const role of [p.heading, p.body]) {
    assert.ok(all.some((f) => f.family === role.family && f.style === 'normal' && covers(f, role.weight)), `${p.id}: ${role.family} ${role.weight}`);
  }
  // The weights the Google stylesheet carried for Inter, the preview's own face.
  for (const w of [400, 700, 800]) assert.ok(all.some((f) => f.family === 'Inter' && covers(f, w)), `Inter ${w}`);
});

test("the commitment page's stylesheet holds Archivo with its width axis, and Newsreader 400 and 500", () => {
  const all = faces(src('public/fonts/commitment/commitment.css'));
  const archivo = all.filter((f) => f.family === 'Archivo');
  assert.ok(archivo.length > 0 && archivo.every((f) => f.weight === '100 900' && f.stretch === '62% 125%'), 'Archivo: weights 100 to 900, widths 62 to 125');
  for (const w of [400, 500]) assert.ok(all.some((f) => f.family === 'Newsreader' && covers(f, w)), `Newsreader ${w}`);
});

test('a test server never reaches a Google font host', () => {
  for (const h of ['fonts.googleapis.com', 'fonts.gstatic.com']) assert.ok(isGoogleFontHost(h), h);
  for (const h of ['googleapis.com', 'notfonts.gstatic.com.example', 'example.com']) assert.ok(!isGoogleFontHost(h), h);
  const probe = `const out = []; for (const u of ['https://fonts.googleapis.com/css2?family=Inter', 'https://fonts.gstatic.com/s/inter/v1/a.woff2']) { try { await fetch(u); out.push('sent'); } catch (e) { out.push(e.message); } } process.stdout.write(JSON.stringify(out));`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SUPABASE|KV_REST|NODE_OPTIONS/.test(k)));
  const run = spawnSync(process.execPath, ['--import', PRELOAD, '--input-type=module', '-e', probe], { env, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), ['fetch failed: a test server never reaches fonts.googleapis.com', 'fetch failed: a test server never reaches fonts.gstatic.com']);
});

test('a run refuses to start while a file of the app names a Google font host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rl-fonthosts-'));
  try {
    mkdirSync(join(dir, 'pages'));
    writeFileSync(join(dir, 'pages', 'clean.js'), "export default () => null;\n");
    assert.doesNotThrow(() => refuseFontHosts(dir));
    writeFileSync(join(dir, 'pages', 'poster.js'), '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter" />\n');
    assert.throws(() => refuseFontHosts(dir), /Refusing to start: pages\/poster\.js names a Google font host/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.ok(src('scripts/test-run.mjs').includes('refuseFontHosts('), 'scripts/test-run.mjs asks before it starts anything');
});
