// lib/tenantAccount.js  SERVER ONLY. A tenant's account: one login per email (Supabase Auth, the
// same users a realtor signs in with), a password, and the profile that login owns.
//
// WHERE EACH THING LIVES
//   The login      Supabase Auth: the email, the password, whether the email is confirmed. A user
//                  made here carries account_kind 'tenant' in app_metadata from the moment it is
//                  made (the admin API, never the browser), so the database's sign up triggers
//                  give it no realtor profile, no trial and no founder slot (db/031), and
//                  lib/realtorSession.js refuses it on every realtor route.
//   The session    the tenant's own cookie (rl_tenant, http only; lib/tenantProfileStore.js), as
//                  the emailed link always opened it. A tenant only account never holds a Supabase
//                  cookie: each password check opens a Supabase session on the server and closes
//                  it again at once.
//   The profile    lib/tenantProfileStore.js, the only file that touches tenant_profiles.
//
// THE RULE: a profile is never linked to an unconfirmed email. An account whose email is not
// confirmed builds on a draft of its own (createDraft). confirmAccount is the only place a draft
// becomes the email's profile or an existing profile is handed to a login, and it is called only
// after the address was proved: the confirmation link, the emailed sign in link, the reset link
// (each sent to the address and used), or a sign in the auth server answered for a confirmed user.
//
// Every email here is sent by us (Resend, lib/tenantEmails.js) and every link is one of ours: a
// single use token, stored hashed, opened by a page with one button so a mail scanner that
// follows links confirms nothing. Nothing in this file reveals whether an email has an account.
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { getSupabaseAdminClient } from './supabase/admin';
import { isSupabaseConfigured, getSupabaseServerClient } from './supabase/server';
import { kvGetJson, kvSetJson, kvDel } from './docRequest';
import { logServerError } from './serverLog';
import { isCommonPassword } from './commonPasswords';
import { ACCOUNT_KIND, isTenantOnly, realtorUser } from './realtorSession';
import {
  normalizeEmail, isEmail, kvReady, accountsReady, createDraft, getProfileByAuthUser, findDraftByEmail, ensureProfileForEmail, blankProfile, saveProfile,
  promoteDraft, linkAccount, retireDraft, releaseAccount, getPersonal, savePersonal, saveAbout, createSession, sessionCookie, sessionProfile, endAllSessions, applyEmailChange, getProfileById,
} from './tenantProfileStore';
import { profilePhoto, putProfilePhoto, removeProfilePhoto } from './tenantVault';
import { confirmAccountEmail, resetPasswordEmail } from './tenantEmails';

export const PASSWORD_MIN = 10;
export const CONFIRM_TTL = 24 * 3600;      // the confirmation link: a day
export const RESET_TTL = 30 * 60;          // the reset link: 30 minutes
export const SUPPORT_EMAIL = 'info@rentletter.ca';
export const COPY = Object.freeze({
  wrong: 'Email or password is not right.',
  exists: 'This email already has an account. Sign in instead.',
  tooShort: `Use at least ${PASSWORD_MIN} characters.`,
  common: 'That password is one of the most common ones. Please choose another.',
  leaked: 'That password has appeared in a data leak. Please choose another.',
  unavailable: 'Accounts are not available right now. Please try again shortly.',
  failed: 'Something went wrong. Please try again.',
  tenantAtRealtorDoor: `This email is set up as a tenant. Contact us to add a realtor account. ${SUPPORT_EMAIL}`,
  confirmFirst: 'Please confirm your email first, check your inbox for the confirmation link.',
  needConfirmed: 'Confirm your email first. We sent you a link when you signed up.',
});

// ── the password rules ──────────────────────────────────────────────────────────────────────────
// At least 10 characters, and never one of the bundled common passwords (lib/commonPasswords.js).
//   -> null when the password may be used, or the line to show
export function passwordProblem(password) {
  const p = String(password == null ? '' : password);
  if (p.length < PASSWORD_MIN) return COPY.tooShort;
  if (isCommonPassword(p)) return COPY.common;
  return null;
}
// The auth server's own refusal of a password (its leaked password protection, when the project
// has it on, answers weak_password).
const isWeak = (error) => !!error && (/weak_password/i.test(String(error.code || '')) || /pwned|leaked|weak password|known to be/i.test(String(error.message || '')));
const isExists = (error) => !!error && (/email_exists|user_already_exists/i.test(String(error.code || '')) || /already (been )?registered|already exists/i.test(String(error.message || '')));
const isUnconfirmed = (error) => !!error && (/email_not_confirmed/i.test(String(error.code || '')) || /email not confirmed/i.test(String(error.message || '')));

