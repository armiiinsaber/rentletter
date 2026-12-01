// tests/helpers/fakeAuth.mjs  TEST ONLY. Supabase Auth, as far as the code under test can tell:
// the users, their passwords, whether an email is confirmed, the sessions, and the three database
// triggers that hang on auth.users in production. Nothing here touches the network.
//
//   fakeAuth(db, { users })   -> auth, installed by installFakeStack({ auth: { users } })
//     auth.admin              the service role's auth.admin: createUser, getUserById,
//                             updateUserById, deleteUser, listUsers, signOut(jwt, scope)
//     auth.passwordClient()   a client with the public key that keeps nothing: signInWithPassword
//                             (the password is checked BEFORE the email is said to be unconfirmed,
//                             as the auth server does), signUp (the realtor's browser sign up),
//                             updateUser (as the signed in user), signOut
//     auth.serverClient(cookies, rlsFor)   the cookie client of @supabase/ssr: getUser from the
//                             session cookie, setSession and signOut through cookies.setAll
//     auth.leaked             a Set of passwords this auth server refuses as leaked (weak_password)
//     auth.users, auth.sessions, auth.founderSlots   the state, for a test to read
//
// THE TRIGGERS, as production holds them after db/031-tenant-accounts.sql (the SQL itself is
// proved against a real database by scripts/verify-migrations.mjs; this is the same rule in
// JavaScript so the fake tables move as the real ones would):
//   handle_new_user        a new user gets a profiles row (id, email, subscription_status
//                          'pending'), which profiles_start_trial turns into a 7 day trial, and a
//                          founder slot when it is confirmed as it is made. A user whose
//                          app_metadata marks it tenant only gets none of these.
//   handle_user_confirmed  a user whose email is confirmed gets a founder slot. A tenant only
//                          user gets none.
import { randomBytes, randomUUID } from 'node:crypto';

export const SESSION_COOKIE = 'sb-fake-auth-token';
const err = (code, message, status = 400) => ({ data: { user: null, session: null }, error: { code, message, status, name: 'AuthApiError' } });
const isTenantOnly = (u) => !!u && !!u.app_metadata && u.app_metadata.account_kind === 'tenant';
const publicUser = (u) => (u ? { id: u.id, email: u.email, email_confirmed_at: u.email_confirmed_at || null, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at || null, banned_until: u.banned_until || null, app_metadata: { provider: 'email', ...u.app_metadata }, user_metadata: { ...u.user_metadata }, identities: [{ provider: 'email' }], aud: 'authenticated', role: 'authenticated' } : null);

