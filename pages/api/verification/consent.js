// /api/verification/consent  POST { applicationNumber, ownerToken, action }. The tenant's consent
// for a Rentletter check on one application, authenticated only by the owner token issued when
// the application was submitted, compared in constant time against the record stored under the
// number the caller names (as /api/application/manage does).
//
// Actions
//   state      what the consent is: { ready, given, version, at, endedAt, text }
//   sync       after applying: records the consent the application carries from the moment the
//              box was ticked on the form (pages/api/generate.js), if it carries one
//   give       the box ticked later, from the link in the realtor's email
//   withdraw   stops any check that has not finished, refunds its credit and tells the realtor
//
// ready is false where db/036 has not run or the application has not reached the database; the
// consent line is then not shown. Applying never depends on any of this.
import { timingSafeEqual } from 'crypto';
import { kvGet } from '../../../lib/kv';
import { isApplicationNumber } from '../../../lib/applicationIds';
import { CONSENT_TEXT, CONSENT_VERSION, isConsentVersion } from '../../../lib/verification/consent';
import { consentOfApplication, giveForApplication, withdrawForApplication } from '../../../lib/verification/tenant';
import { rateLimited } from '../../../lib/tenantProfileStore';
import { logServerError } from '../../../lib/serverLog';

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  if (x.length === 0 || x.length !== y.length) return false;
  return timingSafeEqual(x, y);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { applicationNumber, ownerToken, action } = req.body || {};
  if (!applicationNumber || !ownerToken) return res.status(400).json({ error: 'Application number and owner token required.' });
  const appNum = String(applicationNumber).trim().toUpperCase();
  if (!isApplicationNumber(appNum)) return res.status(400).json({ error: 'Invalid application number format.' });
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) return res.status(503).json({ error: 'Service unavailable.' });
  try {
    const application = await kvGet(`app:${appNum}`);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (!safeEqual(application.ownerToken, String(ownerToken).trim())) return res.status(401).json({ error: 'Invalid owner token.' });
    const view = async () => ({ ...(await consentOfApplication(appNum)), text: CONSENT_TEXT, currentVersion: CONSENT_VERSION });

    if (action === 'state' || !action) return res.status(200).json(await view());
    if (await rateLimited('consent', appNum, 30, 3600)) return res.status(429).json({ error: 'Too many changes. Try again in an hour.' });
    if (application.revoked) return res.status(403).json({ error: 'This application is revoked.' });

    if (action === 'sync') {
      const stamp = application.verificationConsent;
      if (stamp && isConsentVersion(stamp.version)) await giveForApplication(appNum, stamp);
      return res.status(200).json(await view());
    }
    if (action === 'give') {
      const r = await giveForApplication(appNum);
      if (!r.ok) return res.status(503).json({ error: 'Not available yet.', code: 'not_ready' });
      return res.status(200).json(await view());
    }
    if (action === 'withdraw') {
      const r = await withdrawForApplication(appNum);
      if (!r.ok) return res.status(503).json({ error: 'Not available yet.', code: 'not_ready' });
      return res.status(200).json(await view());
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    logServerError('[verification/consent]', e, { action });
    return res.status(500).json({ error: 'That did not save. Try again.' });
  }
}
