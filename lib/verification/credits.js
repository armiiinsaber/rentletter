// lib/verification/credits.js  A realtor's credits for Rentletter checks, read from the append
// only ledger (public.credit_ledger, db/036-verification.sql). One credit is one check.
//
// A row is a grant (+n, with an optional expiry), a check requested (-1) or a refund (+1). A spent
// or refunded credit names the grant it belongs to, and the balance is the sum of every row whose
// grant has not expired: when a grant runs out of time, what was left of it goes with it, and
// nothing else changes. No row is ever updated or deleted; the database refuses both.
//
// balanceOf, pilotEnd and the lines are pure (the browser's demo and the tests use them); the
// functions that take `admin` are SERVER ONLY (the service role client).
import { verificationAbsent } from './store.js';
import { formatListingDate, LONG_DATE } from '../dates.js';

export const REASONS = Object.freeze(['grant', 'check_requested', 'refund']);
// The founder office's preset: 100 credits that end 90 days after the grant.
export const PILOT = Object.freeze({ credits: 100, days: 90, label: '90 day pilot, 100 credits' });
export const MAX_GRANT = 10000;
const DAY = 86400000;

const live = (grant, now) => !grant.expires_at || new Date(grant.expires_at).getTime() > now;

// The balance of a realtor's ledger rows at `now`: the sum of the rows whose grant has not
// expired. The same sum as public.credit_balance.
export function balanceOf(rows, now = Date.now()) {
  const list = Array.isArray(rows) ? rows : [];
  const grants = new Map(list.filter((r) => r.reason === 'grant').map((r) => [String(r.id), r]));
  let sum = 0;
  for (const r of list) {
    const g = r.reason === 'grant' ? r : grants.get(String(r.grant_id));
    if (g && live(g, now)) sum += Number(r.delta) || 0;
  }
  return sum;
}

// When the realtor's pilot ends: the latest expiry among the grants that still hold a credit and
// have not expired. Null when no such grant has an end.
export function pilotEnd(rows, now = Date.now()) {
  const list = Array.isArray(rows) ? rows : [];
  let end = null;
  for (const g of list.filter((r) => r.reason === 'grant' && r.expires_at && live(r, now))) {
    const left = list.reduce((n, r) => (r === g || String(r.grant_id) === String(g.id) ? n + (Number(r.delta) || 0) : n), 0);
    if (left > 0 && (!end || new Date(g.expires_at) > new Date(end))) end = g.expires_at;
  }
  return end;
}

// What the realtor reads on the dashboard, in plain words. Null when the realtor was never
// granted a credit: the line is not shown at all.
export function creditLine(summary, province = null) {
  if (!summary || !summary.granted) return null;
  const n = summary.balance;
  const have = n === 1 ? '1 Rentletter check left' : `${n} Rentletter checks left`;
  if (n > 0 && summary.pilotEndsAt) return `${have}. Your pilot ends ${formatListingDate(summary.pilotEndsAt, province, LONG_DATE)}.`;
  return n > 0 ? `${have}.` : 'No Rentletter checks left.';
}

// What the confirm sheet says about the balance, before the one credit is spent.
export function remainingLine(balance) {
  const after = Math.max(0, (Number(balance) || 0) - 1);
  return `This uses 1 credit. You have ${balance} now and ${after} after.`;
}

// The realtor's summary: { ready, balance, granted, used, pilotEndsAt }. ready false where
// db/036 has not run, and then nothing of the feature shows.
export async function creditSummary(admin, profileId, now = Date.now()) {
  const none = { ready: false, balance: 0, granted: 0, used: 0, pilotEndsAt: null };
  if (!admin || !profileId) return none;
  const { data, error } = await admin.from('credit_ledger').select('id, delta, reason, grant_id, expires_at, created_at').eq('profile_id', profileId);
  if (error) { if (verificationAbsent(error)) return none; throw error; }
  const rows = data || [];
  return {
    ready: true,
    balance: balanceOf(rows, now),
    granted: rows.filter((r) => r.reason === 'grant').reduce((n, r) => n + r.delta, 0),
    used: rows.filter((r) => r.reason === 'check_requested').length - rows.filter((r) => r.reason === 'refund').length,
    pilotEndsAt: pilotEnd(rows, now),
  };
}

// The founder office grants credits: a whole number from 1 to MAX_GRANT, with an optional end
// (days from now). One row, never changed afterwards. -> { status, body }
export async function grantCredits(admin, { profileId, amount, days = null, note = null }, now = Date.now()) {
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 1 || n > MAX_GRANT) return { status: 400, body: { error: `Credits are a whole number from 1 to ${MAX_GRANT}.` } };
  const d = days == null || days === '' ? null : Number(days);
  if (d != null && (!Number.isInteger(d) || d < 1 || d > 3650)) return { status: 400, body: { error: 'The end is a whole number of days from 1 to 3650, or left empty.' } };
  const { data: profile, error: pErr } = await admin.from('profiles').select('id').eq('id', profileId).maybeSingle();
  if (pErr) throw pErr;
  if (!profile) return { status: 404, body: { error: 'No such realtor.' } };
  const row = { profile_id: profileId, delta: n, reason: 'grant', actor: 'founder', expires_at: d == null ? null : new Date(now + d * DAY).toISOString(), note: note ? String(note).slice(0, 200) : null };
  const { data, error } = await admin.from('credit_ledger').insert(row).select('id, delta, expires_at, created_at').maybeSingle();
  if (error) { if (verificationAbsent(error)) return { status: 503, body: { error: 'Not available yet.', code: 'migration_missing' } }; throw error; }
  return { status: 200, body: { ok: true, grant: data } };
}
