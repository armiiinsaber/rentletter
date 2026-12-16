// Before you apply (lib/prescreen.js, components/apply/Prescreen.js, pages/apply/[token].js,
// pages/api/generate.js, pages/api/applications/mirror.js, db/040-prescreen.sql): the tenant
// answers the listing's own terms with Yes or No before the application starts.
//   what is asked   the listing's terms, the five of them at most, and nothing about the tenant
//   a No            never blocks: the application is made exactly as with a Yes
//   the rank        never reads an answer: Fit is the same whatever was answered
//   the landlord    never reads an answer: not the snapshot, the page, the pasted text or the PDF
//   the realtor     reads which terms were confirmed and which were not, as plain lines
//   before db/040   the application is still made, nothing is kept, the server says so once
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);
import { clockAt } from './helpers/clockAt.mjs';
import { installFakeStack, fakeReq, fakeRes } from './helpers/fakeStack.mjs';
import { installPrescreen } from './helpers/fakePrescreen.mjs';
import { tables, USER, INVITE_TOKEN, NOW } from './routes/fixture.mjs';

const P = await import('../lib/prescreen.js');
const generate = (await import('../pages/api/generate.js')).default;
const tag = (await import('../pages/api/invite/tag.js')).default;
const mirror = (await import('../pages/api/applications/mirror.js')).default;
const { inviteFromRow } = await import('../lib/inviteResolve.js');
const { computeFit } = await import('../lib/fitScore.js');
const { buildSnapshot, forLandlordPage } = await import('../lib/reportSnapshot.js');
const { reportText } = await import('../lib/reportText.js');
const { reportLines, buildLandlordReportPdf } = await import('../lib/landlordReportPdf.js');
const { fetchListingApplicants } = await import('../lib/supabaseBridge.js');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const ROOT = new URL('../', import.meta.url);
const src = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const code = (p) => src(p).split('\n').filter((l) => !/^\s*(\/\/|\{\/\*|\*)/.test(l)).join('\n');
const call = async (handler, body, ip) => { const res = fakeRes(); await handler(fakeReq({ body, ip }), res); return res; };
const until = async (fn, tries = 100) => { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 5)); } return null; };
const FORM = { inviteToken: INVITE_TOKEN, fullName: 'Test Person', email: 'tenant@example.com', phone: '416 555 0199', ageConfirmed: true, jobTitle: 'Nurse', employer: 'Northwind Sample Clinic Inc.', yearsAtJob: '3', annualIncome: '90000', previousAddress: '1 Old St', yearsAtPrevious: '2', previousLandlordName: 'A. Owner', currentRent: '2100', moveInDate: '2026-11-01', numberOfOccupants: '1', smoker: 'no', pets: '', reference1Name: 'R One', reference1Relationship: 'Manager', reference1Contact: '416 555 0100' };
const UNIT = { monthlyRent: 2600, availableNow: false, availableFrom: '2027-02-01', leaseMonths: 12, allowsPets: 'restricted', petsNote: 'One cat', allowsSmoking: 'no' };
const TODAY = '2026-12-16';
const ALL = ['moveIn', 'lease', 'rent', 'pets', 'smoking'];
const answersOf = (value) => Object.fromEntries(ALL.map((k) => [k, value]));
// The words of every ground a landlord may not screen on, and of anything else about the person.
const PERSONAL = /\b(age|aged|old|born|birth|gender|sex|male|female|married|marital|single|spouse|partner|family|famil\w+|child\w*|kids?|baby|pregnan\w*|race|racial|ethnic\w*|origin|ancestry|citizen\w*|immigra\w*|nationalit\w*|country|religio\w*|creed|faith|disab\w*|handicap\w*|health|medical|income|salary|job|employ\w*|welfare|assistance|benefits?|orientation|criminal|record|conviction)\b/i;

