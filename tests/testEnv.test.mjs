// No test server or walk reads .env.local or reaches a real service (tests/helpers/testEnv.mjs,
// tests/helpers/realServices.mjs, tests/test.env):
//   tests/test.env holds every service setting the app reads, each one fake;
//   the guard names a variable that points at a real Supabase or key value host, never its value,
//   and lets the fake host through;
//   in a process started with the test environment, in a folder that holds a decoy .env.local and
//   .env (fake values, made here): neither file exists to it, Next's own env loader finds none, the
//   settings are tests/test.env's, a request to Supabase fails without leaving the machine, a process
//   it starts is the same, and a key value stand in the harness set is kept; without the test
//   environment Next's loader does find the decoy, so the check means something;
//   a real Supabase host in the environment stops such a process at once, and stops a test run
//   before it starts anything;
//   and every launcher of a test server starts it on the test environment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PRELOAD = new URL('./helpers/testEnv.mjs', import.meta.url).href;
const { readTestEnv, realServiceVars, refuseRealServices, FAKE_SUPABASE_HOSTS } = await import('./helpers/realServices.mjs');
const src = (f) => readFileSync(join(ROOT, f), 'utf8');
const REAL_LOOKING = 'https://abcdefghijklmnopqrst.supabase.co';

test('tests/test.env: every service setting the app reads, each one fake', () => {
  const env = readTestEnv();
  for (const k of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY', 'ANTHROPIC_API_KEY', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'KV_REST_API_READ_ONLY_TOKEN']) assert.ok(env[k], `${k} is set`);
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, 'https://fake.supabase.co');
  assert.deepEqual(realServiceVars(env), [], 'no real host in it');
  for (const [k, v] of Object.entries(env)) if (/KEY|TOKEN/.test(k)) assert.match(v, /fake/, `${k} is plainly fake`);
  // The fake stack sets the same values in its own process (tests/helpers/fakeStack.mjs), so the
  // server and the browser bundle built beside it agree.
  const stack = src('tests/helpers/fakeStack.mjs');
  for (const k of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY', 'RESEND_API_KEY']) assert.ok(stack.includes(`process.env.${k} = '${env[k]}'`), `the fake stack's ${k} is tests/test.env's`);
});

test('the guard names the variable that points at a real host, never its value, and lets the fake one through', () => {
  assert.deepEqual(realServiceVars({ A: 'https://fake.supabase.co', B: 'plain' }), []);
  assert.deepEqual(realServiceVars({ NEXT_PUBLIC_SUPABASE_URL: REAL_LOOKING, X: 'https://zyxwvutsrqponmlkjihg.supabase.in/rest', KV: 'https://some-name-123.upstash.io', OK: 'https://fake.supabase.co' }), ['KV', 'NEXT_PUBLIC_SUPABASE_URL', 'X']);
  assert.deepEqual(FAKE_SUPABASE_HOSTS, ['fake.supabase.co']);
  assert.throws(() => refuseRealServices({ NEXT_PUBLIC_SUPABASE_URL: REAL_LOOKING }, 'here'), (e) => /NEXT_PUBLIC_SUPABASE_URL/.test(e.message) && !e.message.includes('abcdefghijklmnopqrst'));
});

// A process started on the test environment, in a folder holding decoy env files.
const PROBE = `
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const req = createRequire(${JSON.stringify(join(ROOT, 'package.json'))});
const r = req('@next/env').loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
let fetched = 'sent';
try { await fetch('${REAL_LOOKING}/rest/v1/listings'); } catch (e) { fetched = e.message; }
let read = 'read'; try { fs.readFileSync('.env.local', 'utf8'); } catch (e) { read = e.code; }
const child = spawnSync(process.execPath, ['-e', "process.stdout.write(JSON.stringify([require('fs').existsSync('.env.local'), process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.DECOY || null]))"], { encoding: 'utf8' }).stdout;
process.stdout.write(JSON.stringify({ exists: [fs.existsSync('.env.local'), fs.existsSync('.env')], read, loaded: r.loadedEnvFiles.map((f) => f.path), decoy: process.env.DECOY || null, env: [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.RESEND_API_KEY, process.env.ANTHROPIC_API_KEY, process.env.KV_REST_API_URL], fetched, child: JSON.parse(child) }));
`;
const withDecoys = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'rl-testenv-'));
  try {
    writeFileSync(join(dir, '.env.local'), 'DECOY=local\nNEXT_PUBLIC_SUPABASE_URL=https://decoydecoydecoydecoy.supabase.co\n');
    writeFileSync(join(dir, '.env'), 'DECOY=plain\n');
    writeFileSync(join(dir, 'probe.mjs'), PROBE);
    return fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const clean = () => { const e = { ...process.env }; for (const k of Object.keys(e)) if (/SUPABASE|RESEND|ANTHROPIC|^KV_|NODE_OPTIONS|__NEXT/.test(k)) delete e[k]; return e; };

test('on the test environment no .env file can be read, Next loads none, and nothing reaches Supabase', () => withDecoys((dir) => {
  const run = spawnSync(process.execPath, ['--import', PRELOAD, 'probe.mjs'], { cwd: dir, env: clean(), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.deepEqual(out.exists, [false, false], '.env.local and .env read as absent');
  assert.equal(out.read, 'ENOENT', 'and cannot be opened');
  assert.deepEqual(out.loaded, [], "Next's own loader finds no env file");
  assert.equal(out.decoy, null, 'and no value from one is set');
  assert.deepEqual(out.env, ['https://fake.supabase.co', 'service-fake', 're_fake', 'sk-ant-fake', 'http://kv.fake'], "the settings are tests/test.env's");
  assert.match(out.fetched, /^fetch failed: a test server never reaches abcdefghijklmnopqrst\.supabase\.co$/, 'a request to Supabase fails in the process');
  assert.deepEqual(out.child, [false, 'https://fake.supabase.co', null], 'and a process it starts is the same');
  // The harness's own key value stand in is kept (the admin dev server's).
  const kv = spawnSync(process.execPath, ['--import', PRELOAD, '-e', 'process.stdout.write(process.env.KV_REST_API_URL)'], { cwd: dir, env: { ...clean(), KV_REST_API_URL: 'http://127.0.0.1:9' }, encoding: 'utf8' });
  assert.equal(kv.stdout, 'http://127.0.0.1:9');
  // Without the test environment the same loader finds the decoy: the check above means something.
  const bare = spawnSync(process.execPath, ['-e', `const r = require(${JSON.stringify(join(ROOT, 'node_modules/@next/env'))}).loadEnvConfig(process.cwd(), true, { info() {}, error() {} }); process.stdout.write(JSON.stringify(r.loadedEnvFiles.map((f) => f.path)))`], { cwd: dir, env: clean(), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(bare.stdout), ['.env.local', '.env']);
}));

test('a real Supabase host stops a test server at once, and a test run before it starts anything', () => {
  const server = spawnSync(process.execPath, ['--import', PRELOAD, '-e', 'process.stdout.write("started")'], { cwd: tmpdir(), env: { ...clean(), NEXT_PUBLIC_SUPABASE_URL: REAL_LOOKING }, encoding: 'utf8' });
  assert.notEqual(server.status, 0); assert.equal(server.stdout, '', 'nothing ran');
  assert.match(server.stderr, /Refusing to start: in the environment of a test server, NEXT_PUBLIC_SUPABASE_URL points at a real Supabase or key value host/);
  const run = spawnSync(process.execPath, [join(ROOT, 'scripts/test-run.mjs'), '--no-walks', join(ROOT, 'tests/lanes.test.mjs')], { cwd: ROOT, env: { ...clean(), SOME_DATABASE_URL: `${REAL_LOOKING}/x`, TEST_RUN_CLEAR: 'none' }, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /\[test-run\] Refusing to start: in the environment this run was started from, SOME_DATABASE_URL points at a real Supabase/);
  assert.doesNotMatch(run.stdout + run.stderr, /abcdefghijklmnopqrst/, 'the value is never printed');
  assert.doesNotMatch(run.stdout, /ℹ tests/, 'and no test ran');
});

test('every launcher of a test server starts it on the test environment', () => {
  const server = src('tests/helpers/fakeNextServer.mjs');
  assert.ok(server.indexOf("import './testEnv.mjs';") >= 0 && server.indexOf("import './testEnv.mjs';") < server.indexOf('import '.concat("{ registerHooks")), 'the fake stack server loads it before anything else');
  for (const f of ['tests/helpers/fakeBuild.mjs', 'tests/helpers/adminServer.mjs', 'tests/helpers/devServer.mjs']) {
    const s = src(f);
    assert.match(s, /const TEST_ENV = new URL\('\.\/testEnv\.mjs', import\.meta\.url\)\.href;/, `${f} names the test environment`);
    const spawns = s.split('\n').filter((l) => /spawn\(/.test(l) && /NEXT|'next'/.test(l));
    assert.ok(spawns.length >= 1, `${f} starts next`);
    for (const l of spawns) assert.match(l, /spawn\(process\.execPath, \['--import', TEST_ENV, NEXT, '(build|dev)'/, `${f}: next is started on the test environment`);
  }
  const runner = src('scripts/test-run.mjs');
  assert.ok(runner.indexOf("refuseRealServices(process.env, 'the environment this run was started from')") < runner.indexOf('const child = spawn('), 'the run checks before it starts anything');
  // No test or helper reads an env file of the app's.
  for (const f of ['tests/helpers/fakeNextServer.mjs', 'tests/helpers/fakeBuild.mjs', 'tests/helpers/adminServer.mjs', 'tests/helpers/devServer.mjs', 'scripts/test-run.mjs', 'scripts/walk-lanes.mjs']) assert.doesNotMatch(src(f), /readFileSync\([^)]*\.env|dotenv|--env-file/, `${f} reads no env file`);
});
