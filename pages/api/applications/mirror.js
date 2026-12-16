// /api/applications/mirror
// PUBLIC bridge endpoint, called by /apply/[token] AFTER the tenant's submission
// was written to KV (generate.js) and linked to the invite (pages/api/invite/tag.js).
// It mirrors the KV app:{RL} into Supabase `applications` (service-role) and links
// it to the invite's listing via `listing_applicants` (added_via ADDED_VIA.INVITE).
// It also records where the application's answers came from (lib/prefillRecord.js).
//
// Non-blocking by design: if Supabase isn't configured it no-ops with 200 so the
// tenant flow is never affected. KV remains the source of truth for the tenant path.
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { isSandboxToken } from '../../../lib/features';
import { recordForListing } from '../../../lib/events';
import { ADDED_VIA } from '../../../lib/listingApplicantsVocabulary';
import { isSupabaseConfigured } from '../../../lib/supabase/server';
import { kvGet, kvLrange, kvIncr, kvExpire } from '../../../lib/kv';
import { checkSubmitLimits } from '../../../lib/rateLimit';
import { upsertApplication, linkApplicantToListing } from '../../../lib/supabaseBridge';
import { isApplicationNumber } from '../../../lib/applicationIds';
import { kvReady, mintRequest, uploadUrl } from '../../../lib/docRequest';
import { recordPrefill } from '../../../lib/prefillRecord';
import { archivedById, ARCHIVED_REFUSAL } from '../../../lib/listingArchive';
import { loadInviteListing, inviteFromRow } from '../../../lib/inviteResolve';
import { termsFromUnit, prescreenRecord, prescreenAbsent, PRESCREEN_MIGRATION } from '../../../lib/prescreen';

// Before you apply (lib/prescreen.js): the tenant's Yes or No to the listing's own terms, written
// on the application's row (applications.prescreen, db/040-prescreen.sql). Each term's wording is
// read here from the listing's own row, never from the browser, and only answers given under this
// same invite link are kept. Best effort: it never throws and never holds up the mirror. Before
// db/040 has run nothing is stored and the server says so once.
let prescreenAbsentLogged = false;
export async function keepPrescreen(admin, { applicationId, app, token }) {
  try {
    if (!app || !app.prescreen || !applicationId) return false;
    const found = await loadInviteListing(admin, token);
    if (!found) return false;
    const record = prescreenRecord(app.prescreen, termsFromUnit(inviteFromRow(found.row, found.profile).unit), token);
    if (!record) return false;
    const { error } = await admin.from('applications').update({ prescreen: record }).eq('id', applicationId);
    if (!error) return true;
    if (prescreenAbsent(error)) { if (!prescreenAbsentLogged) { prescreenAbsentLogged = true; console.warn(`[prescreen] column not set up (run ${PRESCREEN_MIGRATION}); the answers of Before you apply are not stored`); } return false; }
    console.error('[applications/mirror] prescreen write failed:', error.message || error);
    return false;
  } catch (e) { console.error('[applications/mirror] prescreen write failed:', e?.message || e); return false; }
}

