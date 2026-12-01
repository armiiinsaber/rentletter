// Stands in for @supabase/ssr: the RLS client of the installed fake stack. With the fake auth
// installed (tests/helpers/fakeAuth.mjs) the client is the request's own: its user comes from the
// session cookie it is handed, and setSession and signOut write that cookie through setAll.
const stack = () => { const s = globalThis.__rlStack; if (!s) throw new Error('installFakeStack was not called'); return s; };
export function createServerClient(url, key, options = {}) {
  const s = stack();
  if (s.auth && options && options.cookies) return s.auth.serverClient(options.cookies, s.rlsFor);
  return new Proxy({}, { get: (_, p) => stack().rls[p] });
}
// Without the fake auth: the name and the value, as it always was. With it: the path and the age too, so a browser in a walk keeps the cookie for the whole site.
export const serializeCookieHeader = (name, value, options = {}) => (globalThis.__rlStack && globalThis.__rlStack.auth ? `${name}=${value}; Path=${(options && options.path) || '/'}${options && options.maxAge != null ? `; Max-Age=${options.maxAge}` : ''}; SameSite=Lax` : `${name}=${value}`);
// The browser client is imported by lib/supabase/client.js from components; on the server it is never called.
export function createBrowserClient() { return new Proxy({}, { get: (_, p) => { if (p === 'auth') return { getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }; return () => { throw new Error(`browser client used on the server: ${String(p)}`); }; } }); }