test('what is asked: the listing\'s own terms, the five of them at most, each only where the listing has it', () => {
  assert.deepEqual([...P.PRESCREEN_KEYS], ALL);
  const terms = P.termsFromUnit(UNIT, { today: TODAY });
  assert.deepEqual(terms.map((t) => t.key), ALL, 'in the fixed order');
  assert.deepEqual(terms.map((t) => t.label), ['Move in date', 'Lease length', 'Monthly rent', 'Pets', 'Smoking']);
  assert.equal(terms[0].value, 'Available Feb 1'); assert.equal(terms[1].value, '12 months'); assert.equal(terms[2].value, '$2,600 a month');
  assert.equal(terms[3].value, 'Pets allowed with restrictions: One cat'); assert.equal(terms[4].value, 'No smoking');
  // A term the listing does not have is not asked.
  assert.deepEqual(P.termsFromUnit({ monthlyRent: '2,600' }, { today: TODAY }).map((t) => t.key), ['rent']);
  assert.deepEqual(P.termsFromUnit({ monthlyRent: 0, leaseMonths: 0, allowsPets: null, allowsSmoking: '' }, { today: TODAY }), []);
  assert.deepEqual(P.termsFromUnit(null), []); assert.deepEqual(P.termsFromUnit({}), []);
  assert.equal(P.termsFromUnit({ availableNow: true }, { today: TODAY })[0].value, 'Available now');
  assert.equal(P.termsFromUnit({ leaseMonths: 1 }, { today: TODAY })[0].value, '1 month');
  assert.equal(P.termsFromUnit({ allowsPets: 'yes' }, { today: TODAY })[0].value, 'Pets allowed');
  assert.equal(P.termsFromUnit({ allowsSmoking: 'outdoor' }, { today: TODAY })[0].value, 'Smoking outdoors only');
  // Nothing else on the unit becomes a question, whatever it holds.
  const noisy = P.termsFromUnit({ ...UNIT, bedrooms: '2', occupants: 4, incomeSource: 'x', notes: 'family of four', criteria: { minIncome: 90000 } }, { today: TODAY });
  assert.deepEqual(noisy, terms);
  // The unit an invite link answers with carries the lease length from the listing's own row.
  const unit = inviteFromRow({ ...tables().listings[0], dens: 0, lease_term_months: 12, possession_date: '2027-02-01' }, { full_name: 'Sarah Chen' }).unit;
  assert.equal(unit.leaseMonths, 12);
  assert.deepEqual(P.termsFromUnit(unit, { today: TODAY }).map((t) => t.key), ['moveIn', 'lease', 'rent', 'pets', 'smoking']);
  assert.equal(inviteFromRow({ ...tables().listings[0], dens: 0 }, {}).unit.leaseMonths, null, 'a listing with no lease length asks nothing about one');
  assert.deepEqual(P.termsFromUnit(inviteFromRow({ ...tables().listings[0], lease_term_months: 12 }, {}).unit, { today: TODAY }).map((t) => t.key), ['rent', 'pets', 'smoking'], 'a row from before db/030 carries no lease length and no move in date');
});