// ── the two clients ─────────────────────────────────────────────────────────────────────────────
export const accountsConfigured = () => isSupabaseConfigured() && !!process.env.SUPABASE_SERVICE_ROLE_KEY && kvReady();
const adminAuth = () => getSupabaseAdminClient().auth.admin;
// A client with the public key that keeps nothing: one password check, then it is dropped.
const passwordClient = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

// ── single use links (stored hashed; the token itself is never logged) ──────────────────────────
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const LINK = { confirm: { key: 'tconfirm', ttl: CONFIRM_TTL }, reset: { key: 'treset', ttl: RESET_TTL } };
async function mintLink(kind, payload) { const t = newToken(); await kvSetJson(`${LINK[kind].key}:${hash(t)}`, { ...payload, createdAt: new Date().toISOString() }, LINK[kind].ttl); return t; }
export async function peekLink(kind, t) { if (!t || String(t).length < 20 || !LINK[kind]) return null; const rec = await kvGetJson(`${LINK[kind].key}:${hash(t)}`); return rec && rec.userId ? rec : null; }
async function consumeLink(kind, t) { const rec = await peekLink(kind, t); if (!rec) return null; await kvDel(`${LINK[kind].key}:${hash(t)}`); return rec; }

const site = () => process.env.NEXT_PUBLIC_SITE_URL || 'https://rentletter.ca';
async function mail(to, subject, html, tag, url) {
  if (process.env.RESEND_API_KEY) {
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({ from: 'Rentletter <hello@rentletter.ca>', to, subject, html });
  } else if (process.env.NODE_ENV !== 'production') console.warn(`[${tag}] RESEND_API_KEY not set: dev-only link:`, url);
}

// ── the cookies of one answer ───────────────────────────────────────────────────────────────────
// Set-Cookie values are added, never replaced: one answer can carry the tenant's cookie and the
// realtor's (lib/realtorSession.js openRealtorSession).
export function addCookie(res, value) {
  const held = res.getHeader ? res.getHeader('Set-Cookie') : null;
  const list = held == null ? [] : Array.isArray(held) ? held : [String(held)];
  res.setHeader('Set-Cookie', [...list, value]);
}
// The tenant's session, opened on this answer. proved: the address was just proved by a link.
export async function openTenantSession(res, profile, { proved = false } = {}) {
  const token = await createSession(profile.id, { proved });
  addCookie(res, sessionCookie(token));
  return token;
}

// ── sign up ─────────────────────────────────────────────────────────────────────────────────────
// A new login, marked tenant only as it is made, and the draft it builds on. The confirmation
// email goes out; the tenant is signed in at once and can start on the draft.
//   -> { ok: true, profile } | { ok: false, reason: 'exists' | 'password' | 'unavailable' | 'error', message }
export async function signUpTenant({ firstName, lastName, email, password }) {
  const address = normalizeEmail(email);
  const problem = passwordProblem(password);
  if (problem) return { ok: false, reason: 'password', message: problem };
  if (!accountsConfigured() || !(await accountsReady())) return { ok: false, reason: 'unavailable', message: COPY.unavailable };
  const first = String(firstName || '').trim().slice(0, 80); const last = String(lastName || '').trim().slice(0, 80);
  const { data, error } = await adminAuth().createUser({
    email: address, password, email_confirm: false,
    app_metadata: { account_kind: ACCOUNT_KIND.TENANT },
    user_metadata: { first_name: first, last_name: last },
  });
  if (error || !data || !data.user) {
    if (isExists(error)) return { ok: false, reason: 'exists', message: COPY.exists };
    if (isWeak(error)) return { ok: false, reason: 'password', message: COPY.leaked };
    logServerError('[tenant/account] sign up', error || new Error('no user'), {});
    return { ok: false, reason: 'error', message: COPY.failed };
  }
  const user = data.user;
  let profile = null;
  try { profile = await createDraft(address, user.id, { firstName: first, lastName: last }); }
  catch (e) {
    // No draft, no account: the login is taken back so the email can sign up again.
    logServerError('[tenant/account] draft', e, {});
    try { await adminAuth().deleteUser(user.id); } catch (e2) { /* an unconfirmed login with nothing behind it */ }
    return { ok: false, reason: 'error', message: COPY.failed };
  }
  try { await sendConfirmation(profile); } catch (e) { logServerError('[tenant/account] confirmation email', e, {}); }
  return { ok: true, profile };
}

