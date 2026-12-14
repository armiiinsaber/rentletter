// lib/onboarding/sample.js  SERVER ONLY. The sample listing of a realtor account
// (lib/onboarding/sampleData.js holds what is in it):
//   ensureSample   a new account's first dashboard load: the account's row is claimed in one
//                  guarded write (sample_state null to seeded), so two loads at once seed once,
//                  and an account from before db/039 (sample_state none) is never seeded
//   addSample      the founder office adds one for a specific realtor who has none
//   removeSample   the realtor removes it: the files, the listing with its applicants and their
//                  checks, the applications. The account then reads removed, and it never comes
//                  back on its own
// Everything is written with the service role. A sample row carries is_sample, which the database
// never lets change (db/039-pilot-onboarding.sql): it cannot hold a real application, be given a
// Rentletter check, or be counted by a metrics reader. No sample applicant has an email address.
import { randomUUID } from 'node:crypto';
import { logServerError } from '../serverLog.js';
import { newApplicationNumber, applicationYear } from '../applicationIds.js';
import { checkCreditReport } from '../documentCheck/check.js';
import { recordCheck } from '../documentCheck/store.js';
import { DOCUMENTS_BUCKET } from '../documentStore.js';
import { onboardingAbsent } from './store.js';
import { sampleListing, sampleApplicants } from './sampleData.js';
import * as FILES from './sampleFiles.js';

const DAY = 86400000;
// A sample file is not a tenant's: it stays as long as the sample does.
const SAMPLE_KEEP_DAYS = 3650;

async function claim(admin, profileId, from) {
  let q = admin.from('profiles').update({ sample_state: 'seeded' }).eq('id', profileId);
  q = from === null ? q.is('sample_state', null) : q.in('sample_state', from);
  const { data, error } = await q.select('id');
  if (error) { if (onboardingAbsent(error)) return false; throw error; }
  return Array.isArray(data) ? data.length === 1 : !!data;
}

async function write(admin, profile, now) {
  const listingIn = await admin.from('listings').insert(sampleListing(profile, now)).select('*').maybeSingle();
  if (listingIn.error) throw listingIn.error;
  const listing = listingIn.data;
  const year = applicationYear(profile.province, new Date(now));
  const people = sampleApplicants(profile, { now, numbers: [0, 1, 2].map(() => newApplicationNumber(year)) });
  for (const p of people) {
    const app = await admin.from('applications').insert(p.application).select('id, full_name, prev_address').maybeSingle();
    if (app.error) throw app.error;
    const link = await admin.from('listing_applicants').insert({ ...p.link, listing_id: listing.id, application_id: app.data.id }).select('id').maybeSingle();
    if (link.error) throw link.error;
    for (const f of p.files) {
      const bytes = await FILES[f.maker](f.input);
      const id = randomUUID();
      const path = `${profile.id}/${link.data.id}/${id}.pdf`;
      const up = await admin.storage.from(DOCUMENTS_BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false });
      if (up.error) throw up.error;
      const uploadedAt = p.link.docs_submitted_at;
      const row = { id, listing_applicant_id: link.data.id, profile_id: profile.id, storage_path: path, kind: f.kind, mime: 'application/pdf', bytes: bytes.length, uploaded_by: 'tenant', uploaded_at: uploadedAt, expires_at: new Date(now + SAMPLE_KEEP_DAYS * DAY).toISOString() };
      const doc = await admin.from('applicant_documents').insert(row);
      if (doc.error) throw doc.error;
      // The edit check, run for real on the sample credit report and stored as any other answer.
      if (f.kind === 'credit report') {
        const read = p.report.documents.find((d) => d.documentType === 'credit report');
        const ex = (read && read.extracted) || {};
        const check = await checkCreditReport({ bytes, mime: 'application/pdf', applicant: { name: app.data.full_name, address: app.data.prev_address }, read: { name: ex.applicantName || null, reportDate: ex.reportDate || null, addressMatches: true }, now: new Date(now) });
        await recordCheck(admin, { profileId: profile.id, applicationId: app.data.id, linkId: link.data.id, documentId: id, check, at: new Date(now) });
      }
    }
  }
  return listing;
}

