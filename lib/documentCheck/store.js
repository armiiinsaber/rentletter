// lib/documentCheck/store.js  SERVER ONLY (takes the service role client). The one place the
// edit checks are written to and read from (public.document_checks, db/037-document-checks.sql).
//
//   documentChecksAbsent(error)   db/037 has not run: said once in the server log, and from then
//                                 on nothing is checked and nothing of the feature shows
//   documentChecksReady(admin)    one read that answers whether the table is there
//   recordCheck(admin, row)       one row a checked upload; never throws into the upload
//   listChecks(admin, linkId, profileId)   the realtor's own checks on one applicant, oldest
//                                 first, without the ones whose file the tenant took back before
//                                 they sent their documents
// A row holds the result, coded reasons, a count of days and which of the name and the address
// differed: no file content and no figure of the report (lib/documentCheck/check.js).
import { CHECK_VERSION, RESULTS, REASON_CODES, MISMATCHES } from './rules.js';
import { logServerError } from '../serverLog.js';

export const DOCUMENT_CHECKS_MIGRATION = 'db/037-document-checks.sql';

let absentLogged = false;
export function documentChecksAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  const absent = error.code === '42P01' || error.code === 'PGRST205' || (/document_checks/.test(m) && /(does not exist|could not find|not found|schema cache)/i.test(m));
  if (absent && !absentLogged) { absentLogged = true; console.warn(`[document checks] table not set up (run ${DOCUMENT_CHECKS_MIGRATION}); credit reports are not checked for edits and Checked for edits is hidden`); }
  return absent;
}

export async function documentChecksReady(admin) {
  if (!admin) return false;
  try {
    const { error } = await admin.from('document_checks').select('id').limit(1);
    if (error) { if (documentChecksAbsent(error)) return false; throw error; }
    return true;
  } catch (e) {
    if (documentChecksAbsent(e)) return false;
    console.warn('[document checks] could not tell whether the table is there:', e && e.message ? e.message : e);
    return false;
  }
}

// Only what the table may hold, whatever the caller passed.
export function checkRow({ profileId, applicationId, linkId, documentId, check, at = null }) {
  if (!profileId || !applicationId || !linkId || !documentId || !check || !RESULTS.includes(check.result)) return null;
  const reasons = (Array.isArray(check.reasons) ? check.reasons : []).filter((c) => REASON_CODES.includes(c));
  const age = Number.isFinite(check.ageDays) && check.ageDays >= 0 ? Math.min(36500, Math.floor(check.ageDays)) : null;
  return {
    profile_id: profileId, application_id: applicationId, link_id: linkId, document_id: documentId,
    result: check.result, reasons, age_days: age, mismatch: MISMATCHES.includes(check.mismatch) ? check.mismatch : null,
    check_version: Number.isInteger(check.version) && check.version >= 1 ? check.version : CHECK_VERSION,
    ...(at ? { checked_at: new Date(at).toISOString() } : {}),
  };
}

// { stored: true } | { stored: false, absent? }. Never throws: an upload never fails over its check.
export async function recordCheck(admin, input) {
  try {
    const row = checkRow(input);
    if (!admin || !row) return { stored: false };
    const { error } = await admin.from('document_checks').insert(row);
    if (error) { if (documentChecksAbsent(error)) return { stored: false, absent: true }; throw error; }
    return { stored: true };
  } catch (e) {
    logServerError('[document checks] record', e, { linkId: input && input.linkId });
    return { stored: false };
  }
}

// { ready, rows }. The rows are the caller's own (profile_id), for one applicant, oldest first.
export async function listChecks(admin, linkId, profileId) {
  if (!admin || !linkId || !profileId) return { ready: false, rows: [] };
  const { data, error } = await admin.from('document_checks').select('id, document_id, result, reasons, age_days, mismatch, check_version, checked_at').eq('link_id', String(linkId)).eq('profile_id', String(profileId));
  if (error) { if (documentChecksAbsent(error)) return { ready: false, rows: [] }; throw error; }
  let rows = [...(data || [])].sort((a, b) => String(a.checked_at || '').localeCompare(String(b.checked_at || '')));
  // A file the tenant removed before they sent their documents was never handed in.
  const ids = [...new Set(rows.map((r) => r.document_id).filter(Boolean))];
  if (ids.length) {
    const { data: docs, error: dErr } = await admin.from('applicant_documents').select('id, deleted_by').in('id', ids);
    if (!dErr) { const takenBack = new Set((docs || []).filter((d) => /^tenant removed/.test(String(d.deleted_by || ''))).map((d) => String(d.id))); rows = rows.filter((r) => !takenBack.has(String(r.document_id))); }
  }
  return { ready: true, rows };
}
