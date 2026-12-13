// tests/helpers/noSupabase.mjs  No request for a supabase.co host leaves a walk's browser.
// A production build inlines the Supabase address at build time (NEXT_PUBLIC_SUPABASE_URL), so a page
// that calls Supabase from the browser (the reset page's verifyOtp on a token_hash link) would reach
// a real supabase.co host with a dummy key. The production walks stop every such request in the
// browser context, the way the other production walks always have (ctx.route(/supabase\.co\//,
// abort)), and then check that none went out all the same.
//   blockSupabase(ctx)        stops every request for a supabase.co address in this context and
//                             watches every request the context makes; answers the guard
//   guard.answered(request)   a request the walk's own stub answered in the browser (a page route
//                             that fulfills it) counts as kept in, not as left
//   noSupabaseLeft(ctx, tag)  asserts the context was guarded and that no request for a supabase.co
//                             host was let through; call it at the end of the walk, before the close
// The same guard stops Google's map and places hosts (tests/helpers/realServices.mjs
// GOOGLE_MAP_HOSTS): the Maps script, its tiles and Places. A walk that needs Google answers it in
// the browser with a route of its own, added after this one, and tells the guard
// (guard.answered); noSupabaseLeft then also asserts that no request for a Google map host left.
// Google's speech and text to speech hosts (GOOGLE_VOICE_HOSTS) are stopped the same way and
// counted with them: a browser never asks them at all, since Trent's voice goes through our server.
// Google's font hosts are stopped and checked for every walk's browser in tests/helpers/browsers.mjs,
// not here, so a request for one is counted once.
import assert from 'node:assert/strict';
import { isGoogleMapHost, isGoogleVoiceHost } from './realServices.mjs';

const isGoogle = (h) => isGoogleMapHost(h) || isGoogleVoiceHost(h);

const HOST = /(^|\.)supabase\.co$/i;
const hostOf = (url) => { try { return new URL(url).hostname; } catch (e) { return ''; } };

export async function blockSupabase(ctx) {
  const seen = []; const kept = new Set();
  const google = [];
  ctx.on('request', (r) => { const h = hostOf(r.url()); if (HOST.test(h)) seen.push(r); else if (isGoogle(h)) google.push(r); });
  await ctx.route(/supabase\.co\//, (route) => { kept.add(route.request()); return route.abort(); });
  await ctx.route((url) => isGoogle(url.hostname), (route) => { kept.add(route.request()); return route.abort(); });
  const guard = {
    answered: (request) => { kept.add(request); },
    left: () => seen.filter((r) => !kept.has(r)).map((r) => `${r.method()} ${hostOf(r.url())}${new URL(r.url()).pathname}`),
    stopped: () => seen.filter((r) => kept.has(r)).length,
    googleLeft: () => google.filter((r) => !kept.has(r)).map((r) => `${r.method()} ${hostOf(r.url())}${new URL(r.url()).pathname}`),
    googleKept: () => google.filter((r) => kept.has(r)).length,
  };
  ctx.__noSupabase = guard;
  return guard;
}

export function noSupabaseLeft(ctx, tag = '') {
  const guard = ctx && ctx.__noSupabase;
  assert.ok(guard, `${tag}: the context stops supabase.co requests (blockSupabase)`);
  assert.deepEqual(guard.left(), [], `${tag}: no request left the browser for a supabase.co host`);
  assert.deepEqual(guard.googleLeft(), [], `${tag}: no request left the browser for a Google map, places or speech host`);
}