// The confirmation email, for an account that is not confirmed yet. Sent again on request.
export async function sendConfirmation(profile) {
  if (!profile || !profile.draft || !profile.authUserId) return false;
  const token = await mintLink('confirm', { userId: profile.authUserId, email: profile.email });
  const url = `${site()}/my-application/confirm?t=${encodeURIComponent(token)}&k=account`;
  await mail(profile.email, 'Confirm your email for Rentletter', confirmAccountEmail(url), 'tenant/account', url);
  return true;
}

// ── confirming, and the takeover ────────────────────────────────────────────────────────────────
// The address of this login was proved. Its draft becomes the email's profile; or, when a profile
// already holds that exact email, the login takes that profile over: the profile keeps everything
// it has, what the draft holds fills only what the profile leaves empty, and nothing is lost.
// Called twice it changes nothing the second time.   -> the profile the login owns, or null
export async function confirmAccount(user, { at = new Date().toISOString() } = {}) {
  if (!user || !user.id || !isEmail(user.email)) return null;
  const email = normalizeEmail(user.email);
  const own = await getProfileByAuthUser(user.id);
  if (own && !own.draft) return own;
  const existing = await ensureProfileForEmail(email);
  if (existing && (!own || existing.id !== own.id)) {
    // A profile another login already owns is never handed over.
    if (existing.authUserId && existing.authUserId !== user.id) return null;
    if (own) { await mergeDraft(existing, own); await releaseAccount(own); }
    await linkAccount(existing, user.id, at);
    if (own) await retireDraft(own, existing);
    return existing;
  }
  if (own) return promoteDraft(own, at);
  // No draft and no profile (a realtor's login at the tenant door): a new profile for the email.
  const fresh = blankProfile(email);
  fresh.authUserId = user.id; fresh.draft = false; fresh.emailVerifiedAt = at; fresh.lastActiveAt = at;
  return saveProfile(fresh);
}
const empty = (v) => v == null || String(v).trim() === '';
// What the draft holds goes to the profile only where the profile has nothing: the facts, the
// consent to keep documents, the words and the offer, the documents and the facts read from them,
// the photo. Each part stands alone: one that cannot move leaves the others moved.
async function mergeDraft(profile, draft) {
  if (draft.facts) {
    if (!profile.facts) { profile.facts = { ...draft.facts, email: profile.email }; profile.factsUpdatedAt = draft.factsUpdatedAt || new Date().toISOString(); profile.factsSource = 'profile-edit'; }
    else { let filled = false; for (const [k, v] of Object.entries(draft.facts)) if (k !== 'email' && !empty(v) && empty(profile.facts[k])) { profile.facts[k] = v; filled = true; } if (filled) profile.profileRevision = (profile.profileRevision || 0) + 1; }
  }
  if (draft.vaultConsentAt && !profile.vaultConsentAt) profile.vaultConsentAt = draft.vaultConsentAt;
  await saveProfile(profile);
  let admin = null;
  try { admin = getSupabaseAdminClient(); } catch (e) { return; }
  try {
    const [mine, theirs] = await Promise.all([getPersonal(profile.id), getPersonal(draft.id)]);
    if (mine.available && theirs.available) {
      if (!mine.about && theirs.about) await saveAbout(profile, theirs.about);
      if (mine.prepayMonths == null && theirs.prepayMonths != null) await savePersonal(profile, { prepay_months: theirs.prepayMonths });
      if (!mine.photo && theirs.photo) {
        const got = await profilePhoto(admin, { profileId: draft.id, path: theirs.photo.path, mime: theirs.photo.mime });
        const put = got.ok ? await putProfilePhoto(admin, { profileId: profile.id, bytes: got.bytes, mime: got.mime }) : { ok: false };
        if (put.ok && (await savePersonal(profile, { photo_path: put.path, photo_mime: got.mime, photo_added_at: theirs.photo.addedAt || new Date().toISOString() }))) await removeProfilePhoto(admin, { profileId: draft.id, path: theirs.photo.path });
      }
    }
  } catch (e) { logServerError('[tenant/account] merge personal', e, {}); }
  try {
    await admin.from('tenant_profile_documents').update({ tenant_profile_id: profile.id }).eq('tenant_profile_id', draft.id);
    const { data: held } = await admin.from('tenant_profile_checks').select('kind').eq('tenant_profile_id', profile.id);
    const kinds = new Set((held || []).map((r) => r.kind));
    const { data: theirs } = await admin.from('tenant_profile_checks').select('id, kind').eq('tenant_profile_id', draft.id);
    for (const c of theirs || []) if (!kinds.has(c.kind)) await admin.from('tenant_profile_checks').update({ tenant_profile_id: profile.id }).eq('id', c.id);
  } catch (e) { /* before db/018 there is no vault to move */ }
}