test('nothing personal: no word of the step, a label, a term or the realtor\'s line touches a protected ground, and there is no free text', () => {
  const said = [P.PRESCREEN_COPY.step, P.PRESCREEN_COPY.heading, P.PRESCREEN_COPY.lead, P.PRESCREEN_COPY.yes, P.PRESCREEN_COPY.no, P.PRESCREEN_COPY.stillApply, P.PRESCREEN_COPY.start, P.PRESCREEN_COPY.unanswered,
    ...Object.values(P.PRESCREEN_COPY.labels), ...Object.values(P.PRESCREEN_COPY.names),
    ...P.termsFromUnit({ ...UNIT, petsNote: '' }, { today: TODAY }).map((t) => t.value), ...P.termsFromUnit({ availableNow: true, allowsPets: 'yes', allowsSmoking: 'yes' }, { today: TODAY }).map((t) => t.value),
    ...P.prescreenView({ terms: ALL.map((key, i) => ({ key, value: 'x', answer: i % 2 ? 'no' : 'yes' })) }).lines];
  assert.ok(said.length > 25);
  for (const line of said) {
    assert.doesNotMatch(line, PERSONAL, line); assert.doesNotMatch(line, /[–—]|\w - \w/, line); assert.doesNotMatch(line, /Ontario|British Columbia|\bBC\b/, line);
  }
  assert.equal(P.PRESCREEN_COPY.step, 'Before you apply'); assert.equal(P.PRESCREEN_COPY.stillApply, 'You can still apply, the realtor will see this.');
  assert.deepEqual([P.PRESCREEN_COPY.yes, P.PRESCREEN_COPY.no], ['Yes', 'No']);
  // The step: real Yes and No buttons, and no field of any kind to type in.
  const step = src('components/apply/Prescreen.js');
  assert.doesNotMatch(step, /<input|<textarea|<select|contentEditable|<a\s|textDecoration|underline/, 'no free text, no link, no underlined action');
  assert.equal((step.match(/<button\b/g) || []).length, 3, 'Yes, No and Start my application');
  assert.match(step, /<button type="button" data-prescreen-yes="" aria-pressed=\{a === YES\} onClick=\{\(\) => onAnswer\(t\.key, YES\)\}/); assert.match(step, /<button type="button" data-prescreen-no="" aria-pressed=\{a === NO\} onClick=\{\(\) => onAnswer\(t\.key, NO\)\}/);
  assert.doesNotMatch(code('components/apply/Prescreen.js'), PERSONAL, 'nor does its code name one');
  assert.doesNotMatch(step, /C\.red|redFill|C\.danger/, 'a No is not an error and is not marked as one');
  // Whatever the browser sends, a Yes or a No for a known term is all that is kept.
  assert.deepEqual(P.cleanAnswers({ rent: 'yes', pets: 'no', lease: 'maybe', smoking: 'I have two kids', moveIn: true, age: 'yes', family: 'no', note: 'free text', __proto__: { rent: 'no' } }), { rent: 'yes', pets: 'no' });
  for (const junk of [null, undefined, 'yes', 7, ['yes'], []]) assert.deepEqual(P.cleanAnswers(junk), {});
  const record = P.prescreenRecord(P.prescreenStamp({ rent: 'yes', smoking: 'no', extra: 'text' }, 'tok', NOW), P.termsFromUnit(UNIT, { today: TODAY }), 'tok');
  assert.deepEqual(record.terms, [{ key: 'rent', value: '$2,600 a month', answer: 'yes' }, { key: 'smoking', value: 'No smoking', answer: 'no' }]);
  assert.deepEqual(Object.keys(record).sort(), ['at', 'terms', 'v'], 'the stored record holds the terms and the moment, and nothing else');
});

