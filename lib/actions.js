// lib/actions.js
// The assistant's action list. Pure and isomorphic: every item is an applicant state
// (lib/applicantState.js) or a listing level fact, phrased as what the realtor does next. One
// line each; tapping one lands on the applicant with the right panel open (the deep link params
// components/dashboard/ListingView.js reads: ?applicant={linkId}&panel=checklist|documents|report).
//
//   buildActions({ listings, applicantsByListing, people, now, province }) -> items, most urgent
//   first (province: the realtor's, so a date in a line reads on the realtor's clock):
//     { key, listingId, linkId, kind, title, detail, verb, panel, since, signature, urgency,
//       name, listingName, reason }
//   title and detail are the bell's copy; name (the applicant, null for a listing level item),
//   listingName and reason (the short why: "No documents yet", "4.7 docs match") are the
//   dashboard's, where rows lead with the person and group by listing.
//   key is stable across loads (`${kind}:${linkId || listingId}`); signature is the applicant's
//   state plus its since (or the listing fact), so a dismissal holds only while nothing changed.
//   actionHref(item, paths) -> the deep link for the dashboard adapter's paths.
import { applicantState, processState, stateLabel } from './applicantState.js';
import { isWithdrawn } from './listingApplicantsVocabulary.js';
import { listingOpen } from './listingState.js';
import { displayLabel } from './listingAddress.js';
import { landlordAnsweredItem } from './actionsLandlord.js';
import { pipelineFitItems } from './pipelineState.js';
import { formatListingDate, listingProvince } from './dates.js';

const DAY = 86400000;
const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'this applicant';
const days = (iso, now) => (iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY)) : 0);
const listingName = (l) => displayLabel(l, 'this listing');
// On the listing's own clock (lib/dates.js); province is the realtor's, for a listing with none of its own.
const shortDate = (iso, province) => formatListingDate(iso, province);

// Priority order, most urgent first. Urgency numbers keep the sort explicit.
export const KIND_ORDER = Object.freeze(['landlord_answered', 'check_docs', 'mismatch', 'edited', 'verify', 'waiting', 'request', 'ready', 'sent_waiting', 'pipeline_fit']);
const URGENCY = Object.fromEntries(KIND_ORDER.map((k, i) => [k, KIND_ORDER.length - i]));

export function buildActions({ listings, applicantsByListing, people, now, province = null } = {}) {
  const t = now ? new Date(now).getTime() : Date.now();
  const out = [];
  // Pipeline fits for a new listing (lib/pipelineState.js): one item per listing, the calmest kind.
  for (const item of pipelineFitItems({ listings, people })) out.push({ ...item, urgency: URGENCY.pipeline_fit });
  for (const l of listings || []) {
    if (!listingOpen(l)) continue; // rented or closed: nothing is next, the bell stays quiet
    const apps = (applicantsByListing?.[l.id] || []).filter((a) => a && !isWithdrawn(a));
    let verified = 0, verifiedSince = '';
    let sentSince = null;
    // The landlord answered on the latest snapshot: one row per listing, most urgent of all.
    const answered = landlordAnsweredItem(l, apps);
    if (answered) out.push({ ...answered, urgency: URGENCY.landlord_answered });
    for (const a of apps) {
      // Told no, or looked at again: no document work is next for them (stateLabels.js title null).
      if (processState(a)) continue;
      const app = a.application || {};
      const name = app.full_name || 'Applicant';
      const st = applicantState({ junction: a, verification: a.docVerifications?.[0] || null });
      const base = { listingId: l.id, linkId: a.linkId, since: st.since || null, signature: `${st.state}:${st.since || ''}` };
      const item = (kind, title, detail, verb, panel, reason) => out.push({ key: `${kind}:${a.linkId}`, kind, title, detail, verb, panel, urgency: URGENCY[kind], name, listingName: listingName(l), reason, ...base });
      switch (st.state) {
        case 'checked': item('check_docs', stateLabel('checked', 'title'), `${name} · ${listingName(l)}`, 'Review', 'documents', stateLabel('checked', 'title')); break;
        case 'mismatch': item('mismatch', stateLabel('mismatch', 'title'), `${name} · ${listingName(l)}`, 'Review', 'documents', stateLabel('mismatch', 'title')); break;
        case 'edited': item('edited', stateLabel('edited', 'title'), `${name} · ${listingName(l)}`, 'Review', 'documents', `Profile edited ${shortDate(st.since, listingProvince(l, { province }))}`); break;
        case 'matched': { const fit = app.fit && app.fit.score != null ? `${Number(app.fit.score).toFixed(1)} ` : ''; item('verify', stateLabel('matched', 'title', { first: first(name) }), `${fit}${stateLabel('matched', 'count')} · ${listingName(l)}`, 'Verify', 'checklist', `${fit}${stateLabel('matched', 'count')}`); break; }
        case 'requested': { const n = days(st.since, t); const nudged = Array.isArray(a.docRequest?.nudgedAt) && a.docRequest.nudgedAt.length > 0; if (n > 3) item('waiting', stateLabel('requested', 'title', { days: n }), `${name} · documents requested${nudged ? ' · nudged' : ''}`, 'Nudge', 'documents', `Waiting ${n} days${nudged ? ' · nudged' : ''}`); break; }
        case 'new': item('request', stateLabel('new', 'title'), `${name} · ${listingName(l)}`, 'Request', 'documents', stateLabel('new', 'line')); break;
        case 'verified': verified++; if (String(st.since || '') > verifiedSince) verifiedSince = String(st.since || ''); break;
        case 'sent': if (!sentSince || String(st.since || '') > sentSince) sentSince = String(st.since || ''); break;
        default: break;
      }
    }
    if (verified > 0 && !sentSince) out.push({ key: `ready:${l.id}`, kind: 'ready', listingId: l.id, linkId: null, title: 'Ready to send', detail: `${verified} verified · ${listingName(l)}`, verb: 'Send', panel: 'report', name: null, listingName: listingName(l), reason: `${verified} verified`, since: verifiedSince || null, signature: `ready:${verified}:${verifiedSince}`, urgency: URGENCY.ready });
    if (sentSince) { const n = days(sentSince, t); if (n > 5) out.push({ key: `sent_waiting:${l.id}`, kind: 'sent_waiting', listingId: l.id, linkId: null, title: `Sent ${n} days ago`, detail: `${listingName(l)} · no reply yet`, verb: 'Open', panel: 'report', name: null, listingName: listingName(l), reason: `Sent ${n} days ago`, since: sentSince, signature: `sent:${sentSince}`, urgency: URGENCY.sent_waiting }); }
  }
  out.sort((a, b) => b.urgency - a.urgency || String(a.since || '').localeCompare(String(b.since || '')) || a.key.localeCompare(b.key));
  return out;
}