// The confirmation link was used (the one button of /my-application/confirm).
//   -> { ok: true, profile } | { ok: false }
export async function confirmWithLink(token) {
  const rec = await consumeLink('confirm', token);
  if (!rec) return { ok: false };
  return proveAccount(rec.userId);
}
// The address of this login was proved by a link sent to it: the login is marked confirmed and
// the profile is settled. Only for a login whose email is still the one the link was sent to.
async function proveAccount(userId, sentTo = null) {
  try {
    const { data, error } = await adminAuth().getUserById(userId);
    const user = !error && data ? data.user : null;
    if (!user) return { ok: false };
    if (sentTo && normalizeEmail(user.email) !== normalizeEmail(sentTo)) return { ok: false };
    if (!user.email_confirmed_at) {
      const done = await adminAuth().updateUserById(userId, { email_confirm: true });
      if (done.error) { logServerError('[tenant/account] confirm', done.error, {}); return { ok: false }; }
    }
    const profile = await confirmAccount({ id: user.id, email: user.email });
    return profile ? { ok: true, profile, user } : { ok: false };
  } catch (e) { logServerError('[tenant/account] confirm', e, {}); return { ok: false }; }
}
// The emailed sign in link was used for this email (pages/api/tenant/verify.js): if an account
// that is not confirmed yet signed up with it, that click proved the address.
//   -> the profile the account now owns, or null when no such account waits
export async function confirmByEmailedLink(email) {
  try {
    if (!accountsConfigured() || !(await accountsReady())) return null;
    const draft = await findDraftByEmail(email);
    if (!draft || !draft.authUserId) return null;
    const r = await proveAccount(draft.authUserId, email);
    return r.ok ? r.profile : null;
  } catch (e) { return null; }
}

// ── the password check ──────────────────────────────────────────────────────────────────────────
// One try of an email and a password against the auth server. It answers the same nothing for an
// email with no account and for a wrong password.
//   -> { state: 'confirmed', user, session, close } | { state: 'unconfirmed' } | { state: 'wrong' }
// The auth server checks the password before it says the email is not confirmed, so 'unconfirmed'
// means the password was right. close() ends the Supabase session this check opened.
export async function checkPassword(email, password) {
  if (!isEmail(email) || !password) return { state: 'wrong' };
  const client = passwordClient();
  let data = null; let error = null;
  try { ({ data, error } = await client.auth.signInWithPassword({ email: normalizeEmail(email), password: String(password) })); }
  catch (e) { return { state: 'failed' }; }
  if (error) return isUnconfirmed(error) ? { state: 'unconfirmed' } : { state: 'wrong' };
  if (!data || !data.user || !data.session) return { state: 'wrong' };
  return { state: 'confirmed', user: data.user, session: data.session, client, close: async () => { try { await client.auth.signOut({ scope: 'local' }); } catch (e) { /* it expires on its own */ } } };
}