test('a No never blocks: every term answered lets the tenant go on, whatever the answers', () => {
  const terms = P.termsFromUnit(UNIT, { today: TODAY });
  // Every mix of Yes and No over the five terms.
  for (let mask = 0; mask < 32; mask++) {
    const answers = Object.fromEntries(ALL.map((k, i) => [k, mask & (1 << i) ? 'no' : 'yes']));
    assert.equal(P.canContinue(terms, answers), true, JSON.stringify(answers));
    assert.equal(P.anyNo(terms, answers), mask !== 0);
  }
  assert.equal(P.canContinue, P.allAnswered, 'going on asks only that each term has an answer');
  assert.equal(P.canContinue(terms, { ...answersOf('no'), rent: undefined }), false, 'a term with no answer is asked for');
  assert.equal(P.canContinue(terms, {}), false); assert.equal(P.canContinue([], {}), true, 'a listing with no terms asks nothing');
  // The page: the step stands before the form only until it is answered, the answers ride with the
  // application, and nothing of the page or the step reads an answer to stop anything.
  const page = src('pages/apply/[token].js');
  assert.match(page, /const beforeApplying = terms\.length > 0 && !prescreen\.started;/);
  assert.match(page, /prescreen: prescreen\.started \? cleanAnswers\(prescreen\.answers\) : undefined/);
  assert.doesNotMatch(code('pages/apply/[token].js'), /anyNo|=== NO\b|=== 'no' && prescreen|prescreen\.answers\.\w+ ===/, 'the page never reads what was answered');
  const step = src('components/apply/Prescreen.js');
  assert.match(step, /\{anyNo\(terms, answers\) \? <p role="status" className="mp-note" data-prescreen-still=""/, 'a No says one plain line');
  assert.match(step, /const ready = allAnswered\(terms, answers\);\n\s*const start = \(\) => \{ if \(!ready\) \{ setTried\(true\); return; \} onStart\(\); \};/, 'the button goes on once each term has an answer');
  assert.doesNotMatch(step, /disabled/, 'no button of the step is ever switched off');
  assert.doesNotMatch(step, /disabled=\{[^}]*anyNo/, 'and is never held back by a No');
});

test('a No still applies: the submit route makes the same application whatever was answered, and keeps Yes and No only', async (tc) => {
  clockAt(tc, NOW + 30 * 60 * 1000);
  const s = installFakeStack({ tables: tables(), user: null, env: { RESEND_API_KEY: 're_fake' } });
  installPrescreen(s, { on: true });
  s.kv.values[`linvite:${INVITE_TOKEN}`] = { realtorName: 'Sarah Chen', listingName: '210 Carlaw Ave, Unit 4', unit: { monthlyRent: '2600' }, submissionCount: 0 };
  Object.assign(s.db.tables.listings.find((l) => l.id === 'L1'), { dens: 0, lease_term_months: 12 });
  try {
    const made = {};
    for (const [name, prescreen] of [['none', undefined], ['yes', answersOf('yes')], ['no', answersOf('no')], ['junk', { rent: 'no', note: 'my family', age: 44 }]]) {
      const g = await call(generate, { ...FORM, email: `${name}@example.com`, prescreen });
      assert.equal(g.code, 200, `${name}: ${JSON.stringify(g.body)}`);
      const stored = await until(() => s.kv.values[`app:${g.body.applicationNumber}`]);
      assert.ok(stored, `${name}: the application is stored`);
      made[name] = { number: g.body.applicationNumber, stored };
      assert.equal((await call(tag, { token: INVITE_TOKEN, applicationNumber: g.body.applicationNumber })).code, 200, name);
      const m = await call(mirror, { token: INVITE_TOKEN, applicationNumber: g.body.applicationNumber });
      assert.equal(m.code, 200, name); assert.equal(m.body.mirrored, true); assert.equal(m.body.linked, true, `${name}: on the realtor's listing`);
    }
    // The stored application is the same but for the answers themselves.
    const bare = (r) => { const { prescreen, applicationNumber, ownerToken, createdAt, email: sentTo, tenant, ...rest } = r; const { email, ...who } = tenant || {}; return JSON.stringify({ ...rest, who }); };
    for (const name of ['yes', 'no', 'junk']) assert.equal(bare(made[name].stored), bare(made.none.stored), `${name}: the same application`);
    assert.equal(made.none.stored.prescreen, null);
    assert.deepEqual(made.yes.stored.prescreen.answers, answersOf('yes')); assert.deepEqual(made.no.stored.prescreen.answers, answersOf('no'));
    assert.deepEqual(made.junk.stored.prescreen.answers, { rent: 'no' }, 'no text and no unknown term is kept');
    assert.equal(made.no.stored.prescreen.invite, INVITE_TOKEN);
    // The row: each of the listing's own terms, in the listing's words as the server reads them.
    const row = (name) => s.db.tables.applications.find((a) => a.application_number === made[name].number);
    assert.equal(row('none').prescreen ?? null, null);
    assert.deepEqual(row('no').prescreen.terms, [{ key: 'lease', value: '12 months', answer: 'no' }, { key: 'rent', value: '$2,600 a month', answer: 'no' }, { key: 'pets', value: 'Pets allowed with restrictions', answer: 'no' }, { key: 'smoking', value: 'No smoking', answer: 'no' }], 'a term the listing does not have (a move in date) is not kept, though it was answered');
    assert.deepEqual(row('yes').prescreen.terms.map((t) => t.answer), ['yes', 'yes', 'yes', 'yes']);
    assert.deepEqual(row('junk').prescreen.terms, [{ key: 'rent', value: '$2,600 a month', answer: 'no' }]);
    assert.doesNotMatch(JSON.stringify(s.db.tables.applications.map((a) => a.prescreen)), /family|44|note/);
    // The four rows are the same row otherwise: a No changed nothing else about the application.
    const rest = (a) => { const { id, prescreen, application_number, owner_token, email, created_at, updated_at, ...r } = a; return JSON.stringify(r); };
    for (const name of ['yes', 'no', 'junk']) assert.equal(rest(row(name)), rest(row('none')), `${name}: the same row`);
    // What the realtor reads: the record arrives with the applicant, and says both lines.
    const list = await fetchListingApplicants(s.db, 'L1');
    const seen = (name) => P.prescreenView(list.find((a) => a.application.application_number === made[name].number).application.prescreen);
    assert.deepEqual(seen('yes').lines, ['Confirmed before applying: the lease length, the monthly rent, the pets rule and the smoking rule.']);
    assert.deepEqual(seen('no').lines, ['Did not confirm: the lease length, the monthly rent, the pets rule and the smoking rule.']);
    assert.equal(seen('none'), null, 'an application with no answers says nothing');
    // No owner token rides along.
    assert.ok(list.every((a) => a.application.owner_token === undefined));
  } finally { s.restore(); }
});

test('the answers are kept only for the invite link they were given under, and the terms come from the listing, never the browser', () => {
  const terms = P.termsFromUnit(UNIT, { today: TODAY });
  const stamp = P.prescreenStamp({ rent: 'no', lease: 'yes' }, 'tok-a', NOW);
  assert.deepEqual(stamp, { v: 1, at: new Date(NOW).toISOString(), invite: 'tok-a', answers: { lease: 'yes', rent: 'no' } });
  assert.equal(P.prescreenStamp({}, 'tok-a', NOW), null); assert.equal(P.prescreenStamp({ rent: 'yes' }, '', NOW), null);
  assert.equal(P.prescreenRecord(stamp, terms, 'tok-b'), null, 'another link: nothing kept');
  assert.equal(P.prescreenRecord(stamp, [], 'tok-a'), null); assert.equal(P.prescreenRecord(null, terms, 'tok-a'), null);
  // A stamp that carries wording of its own is ignored: the value is the listing's.
  const forged = { ...stamp, terms: [{ key: 'rent', value: '$1 a month', answer: 'yes' }], answers: { rent: 'no', value: '$1' } };
  assert.deepEqual(P.prescreenRecord(forged, terms, 'tok-a').terms, [{ key: 'rent', value: '$2,600 a month', answer: 'no' }]);
  const m = src('pages/api/applications/mirror.js');
  assert.match(m, /const record = prescreenRecord\(app\.prescreen, termsFromUnit\(inviteFromRow\(found\.row, found\.profile\)\.unit\), token\);/, 'the terms are read from the listing\'s own row');
  assert.match(src('pages/api/generate.js'), /prescreen: prescreenStamp\(prescreen, inviteToken\)/);
});

test('the realtor\'s line: which terms were confirmed and which were not, in plain words', () => {
  const rec = (answers) => P.prescreenRecord(P.prescreenStamp(answers, 't', NOW), P.termsFromUnit(UNIT, { today: TODAY }), 't');
  assert.deepEqual(P.prescreenView(rec(answersOf('yes'))).lines, ['Confirmed before applying: the move in date, the lease length, the monthly rent, the pets rule and the smoking rule.']);
  assert.deepEqual(P.prescreenView(rec({ ...answersOf('yes'), pets: 'no' })).lines, ['Confirmed before applying: the move in date, the lease length, the monthly rent and the smoking rule.', 'Did not confirm: the pets rule.']);
  assert.deepEqual(P.prescreenView(rec({ rent: 'yes', lease: 'no' })).lines, ['Confirmed before applying: the monthly rent.', 'Did not confirm: the lease length.']);
  assert.deepEqual(P.prescreenView(rec({ moveIn: 'no', rent: 'no' })).lines, ['Did not confirm: the move in date and the monthly rent.']);
  const v = P.prescreenView(rec({ ...answersOf('yes'), pets: 'no' }));
  assert.deepEqual(v.confirmed, ['moveIn', 'lease', 'rent', 'smoking']); assert.deepEqual(v.declined, ['pets']);
  for (const nothing of [null, undefined, {}, { terms: [] }, { terms: 'x' }, { terms: [{ key: 'age', answer: 'yes' }, { key: 'rent', answer: 'maybe' }] }]) assert.equal(P.prescreenView(nothing), null);
  // On the applicant's open card: plain text on paper, under a plain label. No tick, no red, no pill,
  // no button, and never inside Verification or beside Fit.
  const view = src('components/dashboard/ListingView.js');
  const at = view.indexOf('data-prescreen-line'); assert.ok(at > 0);
  const block = view.slice(view.lastIndexOf('\n', view.lastIndexOf('prescreenView(', at)), view.indexOf('\n', view.indexOf('data-prescreen-said', at)) + 400);
  assert.match(block, /<p key=\{text\} data-prescreen-said=""/); assert.doesNotMatch(block, /C\.red|redFill|C\.danger|<svg|Tick|<button|instrument|inkFill/);
  assert.ok(at < view.indexOf('<VerificationSection linkId') || view.indexOf('</VerificationSection>') < at, 'outside the Verification section');
});

test('the rank never reads an answer: Fit is the same whatever was answered, and nothing Fit is computed from names the step', () => {
  const application = { id: 'A1', full_name: 'Test Person', annual_income: 85000, employer: 'Northwind', job_title: 'Analyst', years_at_job: '3', prev_landlord_name: 'A. Patel', years_at_previous: '4', references: [{ name: 'R' }] };
  const listing = { id: 'L1', address: '210 Carlaw Ave, Unit 4, Toronto', monthly_rent: 2600, pref_requires_employer_verification: true };
  const fitOf = (prescreen) => JSON.stringify(computeFit({ application: prescreen === undefined ? application : { ...application, prescreen }, listing, verification: null, confirmations: {} }));
  const rec = (answers) => P.prescreenRecord(P.prescreenStamp(answers, 't', NOW), P.termsFromUnit(UNIT, { today: TODAY }), 't');
  const base = fitOf(undefined);
  for (const p of [null, rec(answersOf('yes')), rec(answersOf('no')), rec({ rent: 'no' }), rec({ ...answersOf('yes'), pets: 'no' })]) assert.equal(fitOf(p), base);
  // Every file Fit is computed from, and every file those import.
  const seen = new Set(); const queue = ['lib/fitScore.js', 'lib/deriveScorecard.js'];
  while (queue.length) {
    const file = queue.pop(); if (seen.has(file)) continue; seen.add(file);
    const text = src(file);
    assert.doesNotMatch(text, /prescreen/i, `${file}: reads nothing of Before you apply`);
    for (const m of text.matchAll(/from\s+'(\.[^']+)'/g)) { const next = join(dirname(file), m[1]); queue.push(/\.js$/.test(next) ? next : `${next}.js`); }
  }
  assert.ok(seen.size > 2);
  // Nor anything that sorts, ranks or decides on the realtor's side. The listing page shows the line and reads nothing else of it.
  for (const f of ['lib/supabaseBridge.js', 'lib/application-state.js', 'lib/applicantSynthesis.js', 'lib/criteria.js', 'lib/pipeline.js', 'lib/listingSort.js', 'components/dashboard/ApplicantDocIntel.js', 'components/dashboard/ListingsHome.js']) {
    let text = ''; try { text = src(f); } catch (e) { continue; }
    assert.doesNotMatch(text, /prescreen/i, f);
  }
  const view = code('components/dashboard/ListingView.js');
  assert.equal((view.match(/prescreen/gi) || []).length, (view.match(/prescreenView|data-prescreen-(line|said)|app\.prescreen|\.\.\/lib\/prescreen/g) || []).length, 'the listing page only shows the line');
  assert.doesNotMatch(view, /sort\([^)]*prescreen|prescreen[^;\n]*(score|rank|fit)/i);
});

test('the landlord never reads an answer: not the snapshot, the page, the pasted text or the PDF', async () => {
  const textOf = async (bytes) => {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise; let out = '';
    for (let i = 1; i <= doc.numPages; i++) out += `${(await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ')} `;
    return out.replace(/\s+/g, ' ');
  };
  const application = { id: 'A1', full_name: 'Test Person', annual_income: 85000, employer: 'Northwind', job_title: 'Analyst', years_at_job: '3', prev_landlord_name: 'A. Patel', years_at_previous: '4', references: [{ name: 'R' }] };
  const listing = { id: 'L1', address: '210 Carlaw Ave, Unit 4, Toronto', monthly_rent: 2600, pref_requires_employer_verification: true };
  const profile = { id: 'P1', full_name: 'Sarah Chen' }; const now = new Date('2026-12-16T15:00:00Z');
  const outputs = async (prescreen) => {
    const app = prescreen === undefined ? application : { ...application, prescreen };
    const fit = computeFit({ application: app, listing, verification: null, confirmations: {} });
    const payload = buildSnapshot({ listing, profile, now, applicants: [{ linkId: 'J1', decisionStatus: 'none', confirmations: {}, docVerifications: [], parties: [], application: { ...app, fit } }] });
    return { snapshot: JSON.stringify(payload), page: JSON.stringify(forLandlordPage(payload)), text: reportText(payload, { pageUrl: 'https://rentletter.ca/r/x' }), pdfLines: JSON.stringify(reportLines(payload)), pdf: await textOf(await buildLandlordReportPdf({ payload })) };
  };
  const rec = (answers) => P.prescreenRecord(P.prescreenStamp(answers, 't', NOW), P.termsFromUnit(UNIT, { today: TODAY }), 't');
  const base = await outputs(undefined);
  const SAID = /prescreen|Before you apply|Confirmed before applying|Did not confirm|the pets rule|the smoking rule|the lease length|the move in date|Pets allowed with restrictions: One cat/i;
  for (const p of [rec(answersOf('yes')), rec(answersOf('no')), rec({ ...answersOf('yes'), pets: 'no' })]) {
    const out = await outputs(p);
    for (const [name, text] of Object.entries(out)) { assert.equal(text, base[name], `${name}: the same report whatever was answered`); assert.doesNotMatch(text, SAID, name); }
  }
  // No file a landlord's report is built from, sent by or drawn in names the step.
  for (const f of ['lib/reportSnapshot.js', 'lib/reportText.js', 'lib/landlordReportPdf.js', 'lib/parties.js', 'pages/r/[token].js', 'pages/api/report/send.js', 'pages/api/report/text.js', 'pages/api/report/pdf.js', 'components/report/LandlordReport.js']) {
    let text = null; try { text = src(f); } catch (e) { text = null; }
    if (text !== null) assert.doesNotMatch(text, /prescreen/i, f);
  }
  const named = [];
  const walk = (d) => { for (const e of readdirSyncSafe(d)) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.js$/.test(e.name) && /prescreen/i.test(src(p))) named.push(p); } };
  for (const d of ['lib', 'pages', 'components']) walk(d);
  assert.deepEqual(named.sort(), ['components/apply/Prescreen.js', 'components/dashboard/ListingView.js', 'lib/inviteResolve.js', 'lib/prescreen.js', 'pages/api/applications/mirror.js', 'pages/api/generate.js', 'pages/apply/[token].js'], 'every file that names the step: the tenant\'s step, the invite link\'s unit (a comment), the two submit routes and the realtor\'s listing page');
});

