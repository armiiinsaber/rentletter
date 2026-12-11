// lib/trent/gate.js  SERVER ONLY. The two questions /api/trent, /api/trent/transcribe and
// /api/trent/speak ask before they answer.
//
//   trentOn(req)      is Trent on for the browser behind this request? With the switch thrown
//                     (lib/trent/access.js TRENT_FOR_EVERYONE), yes. Until then only where the
//                     request carries a live founder office session, the check /admin itself uses
//                     (lib/adminAuth.js isAdmin: a request with no office cookie is answered
//                     without a read).
//   turnTaken(userId) counts this turn against the realtor's own 20 a minute (lib/trent/limit.js)
//                     in KV, under a key made of the caller's own id and the minute. kind: 'hear'
//                     or 'say' for the two voice routes, each counted apart.
//                     -> { ok: true } | { ok: false, message }
import { isAdmin } from '../adminAuth.js';
import { kvIncr, kvExpire } from '../kv.js';
import { TRENT_FOR_EVERYONE } from './access.js';
import { turnAllowed } from './limit.js';

export async function trentOn(req) { return TRENT_FOR_EVERYONE || isAdmin(req); }
export async function turnTaken(userId, kind = '') { return turnAllowed({ incr: kvIncr, expire: kvExpire }, userId, Date.now(), kind); }
