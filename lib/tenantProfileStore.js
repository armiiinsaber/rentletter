// lib/tenantProfileStore.js
// SERVER-ONLY. The unified tenant profile: ONE profile per email, holding the durable facts a
// tenant reuses across listings, plus the list of applications they've submitted.
//
// MODEL — profile is the SOURCE, applications are SNAPSHOTS:
//   • A submitted application (app:{RL} in KV, mirrored to Supabase `applications`) is frozen at
//     what the realtor received. Editing the PROFILE never touches it.
//   • A new submission refreshes the profile's facts (the tenant just reviewed+confirmed them —
//     they are the most current truth) and appends the application to the profile's list.
//   • The per-application edit path (/api/application/manage `update`, owner-token auth) still
//     edits THAT snapshot in place and is flagged realtor side as "edited after documents".
//
// STORAGE (graceful before db/tenant-profiles.sql runs):
//   KV (Upstash, same store as app:{RL}) is always written and read first:
//     tprofile:{emailKey}      → profile record                      (TTL 2y, refreshed on access)
//     tprofile_id:{profileId}  → emailKey pointer (sessions key by id so an email change is cheap)
//     tprofile_apps:{emailKey} → list of RLs (email → applications index)
//     tprofile_rl:{RL}         → profileId (snapshot → profile; survives an email change)
//     tprofile_alias:{emailKey}→ profileId for an email the profile USED to have
//     tmagic:{sha256(token)}   → { email }        15-min single-use recovery link
//     tsession:{sha256(token)} → { profileId }    30-day session (httpOnly cookie)
//     temail:{sha256(token)}   → { profileId, newEmail }  60-min email-change confirmation
//     trl:{scope}:{bucket}     → rate-limit counters
//     tprofile_auth:{userId}   → { id } of the profile an account owns (lib/tenantAccount.js)
//     tdraft:{emailKey}        → { id } of the draft an unconfirmed account builds on
//     tprofile_moved:{draftId} → { to } the profile that took a retired draft's place
//
// ACCOUNTS (db/031-tenant-accounts.sql, lib/tenantAccount.js): a profile can belong to a login
// (authUserId, tenant_profiles.auth_user_id). An account whose email is not confirmed yet builds
// on a DRAFT: a profile of its own, stored under a key made from the account's id and never
// under its email, so nothing that looks a profile up by email (a submission, the emailed link,
// the lazy backfill) can ever reach it or add to it. Confirming the email is the only thing that
// turns a draft into the email's profile, or hands the email's existing profile to the account.
//   Supabase `tenant_profiles` (service role only) is the DURABLE copy: written through on every
//   save, read when KV has expired. If the table doesn't exist yet, writes/reads are skipped
//   with a one-line warning and KV alone carries the feature.
//
// Tokens are generated with crypto.randomBytes and stored HASHED — a KV dump yields nothing
// usable, and tokens are never logged.
import crypto from 'crypto';
import { kvGet, kvIncr, kvExpire } from './kv';
import { withName, formFromApplication, EMPTY_FORM } from './tenantProfile';
import { getSupabaseAdminClient } from './supabase/admin';
import { isSupabaseConfigured } from './supabase/server';
import { creditLines } from './creditShared';
import { activeReport } from './docVerifications';

const PROFILE_TTL = 2 * 365 * 24 * 3600;
export const MAGIC_TTL = 15 * 60;
export const SESSION_TTL = 30 * 24 * 3600;
export const EMAIL_CHANGE_TTL = 60 * 60;
export const COOKIE_NAME = 'rl_tenant';