test('before db/040 has run: the application is still made, nothing is kept, and the server says so once', async (tc) => {
  clockAt(tc, NOW + 30 * 60 * 1000);
  const s = installFakeStack({ tables: tables(), user: null, env: { RESEND_API_KEY: 're_fake' } });
  const column = installPrescreen(s, { on: false });
  s.kv.values[`linvite:${INVITE_TOKEN}`] = { realtorName: 'Sarah Chen', listingName: '210 Carlaw Ave, Unit 4', unit: { monthlyRent: '2600' }, submissionCount: 0 };
  const warned = []; const errors = []; const warn = console.warn; const err = console.error;
  console.warn = (...x) => warned.push(x.join(' ')); console.error = (...x) => errors.push(x.join(' '));
  try {
    const numbers = [];
    for (const who of ['a', 'b']) {
      const g = await call(generate, { ...FORM, email: `${who}@example.com`, prescreen: answersOf('no') });
      assert.equal(g.code, 200);
      await until(() => s.kv.values[`app:${g.body.applicationNumber}`]);
      await call(tag, { token: INVITE_TOKEN, applicationNumber: g.body.applicationNumber });
      const m = await call(mirror, { token: INVITE_TOKEN, applicationNumber: g.body.applicationNumber });
      assert.equal(m.code, 200, JSON.stringify(m.body)); assert.equal(m.body.mirrored, true); assert.equal(m.body.linked, true);
      assert.ok(m.body.docRequest && m.body.docRequest.token, 'the upload step is still offered');
      numbers.push(g.body.applicationNumber);
    }
    const rows = s.db.tables.applications.filter((a) => numbers.includes(a.application_number));
    assert.equal(rows.length, 2); assert.ok(rows.every((a) => !('prescreen' in a)), 'nothing is kept');
    assert.equal(warned.filter((l) => /\[prescreen\] column not set up \(run db\/040-prescreen\.sql\)/.test(l)).length <= 1, true, 'one line, not one an application');
    assert.deepEqual(errors.filter((l) => /prescreen/.test(l)), [], 'and it is not an error');
    assert.equal(P.PRESCREEN_MIGRATION, 'db/040-prescreen.sql');
    assert.equal(P.prescreenAbsent({ code: 'PGRST204', message: "Could not find the 'prescreen' column of 'applications' in the schema cache" }), true);
    assert.equal(P.prescreenAbsent({ code: '42703', message: 'column applications.prescreen does not exist' }), true);
    assert.equal(P.prescreenAbsent({ code: '23514', message: 'violates check constraint "applications_prescreen_shape"' }), false); assert.equal(P.prescreenAbsent(null), false);
    // The realtor's list reads as it always did.
    const list = await fetchListingApplicants(s.db, 'L1');
    assert.ok(list.filter((a) => numbers.includes(a.application.application_number)).every((a) => P.prescreenView(a.application.prescreen) === null));
    // The file runs: the next application keeps its answers, with no restart.
    column.on();
    const g = await call(generate, { ...FORM, email: 'c@example.com', prescreen: { rent: 'no', smoking: 'yes' } });
    await until(() => s.kv.values[`app:${g.body.applicationNumber}`]);
    await call(tag, { token: INVITE_TOKEN, applicationNumber: g.body.applicationNumber });
    assert.equal((await call(mirror, { token: INVITE_TOKEN, applicationNumber: g.body.applicationNumber })).code, 200);
    assert.deepEqual(s.db.tables.applications.find((a) => a.application_number === g.body.applicationNumber).prescreen.terms.map((t) => [t.key, t.answer]), [['rent', 'no'], ['smoking', 'yes']]);
  } finally { console.warn = warn; console.error = err; s.restore(); }
});

test('db/040: one nullable column on applications, a shape check, row level security as it was, safe to run twice', () => {
  const sql = src('db/040-prescreen.sql');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS prescreen jsonb/); assert.doesNotMatch(sql, /NOT NULL|DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE|GRANT |CREATE POLICY|DISABLE ROW LEVEL/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/); assert.match(sql, /applications_prescreen_shape/);
  assert.doesNotMatch(sql, /[–—]/);
  const verify = src('scripts/verify-migrations.mjs');
  assert.match(verify, /m040: 'db\/040-prescreen\.sql'/); assert.match(verify, /run040\(db, 'A37'\)/);
  assert.match(src('db/schema-reference.sql'), /db\/040-prescreen\.sql/);
});

function readdirSyncSafe(d) { try { return readdirSync(new URL(`${d}/`, ROOT), { withFileTypes: true }); } catch (e) { return []; } }
import { readdirSync } from 'node:fs';
