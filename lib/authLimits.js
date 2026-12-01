// lib/authLimits.js  SERVER ONLY. The rate limits of every sign in door: per email and per IP, one
// table, read by the routes under pages/api/tenant/auth, pages/api/auth/sign-in.js and
// pages/api/tenant/request-link.js. Pure over an injected counter (limited(scope, id, limit,
// windowSeconds) -> true once the count is past the limit; lib/tenantProfileStore.js rateLimited
// by default, which fails open when KV cannot count), so tests/tenantAccounts.test.mjs proves
// each limit with a counter of its own.
//
//   signIn   8 an email, 30 an IP, in 15 minutes
//   signUp   3 an email, 10 an IP, in an hour
//   reset    3 an email, 10 an IP, in 15 minutes
//   link     3 an email, 10 an IP, in 15 minutes   (the emailed sign in link, as it always was)
//   resend   3 an email, 10 an IP, in 15 minutes   (the confirmation email, sent again)
//   account  10 an email, 30 an IP, in an hour     (a change of password, sign out everywhere)
//
// Every count is taken before the work, on both keys, so a refused try still counts and the
// answer never depends on whether the email has an account.
export const AUTH_LIMITS = Object.freeze({
  signIn: Object.freeze({ email: 8, ip: 30, windowSeconds: 900 }),
  signUp: Object.freeze({ email: 3, ip: 10, windowSeconds: 3600 }),
  reset: Object.freeze({ email: 3, ip: 10, windowSeconds: 900 }),
  link: Object.freeze({ email: 3, ip: 10, windowSeconds: 900 }),
  resend: Object.freeze({ email: 3, ip: 10, windowSeconds: 900 }),
  account: Object.freeze({ email: 10, ip: 30, windowSeconds: 3600 }),
});
// The scope names of the emailed link are the ones pages/api/tenant/request-link.js always used.
const SCOPE = { link: ['link:email', 'link:ip'] };
export const TOO_MANY = 'Too many tries. Please wait a few minutes and try again.';

//   -> { ok: true } | { ok: false, kind: 'email' | 'ip' }
export async function checkAuthLimit(limited, action, { email, ip }) {
  const rule = AUTH_LIMITS[action];
  if (!rule) throw new Error(`no limit named ${action}`);
  const [emailScope, ipScope] = SCOPE[action] || [`auth:${action}:email`, `auth:${action}:ip`];
  const [byEmail, byIp] = await Promise.all([
    email ? limited(emailScope, String(email).trim().toLowerCase(), rule.email, rule.windowSeconds) : false,
    limited(ipScope, String(ip || 'unknown'), rule.ip, rule.windowSeconds),
  ]);
  if (byEmail) return { ok: false, kind: 'email' };
  if (byIp) return { ok: false, kind: 'ip' };
  return { ok: true };
}
