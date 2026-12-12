// lib/verification/notices.js  What the bell's Next list says about a Rentletter check: one item
// for each check of the realtor's that finished in the last 30 days (done, could not complete, or
// the tenant withdrew), until the realtor opens or dismisses it. The items have the shape of the
// action list's own (lib/actions.js): the bell counts them with the rest, and a dismissal holds
// by key and signature as it does for any item. noticeItems is pure; checkNotices takes the
// service role client (SERVER ONLY).
//
// The dashboard's own load (lib/dashboardSignals.js) is not touched: the bell asks for these
// itself, once, so the dashboard's query count stays what it was.
import { verificationAbsent } from './store.js';

const DAY = 86400000;
export const NOTICE_DAYS = 30;
const TITLE = { done: 'Rentletter check done', could_not_complete: 'Rentletter check could not complete', withdrawn: 'The tenant withdrew consent' };
const REASON = { done: 'Rentletter check done', could_not_complete: 'Check could not complete, credit returned', withdrawn: 'Withdrew consent, credit returned' };

// rows: [{ id, status, finished_at, listing_id, link_id, applicantName, listingName }]
export function noticeItems(rows, now = Date.now()) {
  return (rows || []).filter((c) => TITLE[c.status] && c.finished_at && now - new Date(c.finished_at).getTime() <= NOTICE_DAYS * DAY && c.listing_id)
    .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))
    .map((c) => ({
      key: `rentletter_check:${c.id}`, kind: 'rentletter_check', listingId: c.listing_id, linkId: c.link_id || null,
      title: TITLE[c.status], detail: `${c.applicantName || 'An applicant'} · ${c.listingName || 'a listing'}`,
      verb: 'Open', panel: 'checklist', since: c.finished_at, signature: `${c.status}:${c.finished_at}`, urgency: 0,
      name: c.applicantName || 'An applicant', listingName: c.listingName || 'a listing', reason: REASON[c.status],
    }));
}

export async function checkNotices(admin, profileId, now = Date.now()) {
  if (!admin || !profileId) return [];
  const since = new Date(now - NOTICE_DAYS * DAY).toISOString();
  const { data, error } = await admin.from('verification_checks').select('id, status, finished_at, listing_id, link_id, application_id').eq('profile_id', profileId).in('status', ['done', 'could_not_complete', 'withdrawn']).gte('finished_at', since);
  if (error) { if (verificationAbsent(error)) return []; throw error; }
  const rows = data || [];
  if (!rows.length) return [];
  const ids = (key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))];
  const [apps, listings] = await Promise.all([
    admin.from('applications').select('id, full_name').in('id', ids('application_id')),
    ids('listing_id').length ? admin.from('listings').select('id, name, address').in('id', ids('listing_id')).eq('profile_id', profileId) : Promise.resolve({ data: [] }),
  ]);
  const A = new Map((apps.data || []).map((a) => [String(a.id), a.full_name]));
  const L = new Map((listings.data || []).map((l) => [String(l.id), l.name || l.address]));
  return noticeItems(rows.map((r) => ({ ...r, applicantName: A.get(String(r.application_id)) || null, listingName: L.get(String(r.listing_id)) || null })), now);
}