const base = () => (process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
const auth = () => ({ Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` });
export const kvReady = () => !!(base() && process.env.KV_REST_API_TOKEN);

async function kvSet(key, value, ttl) {
  const r = await fetch(`${base()}/set/${key}`, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  if (!r.ok) throw new Error(`KV set ${r.status}`);
  if (ttl) await fetch(`${base()}/expire/${key}/${ttl}`, { method: 'POST', headers: auth() });
}
async function kvDel(key) { try { await fetch(`${base()}/del/${key}`, { method: 'POST', headers: auth() }); } catch (e) { /* ignore */ } }
async function kvLpush(key, value) { try { await fetch(`${base()}/lpush/${key}/${encodeURIComponent(value)}`, { method: 'POST', headers: auth() }); } catch (e) { /* ignore */ } }
async function kvLrange(key) {
  try { const r = await fetch(`${base()}/lrange/${key}/0/-1`, { headers: auth() }); const d = await r.json(); return Array.isArray(d?.result) ? d.result : []; } catch (e) { return []; }
}

// ── keys, tokens ────────────────────────────────────────────────────────────────────────
export const normalizeEmail = (e) => String(e || '').trim().toLowerCase();
export const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(e));
export const emailKey = (email) => crypto.createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 32);
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('base64url');
const newId = () => crypto.randomUUID();

// ── Supabase (durable copy; tolerant of the table not existing yet) ─────────────────────
let tableMissing = false;
function admin() { return isSupabaseConfigured() && process.env.SUPABASE_SERVICE_ROLE_KEY ? getSupabaseAdminClient() : null; }
let provedColumnsMissing = false;
function isMissingProvedColumn(err) { return /email_verified_at|last_active_at/.test(String(err?.message || '')); }
let vaultColumnMissing = false;
// db/031-tenant-accounts.sql: the login a profile belongs to and whether it is a draft. Sent only
// for a profile that has either, and only while the columns exist.
let accountColumnsMissing = false;
function isMissingAccountColumn(err) { return /auth_user_id|draft|sessions_valid_after/.test(String(err?.message || '')); }
let sharesColumnMissing = false;
function isMissingSharesColumn(err) { return /shares_opened_at/.test(String(err?.message || '')); }
function isMissingVaultColumn(err) { return /vault_consent_at/.test(String(err?.message || '')); }
function isMissingTable(err) { return /tenant_profiles|schema cache|relation .* does not exist/i.test(String(err?.message || '')); }
async function dbUpsert(profile) {
  const a = admin(); if (!a || tableMissing) return false;
  const row = {
    id: profile.id, email: profile.email, email_key: profile.emailKey,
    facts: profile.facts, applications: profile.applications,
    facts_updated_at: profile.factsUpdatedAt, profile_revision: profile.profileRevision,
    created_at: profile.createdAt, updated_at: profile.updatedAt,
  };
  // db/015-profile-verified-email.sql: when the address was proved and when the tenant was last
  // here. Sent only once known and only while the columns exist; a database from before db/015
  // refuses the unknown column once, and the row is written without them from then on.
  const extra = {};
  if (!provedColumnsMissing) { if (profile.emailVerifiedAt) extra.email_verified_at = profile.emailVerifiedAt; if (profile.lastActiveAt) extra.last_active_at = profile.lastActiveAt; }
  // db/018-profile-vault.sql: when the tenant agreed to keep documents in the profile. Sent only
  // once given and only while the column exists; before db/018 it stays in the KV record.
  const vault = {};
  if (!vaultColumnMissing && profile.vaultConsentAt) vault.vault_consent_at = profile.vaultConsentAt;
  const account = {};
  if (!accountColumnsMissing && (profile.authUserId || profile.draft !== undefined)) { account.auth_user_id = profile.authUserId || null; account.draft = !!profile.draft; account.sessions_valid_after = profile.sessionsValidAfter || null; }
  // db/035-profile-shares-opened.sql: when the tenant first opened Who can see your profile. Sent
  // only once known and only while the column exists; before db/035 it stays in the KV record.
  const opened = {};
  if (!sharesColumnMissing && profile.sharesOpenedAt) opened.shares_opened_at = profile.sharesOpenedAt;
  let { error } = await a.from('tenant_profiles').upsert({ ...row, ...extra, ...vault, ...account, ...opened }, { onConflict: 'id' });
  if (error && Object.keys(opened).length && isMissingSharesColumn(error)) {
    sharesColumnMissing = true;
    console.warn('[tenantProfileStore] shares_opened_at missing: run db/035-profile-shares-opened.sql (kept in KV until then)');
    ({ error } = await a.from('tenant_profiles').upsert({ ...row, ...extra, ...vault, ...account }, { onConflict: 'id' }));
  }
  if (error && Object.keys(account).length && isMissingAccountColumn(error)) {
    accountColumnsMissing = true;
    console.warn('[tenantProfileStore] auth_user_id and draft missing: run db/031-tenant-accounts.sql (kept in KV until then)');
    ({ error } = await a.from('tenant_profiles').upsert({ ...row, ...extra, ...vault }, { onConflict: 'id' }));
  }
  if (error && Object.keys(vault).length && isMissingVaultColumn(error)) {
    vaultColumnMissing = true;
    console.warn('[tenantProfileStore] vault_consent_at missing: run db/018-profile-vault.sql (kept in KV until then)');
    ({ error } = await a.from('tenant_profiles').upsert({ ...row, ...extra }, { onConflict: 'id' }));
  }
  if (error && Object.keys(extra).length && isMissingProvedColumn(error)) {
    provedColumnsMissing = true;
    console.warn('[tenantProfileStore] email_verified_at and last_active_at missing: run db/015-profile-verified-email.sql (kept in KV until then)');
    ({ error } = await a.from('tenant_profiles').upsert(row, { onConflict: 'id' }));
  }
  if (error) {
    if (isMissingTable(error)) { tableMissing = true; console.warn('[tenantProfileStore] tenant_profiles table missing — run db/tenant-profiles.sql (KV-only until then)'); }
    else console.error('[tenantProfileStore] upsert failed', error.message);
    return false;
  }
  return true;
}
async function dbGet(col, val, also = null) {
  const a = admin(); if (!a || tableMissing) return null;
  let q = a.from('tenant_profiles').select('*').eq(col, val);
  if (also) for (const [k, v] of Object.entries(also)) q = q.eq(k, v);
  const { data, error } = await q.maybeSingle();
  if (error) { if (isMissingTable(error)) tableMissing = true; return null; }
  if (!data) return null;
  return {
    id: data.id, email: data.email, emailKey: data.email_key, facts: data.facts || {}, applications: data.applications || [],
    factsUpdatedAt: data.facts_updated_at, profileRevision: data.profile_revision || 0, createdAt: data.created_at, updatedAt: data.updated_at,
    ...(data.email_verified_at ? { emailVerifiedAt: data.email_verified_at } : {}), ...(data.last_active_at ? { lastActiveAt: data.last_active_at } : {}),
    ...(data.vault_consent_at ? { vaultConsentAt: data.vault_consent_at } : {}),
    ...(data.auth_user_id ? { authUserId: data.auth_user_id } : {}), ...(data.auth_user_id || data.draft ? { draft: !!data.draft } : {}),
    ...(data.sessions_valid_after ? { sessionsValidAfter: data.sessions_valid_after } : {}),
    ...(data.shares_opened_at ? { sharesOpenedAt: data.shares_opened_at } : {}),
  };
}
async function dbDelete(id) { const a = admin(); if (!a || tableMissing) return; try { await a.from('tenant_profiles').delete().eq('id', id); } catch (e) { /* ignore */ } }

// ── profile CRUD ────────────────────────────────────────────────────────────────────────
export function blankProfile(email) {
  const now = new Date().toISOString();
  return { id: newId(), email: normalizeEmail(email), emailKey: emailKey(email), facts: null, factsUpdatedAt: null, factsSource: null, applications: [], profileRevision: 0, createdAt: now, updatedAt: now, pendingEmail: null };
}

export async function getProfileByEmail(email) {
  if (!kvReady()) return null;
  const key = emailKey(email);
  let p = await kvGet(`tprofile:${key}`);
  if (!p) { p = await dbGet('email_key', key); if (p) await saveProfile(p, { db: false }); }
  if (!p) { const aliasId = await kvGet(`tprofile_alias:${key}`); if (aliasId) p = await getProfileById(aliasId); } // email was changed
  return p;
}
export async function getProfileById(id) {
  if (!kvReady() || !id) return null;
  const key = await kvGet(`tprofile_id:${id}`);
  if (key) { const p = await kvGet(`tprofile:${key}`); if (p) return p; }
  const p = await dbGet('id', id);
  if (p) { await saveProfile(p, { db: false }); return p; }
  // A draft that was retired when its account took over the email's profile (retireDraft): a
  // session opened on the draft finds the profile that took its place.
  const moved = await kvGet(`tprofile_moved:${id}`);
  return moved && moved.to && moved.to !== id ? getProfileById(moved.to) : null;
}
export async function saveProfile(profile, { db = true } = {}) {
  // The name: firstName, lastName and fullName in step, whoever is saving (lib/tenantProfile.js withName).
  if (profile.facts) profile.facts = withName(profile.facts);
  profile.updatedAt = new Date().toISOString();
  await kvSet(`tprofile:${profile.emailKey}`, profile, PROFILE_TTL);
  await kvSet(`tprofile_id:${profile.id}`, profile.emailKey, PROFILE_TTL);
  if (profile.authUserId) await kvSet(`tprofile_auth:${profile.authUserId}`, { id: profile.id }, PROFILE_TTL);
  if (db) await dbUpsert(profile);
  return profile;
}

// Facts = the flat form minus listing-specific fields. Kept flat so prefill is a spread.
// The offer to pay rent upfront belongs to one application and is never kept in a profile's
// facts (the profile's own offer is a column of its own, lib/profilePersonal.js).
const NOT_FACTS = ['apartmentAddress', 'apartmentDescription', 'prepayMonths'];
export function factsFromApplication(app) {
  const f = formFromApplication(app);
  for (const k of NOT_FACTS) f[k] = '';
  return withName(f);
}
// before: the facts the profile held until now, when raw is a save (lib/tenantProfile.js withName).
export function cleanFacts(raw, before = null) {
  const f = { ...EMPTY_FORM };
  for (const k of Object.keys(EMPTY_FORM)) if (raw && raw[k] !== undefined && !NOT_FACTS.includes(k)) f[k] = raw[k];
  for (const k of NOT_FACTS) f[k] = '';
  return withName(f, before);
}

// Attach a submitted application to its email's profile (create the profile if needed) and
// refresh the profile facts from it. Idempotent. `app` is the KV app:{RL} record (caller has
// already authenticated: owner token, or the submission itself). Also the LAZY BACKFILL path.
export async function attachApplication(app, { refreshFacts = true, force = false } = {}) {
  if (!kvReady() || !app?.email || !isEmail(app.email) || !app.applicationNumber) return null;
  const rl = String(app.applicationNumber).toUpperCase();
  // The profile that already owns this snapshot wins (an email change leaves the snapshot's
  // email behind); otherwise resolve by email; otherwise create.
  let p = null;
  const ownerId = await kvGet(`tprofile_rl:${rl}`);
  if (ownerId) p = await getProfileById(ownerId);
  if (!p) p = await getProfileByEmail(app.email);
  if (!p) p = blankProfile(app.email);
  const ref = {
    applicationNumber: rl, ownerToken: app.ownerToken || null,
    submittedAt: app.createdAt || null, listingAddress: app.apartment?.address || null, listingDescription: app.apartment?.description || null,
  };
  const i = p.applications.findIndex((x) => x.applicationNumber === rl);
  if (i === -1) p.applications.push(ref); else p.applications[i] = { ...p.applications[i], ...ref };
  p.applications.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
  // Newest submission wins — unless the profile was edited more recently than this submission.
  const newer = !p.factsUpdatedAt || !app.createdAt || new Date(app.createdAt) >= new Date(p.factsUpdatedAt);
  if (refreshFacts && (newer || force)) { p.facts = factsFromApplication(app); p.factsUpdatedAt = app.updatedAt || app.createdAt || new Date().toISOString(); p.factsSource = `application:${rl}`; }
  if (p.facts) p.facts.email = p.email; // the profile's sign-in email is the contact email
  await kvLpush(`tprofile_apps:${p.emailKey}`, rl);
  await kvSet(`tprofile_rl:${rl}`, p.id, PROFILE_TTL);
  await saveProfile(p);
  // Best-effort back-link on the mirrored application row (db/tenant-profiles.sql).
  const a = admin();
  if (a && !tableMissing) { try { await a.from('applications').update({ tenant_profile_id: p.id }).eq('application_number', rl); } catch (e) { /* column may not exist yet */ } }
  return p;
}

// Email → application numbers we know about: KV index ∪ mirrored Supabase rows.
export async function findApplicationNumbersByEmail(email) {
  const set = new Set((await kvLrange(`tprofile_apps:${emailKey(email)}`)).map(String));
  const a = admin();
  if (a) {
    try {
      const { data } = await a.from('applications').select('application_number').eq('email', normalizeEmail(email)).limit(50);
      for (const r of data || []) if (r.application_number) set.add(r.application_number);
    } catch (e) { /* ignore */ }
  }
  return [...set];
}

// Lazy backfill: build/refresh the profile for an email from every application we can find.
export async function ensureProfileForEmail(email) {
  let p = await getProfileByEmail(email);
  const rls = await findApplicationNumbersByEmail(email);
  const known = new Set((p?.applications || []).map((x) => x.applicationNumber));
  for (const rl of rls) {
    if (known.has(rl)) continue;
    const app = await kvGet(`app:${rl}`);
    if (app && normalizeEmail(app.email) === normalizeEmail(email)) p = await attachApplication(app);
  }
  return p;
}

// ── magic links, sessions, email change ─────────────────────────────────────────────────
export async function createMagicLink(email) {
  const t = newToken();
  await kvSet(`tmagic:${hash(t)}`, { email: normalizeEmail(email), createdAt: new Date().toISOString() }, MAGIC_TTL);
  return t;
}
// Read only: does the link exist? Used by the confirm page on GET, which writes nothing.
export async function peekMagicLink(t) {
  if (!t || String(t).length < 20) return null;
  const rec = await kvGet(`tmagic:${hash(t)}`);
  return rec && rec.email ? { email: rec.email } : null;
}
export async function consumeMagicLink(t) {
  if (!t || String(t).length < 20) return null;
  const k = `tmagic:${hash(t)}`;
  const rec = await kvGet(k);
  if (!rec) return null;
  await kvDel(k); // single-use
  return rec.email || null;
}
// A session is opened only once a magic link sent to the profile's address was used
// (pages/api/tenant/verify.js): that click is the proof of the address. The profile records when
// (emailVerifiedAt, tenant_profiles.email_verified_at) and that the tenant was here (lastActiveAt).
// Recording it never stands in the way of the sign in.
// proved false: the session of an account that signed in with its password (lib/tenantAccount.js).
// A password proves the account, never the address, so nothing is recorded as proved.
export async function createSession(profileId, { proved = true } = {}) {
  const t = newToken();
  const at = new Date().toISOString();
  await kvSet(`tsession:${hash(t)}`, { profileId, createdAt: at }, SESSION_TTL);
  if (proved) { try { await markEmailProved(profileId, at); } catch (e) { /* the session stands; the proof is recorded at the next sign in */ } }
  return t;
}
// Sign out everywhere: every session of this profile opened before `at` stops working, on every
// device, the one that asked included. The sessions are not listed anywhere; the profile holds
// the moment (tenant_profiles.sessions_valid_after, db/031) and sessionProfile refuses an older
// session.
export async function endAllSessions(profileId, at = new Date().toISOString()) {
  const p = await getProfileById(profileId);
  if (!p) return false;
  p.sessionsValidAfter = at;
  await saveProfile(p);
  return true;
}
// The profile's address was proved at `at`: by the magic link, or by the link confirming a change
// of address. Only ever called after one of those two links was consumed.
export async function markEmailProved(profileId, at = new Date().toISOString()) {
  const p = await getProfileById(profileId);
  if (!p) return null;
  p.emailVerifiedAt = at; p.lastActiveAt = at;
  return saveProfile(p);
}
// The vault (lib/tenantVault.js, db/018-profile-vault.sql). The tenant agreed, at `at`, that
// Rentletter keeps their documents in their profile and reads them: recorded once, the first
// time, and never moved afterwards. Only ever called for the signed in tenant's own profile.
export async function recordVaultConsent(profileId, at = new Date().toISOString()) {
  const p = await getProfileById(profileId);
  if (!p) return null;
  if (!p.vaultConsentAt) { p.vaultConsentAt = at; await saveProfile(p); }
  return p.vaultConsentAt;
}
// The tenant opened Who can see your profile (components/tenant/ProfileLayout.js: the section
// counts as done from then on, on every device). Recorded once, the first time, on the profile's
// own record, as the consent above is. Only ever called for the signed in tenant's own profile.
// It is kept in the profile's KV record and, once db/035-profile-shares-opened.sql has run, in
// the row's shares_opened_at as well.
export async function recordSharesOpened(profileId, at = new Date().toISOString()) {
  const p = await getProfileById(profileId);
  if (!p) return null;
  if (!p.sharesOpenedAt) { p.sharesOpenedAt = at; await saveProfile(p); }
  return p.sharesOpenedAt;
}
export const vaultConsentAt = (profile) => (profile && profile.vaultConsentAt ? profile.vaultConsentAt : null);
// When each of these profiles was last active, for the vault's twelve month rule: the last sign
// in, or for a profile that never signed in the last time it changed. Ids and times only: no
// fact, no email and no application leaves this function. { [id]: iso } ; null when the table
// cannot be read, so a caller never treats "unknown" as "idle".
export async function profileActivity(ids) {
  const list = [...new Set((ids || []).filter(Boolean))];
  const a = admin(); if (!a || tableMissing) return null;
  if (!list.length) return {};
  let { data, error } = await a.from('tenant_profiles').select('id, last_active_at, updated_at, created_at').in('id', list);
  if (error && isMissingProvedColumn(error)) ({ data, error } = await a.from('tenant_profiles').select('id, updated_at, created_at').in('id', list));
  if (error) { if (isMissingTable(error)) tableMissing = true; return null; }
  const out = {};
  for (const r of data || []) out[r.id] = r.last_active_at || r.updated_at || r.created_at || null;
  return out;
}
// When the address was proved, or null: a profile made by a submission alone has proved nothing.
// ── what the tenant chose to say about themselves (db/022-full-tenant-profile.sql) ───────────
// Their own words, their offer to prepay rent, and whether a realtor may put both on a landlord
// report. Kept in their own columns of tenant_profiles, never in facts: facts fill the next
// application and are read by Fit, and none of this ever is. The profile id comes from the
// tenant's own session (pages/api/tenant/personal.js).
const PERSONAL_COLUMNS = 'id, about_me, prepay_months, landlord_report_ok, photo_path, photo_mime, photo_added_at';
const personalAbsent = (e) => !!e && (e.code === '42703' || e.code === 'PGRST204' || e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|could not find|schema cache)/i.test(String(e.message || '')));
// The English version of the words (db/026-about-me-translation.sql, lib/aboutTranslation.js):
// three more columns of the same row. Before db/026 has run they are not asked for again and
// english.available is false: the words are saved and read as before and nothing is offered.
const ENGLISH_COLUMNS = 'about_me_en, about_me_lang, about_me_en_approved_at';
const englishAbsent = (e) => personalAbsent(e) && /about_me_en|about_me_lang/.test(String(e.message || ''));
//   -> { available: false } | { available: true, about, prepayMonths, landlordReportOk, photo: { path, mime, addedAt } | null,
//        english: { available: false } | { available: true, text, lang, approvedAt } }
export async function getPersonal(profileId) {
  const a = admin(); if (!a || !profileId) return { available: false };
  const read = (cols) => a.from('tenant_profiles').select(cols).eq('id', profileId).maybeSingle();
  let { data, error } = await read(`${PERSONAL_COLUMNS}, ${ENGLISH_COLUMNS}`);
  let english = true;
  if (error && englishAbsent(error)) { english = false; ({ data, error } = await read(PERSONAL_COLUMNS)); }
  if (error) { if (!personalAbsent(error)) console.error('[tenantProfileStore] personal read failed', error.message); return { available: false }; }
  const r = data || {};
  return {
    available: true, exists: !!data, about: r.about_me || null, prepayMonths: r.prepay_months ?? null, landlordReportOk: r.landlord_report_ok !== false, photo: r.photo_path ? { path: r.photo_path, mime: r.photo_mime, addedAt: r.photo_added_at } : null,
    english: english ? { available: true, text: r.about_me_en || null, lang: r.about_me_lang || null, approvedAt: r.about_me_en ? r.about_me_en_approved_at || null : null } : { available: false },
  };
}
// One or more of the tenant's own columns, on their own row and no other, and only where every
// column of match still holds that value. A profile that has only lived in KV so far gets its
// row first.  -> { ok, error }
async function writeOwn(profile, patch, match = {}) {
  const a = admin(); if (!a || !profile || !profile.id) return { ok: false, error: null };
  const write = () => { let q = a.from('tenant_profiles').update(patch).eq('id', profile.id); for (const [k, v] of Object.entries(match)) q = q.eq(k, v); return q.select('id'); };
  let { data, error } = await write();
  if (!error && !(data || []).length && !Object.keys(match).length) { await dbUpsert(profile); ({ data, error } = await write()); }
  return { ok: !error && (data || []).length > 0, error: error || null };
}
//   -> true | false (db/022 has not run, or failed)
export async function savePersonal(profile, patch) {
  const { ok, error } = await writeOwn(profile, patch);
  if (error && !personalAbsent(error)) console.error('[tenantProfileStore] personal write failed', error.message);
  return ok;
}
// The tenant's own words. The English version made from the words before, and its approval, end
// in the same write: a stale translation is never left beside new words. Before db/026 the
// words alone are written.  -> { ok, english: whether an English version can be kept }
export async function saveAbout(profile, value) {
  let r = await writeOwn(profile, { about_me: value, about_me_en: null, about_me_lang: null, about_me_en_approved_at: null });
  if (r.ok) return { ok: true, english: true };
  if (r.error && englishAbsent(r.error)) { r = await writeOwn(profile, { about_me: value }); if (r.error && !personalAbsent(r.error)) console.error('[tenantProfileStore] personal write failed', r.error.message); return { ok: r.ok, english: false }; }
  if (r.error && !personalAbsent(r.error)) console.error('[tenantProfileStore] personal write failed', r.error.message);
  return { ok: false, english: false };
}
// The English version prepared from `original`, not yet approved. Written only while the words
// are still `original`: one prepared from words the tenant has since changed is dropped.
export async function saveEnglish(profile, { original, english, lang }) {
  const r = await writeOwn(profile, { about_me_en: english, about_me_lang: lang || null, about_me_en_approved_at: null }, { about_me: original });
  if (r.error && !personalAbsent(r.error)) console.error('[tenantProfileStore] english write failed', r.error.message);
  return r.ok;
}
// The tenant read the English version and said it is right: approved, for exactly the text they
// read. From here a realtor the tenant shares with reads it.
export async function approveEnglish(profile, { english, at = new Date().toISOString() }) {
  const r = await writeOwn(profile, { about_me_en_approved_at: at }, { about_me_en: english });
  if (r.error && !personalAbsent(r.error)) console.error('[tenantProfileStore] english approval failed', r.error.message);
  return r.ok ? at : null;
}
// The tenant's own change to the English version: theirs, and not approved until they say so.
// Only where an English version exists (`was`, the text they changed).
export async function editEnglish(profile, { was, english }) {
  const r = await writeOwn(profile, { about_me_en: english, about_me_en_approved_at: null }, { about_me_en: was });
  if (r.error && !personalAbsent(r.error)) console.error('[tenantProfileStore] english write failed', r.error.message);
  return r.ok;
}
// The tenant removed the English version, at any time. Their original, and the language it is
// in, stay.
export async function removeEnglish(profile) {
  const r = await writeOwn(profile, { about_me_en: null, about_me_en_approved_at: null });
  if (r.error && !personalAbsent(r.error)) console.error('[tenantProfileStore] english removal failed', r.error.message);
  return r.ok;
}
// For the twelve month rule (lib/tenantVault.js expireIdleVaults, pages/api/cron/expire-vault.js):
// which profiles hold a photo, and forgetting one once its file is gone.
//   photoHolders() -> [{ id, path }] ; [] before db/022 or when it cannot be read
export async function photoHolders() {
  const a = admin(); if (!a) return [];
  const { data, error } = await a.from('tenant_profiles').select('id, photo_path').not('photo_path', 'is', null).limit(5000);
  if (error) { if (!personalAbsent(error)) console.error('[tenantProfileStore] photo holders read failed', error.message); return []; }
  return (data || []).filter((r) => r.photo_path).map((r) => ({ id: r.id, path: r.photo_path }));
}
//   clearPhoto(profileId) -> true when the three columns are empty
export async function clearPhoto(profileId) {
  const a = admin(); if (!a || !profileId) return false;
  const { error } = await a.from('tenant_profiles').update({ photo_path: null, photo_mime: null, photo_added_at: null }).eq('id', profileId);
  if (error) { console.error('[tenantProfileStore] photo clear failed', error.message); return false; }
  return true;
}

// Has this tenant shared a Canadian credit report on any application they sent? The one fact
// the prepay suggestion depends on (lib/profileStrength.js). Only yes or no leaves here.
export async function creditReportShared(profile) {
  const a = admin(); const numbers = ((profile && profile.applications) || []).map((x) => x && x.applicationNumber).filter(Boolean);
  if (!a || !numbers.length) return false;
  try {
    const { data: apps } = await a.from('applications').select('id').in('application_number', numbers);
    const ids = (apps || []).map((x) => x.id); if (!ids.length) return false;
    const { data: links } = await a.from('listing_applicants').select('doc_verifications').in('application_id', ids);
    return (links || []).some((l) => { try { return !!creditLines(activeReport(l.doc_verifications)).shared; } catch (e) { return false; } });
  } catch (e) { return false; }
}

export const emailVerifiedAt = (profile) => (profile && profile.emailVerifiedAt ? profile.emailVerifiedAt : null);
export const ACTIVE_TOUCH_MS = 24 * 3600 * 1000;
export async function destroySession(t) { if (t) await kvDel(`tsession:${hash(t)}`); }

export function readCookie(req, name = COOKIE_NAME) {
  const raw = req.headers?.cookie || '';
  for (const part of raw.split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return decodeURIComponent(v.join('=')); }
  return null;
}
// The session cookie as one Set-Cookie value: http only, SameSite Lax, Secure in production.
export function sessionCookie(token, { clear = false } = {}) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const val = clear ? '' : encodeURIComponent(token);
  const maxAge = clear ? 0 : SESSION_TTL;
  return `${COOKIE_NAME}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
export function setSessionCookie(res, token, { clear = false } = {}) {
  res.setHeader('Set-Cookie', sessionCookie(token, { clear }));
}
// Resolve the signed-in tenant from the cookie. Returns the profile or null.
export async function sessionProfile(req) {
  if (!kvReady()) return null;
  const t = readCookie(req);
  if (!t) return null;
  const s = await kvGet(`tsession:${hash(t)}`);
  if (!s?.profileId) return null;
  const p = await getProfileById(s.profileId);
  // Signed out everywhere since this session was opened (endAllSessions).
  if (p && p.sessionsValidAfter && !(s.createdAt && s.createdAt >= p.sessionsValidAfter)) return null;
  // Last active, written at most once a day so a read stays a read. Never fails the request.
  if (p && (!p.lastActiveAt || Date.now() - Date.parse(p.lastActiveAt) > ACTIVE_TOUCH_MS)) {
    try { p.lastActiveAt = new Date().toISOString(); await saveProfile(p); } catch (e) { /* next request */ }
  }
  return p;
}

export async function createEmailChange(profileId, newEmail) {
  const t = newToken();
  await kvSet(`temail:${hash(t)}`, { profileId, newEmail: normalizeEmail(newEmail), createdAt: new Date().toISOString() }, EMAIL_CHANGE_TTL);
  return t;
}
export async function peekEmailChange(t) {
  if (!t || String(t).length < 20) return null;
  const rec = await kvGet(`temail:${hash(t)}`);
  return rec && rec.profileId ? { newEmail: rec.newEmail } : null;
}
export async function consumeEmailChange(t) {
  if (!t || String(t).length < 20) return null;
  const k = `temail:${hash(t)}`;
  const rec = await kvGet(k);
  if (!rec) return null;
  await kvDel(k);
  return rec;
}
// Re-key a profile under a new email. Refuses if the new email already has a profile (merge is
// a deliberate non-goal for now — surfaced to the tenant).
export async function applyEmailChange(profileId, newEmail) {
  const p = await getProfileById(profileId);
  if (!p) return { ok: false, reason: 'missing' };
  const existing = await getProfileByEmail(newEmail);
  if (existing && existing.id !== p.id) return { ok: false, reason: 'taken' };
  const oldKey = p.emailKey;
  const oldApps = await kvLrange(`tprofile_apps:${oldKey}`);
  p.email = normalizeEmail(newEmail); p.emailKey = emailKey(newEmail); p.pendingEmail = null;
  // The link went to the new address and was used: that address is proved now.
  p.emailVerifiedAt = new Date().toISOString(); p.lastActiveAt = p.emailVerifiedAt;
  if (p.facts) p.facts.email = p.email;
  await saveProfile(p);
  for (const rl of oldApps) await kvLpush(`tprofile_apps:${p.emailKey}`, rl);
  await kvDel(`tprofile:${oldKey}`); await kvDel(`tprofile_apps:${oldKey}`);
  await kvSet(`tprofile_alias:${oldKey}`, p.id, PROFILE_TTL); // snapshots + backfill still resolve
  // If a stray profile was created for the old email in the meantime it is now unreachable by
  // email; nothing references it, and its KV TTL retires it.
  return { ok: true, profile: p };
}

// ── rate limiting (fail-open if KV counters unavailable) ────────────────────────────────
export async function rateLimited(scope, id, limit, windowSec) {
  const bucket = Math.floor(Date.now() / (windowSec * 1000));
  const key = `trl:${scope}:${crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 24)}:${bucket}`;
  const n = await kvIncr(key);
  if (n === 1) await kvExpire(key, windowSec + 5);
  return n !== null && n > limit;
}
export function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket?.remoteAddress || 'unknown';
}

// What the client may see. Owner tokens are included ONLY for the signed-in owner (they are the
// per-application credential the tenant already holds), never anywhere realtor-facing.
export function clientProfile(p) {
  return {
    id: p.id, email: p.email, facts: p.facts ? { ...withName(p.facts), email: p.email } : null, factsUpdatedAt: p.factsUpdatedAt, factsSource: p.factsSource,
    profileRevision: p.profileRevision || 0, createdAt: p.createdAt, pendingEmail: p.pendingEmail || null,
    applications: (p.applications || []).map((a) => ({ ...a })),
    // Has the tenant opened Who can see your profile (recordSharesOpened above).
    sharesOpened: !!p.sharesOpenedAt,
    // A profile that belongs to a login says so, and whether its email is confirmed yet.
    ...(p.authUserId ? { account: { confirmed: !p.draft } } : {}),
  };
}

// ── accounts (db/031-tenant-accounts.sql; the rules are in lib/tenantAccount.js) ────────────────
// Has db/031 run? Asked of the table itself, each time: before it has, tenants keep the emailed
// link and no account is ever made.
export async function accountsReady() {
  if (!kvReady()) return false;
  const a = admin(); if (!a || tableMissing) return false;
  try { const { error } = await a.from('tenant_profiles').select('auth_user_id, draft, sessions_valid_after').limit(1); return !error; } catch (e) { return false; }
}
// Is this profile the draft of an account that has not confirmed its email? A read and nothing
// else: no last active time, no KV copy (pages/api/tenant/prefill-ticket.js asks it between the
// session proof and the ticket).
export async function isDraftProfile(profileId) {
  if (!kvReady() || !profileId) return false;
  const key = await kvGet(`tprofile_id:${profileId}`);
  let p = key ? await kvGet(`tprofile:${key}`) : null;
  if (!p) p = await dbGet('id', profileId);
  return !!(p && p.draft);
}
// The key a draft is stored under: made from the account's id, never from an email, and of the
// same shape as an email's key.
export const draftKeyFor = (userId) => crypto.createHash('sha256').update(`draft:${String(userId)}`).digest('hex').slice(0, 32);
// The draft an unconfirmed account builds on. Its email is the one the account gave, shown back
// to its owner; nothing finds the draft by it except findDraftByEmail below.
export async function createDraft(email, userId, facts = null) {
  const p = blankProfile(email);
  p.emailKey = draftKeyFor(userId); p.draft = true; p.authUserId = userId;
  if (facts) { p.facts = cleanFacts({ ...facts, email: p.email }); p.factsUpdatedAt = p.createdAt; p.factsSource = 'profile-edit'; }
  await saveProfile(p);
  await kvSet(`tdraft:${emailKey(email)}`, { id: p.id }, PROFILE_TTL);
  return p;
}
// The profile a login owns: its draft, or the profile it took over or made.
export async function getProfileByAuthUser(userId) {
  if (!kvReady() || !userId) return null;
  const held = await kvGet(`tprofile_auth:${userId}`);
  if (held && held.id) { const p = await getProfileById(held.id); if (p && p.authUserId === userId) return p; }
  const p = await dbGet('auth_user_id', userId);
  if (p) await saveProfile(p, { db: false });
  return p;
}
// The draft of the unconfirmed account that signed up with this email, if there is one. The one
// lookup of a draft by email: a sign in before the email is confirmed (the auth server names no
// user then) and the emailed link, which proves the address.
export async function findDraftByEmail(email) {
  if (!kvReady()) return null;
  const held = await kvGet(`tdraft:${emailKey(email)}`);
  if (held && held.id) { const p = await getProfileById(held.id); if (p && p.draft) return p; }
  const p = await dbGet('email', normalizeEmail(email), { draft: true });
  if (p && p.draft) { await saveProfile(p, { db: false }); return p; }
  return null;
}
// The email was confirmed and no profile holds it: the draft becomes the email's profile, with
// the same id, under the email's own key.
export async function promoteDraft(draft, at = new Date().toISOString()) {
  const oldKey = draft.emailKey;
  draft.emailKey = emailKey(draft.email); draft.draft = false; draft.emailVerifiedAt = at; draft.lastActiveAt = at;
  if (draft.facts) draft.facts.email = draft.email;
  await saveProfile(draft);
  if (oldKey !== draft.emailKey) await kvDel(`tprofile:${oldKey}`);
  await kvDel(`tdraft:${draft.emailKey}`);
  return draft;
}
// The email was confirmed and a profile already holds it: that profile now belongs to the login
// (linkAccount), and the draft is retired. A session opened on the draft finds the profile that
// took its place.
export async function linkAccount(profile, userId, at = new Date().toISOString()) {
  profile.authUserId = userId; profile.draft = false; profile.emailVerifiedAt = at; profile.lastActiveAt = at;
  return saveProfile(profile);
}
export async function retireDraft(draft, into) {
  await dbDelete(draft.id);
  await kvDel(`tprofile:${draft.emailKey}`);
  await kvDel(`tdraft:${emailKey(draft.email)}`);
  await kvDel(`tprofile_id:${draft.id}`);
  await kvSet(`tprofile_moved:${draft.id}`, { to: into.id }, PROFILE_TTL);
}
// A draft's own row lets go of its login, so the profile taking over can hold it (one profile a
// login, tenant_profiles_auth_user_id_key).
export async function releaseAccount(draft) {
  const a = admin(); if (!a || tableMissing) return;
  try { await a.from('tenant_profiles').update({ auth_user_id: null }).eq('id', draft.id); } catch (e) { /* the row is deleted next */ }
}
