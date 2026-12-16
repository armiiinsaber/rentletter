// The sample listing (lib/onboarding/sample.js, sampleData.js, sampleFiles.js): what a new
// account starts with, that it is synthetic and tagged, that it can never email anyone, spend a
// credit or enter the founder's queue, that no metrics reader counts it, and that once removed it
// does not come back. Over the fake stack with what db/039 holds (tests/helpers/fakePilot.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from './helpers/fakeStack.mjs';
import { verificationRules, verificationTables } from './helpers/fakeVerification.mjs';
import { installPilot } from './helpers/fakePilot.mjs';
import { tables, USER, OTHER } from './routes/fixture.mjs';

const SAMPLE = await import('../lib/onboarding/sample.js');
const D = await import('../lib/onboarding/sampleData.js');
const F = await import('../lib/onboarding/sampleFiles.js');
const K = await import('../lib/kpis.js');
const { loadKpiData } = await import('../lib/kpiStore.js');
const { loadOverview } = await import('../lib/adminData.js');
const M = await import('../lib/verification/metrics.js');
const C = await import('../lib/verification/credits.js');
const { openChecks, checkForRealtor } = await import('../lib/verification/checks.js');
const { giveConsent } = await import('../lib/verification/consent.js');
const { fetchListingApplicants, attachDocVerifications } = await import('../lib/supabaseBridge.js');
const { checkCreditReport } = await import('../lib/documentCheck/check.js');
const { onboardingReady } = await import('../lib/onboarding/store.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const code = (p) => read(p).split('\n').filter((l) => !/^\s*(\/\/|\{\/\*|\*)/.test(l)).join('\n');
const route = async (name, body) => { const h = (await import(`../pages/api/${name}.js`)).default; const res = fakeRes(); await h(fakeReq({ body }), res); return res; };

// A database where db/036, db/037 and db/039 have run. fresh: the signed in realtor is a new account.
const up = ({ on = true, fresh = true } = {}) => {
  const s = installFakeStack({ tables: { ...tables(), ...verificationTables(), document_checks: [] }, user: USER });
  s.db.rules.push(verificationRules()); s.pilot = installPilot(s, { on });
  // The office overview lists the auth users beside the profiles (lib/adminData.js listAuthUsers).
  s.db.auth.admin = { listUsers: async () => ({ data: { users: s.db.tables.profiles.map((p) => ({ id: p.id, email: p.email || null, created_at: p.created_at || null, last_sign_in_at: null, banned_until: null })) }, error: null }) };
  s.me = s.db.tables.profiles.find((p) => p.id === USER.id);
  if (on && fresh) { s.me.sample_state = null; s.me.tour_seen_at = null; }
  return s;
};
const sampleOf = (s) => ({ listings: s.db.tables.listings.filter((l) => l.is_sample === true), apps: s.db.tables.applications.filter((a) => a.is_sample === true) });

test('a new account starts with one sample listing that tells a story: first on paper holds the report that looks edited, second holds the clean one, third is the lighter application', async () => {
  const s = up();
  try {
    const before = { listings: s.db.tables.listings.length, apps: s.db.tables.applications.length, links: s.db.tables.listing_applicants.length };
    const made = await SAMPLE.ensureSample(s.db, s.me);
    assert.ok(made && made.is_sample === true); assert.equal(made.profile_id, USER.id); assert.equal(made.name, 'Sample listing');
    assert.equal(s.me.sample_state, 'seeded');
    const { listings, apps } = sampleOf(s);
    assert.equal(listings.length, 1); assert.equal(apps.length, 3);
    assert.deepEqual([s.db.tables.listings.length, s.db.tables.applications.length, s.db.tables.listing_applicants.length], [before.listings + 1, before.apps + 3, before.links + 3]);
    assert.equal(made.invite_token, null, 'no apply link: no real application can arrive on it');
    assert.equal(made.landlord_email, null, 'and no landlord to send to');
    // Ranked, strongest first, on the same Fit every listing is ranked by.
    const list = await attachDocVerifications(s.db, made.id, await fetchListingApplicants(s.db, made.id));
    const ranked = [...list].sort((a, b) => b.application.fit.scoreExact - a.application.fit.scoreExact);
    assert.deepEqual(ranked.map((a) => a.application.full_name), ['Jordan Sample', 'Casey Example', 'Riley Placeholder']);
    const scores = ranked.map((a) => a.application.fit.score);
    assert.ok(scores[0] > scores[1] && scores[1] > scores[2], `three different strengths: ${scores.join(', ')}`);
    assert.ok(list.every((a) => D.isSampleApplicant(a)), 'every applicant carries the mark the pages tag by');
    assert.ok(list.every((a) => !('fit' in a) || true) && list.every((a) => a.application.owner_token === undefined), 'no owner token reaches the realtor side');
    // Documents: real files in the realtor's own folder of the private bucket, each viewable.
    const docs = s.db.tables.applicant_documents.filter((d) => list.some((a) => a.linkId === d.listing_applicant_id));
    assert.deepEqual(docs.map((d) => d.kind).sort(), ['credit report', 'credit report', 'employment letter', 'employment letter', 'pay stub', 'pay stub', 'pay stub']);
    const kindsOf = (a) => docs.filter((d) => d.listing_applicant_id === a.linkId).map((d) => d.kind).sort();
    assert.deepEqual(ranked.map(kindsOf), [['credit report', 'employment letter', 'pay stub'], ['credit report', 'employment letter', 'pay stub'], ['pay stub']], 'the third applicant\'s gaps are real: a pay stub and nothing else');
    for (const d of docs) {
      assert.equal(d.profile_id, USER.id); assert.equal(d.mime, 'application/pdf'); assert.ok(d.storage_path.startsWith(`${USER.id}/${d.listing_applicant_id}/`));
      const held = s.db.objects['applicant-documents'][d.storage_path]; assert.ok(held, 'the file is in the bucket');
      assert.ok(new Date(d.expires_at).getTime() > Date.now() + 3000 * 86400000, 'a sample file is not swept by the 14 day expiry');
    }
    // The edit check ran for real on both credit reports: one clean, one that looks edited.
    const checks = s.db.tables.document_checks;
    assert.deepEqual(checks.map((c) => c.result).sort(), ['looks_edited', 'no_signs']);
    assert.deepEqual(checks.find((c) => c.result === 'looks_edited').reasons, ['saved_again']);
    assert.ok(checks.every((c) => c.profile_id === USER.id && docs.some((d) => d.id === c.document_id) && c.mismatch == null));
    // The story: the applicant who ranks first holds the report that looks edited, the second the
    // clean one, and the third has no credit report at all.
    assert.equal(ranked[0].linkId, checks.find((c) => c.result === 'looks_edited').link_id, 'first on paper holds the report that looks edited');
    assert.equal(ranked[1].linkId, checks.find((c) => c.result === 'no_signs').link_id, 'the second holds the clean report');
    assert.ok(!checks.some((c) => c.link_id === ranked[2].linkId), 'the third has none');
    assert.equal(ranked[0].application.full_name, D.SAMPLE_EDITED_NAME); assert.equal(ranked[1].application.full_name, D.SAMPLE_CHECK_NAME);
    // The edit check never moves a rank: with every check taken away, Fit and the order are the same.
    const fits = list.map((a) => [a.application.full_name, a.application.fit.scoreExact]);
    s.db.tables.document_checks = [];
    const bare = await attachDocVerifications(s.db, made.id, await fetchListingApplicants(s.db, made.id));
    assert.deepEqual(bare.map((a) => [a.application.full_name, a.application.fit.scoreExact]), fits, 'the same Fit with no edit check at all');
    s.db.tables.document_checks = checks;
    for (const f of ['lib/fitScore.js', 'lib/supabaseBridge.js']) assert.doesNotMatch(code(f), /document_checks|documentCheck|looks_edited/, `${f} reads nothing of the edit check`);
    // A second load, and two at once, make nothing more.
    assert.equal(await SAMPLE.ensureSample(s.db, s.me), null);
    s.me.sample_state = 'seeded'; assert.equal(await SAMPLE.ensureSample(s.db, s.me), null);
    assert.equal(sampleOf(s).listings.length, 1);
  } finally { s.restore(); }
});

test('two first loads at once seed one sample, and a seed that fails half way leaves nothing behind', async () => {
  const s = up();
  try {
    const [a, b] = await Promise.all([SAMPLE.ensureSample(s.db, { ...s.me }), SAMPLE.ensureSample(s.db, { ...s.me })]);
    assert.equal([a, b].filter(Boolean).length, 1, 'one of the two made it');
    assert.equal(sampleOf(s).listings.length, 1); assert.equal(sampleOf(s).apps.length, 3);
  } finally { s.restore(); }
  const t = up();
  const errors = []; const err = console.error; console.error = (...x) => errors.push(x.join(' '));
  try {
    const real = t.db.storage.from; let n = 0;
    t.db.storage.from = (bucket) => { const b = real(bucket); return { ...b, upload: (...args) => (++n === 4 ? Promise.resolve({ data: null, error: { message: 'the bucket refused' } }) : b.upload(...args)) }; };
    assert.equal(await SAMPLE.ensureSample(t.db, t.me), null);
    assert.deepEqual([sampleOf(t).listings.length, sampleOf(t).apps.length], [0, 0], 'half a sample is no sample');
    assert.equal(t.db.tables.applicant_documents.filter((d) => d.profile_id === USER.id).length, 0);
    assert.equal(t.me.sample_state, null, 'the next load tries again');
    t.db.storage.from = real;
    assert.ok(await SAMPLE.ensureSample(t.db, t.me)); assert.equal(sampleOf(t).apps.length, 3);
  } finally { console.error = err; t.restore(); }
});

test('existing accounts get no sample unless the founder adds one for a specific realtor', async () => {
  const s = up({ fresh: false });
  try {
    assert.equal(s.me.sample_state, 'none', 'an account from before the file is marked, as the file marks it');
    assert.ok(s.me.tour_seen_at, 'and is not offered the tour');
    assert.equal(await SAMPLE.ensureSample(s.db, s.me), null);
    assert.equal(sampleOf(s).listings.length, 0);
    // The founder adds one for this realtor, and only this one.
    assert.equal((await SAMPLE.addSample(s.db, 'nobody')).status, 404);
    assert.equal((await SAMPLE.addSample(s.db, USER.id)).status, 200);
    assert.equal(s.me.sample_state, 'seeded'); assert.equal(sampleOf(s).listings.length, 1); assert.equal(sampleOf(s).listings[0].profile_id, USER.id);
    assert.equal(s.db.tables.profiles.find((p) => p.id === OTHER.id).sample_state, 'none');
    assert.equal((await SAMPLE.addSample(s.db, USER.id)).status, 409, 'one sample a realtor');
    assert.match((await s.db.from('listings').insert({ profile_id: USER.id, name: 'A second sample', is_sample: true })).error.message, /listings_one_sample_per_profile/);
  } finally { s.restore(); }
});

test('removed after its confirm, the sample is gone whole and does not come back', async () => {
  const s = up();
  try {
    const before = { listings: s.db.tables.listings.length, apps: s.db.tables.applications.length, links: s.db.tables.listing_applicants.length };
    await SAMPLE.ensureSample(s.db, s.me);
    assert.equal((await route('onboarding/sample', {})).code, 400, 'the route removes only when asked to');
    const r = await route('onboarding/sample', { action: 'remove' });
    assert.equal(r.code, 200); assert.equal(r.body.removed, 1);
    assert.deepEqual([s.db.tables.listings.length, s.db.tables.applications.length, s.db.tables.listing_applicants.length], [before.listings, before.apps, before.links], 'every real row is as it was');
    assert.deepEqual([sampleOf(s).listings.length, sampleOf(s).apps.length], [0, 0]);
    assert.equal(s.db.tables.applicant_documents.filter((d) => d.profile_id === USER.id).length, 0); assert.equal(s.db.tables.document_checks.length, 0);
    assert.deepEqual(Object.keys(s.db.objects['applicant-documents'] || {}).filter((p) => p.startsWith(`${USER.id}/`)), [], 'its files left the bucket');
    assert.equal(s.me.sample_state, 'removed');
    assert.equal(await SAMPLE.ensureSample(s.db, s.me), null, 'it does not come back on the next load');
    assert.equal(sampleOf(s).listings.length, 0);
    assert.equal((await route('onboarding/sample', { action: 'remove' })).body.removed, 0, 'removing again removes nothing');
    assert.equal((await SAMPLE.addSample(s.db, USER.id)).status, 200, 'the founder can add one again');
    // Remove takes this realtor's sample rows and nothing else.
    const src = code('lib/onboarding/sample.js');
    assert.match(src, /\.from\('listings'\)\.delete\(\)\.in\('id', listingIds\)\.eq\('profile_id', profileId\)\.eq\('is_sample', true\)/);
    assert.match(src, /\.from\('applications'\)\.delete\(\)\.in\('id', appIds\)\.eq\('is_sample', true\)/);
    const ui = read('components/onboarding/SampleTag.js');
    assert.match(ui, /<button type="button" className=\{className\} onClick=/, 'a real button');
    assert.match(ui, /data-remove-sample="" data-trent="dash\.removeSample">\{REMOVE_SAMPLE\.button\}<\/button>/);
    assert.match(ui, /button: 'Remove sample listing'/); assert.match(ui, /<ConfirmSheet open=\{asking\} danger title=\{REMOVE_SAMPLE\.title\}/, 'with a confirm step');
  } finally { s.restore(); }
});

test('sample data can never email anyone: no applicant has an address, and every route that would write to a tenant, a landlord or a referee sends nothing', async () => {
  const s = up();
  try {
    const made = await SAMPLE.ensureSample(s.db, s.me);
    const list = await fetchListingApplicants(s.db, made.id);
    assert.ok(sampleOf(s).apps.every((a) => a.email === null && a.owner_token === null), 'no email address and no owner token on any sample applicant');
    assert.ok(sampleOf(s).apps.every((a) => /^416 555 01\d\d$/.test(a.phone)), 'phone numbers from the range kept for fiction');
    assert.ok(sampleOf(s).apps.every((a) => !/@/.test(String(a.prev_landlord_contact || ''))), 'and no address for a previous landlord');
    for (const a of list) {
      for (const [name, body] of [['applicants/request-documents', { linkId: a.linkId, sendEmail: true }], ['documents/ask-fresh', { linkId: a.linkId }], ['verification/ask-consent', { linkId: a.linkId }], ['references/request', { linkId: a.linkId }], ['applicants/reconsider', { linkId: a.linkId, reason: 'other' }]]) {
        const r = await route(name, body);
        assert.notEqual(r.code, 200, `${name} does not go through for ${a.application.full_name}`);
        assert.equal(s.resend.sent.length, 0, `${name}: nothing was sent`);
      }
    }
    assert.equal((await route('listings/send-report', { listingId: made.id })).code, 409, 'the report is refused as a sample');
    assert.equal(s.resend.sent.length, 0); assert.equal((s.db.tables.report_snapshots || []).length, 0, 'and no report page was made that could be shared');
  } finally { s.restore(); }
});

test('the server refuses the sample outright: no report sent or shared, no apply link, no real application added, never marked leased, never checked', async () => {
  const s = up();
  try {
    const made = await SAMPLE.ensureSample(s.db, s.me);
    // Even with everything a real send would need: a landlord's address, a signing name, credits and a consent.
    await s.db.from('listings').update({ landlord_email: 'owner@mail.ca', landlord_name: 'An Owner' }).eq('id', made.id);
    s.me.report_signature = 'Sarah Chen'; s.me.full_name = 'Sarah Chen';
    await C.grantCredits(s.db, { profileId: USER.id, amount: 5, days: 90 });
    const list = await fetchListingApplicants(s.db, made.id);
    await giveConsent(s.db, list[0].application.id);
    const before = JSON.stringify([s.db.tables.listings.find((l) => l.id === made.id), s.db.tables.listing_applicants.filter((k) => k.listing_id === made.id), s.db.tables.credit_ledger]);
    const get = async (name, query) => { const h = (await import(`../pages/api/${name}.js`)).default; const res = fakeRes(); await h(fakeReq({ method: 'GET', query }), res); return res; };
    for (const [what, r, line] of [
      ['send-report', await route('listings/send-report', { listingId: made.id }), D.SAMPLE_LINES.send],
      ['report-text', await route('listings/report-text', { listingId: made.id }), D.SAMPLE_LINES.send],
      ['report-pdf', await get('listings/report-pdf', { listingId: made.id }), D.SAMPLE_LINES.send],
      ['invite', await route('listings/invite', { listingId: made.id }), D.SAMPLE_LINES.share],
      ['invite, a new link', await route('listings/invite', { listingId: made.id, regenerate: true }), D.SAMPLE_LINES.share],
      ['add-applicant', await route('listings/add-applicant', { listingId: made.id, applicationNumber: 'RL-2026-TEST-A1A1' }), D.SAMPLE_LINES.add],
      ['status, leased', await route('listings/status', { listingId: made.id, status: 'rented', rentedLinkId: list[0].linkId, notify: true }), D.SAMPLE_LINES.leased],
      ['status, closed', await route('listings/status', { listingId: made.id, status: 'closed' }), D.SAMPLE_LINES.leased],
      ['verification/request', await route('verification/request', { linkId: list[0].linkId }), D.SAMPLE_LINES.check],
    ]) {
      assert.equal(r.code, 409, `${what}: refused`); assert.deepEqual(r.body, { error: line, code: 'sample' }, `${what}: with the plain line`);
    }
    assert.equal(s.resend.sent.length, 0, 'nothing was sent to anyone');
    assert.equal((s.db.tables.report_snapshots || []).length, 0, 'no report page exists to share');
    assert.equal(s.db.tables.verification_checks.length, 0); assert.equal((await C.creditSummary(s.db, USER.id)).balance, 5, 'no credit moved');
    assert.equal(JSON.stringify([s.db.tables.listings.find((l) => l.id === made.id), s.db.tables.listing_applicants.filter((k) => k.listing_id === made.id), s.db.tables.credit_ledger]), before, 'and the sample is exactly as it was: no link, not leased, nobody added');
    // A real listing of the same realtor is refused nothing.
    assert.equal((await route('listings/invite', { listingId: 'L2' })).code, 200);
    assert.deepEqual(D.sampleRefusal('send'), { status: 409, body: { error: D.SAMPLE_LINES.send, code: 'sample' } });
    // Each refusal comes before the route does anything else with the listing.
    for (const [file, after] of [['listings/send-report', 'ctx.active.length === 0'], ['listings/report-text', 'ctx.active.length === 0'], ['listings/report-pdf', 'ctx.active.length === 0'], ['listings/invite', 'crypto.'], ['listings/add-applicant', 'archivedById('], ['listings/status', 'let winner = null;'], ['verification/request', 'await requestCheck(']]) {
      const src = code(`pages/api/${file}.js`); const at = src.indexOf('if (isSampleListing(');
      assert.ok(at > 0 && at < src.indexOf(after, src.indexOf('export default')), `${file}: the sample is refused before ${after}`);
    }
    // The edit check's own button says it is a sample, and opens no confirm.
    assert.match(read('components/documentCheck/EditCheck.js'), /if \(isSampleApplicant\(applicant\)\) \{ setSampleLine\(SAMPLE_LINES\.fresh\); return; \} setSheet\(true\);/);
  } finally { s.restore(); }
});

test('sample data never spends a credit and never enters the Checks queue', async () => {
  const s = up();
  const errors = []; const err = console.error; console.error = (...x) => errors.push(x.join(' '));
  try {
    const made = await SAMPLE.ensureSample(s.db, s.me);
    await C.grantCredits(s.db, { profileId: USER.id, amount: 5, days: 90 });
    const list = await fetchListingApplicants(s.db, made.id);
    for (const a of list) {
      await giveConsent(s.db, a.application.id); // even with a consent in force and credits to spend
      const r = await route('verification/request', { linkId: a.linkId });
      assert.notEqual(r.code, 200, `no check for ${a.application.full_name}`);
    }
    assert.equal(s.db.tables.verification_checks.length, 0, 'no check row');
    assert.deepEqual(s.db.tables.credit_ledger.map((x) => [x.reason, x.delta]), [['grant', 5]], 'no credit moved');
    assert.equal((await C.creditSummary(s.db, USER.id)).balance, 5);
    assert.deepEqual((await openChecks(s.db)).checks, [], 'the founder\'s queue is empty');
    // The seed itself wrote nothing to the ledger, the checks, the consents it did not ask for, or the timeline.
    assert.doesNotMatch(code('lib/onboarding/sample.js'), /credit_ledger|verification_|recordEvent|emails\.send|Resend/);
    // The finished check the second sample applicant shows is made on the page, never stored,
    // and is exactly what a realtor reads of a real one.
    const now = Date.parse('2026-12-14T15:00:00Z');
    const shown = D.sampleCheck(now);
    const check = { id: D.SAMPLE_CHECK_ID, status: 'done', reason: null, employer_phone_source: 'independent', landlord_phone_source: 'applicant', requested_at: shown.requestedAt, finished_at: shown.finishedAt };
    const answers = shown.parties.flatMap((p) => p.answers.map((a) => ({ check_id: check.id, party: p.party, question: a.key, answer: { Yes: 'yes', 'Full time': 'full_time' }[a.answer] || a.answer })));
    const attempts = ['employer', 'landlord'].map((party) => ({ check_id: check.id, party, outcome: 'reached', attempted_at: check.finished_at }));
    assert.deepEqual(shown, checkForRealtor(check, answers, attempts), 'the same shape, built from the same parts');
    assert.equal(shown.status, 'done'); assert.equal(D.SAMPLE_CHECK_NAME, 'Casey Example'); assert.equal(D.SAMPLE_EDITED_NAME, 'Jordan Sample');
    assert.doesNotMatch(JSON.stringify(shown), /\$|\bsalary\b|\bincome\b|pay stub|letter/i, 'no amount, no kind of income and no document type in it');
  } finally { console.error = err; s.restore(); }
});

test('sample records never count in metrics: the KPIs, the office overview and the pilot numbers read as if the sample were not there', async () => {
  const s = up();
  try {
    // A real realtor with a real email, so the KPI scope counts them at all.
    s.me.email = 'sarah@harbourhomes.ca';
    for (const a of s.db.tables.applications) a.email = String(a.email).replace('@example.com', '@mail.ca');
    const kpi = async () => { const { data } = await loadKpiData(s.db); const sc = K.scope(data); return { data, links: sc.links.map((k) => k.id).sort(), listings: [...sc.owner.keys()].sort(), events: sc.events.length }; };
    const before = await kpi(); const overviewBefore = await loadOverview(); const pilotBefore = await M.loadPilotMetrics(s.db);
    assert.ok(before.links.length > 0, 'the realtor has real applications that count');
    const made = await SAMPLE.ensureSample(s.db, s.me);
    const after = await kpi();
    assert.ok(after.data.listings.some((l) => l.id === made.id && l.is_sample === true), 'the reader sees the sample listing and its mark');
    assert.deepEqual(after.links, before.links, 'KPIs: no sample applicant is counted');
    assert.deepEqual(after.listings, before.listings, 'KPIs: the sample listing is not a listing that counts');
    assert.equal(after.events, before.events);
    assert.equal(K.isSampleListing(made), true); assert.equal(K.isSampleListing({ id: 'L1' }), false); assert.equal(K.isSampleListing(null), false);
    // Without the mark the very same rows would have counted: the exclusion is the mark, nothing else.
    const unmarked = K.scope({ ...after.data, listings: after.data.listings.map((l) => ({ ...l, is_sample: false })) });
    assert.equal(unmarked.links.length, before.links.length + 3, 'three applicants with no email read as real ones without it');
    // The office overview (the Realtors page and its counts).
    const overview = await loadOverview();
    const mine = (o) => o.realtors.find((r) => r.id === USER.id);
    assert.equal(overview.counts.listings, overviewBefore.counts.listings); assert.equal(mine(overview).listings, mine(overviewBefore).listings); assert.equal(mine(overview).applications, mine(overviewBefore).applications);
    assert.equal(mine(overview).lastActivity, mine(overviewBefore).lastActivity, 'the sample is not activity');
    assert.match(code('lib/adminData.js'), /\.select\('id', \{ count: 'exact', head: true \}\)\.eq\('is_sample', false\)/, 'the application count leaves sample applications out');
    // The pilot numbers: nothing of the sample is in the ledger or the checks they read.
    assert.deepEqual(await M.loadPilotMetrics(s.db), pilotBefore);
    // Marked rented by hand in the database, its move still counts for nothing.
    s.db.tables.application_events = [{ id: 'ev1', listing_applicant_id: s.db.tables.listing_applicants.find((k) => k.listing_id === made.id).id, from_state: 'submitted', to_state: 'accepted', created_at: new Date().toISOString() }];
    assert.equal((await kpi()).events, before.events, 'a move on a sample applicant is not a rental');
  } finally { s.restore(); }
});

test('the database keeps a sample a sample: the mark never changes, and a real application never sits on it', async () => {
  const s = up();
  try {
    const made = await SAMPLE.ensureSample(s.db, s.me);
    assert.match((await s.db.from('listings').update({ is_sample: false }).eq('id', made.id)).error.message, /is_sample never changes/);
    assert.match((await s.db.from('listings').update({ is_sample: true }).eq('id', 'L1')).error.message, /is_sample never changes/);
    assert.match((await s.db.from('applications').update({ is_sample: false }).eq('id', sampleOf(s).apps[0].id)).error.message, /is_sample never changes/);
    assert.match((await s.db.from('listing_applicants').insert({ listing_id: made.id, application_id: 'A1' })).error.message, /sits only on a sample listing/);
    assert.match((await s.db.from('listing_applicants').insert({ listing_id: 'L1', application_id: sampleOf(s).apps[0].id })).error.message, /sits only on a sample listing/);
    assert.equal((await s.db.from('listings').update({ name: 'Sample listing, renamed' }).eq('id', made.id)).error, null, 'everything else of it can be edited');
    // The real file says the same (scripts/verify-migrations.mjs proves each on a real Postgres).
    const sql = read('db/039-pilot-onboarding.sql');
    for (const name of ['listings_sample_mark_keep', 'applications_sample_mark_keep', 'listing_applicants_sample_link_check', 'verification_checks_sample_never_checked', 'listings_one_sample_per_profile']) assert.ok(sql.includes(name), name);
  } finally { s.restore(); }
});

test('everything of the sample is synthetic, and every file says so', async () => {
  const profile = { id: 'p1', province: 'BC' };
  const now = Date.parse('2026-12-14T15:00:00Z');
  const listing = D.sampleListing(profile, now);
  assert.match(listing.address, /^12 Example Street, Unit 3, Vancouver$/); assert.equal(D.sampleListing({ id: 'p', province: 'ON' }).address, '12 Example Street, Unit 3, Toronto');
  const people = D.sampleApplicants(profile, { now, numbers: ['RL-2026-AAAA-AAAA', 'RL-2026-BBBB-BBBB', 'RL-2026-CCCC-CCCC'] });
  assert.deepEqual(people.map((p) => p.key), ['strong', 'middle', 'light']);
  for (const p of people) {
    assert.match(p.application.full_name, /Sample|Example|Placeholder/); assert.match(p.application.employer, /Sample|Example|Placeholder/);
    assert.equal(p.application.is_sample, true); assert.equal(p.application.email, null);
    // Nothing the listing form may not screen on, and no kind of income.
    assert.doesNotMatch(JSON.stringify(p.application), /gender|\bage\b|date_of_birth|religion|race|disab|family|marital|income_source|incomeKind/i);
    for (const f of p.files) {
      const bytes = await F[f.maker](f.input);
      assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-'); assert.ok(bytes.length > 800 && bytes.length < 20000);
    }
  }
  // The two credit reports, read by the real edit check: the first applicant's was saved over by
  // an editor, the second's is clean.
  const [edited, clean] = [people[0], people[1]].map((p) => p.files.find((f) => f.kind === 'credit report'));
  assert.equal(clean.input.edited, false); assert.equal(edited.input.edited, true);
  assert.equal(people[2].files.some((f) => f.kind === 'credit report'), false, 'the third applicant sent none');
  const ask = async (f, p) => checkCreditReport({ bytes: await F[f.maker](f.input), mime: 'application/pdf', applicant: { name: p.application.full_name, address: p.application.prev_address }, read: { name: p.application.full_name, reportDate: f.input.reportDate, addressMatches: true }, now: new Date(now) });
  const [cleanAnswer, editedAnswer] = [await ask(clean, people[1]), await ask(edited, people[0])];
  assert.equal(cleanAnswer.result, 'no_signs'); assert.equal(editedAnswer.result, 'looks_edited');
  // The edited sample report is the edited test report's own recipe (tests/fixtures/creditReports/
  // resaved.pdf: a report saved again by an editor), made with the sample's synthetic name so the
  // app can make it where no test file ships. The edit check gives both the same answer.
  const fixture = await checkCreditReport({ bytes: readFileSync(new URL('./fixtures/creditReports/resaved.pdf', import.meta.url)), mime: 'application/pdf', applicant: { name: '', address: '' }, read: null, now: new Date(now) });
  assert.equal(fixture.result, 'looks_edited'); assert.deepEqual(editedAnswer.reasons, fixture.reasons); assert.deepEqual(editedAnswer.reasons, ['saved_again']);
  assert.equal(F.SAMPLE_BUREAU, 'Sample Bureau');
  const files = read('lib/onboarding/sampleFiles.js');
  assert.equal((files.match(/Sample document\. Not a real person/g) || []).length, 3, 'each of the three kinds of file says it is a sample');
  assert.doesNotMatch(code('lib/onboarding/sampleFiles.js') + code('lib/onboarding/sampleData.js'), /Equifax|TransUnion|Adobe|@[a-z]+\.(com|ca)/i, 'no real bureau, product or address');
});

test('the tag: Sample on the listing, every applicant and every report, in a style that is no status and no verified label', () => {
  const tag = read('components/onboarding/SampleTag.js');
  const el = tag.slice(tag.indexOf('export function SampleTag'), tag.indexOf('export function SampleNote'));
  assert.match(el, /data-sample-tag=""/); assert.match(el, /\{SAMPLE_TAG\}/); assert.equal(D.SAMPLE_TAG, 'Sample');
  assert.match(el, /border: `1px dashed \$\{C\.inkMute\}`/); assert.match(el, /borderRadius: 4/); assert.match(el, /background: 'transparent'/);
  assert.doesNotMatch(el, /C\.red|C\.inst|C\.done|C\.danger|Icon|TickMeter|StatusPills|rl-pill|R\.pill/, 'no red, no ink surface, no tick, no icon and not a pill');
  // Where it is drawn.
  assert.match(read('components/dashboard/ListingCard.js'), /\{sample \? <p className="lc-sample"><SampleTag \/><\/p> : null\}/, 'on the listing card, in its own spot');
  assert.doesNotMatch(read('components/dashboard/ListingCard.js'), /lc-link">[^<]*<SampleTag|lc-facts[^>]*>[^<]*<SampleTag|lc-status[^>]*>[^<]*<SampleTag/, 'never in the address, the facts or the status');
  assert.match(read('components/dashboard/ListingsTable.js'), /x\.samples && x\.samples\.has\(r\.id\) \? <SampleTag/, 'in the compact table');
  const view = read('components/dashboard/ListingView.js');
  assert.match(view, /\{isSampleApplicant\(a\) \? <SampleTag \/> : null\}/, 'on every applicant');
  assert.match(view, /data-sample-banner=""/); assert.match(view, />Landlord\{sample \? <SampleTag \/> : null\}<\/h2>/, 'on the report\'s card');
  assert.match(view, /<div data-sample-check="">\s*<p[^>]*><SampleTag \/><\/p>\s*<CheckResult/, 'and over the sample check');
  const sheet = read('components/dashboard/SendReportSheet.js');
  assert.match(sheet, /<h3 className="srs-title">Sample report<\/h3>/); assert.match(sheet, /<p><SampleTag \/><\/p>/, 'on the report itself');
  assert.match(sheet, /if \(isSampleListing\(listing\)\) return; \/\/ a sample is never sent/);
  // Its send and share buttons say plainly that it is a sample.
  for (const k of ['send', 'share', 'check', 'fresh', 'leased', 'add']) { assert.match(D.SAMPLE_LINES[k], /^This is (the sample listing|a sample applicant), so /); assert.doesNotMatch(D.SAMPLE_LINES[k], /[—–]| - |Ontario|\bBC\b/); }
  assert.match(view, /if \(sample\) \{ setSampleNote\(SAMPLE_LINES\.send\); return; \}\n    setPdfBusy/); assert.match(view, /if \(sample\) \{ setSampleNote\(SAMPLE_LINES\.send\); return; \}\n    setTextBusy/);
  assert.match(view, /onClick=\{\(\) => setSampleNote\(SAMPLE_LINES\.share\)\} data-sample-share=""/);
  assert.match(view, /const getInvite = async \(regenerate = false\) => \{\n    if \(sample\) \{ setSampleNote\(SAMPLE_LINES\.share\); return; \}/, 'no button of the page makes the sample an apply link');
  assert.match(read('components/dashboard/HomeView.js'), /onSample=\{\(kind\) => setSampleNote\(SAMPLE_LINES\[kind\] \|\| ''\)\}/);
});

test('before db/039 has run there is no sample: nothing is seeded, nothing crashes, and the server says so once', async () => {
  const s = up({ on: false });
  const warned = []; const warn = console.warn; console.warn = (...a) => warned.push(a.join(' '));
  try {
    assert.ok(!('sample_state' in s.me));
    assert.equal(onboardingReady(s.me), false); assert.equal(onboardingReady(s.me), false);
    assert.equal(await SAMPLE.ensureSample(s.db, s.me), null, 'a row with no sample_state is not a new account');
    assert.equal(s.db.tables.listings.filter((l) => l.is_sample).length, 0);
    assert.equal((await SAMPLE.addSample(s.db, USER.id)).status, 503);
    assert.equal((await route('onboarding/sample', { action: 'remove' })).code, 503);
    assert.equal((await route('onboarding/tour', {})).code, 503); assert.equal((await route('onboarding/screening', { tool: 'certn' })).code, 503);
    const { data } = await loadKpiData(s.db); assert.ok(data.listings.length > 0 && data.listings.every((l) => l.is_sample === false), 'the KPI reader reads on without the column');
    assert.ok((await loadOverview()).counts.listings > 0, 'and so does the office overview');
    assert.equal(warned.filter((w) => /\[onboarding\] columns not set up \(run db\/039-pilot-onboarding\.sql\)/.test(w)).length, 1, 'one clear line');
    const page = read('pages/dashboard.js');
    assert.match(page, /if \(profile && onboardingReady\(finalProfile\) && process\.env\.SUPABASE_SERVICE_ROLE_KEY\) \{/, 'the dashboard does none of it before the file');
    assert.match(page, /if \(firstLoad \|\| readPilotCookie\(ctx\.req\)\) \{/, 'and an ordinary load reads nothing more');
  } finally { console.warn = warn; s.restore(); }
});
