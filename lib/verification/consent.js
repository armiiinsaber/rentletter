// lib/verification/consent.js  The tenant's consent for a Rentletter check: the words, their
// version, and the three things done with a consent (given, read, withdrawn). The words are shown
// beside a box that starts unticked on the apply form and on the tenant's own application page;
// ticking it is optional and applying never depends on it.
//
// The functions take the service role client (SERVER ONLY). A consent row belongs to one
// application (db/036-verification.sql): its version and its moment never change, and the one
// change it takes is withdrawn_at, once. Withdrawing stops every check of that consent that has
// not finished and refunds its credit: the database does both (triggers of db/036), so it holds
// whoever withdraws. A finished check stays on record.
import { verificationAbsent } from './store.js';

// The wording a tenant agrees to. Change the words and the version together: a consent keeps the
// version it was given under.
export const CONSENT_VERSION = '2026-12-12.1';
export const CONSENT_TEXT = 'Rentletter may contact the employer and the previous landlord I listed, to confirm the facts in this application. This is optional, and I can withdraw it from my profile at any time.';

// What the tenant reads before withdrawing, and after.
export const WITHDRAW_TEXT = 'Withdraw your consent? Rentletter stops any check that has not finished and tells the realtor you withdrew. A check that is already finished stays on record.';
export const WITHDRAWN_TEXT = 'You withdrew your consent. Rentletter will not contact your employer or your previous landlord.';

export const isConsentVersion = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}\.\d+$/.test(v);

// What generate.js keeps on the stored application when the box was ticked: the version shown
// and the moment. Anything else is no consent.
export function consentStamp(ticked, now = new Date()) {
  return ticked === true ? { version: CONSENT_VERSION, at: new Date(now).toISOString() } : null;
}

// The consent in force for an application, or null. { absent: true } where db/036 has not run.
export async function activeConsent(admin, applicationId) {
  if (!admin || !applicationId) return null;
  const { data, error } = await admin.from('verification_consents').select('id, application_id, consent_version, consented_at, withdrawn_at').eq('application_id', applicationId).is('withdrawn_at', null).maybeSingle();
  if (error) { if (verificationAbsent(error)) return { absent: true }; throw error; }
  return data || null;
}

// Records the consent, once: an application with a consent in force keeps that one.
// -> { consent } | { absent: true }
export async function giveConsent(admin, applicationId, { version = CONSENT_VERSION, at = null } = {}) {
  if (!isConsentVersion(version)) throw new Error('consent: not a version');
  const held = await activeConsent(admin, applicationId);
  if (held && held.absent) return { absent: true };
  if (held) return { consent: held };
  const row = { application_id: applicationId, consent_version: version };
  if (at) row.consented_at = at;
  const { data, error } = await admin.from('verification_consents').insert(row).select('id, application_id, consent_version, consented_at, withdrawn_at').maybeSingle();
  if (error) {
    if (verificationAbsent(error)) return { absent: true };
    // Two submissions at once: the index keeps one consent in force, and that one is the answer.
    if (error.code === '23505') { const now = await activeConsent(admin, applicationId); if (now && !now.absent) return { consent: now }; }
    throw error;
  }
  return { consent: data };
}

// Withdraws the consent in force. -> { withdrawn: true, consentId, stopped: [check rows] } |
// { withdrawn: false } when there was none | { absent: true }. The checks it stopped are read
// back so the realtor of each can be told (lib/verification/notify.js).
export async function withdrawConsent(admin, applicationId, now = new Date()) {
  const held = await activeConsent(admin, applicationId);
  if (held && held.absent) return { absent: true };
  if (!held) return { withdrawn: false };
  const { data: open, error: oErr } = await admin.from('verification_checks').select('id').eq('consent_id', held.id).in('status', ['requested', 'in_progress']);
  if (oErr && !verificationAbsent(oErr)) throw oErr;
  const at = new Date(now).toISOString();
  const { data, error } = await admin.from('verification_consents').update({ withdrawn_at: at }).eq('id', held.id).is('withdrawn_at', null).select('id');
  if (error) { if (verificationAbsent(error)) return { absent: true }; throw error; }
  if (!(data || []).length) return { withdrawn: false };
  const ids = (open || []).map((c) => c.id);
  let stopped = [];
  if (ids.length) {
    const { data: rows, error: sErr } = await admin.from('verification_checks').select('*').in('id', ids).eq('status', 'withdrawn');
    if (sErr) throw sErr;
    stopped = rows || [];
  }
  return { withdrawn: true, consentId: held.id, stopped };
}

// Every consent of the applications named, newest first, for the tenant's own pages:
// Map(applicationId -> { given: bool, version, at, endedAt }), endedAt the moment it was withdrawn. Empty where db/036 has not run.
export async function consentsFor(admin, applicationIds) {
  const out = new Map();
  const ids = [...new Set((applicationIds || []).filter(Boolean))];
  if (!admin || !ids.length) return out;
  const { data, error } = await admin.from('verification_consents').select('id, application_id, consent_version, consented_at, withdrawn_at').in('application_id', ids).order('consented_at', { ascending: false });
  if (error) { if (verificationAbsent(error)) return out; throw error; }
  for (const { application_id: id, consent_version: version, consented_at: at, withdrawn_at: ended } of data || []) {
    const cur = out.get(id);
    // The one in force wins; otherwise the newest.
    if (!cur || (!ended && cur.endedAt)) out.set(id, { given: !ended, version, at, endedAt: ended || null });
  }
  return out;
}