// ── sign in ─────────────────────────────────────────────────────────────────────────────────────
// What a right password opens. door: 'tenant' or 'realtor', the page the person signed in on.
//   -> { ok: false, reason: 'wrong' | 'failed' | 'tenant_only' | 'confirm_first' }
//    | { ok: true, tenant: profile | null, realtor: { user, session } | null, close }
//   A tenant only login: its profile (its draft while the email is not confirmed), never a
//   realtor session. A realtor's login: the realtor session, and the tenant profile it owns if it
//   has one; at the tenant door one is made, or the email's profile taken over, since a realtor's
//   email is confirmed. An unconfirmed realtor sign up is told to confirm first, as before.
export async function signIn({ email, password, door }) {
  const checked = await checkPassword(email, password);
  if (checked.state === 'wrong' || checked.state === 'failed') return { ok: false, reason: checked.state };
  const ready = accountsConfigured() && (await accountsReady());
  if (checked.state === 'unconfirmed') {
    const draft = ready ? await findDraftByEmail(email) : null;
    if (draft) return { ok: true, tenant: draft, realtor: null, close: async () => {} };
    return { ok: false, reason: 'confirm_first' };
  }
  const { user, session, close } = checked;
  if (isTenantOnly(user)) {
    const profile = ready ? await confirmAccount({ id: user.id, email: user.email }) : null;
    if (!profile) { await close(); return { ok: false, reason: 'failed' }; }
    return { ok: true, tenant: profile, realtor: null, tenantOnly: true, close };
  }
  let tenant = null;
  if (ready) {
    tenant = await getProfileByAuthUser(user.id);
    if (tenant && tenant.draft) tenant = await confirmAccount({ id: user.id, email: user.email });
    if (!tenant && door === 'tenant') tenant = await confirmAccount({ id: user.id, email: user.email });
  }
  return { ok: true, tenant: tenant || null, realtor: { user, session }, close };
}

// ── the two sides of one login ──────────────────────────────────────────────────────────────────
// The door a person signs in at decides where they land (pages/api/auth/sign-in.js). A login that
// is both a realtor and a tenant moves between the two with a button and no second password
// (pages/api/auth/switch.js), under these rules:
//   to the tenant side    asked with the realtor's own session. The profile that login owns is
//                         opened in the tenant's cookie, the same session a right password at
//                         either door opens. A draft is never opened this way.
//   to the realtor side   asked with the tenant's session. Nothing is opened here: the realtor's
//                         session is the one the password sign in set, and it must belong to the
//                         same login as the profile. With none, or another login's, the answer
//                         is the realtor's door.
// The sessions a request holds: the realtor's (through the shared check, which refuses a tenant
// only login) and the tenant's own cookie.   -> { realtor: user | null, tenant: profile | null }
export async function sessionsOf(req, res) {
  let realtor = null; let tenant = null;
  if (isSupabaseConfigured()) { try { realtor = await realtorUser(getSupabaseServerClient(req, res)); } catch (e) { realtor = null; } }
  try { tenant = await sessionProfile(req); } catch (e) { tenant = null; }
  return { realtor, tenant };
}
// Is the login behind this profile a realtor's too? A tenant only login is marked as it is made.
export async function loginIsRealtor(userId) {
  if (!userId || !accountsConfigured()) return false;
  try {
    const { data, error } = await adminAuth().getUserById(userId);
    const user = !error && data ? data.user : null;
    return !!user && !isTenantOnly(user);
  } catch (e) { return false; }
}
// The profile a realtor's login owns on the tenant side, never a draft.   -> profile | null
export async function tenantSideOf(user) {
  if (!user || !user.id || isTenantOnly(user)) return null;
  if (!accountsConfigured() || !(await accountsReady())) return null;
  const profile = await getProfileByAuthUser(user.id);
  return profile && !profile.draft ? profile : null;
}
// What this request may switch to.   realtor: the realtor session's user or null; tenant: the
// tenant session's profile or null.   -> { tenant: boolean, realtor: boolean }
export async function sidesOffered({ realtor = null, tenant = null } = {}) {
  const out = { tenant: false, realtor: false };
  if (realtor) out.tenant = !!(await tenantSideOf(realtor));
  if (tenant && tenant.authUserId && !tenant.draft) out.realtor = realtor && realtor.id === tenant.authUserId ? true : await loginIsRealtor(tenant.authUserId);
  return out;
}