export function fakeAuth(db, { users: seed = [] } = {}) {
  const users = new Map(); const sessions = new Map(); const founderSlots = []; const leaked = new Set();
  const now = () => new Date().toISOString();
  const byEmail = (email) => [...users.values()].find((u) => u.email === String(email || '').trim().toLowerCase()) || null;
  const profiles = () => { if (!db.tables.profiles) db.tables.profiles = []; return db.tables.profiles; };
  // handle_new_user and profiles_start_trial.
  const onInsert = (u) => {
    if (isTenantOnly(u)) return;
    if (!profiles().some((p) => String(p.id) === String(u.id))) profiles().push({ id: u.id, email: u.email, subscription_status: 'pending', plan: 'trial', trial_ends_at: new Date(Date.now() + 7 * 86400000).toISOString(), created_at: now() });
    if (u.email_confirmed_at) founderSlots.push(u.id);
  };
  // handle_user_confirmed.
  const onConfirm = (u) => { if (!isTenantOnly(u)) founderSlots.push(u.id); };
  const make = ({ id = randomUUID(), email, password, confirmed = false, app_metadata = {}, user_metadata = {}, fire = true }) => {
    const u = { id, email: String(email).trim().toLowerCase(), password: String(password || ''), email_confirmed_at: confirmed ? now() : null, created_at: now(), last_sign_in_at: null, banned_until: null, app_metadata: { ...app_metadata }, user_metadata: { ...user_metadata } };
    users.set(u.id, u);
    if (fire) onInsert(u);
    return u;
  };
  // Seeded users are the ones the fixture already has rows for: no trigger fires for them.
  for (const s of seed) make({ ...s, confirmed: s.confirmed !== false, fire: false });
  const weak = (password) => (leaked.has(String(password)) ? { code: 'weak_password', message: 'Password is known to be weak and easy to guess, please choose a different one.', status: 422, name: 'AuthWeakPasswordError' } : null);
  const open = (u) => { const access_token = `fa_${randomBytes(24).toString('hex')}`; const refresh_token = `fr_${randomBytes(12).toString('hex')}`; sessions.set(access_token, { userId: u.id, refresh_token, createdAt: now() }); u.last_sign_in_at = now(); return { access_token, refresh_token, token_type: 'bearer', expires_in: 3600, user: publicUser(u) }; };
  const userOf = (token) => { const s = token ? sessions.get(token) : null; return s ? users.get(s.userId) || null : null; };
  const end = (token, scope = 'global') => { const s = sessions.get(token); if (!s) return; if (scope === 'local') sessions.delete(token); else for (const [k, v] of [...sessions]) if (v.userId === s.userId) sessions.delete(k); };
  const patch = (u, attrs = {}) => {
    if (attrs.password !== undefined) { const w = weak(attrs.password); if (w) return w; u.password = String(attrs.password); }
    if (attrs.email !== undefined) { const to = String(attrs.email).trim().toLowerCase(); const other = byEmail(to); if (other && other.id !== u.id) return { code: 'email_exists', message: 'A user with this email address has already been registered', status: 422 }; u.email = to; }
    if (attrs.app_metadata) u.app_metadata = { ...u.app_metadata, ...attrs.app_metadata };
    if (attrs.user_metadata) u.user_metadata = { ...u.user_metadata, ...attrs.user_metadata };
    if (attrs.email_confirm && !u.email_confirmed_at) { u.email_confirmed_at = now(); onConfirm(u); }
    return null;
  };

  const admin = {
    async createUser({ email, password, email_confirm = false, app_metadata = {}, user_metadata = {} } = {}) {
      if (byEmail(email)) return { data: { user: null }, error: { code: 'email_exists', message: 'A user with this email address has already been registered', status: 422 } };
      const w = weak(password); if (w) return { data: { user: null }, error: w };
      const u = make({ email, password, confirmed: !!email_confirm, app_metadata, user_metadata });
      return { data: { user: publicUser(u) }, error: null };
    },
    async getUserById(id) { const u = users.get(id); return u ? { data: { user: publicUser(u) }, error: null } : { data: { user: null }, error: { code: 'user_not_found', message: 'User not found', status: 404 } }; },
    async updateUserById(id, attrs) { const u = users.get(id); if (!u) return { data: { user: null }, error: { code: 'user_not_found', message: 'User not found', status: 404 } }; const e = patch(u, attrs); return e ? { data: { user: null }, error: e } : { data: { user: publicUser(u) }, error: null }; },
    async deleteUser(id) { users.delete(id); for (const [k, v] of [...sessions]) if (v.userId === id) sessions.delete(k); return { data: {}, error: null }; },
    async listUsers() { return { data: { users: [...users.values()].map(publicUser) }, error: null }; },
    async signOut(jwt, scope = 'global') { end(jwt, scope); return { data: null, error: null }; },
  };

  // The password grant. The auth server answers a wrong password and an unknown email alike, and
  // says "Email not confirmed" only once the password was right.
  const grant = (email, password) => {
    const u = byEmail(email);
    if (!u || !u.password || u.password !== String(password)) return err('invalid_credentials', 'Invalid login credentials');
    if (!u.email_confirmed_at) return err('email_not_confirmed', 'Email not confirmed');
    const session = open(u);
    return { data: { user: session.user, session }, error: null };
  };
  const passwordClient = () => {
    let token = null;
    return { auth: {
      async signInWithPassword({ email, password }) { const r = grant(email, password); token = r.data.session ? r.data.session.access_token : null; return r; },
      // The realtor's browser sign up: an unconfirmed user and, through the trigger, its profile.
      async signUp({ email, password, options = {} }) {
        if (byEmail(email)) return { data: { user: { ...publicUser(byEmail(email)), identities: [] }, session: null }, error: null };
        const w = weak(password); if (w) return { data: { user: null, session: null }, error: w };
        const u = make({ email, password, confirmed: false, user_metadata: options.data || {} });
        return { data: { user: publicUser(u), session: null }, error: null };
      },
      async updateUser(attrs) { const u = userOf(token); if (!u) return { data: { user: null }, error: { code: 'session_not_found', message: 'Auth session missing', status: 401 } }; const e = patch(u, attrs); return e ? { data: { user: null }, error: e } : { data: { user: publicUser(u) }, error: null }; },
      async getUser() { const u = userOf(token); return { data: { user: publicUser(u) }, error: u ? null : { message: 'Auth session missing' } }; },
      async signOut({ scope = 'global' } = {}) { if (token) end(token, scope); token = null; return { error: null }; },
    } };
  };

  // The cookie client. rlsFor(user) is the fake stack's row level security view for that user: a
  // tenant only user reads nothing through it, as db/031's restrictive policies have it.
  const serverClient = (cookies, rlsFor) => {
    const read = () => { const c = (cookies.getAll() || []).find((x) => x.name === SESSION_COOKIE); return c && c.value ? c.value : null; };
    let token = read();
    const write = (value) => cookies.setAll([{ name: SESSION_COOKIE, value: value || '', options: { path: '/', sameSite: 'lax', maxAge: value ? 400 * 24 * 3600 : 0 } }]);
    const view = () => { const u = userOf(token); return rlsFor(u && !isTenantOnly(u) ? publicUser(u) : null); };
    const auth = {
      async getUser() { const u = userOf(token); return { data: { user: publicUser(u) }, error: u ? null : { message: 'Auth session missing' } }; },
      async setSession({ access_token }) { if (!userOf(access_token)) return { data: { session: null, user: null }, error: { message: 'Invalid session' } }; token = access_token; write(token); return { data: { session: { access_token }, user: publicUser(userOf(token)) }, error: null }; },
      async signOut({ scope = 'global' } = {}) { if (token) end(token, scope); token = null; write(''); return { error: null }; },
      async exchangeCodeForSession() { return { data: { user: null, session: null }, error: { message: 'no code flow in the fake' } }; },
      async updateUser(attrs) { const u = userOf(token); if (!u) return { data: { user: null }, error: { message: 'Auth session missing' } }; const e = patch(u, attrs); return e ? { data: { user: null }, error: e } : { data: { user: publicUser(u) }, error: null }; },
    };
    return new Proxy({}, { get: (_, p) => (p === 'auth' ? auth : view()[p]) });
  };

  return { users, sessions, founderSlots, leaked, admin, passwordClient, serverClient, byEmail, make, publicUser, open, confirm: (email) => { const u = byEmail(email); if (u && !u.email_confirmed_at) { u.email_confirmed_at = now(); onConfirm(u); } return u; } };
}
