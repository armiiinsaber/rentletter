// The real realtor pages (pages/dashboard.js, pages/listing/[id].js, pages/profile.js and their
// API routes) served by Next in this process over the fake stack (tests/helpers/fakeStack.mjs) and
// the route fixture (tests/routes/fixture.mjs): signed in as its realtor, nothing on the network.
// The Supabase, Resend and Anthropic modules resolve to tests/helpers/fakeModules through Node's
// module hooks, which also cover the require() calls Next makes at run time. Each database or key
// value call waits LATENCY_MS, so a page's sequential reads cost what they would in production.
//   node tests/helpers/fakeNextServer.mjs <port> [dev|prod] [latencyMs]
// GET /__fake/pipeline?people=1|2 sets how many people the Pipeline holds (below).
// GET /__fake/docreq?link=J4&credit=1 mints (or returns) the tenant's document request for that
// applicant and answers { token }; credit=1 marks the listing as asking for a credit report.
// GET /__fake/documents?link=J6 answers the live held rows for that applicant; GET
// /__fake/events?type=document_rejected answers the matching events. The credit walk
// (tests/routes/creditWebkit.test.mjs) reads these. One held credit report (D9) sits on the other
// realtor's applicant J9 from the start, so the open route's ownership check can be walked.
// GET /__fake/held?link=J1 holds three PDFs and a PNG for that applicant (the document zoom walk, below).
// FAKE_PROFILE=lapsed signs in a realtor whose trial ended two days ago (the BILLING_OFF walk,
// tests/routes/billingOffWebkit.test.mjs); unset, the fixture's founding realtor.
// GET /__fake/kpi?seed=1 gives the founder office something to count (the office walk,
// tests/routes/officeWebkit.test.mjs, and the wrapped text walks): realtors at a brokerage's own
// address with listings, applications and confirmed tenants this month and last, and fourteen
// months of public.kpi_daily rows; history=0 takes the kpi_daily table away again (the office
// before db/013 has run). The office is opened with ADMIN_PASSWORD from the environment.
// GET /__fake/kpi?partner=1 (after seed=1) names the Lead Realtor Partner and the realtors who
// signed up from the partner's invite link (db/017-realtor-invites.sql). GET /__fake/kpi?long=1
// adds three realtors with names at the long end (the office's realtors table, measured).
// GET /__fake/trent (the Trent walk, tests/routes/trentWebkit.test.mjs): reply=<JSON { text, calls:
// [{ name, input }] }> scripts what the model answers Trent with from then on (replies=<JSON array
// of the same> are answered first, one each, in order: the two halves of one request; reply=0: nothing
// scripted, fail=1: the provider fails, forget=1: what was asked so far is forgotten, and the count
// of turns in the realtor's minute with it); the answer
// always carries what Trent's route asked the model so far. The walk opens its founder office
// session through the office's own sign in, with ADMIN_PASSWORD from the environment.
// GET /__fake/checks?on=1 says db/037-document-checks.sql has run (on=0: not yet), and answers the
// edit checks as the database holds them (the edit check walks, tests/helpers/editCheckWalk.mjs).
// GET /__fake/state?assistant=1 says db/033-trent-assistant-name.sql has run (assistant=0: not yet).
// GET /__fake/state?names=1 says db/038-name-parts.sql has run (names=0: not yet, so a party's first
// and last name are stored in the full name alone).
// GET /__fake/state?letters=1 says db/034-trent-name-letters.sql has run too (letters=0: not yet,
// so the database refuses a name with an accent as db/033's check does).
// Trent's hosted ears and voice (pages/api/trent/transcribe.js, pages/api/trent/speak.js) are
// answered in this process by tests/helpers/fakeVoice.mjs, never by Google. GET /__fake/trent also
// takes heard=<words> (what the next recording is heard as; heard=0: silence), hear=<status> and
// say=<status> (what Google answers with), and its answer carries voice: what was asked of the
// two services so far (sizes and settings, never a sound).
// It builds into, or serves from, .next-fake-<port> (NEXT_DIST_DIR, next.config.js); prod needs
// `NEXT_DIST_DIR=.next-fake-<port> FAKE_STACK_BUILD=1 next build` first. Prints "ready" when up.
// First of all: the test environment (tests/test.env, every value fake), no .env file readable, no
// request to a real service, and a real Supabase host refused (tests/helpers/testEnv.mjs). Before
// Next is loaded, so Next never reads .env.local.
import './testEnv.mjs';
import { registerHooks, createRequire } from 'node:module';
import http from 'node:http';
import { installFakeVoice } from './fakeVoice.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FAKES = {
  '@supabase/ssr': new URL('./fakeModules/ssr.mjs', import.meta.url).href,
  '@supabase/supabase-js': new URL('./fakeModules/supabaseJs.mjs', import.meta.url).href,
  resend: new URL('./fakeModules/resend.mjs', import.meta.url).href,
  '@anthropic-ai/sdk': new URL('./fakeModules/anthropic.mjs', import.meta.url).href,
};
registerHooks({ resolve(spec, ctx, next) { return FAKES[spec] ? { url: FAKES[spec], format: 'module', shortCircuit: true } : next(spec, ctx); } });

