// /api/applicants/request-documents
// Realtor-authenticated. For ONE selected finalist applicant, mint (or reuse) a secure,
// single-applicant document-upload link the tenant can open to upload their own documents,
// removing the email round-trip. Coexists with the realtor-uploads-them path (ApplicantDocIntel).
//
// The token is unguessable (128-bit) and scoped to exactly this applicant (listing + junction +
// application binding). Stored in KV as docreq:{token} (+ a per-applicant reverse pointer). The
// realtor may optionally email the link to the tenant via Resend (uses the tenant's application
// email; never exposes owner_token or internal ids to the tenant). PRIVACY: no raw files here.
// partyId: the request is for one co applicant or guarantor on this application (lib/parties.js),
// minted as that party's own request (lib/docRequest.js partyMember) and emailed to that party,
// never to the primary. The party's email never comes back to the realtor's browser.
import { PARTY_STATUS } from '../../../lib/parties';
import { Resend } from 'resend';
import { SET_SENTENCE_LOWER } from '../../../lib/documentSet';
import { invalidateSignals } from '../../../lib/signalsCache';
import { recordForListing } from '../../../lib/events';
import { getSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase/server';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { authorizeApplicant } from '../../../lib/applicantAnalysis';
import { kvReady, mintRequest, uploadUrl } from '../../../lib/docRequest';
import { requireEntitlement } from '../../../lib/requireEntitlement';
import { displayLabel } from '../../../lib/listingAddress';
import { emailLogoHtml } from '../../../lib/brand/emailLogo';
import { notSelectedFrom } from '../../../lib/listingState';
import { APPLICATION_STATE, ACTOR_TYPE } from '../../../lib/application-state';
import { transitionApplicationIfAllowed } from '../../../lib/applicationTransitions';
import { realtorUser } from '../../../lib/realtorSession';

const resend = new Resend(process.env.RESEND_API_KEY);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'Service temporarily unavailable.' });
  }
  if (!kvReady()) return res.status(503).json({ error: 'Document request service unavailable.' });

  const supabase = getSupabaseServerClient(req, res);
  const user = await realtorUser(supabase);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });
  // Write path: needs an unlocked plan (lib/entitlements.js) → 402 otherwise.
  if (!(await requireEntitlement(req, res, supabase, user))) return;

  const { listingId, linkId, applicationId, sendEmail, renew, partyId } = req.body || {};
  if (!listingId || !linkId) return res.status(400).json({ error: 'Missing applicant reference.' });

  // Authorize: realtor owns the listing (RLS) AND this link is on it.
  let ctx;
  try {
    const admin = getSupabaseAdminClient();
    ctx = await authorizeApplicant(supabase, admin, listingId, linkId);
  } catch (e) {
    console.error('[request-documents] authorize error:', e?.message || e);
    return res.status(500).json({ error: 'Could not load that applicant.' });
  }
  if (!ctx) return res.status(404).json({ error: 'Applicant not found.' });
  // Explicit ownership, beside the RLS read above: the listing row must carry the caller.
  if (String(ctx.listing.profile_id) !== String(user.id)) return res.status(403).json({ error: 'Not your listing.' });
  // Strict per-applicant binding (a stale linkId can never target a different applicant).
  if (applicationId != null && String(ctx.junction.application_id) !== String(applicationId)) {
    return res.status(409).json({ error: 'Applicant reference mismatch, please reload and try again.' });
  }

  // A party's request: the party must be on this exact application and have sent their form.
  let party = null;
  if (partyId != null && partyId !== '') {
    const { data: p, error: pErr } = await getSupabaseAdminClient().from('application_parties').select('*').eq('id', String(partyId)).eq('application_id', ctx.junction.application_id).maybeSingle();
    if (pErr || !p) return res.status(404).json({ error: 'That person is not on this application.' });
    if (p.status !== PARTY_STATUS.SUBMITTED) return res.status(409).json({ error: [PARTY_STATUS.INVITED, PARTY_STATUS.IN_PROGRESS].includes(p.status) ? 'That person has not sent their form yet.' : 'That person is no longer on this application.' });
    party = p;
  }
  const tenantName = String((party ? party.full_name : ctx.application?.full_name) || '').slice(0, 120);
  const tenantEmail = String((party ? party.email : ctx.application?.email) || '').trim().toLowerCase();
  const listingName = String(displayLabel(ctx.listing, 'your rental')).slice(0, 120);
  const address = String(ctx.listing?.address || '').slice(0, 160);

  // Realtor profile (name for co-branding the tenant page + email).
  const { data: profile } = await supabase.from('profiles').select('full_name, brokerage').eq('id', user.id).single();
  const realtorName = String(profile?.full_name || 'The listing realtor').slice(0, 120);
  const brokerage = String(profile?.brokerage || '').slice(0, 160);

  try {
    // One mint for both paths (lib/docRequest.js mintRequest): reuses a live request so the link
    // stays stable, unless the realtor renews ("Request again") after a prior submission, in which
    // case a brand new token is minted and the old link answers "already received".
    const minted = await mintRequest({ listingId, linkId, applicationId: ctx.junction.application_id, tenantName, listingName, address, realtorName, brokerage, askCreditReport: !!ctx.listing?.pref_ask_credit_report, partyId: party ? party.id : null }, { renew: !!renew });
    const { token, status, requestedAt } = minted;

    const url = uploadUrl(token);

    // Optional: email the secure link to the tenant (their application email).
    let emailed = false;
    let emailError = null;
    if (sendEmail) {
      if (!process.env.RESEND_API_KEY) { emailError = 'Email service not configured.'; }
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tenantEmail)) { emailError = 'No valid email on file for this applicant.'; }
      else {
        try {
          const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f2eee3;font-family:-apple-system,'Inter',Segoe UI,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2eee3;padding:40px 16px;"><tr><td align="center">
    <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;">
      <tr><td style="background:#ffffff;padding:22px 26px 0;border:1px solid #ece5d6;border-bottom:none;">${emailLogoHtml()}</td></tr>
      <tr><td style="background:#ffffff;padding:22px 26px 28px;border:1px solid #ece5d6;border-top:none;">
        <p style="margin:0 0 12px;font-size:15px;color:#0f0f10;line-height:1.55;">Hi ${escapeHtml(tenantName || 'there')},</p>
        <p style="margin:0 0 18px;font-size:15px;color:#3a3a3c;line-height:1.6;">
          ${escapeHtml(realtorName)} has requested a few documents ${party ? 'for the rental application you joined' : 'to finalize your rental application'}${address ? ` for <strong style="color:#0f0f10;">${escapeHtml(address)}</strong>` : ''}: ${SET_SENTENCE_LOWER}. You can upload them securely here:
        </p>
        <p style="margin:0 0 20px;"><a href="${url}" style="display:inline-block;background:#d72027;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:12px;">Upload your documents</a></p>
        <p style="margin:0 0 6px;font-size:13px;color:#86868b;line-height:1.6;">Your documents are read to match income and employer to the application; a credit report is never scored. Your realtor can view them for 14 days, then they are deleted. Only the listing realtor sees them. Do not send anything showing your SIN.</p>
        <p style="margin:14px 0 0;font-size:12px;color:#86868b;">This link is private to you and expires in 7 days.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
          // In the realtor's name, reply to the realtor, like every other tenant email (lib/listingState.js notSelectedFrom).
          await resend.emails.send({
            from: notSelectedFrom(realtorName),
            to: tenantEmail,
            reply_to: user.email,
            subject: `${realtorName}: upload your documents for your rental application`,
            html,
          });
          emailed = true;
        } catch (e) {
          console.error('[request-documents] email error:', e?.message || e);
          emailError = 'Could not send the email. Share the link instead.';
        }
      }
    }

    // A submitted application waits on documents from here (lib/application-state.js). Anyone
    // further along stays where they are. Never fails the request: the link is already minted.
    try { await transitionApplicationIfAllowed(getSupabaseAdminClient(), { junction: ctx.junction, listing: ctx.listing, to: APPLICATION_STATE.DOCS_PENDING, onlyFrom: [APPLICATION_STATE.SUBMITTED], actor: user.id, actorType: ACTOR_TYPE.REALTOR, reason: renew ? 'documents_requested_again' : 'documents_requested' }); }
    catch (e) { console.error('[request-documents] state:', e?.message || e); }
    await recordForListing(getSupabaseAdminClient(), listingId, 'documents_requested', { applicationId: ctx.junction.application_id, linkId, payload: { renewed: !!renew, emailed, ...(party ? { partyId: party.id } : {}) } });
    // A party's email stays on the server: the realtor sees who it went to by name.
    invalidateSignals(user.id); return res.status(200).json({ ok: true, token, url, status, requestedAt, tenantEmail: party ? null : (tenantEmail || null), sentToName: party ? tenantName : null, emailed, emailError });
  } catch (e) {
    console.error('[request-documents] error:', e?.message || e);
    return res.status(500).json({ error: 'Could not create the document request.' });
  }
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
