// lib/demoAdapter.js — CLIENT-ONLY. The /demo/dashboard adapter: the SAME dashboard components
// the realtor uses, fed by lib/demoFixture.js through an in-memory store (persisted to
// sessionStorage so home ↔ listing navigation keeps your sandbox; "Reset" clears it).
//
// WRITE INTERCEPTIONS — nothing here reaches a real store and no email is ever sent:
//   reviewed_at / decision_* / decision_priority   → fake Supabase .update() on the store
//   listings .update() (preferences / edit)         → store      .insert() → store   .delete() → store
//   POST /api/listings/invite                      → fixed demo token, no KV
//   POST /api/applicants/request-documents         → store status 'requested', demo link, emailed:false
//   POST /api/applicants/analyze-file, finalize-analysis → the fixture's sample report (no files leave the browser)
//   POST /api/applicants/manage-analysis            → archive-delete on the store
//   POST /api/referrals/create / assign            → store; no consent email, no real referral
//   POST /api/circle, /api/circle/brokerage        → the sandbox Circle on the store: sample realtors only,
//                                                    no request, mail or brokerage record leaves the browser
//   POST /api/listings/send-report                 → preview:true — NOTHING SENT
//   GET  /api/listings/report-pdf, verify-confirm-pdf, report-text, verify-confirm-text
//                                                  → demo-only API routes that build from the fixture
import { buildDemoApplicants, DEMO_LISTINGS, DEMO_PROFILE, DEMO_NOTIFICATIONS, DEMO_REFERRAL_INBOX, DEMO_REFERRALS_SENT, SAMPLE_DOCINTEL, referredApplicationForAssign, demoPeopleSource, demoCircle, demoSharedWithMe } from './demoFixture';
import { peopleRows } from './pipelineState';
import { markDuplicates } from './duplicates';
import { expiryFor } from './documentRetention';
import { fitFor } from './fitScore';
import { withLiveScore } from './deriveScorecard';
import { DECISION_STATUS, DECISION_PRIORITY, ADDED_VIA } from './listingApplicantsVocabulary';
import { kvAppToRow } from './applicationMap';
import { withActiveReport, withArchivedActive, withoutActive, withoutArchived, normalizeDocV } from './docVerifications';
import { DASHBOARD_ROUTES, DASHBOARD_TABLES, assertAdapterCoverage } from './dashboardAdapter';
import { reasonLabel } from './setAsideReasons';
import { referralsEnabled, REFERRALS_PAUSED } from './features';
import { displayLabel } from './listingAddress';
import { buildFormData } from './formData';
import { deleteCheck, NOT_DELETABLE_LINE, skippedLine } from './listingArchiveRule';
import { APPLICATION_STATE, LISTING_STATE, LEGACY_LISTING_STATUS, LEGACY_LISTING_STATUSES, LISTING_DELETED, ACTOR_TYPE, RECONSIDER_REASONS, RECONSIDER_UNDONE, isLegacyRented, isLegacyActive, isApplicationState, isTransitionError, canTransition, applicationStateOf, reconsideredLocalColumns, applicantStanding, holdsListing, listingStanding, listingStateFromLegacy, oldColumnsOf, withLocalDecision, rentedCascade, reopenCascade } from './application-state';

const KEY = 'rl_demo_state_v1';
export const DEMO_PATHS = { home: '/demo/dashboard', listing: (id) => `/demo/dashboard?listing=${encodeURIComponent(id)}`, profile: '/demo/dashboard?profile=1', circle: '/demo/dashboard?circle=1', signin: '/' };