const port = Number(process.argv[2] || 3150);
const mode = process.argv[3] || 'dev';
globalThis.__rlFakeLatencyMs = Number(process.argv[4] || 3);
const { installFakeStack, ABOUT_FA, ABOUT_FA_EN } = await import('./fakeStack.mjs');
const { tables, USER, OTHER } = await import('../routes/fixture.mjs');
// The real tables have every column; the fixture leaves out one the listing page passes on, which
// the database would send as null (Next refuses undefined in props).
const lapsed = process.env.FAKE_PROFILE === 'lapsed';
const t = tables(lapsed ? { plan: 'trial', profileOver: { trial_ends_at: new Date(Date.now() - 2 * 86400000).toISOString() } } : {});
for (const a of t.applications || []) if (!('rent_to_income_ratio' in a)) a.rent_to_income_ratio = null;
// FAKE_LONG=1: the same rows with the longest values a screen meets in practice (the wrapped text
// walks, tests/helpers/typesetWalk.mjs): long names, a long brokerage, long addresses, long
// employers and emails, the widest short code (WWWWWWW, seeded below), a reference request still
// open, a Pipeline person asked and not yet answered, and one sent a renewal. Invented people.
const long = process.env.FAKE_LONG === '1';
// Names at the long end of real ones (26 to 33 characters; three words, and one of four that wraps
// two and two), emails of 30 to 37, the brokerage as Ontario requires it (", Brokerage").
const LONG_NAMES = { A1: 'Oluwaseun Adebayo Fitzgerald', A2: 'Anastasia Konstantinopoulou', A3: 'Bartholomew Nakamura Whitfield', A4: 'Guadalupe Thanabalasingham', A5: 'Oluwaseun Adebayo Fitzgerald', A6: 'María Fernanda González Rodríguez' };
const LONG_EMAILS = { A1: 'oluwaseun.fitzgerald@outlook.com', A2: 'anastasia.konstantinopoulou@gmail.com', A3: 'bartholomew.whitfield@outlook.com', A4: 'guadalupe.thanabalasingham@gmail.com', A5: 'o.fitzgerald@northwindclinic.ca', A6: 'mariafernanda.gonzalez@gmail.com' };
if (long) {
  Object.assign(t.profiles[0], { full_name: 'Alexandria Konstantinopoulou', brokerage: 'Harbourfront Residential Realty Inc., Brokerage', phone: '416 555 0199' });
  // Invite a realtor (db/017): two realtors who joined through this realtor's invite link, with names at the long end (emails inside the 30 to 37 characters above: the office list holds one line of that).
  t.profiles.push(
    { id: 'invited-realtor-1', email: 'mf.gonzalez@harbourfrontrealty.ca', full_name: 'María Fernanda González Rodríguez', plan: 'founding', province: 'ON', created_at: '2026-06-03T15:00:00Z', signup_source: null, invite_code: null, invited_by: USER.id },
    { id: 'invited-realtor-2', email: 'b.whitfield@harbourfrontrealty.ca', full_name: 'Bartholomew Nakamura Whitfield', plan: 'founding', province: 'ON', created_at: '2026-04-21T15:00:00Z', signup_source: null, invite_code: null, invited_by: USER.id },
  );
  const L = Object.fromEntries(t.listings.map((l) => [l.id, l]));
  Object.assign(L.L1, { name: '2150 Lake Shore Boulevard West, Penthouse 4512', address: '2150 Lake Shore Boulevard West, Penthouse 4512, Toronto', landlord_name: 'Bartholomew Castellanos Whitfield', landlord_email: 'b.castellanos.whitfield@outlook.com' });
  Object.assign(L.L2, { name: '1 Bloor Street East, Unit 3407', address: '1 Bloor Street East, Unit 3407, Toronto' });
  for (const a of t.applications) {
    const name = LONG_NAMES[a.id]; if (!name) continue;
    Object.assign(a, { full_name: name, email: LONG_EMAILS[a.id], employer: 'Northwind Pediatric Rehabilitation Clinic Inc.', job_title: 'Senior Clinical Operations Coordinator', prev_landlord_name: 'Harbourfront Residential Holdings Ltd.', prev_address: '4100 Yonge Street, Unit 1907, North York' });
  }
  const j1 = t.listing_applicants.find((j) => j.id === 'J1');
  j1.doc_verifications.active.documents[0].extracted = { ...j1.doc_verifications.active.documents[0].extracted, applicantName: LONG_NAMES.A1, employer: 'Northwind Pediatric Rehabilitation Clinic Inc.' };
  j1.doc_verifications.active.comparisons[0].found = 'Northwind Pediatric Rehabilitation Clinic Inc.';
  t.reference_responses.push({ id: 'RR2', listing_applicant_id: 'J2', profile_id: USER.id, token: 'p'.repeat(32), status: 'pending', answers: null, sent_to: 'leasing@harbourfrontholdings.ca', sent_at: new Date(Date.now() - 86400000).toISOString(), expires_at: new Date(Date.now() + 6 * 86400000).toISOString(), answered_at: null, created_at: new Date(Date.now() - 86400000).toISOString() });
  t.pipeline_consents.push(
    { id: 'PC3', profile_id: USER.id, listing_id: 'L1', application_id: 'A3', email: 'bartholomew.whitfield@outlook.com', token: 'keeplongpending00000000000000001', status: 'pending', created_at: new Date(Date.now() - 2 * 86400000).toISOString(), expires_at: new Date(Date.now() + 28 * 86400000).toISOString(), invites: [] },
    { id: 'PC4', profile_id: USER.id, listing_id: 'L1', application_id: 'A4', email: 'guadalupe.thanabalasingham@gmail.com', token: 'keeplongconsented000000000000001', renew_token: 'keeplongrenew0000000000000000001', status: 'consented', consented_at: new Date(Date.now() - 50 * 86400000).toISOString(), expires_at: new Date(Date.now() + 5 * 86400000).toISOString(), invites: [] },
  );
}
// The other realtor's held credit report: owned by OTHER through L9 and J9 (tests/routes/fixture.mjs).
t.applicant_documents = [...(t.applicant_documents || []), { id: 'D9', listing_applicant_id: 'J9', profile_id: 'realtor-2', storage_path: 'realtor-2/J9/d9.pdf', kind: 'credit report', mime: 'application/pdf', bytes: 1200, uploaded_by: 'tenant', uploaded_at: new Date(Date.now() - 86400000).toISOString(), expires_at: new Date(Date.now() + 13 * 86400000).toISOString(), deleted_at: null, deleted_by: null, opened_count: 0, last_opened_at: null }];
// The tenant's own profile and vault (db/tenant-profiles.sql, db/018-profile-vault.sql): empty
// until a walk asks for a tenant (GET /__fake/tenant below).
for (const name of ['tenant_profiles', 'tenant_profile_documents', 'tenant_profile_checks', 'profile_access_log', 'profile_shares', 'profile_share_invites', 'tenant_profile_shareable']) if (!t[name]) t[name] = [];
// The full tenant profile (db/022-full-tenant-profile.sql): the view the share reader uses holds
// the same rows as the table (GET /__fake/tenant?personal=1 fills them, below).
t.tenant_profile_personal = t.tenant_profiles;
// About me in another language (db/026-about-me-translation.sql): the view the share reader
// uses for the English version holds the same rows too (GET /__fake/tenant?personal=fa, below).
t.tenant_profile_about_english = t.tenant_profiles;
// The realtor circle and the brokerage record (db/021-realtor-circle.sql): empty until a walk
// asks for a circle (GET /__fake/circle below).
for (const name of ['circle_connections', 'brokerages', 'brokerage_members']) if (!t[name]) t[name] = [];
// FAKE_AUTH=1 (the account walks): Supabase Auth stands behind the cookie client
// (tests/helpers/fakeAuth.mjs), so nobody is signed in until a walk signs in. The fixture's
// two realtors are users with a password; GET /__fake/auth (below) reads and moves the auth state.
const REALTOR_PASSWORD = 'harbour-view-2026';
const stack = installFakeStack({ tables: t, user: USER, ...(process.env.FAKE_AUTH === '1' ? { auth: { users: [{ id: USER.id, email: USER.email, password: REALTOR_PASSWORD }, { id: OTHER.id, email: OTHER.email, password: REALTOR_PASSWORD }] } } : {}) });
await stack.db.storage.from('applicant-documents').upload('realtor-2/J9/d9.pdf', Buffer.from('%PDF-1.4 other realtor credit report'), { contentType: 'application/pdf' });
const { mintRequest, kvSetJson } = await import('../../lib/docRequest.js');
const { newOwnerToken } = await import('../../lib/applicationIds.js');
globalThis.__rlFakeStackFor = stack;
// TEST ONLY. db/036-verification.sql (consent, credits and Rentletter checks): until a walk says it
// has run (GET /__fake/verification?on=1, below) its five tables are not there, so the
// application's own paths for a file that has not run are the ones walked. The rules the file
// holds in the database with triggers and functions are tests/helpers/fakeVerification.mjs.
const { verificationRules, verificationTables } = await import('./fakeVerification.mjs');
stack.db.rules.push(verificationRules());
// TEST ONLY. The listing photos (db/028-listing-details-photos.sql): the fake bucket hands out a
// link this server answers itself (GET /__fake/photo/<path>, below), so a browser in a walk can
// draw what was stored. Nothing here exists in the real application.
{
  const realFrom = stack.db.storage.from;
  stack.db.storage.from = (bucket) => { const b = realFrom(bucket); return bucket === 'listing-photos' ? { ...b, upload: (...args) => (globalThis.__rlFakePhotoFail ? Promise.resolve({ data: null, error: { message: 'the fake bucket refused the upload' } }) : b.upload(...args)), getPublicUrl: (path) => ({ data: { publicUrl: `/__fake/photo/${path}` } }) } : b; };
}
// TEST ONLY. db/030-listing-feedback.sql: until a walk says it has run (GET /__fake/state?feedback=1,
// below) the database answers as one from before the file. A read that names one of its columns
// is refused as Postgres refuses it (42703) and a write that carries one as PostgREST does
// (PGRST204), so the application's own paths for a file that has not run are the ones walked.
const FEEDBACK_COLUMNS = { listings: ['dens', 'available_now', 'description', 'parking_details', 'square_feet'], applications: ['prepay_months'] };
globalThis.__rlFakeFeedback = false;
// TEST ONLY. db/031-tenant-accounts.sql, the same way: until a walk says it has run (GET
// /__fake/state?accounts=1) tenant_profiles has no auth_user_id, draft or sessions_valid_after, so there are no
// accounts and tenants keep the emailed link.
const ACCOUNT_COLUMNS = { tenant_profiles: ['auth_user_id', 'draft', 'sessions_valid_after'] };
globalThis.__rlFakeAccounts = false;
// TEST ONLY. db/032-listing-location.sql, the same way: until a walk says it has run (GET
// /__fake/state?location=1) listings has no city, province, postal code, point or place id, so a
// picked address stores its street line alone and no map is drawn.
const LOCATION_COLUMNS = { listings: ['city', 'province', 'postal_code', 'latitude', 'longitude', 'place_id'] };
globalThis.__rlFakeLocation = false;
// TEST ONLY. db/033-trent-assistant-name.sql, the same way: until a walk says it has run (GET
// /__fake/state?assistant=1) profiles has no assistant_name, so a name typed on the profile page
// is skipped by the route and the helper's name is Trent.
const ASSISTANT_COLUMNS = { profiles: ['assistant_name'] };
globalThis.__rlFakeAssistant = false;
// TEST ONLY. db/038-name-parts.sql, the same way: until a walk says it has run (GET
// /__fake/state?names=1) application_parties has no first_name or last_name, so a co applicant's
// and a guarantor's two parts are written into the full name alone (lib/partyStore.js).
const NAME_COLUMNS = { application_parties: ['first_name', 'last_name'] };
globalThis.__rlFakeNames = false;
// TEST ONLY. What the model answers Trent with (GET /__fake/trent, below): a call that carries
// Trent's tools is answered from the script and never by the document fake; every other call is
// left to the fake as before. Nothing here exists in the real application.
const trentAsked = [];
const trentScript = { reply: null, fail: false, first: [] };
// TEST ONLY. Google's speech services, answered here (tests/helpers/fakeVoice.mjs).
const voice = installFakeVoice();
// TEST ONLY. db/034-trent-name-letters.sql: until a walk says it has run (GET
// /__fake/state?letters=1) the database refuses a name that is not plain letters, numbers, spaces
// and apostrophes, as db/033's check does (Postgres 23514).
globalThis.__rlFakeLetters = false;
stack.anthropic.answer = (body) => {
  if (!Array.isArray(body.tools) || !body.tools.some((x) => x.name === 'highlight')) return undefined;
  const last = body.messages[body.messages.length - 1].content[0].text;
  trentAsked.push({ model: body.model, max_tokens: body.max_tokens, tools: body.tools.map((x) => x.name), system: body.system, turns: body.messages.length - 1, screen: JSON.parse((last.match(/<screen>\n([\s\S]*?)\n<\/screen>/) || [])[1] || 'null'), said: (last.match(/<said>\n([\s\S]*?)\n<\/said>/) || [])[1] || '', carried: /^<note>\n/.test(last) });
  if (trentScript.fail) throw Object.assign(new Error('socket hang up'), { name: 'APIConnectionError' });
  const r = trentScript.first.shift() || trentScript.reply || { text: 'Nothing is scripted for this walk.', calls: [] };
  return { stop_reason: (r.calls || []).length ? 'tool_use' : 'end_turn', content: [...(r.text ? [{ type: 'text', text: r.text }] : []), ...(r.calls || []).map((c, i) => ({ type: 'tool_use', id: `fake-tool-${i}`, name: c.name, input: c.input }))] };
};
stack.db.failWhen = (q) => {
  if (!globalThis.__rlFakeLetters && q.table === 'profiles' && q.op === 'update' && q.payload && typeof q.payload.assistant_name === 'string' && !/^[A-Za-z0-9 ']{1,24}$/.test(q.payload.assistant_name)) {
    return { code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_assistant_name_check"' };
  }
  const cols = [...(globalThis.__rlFakeFeedback ? [] : FEEDBACK_COLUMNS[q.table] || []), ...(globalThis.__rlFakeAccounts ? [] : ACCOUNT_COLUMNS[q.table] || []), ...(globalThis.__rlFakeLocation ? [] : LOCATION_COLUMNS[q.table] || []), ...(globalThis.__rlFakeAssistant ? [] : ASSISTANT_COLUMNS[q.table] || []), ...(globalThis.__rlFakeNames ? [] : NAME_COLUMNS[q.table] || [])];
  if (!cols.length) return null;
  if (q.op === 'select') {
    const named = String(q.select).replace(/\w+:\w+\([^)]*\)/g, '').split(',').map((c) => c.trim()).find((c) => cols.includes(c));
    return named ? { code: '42703', message: `column ${q.table}.${named} does not exist` } : null;
  }
  if ((q.op === 'update' || q.op === 'insert' || q.op === 'upsert') && q.payload) {
    const bad = Object.keys(Array.isArray(q.payload) ? q.payload[0] || {} : q.payload).find((c) => cols.includes(c));
    return bad ? { code: 'PGRST204', message: `Could not find the '${bad}' column of '${q.table}' in the schema cache` } : null;
  }
  return null;
};
// TEST ONLY. db/039-pilot-onboarding.sql (pilot links, the sample listing, the tour and the
// screening answer): until a walk says it has run (GET /__fake/pilot?on=1, below) its two tables
// and its columns are not there, so the application's own paths for a file that has not run are
// the ones walked. What the file holds in the database is tests/helpers/fakePilot.mjs.
const { installPilot } = await import('./fakePilot.mjs');
const pilot = installPilot(stack);
// TEST ONLY. db/040-prescreen.sql (the tenant's Yes or No to the listing's own terms): until a
// walk says it has run (GET /__fake/prescreen?on=1, below) the column is not there, so an
// application is still made and nothing of the answers is kept.
const { installPrescreen } = await import('./fakePrescreen.mjs');
const prescreenColumn = installPrescreen(stack);
// A picture for a seeded photo: a PNG of one colour with a lighter band, w by h (a browser draws a
// PNG whatever the path says). Seeded photos skip the upload route; a walk that proves the upload
// sends its own file through the page.
const { deflateSync, crc32 } = await import('node:zlib');
const fakePicture = (w, h, [r, g, b]) => {
  const row = Buffer.alloc(1 + w * 3); const rows = [];
  for (let y = 0; y < h; y++) { const band = y > h * 0.62 ? 40 : 0; for (let x = 0; x < w; x++) { const k = 1 + x * 3; const tint = Math.round(30 * (x / w)); row[k] = Math.min(255, r + band + tint); row[k + 1] = Math.min(255, g + band + tint); row[k + 2] = Math.min(255, b + band + tint); } row[0] = 0; rows.push(Buffer.from(row)); }
  const chunk = (kind, data) => { const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
};
const FAKE_COLOURS = [[92, 110, 128], [150, 122, 96], [84, 120, 104], [128, 100, 120], [170, 150, 110], [70, 92, 120], [120, 130, 96], [142, 104, 92], [96, 96, 110], [160, 128, 128], [88, 124, 132], [134, 118, 84], [110, 96, 132], [150, 140, 120], [80, 104, 96]];
// The founder office lists the auth users beside the profiles (lib/adminData.js listAuthUsers).
if (!stack.auth) stack.db.auth.admin = { listUsers: async () => ({ data: { users: t.profiles.map((p) => ({ id: p.id, email: p.email || null, created_at: p.created_at || null, last_sign_in_at: null, banned_until: null })) }, error: null }) };
// The widest short code on the long listing's invite, the way pages/api/listings/invite.js writes
// it (short:{code} holds the token; the record carries the code, kept on every reuse).
if (long) {
  const { INVITE_TOKEN } = await import('../routes/fixture.mjs');
  const H = { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`, 'Content-Type': 'application/json' };
  const p = t.profiles[0]; const l1 = t.listings.find((l) => l.id === 'L1');
  await fetch(`${process.env.KV_REST_API_URL}/set/short:WWWWWWW`, { method: 'POST', headers: H, body: JSON.stringify(INVITE_TOKEN) });
  await fetch(`${process.env.KV_REST_API_URL}/set/linvite:${INVITE_TOKEN}`, { method: 'POST', headers: H, body: JSON.stringify({ realtorEmail: USER.email, profileId: USER.id, realtorName: p.full_name, realtorBrokerage: p.brokerage, realtorPhone: p.phone, province: 'ON', listingId: 'L1', listingName: l1.name, unit: { address: l1.address, monthlyRent: String(l1.monthly_rent), bedrooms: l1.bedrooms, allowsPets: l1.allows_pets, allowsSmoking: l1.allows_smoking, parkingIncluded: l1.parking_included }, createdAt: new Date().toISOString(), submissionCount: 0, shortCode: 'WWWWWWW' }) });
}
process.env.NEXT_DIST_DIR = `.next-fake-${port}`;
if (mode === 'prod') process.env.NODE_ENV = 'production'; // one React build, the production one
const require = createRequire(ROOT);
const next = require('next');
const app = next({ dev: mode !== 'prod', dir: ROOT, hostname: 'localhost', port });
const handle = app.getRequestHandler();
await app.prepare();
// For a walk: how many people the Pipeline holds. GET /__fake/pipeline?people=2 adds a second
// consent beside the fixture's one: Applicant B2B2, asked on L2, who has applied to L1 (Applied on
// that row). people=0 empties it (the dashboard with nobody in the Pipeline). people=1 puts it back.
const oneConsent = [...(t.pipeline_consents || [])];
const secondConsent = { id: 'PC2', profile_id: USER.id, listing_id: 'L2', application_id: 'A2', email: 'aB2B2@example.com', status: 'consented', consented_at: new Date(Date.now() - 4 * 86400000).toISOString(), expires_at: new Date(Date.now() + 56 * 86400000).toISOString(), invites: [] };
// The CRM's tables as the database holds them (GET /__fake/office below): db/crm.sql and, when
// asked, db/027 run in PGlite, then every row read back the way PostgREST sends it (timestamps as
// ISO strings, dates as YYYY-MM-DD, JSON as JSON). Invented realtor leads.
async function officeTables(after) {
  const { readFileSync } = await import('node:fs');
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;');
  const sql = (rel) => db.exec(`BEGIN;\n${readFileSync(`${ROOT}${rel}`, 'utf8')}\nCOMMIT;`);
  await sql('db/crm.sql');
  const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const brk = (await db.query("INSERT INTO public.crm_brokerages (name, name_key) VALUES ('Harbourfront Residential Realty', 'harbourfront residential realty') RETURNING id")).rows[0].id;
  await db.query("INSERT INTO public.crm_leads (name, brokerage_id, email, source, stage, follow_up_at, updated_at) VALUES ('Shervin', $1, 'shervin@harbourfrontrealty.ca', 'referral', 'contacted', $2, now() - interval '3 days'), ('Pouya', NULL, NULL, 'referral', 'client', NULL, now() - interval '9 days'), ('Ardalan', NULL, NULL, 'referral', 'demo_done', NULL, now() - interval '6 days')", [brk, day(2)]);
  await db.query("INSERT INTO public.crm_notes (lead_id, body) SELECT id, 'Asked about the property managers they know.' FROM public.crm_leads WHERE name = 'Pouya'");
  if (after) await sql('db/027-office-updates-and-prospects.sql');
  const names = ['crm_brokerages', 'crm_leads', 'crm_notes', ...(after ? ['crm_pinned_notes', 'office_updates'] : [])];
  const out = {};
  for (const name of names) {
    const cols = (await db.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1", [name])).rows;
    const dates = new Set(cols.filter((c) => c.data_type === 'date').map((c) => c.column_name));
    out[name] = (await db.query(`SELECT * FROM public.${name}`)).rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? (dates.has(k) ? v.toISOString().slice(0, 10) : v.toISOString()) : v])));
  }
  await db.close();
  return out;
}
// TEST ONLY. The server's clock, moved to a moment a walk names (the evening walk,
// tests/routes/eveningWebkit.test.mjs): GET /__fake/clock?at=2026-12-12T23:30:00Z makes new Date()
// and Date.now() in this process read that moment plus the time since, as tests/helpers/clockAt.mjs
// does for a unit test; GET /__fake/clock?at=now puts the real clock back. Answers { now }.
const RealDate = globalThis.Date;
function serverClock(at) {
  if (!at || at === 'now') { globalThis.Date = RealDate; return; }
  const offset = new RealDate(at).getTime() - RealDate.now();
  if (!Number.isFinite(offset)) throw new Error(`/__fake/clock: ${at} is not a date`);
  class At extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + offset); else super(...a); }
    static now() { return RealDate.now() + offset; }
    static [Symbol.hasInstance](v) { return Object.prototype.toString.call(v) === '[object Date]'; }
  }
  globalThis.Date = At;
}
http.createServer(async (req, res) => {
  if (req.url.startsWith('/__fake/clock')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    try { serverClock(q.get('at')); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ now: new Date().toISOString(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone })); }
    catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: String(e.message) })); }
    return;
  }
  // TEST ONLY, with FAKE_AUTH=1. A production build marks the tenant's session cookie Secure, and
  // WebKit keeps no Secure cookie from http://localhost, which is where a walk runs: the flag is
  // taken off here, on the way out, and nowhere else (tests/routes/tenantAccounts.test.mjs holds
  // that production sets it).
  if (stack.auth) { const set = res.setHeader.bind(res); res.setHeader = (name, value) => set(name, String(name).toLowerCase() === 'set-cookie' ? (Array.isArray(value) ? value : [value]).map((v) => String(v).replace(/; Secure/i, '')) : value); }
  if (req.url.startsWith('/__fake/docreq')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const link = String(q.get('link') || ''); const j = (t.listing_applicants || []).find((x) => x.id === link); const a = j && (t.applications || []).find((x) => x.id === j.application_id); const l = j && (t.listings || []).find((x) => x.id === j.listing_id);
    if (!j || !a || !l) { res.statusCode = 404; res.end('{}'); return; }
    const minted = await mintRequest({ listingId: l.id, linkId: j.id, applicationId: a.id, tenantName: a.full_name, listingName: l.name, address: l.address, realtorName: 'Sarah Chen', brokerage: 'Demo Realty', askCreditReport: q.get('credit') === '1' }, { renew: q.get('renew') === '1' });
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ token: minted.token })); return;
  }
  // The parties walk (tests/routes/partiesWebkit.test.mjs): GET /__fake/app?link=J4 writes the KV
  // app:{RL} record for that applicant with a fresh owner token and answers { applicationNumber,
  // ownerToken }; GET /__fake/mail?to=x answers what the fake mailer sent to x; GET
  // /__fake/parties?app=A4 answers that application's party rows without their tokens.
  if (req.url.startsWith('/__fake/app')) {
    const link = String(new URL(req.url, 'http://localhost').searchParams.get('link') || '');
    const j = (t.listing_applicants || []).find((x) => x.id === link); const a = j && (t.applications || []).find((x) => x.id === j.application_id);
    if (!a) { res.statusCode = 404; res.end('{}'); return; }
    const ownerToken = newOwnerToken();
    a.owner_token = ownerToken;
    await kvSetJson(`app:${a.application_number}`, { applicationNumber: a.application_number, ownerToken, email: a.email, tenant: { fullName: a.full_name, phone: a.phone || '' }, employment: { annualIncome: a.annual_income }, createdAt: new Date().toISOString() }, 31536000);
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ applicationNumber: a.application_number, ownerToken, email: a.email })); return;
  }
  // The Fit walk (tests/routes/fitWebkit.test.mjs): GET /__fake/history?link=J2&clear=1 clears that
  // applicant's rental history on the fixture row, so a stated income is all Fit has to read.
  // The document checks walk (tests/routes/integrityWebkit.test.mjs): GET /__fake/integrity?link=J1
  // holds one pay stub for that applicant (a stored object, so View document opens it) and puts one
  // check docs finding on their active report (lib/documentIntegrity.js), the way a finalize writes it.
  if (req.url.startsWith('/__fake/integrity')) {
    const link = String(new URL(req.url, 'http://localhost').searchParams.get('link') || '');
    const j = (t.listing_applicants || []).find((x) => x.id === link);
    if (!j) { res.statusCode = 404; res.end('{}'); return; }
    const id = `DI-${link}`;
    if (!(t.applicant_documents || []).some((d) => d.id === id)) {
      const path = `${USER.id}/${link}/${id}.pdf`;
      await stack.db.storage.from('applicant-documents').upload(path, Buffer.from('%PDF-1.4 a held pay stub for the document checks walk'), { contentType: 'application/pdf' });
      const now = new Date();
      t.applicant_documents.push({ id, listing_applicant_id: link, profile_id: USER.id, storage_path: path, kind: 'pay stub', mime: 'application/pdf', bytes: 2048, uploaded_by: 'tenant', uploaded_at: now.toISOString(), expires_at: new Date(now.getTime() + 14 * 86400000).toISOString(), deleted_at: null, deleted_by: null, opened_count: 0, last_opened_at: null, content_hash: 'walk' });
      const dv = j.doc_verifications && j.doc_verifications.active ? j.doc_verifications : { active: { analyzedAt: now.toISOString(), nameMatch: 'match', documents: [], comparisons: [] }, archived: [] };
      j.doc_verifications = { ...dv, active: { ...dv.active, integrity: [{ type: 'pay_arithmetic', documentId: id, sentence: 'The net pay on the September 18 stub does not equal gross less deductions ($312 apart).', at: now.toISOString() }] } };
    }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ documentId: id })); return;
  }
  // The document zoom walk (tests/routes/docZoomWebkit.test.mjs): GET /__fake/held?link=J1 holds four
  // documents for that applicant, an employment letter (a PDF), a pay stub (a PNG), a bank letter in
  // Persian and a reference letter in Chinese (PDFs whose fonts are not in the file), as stored
  // objects so View opens each through the open route, and answers each one's storage path. The
  // walk answers the signed links with the bytes it made (the fake bucket signs links to
  // signed.example, which no browser reaches).
  if (req.url.startsWith('/__fake/held')) {
    const link = String(new URL(req.url, 'http://localhost').searchParams.get('link') || '');
    const j = (t.listing_applicants || []).find((x) => x.id === link);
    if (!j) { res.statusCode = 404; res.end('{}'); return; }
    const held = [['letter', 'employment letter', 'application/pdf', 'pdf'], ['stub', 'pay stub', 'image/png', 'png'], ['fa', 'bank letter', 'application/pdf', 'pdf'], ['zh', 'reference letter', 'application/pdf', 'pdf']].map(([key, kind, mime, ext]) => ({ key, kind, mime, id: `DH-${key}-${link}`, path: `${USER.id}/${link}/DH-${key}-${link}.${ext}` }));
    for (const h of held) {
      if ((t.applicant_documents || []).some((d) => d.id === h.id)) continue;
      await stack.db.storage.from('applicant-documents').upload(h.path, Buffer.from(`held ${h.kind} for the document zoom walk`), { contentType: h.mime });
      const now = new Date();
      t.applicant_documents.push({ id: h.id, listing_applicant_id: link, profile_id: USER.id, storage_path: h.path, kind: h.kind, mime: h.mime, bytes: 4096, uploaded_by: 'tenant', uploaded_at: now.toISOString(), expires_at: new Date(now.getTime() + 14 * 86400000).toISOString(), deleted_at: null, deleted_by: null, opened_count: 0, last_opened_at: null, content_hash: 'walk' });
    }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(Object.fromEntries(held.map((h) => [h.key, { id: h.id, path: h.path, kind: h.kind }])))); return;
  }
  // The form data walk (tests/routes/mlsWebkit.test.mjs): GET /__fake/seed-parties?link=J1 puts a
  // submitted co applicant and a submitted guarantor on that applicant's application, the rows the
  // party form writes (lib/parties.js), with an income on each so the walk can prove none shows.
  // &co=NAME names the co applicant (the typeset walk's long name on the checklist line), and
  // &status=invited leaves their form not in yet, as it is right after the tenant invites them.
  if (req.url.startsWith('/__fake/seed-parties')) {
    const link = String(new URL(req.url, 'http://localhost').searchParams.get('link') || '');
    const j = (t.listing_applicants || []).find((x) => x.id === link);
    if (!j) { res.statusCode = 404; res.end('{}'); return; }
    t.application_parties = (t.application_parties || []).filter((p) => p.application_id !== j.application_id);
    const now = new Date().toISOString();
    t.application_parties.push(
      { id: `P-co-${link}`, application_id: j.application_id, role: 'co_applicant', status: new URL(req.url, 'http://localhost').searchParams.get('status') === 'invited' ? 'invited' : 'submitted', full_name: String(new URL(req.url, 'http://localhost').searchParams.get('co') || 'Jordan Lee'), email: 'jordan@example.com', phone: '416 555 0142', address: null, employer: 'Northwind Sample Clinic Inc.', job_title: 'Analyst', annual_income: 64000, invited_at: now, submitted_at: now, consented_at: now, doc_verifications: null },
      { id: `P-g-${link}`, application_id: j.application_id, role: 'guarantor', status: 'submitted', full_name: 'Pat Guarantor', email: 'pat@example.com', phone: '416 555 0199', address: '14 Sample Cres, Toronto', employer: 'Northwind Sample Clinic Inc.', job_title: 'Clinic Coordinator', annual_income: 85000, invited_at: now, submitted_at: now, consented_at: now, doc_verifications: null },
    );
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, applicationId: j.application_id })); return;
  }
  // The Circle screen (pages/circle.js, components/dashboard/CircleView.js): GET /__fake/circle?seed=1
  // gives the signed in realtor a circle with the long values: one request waiting for them, one
  // realtor connected (with a confirmed brokerage record, rentals and areas), one request they
  // sent, and two realtors a search finds, one of whom turned findable off. seed=5 gives a fuller
  // circle instead: one request waiting and five realtors connected (one with a confirmed record),
  // nothing sent. brokerage=sent adds
  // the realtor's own record, waiting for its broker of record. seed=0 takes it all away again.
  // GET /__fake/circle?rows=1 answers the connection rows; ?brokerage-link=1 mints a fresh
  // confirmation link for the realtor's own record and answers { token }.
  if (req.url.startsWith('/__fake/circle')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const ids = ['circle-r1', 'circle-r2', 'circle-r3', 'circle-r4', 'circle-r5', 'circle-r6', 'circle-r7'];
    const clear = () => {
      t.profiles = t.profiles.filter((p) => !ids.includes(p.id)); stack.db.tables.profiles = t.profiles;
      t.circle_connections.length = 0; t.brokerages.length = 0; t.brokerage_members.length = 0;
    };
    if (q.get('seed') === '0') clear();
    if (q.get('seed') === '1' || q.get('seed') === '5') {
      clear();
      const full = q.get('seed') === '5';
      const day = 86400000; const at = (n) => new Date(Date.now() - n * day).toISOString();
      const realtor = (id, full_name, brokerage, over = {}) => ({ id, email: `${id}@example.com`, full_name, brokerage, phone: '416 555 0177', plan: 'founding', province: 'ON', created_at: at(200), signup_source: 'direct', invite_code: null, invited_by: null, circle_findable: null, does_rentals: null, service_areas: null, ...over });
      t.profiles.push(
        realtor('circle-r1', 'Bartholomew Nakamura Whitfield', 'Harbourfront Residential Realty Inc., Brokerage'),
        realtor('circle-r2', 'Anastasia Konstantinopoulou', 'Lakeshore and Humber Valley Realty Ltd., Brokerage', { does_rentals: true, service_areas: ['Etobicoke', 'Mississauga', 'Liberty Village'] }),
        realtor('circle-r3', 'Guadalupe Thanabalasingham', 'Northwind Residential Realty Inc., Brokerage'),
        realtor('circle-r4', 'Oluwaseun Adebayo Fitzgerald', 'Harbourfront Residential Realty Inc., Brokerage'),
        realtor('circle-r5', 'Guadalupe Hidden', 'Northwind Residential Realty Inc., Brokerage', { circle_findable: false }),
      );
      if (full) {
        t.profiles.push(
          realtor('circle-r6', 'María Fernanda González Rodríguez', 'Lakeshore and Humber Valley Realty Ltd., Brokerage', { does_rentals: true, service_areas: ['Leslieville', 'Riverside'] }),
          realtor('circle-r7', 'Konstantinos Papadopoulos', 'Harbourfront Residential Realty Inc., Brokerage', { does_rentals: false }),
        );
        t.circle_connections.push(
          { id: 'cc-1', requester_id: 'circle-r1', addressee_id: USER.id, status: 'pending', blocked_by: null, created_at: at(1), answered_at: null },
          { id: 'cc-2', requester_id: USER.id, addressee_id: 'circle-r2', status: 'accepted', blocked_by: null, created_at: at(40), answered_at: at(38) },
          { id: 'cc-3', requester_id: 'circle-r3', addressee_id: USER.id, status: 'accepted', blocked_by: null, created_at: at(30), answered_at: at(29) },
          { id: 'cc-4', requester_id: USER.id, addressee_id: 'circle-r4', status: 'accepted', blocked_by: null, created_at: at(20), answered_at: at(19) },
          { id: 'cc-6', requester_id: USER.id, addressee_id: 'circle-r6', status: 'accepted', blocked_by: null, created_at: at(12), answered_at: at(11) },
          { id: 'cc-7', requester_id: 'circle-r7', addressee_id: USER.id, status: 'accepted', blocked_by: null, created_at: at(6), answered_at: at(5) },
        );
      } else {
        t.circle_connections.push(
          { id: 'cc-1', requester_id: 'circle-r1', addressee_id: USER.id, status: 'pending', blocked_by: null, created_at: at(1), answered_at: null },
          { id: 'cc-2', requester_id: USER.id, addressee_id: 'circle-r2', status: 'accepted', blocked_by: null, created_at: at(40), answered_at: at(38) },
          { id: 'cc-4', requester_id: USER.id, addressee_id: 'circle-r4', status: 'pending', blocked_by: null, created_at: at(3), answered_at: null },
        );
      }
      t.brokerages.push({ id: 'bk-2', legal_name: 'Lakeshore and Humber Valley Realty Ltd., Brokerage', address: '3080 Lake Shore Boulevard West, Suite 410, Etobicoke', phone: '416 555 0188', broker_of_record_name: 'Maximiliano Castellanos Ruiz', broker_of_record_email: 'broker@lakeshorehumber.ca', hst_number: null, status: 'confirmed', confirm_token_hash: null, confirm_sent_at: at(60), confirm_expires_at: at(46), broker_confirmed_at: at(58), confirmed_at: at(57), created_by: 'circle-r2', created_at: at(60), updated_at: at(57) });
      t.brokerage_members.push({ id: 'bm-2', brokerage_id: 'bk-2', profile_id: 'circle-r2', status: 'active', joined_at: at(60), left_at: null });
      if (q.get('brokerage') === 'sent') {
        const me = t.profiles.find((p) => p.id === USER.id);
        t.brokerages.push({ id: 'bk-1', legal_name: me.brokerage || 'Demo Realty', address: '2150 Lake Shore Boulevard West, Suite 1200, Toronto', phone: '416 555 0199', broker_of_record_name: 'Bartholomew Castellanos Whitfield', broker_of_record_email: 'broker@harbourfrontrealty.ca', hst_number: null, status: 'unconfirmed', confirm_token_hash: null, confirm_sent_at: at(1), confirm_expires_at: new Date(Date.now() + 13 * day).toISOString(), broker_confirmed_at: null, confirmed_at: null, created_by: USER.id, created_at: at(1), updated_at: at(1) });
        t.brokerage_members.push({ id: 'bm-1', brokerage_id: 'bk-1', profile_id: USER.id, status: 'active', joined_at: at(1), left_at: null });
      }
    }
    if (q.get('brokerage-link') === '1') {
      const { createHash, randomBytes } = await import('node:crypto');
      const b = t.brokerages.find((x) => x.created_by === USER.id && x.status === 'unconfirmed');
      if (!b) { res.statusCode = 404; res.end('{}'); return; }
      const token = randomBytes(32).toString('base64url');
      b.confirm_token_hash = createHash('sha256').update(token).digest('hex'); b.confirm_expires_at = new Date(Date.now() + 14 * 86400000).toISOString(); b.broker_confirmed_at = null;
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ token })); return;
    }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, rows: t.circle_connections.map((r) => ({ id: r.id, requester_id: r.requester_id, addressee_id: r.addressee_id, status: r.status })), brokerages: t.brokerages.map((b) => ({ id: b.id, status: b.status, confirmed: !!b.broker_confirmed_at })) })); return;
  }
  if (req.url.startsWith('/__fake/history')) {
    const q = new URL(req.url, 'http://localhost').searchParams; const link = String(q.get('link') || '');
    const j = (t.listing_applicants || []).find((x) => x.id === link); const a = j && (t.applications || []).find((x) => x.id === j.application_id);
    if (!a) { res.statusCode = 404; res.end('{}'); return; }
    if (q.get('clear') === '1') { a.prev_landlord_name = null; a.prev_landlord_contact = null; a.prev_address = null; a.years_at_previous = null; }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ id: a.id, prev_landlord_name: a.prev_landlord_name, years_at_previous: a.years_at_previous })); return;
  }
  if (req.url.startsWith('/__fake/mail')) {
    const q = new URL(req.url, 'http://localhost').searchParams; const to = String(q.get('to') || '').toLowerCase();
    // html=1 adds each message's HTML (the email template audit renders it at phone widths).
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(stack.resend.sent.filter((m) => !to || String(m.to).toLowerCase() === to).map((m) => ({ to: m.to, subject: m.subject, text: m.text, ...(q.get('html') === '1' ? { html: m.html } : {}) })))); return;
  }
  // TEST ONLY, with FAKE_AUTH=1 (tests/helpers/fakeAuth.mjs). GET /__fake/auth answers the auth
  // state: each user (id, email, whether confirmed, whether tenant only), the founder slots given
  // and to whom, and how many Supabase sessions are open.
  //   ?confirm=<email>   the click on Supabase's own confirmation link (a realtor's sign up)
  //   ?leak=<password>   this auth server now refuses that password as leaked
  //   ?token=<email>     opens a Supabase session for that user and answers its access token, the
  //                      value of the session cookie: what a person holds who signs in to the auth
  //                      server directly, with the public key and no page of ours
  //   POST ?signup=1     { email, password, data }: the realtor's browser sign up, as the auth
  //                      server takes it from pages/signup.js
  //   ?clock=<seconds>   moves the KV clock forward (a link's expiry)
  //   ?limits=clear      forgets every rate limit count
  if (req.url.startsWith('/__fake/auth')) {
    const q = new URL(req.url, 'http://localhost').searchParams; const a = stack.auth;
    res.setHeader('content-type', 'application/json');
    if (!a) { res.end(JSON.stringify({ error: 'start the server with FAKE_AUTH=1' })); return; }
    if (q.get('confirm')) a.confirm(q.get('confirm'));
    if (q.get('leak')) a.leaked.add(q.get('leak'));
    if (q.get('clock')) stack.kv.clock.advance(Number(q.get('clock')));
    // limits=clear forgets every rate limit count, so one walk can sign up more people than an hour allows.
    if (q.get('limits') === 'clear') for (const k of Object.keys(stack.kv.values)) if (k.startsWith('trl:')) delete stack.kv.values[k];
    let token = null; let signedUp = null;
    if (q.get('token')) { const u = a.byEmail(q.get('token')); token = u ? a.open(u).access_token : null; }
    if (q.get('signup') === '1' && req.method === 'POST') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
      signedUp = (await a.passwordClient().auth.signUp({ email: body.email, password: body.password, options: { data: body.data || {} } })).data.user;
    }
    res.end(JSON.stringify({ users: [...a.users.values()].map((u) => ({ id: u.id, email: u.email, confirmed: !!u.email_confirmed_at, tenantOnly: !!(u.app_metadata && u.app_metadata.account_kind === 'tenant') })), founderSlots: [...a.founderSlots], sessions: a.sessions.size, token, signedUp })); return;
  }
  if (req.url.startsWith('/__fake/parties')) {
    const appId = String(new URL(req.url, 'http://localhost').searchParams.get('app') || '');
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify((t.application_parties || []).filter((p) => p.application_id === appId).map(({ party_token, ...p }) => p))); return;
  }
  if (req.url.startsWith('/__fake/documents')) {
    const link = String(new URL(req.url, 'http://localhost').searchParams.get('link') || '');
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify((t.applicant_documents || []).filter((d) => d.listing_applicant_id === link && !d.deleted_at).map((d) => ({ id: d.id, kind: d.kind })))); return;
  }
  if (req.url.startsWith('/__fake/events')) {
    const type = String(new URL(req.url, 'http://localhost').searchParams.get('type') || '');
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify((t.events || []).filter((e) => !type || e.type === type).map((e) => ({ type: e.type, payload: e.payload })))); return;
  }
  // The tenant's profile page (pages/my-application.js, components/tenant/ProfileVault.js): GET
  // /__fake/tenant?who=1 makes (or returns) a tenant profile with the long values, signed in, and
  // answers { token }, the value of the rl_tenant session cookie. docs=1 stores an ID, a pay
  // stub and an employment letter in its vault with the facts read from them; consent=0 leaves
  // the consent to keep documents ungiven; paused=1 turns the vault off for the whole server
  // (TENANT_VAULT_ENABLED=false) and paused=0 turns it back on. facts=none makes the profile with no
  // facts yet (the empty profile), facts=half with about half of them (a name, a phone, a job and an
  // employer, a move in date; no income, no rental, no reference), facts=noname with the same half
  // and no name (a profile no save goes through for until it has one), facts=full with every one
  // the page asks for (the occupants too); docs=id stores the ID alone, docs=2 the ID and a pay stub
  // (two steps of the progress panel added); apps=3 gives it three
  // applications sent (below).
  if (req.url.startsWith('/__fake/tenant')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('paused') === '1') process.env.TENANT_VAULT_ENABLED = 'false';
    if (q.get('paused') === '0') delete process.env.TENANT_VAULT_ENABLED;
    const who = String(q.get('who') || '1').replace(/[^0-9]/g, '') || '1';
    // Written the way lib/tenantProfileStore.js writes them: the row, and the session under the
    // hash of its token (tsession:{sha256}), 30 days.
    const { createHash, randomBytes, randomUUID } = await import('node:crypto');
    const email = `m.castellanos${who}@outlook.com`;
    const now = new Date().toISOString();
    let row = t.tenant_profiles.find((r) => r.email === email);
    if (!row) {
      const facts = { fullName: 'Maximiliano Castellanos Ruiz', email, phone: '4165550142', employmentType: 'full-time', jobTitle: 'Senior Clinical Operations Coordinator', employer: 'Northwind Pediatric Rehabilitation Clinic Inc.', yearsAtJob: '4', annualIncome: '118000', netIncome: '84500', netIncomeSource: 'estimated', rentalStatus: 'renting', previousAddress: '4100 Yonge Street, Unit 1907, North York', yearsAtPrevious: '3.5', currentRent: '2650', previousLandlordName: 'Harbourfront Holdings Ltd.', previousLandlordContact: 'leasing@harbourfrontholdings.ca · 416 555 0188', moveInDate: '2026-12-01', ageConfirmed: true, reference1Name: 'Bartholomew Nakamura Whitfield', reference1Relationship: 'Manager', reference1Contact: 'b.whitfield@northwindclinic.ca' };
      const shape = q.get('facts');
      const half = { fullName: facts.fullName, email, phone: facts.phone, employmentType: facts.employmentType, jobTitle: facts.jobTitle, employer: facts.employer, moveInDate: facts.moveInDate, ageConfirmed: true };
      row = { id: randomUUID(), email, email_key: createHash('sha256').update(email).digest('hex').slice(0, 32), facts: shape === 'none' ? null : shape === 'half' ? half : shape === 'noname' ? { ...half, fullName: '' } : shape === 'full' ? { ...facts, numberOfOccupants: '1' } : facts, applications: [], facts_updated_at: new Date(Date.now() - 12 * 86400000).toISOString(), profile_revision: 0, created_at: now, updated_at: now, email_verified_at: now, last_active_at: now, vault_consent_at: null };
      t.tenant_profiles.push(row);
    }
    // apps=3: three applications sent from this profile (the fixture's A1, A2 and A3, on the listing
    // L1), newest first, so Your applications has three rows with the listing, the realtor and the
    // status the profile route reads for each; apps=0 takes them away again.
    if (q.get('apps') === '3') row.applications = [['A1A1', '2026-09-23T15:04:00.000Z'], ['B2B2', '2026-09-12T18:30:00.000Z'], ['C3C3', '2026-08-30T13:10:00.000Z']].map(([n, at]) => ({ applicationNumber: `RL-2026-TEST-${n}`, ownerToken: null, submittedAt: at, listingAddress: null, listingDescription: null }));
    if (q.get('apps') === '0') row.applications = [];
    const token = randomBytes(32).toString('base64url');
    await kvSetJson(`tsession:${createHash('sha256').update(token).digest('hex')}`, { profileId: row.id, createdAt: now }, 30 * 24 * 3600);
    if (q.get('consent') !== '0' && !row.vault_consent_at) row.vault_consent_at = now;
    if ((q.get('docs') === '1' || q.get('docs') === 'id' || q.get('docs') === '2') && !t.tenant_profile_documents.some((d) => d.tenant_profile_id === row.id)) {
      const day = 86400000; const at = (n) => new Date(Date.now() + n * day).toISOString();
      const docs = [['id', -3, 11], ['income', -9, 81], ['employment', -9, 81]].slice(0, q.get('docs') === 'id' ? 1 : q.get('docs') === '2' ? 2 : 3).map(([kind, up, exp], i) => ({ id: `vault-${who}-${i + 1}`, tenant_profile_id: row.id, storage_path: `${row.id}/vault-${who}-${i + 1}.pdf`, kind, mime: 'application/pdf', bytes: 1200, content_hash: null, uploaded_at: at(up), read_at: at(up), expires_at: at(exp), renewed_at: null, deleted_at: null, deleted_by: null, object_removed: false }));
      t.tenant_profile_documents.push(...docs);
      for (const d of docs) await stack.db.storage.from('tenant-vault').upload(d.storage_path, Buffer.from('%PDF-1.4 a tenant document'), { contentType: 'application/pdf' });
      const check = (kind, value, agrees, source, doc) => ({ id: `check-${who}-${kind}`, tenant_profile_id: row.id, kind, value, agrees_with_typed: agrees, source_kind: source, source_document_id: doc, read_at: at(source === 'id' ? -3 : -9), fresh_until: at(80), created_at: at(-9) });
      t.tenant_profile_checks.push(...[
        check('identity_name_matches', { matches: true }, true, 'id', docs[0].id),
        docs[1] && check('income_annual_gross', { cents: 11800000 }, true, 'income', docs[1].id),
        docs[2] && check('employer_name', { name: 'Northwind Pediatric Rehabilitation Clinic Inc.' }, true, 'employment', docs[2].id),
        docs[2] && check('employment_start', { month: '2022-09' }, null, 'employment', null),
      ].filter(Boolean));
    }
    // share=J2: this tenant applied to the realtor's listing with their profile (db/019): the
    // application behind that applicant row is recorded as made from this profile, the share is
    // approved three days ago, and the realtor has viewed it and opened a document. stopped=1:
    // the tenant has since stopped it. The view the reader uses (db/015) holds the profile's facts.
    const shareLink = q.get('share');
    if (shareLink) {
      // share=new: an applicant of their own on the realtor's first listing (no party, nothing
      // another state touches), named after this tenant.
      if (shareLink === 'new' && !t.listing_applicants.some((x) => x.id === `J-share-${who}`)) {
        const a2 = t.applications.find((a) => a.id === 'A2'); const j2 = t.listing_applicants.find((x) => x.id === 'J2');
        const name = who === '5' ? 'Valentina Castellanos Ruiz' : who === '15' ? 'Parisa Castellanos Ruiz' : 'Maximiliano Castellanos Ruiz';
        t.applications.push({ ...a2, id: `A-share-${who}`, application_number: `RL-2026-SHR${who}-TEST`, full_name: name, email, phone: `41655501${who}7`, owner_token: null });
        t.listing_applicants.push({ ...j2, id: `J-share-${who}`, application_id: `A-share-${who}`, doc_verifications: null, reviewed_at: null, confirmations: {}, created_at: new Date(Date.now() - 3 * 86400000).toISOString() });
      }
      const j = t.listing_applicants.find((x) => x.id === (shareLink === 'new' ? `J-share-${who}` : shareLink)); const app = j && t.applications.find((a) => a.id === j.application_id);
      if (app && !t.profile_shares.some((s) => s.tenant_profile_id === row.id && s.listing_id === j.listing_id)) {
        const day = 86400000; const at = (n) => new Date(Date.now() + n * day).toISOString();
        Object.assign(app, { prefill_source: 'profile', prefill_profile_id: row.id, prefill_profile_revision: 0, email_verified_at_submit: at(-3) });
        if (!t.tenant_profile_shareable.some((v) => v.id === row.id)) t.tenant_profile_shareable.push({ id: row.id, facts: row.facts, facts_updated_at: row.facts_updated_at, email_verified_at: row.email_verified_at });
        const stopped = q.get('stopped') === '1';
        const share = { id: `share-${who}`, tenant_profile_id: row.id, recipient_profile_id: USER.id, purpose: 'application', requested_by: null, listing_id: j.listing_id, status: stopped ? 'revoked' : 'approved', scope: ['facts', 'checks', 'documents'], approved_at: at(-3), approved_via: 'session', documents_until: at(11), expires_at: null, ended_at: stopped ? at(-1) : null, created_at: at(-3) };
        t.profile_shares.push(share);
        const p0 = t.profiles[0]; const actor = [p0.full_name, p0.brokerage].filter(Boolean).join(', ');
        const line = (action, n, doc = null) => ({ id: t.profile_access_log.length + 1, tenant_profile_id: row.id, share_id: share.id, actor_type: action === 'share_approved' || action === 'share_revoked' ? 'tenant' : 'realtor', actor_profile_id: USER.id, actor_label: actor, action, document_id: doc, at: at(n) });
        t.profile_access_log.push(line('share_approved', -3)); t.profile_access_log.push(line('profile_viewed', -2));
        t.profile_access_log.push(line('document_opened', -2, `vault-${who}-2`));
        if (stopped) t.profile_access_log.push(line('share_revoked', -1));
      }
    }
    // agent=1 (with share=new): the tenant also shared with the listing agent of that unit
    // (db/024-share-roles.sql), who has viewed it once, and invited another by email who has not
    // joined; the application is on the tenant's own list, so the unit can be shared for.
    if (q.get('agent') === '1') {
      const mine = t.profile_shares.find((s) => s.tenant_profile_id === row.id && s.recipient_profile_id === USER.id);
      const app = mine && t.applications.find((a) => a.prefill_profile_id === row.id);
      if (mine && app && !t.profile_shares.some((s) => s.tenant_profile_id === row.id && s.role === 'listing_agent')) {
        const day = 86400000; const at = (n) => new Date(Date.now() + n * day).toISOString();
        mine.role = 'realtor';
        row.applications = [{ applicationNumber: app.application_number, ownerToken: null }];
        if (!t.profiles.some((p) => p.id === 'listing-agent-1')) t.profiles.push({ id: 'listing-agent-1', email: 'b.whitfield@lakeshorehumber.ca', full_name: 'Bartholomew Nakamura Whitfield', brokerage: 'Lakeshore and Humber Valley Realty Ltd., Brokerage', plan: 'founding', province: 'ON', created_at: at(-200), circle_findable: null });
        if (!t.profiles.some((p) => p.id === 'listing-agent-2')) t.profiles.push({ id: 'listing-agent-2', email: 'g.thana@northwindrealty.ca', full_name: 'Guadalupe Thanabalasingham', brokerage: 'Northwind Residential Realty Inc., Brokerage', plan: 'founding', province: 'ON', created_at: at(-200), circle_findable: null });
        const share = { id: `share-agent-${who}`, tenant_profile_id: row.id, recipient_profile_id: 'listing-agent-1', purpose: 'application', requested_by: null, listing_id: mine.listing_id, role: 'listing_agent', status: 'approved', scope: ['facts', 'checks', 'documents'], approved_at: at(-2), approved_via: 'session', documents_until: at(12), expires_at: null, ended_at: null, created_at: at(-2) };
        t.profile_shares.push(share);
        t.profile_access_log.push({ id: t.profile_access_log.length + 1, tenant_profile_id: row.id, share_id: share.id, actor_type: 'realtor', actor_profile_id: 'listing-agent-1', actor_label: 'Bartholomew Nakamura Whitfield, Lakeshore and Humber Valley Realty Ltd., Brokerage, listing agent', action: 'profile_viewed', document_id: null, at: at(-1) });
        t.profile_share_invites.push({ id: `invite-${who}`, tenant_profile_id: row.id, listing_id: mine.listing_id, email: 'a.konstantinopoulou@harbourfront.ca', status: 'sent', created_at: at(-1), ended_at: null });
      }
    }
    // asagent=1: this tenant applied to ANOTHER realtor's listing (L9, applicant J9) and shared their
    // profile with the signed in realtor as its listing agent: the dashboard's "Shared with you".
    if (q.get('asagent') === '1' && !t.profile_shares.some((s) => s.tenant_profile_id === row.id && s.recipient_profile_id === USER.id && s.role === 'listing_agent')) {
      const day = 86400000; const at = (n) => new Date(Date.now() + n * day).toISOString();
      const j9 = t.listing_applicants.find((x) => x.id === 'J9'); const a9 = j9 && t.applications.find((a) => a.id === j9.application_id);
      if (a9) {
        Object.assign(a9, { tenant_profile_id: row.id, prefill_profile_id: row.id });
        if (!t.tenant_profile_shareable.some((v) => v.id === row.id)) t.tenant_profile_shareable.push({ id: row.id, facts: row.facts, facts_updated_at: row.facts_updated_at, email_verified_at: row.email_verified_at });
        t.profile_shares.push({ id: `share-asagent-${who}`, tenant_profile_id: row.id, recipient_profile_id: USER.id, purpose: 'application', requested_by: null, listing_id: 'L9', role: 'listing_agent', status: 'approved', scope: ['facts', 'checks', 'documents'], approved_at: at(-1), approved_via: 'session', documents_until: at(13), expires_at: null, ended_at: null, created_at: at(-1) });
      }
    }
    // personal=fa: the tenant wrote About me in Persian and an English version was prepared, which
    // they have not approved yet (db/026): the approval box. personal=fa-approved: they approved
    // it, so a realtor they share with reads the English first and the original under it.
    if (/^fa/.test(q.get('personal') || '') && !row.about_me) Object.assign(row, { about_me: ABOUT_FA, about_me_en: ABOUT_FA_EN, about_me_lang: 'fa', about_me_en_approved_at: q.get('personal') === 'fa-approved' ? now : null });
    // personal=1: the tenant added a photo, a few words about themselves (long ones) and an offer
    // to prepay three months of rent (db/022). The photo is a real PNG, so the screens draw it.
    if (q.get('personal') === '1' && !row.photo_path) {
      const zlib = await import('node:zlib');
      const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, 'ascii'), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0); return Buffer.concat([len, body, crc]); };
      const side = 96; const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr[8] = 8; ihdr[9] = 2;
      const raw = Buffer.alloc((side * 3 + 1) * side);
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) { const o = y * (side * 3 + 1) + 1 + x * 3; const head = (x - 48) ** 2 + (y - 36) ** 2 < 18 ** 2 || (x - 48) ** 2 + (y - 104) ** 2 < 44 ** 2; raw[o] = head ? 58 : 214; raw[o + 1] = head ? 58 : 207; raw[o + 2] = head ? 60 : 190; }
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
      const path = `${row.id}/photo-${randomUUID()}.png`;
      await stack.db.storage.from('tenant-vault').upload(path, png, { contentType: 'image/png' });
      Object.assign(row, { photo_path: path, photo_mime: 'image/png', photo_added_at: now, prepay_months: 3, landlord_report_ok: null, about_me: 'I coordinate operations at a pediatric rehabilitation clinic and have been there four years. I am looking for a quiet home near the lake, close to the streetcar, where I can stay for a long time.\n\nMost evenings I cook, read and go to bed early. On weekends I cycle the waterfront trail. I look after the places I live in and I get on well with neighbours.' });
    }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ token, vault: process.env.TENANT_VAULT_ENABLED === 'false' ? 'off' : 'on', documents: t.tenant_profile_documents.filter((d) => d.tenant_profile_id === row.id && !d.deleted_at).length })); return;
  }
  // The wrapped text walks: GET /__fake/state?plan=founding|trial|lapsed|paid|past_due&days=3 sets
  // the signed in realtor's plan (a trial with days left, one ended two days ago, a payment past
  // due with days of grace); listings=0 takes their listings away (the empty dashboard) and
  // listings=1 puts them back; name=0 blanks their name (onboarding) and name=1 puts it back;
  // archive=1|0, testlisting=1|0, many=<n>|0, longemail=1|0 and unsent=<id>|0 as said below. Answers the
  // profile's plan fields.
  // TEST ONLY: a stored listing photo, as the fake bucket's public link points to it.
  if (req.url.startsWith('/__fake/photo/')) {
    const path = decodeURIComponent(req.url.slice('/__fake/photo/'.length).split('?')[0]);
    const o = (stack.db.objects['listing-photos'] || {})[path];
    if (!o) { res.statusCode = 404; res.end('no such photo'); return; }
    res.setHeader('Content-Type', o.bytes[0] === 0x89 ? 'image/png' : 'image/jpeg'); res.setHeader('Cache-Control', 'no-store'); res.end(o.bytes); return;
  }
  // TEST ONLY: GET /__fake/photos                 every stored photo: its row and its bytes (base64)
  //            GET /__fake/photos?listing=L1&n=8  n seeded photos on a listing, in order (n=0 clears)
  //            GET /__fake/photos?fail=1|0        the next uploads are refused by the bucket, or not
  if (req.url.startsWith('/__fake/photos')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (!t.listing_photos) t.listing_photos = [];
    const bucket = stack.db.objects['listing-photos'] = stack.db.objects['listing-photos'] || {};
    if (q.get('fail')) globalThis.__rlFakePhotoFail = q.get('fail') === '1';
    const listing = q.get('listing');
    if (listing && q.get('n') != null) {
      for (const r of t.listing_photos.filter((x) => x.listing_id === listing)) delete bucket[r.storage_path];
      t.listing_photos = t.listing_photos.filter((x) => x.listing_id !== listing);
      for (let i = 0; i < Number(q.get('n')); i++) {
        const tall = i % 4 === 3; const w = tall ? 800 : 1200; const h = tall ? 1100 : 800; const path = `seed-${listing}-${i}-${Math.random().toString(16).slice(2)}.jpg`;
        bucket[path] = { bytes: fakePicture(w, h, FAKE_COLOURS[i % FAKE_COLOURS.length]), contentType: 'image/jpeg' };
        t.listing_photos.push({ id: `P-${listing}-${i}`, listing_id: listing, profile_id: (t.listings.find((l) => l.id === listing) || {}).profile_id || USER.id, storage_path: path, position: i, width: w, height: h, bytes: bucket[path].bytes.length, created_at: new Date(Date.now() + i).toISOString() });
      }
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ photos: [...t.listing_photos].sort((a, b) => a.position - b.position).map((r) => ({ ...r, base64: bucket[r.storage_path] ? bucket[r.storage_path].bytes.toString('base64') : null })), objects: Object.keys(bucket).length })); return;
  }
  // TEST ONLY. Rentletter checks (db/036-verification.sql). GET /__fake/verification answers
  // { on, balance, consents, ledger, checks, answers, attempts } as the database holds them, after
  // doing what its query asks, in this order:
  //   on=1 | on=0        the five tables are there (empty) | are not there, as before the file ran
  //   consent=J1         the tenant of that applicant consents (lib/verification/consent.js)
  //   withdraw=J1        and withdraws
  //   credits=5&days=90  the founder grants the fixture's realtor that many credits (days: when
  //                      they end; left out, no end), through lib/verification/credits.js
  //   expire=1           every grant made so far ran out a day ago
  if (req.url.startsWith('/__fake/verification')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('on') === '1') for (const [name, rows] of Object.entries(verificationTables())) if (!t[name]) t[name] = rows;
    if (q.get('on') === '0') for (const name of Object.keys(verificationTables())) delete t[name];
    const appOf = (link) => { const j = (t.listing_applicants || []).find((x) => x.id === link); return j ? j.application_id : null; };
    const { giveConsent, withdrawConsent } = await import('../../lib/verification/consent.js');
    const { grantCredits, balanceOf } = await import('../../lib/verification/credits.js');
    if (q.get('consent') && appOf(q.get('consent'))) await giveConsent(stack.db, appOf(q.get('consent')));
    if (q.get('withdraw') && appOf(q.get('withdraw'))) await withdrawConsent(stack.db, appOf(q.get('withdraw')));
    if (q.get('credits')) await grantCredits(stack.db, { profileId: USER.id, amount: Number(q.get('credits')), days: q.get('days') ? Number(q.get('days')) : null });
    if (q.get('expire') === '1') for (const g of t.credit_ledger || []) if (g.reason === 'grant') { g.created_at = new Date(Date.now() - 3 * 86400000).toISOString(); g.expires_at = new Date(Date.now() - 86400000).toISOString(); }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ on: !!t.verification_checks, balance: balanceOf((t.credit_ledger || []).filter((r) => r.profile_id === USER.id)), consents: t.verification_consents || [], ledger: t.credit_ledger || [], checks: t.verification_checks || [], answers: t.verification_answers || [], attempts: t.verification_attempts || [] }));
    return;
  }
  // TEST ONLY. The edit check on a credit report (db/037-document-checks.sql, lib/documentCheck).
  // Until a walk says the file has run its table is not there, so nothing is checked and nothing
  // of the feature shows. GET /__fake/checks?on=1 puts the table there (empty), on=0 takes it
  // away; either way it answers { on, rows } as the database holds them.
  // TEST ONLY. GET /__fake/pilot?on=1 is db/039-pilot-onboarding.sql having run (the accounts
  // already there are marked as the file marks them); on=0 is a database from before it. Either
  // way it answers { on, links, signups } as the database holds them.
  if (req.url.startsWith('/__fake/pilot')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('on') === '1') pilot.on();
    if (q.get('on') === '0') pilot.off();
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ on: pilot.isOn, links: t.pilot_links || [], signups: t.pilot_signups || [] })); return;
  }
  // TEST ONLY. GET /__fake/prescreen?on=1 is db/040-prescreen.sql having run; on=0 is a database
  // from before it. Either way it answers { on, rows }: each application's id and what it holds.
  if (req.url.startsWith('/__fake/prescreen')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('on') === '1') prescreenColumn.on();
    if (q.get('on') === '0') prescreenColumn.off();
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ on: prescreenColumn.isOn, rows: (t.applications || []).map((a) => ({ id: a.id, full_name: a.full_name, prescreen: a.prescreen === undefined ? null : a.prescreen })) })); return;
  }
  if (req.url.startsWith('/__fake/checks')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('on') === '1' && !t.document_checks) t.document_checks = [];
    if (q.get('on') === '0') delete t.document_checks;
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ on: !!t.document_checks, rows: t.document_checks || [] })); return;
  }
  // TEST ONLY: GET /__fake/promo?code=spring-2027 makes a live invitation code (pages/join/[code].js),
  // a 30 day trial for Dana; the join code page's layout is measured on it.
  if (req.url.startsWith('/__fake/promo')) {
    const code = String(new URL(req.url, 'http://localhost').searchParams.get('code') || '').toLowerCase();
    t.promo_codes = [{ id: 'promo-1', code, recipient_name: 'Dana', grant_type: 'trial', trial_days: 30, active: true, max_redemptions: 1, redemption_count: 0 }];
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code })); return;
  }
  // TEST ONLY: GET /__fake/rows?table=listings|applications|listing_applicants|tenant_profiles|profiles|profile_shares
  // answers that table's rows as the database holds them, for a walk to read what a page saved.
  if (req.url.startsWith('/__fake/rows')) {
    const table = new URL(req.url, 'http://localhost').searchParams.get('table');
    const rows = ['listings', 'applications', 'listing_applicants', 'tenant_profiles', 'profiles', 'profile_shares', 'credit_ledger', 'applicant_documents', 'document_checks', 'pilot_links', 'pilot_signups'].includes(table) ? (t[table] || []) : [];
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ rows })); return;
  }
  if (req.url.startsWith('/__fake/state')) {
    const q = new URL(req.url, 'http://localhost').searchParams; const p = t.profiles[0]; const days = Number(q.get('days') || 3);
    const plan = q.get('plan');
    if (plan) {
      for (const k of ['trial_ends_at', 'subscription_status', 'grace_ends_at']) p[k] = null;
      if (plan === 'founding' || plan === 'paid') p.plan = plan;
      if (plan === 'trial') Object.assign(p, { plan: 'trial', trial_ends_at: new Date(Date.now() + (days - 0.5) * 86400000).toISOString() });
      if (plan === 'lapsed') Object.assign(p, { plan: 'trial', trial_ends_at: new Date(Date.now() - 2 * 86400000).toISOString() });
      if (plan === 'past_due') Object.assign(p, { plan: 'paid', subscription_status: 'past_due', grace_ends_at: new Date(Date.now() + (days - 0.5) * 86400000).toISOString() });
    }
    if (q.get('name') === '0' && p.full_name) { t.__name = p.full_name; p.full_name = ''; } // not onboarded: /onboarding
    if (q.get('name') === '1' && t.__name) { p.full_name = t.__name; t.__name = null; }
    if (q.get('listings') === '0' && !t.__stashed) { t.__stashed = t.listings.filter((l) => l.profile_id === USER.id); t.listings = t.listings.filter((l) => l.profile_id !== USER.id); }
    if (q.get('listings') === '1' && t.__stashed) { t.listings = [...t.__stashed, ...t.listings]; t.__stashed = null; }
    // archive=1: db/025-listing-archive.sql has run, so every listing row carries archived_at (null:
    // on Active); archive=0 takes the column away again (the app before the file).
    if (q.get('archive') === '1') for (const l of t.listings) { if (!('archived_at' in l)) l.archived_at = null; }
    if (q.get('archive') === '0') for (const l of t.listings) delete l.archived_at;
    // details=1: db/028-listing-details-photos.sql has run, so every listing row carries the property
    // type, the bathrooms and the pets note (null) and listing_photos exists; details=0 takes them
    // away again (the app before the file). pets=<value>|null sets allows_pets on a listing (listing=).
    if (q.get('details') === '1') { for (const l of t.listings) for (const c of ['property_type', 'bathrooms', 'pets_note']) if (!(c in l)) l[c] = null; if (!t.listing_photos) t.listing_photos = []; }
    if (q.get('details') === '0') { for (const l of t.listings) for (const c of ['property_type', 'bathrooms', 'pets_note']) delete l[c]; delete t.listing_photos; }
    if (q.get('pets') && q.get('listing')) { const l = t.listings.find((x) => x.id === q.get('listing')); if (l) l.allows_pets = q.get('pets') === 'null' ? null : q.get('pets'); }
    // feedback=1: db/030-listing-feedback.sql has run (and db/028 with it): every listing row
    // carries the dens, the availability, the description, the parking details and the square
    // footage (null), every application its months of rent offered upfront (null), and the
    // database takes them. feedback=0 takes them away again (the app before the file).
    // set=<JSON>&listing=<id> writes those values on that listing, as they are.
    if (q.get('accounts') === '1') globalThis.__rlFakeAccounts = true;
    if (q.get('accounts') === '0') globalThis.__rlFakeAccounts = false;
    if (q.get('feedback') === '1') {
      globalThis.__rlFakeFeedback = true;
      for (const l of t.listings) { for (const c of ['property_type', 'bathrooms', 'pets_note', ...FEEDBACK_COLUMNS.listings]) if (!(c in l)) l[c] = null; }
      if (!t.listing_photos) t.listing_photos = [];
      for (const a of t.applications) if (!('prepay_months' in a)) a.prepay_months = null;
    }
    if (q.get('feedback') === '0') {
      globalThis.__rlFakeFeedback = false;
      for (const l of t.listings) for (const c of FEEDBACK_COLUMNS.listings) delete l[c];
      for (const a of t.applications) delete a.prepay_months;
    }
    // location=1: db/032-listing-location.sql has run: every listing row carries the six location
    // columns (null) and the database takes them. location=0 takes them away again.
    if (q.get('location') === '1') { globalThis.__rlFakeLocation = true; for (const l of t.listings) for (const c of LOCATION_COLUMNS.listings) if (!(c in l)) l[c] = null; }
    if (q.get('location') === '0') { globalThis.__rlFakeLocation = false; for (const l of t.listings) for (const c of LOCATION_COLUMNS.listings) delete l[c]; }
    // assistant=1: db/033-trent-assistant-name.sql has run: every profile carries assistant_name
    // (Trent, the column's default) and the database takes a name. assistant=0 takes it away again.
    if (q.get('assistant') === '1') { globalThis.__rlFakeAssistant = true; for (const x of t.profiles) if (!('assistant_name' in x)) x.assistant_name = 'Trent'; }
    if (q.get('assistant') === '0') { globalThis.__rlFakeAssistant = false; for (const x of t.profiles) delete x.assistant_name; }
    // names=1: db/038-name-parts.sql has run: every party row carries first_name and last_name
    // (null) and the database takes them. names=0 takes them away again.
    if (q.get('names') === '1') { globalThis.__rlFakeNames = true; for (const x of t.application_parties || []) for (const c of NAME_COLUMNS.application_parties) if (!(c in x)) x[c] = null; }
    if (q.get('names') === '0') { globalThis.__rlFakeNames = false; for (const x of t.application_parties || []) for (const c of NAME_COLUMNS.application_parties) delete x[c]; }
    // letters=1: db/034-trent-name-letters.sql has run: the database takes a name in any alphabet.
    if (q.get('letters') === '1') globalThis.__rlFakeLetters = true;
    if (q.get('letters') === '0') globalThis.__rlFakeLetters = false;
    if (q.get('set') && q.get('listing')) { const l = t.listings.find((x) => x.id === q.get('listing')); if (l) Object.assign(l, JSON.parse(q.get('set'))); }
    // unit=reset: the listing as the fixture made it (no type, 2 bedrooms, no bathrooms or note, a cap of 40).
    if (q.get('unit') === 'reset' && q.get('listing')) { const l = t.listings.find((x) => x.id === q.get('listing')); if (l) Object.assign(l, { bedrooms: '2', pref_rent_to_income_max_pct: 40 }, 'property_type' in l ? { property_type: null, bathrooms: null, pets_note: null } : {}); }
    if (q.get('cap') && q.get('listing')) { const l = t.listings.find((x) => x.id === q.get('listing')); if (l) l.pref_rent_to_income_max_pct = Number(q.get('cap')); }
    // testlisting=1: a listing of the realtor's holding only +test applications, which can be deleted
    // (lib/listingArchiveRule.js); testlisting=0 takes it and its applications away.
    if (q.get('testlisting') === '1' && !t.listings.some((l) => l.id === 'L3')) {
      t.listings.push({ id: 'L3', profile_id: USER.id, name: '9 Test Lane, Unit 1', address: '9 Test Lane, Unit 1, Toronto', monthly_rent: 1900, bedrooms: '1', status: 'active', created_at: new Date().toISOString(), ...(t.listings.some((l) => 'archived_at' in l) ? { archived_at: null } : {}) });
      t.applications.push({ id: 'AT1', application_number: 'RL-2026-TEST-T1T1', full_name: 'Test Applicant', email: 'sarah+test@example.com', created_at: new Date().toISOString() });
      t.listing_applicants.push({ id: 'JT1', listing_id: 'L3', application_id: 'AT1', decision_status: 'none', decision_priority: null, decision_notes: '', added_via: 'invite', created_at: new Date().toISOString(), doc_verifications: null, reviewed_at: null, withdrawn_at: null, confirmations: {}, last_sent_at: null });
    }
    // three=1: a listing with three applicants (L4, from the fixture's A1, A2 and A4; the first with
    // A1's documents read), for the listing page's two columns; three=0 takes it away again.
    if (q.get('three') === '1' && !t.listings.some((l) => l.id === 'L4')) {
      const l1 = t.listings.find((l) => l.id === 'L1') || {};
      t.listings.push({ id: 'L4', profile_id: USER.id, name: '15 Mill Street, Unit 3', address: '15 Mill Street, Unit 3, Toronto', monthly_rent: 2400, bedrooms: '2', allows_pets: 'no', allows_smoking: 'no', parking_included: 'no', landlord_name: l1.landlord_name || 'Marco Rossi', landlord_email: l1.landlord_email || 'marco@example.com', pref_rent_to_income_max_pct: 40, pref_requires_landlord_reference: true, pref_requires_employer_verification: false, status: 'active', invite_token: null, invite_url: null, created_at: new Date(Date.now() - 6 * 86400000).toISOString(), ...(t.listings.some((l) => 'archived_at' in l) ? { archived_at: null } : {}) });
      const j1 = t.listing_applicants.find((j) => j.id === 'J1') || {};
      [['J41', 'A1', j1.doc_verifications || null, 3], ['J42', 'A2', null, 2], ['J43', 'A4', null, 1]].forEach(([id, app, docs, days]) => t.listing_applicants.push({ id, listing_id: 'L4', application_id: app, decision_status: 'none', decision_priority: null, decision_notes: '', decision_reason_code: null, decision_changed_at: null, added_via: 'invite', created_at: new Date(Date.now() - days * 86400000).toISOString(), doc_verifications: docs, reviewed_at: null, withdrawn_at: null, confirmations: {}, last_sent_at: null }));
    }
    if (q.get('three') === '0') { t.listings = t.listings.filter((l) => l.id !== 'L4'); t.listing_applicants = t.listing_applicants.filter((k) => k.listing_id !== 'L4'); }
    // skip=1: the employer of L2's applicant (J6) called before their documents were read, so L2's
    // strip has Documents skipped and Employer called done (components/dashboard/ListingCard.js
    // segOf); skip=0 takes the call away again.
    if (q.get('skip') === '1' || q.get('skip') === '0') { const j6 = t.listing_applicants.find((j) => j.id === 'J6'); if (j6) j6.confirmations = q.get('skip') === '1' ? { employer: { at: new Date(Date.now() - 86400000).toISOString(), by: 'You' } } : {}; }
    // longemail=1: a realtor whose email is far longer than a 320 screen (the office list holds it
    // on one line, cut short, the whole address on hover); longemail=0 takes them away.
    if (q.get('longemail') === '1' && !t.profiles.some((x) => x.id === 'long-email-realtor')) t.profiles.push({ id: 'long-email-realtor', email: 'alexandria.konstantinopoulou.residential.leasing@harbourfrontresidentialrealty.ca', full_name: 'Alexandria Konstantinopoulou', brokerage: 'Harbourfront Residential Realty Inc., Brokerage', plan: 'founding', province: 'ON', created_at: new Date(Date.now() - 86400000).toISOString(), signup_source: 'direct' });
    if (q.get('longemail') === '0') t.profiles = t.profiles.filter((x) => x.id !== 'long-email-realtor');
    // unsent=<listing id>: that listing's report as if it had never gone (last_sent_at cleared on
    // its applicants, the times kept aside), so its card says Send report again (the send sheet's
    // wrapped text states); unsent=0 puts the times back.
    const unsent = q.get('unsent');
    if (unsent && unsent !== '0') { t.__unsent = t.__unsent || {}; for (const j of t.listing_applicants) if (j.listing_id === unsent && j.last_sent_at) { t.__unsent[j.id] = j.last_sent_at; j.last_sent_at = null; } }
    if (unsent === '0' && t.__unsent) { for (const j of t.listing_applicants) if (t.__unsent[j.id]) j.last_sent_at = t.__unsent[j.id]; t.__unsent = null; }
    if (q.get('testlisting') === '0') { t.listings = t.listings.filter((l) => l.id !== 'L3'); t.listing_applicants = t.listing_applicants.filter((k) => k.listing_id !== 'L3'); t.applications = t.applications.filter((x) => x.id !== 'AT1'); }
    // many=<n>: n more listings of the realtor's (up to seven), with rents, unit types, units and
    // move in dates of every kind, and no applicants. The first three are the ones a walk counts
    // on whatever n it needs: two on Queens Quay West and, between them, one with no rent. The
    // answer's listings count says how many the realtor has, so a walk asks for as many as make
    // eight in the view (the dashboard's search not shown yet) or nine (it shows,
    // components/dashboard/listingSort.js SEARCH_FROM). many=0 takes them away.
    const many = Number(q.get('many'));
    if (many > 0 && !t.listings.some((l) => l.id === 'L11')) {
      const day = 86400000; const at = (n) => new Date(Date.now() - n * day).toISOString();
      const archive = t.listings.some((l) => 'archived_at' in l) ? { archived_at: null } : {};
      t.listings.push(...[
        ['L11', '400 Queens Quay West', '902', 2875, '2', '2027-02-01', 8],
        ['L12', '2 Bloor St East', '3110', null, '1', '2026-12-01', 5],
        ['L13', '410 Queens Quay West', '1715', 4100, '3', null, 2],
        ['L14', '55 Gerrard St West', '1208', 2450, '1', '2027-01-01', 30],
        ['L15', '888 Bay St', '4301', 3900, '2', '2026-12-15', 25],
        ['L16', '1 Yonge St', '2805', 2200, 'Studio', null, 15],
        ['L17', '12 Bernard Ave', '', 3350, 'Loft', '2027-03-01', 12],
      ].slice(0, Math.min(7, many)).map(([id, street, unit, rent, bedrooms, possession, ago]) => ({ id, profile_id: USER.id, name: street, address: `${street}, Toronto`, unit: unit || null, monthly_rent: rent, bedrooms, possession_date: possession, status: 'active', created_at: at(ago), updated_at: at(ago), ...archive })));
    }
    if (q.get('many') === '0') t.listings = t.listings.filter((l) => !/^L1\d$/.test(l.id));
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ plan: p.plan, trial_ends_at: p.trial_ends_at, subscription_status: p.subscription_status || null, listings: t.listings.filter((l) => l.profile_id === USER.id).length })); return;
  }
  if (req.url.startsWith('/__fake/kpi')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const { monthOf, addMonths, torontoDate } = await import('../../lib/kpis.js');
    const now = Date.now(); const month = monthOf(now); const last = addMonths(month, -1);
    if (q.get('seed') === '1' && !t.__kpiSeeded) {
      t.__kpiSeeded = true;
      t.application_events = t.application_events || [];
      const mid = (m, day, hour = 16) => `${m}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;
      const sources = ['apply', 'report', 'direct', 'direct', 'realtor_referral', 'direct'];
      // 34 realtors: all active last month (52 rentals closed), 12 active this month (9 closed, one fell through).
      for (let i = 0; i < 34; i++) {
        const id = `kpi-realtor-${String(i).padStart(2, '0')}`;
        const born = i < 6 ? mid(month, 1, 15 + (i % 6)) : mid(addMonths(month, -3), 4 + (i % 20));
        t.profiles.push({ id, email: `agent${i}@harbourfrontrealty.ca`, full_name: `Agent ${i} Harbourfront`, brokerage: 'Harbourfront Residential Realty Inc., Brokerage', plan: 'founding', province: 'ON', created_at: born, signup_source: i < 6 ? sources[i] : null });
        for (let n = 0; n < 2; n++) {
          const listing = `kpi-L${i}-${n}`;
          t.listings.push({ id: listing, profile_id: id, name: `${100 + i} Sample St, Unit ${n + 1}`, address: `${100 + i} Sample St, Unit ${n + 1}, Toronto`, monthly_rent: 2400, status: 'active', created_at: mid(last, 1) });
          const add = (suffix, at, email) => { const a = `kpi-A${i}-${n}-${suffix}`; const k = `kpi-K${i}-${n}-${suffix}`; t.applications.push({ id: a, application_number: `RL-KPI-${i}-${n}-${suffix}`, full_name: 'Invented Tenant', email, created_at: at }); t.listing_applicants.push({ id: k, listing_id: listing, application_id: a, decision_status: 'none', added_via: 'invite', created_at: at, state: 'submitted' }); return k; };
          const kLast = add('last', mid(last, 5 + (i % 20)), `tenant${i}@mail.ca`); // the same tenant on both of a realtor's listings
          if (i * 2 + n < 52) t.application_events.push({ id: `kpi-E${i}-${n}-last`, listing_applicant_id: kLast, from_state: 'shortlisted', to_state: 'accepted', created_at: mid(last, 20) });
          if (i < 12 && n === 0) {
            const kNow = add('now', mid(month, 1, 15), `newtenant${i}@mail.ca`);
            if (i < 10) t.application_events.push({ id: `kpi-E${i}-now`, listing_applicant_id: kNow, from_state: 'shortlisted', to_state: 'accepted', created_at: mid(month, 1, 16) });
            if (i === 9) t.application_events.push({ id: 'kpi-E-fell', listing_applicant_id: kNow, from_state: 'accepted', to_state: 'fell_through', created_at: mid(month, 1, 17) });
          }
        }
      }
    }
    if (q.get('seed') === '1' || q.get('history') === '1') {
      // Fourteen months of snapshots: a climb to the targets, one row on the first of each month and one today.
      const climb = [2, 3, 5, 6, 9, 11, 14, 17, 19, 23, 26, 31, 34];
      t.kpi_daily = [];
      for (let i = 12; i >= 1; i--) { const m = addMonths(month, -i + 1); const a = climb[13 - i]; t.kpi_daily.push({ day: `${m}-01`, active_realtors_mtd: 0, rentals_closed_mtd: 0, active_realtors_last_month: a, rentals_closed_last_month: Math.round(a * 1.55), streak_months: 0, profile_reuse: a, profile_reuse_tracked: false, signups_mtd: 0, signups_known_mtd: 0, referral_signups_mtd: 0, referral_share_mtd: null, signups_last_month: 0, signups_known_last_month: 0, referral_signups_last_month: 0, referral_share_last_month: null, days_left: 365, computed_at: new Date(now).toISOString() }); }
      t.kpi_daily.push({ ...t.kpi_daily[t.kpi_daily.length - 1], day: torontoDate(now), active_realtors_mtd: 12, rentals_closed_mtd: 9 });
    }
    // partner=1 (after seed=1): the Lead Realtor Partner section has someone to count. The first
    // seeded realtor is the partner (KPI_PARTNER_PROFILE_ID), four realtors from three months ago
    // signed up from the partner's invite link, two of them with an application in each of the
    // three complete months before this one, and a fifth was invited by one of those four (a
    // second level, counted nowhere). None of them signed up this month or last, so the referral
    // share the office walk reads is what it was.
    if (q.get('partner') === '1' && t.__kpiSeeded && !t.__partnerSeeded) {
      t.__partnerSeeded = true;
      process.env.KPI_PARTNER_PROFILE_ID = 'kpi-realtor-00';
      t.__partnerStart = `${addMonths(month, -4)}-17`;
      const byId = Object.fromEntries(t.profiles.map((p) => [p.id, p]));
      for (const p of t.profiles) if (!('invited_by' in p)) p.invited_by = null;
      for (const n of ['06', '07', '08', '09']) byId[`kpi-realtor-${n}`].invited_by = 'kpi-realtor-00';
      byId['kpi-realtor-10'].invited_by = 'kpi-realtor-06';
      for (const i of [6, 7]) for (const back of [2, 3]) {
        const at = `${addMonths(month, -back)}-12T16:00:00Z`; const a = `kpi-A${i}-0-back${back}`;
        t.applications.push({ id: a, application_number: `RL-KPI-${i}-0-B${back}`, full_name: 'Invented Tenant', email: `earlier${i}-${back}@mail.ca`, created_at: at });
        t.listing_applicants.push({ id: `kpi-K${i}-0-back${back}`, listing_id: `kpi-L${i}-0`, application_id: a, decision_status: 'none', added_via: 'invite', created_at: at, state: 'submitted' });
      }
    }
    // start=1 (the default once partner=1 has run) counts from a start date four months back
    // (KPI_PARTNER_START); start=0 takes the start date away: the counts are all time.
    if (t.__partnerSeeded) { if (q.get('start') === '0') delete process.env.KPI_PARTNER_START; else if (q.get('start') === '1' || q.get('partner') === '1') process.env.KPI_PARTNER_START = t.__partnerStart; }
    if (q.get('history') === '0') delete t.kpi_daily;
    // long=1: three realtors more, with names at the long end of real ones (two of them two words
    // of ten and more letters) and the brokerage as Ontario requires it, so the office's realtors
    // table is measured with the widest values it meets (the office walk, native-feel). Invented.
    if (q.get('long') === '1') {
      const add = [
        { id: 'long-realtor-1', email: 'alexandria@harbourfrontrealty.ca', full_name: 'Alexandria Konstantinopoulou', brokerage: 'Harbourfront Residential Realty Inc., Brokerage' },
        { id: 'long-realtor-2', email: 'mf.gonzalez@harbourfrontrealty.ca', full_name: 'María Fernanda González Rodríguez', brokerage: 'Harbourfront Residential Realty Inc., Brokerage' },
        { id: 'long-realtor-3', email: 'b.whitfield@harbourfrontrealty.ca', full_name: 'Bartholomew Nakamura Whitfield', brokerage: null },
      ].filter((r) => !t.profiles.some((x) => x.id === r.id));
      for (const r of add) t.profiles.push({ ...r, plan: 'founding', province: 'ON', created_at: '2026-04-21T15:00:00Z', signup_source: null, invite_code: null, invited_by: null });
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ long: t.profiles.filter((x) => /^long-realtor-/.test(x.id)).length })); return;
    }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ seeded: !!t.__kpiSeeded, history: Array.isArray(t.kpi_daily) ? t.kpi_daily.length : null })); return;
  }
  // The founder office's CRM and Updates log (the office walk, tests/routes/officeWebkit.test.mjs,
  // and the wrapped text walks): GET /__fake/office?crm=before puts db/crm.sql's three tables in
  // place with three realtor leads of the walk's own (Shervin, Pouya, Ardalan), as before db/027
  // has run: no prospect columns, no pinned note and no office_updates table. crm=after runs the
  // real db/crm.sql, the same three leads and the real db/027 in PGlite and serves its rows, so
  // the walk reads exactly what the file writes. crm=none takes every table away again.
  if (req.url.startsWith('/__fake/office')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const which = q.get('crm');
    for (const name of ['crm_brokerages', 'crm_leads', 'crm_notes', 'crm_pinned_notes', 'office_updates']) delete t[name];
    if (which === 'before' || which === 'after') Object.assign(t, await officeTables(which === 'after'));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ crm: which, leads: (t.crm_leads || []).length, updates: Array.isArray(t.office_updates) ? t.office_updates.length : null, pins: Array.isArray(t.crm_pinned_notes) ? t.crm_pinned_notes.length : null })); return;
  }
  // TEST ONLY: what the model answers Trent with in a walk (see the top of the file).
  if (req.url.startsWith('/__fake/trent')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('reply') === '0') { trentScript.reply = null; trentScript.first = []; } else if (q.get('reply')) trentScript.reply = JSON.parse(q.get('reply'));
    if (q.get('replies')) trentScript.first = JSON.parse(q.get('replies'));
    if (q.get('fail')) trentScript.fail = q.get('fail') === '1';
    // forget=1: what was asked so far, and the count of turns in the realtor's minute (a walk takes more than 20 turns a minute).
    if (q.get('forget') === '1') { trentAsked.length = 0; voice.asked.length = 0; for (const k of Object.keys(stack.kv.values)) if (k.startsWith('rl:trent:')) delete stack.kv.values[k]; }
    if (q.get('heard') !== null) voice.heard = q.get('heard') === '0' ? '' : q.get('heard');
    if (q.get('hear')) voice.hearStatus = Number(q.get('hear'));
    if (q.get('say')) voice.sayStatus = Number(q.get('say'));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ voice: voice.asked, kept: { kv: Object.keys(stack.kv.values).filter((k) => !k.startsWith('rl:trent:')).length, stored: stack.db.storageCalls.filter((c) => c[0] === 'upload').length }, asked: trentAsked, name: t.profiles[0].assistant_name === undefined ? null : t.profiles[0].assistant_name })); return;
  }
  if (req.url.startsWith('/__fake/pipeline')) {
    const n = Number(new URL(req.url, 'http://localhost').searchParams.get('people'));
    t.pipeline_consents = n === 2 ? [...oneConsent, secondConsent] : n === 0 ? [] : [...oneConsent];
    res.end(String(t.pipeline_consents.length)); return;
  }
  handle(req, res);
}).listen(port, () => console.log('ready'));
process.on('SIGTERM', () => process.exit(0));
