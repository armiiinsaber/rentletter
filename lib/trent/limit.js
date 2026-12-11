// lib/trent/limit.js  PURE over an injected counter. Trent's rate limit: 20 turns a minute for
// each realtor, counted in KV in one minute buckets ({ incr(key) -> count | null, expire(key,
// seconds) }, as lib/rateLimit.js takes it). The twenty first turn in a minute gets a calm line to
// say aloud and no model call. With KV away it fails open: a realtor is never stopped by our outage.
// Hearing (pages/api/trent/transcribe.js) and the hosted voice (pages/api/trent/speak.js) keep the
// same limit, each in a count of its own (kind: 'hear', 'say'), so a spoken turn costs one of each
// and a realtor who talks gets the same twenty turns as one who types.
export const TURNS_A_MINUTE = 20;
export const WINDOW_SECONDS = 60;
export const LIMIT_LINE = 'Give me a moment. I can take more in about a minute.';

const clean = (v) => String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
export const KINDS = Object.freeze(['hear', 'say']);
export const turnKey = (userId, now = Date.now(), kind = '') => `rl:trent:${KINDS.includes(kind) ? `${kind}:` : ''}${clean(userId)}:${Math.floor(now / (WINDOW_SECONDS * 1000))}`;

// -> { ok: true } | { ok: false, message }
export async function turnAllowed(counter, userId, now = Date.now(), kind = '') {
  if (!userId) return { ok: false, message: LIMIT_LINE };
  const key = turnKey(userId, now, kind);
  let count = null;
  try { count = await counter.incr(key); } catch (e) { count = null; }
  if (count == null) return { ok: true };
  if (count === 1) { try { await counter.expire(key, WINDOW_SECONDS * 2); } catch (e) { /* the key carries its minute */ } }
  return count > TURNS_A_MINUTE ? { ok: false, message: LIMIT_LINE } : { ok: true };
}
