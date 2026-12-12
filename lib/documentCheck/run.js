// lib/documentCheck/run.js  SERVER ONLY. The edit check as the tenant's upload route runs it
// (pages/api/upload/analyze-file.js): when the file just held is a credit report, check it from
// the bytes the request still holds and store the answer under the held file's own row id.
//   checkUpload(admin, { bytes, mime, document, application, profileId, linkId, documentId, now })
//     -> the check, or null when nothing was checked
// Nothing is checked where db/037-document-checks.sql has not run (lib/documentCheck/store.js
// says so once), for a file that is not a credit report, or for one that was not held. It never
// throws: an upload never fails over its check. The bytes are read in memory and not kept.
import { checkCreditReport } from './check.js';
import { recordCheck, documentChecksReady } from './store.js';
import { isCreditKind } from '../creditShared.js';
import { logServerError } from '../serverLog.js';

export async function checkUpload(admin, { bytes, mime, document, application, profileId, linkId, documentId, now = new Date() }) {
  try {
    if (!admin || !documentId || !profileId || !linkId || !application || !application.id || !isCreditKind(document)) return null;
    if (!(await documentChecksReady(admin))) return null;
    // What the upload's own document read already found, so the notes cost nothing more.
    const ex = (document && document.extracted) || {};
    const read = { name: ex.applicantName || null, reportDate: ex.reportDate || null, addressMatches: ex.addressMatches === true || ex.addressMatches === false ? ex.addressMatches : null };
    const check = await checkCreditReport({ bytes, mime, applicant: { name: application.full_name || null, address: application.prev_address || null }, read, now });
    const out = await recordCheck(admin, { profileId, applicationId: application.id, linkId, documentId, check, at: now });
    return out.stored ? check : null;
  } catch (e) {
    logServerError('[document checks] upload', e, { linkId });
    return null;
  }
}
