// lib/sourceCheck/background.js  SERVER ONLY. Work that goes on after a request was answered.
//
// On a long running Node server a promise simply carries on. On Vercel the function is frozen
// once the response is sent, unless the platform is handed the promise to wait for: it reads
// one from the request's own context, under a well known symbol, which is what its own
// waitUntil helper does. keepAlive hands the promise over when that context is there and does
// nothing otherwise. The wait is bounded by the route's maxDuration, so the route that starts a
// source check allows for the run's 60 seconds.
// If the platform ever stops a run short all the same, the run's row stays marked running, reads
// as one that did not complete after three minutes (lib/sourceCheck/read.js), and the founder
// may run it again.
const CONTEXT = Symbol.for('@vercel/request-context');

export function keepAlive(promise) {
  try {
    const holder = globalThis[CONTEXT];
    const context = holder && typeof holder.get === 'function' ? holder.get() : null;
    if (context && typeof context.waitUntil === 'function') { context.waitUntil(promise); return true; }
  } catch (e) { /* no platform context: the promise carries on by itself */ }
  return false;
}
