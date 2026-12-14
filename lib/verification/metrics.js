// lib/verification/metrics.js  The pilot's numbers for the founder office: for each realtor the
// credits granted, the credits used, the checks done, the checks that could not complete, the
// average time from request to done and the day the pilot ends, and the same across every
// realtor. pilotMetrics is pure; loadPilotMetrics takes the service role client (SERVER ONLY).
import { verificationAbsent } from './store.js';
import { balanceOf, pilotEnd } from './credits.js';
import { linkOfRealtor } from '../pilot/links.js';
import { screeningShown } from '../onboarding/screening.js';

// Hours and minutes, or days, in plain words; '' when there is nothing to average.
export function spanWords(ms) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const m = Math.round(ms / 60000);
  if (m < 1) return 'Under a minute';
  if (m < 60) return m === 1 ? '1 minute' : `${m} minutes`;
  const h = Math.round(m / 60);
  if (h < 48) return h === 1 ? '1 hour' : `${h} hours`;
  const d = Math.round(h / 24);
  return `${d} days`;
}

const rowOf = (ledger, checks, now) => {
  const done = checks.filter((c) => c.status === 'done' && c.finished_at);
  const spans = done.map((c) => new Date(c.finished_at).getTime() - new Date(c.requested_at).getTime()).filter((n) => n >= 0);
  const avg = spans.length ? spans.reduce((a, b) => a + b, 0) / spans.length : null;
  return {
    granted: ledger.filter((r) => r.reason === 'grant').reduce((n, r) => n + r.delta, 0),
    used: ledger.filter((r) => r.reason === 'check_requested').length - ledger.filter((r) => r.reason === 'refund').length,
    balance: balanceOf(ledger, now),
    done: done.length,
    incomplete: checks.filter((c) => c.status === 'could_not_complete').length,
    open: checks.filter((c) => c.status === 'requested' || c.status === 'in_progress').length,
    avgMs: avg,
    avgWords: spanWords(avg),
    pilotEndsAt: pilotEnd(ledger, now),
  };
};

// { realtors: [{ id, name, ...numbers }], totals: { ...numbers } }. A realtor appears once they
// were granted a credit or asked for a check.
export function pilotMetrics({ ledger = [], checks = [], profiles = [], links = {} }, now = Date.now()) {
  const ids = [...new Set([...ledger.map((r) => String(r.profile_id)), ...checks.map((c) => String(c.profile_id))])];
  const name = new Map(profiles.map((p) => [String(p.id), p.full_name || p.email || 'A realtor']));
  const who = new Map(profiles.map((p) => [String(p.id), p]));
  // Which pilot link the realtor came from (lib/pilot/links.js linkOfRealtor) and what they said
  // they screen with today (lib/onboarding/screening.js): words for the founder, never counted.
  const realtors = ids.map((id) => ({ id, name: name.get(id) || 'A realtor', pilotLink: links[id] || null, screening: screeningShown(who.get(id)), ...rowOf(ledger.filter((r) => String(r.profile_id) === id), checks.filter((c) => String(c.profile_id) === id), now) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const all = rowOf(ledger, checks, now);
  // Across realtors the balance is each realtor's own, added up, and there is no one end date.
  const totals = { ...all, balance: realtors.reduce((n, r) => n + r.balance, 0), pilotEndsAt: null };
  return { realtors, totals };
}

export async function loadPilotMetrics(admin, now = Date.now()) {
  const [l, c] = await Promise.all([
    admin.from('credit_ledger').select('id, profile_id, delta, reason, grant_id, expires_at, created_at'),
    admin.from('verification_checks').select('id, profile_id, status, requested_at, finished_at'),
  ]);
  for (const r of [l, c]) if (r.error) { if (verificationAbsent(r.error)) return { ready: false, realtors: [], totals: null }; throw r.error; }
  const ids = [...new Set([...(l.data || []).map((r) => r.profile_id), ...(c.data || []).map((r) => r.profile_id)])];
  let profiles = [];
  // The whole row: the screening answer is on it once db/039 has run, and simply absent before.
  if (ids.length) { const { data, error } = await admin.from('profiles').select('*').in('id', ids); if (error) throw error; profiles = data || []; }
  const links = await linkOfRealtor(admin);
  return { ready: true, ...pilotMetrics({ ledger: l.data || [], checks: c.data || [], profiles, links }, now) };
}
