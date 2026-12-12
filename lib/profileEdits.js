// lib/profileEdits.js
// ISOMORPHIC. "Edited after documents": the tenant updated their profile AFTER the active
// document read was run, so the matched facts may no longer match what's on the
// application. A caution, not an error — the applicant did nothing wrong; the realtor may
// want to re-request documents if the edited facts matter (income, employer).
//
//   application.profile_updated_at  ← mirrored from the KV record's updatedAt (db/profile-edits.sql)
//   active report.analyzedAt        ← lib/applicantAnalysis run timestamp
import { activeReport } from './docVerifications';
import { formatListingTime, SHORT_STAMP } from './dates.js';

// docVerifications: the display array the dashboard holds ([active] or []), OR the raw jsonb.
export function editedAfterVerification(application, docVerifications) {
  const editedAt = application?.profile_updated_at || null;
  const report = Array.isArray(docVerifications) && docVerifications.length && !('active' in (docVerifications[0] || {}))
    ? docVerifications[docVerifications.length - 1]
    : activeReport(docVerifications);
  const verifiedAt = report?.analyzedAt || null;
  if (!editedAt || !verifiedAt) return { edited: false, editedAt, verifiedAt };
  const e = new Date(editedAt).getTime(), v = new Date(verifiedAt).getTime();
  if (!Number.isFinite(e) || !Number.isFinite(v)) return { edited: false, editedAt, verifiedAt };
  return { edited: e > v, editedAt, verifiedAt };
}

// "Dec 1, 7:05 p.m." on the realtor's province's clock (lib/dates.js; Toronto when none is handed in).
export function fmtShort(iso, province = null) {
  try { return formatListingTime(iso, province, SHORT_STAMP); } catch (e) { return ''; }
}
