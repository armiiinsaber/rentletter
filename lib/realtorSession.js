// lib/realtorSession.js  SERVER ONLY. Who a Supabase session belongs to, for every realtor route
// and page. One login per email serves a realtor and a tenant (lib/tenantAccount.js): a user made
// by the tenant sign up carries account_kind 'tenant' in app_metadata, written by the server when
// the user is made and never editable by the user. Such a user is a tenant only: no profiles row,
// no trial, no founder slot (db/031-tenant-accounts.sql), and no realtor route or page.
//
//   realtorUser(supabase) -> the signed in user, or null when nobody is signed in or the session
//                            is a tenant only account's
//
// Every realtor route reads its user through this function (or through withRealtor and
// requireRealtor, which call it); tests/routes/tenantRealtorWall.test.mjs fails on a route under
// pages/api, or a page, that reads a Supabase session any other way. The database refuses the
// same sessions on its own: db/031 adds a restrictive policy to every table a browser role reads.
export const ACCOUNT_KIND = Object.freeze({ TENANT: 'tenant' });
export const isTenantOnly = (user) => !!user && !!user.app_metadata && user.app_metadata.account_kind === ACCOUNT_KIND.TENANT;

export async function realtorUser(supabase) {
  const { data } = await supabase.auth.getUser();
  const user = data && data.user ? data.user : null;
  return user && !isTenantOnly(user) ? user : null;
}

// The realtor's own session, opened on this answer from a Supabase session the server just got
// for a right password (pages/api/auth/sign-in.js). The cookies are the ones the browser client
// has always written at sign in (@supabase/ssr: the same names, the same values, the same
// options), so every page and route reads the session exactly as before. They are added to the
// answer's Set-Cookie values, never put in their place.   -> true when the cookies are set
export async function openRealtorSession(req, res, session) {
  const { createServerClient, serializeCookieHeader } = await import('@supabase/ssr');
  const out = [];
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() { return Object.entries(req.cookies || {}).map(([name, value]) => ({ name, value: value || '' })); },
      setAll(list) { for (const c of list) out.push(serializeCookieHeader(c.name, c.value, c.options)); },
    },
  });
  const { error } = await client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  if (error || !out.length) return false;
  const held = res.getHeader ? res.getHeader('Set-Cookie') : null;
  res.setHeader('Set-Cookie', [...(held == null ? [] : Array.isArray(held) ? held : [String(held)]), ...out]);
  return true;
}
