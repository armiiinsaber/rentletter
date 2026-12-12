// lib/verification/tenant.js  SERVER ONLY. The tenant's side of the consent, by application
// number: what an application's consent is, giving it, and withdrawing it. Used by the tenant's
// routes (pages/api/verification/consent.js with the owner token, pages/api/tenant/profile.js with
// the tenant's session), which decide who the tenant is before calling in here.
//
// Withdrawing tells each realtor whose check stopped (lib/verification/notify.js): the bell and
// an email, in plain words. The stop and the refund themselves are the database's.
import { isSupabaseConfigured } from '../supabase/server.js';
import { getSupabaseAdminClient } from '../supabase/admin.js';
import { giveConsent, withdrawConsent, consentsFor, CONSENT_VERSION } from './consent.js';
import { notifyRealtor } from './notify.js';
import { verificationReady } from './store.js';

const db = () => (isSupabaseConfigured() && process.env.SUPABASE_SERVICE_ROLE_KEY ? getSupabaseAdminClient() : null);

// The application's row id by its number, or null when it has not reached the database.
async function applicationId(admin, applicationNumber) {
  const { data, error } = await admin.from('applications').select('id').eq('application_number', applicationNumber).maybeSingle();
  if (error) throw error;
  return data ? data.id : null;
}

// { ready, given, version, at, endedAt } for one application. ready false where db/036 has
// not run or the application has no row yet: the consent line is then not shown.
export async function consentOfApplication(applicationNumber) {
  const held = (await consentsOfApplications([applicationNumber])).get(applicationNumber);
  return held || { ready: false, given: false, version: null, at: null, endedAt: null };
}

// The consent state of many applications at once, for the tenant's profile:
// Map(applicationNumber -> { ready: true, given, version, at, endedAt }). An application
// missing from the map has no consent line to show.
export async function consentsOfApplications(applicationNumbers) {
  const out = new Map();
  const admin = db(); const list = [...new Set((applicationNumbers || []).filter(Boolean))];
  if (!admin || !list.length) return out;
  try {
    const { data: rows, error } = await admin.from('applications').select('id, application_number').in('application_number', list);
    if (error) throw error;
    if (!(rows || []).length) return out;
    if (!(await verificationReady(admin))) return out;
    const held = await consentsFor(admin, rows.map((r) => r.id));
    for (const r of rows) out.set(r.application_number, { ready: true, ...(held.get(r.id) || { given: false, version: null, at: null, endedAt: null }) });
  } catch (e) {
    console.warn('[verification] consents not read:', e && e.message ? e.message : e);
  }
  return out;
}

// Records the tenant's consent for an application. `stamp` is what the application carries from
// the moment the box was ticked ({ version, at }, lib/verification/consent.js consentStamp); with
// none, the consent is given now, under the wording shown today.
// -> { ok, given } | { ok: false, code: 'not_ready' }
export async function giveForApplication(applicationNumber, stamp = null) {
  const admin = db(); if (!admin) return { ok: false, code: 'not_ready' };
  const id = await applicationId(admin, applicationNumber); if (!id) return { ok: false, code: 'not_ready' };
  const r = await giveConsent(admin, id, stamp && stamp.version ? { version: stamp.version, at: stamp.at || null } : { version: CONSENT_VERSION });
  if (r.absent) return { ok: false, code: 'not_ready' };
  return { ok: true, given: true, version: r.consent.consent_version, at: r.consent.consented_at };
}

// Withdraws the tenant's consent for an application and tells each realtor whose check stopped.
// -> { ok, withdrawn, stopped: n } | { ok: false, code: 'not_ready' }
export async function withdrawForApplication(applicationNumber) {
  const admin = db(); if (!admin) return { ok: false, code: 'not_ready' };
  const id = await applicationId(admin, applicationNumber); if (!id) return { ok: false, code: 'not_ready' };
  const r = await withdrawConsent(admin, id);
  if (r.absent) return { ok: false, code: 'not_ready' };
  for (const check of r.stopped || []) await notifyRealtor(admin, check);
  return { ok: true, withdrawn: !!r.withdrawn, stopped: (r.stopped || []).length };
}