// ── forgot password ─────────────────────────────────────────────────────────────────────────────
// A reset link for the account behind this email, when there is one. The caller answers the same
// either way. An account is found by the profile it owns, or by its draft.
export async function requestReset(email) {
  if (!accountsConfigured() || !(await accountsReady())) return false;
  const address = normalizeEmail(email);
  const draft = await findDraftByEmail(address);
  let userId = draft && draft.authUserId ? draft.authUserId : null;
  if (!userId) { const p = await ensureProfileForEmail(address); userId = p && p.authUserId ? p.authUserId : null; }
  if (!userId) return false;
  const token = await mintLink('reset', { userId, email: address });
  const url = `${site()}/tenant/reset?t=${encodeURIComponent(token)}`;
  await mail(address, 'Set a new Rentletter password', resetPasswordEmail(url), 'tenant/account', url);
  return true;
}
// The reset link was used with a new password. The link went to the address, so the address is
// proved too: an account not confirmed until now is confirmed by it.
//   -> { ok: true, profile } | { ok: false, reason: 'password' | 'expired' | 'error', message }
export async function resetWithLink(token, password) {
  const problem = passwordProblem(password);
  if (problem) return { ok: false, reason: 'password', message: problem };
  const rec = await peekLink('reset', token);
  if (!rec) return { ok: false, reason: 'expired', message: 'This link has expired. Ask for a new one.' };
  const set = await adminAuth().updateUserById(rec.userId, { password: String(password) });
  if (set.error) {
    if (isWeak(set.error)) return { ok: false, reason: 'password', message: COPY.leaked };
    logServerError('[tenant/account] reset', set.error, {});
    return { ok: false, reason: 'error', message: COPY.failed };
  }
  await consumeLink('reset', token);
  const proved = await proveAccount(rec.userId, rec.email);
  if (!proved.ok) return { ok: false, reason: 'error', message: COPY.failed };
  // A new password ends every tenant session opened with the old one.
  await endAllSessions(proved.profile.id);
  return { ok: true, profile: await getProfileById(proved.profile.id) };
}

// ── the account's own settings ──────────────────────────────────────────────────────────────────
// A new password, for the tenant who knows the current one.
//   -> { ok: true } | { ok: false, reason: 'wrong' | 'password' | 'error', message }
export async function changePassword(profile, current, next) {
  if (!profile || !profile.authUserId) return { ok: false, reason: 'error', message: COPY.failed };
  const problem = passwordProblem(next);
  if (problem) return { ok: false, reason: 'password', message: problem };
  const checked = await checkPassword(profile.email, current);
  if (checked.state !== 'confirmed' && checked.state !== 'unconfirmed') return { ok: false, reason: 'wrong', message: 'Your current password is not right.' };
  let error = null;
  try {
    // A confirmed account changes it as itself, so the auth server's own password rules apply.
    if (checked.state === 'confirmed') { ({ error } = await checked.client.auth.updateUser({ password: String(next) })); await checked.close(); }
    else ({ error } = await adminAuth().updateUserById(profile.authUserId, { password: String(next) }));
  } catch (e) { error = e; }
  if (error) {
    if (isWeak(error)) return { ok: false, reason: 'password', message: COPY.leaked };
    logServerError('[tenant/account] change password', error, {});
    return { ok: false, reason: 'error', message: COPY.failed };
  }
  return { ok: true };
}
// Sign out everywhere: every tenant session of the profile, on every device. A tenant only login
// holds no Supabase session to end (each password check closes its own). supabase: the cookie
// client of this request, when the same person is also signed in as a realtor here; its
// sessions end everywhere too.
export async function signOutEverywhere(profile, { supabase = null } = {}) {
  await endAllSessions(profile.id);
  if (supabase && profile.authUserId) {
    try { const { data } = await supabase.auth.getUser(); if (data && data.user && data.user.id === profile.authUserId) await supabase.auth.signOut({ scope: 'global' }); } catch (e) { /* the tenant's own sessions are ended */ }
  }
  return true;
}
// A confirmed change of email (pages/api/tenant/verify-email-change.js): the login moves to the
// new address first, confirmed, since the link went there; then the profile is re keyed. A new
// address another login holds is refused as taken, and nothing changes.
//   -> { ok: true, profile } | { ok: false, reason: 'missing' | 'taken' | 'error' }
export async function applyAccountEmailChange(profileId, newEmail) {
  const p = await getProfileById(profileId);
  if (!p) return { ok: false, reason: 'missing' };
  if (!p.authUserId) return applyEmailChange(profileId, newEmail);
  if (p.draft) return { ok: false, reason: 'error' };
  const before = p.email;
  const moved = await adminAuth().updateUserById(p.authUserId, { email: normalizeEmail(newEmail), email_confirm: true });
  if (moved.error) return { ok: false, reason: isExists(moved.error) ? 'taken' : 'error' };
  const r = await applyEmailChange(profileId, newEmail);
  if (!r.ok) { try { await adminAuth().updateUserById(p.authUserId, { email: before, email_confirm: true }); } catch (e) { /* reported below */ } }
  return r;
}
