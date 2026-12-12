// lib/verification/store.js  Whether db/036-verification.sql has run, told from the error a read
// or a write of its tables gives back. Where it has not, the consent line, the credits, the
// request button, the founder's Checks tab and the report's Confirmed by Rentletter lines stay
// hidden, and the server says so once (as lib/reportSnapshotStore.js does for its own table).
export const VERIFICATION_MIGRATION = 'db/036-verification.sql';
const TABLES = /(verification_consents|credit_ledger|verification_checks|verification_answers|verification_attempts|request_verification_check|credit_balance)/;

let absentLogged = false;
export function verificationAbsent(error) {
  if (!error) return false;
  const m = String(error.message || '');
  const absent = error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883' || error.code === 'PGRST202'
    || (TABLES.test(m) && /(does not exist|could not find|not found|schema cache)/i.test(m));
  if (absent && !absentLogged) { absentLogged = true; console.warn(`[verification] tables not set up (run ${VERIFICATION_MIGRATION}); consent, credits and Rentletter checks are hidden`); }
  return absent;
}

// One read that answers whether the feature is there at all: true once db/036 has run.
export async function verificationReady(admin) {
  if (!admin) return false;
  try {
    const { error } = await admin.from('verification_checks').select('id').limit(1);
    if (error) { if (verificationAbsent(error)) return false; throw error; }
    return true;
  } catch (e) {
    if (verificationAbsent(e)) return false;
    console.warn('[verification] could not tell whether the tables are there:', e && e.message ? e.message : e);
    return false;
  }
}
