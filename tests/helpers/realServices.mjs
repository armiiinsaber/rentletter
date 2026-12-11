// tests/helpers/realServices.mjs  PURE. The guard that keeps the tests off every real service.
// A real Supabase host is any *.supabase.co or *.supabase.in address but the fake one the tests use
// (fake.supabase.co, which the walks' browsers stop and the test servers never send to); a real key
// value store is any *.upstash.io address. scripts/test-run.mjs asks this of its own environment and
// of tests/test.env before a run starts, and every test server asks it again as it starts
// (tests/helpers/testEnv.mjs). It names the variable that holds such an address, never its value.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Google's map and places hosts (the Maps JavaScript API and its tiles, Places, the static map
// resources). No test server sends to one (tests/helpers/testEnv.mjs) and no walk's browser lets a
// request for one out (tests/helpers/noSupabase.mjs): a walk that needs Google answers it itself.
export const GOOGLE_MAP_HOSTS = /(^|\.)((maps|places|tile|mapsresources-pa|khms\d*|kh|mts?\d*)\.googleapis\.com|maps\.gstatic\.com|maps\.google\.com|(khms?\d*|mts?\d*)\.google\.com)$/i;
export const isGoogleMapHost = (host) => GOOGLE_MAP_HOSTS.test(String(host || ''));
// Google's speech hosts (Speech to Text and Text to Speech, their regional addresses included:
// Trent's hosted ears and voice, lib/trent/voice.js). No test server sends to one and no walk's browser lets a request for one
// out: a test that needs them answers them itself (tests/helpers/fakeVoice.mjs).
export const GOOGLE_VOICE_HOSTS = /(^|\.)([a-z0-9]+-)*(speech|texttospeech)\.googleapis\.com$/i;
export const isGoogleVoiceHost = (host) => GOOGLE_VOICE_HOSTS.test(String(host || ''));
// The two public Google settings the app reads. A test never runs with a real one: a value that is
// not plainly fake is taken out of a test server's environment (tests/helpers/testEnv.mjs).
export const GOOGLE_SETTINGS = Object.freeze(['NEXT_PUBLIC_GOOGLE_MAPS_KEY', 'NEXT_PUBLIC_GOOGLE_MAP_ID']);

export const TEST_ENV_FILE = fileURLToPath(new URL('../test.env', import.meta.url));
export const FAKE_SUPABASE_HOSTS = Object.freeze(['fake.supabase.co']);
const SUPABASE_HOST = /\b(?:[a-z0-9-]+\.)+supabase\.(?:co|in)\b/gi;
const KV_HOST = /\b(?:[a-z0-9-]+\.)+upstash\.io\b/i;

// KEY=VALUE lines; # starts a comment line; a value may be quoted.
export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}
export const readTestEnv = () => parseEnv(readFileSync(TEST_ENV_FILE, 'utf8'));

// The names of the variables that point at a real Supabase or key value host.  -> string[]
export function realServiceVars(env = process.env) {
  const bad = [];
  for (const [k, v] of Object.entries(env || {})) {
    if (typeof v !== 'string' || !v) continue;
    const hosts = (v.match(SUPABASE_HOST) || []).map((h) => h.toLowerCase());
    if (hosts.some((h) => !FAKE_SUPABASE_HOSTS.includes(h)) || KV_HOST.test(v)) bad.push(k);
  }
  return bad.sort();
}
export function refuseRealServices(env, where) {
  const bad = realServiceVars(env);
  if (bad.length) throw new Error(`Refusing to start: in ${where}, ${bad.join(', ')} ${bad.length === 1 ? 'points' : 'point'} at a real Supabase or key value host. The tests run on tests/test.env only, every value fake; nothing was started.`);
}