// Everything of a realtor's sample that is in the database or the bucket, gone. Safe to call
// when part of it, or none of it, is there.
async function clear(admin, profileId) {
  const listings = await admin.from('listings').select('id').eq('profile_id', profileId).eq('is_sample', true);
  if (listings.error) { if (onboardingAbsent(listings.error)) return { absent: true }; throw listings.error; }
  const listingIds = (listings.data || []).map((l) => l.id);
  if (!listingIds.length) return { removed: 0 };
  const links = await admin.from('listing_applicants').select('id, application_id').in('listing_id', listingIds);
  if (links.error) throw links.error;
  const linkIds = (links.data || []).map((k) => k.id);
  if (linkIds.length) {
    const docs = await admin.from('applicant_documents').select('storage_path').in('listing_applicant_id', linkIds);
    const paths = (docs.data || []).map((d) => d.storage_path).filter(Boolean);
    if (paths.length) { try { await admin.storage.from(DOCUMENTS_BUCKET).remove(paths); } catch (e) { logServerError('[sample] files', e, { profileId }); } }
  }
  const gone = await admin.from('listings').delete().in('id', listingIds).eq('profile_id', profileId).eq('is_sample', true);
  if (gone.error) throw gone.error;
  const appIds = [...new Set((links.data || []).map((k) => k.application_id))];
  if (appIds.length) { const apps = await admin.from('applications').delete().in('id', appIds).eq('is_sample', true); if (apps.error) throw apps.error; }
  return { removed: listingIds.length };
}

async function seed(admin, profile, from, now) {
  if (!admin || !profile || !profile.id) return null;
  if (!(await claim(admin, profile.id, from))) return null;
  try { return await write(admin, profile, now); }
  catch (e) {
    // Half a sample is no sample: take back what was written and let the next load try again.
    logServerError('[sample] seed', e, { profileId: profile.id });
    try { await clear(admin, profile.id); } catch (e2) { logServerError('[sample] seed, taking it back', e2, { profileId: profile.id }); }
    try { await admin.from('profiles').update({ sample_state: from === null ? null : 'none' }).eq('id', profile.id).eq('sample_state', 'seeded'); } catch (e3) { /* the next load reads seeded with no listing, and shows none */ }
    return null;
  }
}

// -> the sample listing row when this call made it, else null. Never throws.
export async function ensureSample(admin, profile, now = Date.now()) {
  try { if (!profile || profile.sample_state !== null) return null; return await seed(admin, profile, null, now); }
  catch (e) { logServerError('[sample] ensure', e, { profileId: profile && profile.id }); return null; }
}

// The founder office: a sample for one realtor who has none (never offered, or removed).
export async function addSample(admin, profileId, now = Date.now()) {
  const { data: profile, error } = await admin.from('profiles').select('*').eq('id', profileId).maybeSingle();
  if (error) throw error;
  if (!profile) return { status: 404, body: { error: 'No such realtor.' } };
  if (!Object.prototype.hasOwnProperty.call(profile, 'sample_state')) return { status: 503, body: { error: 'Not available yet.', code: 'migration_missing' } };
  if (profile.sample_state === 'seeded') return { status: 409, body: { error: 'This realtor already has the sample listing.' } };
  const listing = await seed(admin, profile, profile.sample_state === null ? null : ['none', 'removed'], now);
  if (!listing) return { status: 500, body: { error: 'The sample could not be added. Try again.' } };
  return { status: 200, body: { ok: true } };
}

// The realtor's own Remove sample listing, after its confirm step.
export async function removeSample(admin, userId) {
  const r = await clear(admin, userId);
  if (r.absent) return { status: 503, body: { error: 'Not available yet.', code: 'migration_missing' } };
  const { error } = await admin.from('profiles').update({ sample_state: 'removed' }).eq('id', userId);
  if (error && !onboardingAbsent(error)) throw error;
  return { status: 200, body: { ok: true, removed: r.removed || 0 } };
}
