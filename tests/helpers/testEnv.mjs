// tests/helpers/testEnv.mjs  The environment of every test server and walk server: tests/test.env,
// every value fake, and nothing else. It is the first thing loaded in each process that serves the
// app for a test: the fake stack server imports it first (tests/helpers/fakeNextServer.mjs), and every
// `next` the walks start is started with it (--import: tests/helpers/fakeBuild.mjs,
// tests/helpers/adminServer.mjs, tests/helpers/devServer.mjs), and it hands itself on to every Node
// process those start in turn (NODE_OPTIONS), Next's own workers included. In such a process:
//   1. an environment that already points at a real Supabase or key value host stops it at once
//      (tests/helpers/realServices.mjs, which names the variable and never its value);
//   2. the test values are set: Supabase, Resend and Anthropic always, whatever the shell held; the
//      key value store's only where the harness has set no stand in of its own (the admin server's
//      in memory store);
//   3. no .env file can be read: .env, .env.local and every .env.* read as absent to this process,
//      so Next's env loader, any copy of it and any other library find none;
//   4. a request to a Supabase, Upstash, Resend or Anthropic address, or to one of Google's map,
//      places, speech, text to speech or font hosts, fails at once in this process and never leaves the machine, so even a test server running the real client libraries (the
//      admin dev server) sends nothing to them.
// tests/testEnv.test.mjs holds each of these.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTestEnv, refuseRealServices, isGoogleMapHost, isGoogleVoiceHost, GOOGLE_SETTINGS } from './realServices.mjs';
import { isGoogleFontHost } from './fontHosts.mjs';

const SELF = import.meta.url;
const HARNESS_KEYS = new Set(['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'KV_REST_API_READ_ONLY_TOKEN']);

// 1. Nothing real to begin with.
refuseRealServices(process.env, 'the environment of a test server');

// 2. The test values.
for (const [k, v] of Object.entries(readTestEnv())) {
  if (HARNESS_KEYS.has(k) && process.env[k]) continue;
  process.env[k] = v;
}
// The two public Google settings are not in tests/test.env: a test server runs without them (the
// plain address field, no map) unless a walk hands it plainly fake ones. A value that is not
// plainly fake never stays, whatever the shell held; it is dropped, never printed.
for (const k of GOOGLE_SETTINGS) if (process.env[k] && !/fake/i.test(process.env[k])) delete process.env[k];
refuseRealServices(process.env, 'the environment of a test server, with tests/test.env applied');

// 3. No .env file, anywhere: each reads as absent.
const ENV_NAME = /^\.env(\..+)?$/;
const pathOf = (p) => { try { return typeof p === 'string' ? p : p instanceof URL ? fileURLToPath(p) : Buffer.isBuffer(p) ? p.toString() : null; } catch (e) { return null; } };
export const isEnvFile = (p) => { const s = pathOf(p); return !!s && ENV_NAME.test(basename(s)); };
const absent = (p, syscall) => Object.assign(new Error(`ENOENT: no such file or directory, ${syscall} '${pathOf(p)}'`), { code: 'ENOENT', errno: -2, syscall, path: pathOf(p) });
if (!fs.__rlNoEnvFiles) {
  const sync = (name, syscall, quiet) => { const real = fs[name]; fs[name] = function (p, ...rest) { if (isEnvFile(p)) { if (quiet && quiet(rest)) return undefined; throw absent(p, syscall); } return real.call(this, p, ...rest); }; };
  // statSync(p, { throwIfNoEntry: false }) answers undefined for a file that is not there.
  const noThrow = (rest) => !!(rest[0] && rest[0].throwIfNoEntry === false);
  sync('readFileSync', 'open'); sync('openSync', 'open'); sync('accessSync', 'access'); sync('readlinkSync', 'readlink');
  sync('statSync', 'stat', noThrow); sync('lstatSync', 'lstat', noThrow);
  const realExists = fs.existsSync; fs.existsSync = (p) => (isEnvFile(p) ? false : realExists(p));
  for (const [name, syscall] of [['readFile', 'open'], ['open', 'open'], ['stat', 'stat'], ['lstat', 'lstat'], ['access', 'access']]) {
    const real = fs[name];
    fs[name] = function (p, ...rest) { if (isEnvFile(p)) { const cb = rest[rest.length - 1]; if (typeof cb === 'function') { process.nextTick(cb, absent(p, syscall)); return undefined; } } return real.call(this, p, ...rest); };
  }
  for (const [name, syscall] of [['readFile', 'open'], ['open', 'open'], ['stat', 'stat'], ['lstat', 'lstat'], ['access', 'access']]) {
    const real = fs.promises[name];
    fs.promises[name] = function (p, ...rest) { return isEnvFile(p) ? Promise.reject(absent(p, syscall)) : real.call(this, p, ...rest); };
  }
  Object.defineProperty(fs, '__rlNoEnvFiles', { value: true });
  syncBuiltinESMExports();
}

// 4. No request to a real service leaves this process.
const REFUSED = /(^|\.)(supabase\.co|supabase\.in|upstash\.io|resend\.com|anthropic\.com)$/i;
const hostOf = (input) => { try { return new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).hostname; } catch (e) { return ''; } };
if (typeof globalThis.fetch === 'function' && !globalThis.fetch.__rlRefusesServices) {
  const real = globalThis.fetch;
  const guarded = (input, init) => { const host = hostOf(input); return REFUSED.test(host) || isGoogleMapHost(host) || isGoogleVoiceHost(host) || isGoogleFontHost(host) ? Promise.reject(new TypeError(`fetch failed: a test server never reaches ${host}`)) : real(input, init); };
  Object.defineProperty(guarded, '__rlRefusesServices', { value: true });
  globalThis.fetch = guarded;
}

// Every Node process this one starts loads this file first too.
if (!String(process.env.NODE_OPTIONS || '').includes(SELF)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} --import=${SELF}`.trim();
