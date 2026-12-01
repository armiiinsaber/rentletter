// Stands in for @supabase/supabase-js: the service role client of the installed fake stack. The
// real admin module caches its client, so this proxy resolves the stack on every property read.
// With the fake auth installed (tests/helpers/fakeAuth.mjs), a client made with the public key is
// the one password check of lib/tenantAccount.js: it holds its own session and nothing else.
const stack = () => { const s = globalThis.__rlStack; if (!s) throw new Error('installFakeStack was not called'); return s; };
export function createClient(url, key) {
  const s = globalThis.__rlStack;
  if (s && s.auth && key && key === process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return s.auth.passwordClient();
  return new Proxy({}, { get: (_, p) => stack().db[p] });
}