// The items still showing after the realtor's dismissals ({ key: signature }): an item stays
// hidden only while its signature is unchanged.
export function visibleActions(items, dismissed) {
  const d = dismissed && typeof dismissed === 'object' && !Array.isArray(dismissed) ? dismissed : {};
  return (items || []).filter((i) => d[i.key] !== i.signature);
}

// The listing card's one line: the top item for that listing (items come most urgent first) and its
// wording, "{verb} {what}": "Request documents · 2", "Review documents · 1", "Verify Wei",
// "Send report", "Nudge Marc", "Open" for a landlord answer. null when the listing has no item.
//   listingAction(items, listingId) -> { item, label } | null
const REVIEW_KINDS = new Set(['check_docs', 'mismatch', 'edited']);
export function actionLabel(item, items = []) {
  if (!item) return null;
  const mine = (items || []).filter((i) => i && i.listingId === item.listingId);
  switch (item.kind) {
    case 'request': return `Request documents · ${mine.filter((i) => i.kind === 'request').length}`;
    case 'check_docs': case 'mismatch': case 'edited': return `Review documents · ${mine.filter((i) => REVIEW_KINDS.has(i.kind)).length}`;
    case 'verify': return `Verify ${first(item.name)}`;
    case 'waiting': return `Nudge ${first(item.name)}`;
    case 'ready': return 'Send report';
    case 'landlord_answered': return 'Open';
    default: return item.verb || 'Open';
  }
}
export function listingAction(items, listingId) {
  const item = (items || []).find((i) => i && i.listingId === listingId && i.panel !== 'people');
  return item ? { item, label: actionLabel(item, items) } : null;
}

// The deep link for an item, through the adapter's paths (the real listing path or the demo one).
export function actionHref(item, paths) {
  if (item.panel === 'people') return `${paths && paths.home ? paths.home : '/dashboard'}#people`; // the dashboard's Pipeline card
  const base = paths && typeof paths.listing === 'function' ? paths.listing(item.listingId) : `/listing/${item.listingId}`;
  const q = [item.linkId ? `applicant=${encodeURIComponent(item.linkId)}` : null, `panel=${encodeURIComponent(item.panel)}`].filter(Boolean).join('&');
  return `${base}${base.includes('?') ? '&' : '?'}${q}`;
}