export function createHandler(deps = {}) {
  const { admin: adminFactory = getSupabaseAdminClient, configured = () => isSupabaseConfigured() && !!process.env.SUPABASE_SERVICE_ROLE_KEY, kv = { get: kvGet, lrange: kvLrange, incr: kvIncr, expire: kvExpire, ready: kvReady }, record = recordForListing, mint = mintRequest, now = () => Date.now() , prefill = recordPrefill } = deps;
  return async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { token, applicationNumber } = req.body || {};
  const appNum = String(applicationNumber || '').trim().toUpperCase();
  if (!isApplicationNumber(appNum)) {
    return res.status(400).json({ error: 'Invalid application number.' });
  }
  // Sandbox invite: nothing is mirrored; the apply page still gets a document request shape to render.
  // Sandbox first: before the limiter and the clients (lib/features.js isSandboxToken).
  if (isSandboxToken(token)) {
    const demoToken = `demo${'0'.repeat(28)}`;
    return res.status(200).json({ ok: true, sandbox: true, mirrored: false, linked: false, docRequest: { token: demoToken, url: uploadUrl(demoToken), sandbox: true } });
  }
  if (!token || !/^[a-f0-9]{20}$/.test(String(token))) {
    return res.status(400).json({ error: 'Invalid invite token.' });
  }
  // Public write: the same limits as the application form, per invite token and per IP.
  const clientIp = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
  const limited = await checkSubmitLimits({ incr: kv.incr, expire: kv.expire }, { token: `mirror:${token}`, ip: clientIp, now: now() });
  if (!limited.ok) return res.status(429).json({ error: limited.message });

  // No-op (not an error) when Supabase isn't set up, keeps the tenant flow intact.
  if (!configured()) {
    return res.status(200).json({ ok: false, skipped: 'supabase-unconfigured' });
  }

  // Legitimacy: the RL must actually have been submitted through THIS invite.
  const subs = await kv.lrange(`invite_submissions:${token}`);
  if (!subs.map(String).includes(appNum)) {
    return res.status(403).json({ error: 'Application is not associated with this invite.' });
  }

  const app = await kv.get(`app:${appNum}`);
  if (!app) return res.status(404).json({ error: 'Application not found in KV.' });

  try {
    const admin = adminFactory();
    // Resolve the Supabase listing this invite belongs to (invite_token was written
    // onto the listing by /api/listings/invite).
    const { data: listing } = await admin
      .from('listings')
      .select('id, name, address, profile_id')
      .eq('invite_token', token)
      .maybeSingle();

    // An archived listing takes no applications (db/025-listing-archive.sql): checked on the row
    // just loaded, before the application, its link, its event or its document request exist.
    // The archived time is read on its own (archivedById), so a database without the column
    // mirrors as before.
    if (listing?.id && await archivedById(admin, listing.id)) return res.status(ARCHIVED_REFUSAL.status).json(ARCHIVED_REFUSAL.body);

    const applicationId = await upsertApplication(admin, app);
    // Where the answers came from, written once at submit (lib/prefillRecord.js, db/014): the
    // ticket the apply page was handed when it filled the form, and the tenant session if one is
    // signed in. No ticket reads as typed fresh. It never throws and never holds up the mirror.
    await prefill(admin, { applicationId, ticketId: req.body?.prefillTicket || null, req });
    // The answers of Before you apply, on the application's row (keepPrescreen above).
    await keepPrescreen(admin, { applicationId, app, token: String(token) });
    let linked = false;
    let docRequest = null;
    if (listing?.id) {
      const link = await linkApplicantToListing(admin, listing.id, applicationId, ADDED_VIA.INVITE);
      linked = true;
      // Once per application: a repeat mirror call (a retry, a refresh) records nothing.
      if (link.created) await record(admin, listing.id, 'applicant_applied', { applicationId, payload: { via: 'invite' } });
      // MINT AT SUBMISSION: the same document request the realtor's button mints, no email. The
      // apply page offers the upload as its last step and the confirmation email carries the link.
      // Only this invite path mints; add by number and referral do not.
      if (kv.ready()) {
        try {
          const { data: link } = await admin.from('listing_applicants').select('id').eq('listing_id', listing.id).eq('application_id', applicationId).maybeSingle();
          const { data: profile } = await admin.from('profiles').select('full_name, brokerage').eq('id', listing.profile_id).maybeSingle();
          if (link?.id) {
            // The listing's own switch (db/credit-shared.sql): read on its own so a database without
            // the column still mints. It only moves the credit row first on the upload step.
            let askCreditReport = false;
            try { const { data: pref } = await admin.from('listings').select('pref_ask_credit_report').eq('id', listing.id).maybeSingle(); askCreditReport = !!(pref && pref.pref_ask_credit_report); } catch (e) { askCreditReport = false; }
            const minted = await mint({ listingId: listing.id, linkId: link.id, applicationId, tenantName: app?.tenant?.fullName || '', listingName: listing.name || listing.address || 'your rental', address: listing.address || '', realtorName: profile?.full_name || 'The listing realtor', brokerage: profile?.brokerage || '', askCreditReport });
            docRequest = { token: minted.token, url: uploadUrl(minted.token), requestedAt: minted.requestedAt, minted: minted.minted, askCreditReport: !!minted.askCreditReport };
            if (minted.minted) await record(admin, listing.id, 'documents_requested', { applicationId, linkId: link.id, payload: { auto: true, emailed: false } });
          }
        } catch (e) { console.error('[applications/mirror] document request mint failed:', e?.message || e); }
      }
    }
    return res.status(200).json({ ok: true, mirrored: true, linked, docRequest });
  } catch (e) {
    console.error('[applications/mirror] error:', e?.message || e);
    return res.status(500).json({ error: 'Mirror failed.' });
  }
  };
}

export default createHandler();
