// lib/eventTypes.js
// The timeline vocabulary, PURE (no server imports, no React): every allowed events.type, which
// how an event reads and links. Every event is recorded by a route on the server.
//
// EVENT_TYPES MUST match the check constraint in db/events.sql and db/schema-reference.sql;
// tests/events.test.mjs parses the SQL and fails when they differ. Add a type in all three.
import { formatListingDate, listingDayKey, WEEK_SHORT } from './dates.js';
export const EVENT_TYPES = Object.freeze([
  'applicant_applied',
  'documents_requested',
  'documents_uploaded',
  'documents_nudged',
  'verification_completed',
  'verification_failed',
  'document_stored',
  'document_opened',
  'document_deleted',
  'document_rejected',
  'documents_expired',
  'retention_run',
  'report_generated',
  'report_sent',
  'report_opened',
  'landlord_answered',
  'applicant_set_aside',
  'applicant_restored',
  'applicant_withdrew',
  'applicant_marked_finalist',
  'applicant_confirmed',
  'applicant_not_selected',
  'party_invited',
  'party_submitted',
  'party_declined',
  'party_withdrawn',
  'referral_received',
  'referral_accepted',
  'invite_link_created',
  'profile_edited_after_verification',
  'listing_created',
  'listing_updated',
  'branding_updated',
  'pipeline_invited',
  'pipeline_renewal_sent',
  'pipeline_removed',
  'reference_requested',
  'reference_answered',
  'form_data_opened',
  'profile_share_approved',
  'profile_share_revoked',
  'circle_connection_requested',
  'circle_connected',
  'circle_connection_removed',
  'brokerage_added',
  'brokerage_confirmed',
  'brokerage_disputed',
  'verification_done',
  'verification_incomplete',
  'verification_withdrawn',
]);

// Every realtor action is written by a route on the server (lib/realtorWrites.js), which records
// its event through the service role with profile_id from the session. No client reports events.

const who = (p) => (p && p.applicantName) || 'An applicant';
const where = (p) => (p && p.listingName) || 'a listing';
const realtor = (p) => (p && p.realtorName) || 'A realtor';
const brokerage = (p) => (p && p.brokerageName) || 'your brokerage';

