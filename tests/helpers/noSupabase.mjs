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
// Google's font hosts (tests/helpers/fontHosts.mjs GOOGLE_FONT_HOSTS) are stopped too, and no walk
// may answer them: the app serves every font itself (public/fonts), so a page that still asks
// fonts.googleapis.com or fonts.gstatic.com for anything fails noSupabaseLeft, stopped or not,
// instead of drawing a font that depends on the network.
import assert from 'node:assert/strict';
import { isGoogleMapHost, isGoogleVoiceHost } from './realServices.mjs';
import { isGoogleFontHost } from './fontHosts.mjs';

const isGoogle = (h) => isGoogleMapHost(h) || isGoogleVoiceHost(h);

const HOST = /(^|\.)supabase\.co$/i;
const hostOf = (url) => { try { return new URL(url).hostname; } catch (e) { return ''; } };
// The page a request came from; a service worker's request has no frame, and asking throws.
const askedFrom = (r) => { try { return r.frame().url(); } catch (e) { return 'a service worker'; } };

export async function blockSupabase(ctx) {
  const seen = []; const kept = new Set();
  const google = []; const fonts = [];
  ctx.on('request', (r) => { const h = hostOf(r.url()); if (HOST.test(h)) seen.push(r); else if (isGoogle(h)) google.push(r); else if (isGoogleFontHost(h)) fonts.push(r); });
  await ctx.route(/supabase\.co\//, (route) => { kept.add(route.request()); return route.abort(); });
  await ctx.route((url) => isGoogle(url.hostname), (route) => { kept.add(route.request()); return route.abort(); });
  await ctx.route((url) => isGoogleFontHost(url.hostname), (route) => route.abort());
  const guard = {
    answered: (request) => { kept.add(request); },
    left: () => seen.filter((r) => !kept.has(r)).map((r) => `${r.method()} ${hostOf(r.url())}${new URL(r.url()).pathname}`),
    stopped: () => seen.filter((r) => kept.has(r)).length,
    googleLeft: () => google.filter((r) => !kept.has(r)).map((r) => `${r.method()} ${hostOf(r.url())}${new URL(r.url()).pathname}`),
    googleKept: () => google.filter((r) => kept.has(r)).length,
    // Every request a page made for a Google font host, stopped or not: there should be none.
    fontsAsked: () => fonts.map((r) => `${r.method()} ${hostOf(r.url())}${new URL(r.url()).pathname} from ${askedFrom(r)}`),
  };
  ctx.__noSupabase = guard;
  return guard;
}

export function noSupabaseLeft(ctx, tag = '') {
  const guard = ctx && ctx.__noSupabase;
  assert.ok(guard, `${tag}: the context stops supabase.co requests (blockSupabase)`);
  assert.deepEqual(guard.left(), [], `${tag}: no request left the browser for a supabase.co host`);
  assert.deepEqual(guard.googleLeft(), [], `${tag}: no request left the browser for a Google map, places or speech host`);
  assert.deepEqual(guard.fontsAsked(), [], `${tag}: no page asked a Google font host for anything; every font is served from public/fonts`);
}