export function freshState() {
  return {
    profile: DEMO_PROFILE,
    // archived_at: the sandbox has db/025 (db/025-listing-archive.sql): every listing starts on Active.
    listings: DEMO_LISTINGS.map((l) => ({ archived_at: null, ...l })),
    applicantsByListing: buildDemoApplicants(),
    notifications: DEMO_NOTIFICATIONS.map((n) => ({ ...n })),
    referralsInbox: referralsEnabled() ? DEMO_REFERRAL_INBOX.map((r) => ({ ...r })) : [], // lib/features.js
    referralsSent: referralsEnabled() ? { ...DEMO_REFERRALS_SENT } : {},
    people: demoPeopleSource(), // the consent rows, applications and junctions People is built from
    // Reference answers (db/reference-responses.sql): David answered all six, Wei's landlord said
    // No to question 1, Marc's was asked three days ago and has not answered.
    referenceResponses: {
      'demo-link-5': { id: 'demo-refq-1', status: 'answered', sentTo: 'maria.santos@email.com', sentAt: new Date(Date.now() - 4 * 86400000).toISOString(), answeredAt: new Date(Date.now() - 2 * 86400000).toISOString(), answers: { rented: 'yes', when: { from: { m: 3, y: 2018 }, to: { m: 8, y: 2026 } }, rentOnTime: 'always', damage: 'none', notice: 'yes', again: 'yes' } },
      'demo-link-3': { id: 'demo-refq-2', status: 'answered', sentTo: 'leasing@email.com', sentAt: new Date(Date.now() - 3 * 86400000).toISOString(), answeredAt: new Date(Date.now() - 1 * 86400000).toISOString(), answers: { rented: 'no', notTheirTenant: true } },
      'demo-link-2': { id: 'demo-refq-3', status: 'pending', sentTo: 'anil.kapoor@email.com', sentAt: new Date(Date.now() - 3 * 86400000).toISOString(), answeredAt: null, answers: null },
    },
    // demo-link-2 starts with documents requested four days ago and nothing received yet (the
    // assistant's "Waiting 4 days" item).
    docRequests: { 'demo-link-2': { status: 'requested', url: 'https://rentletter.ca/upload/demo0000000000000000000000000002', requestedAt: new Date(Date.now() - 4 * 86400000).toISOString(), nudgedAt: [new Date(Date.now() - 2 * 86400000).toISOString()], receivedAt: null } },
    circle: demoCircle(), // the sandbox Circle: sample realtors, never real accounts (lib/demoFixture.js)
    events: [], // the sandbox timeline (db/events.sql in the product); starts empty like the real one
    assistant: { dismissed: {}, lastOpenedKeys: [] }, // the realtor's dismissals (KV per profile in the product)
    eventsReadAt: null,
    seq: 100, // fixture ids use low numbers
  };
}
export function loadState() {
  try { const raw = sessionStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignore */ }
  return freshState();
}
export function resetState() { try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), blob: async () => new Blob([JSON.stringify(body)], { type: 'application/json' }) });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export function createDemoAdapter(initial) {
  let state = initial || loadState();
  // ?sandbox=fresh: a realtor who has only given a name (no province, signing name or branding), so the
  // just in time asks can be seen in the sandbox (lib/justInTime.js). A sandbox only query, read ONCE
  // here when the adapter is created; the result is kept in the sandbox state (sessionStorage), so
  // later navigations never re read the URL.
  const freshAsked = typeof window !== 'undefined' && /[?&]sandbox=fresh(&|$)/.test(window.location.search);
  if (freshAsked && !state.freshApplied) state.profile = { ...state.profile, province: null, report_signature: null, logo_url: null, brokerage: null, brand_color: null, brand_color_secondary: null };
  if (freshAsked && !state.freshApplied) { state.freshApplied = true; try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }
  const listeners = new Set();
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } listeners.forEach((fn) => fn(state)); };
  const findLink = (linkId) => { for (const [lid, apps] of Object.entries(state.applicantsByListing)) { const a = apps.find((x) => x.linkId === linkId); if (a) return { listingId: lid, a }; } return null; };
  const applicant = (linkId) => findLink(linkId)?.a || null;
  const findDoc = (documentId) => { for (const [lid, apps] of Object.entries(state.applicantsByListing)) { for (const a of apps) { const doc = (a.storedDocuments || []).find((d) => d.id === documentId && !d.deletedAt); if (doc) return { listingId: lid, a, doc }; } } return null; };
  // A plain drawn sheet standing in for the held file (no real document exists in the sandbox).
  const sampleSheetUrl = (doc, name) => {
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1040" viewBox="0 0 800 1040"><rect width="800" height="1040" fill="#ffffff"/><rect x="60" y="60" width="680" height="920" fill="none" stroke="#e3ddd0"/><text x="100" y="150" font-family="Inter, Helvetica, Arial, sans-serif" font-size="34" font-weight="700" fill="#0f0f10">${esc(doc.kind)}</text><text x="100" y="200" font-family="Inter, Helvetica, Arial, sans-serif" font-size="20" fill="#3a3a3c">${esc(name)}</text><text x="100" y="240" font-family="Inter, Helvetica, Arial, sans-serif" font-size="16" fill="#86868b">Sample sheet. In the product this is the file itself.</text>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="100" y="${300 + i * 60}" width="${560 - (i % 3) * 90}" height="14" fill="#f2eee3"/>`).join('')}</svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  // Same derivation as fetchListingApplicants: the score and rent share follow the sandbox listing's current rent.
  // The landlord's sandbox answers live in this browser (pages/r/[token].js writes them for DEMO tokens).
  const demoReport = (listingId) => { try { const raw = localStorage.getItem(`rl_demo_report:${listingId}`); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } };
  const answerFor = (listingId, name) => { const rec = demoReport(listingId); if (!rec || !rec.answers) return null; const hit = Object.values(rec.answers).find((x) => x && x.name === name); return hit ? { answer: hit.answer, at: hit.at || null } : null; };
  const withSnapshot = (l) => { const s = (state.snapshots || {})[l.id]; if (!s) return l; const rec = demoReport(l.id) || {}; return { ...l, snapshot: { ...s, openedCount: Number(rec.opened) || 0, answers: rec.answers || {} } }; };
  // The sandbox timeline: the landlord's opens and answers on the sandbox report page (kept in this
  // browser) read as report_opened and landlord_answered rows, the way the real routes record them.
  const demoReportEvents = () => {
    const out = [];
    for (const [listingId, snap] of Object.entries(state.snapshots || {})) {
      const rec = demoReport(listingId); if (!rec) continue;
      const l = state.listings.find((x) => x.id === listingId) || {};
      const base = { profile_id: state.profile.id, listing_id: listingId, application_id: null };
      if (Number(rec.opened) > 0) out.push({ ...base, id: `demo-ev-open-${listingId}`, type: 'report_opened', created_at: rec.openedAt || snap.sentAt, payload: { sentToName: snap.sentToName, listingName: l.name || l.address || null } });
      for (const [rank, a] of Object.entries(rec.answers || {})) if (a && a.answer) out.push({ ...base, id: `demo-ev-ans-${listingId}-${rank}`, type: 'landlord_answered', created_at: a.at || snap.sentAt, payload: { rank: Number(rank), answer: a.answer, applicantName: a.name || null, sentToName: snap.sentToName, listingName: l.name || l.address || null } });
    }
    return out;
  };
  const live = (listingId, apps) => { const l = state.listings.find((x) => x.id === listingId) || {}; return (apps || []).map((a) => { const s = withLiveScore(a, l); const r = (state.docRequests || {})[a.linkId] || null; return { ...s, referenceResponse: (state.referenceResponses || {})[a.linkId] || null, landlordAnswer: answerFor(listingId, s.application?.full_name), docRequest: r ? { status: r.status, requestedAt: r.requestedAt || null, receivedAt: r.receivedAt || null, nudgedAt: Array.isArray(r.nudgedAt) ? r.nudgedAt : [] } : null, application: { ...s.application, fit: fitFor(s, l) } }; }); };
  const liveByListing = () => Object.fromEntries(Object.keys(state.applicantsByListing).map((id) => [id, markDuplicates(live(id, state.applicantsByListing[id]))]));
  // The sandbox timeline. Same shape as a row of public.events; the demo writes the few it can see.
  const record = (type, { listingId = null, linkId = null, payload = {} } = {}) => {
    const l = listingId ? state.listings.find((x) => x.id === listingId) : null;
    const a = linkId ? applicant(linkId) : null;
    state.events = state.events || [];
    state.events.unshift({ id: `demo-ev-${state.seq++}`, type, listing_id: listingId, application_id: a?.application?.id || null, created_at: new Date().toISOString(),
      payload: { ...payload, listingName: l ? displayLabel(l) : payload.listingName || null, applicantName: a?.application?.full_name || payload.applicantName || null, linkId } });
    save();
  };

  // People (lib/pipelineState.js peopleRows) from the sandbox consent rows, against the live listings.
  const people = () => { const src = state.people || demoPeopleSource(); return peopleRows({ consents: src.consents, applications: src.applications, junctions: src.junctions, listings: [...state.listings, src.rented], applicantsByListing: liveByListing() }); };
  // ── routes: 'METHOD /path' → (query, body) → Response-like ──
  const routes = {
    'GET /api/pipeline/people': () => json(200, { people: people() }),
    'POST /api/pipeline/invite': (q, b) => {
      const src = state.people; const c = (src?.consents || []).find((x) => x.id === b.consentId); const l = state.listings.find((x) => x.id === b.listingId);
      if (!c || !l) return json(404, { error: 'Not found.' });
      if (!listingStanding(l).open) return json(409, { error: 'This listing is not taking applications.' });
      if ((c.invites || []).some((i) => i.listingId === l.id)) return json(409, { error: 'Already invited to this listing.' });
      const at = new Date().toISOString(); c.invites = [...(c.invites || []), { listingId: l.id, at }]; save();
      const app = src.applications.find((a) => a.id === c.application_id);
      record('pipeline_invited', { listingId: l.id, payload: { applicantName: app?.full_name || c.email, listingName: l.name, listingId: l.id } });
      return json(200, { ok: true, invitedAt: at, emailed: false, prefilled: !!c.application_id }); // no email in the sandbox
    },
    'POST /api/pipeline/remove': (q, b) => {
      const src = state.people; const c = (src?.consents || []).find((x) => x.id === b.consentId);
      if (!c) return json(404, { error: 'Not found.' });
      src.consents = src.consents.filter((x) => x.id !== c.id); save();
      record('pipeline_removed', { payload: { applicantName: c.email } });
      return json(200, { ok: true });
    },
    'GET /api/assistant/signals': () => json(200, { signals: { listings: state.listings, applicantsByListing: liveByListing(), people: people(), notifications: state.notifications, referralsInbox: state.referralsInbox, referralsSent: Object.values(state.referralsSent), latestEventAt: (state.events || [])[0]?.created_at || null, loaded: true } }),
    'GET /api/assistant/dismiss': () => json(200, { dismissed: state.assistant?.dismissed || {}, lastOpenedKeys: state.assistant?.lastOpenedKeys || [] }),
    'POST /api/assistant/dismiss': (q, b) => {
      state.assistant = state.assistant || { dismissed: {}, lastOpenedKeys: [] };
      if (Array.isArray(b?.openedKeys)) state.assistant.lastOpenedKeys = b.openedKeys.filter((k) => typeof k === 'string');
      else if (typeof b?.key === 'string' && typeof b?.signature === 'string') state.assistant.dismissed = { ...state.assistant.dismissed, [b.key]: b.signature };
      else return json(400, { error: 'key and signature, or openedKeys, are required.' });
      save(); return json(200, { ok: true, ...state.assistant });
    },
    'GET /api/events': (q) => { const all = [...(state.events || []), ...demoReportEvents()]; const before = q.before ? new Date(q.before).getTime() : null; const rows = before ? all.filter((e) => new Date(e.created_at).getTime() < before) : all; return json(200, { events: rows.slice(0, 30), lastReadAt: state.eventsReadAt || null, nextBefore: rows.length > 30 ? rows[29].created_at : null }); },
    'POST /api/events/read': () => { state.eventsReadAt = new Date().toISOString(); save(); return json(200, { ok: true, lastReadAt: state.eventsReadAt }); },
    'POST /api/applicants/decision': (q, b) => {
      const f = findLink(b.linkId); if (!f) return json(404, { error: 'Not found.' });
      const a = f.a; const was = oldColumnsOf(a).decision; const changedAt = new Date().toISOString();
      // The sandbox keeps the state in step by the server's own rules (lib/application-state.js).
      const patch = {};
      if (b.status != null) patch.decisionStatus = b.status;
      if ('reasonCode' in b) patch.decisionReasonCode = b.reasonCode || null;
      if ('notes' in b) patch.decisionNotes = b.notes || null;
      if (b.priority != null) patch.decisionPriority = b.priority;
      Object.assign(a, withLocalDecision(a, patch, changedAt)); save();
      const payload = { applicantName: a.application?.full_name || null, linkId: b.linkId };
      if (b.status === DECISION_STATUS.REJECT) record('applicant_set_aside', { listingId: f.listingId, linkId: b.linkId, payload: { ...payload, reason: reasonLabel(b.reasonCode) } });
      else if (b.status != null && was === DECISION_STATUS.REJECT) record('applicant_restored', { listingId: f.listingId, linkId: b.linkId, payload });
      if (b.priority != null) record('applicant_marked_finalist', { listingId: f.listingId, linkId: b.linkId, payload: { ...payload, removed: b.priority !== DECISION_PRIORITY.TOP } });
      return json(200, { ok: true, linkId: b.linkId, changedAt });
    },
    'POST /api/applicants/withdraw': (q, b) => {
      const f = findLink(b.linkId); if (!f) return json(404, { error: 'Not found.' });
      const withdrawnAt = b.withdrawn === false ? null : new Date().toISOString();
      Object.assign(f.a, withLocalDecision(f.a, { withdrawnAt, decisionReasonCode: null }, f.a.decisionChangedAt || null)); save();
      if (withdrawnAt) record('applicant_withdrew', { listingId: f.listingId, linkId: b.linkId, payload: { applicantName: f.a.application?.full_name || null } });
      return json(200, { ok: true, linkId: b.linkId, withdrawnAt });
    },
    'POST /api/applicants/reviewed': (q, b) => { const f = findLink(b.linkId); if (!f) return json(404, { error: 'Not found.' }); const at = new Date().toISOString(); f.a.reviewedAt = at; save(); return json(200, { ok: true, reviewedAt: at }); },
    'POST /api/listings/create': (q, b) => {
      const row = { id: `demo-listing-${state.seq++}`, profile_id: state.profile.id, created_at: new Date().toISOString(), invite_token: null, invite_url: null, status: LEGACY_LISTING_STATUS.ACTIVE, state: LISTING_STATE.LIVE, closed_at: null, rented_link_id: null, ...b, name: b.name || b.address };
      state.listings.unshift(row); save();
      record('listing_created', { listingId: row.id, payload: { listingName: row.name } });
      return json(200, { ok: true, listing: { ...row } });
    },
    'POST /api/listings/update': (q, b) => {
      const l = state.listings.find((x) => x.id === b.listingId); if (!l) return json(404, { error: 'Not found.' });
      const { listingId, ...values } = b; Object.assign(l, values); save();
      record('listing_updated', { listingId: l.id, payload: { listingName: l.name, fields: Object.keys(values) } });
      return json(200, { ok: true, listing: { ...l } });
    },
    // Form data (docs/form-data.md): once an applicant holds the listing, the groups from the sandbox's
    // own rows; the sandbox has no parties, so the Guarantor reads Not entered.
    'POST /api/listings/form-data': (q, b) => {
      const l = state.listings.find((x) => x.id === b.listingId); if (!l) return json(404, { error: 'Not found.' });
      const held = (state.applicantsByListing[l.id] || []).find((a) => holdsListing(applicantStanding(a, l).state));
      if (!held) return json(409, { error: 'Form data is ready once an applicant is accepted.', code: 'not_accepted' });
      const app = held.application || {};
      const built = buildFormData({ listing: l, profile: state.profile, application: { full_name: app.full_name, email: app.email, phone: app.phone, prev_address: app.prev_address }, parties: [] });
      record('form_data_opened', { listingId: l.id, linkId: held.linkId, payload: { tenantName: app.full_name || null } });
      return json(200, { ok: true, listingName: displayLabel(l), tenantName: app.full_name || null, province: built.province, groups: built.groups });
    },
    // Archive and delete (lib/listingArchive.js in the product): the same rule, over the sandbox's own
    // rows. Every id must be the sandbox's; one that is not fails the whole request.
    'POST /api/listings/archive': (q, b) => {
      const ids = Array.isArray(b.listingIds) ? [...new Set(b.listingIds.map(String))] : [];
      if (!ids.length || typeof b.archived !== 'boolean') return json(400, { error: 'listingIds and archived (true or false) are required.' });
      const rows = ids.map((id) => state.listings.find((x) => x.id === id));
      if (rows.some((x) => !x)) return json(404, { error: 'Listing not found.' });
      const at = b.archived ? new Date().toISOString() : null;
      for (const l of rows) { l.archived_at = at; record('listing_updated', { listingId: l.id, payload: { archived: b.archived, listingName: l.name } }); }
      save();
      return json(200, { ok: true, archived: b.archived, archivedAt: at, listingIds: ids });
    },
    'POST /api/listings/remove': (q, b) => {
      const ids = Array.isArray(b.listingIds) ? [...new Set(b.listingIds.map(String))] : [];
      if (!ids.length) return json(400, { error: 'listingIds is required.' });
      if (ids.some((id) => !state.listings.some((x) => x.id === id))) return json(404, { error: 'Listing not found.' });
      const deletable = (id) => deleteCheck((state.applicantsByListing[id] || []).map((a) => a.application || {})).deletable;
      const skipped = ids.filter((id) => !deletable(id));
      if (ids.length === 1 && skipped.length === 1) return json(409, { error: NOT_DELETABLE_LINE, deleted: [], skipped: 1, skippedIds: skipped });
      const deleted = ids.filter(deletable);
      for (const id of deleted) { const l = state.listings.find((x) => x.id === id); record('listing_updated', { payload: { status: LISTING_DELETED, listingName: l.name, listingId: id } }); }
      state.listings = state.listings.filter((x) => !deleted.includes(x.id)); for (const id of deleted) delete state.applicantsByListing[id]; save();
      return json(200, { ok: true, deleted, skipped: skipped.length, skippedIds: skipped, failed: [], line: skippedLine(skipped.length) });
    },
    // Shared with you (lib/demoFixture.js demoSharedWithMe): one sample share, the listing agent's
    // view. Fixture data only: nothing is written, and no document opens in the sandbox.
    'POST /api/profile-shares/shared-with-me': (q, b) => {
      const sample = demoSharedWithMe();
      if (b.action === 'list') return json(200, { available: true, shares: [sample.share] });
      if (b.action !== 'view' && b.action !== 'open') return json(400, { error: 'Unknown action.' });
      if (b.shareId !== sample.share.id) return json(404, { error: 'Nothing is shared with you here.' });
      if (b.action === 'open') return json(403, { error: 'Documents do not open in the sample workspace.' });
      return json(200, sample.view);
    },
    'POST /api/profile/branding': (q, b) => { Object.assign(state.profile, b); save(); record('branding_updated', { payload: { what: Object.keys(b).join(', ') } }); return json(200, { ok: true, profile: { ...state.profile } }); },
    'POST /api/profile/update': (q, b) => { Object.assign(state.profile, b); save(); return json(200, { ok: true, profile: { ...state.profile } }); },
    'GET /api/notifications': () => json(200, { items: state.notifications, unreadCount: state.notifications.filter((n) => n.unread).length, lastSeen: null }),
    'POST /api/notifications': () => { state.notifications = state.notifications.map((n) => ({ ...n, unread: false })); save(); return json(200, { ok: true }); },
    'GET /api/referrals/inbox': () => (referralsEnabled() ? json(200, { referrals: state.referralsInbox }) : json(200, { referrals: [], paused: true })), // lib/features.js, as production answers
    'POST /api/referrals/claim': () => (referralsEnabled() ? json(200, { ok: true, claimed: 0 }) : json(410, REFERRALS_PAUSED)),
    'GET /api/referrals/list': () => (referralsEnabled() ? json(200, { byLink: state.referralsSent }) : json(200, { byLink: {}, paused: true })),
    'POST /api/referrals/assign': (q, b) => {
      if (!referralsEnabled()) return json(410, REFERRALS_PAUSED);
      const ref = state.referralsInbox.find((r) => r.id === b.referralId); const listing = state.listings.find((l) => l.id === b.listingId);
      if (!ref || !listing) return json(404, { error: 'Referral or listing not found.' });
      if (ref.assignedListingId) return json(400, { error: 'This referral is already assigned to a listing.' });
      const app = referredApplicationForAssign();
      app.apartment = { address: listing.address, description: `${listing.bedrooms} BR · $${Number(listing.monthly_rent).toLocaleString('en-CA')}/mo`, estimatedRent: listing.monthly_rent, rentToIncomeRatio: Math.round(listing.monthly_rent / (app.employment.annualIncome / 12) * 100) };
      const row = { id: `demo-app-ref-${state.seq}`, ...kvAppToRow(app), created_at: new Date().toISOString() }; delete row.owner_token; delete row.cover_letter;
      const linkId = `demo-link-ref-${state.seq++}`;
      (state.applicantsByListing[listing.id] = state.applicantsByListing[listing.id] || []).push({ linkId, state: APPLICATION_STATE.SUBMITTED, decisionStatus: DECISION_STATUS.NONE, decisionPriority: DECISION_PRIORITY.NORMAL, withdrawnAt: null, decisionNotes: '', decisionReasonCode: null, decisionChangedAt: null, addedVia: ADDED_VIA.REFERRAL, reviewedAt: null, reviewTracking: true, application: row, docVerifications: [], docArchived: [] });
      ref.assignedListingId = listing.id; ref.assignedAt = new Date().toISOString(); save();
      record('referral_accepted', { listingId: listing.id, linkId, payload: { fromName: ref.from?.name || null } });
      return json(200, { ok: true, listingId: listing.id });
    },
    'POST /api/referrals/create': (q, b) => {
      if (!referralsEnabled()) return json(410, REFERRALS_PAUSED);
      if (!applicant(b.linkId)) return json(404, { error: 'Applicant not found on this listing.' });
      const ref = { id: `demo-ref-${state.seq++}`, status: 'pending', to: { name: b.toName, email: String(b.toEmail || '').toLowerCase(), hasAccount: false }, createdAt: new Date().toISOString(), decidedAt: null, assigned: false };
      state.referralsSent[b.linkId] = ref; save();
      return json(200, { ok: true, referral: ref }); // no consent email in the sandbox
    },
    'GET /api/listings/applicants': (q) => json(200, { applicants: markDuplicates(live(q.listingId, state.applicantsByListing[q.listingId])) }),
    'POST /api/listings/invite': (q, b) => {
      const l = state.listings.find((x) => x.id === b.listingId); if (!l) return json(404, { error: 'Listing not found.' });
      if (!l.invite_token || b.regenerate) { l.invite_token = `demo${String(state.seq++).padStart(16, '0')}`; l.invite_url = `https://rentletter.ca/apply/${l.invite_token}`; save(); }
      return json(200, { url: l.invite_url, token: l.invite_token, shortCode: 'DEMO1', shortUrl: 'https://rentletter.ca/a/DEMO1', demo: true });
    },
    'POST /api/listings/status': (q, b) => {
      const l = state.listings.find((x) => x.id === b.listingId); if (!l) return json(404, { error: 'Listing not found.' });
      if (!LEGACY_LISTING_STATUSES.includes(b.status)) return json(400, { error: 'listingId and a status of active, rented or closed are required.' });
      const closedAt = isLegacyActive(b.status) ? null : new Date().toISOString();
      const wasRented = listingStanding(l).rented;
      const winnerId = isLegacyRented(b.status) ? (b.rentedLinkId || null) : null;
      // The applications move with the listing, as pages/api/listings/status.js moves them, and
      // every move is asserted before anything is written: a refused one answers 409 as the route
      // does. Rows from a sandbox saved before the state existed carry none and are left alone.
      const standing = (state.applicantsByListing[l.id] || []).filter((a) => isApplicationState(a.state));
      let moves;
      try { moves = isLegacyRented(b.status) ? rentedCascade(standing.map((a) => ({ id: a.linkId, state: a.state })), winnerId) : (wasRented ? reopenCascade(standing.map((a) => ({ id: a.linkId, state: a.state }))) : []); }
      catch (e) { if (isTransitionError(e)) return json(409, { error: 'That application cannot move there from where it stands.', code: 'illegal_transition', from: e.from, to: e.to }); throw e; }
      l.status = b.status; l.state = listingStateFromLegacy(b.status); l.closed_at = closedAt; l.rented_link_id = winnerId;
      for (const m of moves) { const a = standing.find((x) => x.linkId === m.id); if (a) a.state = m.to; }
      record('listing_updated', { listingId: l.id, payload: { status: b.status, listingName: l.name } });
      let notified = 0; const notReached = []; // the sandbox sends nothing: everyone told no is listed as not reached, reason preview
      if (isLegacyRented(b.status) && b.notify !== false) for (const a of state.applicantsByListing[l.id] || []) { if (a.linkId === b.rentedLinkId || !applicantStanding(a).active || !a.application?.email) continue; notified++; notReached.push({ name: a.application.full_name || 'Applicant', reason: 'preview' }); record('applicant_not_selected', { listingId: l.id, linkId: a.linkId, payload: { applicantName: a.application.full_name, listingName: l.name } });
        // The keep me in mind row, pending until they answer: it shows in Pipeline at once (lib/pipelineState.js).
        const src = state.people || (state.people = demoPeopleSource()); const now = new Date().toISOString();
        if (!src.consents.some((c) => c.application_id === a.application.id && c.listing_id === l.id)) { src.consents.push({ id: `demo-consent-${state.seq++}`, profile_id: state.profile.id, listing_id: l.id, application_id: a.application.id, email: a.application.email, status: 'pending', consented_at: null, created_at: now, expires_at: new Date(Date.now() + 60 * 86400000).toISOString(), invites: [] }); if (!src.applications.some((x) => x.id === a.application.id)) src.applications.push(a.application); src.junctions.push({ id: a.linkId, listing_id: l.id, application_id: a.application.id, confirmations: a.confirmations || {} }); }
      }
      save();
      return json(200, { ok: true, status: b.status, state: l.state, closedAt, rentedLinkId: l.rented_link_id, recipients: notified, notified, notReached, preview: true }); // no email in the sandbox
    },
    // Reconsider, as lib/realtorWrites.js reconsiderApplicant: the same guarded move, the same old
    // columns written beside it. The sandbox sends no email; the answer says so as a preview.
    'POST /api/applicants/reconsider': (q, b) => {
      const f = findLink(b.linkId); if (!f) return json(404, { error: 'Not found.' });
      const l = state.listings.find((x) => x.id === f.listingId);
      const undo = b.undo === true;
      if (!undo && !RECONSIDER_REASONS.includes(b.reason)) return json(400, { error: 'A reason is required.' });
      const from = applicationStateOf(f.a, l);
      const to = undo ? APPLICATION_STATE.NOT_SELECTED : APPLICATION_STATE.RECONSIDERED;
      const refused = () => json(409, { error: 'That application cannot move there from where it stands.', code: 'illegal_transition', from, to });
      if (from === to || (undo && from !== APPLICATION_STATE.RECONSIDERED)) return refused();
      if (!canTransition(from, to, { actorType: ACTOR_TYPE.REALTOR, listingState: listingStanding(l).state, reason: undo ? RECONSIDER_UNDONE : b.reason })) return refused();
      if (!undo) Object.assign(f.a, reconsideredLocalColumns());
      f.a.state = to; save();
      return json(200, { ok: true, linkId: b.linkId, state: to, ...(undo ? {} : { invite: { sent: false, reason: 'preview' } }) });
    },
    'POST /api/listings/add-applicant': (q, b) => json(404, { error: 'Sandbox: adding by application number needs a real submission. Try the invite link in the real product.' }),
    'GET /api/listings/report-pdf': (q) => realFetch(`/api/demo/report-pdf?listing=${encodeURIComponent(q.listingId)}&decisions=${encodeURIComponent(JSON.stringify(decisionsFor(q.listingId)))}`),
    'POST /api/listings/report-text': (q, b) => realFetch(`/api/demo/report-text?listing=${encodeURIComponent(b.listingId)}&decisions=${encodeURIComponent(JSON.stringify(decisionsFor(b.listingId)))}`),
    'POST /api/listings/send-report': (q, b) => { const l = state.listings.find((x) => x.id === b.listingId); if (!l?.landlord_email) return json(400, { error: 'This listing has no landlord email.' }); const sentAt = new Date().toISOString(); state.snapshots = state.snapshots || {}; state.snapshots[l.id] = { id: `demo-snap-${state.seq++}`, token: `DEMO-${l.id}`, sentAt, sentToName: l.landlord_name || null, openedCount: 0, answers: {} }; try { localStorage.removeItem(`rl_demo_report:${l.id}`); } catch (e) { /* ignore */ } (state.applicantsByListing[l.id] || []).forEach((a) => { if (!applicantStanding(a).withdrawn) a.lastSentAt = sentAt; }); record('report_sent', { listingId: l.id, payload: { landlordEmail: l.landlord_email, landlordName: l.landlord_name || null } }); return json(200, { ok: true, sentTo: l.landlord_email, preview: true, snapshot: state.snapshots[l.id], pageUrl: `https://rentletter.ca/r/DEMO-${l.id}` }); },
    'GET /api/applicants/doc-request-status': (q) => json(200, state.docRequests[q.linkId] || { status: null }),
    'POST /api/applicants/request-documents': (q, b) => {
      const a = applicant(b.linkId); if (!a) return json(404, { error: 'Applicant not found.' });
      const rec = { status: 'requested', url: `https://rentletter.ca/upload/demo${String(state.seq++).padStart(28, '0')}`, requestedAt: new Date().toISOString(), receivedAt: null, tenantEmail: a.application.email };
      state.docRequests[b.linkId] = rec; save();
      record('documents_requested', { listingId: findLink(b.linkId)?.listingId || null, linkId: b.linkId });
      return json(200, { ...rec, emailed: false, emailError: 'Sandbox: no email is sent, in the product this goes to the tenant. Share the link instead.' });
    },
    // The realtor upload, as in production: one call per file stages it, one finalize writes.
    'POST /api/applicants/analyze-file': async (q, b) => {
      await delay(900); // feels like the real read
      const f = findLink(b.linkId); if (!f) return json(404, { error: 'Applicant not found.' });
      const file = b.file || {}; const size = Math.floor((String(file.data || '').length * 3) / 4);
      if (size > 4 * 1024 * 1024) return json(413, { error: 'This file is too large, please use a version under 3MB.' });
      state.staging = state.staging || {}; const st = state.staging[b.linkId] || { items: [] };
      st.items.push({ index: b.index ?? st.items.length, filename: String(file.name || 'document'), size }); state.staging[b.linkId] = st; save();
      return json(200, { ok: true, filename: file.name || 'document', documentType: null, staged: st.items.length });
    },
    'POST /api/applicants/finalize-analysis': async (q, b) => {
      await delay(900);
      const f = findLink(b.linkId); if (!f) return json(404, { error: 'Applicant not found.' });
      const staged = (state.staging || {})[b.linkId]; if (!staged || !staged.items.length) return json(400, { error: 'Add at least one document.' });
      const name = f.a.application.full_name;
      const run = { ...SAMPLE_DOCINTEL, analyzedAt: new Date().toISOString(), source: 'realtor', documents: SAMPLE_DOCINTEL.documents.map((d) => ({ ...d, extracted: { ...d.extracted, applicantName: name, employer: f.a.application.employer } })), applicantName: name, documentNames: [name] };
      const next = withActiveReport({ active: f.a.docVerifications[0] || null, archived: f.a.docArchived }, run);
      f.a.docVerifications = [run]; f.a.docArchived = next.archived;
      const now = new Date().toISOString();
      const replaced = (f.a.storedDocuments || []).map((d) => (d.deletedAt ? d : { ...d, deletedAt: now, deletedBy: 'reanalyze' }));
      const held = staged.items.map((it, i) => ({ id: `demo-doc-${b.linkId}-${Date.now()}-${i}`, kind: run.documents[i]?.documentType || 'unknown', mime: /\.pdf$/i.test(it.filename) ? 'application/pdf' : 'image/jpeg', bytes: it.size || 240000, uploadedBy: 'realtor', uploadedAt: now, expiresAt: expiryFor(now), deletedAt: null, deletedBy: null, openedCount: 0, lastOpenedAt: null }));
      f.a.storedDocuments = [...replaced, ...held]; delete state.staging[b.linkId]; save();
      record('document_stored', { listingId: f.listingId, linkId: b.linkId, payload: { count: held.length, by: 'realtor' } });
      return json(200, { result: run, verifications: [run], saved: true, held: f.a.storedDocuments });
    },
    'POST /api/applicants/manage-analysis': (q, b) => {
      const a = applicant(b.linkId); if (!a) return json(404, { error: 'Applicant not found.' });
      const raw = { active: a.docVerifications[0] || null, archived: a.docArchived };
      const next = b.action === 'archive' ? withArchivedActive(raw, null) : b.action === 'delete' ? withoutActive(raw) : b.action === 'delete-archived' ? withoutArchived(raw, b.archivedId) : raw;
      const n = normalizeDocV(next); a.docVerifications = n.active ? [n.active] : []; a.docArchived = n.archived; save();
      return json(200, { docVerifications: a.docVerifications, docArchived: a.docArchived });
    },
    'POST /api/applicants/verify-confirm-pdf': (q, b) => realFetch(`/api/demo/verify-pdf?linkId=${encodeURIComponent(b.linkId)}&analyzed=${encodeURIComponent(applicant(b.linkId)?.docVerifications?.[0]?.analyzedAt || '')}`),
    'POST /api/applicants/verify-confirm-text': (q, b) => realFetch(`/api/demo/verify-text?linkId=${encodeURIComponent(b.linkId)}`),
    // Held documents: the sandbox has no bucket, so View returns a drawn sample sheet as a data URL.
    'POST /api/documents/open': (q, b) => {
      const hit = findDoc(b.documentId); if (!hit) return json(404, { error: 'That document is no longer held.' });
      hit.doc.openedCount = (hit.doc.openedCount || 0) + 1; hit.doc.lastOpenedAt = new Date().toISOString(); save();
      record('document_opened', { listingId: hit.listingId, linkId: hit.a.linkId, payload: { kind: hit.doc.kind } });
      return json(200, { url: sampleSheetUrl(hit.doc, hit.a.application?.full_name || 'Applicant'), mime: 'image/svg+xml', kind: hit.doc.kind });
    },
    'POST /api/documents/delete': (q, b) => {
      const hit = findLink(b.listingApplicantId); if (!hit) return json(404, { error: 'Applicant not found.' });
      const now = new Date().toISOString(); let n = 0;
      for (const d of hit.a.storedDocuments || []) { if (!d.deletedAt) { d.deletedAt = now; d.deletedBy = 'You'; n++; } }
      save();
      if (n) record('document_deleted', { listingId: hit.listingId, linkId: hit.a.linkId, payload: { count: n } });
      return json(200, { ok: true, deleted: n, deletedAt: now, deletedBy: 'You' });
    },
    // The screening checklist: the realtor's confirmations live on the sandbox junction row.
    // The previous landlord's six questions: the sandbox records the ask; no email leaves.
    // Rentletter checks are not part of the sandbox: it answers as the product does before
    // db/036-verification.sql has run, so no credit line, request button or notice shows.
    'GET /api/verification/credits': () => json(200, { ready: false, balance: 0, granted: 0, used: 0, pilotEndsAt: null }),
    'GET /api/verification/notices': () => json(200, { items: [] }),
    'POST /api/verification/request': () => json(503, { error: 'Not available yet.', code: 'migration_missing' }),
    'POST /api/verification/ask-consent': () => json(503, { error: 'Not available yet.', code: 'migration_missing' }),
    'POST /api/references/request': (q, b) => {
      const hit = findLink(b.linkId); if (!hit) return json(404, { error: 'Applicant not found.' });
      const email = String(hit.a.application?.prev_landlord_contact || '').match(/[^\s@·,;|]+@[^\s@·,;|]+\.[^\s@·,;|]+/);
      if (!email) return json(400, { error: 'No email on file for the previous landlord.' });
      state.referenceResponses = state.referenceResponses || {};
      const cur = state.referenceResponses[b.linkId];
      if (cur && cur.status === 'pending' && Date.now() - new Date(cur.sentAt).getTime() < 5 * 86400000) return json(409, { error: 'Already asked.', response: cur });
      const resp = { id: `demo-refq-${state.seq++}`, status: 'pending', sentTo: email[0], sentAt: new Date().toISOString(), answeredAt: null, answers: null };
      state.referenceResponses[b.linkId] = resp; save();
      record('reference_requested', { listingId: hit.listingId, linkId: b.linkId, payload: { applicantName: hit.a.application?.full_name || null } });
      return json(200, { ok: true, response: resp, emailed: false });
    },
    'POST /api/applicants/confirm': (q, b) => {
      const hit = findLink(b.linkId); if (!hit) return json(404, { error: 'Applicant not found.' });
      if (!['id', 'employer', 'landlord', 'reference'].includes(b.key) || typeof b.on !== 'boolean') return json(400, { error: 'linkId, a known key and on are required.' });
      const next = { ...(hit.a.confirmations || {}) };
      if (b.on) next[b.key] = { at: new Date().toISOString(), by: 'You' }; else delete next[b.key];
      hit.a.confirmations = next; save();
      record('applicant_confirmed', { listingId: hit.listingId, linkId: b.linkId, payload: { key: b.key, on: b.on, applicantName: hit.a.application?.full_name || null } });
      return json(200, { ok: true, confirmations: next });
    },
  };
  const realFetch = (url) => fetch(url); // demo-only server routes (fixture-built, no user data)
  const decisionsFor = (listingId) => Object.fromEntries((state.applicantsByListing[listingId] || []).map((a) => [a.linkId, { status: oldColumnsOf(a).decision, withdrawnAt: oldColumnsOf(a).withdrawnOn, state: a.state || null }]));

  // ── The sandbox Circle: the same answers as pages/api/circle (lib/circle.js), from the store ──
  // Sample realtors only (lib/demoFixture.js demoCircle). Nothing is sent to anyone: no request,
  // no mail, no brokerage record, no timeline line outside this browser tab.
  const circleState = () => { if (!state.circle) state.circle = demoCircle(); return state.circle; };
  const circleCard = (r) => ({ name: r.name, brokerage: r.brokerage, initials: r.initials });
  const circleRoute = (b) => {
    const c = circleState(); const who = (id) => c.realtors.find((r) => r.id === id); const conn = (id) => c.connections.find((x) => x.id === id);
    const standing = (x) => (!x ? 'none' : x.status === 'blocked' ? 'hidden' : x.status === 'accepted' ? 'connected' : x.status === 'pending' ? (x.mine ? 'sent' : 'incoming') : x.status === 'declined' && x.mine ? 'sent' : 'none');
    const done = (body) => { save(); return json(200, body); };
    switch (b.action) {
      case 'load': {
        const rows = [...c.connections].sort((x, y) => String(y.at).localeCompare(String(x.at)));
        const list = (keep, shape) => rows.filter(keep).map((x) => ({ x, r: who(x.with) })).filter(({ r }) => r).map(shape);
        return json(200, {
          available: true, sample: true,
          me: { name: state.profile.full_name || null, brokerage: state.profile.brokerage || null, findable: c.me.findable !== false, doesRentals: c.me.doesRentals === true ? true : c.me.doesRentals === false ? false : null, serviceAreas: [...(c.me.serviceAreas || [])] },
          requests: list((x) => x.status === 'pending' && !x.mine, ({ x, r }) => ({ connectionId: x.id, ...circleCard(r), askedAt: x.at })),
          sent: list((x) => (x.status === 'pending' || x.status === 'declined') && x.mine, ({ x, r }) => ({ connectionId: x.id, ...circleCard(r) })),
          connections: list((x) => x.status === 'accepted', ({ x, r }) => ({ connectionId: x.id, ...circleCard(r), doesRentals: r.doesRentals, serviceAreas: [...(r.serviceAreas || [])], since: x.at, record: r.record || null, history: { sent: 0, received: 0, closed: 0 } })),
          blocked: list((x) => x.status === 'blocked', ({ x, r }) => ({ connectionId: x.id, ...circleCard(r) })),
          invite: c.invite, brokerage: c.brokerage,
        });
      }
      case 'count': return json(200, { available: true, pending: c.connections.filter((x) => x.status === 'pending' && !x.mine).length });
      case 'search': {
        const words = String(b.q || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (words.length < 2) return json(200, { available: true, results: [], tooShort: true });
        const results = c.realtors.filter((r) => r.findable !== false && (r.name.toLowerCase().includes(words) || String(r.brokerage || '').toLowerCase().includes(words)))
          .map((r) => { const x = c.connections.find((k) => k.with === r.id); return { id: r.id, ...circleCard(r), state: standing(x), connectionId: x && standing(x) !== 'none' ? x.id : null }; })
          .filter((r) => r.state !== 'hidden').sort((x, y) => x.name.localeCompare(y.name)).slice(0, 20);
        return json(200, { available: true, results });
      }
      case 'request': {
        const r = who(b.profileId); if (!r || r.findable === false) return json(404, { error: 'That realtor could not be found.' });
        let x = c.connections.find((k) => k.with === r.id);
        if (x && x.status === 'accepted') return json(200, { ok: true, state: 'connected', connectionId: x.id });
        if (x && x.status === 'pending' && !x.mine) { x.status = 'accepted'; x.at = new Date().toISOString(); return done({ ok: true, state: 'connected', connectionId: x.id }); }
        if (x && (x.status === 'pending' || x.status === 'declined')) return json(200, { ok: true, state: 'sent', connectionId: x.id });
        if (x) Object.assign(x, { status: 'pending', mine: true, at: new Date().toISOString() });
        else { x = { id: `demo-conn-${c.seq++}`, with: r.id, status: 'pending', mine: true, at: new Date().toISOString() }; c.connections.push(x); }
        return done({ ok: true, state: 'sent', connectionId: x.id });
      }
      case 'accept': case 'decline': {
        const x = conn(b.id); if (!x || x.mine) return json(404, { error: 'That request could not be found.' });
        if (x.status !== 'pending') return json(409, { error: 'That request is no longer waiting.' });
        x.status = b.action === 'accept' ? 'accepted' : 'declined'; x.at = new Date().toISOString();
        return done(b.action === 'accept' ? { ok: true, state: 'connected', connectionId: x.id } : { ok: true });
      }
      case 'remove': { const x = conn(b.id); if (!x) return json(404, { error: 'That request could not be found.' }); if (x.status !== 'declined') x.status = 'removed'; return done({ ok: true }); }
      case 'block': { const x = conn(b.id); if (!x) return json(404, { error: 'That request could not be found.' }); x.status = 'blocked'; return done({ ok: true }); }
      case 'unblock': { const x = conn(b.id); if (!x || x.status !== 'blocked') return json(404, { error: 'That request could not be found.' }); x.status = 'removed'; return done({ ok: true }); }
      case 'settings': {
        const out = { ok: true };
        if (typeof b.findable === 'boolean') { c.me.findable = b.findable; out.findable = b.findable; }
        if (b.doesRentals === true || b.doesRentals === false || b.doesRentals === null) { c.me.doesRentals = b.doesRentals; out.doesRentals = b.doesRentals; }
        if (Array.isArray(b.serviceAreas) || typeof b.serviceAreas === 'string') { c.me.serviceAreas = [...new Set((Array.isArray(b.serviceAreas) ? b.serviceAreas : String(b.serviceAreas).split(',')).map((a) => String(a || '').replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean))].slice(0, 8); out.serviceAreas = c.me.serviceAreas; }
        return done(out);
      }
      default: return json(400, { error: 'Unknown action.' });
    }
  };
  // The brokerage form in the sandbox: kept on the store, and no broker of record is emailed.
  const circleBrokerageRoute = (b) => {
    const c = circleState(); const t = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
    if (b.action === 'resend') return c.brokerage ? json(200, { ok: true, emailed: false, sample: true, brokerage: c.brokerage }) : json(409, { error: 'There is nothing to send again.' });
    if (b.action !== 'save') return json(400, { error: 'Unknown action.' });
    const v = { legalName: t(b.legalName, 120), address: t(b.address, 200), phone: t(b.phone, 30), brokerName: t(b.brokerName, 100), brokerEmail: t(b.brokerEmail, 160).toLowerCase(), hstNumber: t(b.hstNumber, 20) };
    if (v.legalName.length < 2) return json(400, { error: 'Add the brokerage’s legal name.' });
    if (v.address.length < 5) return json(400, { error: 'Add the brokerage’s address.' });
    if (v.brokerName.length < 2) return json(400, { error: 'Add the broker of record’s name.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.brokerEmail)) return json(400, { error: 'Add the broker of record’s email.' });
    c.brokerage = { id: 'demo-brokerage', ...v, standing: 'sent', sentAt: new Date().toISOString() };
    save();
    return json(200, { ok: true, emailed: false, sample: true, brokerage: c.brokerage });
  };
  routes['POST /api/circle'] = (q, b) => circleRoute(b || {});
  routes['POST /api/circle/brokerage'] = (q, b) => circleBrokerageRoute(b || {});

  async function demoFetch(url, init = {}) {
    const u = new URL(url, 'http://demo.local');
    const key = `${(init.method || 'GET').toUpperCase()} ${u.pathname}`;
    if (typeof window !== 'undefined') (window.__rlDemoCalls = window.__rlDemoCalls || []).push(key); // the sandbox's call log, for checks
    const handler = routes[key];
    if (!handler) return json(404, { error: `Sandbox: ${key} is not available in the demo.` });
    const query = Object.fromEntries(u.searchParams.entries());
    let body = {}; try { body = init.body ? JSON.parse(init.body) : {}; } catch (e) { body = {}; }
    try { return await handler(query, body); } catch (e) { return json(500, { error: e?.message || 'Sandbox error.' }); }
  }

  // ── fake Supabase: exactly the query shapes the dashboard uses, resolved against the store ──
  function supabase() {
    const builder = (table) => {
      const st = { op: null, patch: null, filters: [], wantSelect: false };
      const run = () => {
        if (table === 'listing_applicants') {
          const id = st.filters.find((f) => f.col === 'id')?.val; const f = findLink(id);
          if (!f) return { data: null, error: { message: 'Row not found' } };
          if (st.op === 'update') {
            const p = st.patch || {};
            // A table shaped write, turned into the dashboard's shape and applied with the state in step.
            const local = {}; const c = oldColumnsOf(p);
            if ('decision_status' in p) local.decisionStatus = c.decision;
            if ('decision_reason_code' in p) local.decisionReasonCode = p.decision_reason_code;
            if ('decision_notes' in p) local.decisionNotes = p.decision_notes;
            if ('decision_priority' in p) local.decisionPriority = c.priority;
            if ('withdrawn_at' in p) local.withdrawnAt = c.withdrawnOn;
            Object.assign(f.a, withLocalDecision(f.a, local, 'decision_changed_at' in p ? p.decision_changed_at : f.a.decisionChangedAt));
            if ('reviewed_at' in p) f.a.reviewedAt = p.reviewed_at;
            save(); return { data: null, error: null };
          }
        }
        if (table === 'listings') {
          if (st.op === 'insert') { const row = { id: `demo-listing-${state.seq++}`, created_at: new Date().toISOString(), invite_token: null, invite_url: null, ...st.patch }; state.listings.unshift(row); save(); return { data: row, error: null }; }
          const id = st.filters.find((f) => f.col === 'id')?.val; const l = state.listings.find((x) => x.id === id);
          if (!l) return { data: null, error: { message: 'Listing not found' } };
          if (st.op === 'update') { Object.assign(l, st.patch); save(); return { data: { ...l }, error: null }; }
          if (st.op === 'delete') { state.listings = state.listings.filter((x) => x.id !== id); delete state.applicantsByListing[id]; save(); return { data: null, error: null }; }
        }
        return { data: null, error: { message: `Sandbox: ${st.op} on ${table} is not available.` } };
      };
      const api = {
        update(p) { st.op = 'update'; st.patch = p; return api; }, insert(p) { st.op = 'insert'; st.patch = p; return api; }, delete() { st.op = 'delete'; return api; },
        select() { st.wantSelect = true; return api; }, eq(col, val) { st.filters.push({ col, val }); return api; },
        single() { return Promise.resolve(run()); }, maybeSingle() { return Promise.resolve(run()); },
        then(res, rej) { return Promise.resolve(run()).then(res, rej); },
      };
      return api;
    };
    return { from: builder, auth: { signOut: async () => { resetState(); return { error: null }; } } };
  }

  const adapter = {
    kind: 'demo', fetch: demoFetch, supabase, paths: DEMO_PATHS,
    routes, tables: { listings: true, listing_applicants: true },
    getState: () => ({ ...state, listings: state.listings.map(withSnapshot), applicantsByListing: liveByListing() }), subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    reset: () => { resetState(); state = freshState(); save(); },
  };
  assertAdapterCoverage(adapter); // throws at construction if any dashboard route/table is unhandled
  void DASHBOARD_ROUTES; void DASHBOARD_TABLES;
  return adapter;
}