// One line per event. Payload keys are set at write time (applicantName, listingName, and a
// few per type) so reads never join.
export function eventTitle(e) {
  const p = (e && e.payload) || {};
  switch (e && e.type) {
    case 'applicant_applied': return `${who(p)} applied to ${where(p)}`;
    case 'documents_requested': return `You asked ${who(p)} for documents`;
    case 'documents_uploaded': return `${who(p)} uploaded documents`;
    case 'documents_nudged': return `You reminded ${who(p)} about documents${p.nudge === 2 ? ', last reminder' : ''}`;
    case 'verification_completed': return `${who(p)}: docs match`;
    case 'verification_failed': return `${who(p)}: check docs`;
    case 'document_stored': return `${p.count === 1 ? 'A document' : `${p.count || ''} documents`.trim()} from ${who(p)} held for your review`;
    case 'document_opened': return `You viewed a document of ${who(p)}`;
    case 'document_deleted': return `You deleted ${who(p)}'s documents`;
    case 'party_invited': return `${who(p)} invited ${p.partyName || 'someone'} as ${p.role === 'guarantor' ? 'guarantor' : 'co applicant'}`;
    case 'party_submitted': return `${p.partyName || 'A party'} (${p.role === 'guarantor' ? 'guarantor' : 'co applicant'}) submitted their form for ${who(p)}'s application`;
    case 'party_declined': return `${p.partyName || 'A party'} declined ${who(p)}'s invite`;
    case 'party_withdrawn': return `${p.partyName || 'A party'} withdrew from ${who(p)}'s application`;
    case 'document_rejected': return `A credit report for ${who(p)} was not kept${p.reason === 'name' ? ': the name did not match' : p.reason === 'stale' ? ': older than 90 days' : p.reason === 'no_date' ? ': no legible date' : p.reason === 'no_name' ? ': no legible name' : p.reason === 'not_credit' ? ': not a credit report' : ''}`;
    case 'documents_expired': return `${who(p)}'s documents were deleted after 14 days`;
    case 'retention_run': return `${p.count || 0} application${p.count === 1 ? '' : 's'} older than twelve months were deleted`;
    case 'report_generated': return `Report generated for ${where(p)}`;
    case 'report_sent': return `Report sent to ${p.landlordName || p.landlordEmail || 'the landlord'} for ${where(p)}`;
    case 'report_opened': return `${p.sentToName || 'The landlord'} opened the report for ${where(p)}`;
    case 'landlord_answered': return `${p.sentToName || 'The landlord'} answered for ${where(p)}: ${p.answer === 'meet' ? 'wants to meet' : 'not for me'}, ${p.applicantName || `rank ${p.rank}`}`;
    case 'applicant_set_aside': return `You set aside ${who(p)}${p.reason ? ` (${p.reason})` : ''}`;
    case 'applicant_restored': return `You restored ${who(p)}`;
    case 'applicant_withdrew': return `${who(p)} withdrew`;
    case 'applicant_confirmed': { const what = ({ id: 'ID', employer: 'the employer', landlord: 'the previous landlord', reference: 'a reference' })[p.key] || 'a fact'; return p.on === false ? `You removed a confirmation for ${who(p)} (${what})` : `You confirmed ${what} for ${who(p)}`; }
    case 'applicant_not_selected': return `You let ${who(p)} know ${where(p)} was leased`;
    case 'applicant_marked_finalist': return p.removed ? `You removed the finalist mark from ${who(p)}` : `You marked ${who(p)} as a finalist`;
    case 'referral_received': return `${p.fromName || 'A realtor'} referred ${who(p)} to you`;
    case 'referral_accepted': return `You added ${who(p)} to ${where(p)} from a referral`;
    case 'invite_link_created': return `${p.regenerated ? 'New invite link' : 'Invite link created'} for ${where(p)}`;
    case 'profile_edited_after_verification': return `${who(p)} edited their profile after documents`;
    case 'listing_created': return `You created ${where(p)}`;
    case 'listing_updated': return `You updated ${where(p)}`;
    case 'branding_updated': return 'You updated your branding';
    case 'pipeline_invited': return `You invited ${who(p)} to apply to ${where(p)}`;
    case 'pipeline_renewal_sent': return `${who(p)} was asked to renew keep me in mind`;
    case 'pipeline_removed': return `You removed ${who(p)} from Pipeline`;
    case 'reference_requested': return `You asked ${who(p)}'s previous landlord six questions`;
    case 'reference_answered': return `${who(p)}'s previous landlord answered`;
    case 'form_data_opened': return `You opened the form data for ${where(p)}`;
    // Which kind of share (db/024): with you as the tenant's realtor, or as the listing agent.
    case 'profile_share_approved': return p.role === 'listing_agent' ? `${who(p)} shared their profile with you as listing agent for ${where(p)}` : `${who(p)} shared their profile with you for ${where(p)}`;
    case 'profile_share_revoked': return p.role === 'listing_agent' ? `${who(p)} stopped sharing their profile with you as listing agent for ${where(p)}` : `${who(p)} stopped sharing their profile for ${where(p)}`;
    case 'circle_connection_requested': return `${realtor(p)} asked to join your circle`;
    case 'circle_connected': return `${realtor(p)} is in your circle`;
    case 'circle_connection_removed': return `You removed ${p.realtorName || 'a realtor'} from your circle`;
    case 'brokerage_added': return `You added ${brokerage(p)}`;
    case 'brokerage_confirmed': return `${p.brokerageName || 'Your brokerage'} is confirmed`;
    case 'brokerage_disputed': return `The broker of record did not confirm ${brokerage(p)}`;
    // A Rentletter check (lib/verification/notify.js). Never the word verified.
    case 'verification_done': return `Rentletter finished the check on ${who(p)}`;
    case 'verification_incomplete': return `Rentletter could not complete the check on ${who(p)}. Your credit was returned`;
    case 'verification_withdrawn': return `${who(p)} withdrew consent for the Rentletter check. Your credit was returned`;
    default: return 'Something happened';
  }
}

// Where tapping the event goes. `paths` is the dashboard adapter's paths (real or demo).
export function eventHref(e, paths) {
  const p = (e && e.payload) || {};
  if (!e) return null;
  if (e.type === 'branding_updated') return paths.profile;
  // The circle and the brokerage record live on the Circle screen (the sandbox has none).
  if (/^(circle_|brokerage_)/.test(e.type)) return paths.circle || paths.home;
  if (e.listing_id) return `${paths.listing(e.listing_id)}${p.linkId ? `#applicant-${p.linkId}` : ''}`;
  return paths.home;
}

// Reverse chronological groups by calendar day: Today, Yesterday, then the date.
// The days are the realtor's province's (lib/dates.js; Toronto when none is handed in), so the
// server and the realtor's browser put an event under the same day.
export function groupByDay(events, now = Date.now(), province = null) {
  const dayKey = (t) => listingDayKey(t, province);
  const today = dayKey(now); const yesterday = dayKey(new Date(now).getTime() - 86400000);
  const label = (t) => { const k = dayKey(t); if (k === today) return 'Today'; if (k === yesterday) return 'Yesterday'; return formatListingDate(t, province, WEEK_SHORT); };
  const groups = [];
  for (const e of [...(events || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))) {
    const t = new Date(e.created_at).getTime();
    const k = dayKey(t);
    const g = groups[groups.length - 1];
    if (g && g.key === k) g.items.push(e); else groups.push({ key: k, label: label(t), items: [e] });
  }
  return groups;
}
