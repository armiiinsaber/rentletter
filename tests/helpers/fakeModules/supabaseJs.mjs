// Stands in for @supabase/supabase-js: the service role client of the installed fake stack. The
// real admin module caches its client, so this proxy resolves the stack on every property read.
// With the fake auth installed (tests/helpers/fakeAuth.mjs), a client made with any other key is
// the one password check of lib/tenantAccount.js: it holds its own session and nothing else.
const stack = () => { const s = globalThis.__rlStack; if (!s) throw new Error('installFakeStack was not called'); return s; };
export function createClient(url, key) {
  const s = globalThis.__rlStack;
  // The public key is inlined into a production build, so it is told apart by what it is not:
  // the service role key, which is only ever read at run time.
  if (s && s.auth && key !== process.env.SUPABASE_SERVICE_ROLE_KEY) return s.auth.passwordClient();
  return new Proxy({}, { get: (_, p) => stack().db[p] });
}
