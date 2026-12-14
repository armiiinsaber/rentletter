// The first run tour's rules (lib/onboarding/tour.js, components/onboarding/Tour.js), Replay tour in
// the command menu, Trent's never press list, and the copy rules every new file of the pilot
// onboarding work holds: no em dash, no en dash, no hyphen as punctuation, and no province named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const T = await import('../lib/onboarding/tour.js');
const Q = await import('../components/dashboard/commandSearch.js');
const R = await import('../lib/trent/rules.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const dir = (d) => readdirSync(new URL(`../${d}`, import.meta.url)).map((f) => `${d}/${f}`);
const NEW_FILES = [
  ...dir('lib/pilot'), ...dir('lib/onboarding'), ...dir('pages/pilot'), ...dir('pages/api/pilot'), ...dir('pages/api/onboarding'),
  ...['SampleTag.js', 'Tour.js', 'ScreeningStep.js', 'PilotLinks.js'].map((f) => `components/onboarding/${f}`),
  'db/039-pilot-onboarding.sql', 'tests/helpers/fakePilot.mjs',
];

test('the tour with the sample listing: five steps over real parts of the screen, ending on Create your first listing', () => {
  const plan = T.tourPlan({ hasSample: true, hasCredits: true });
  assert.deepEqual(plan.map((s) => s.key), ['listing', 'ranked', 'edit', 'check', 'create']);
  assert.deepEqual(T.tourPlan({ hasSample: true, hasCredits: false }).map((s) => s.key), ['listing', 'ranked', 'edit', 'check', 'create']);
  assert.ok(plan.length >= 4 && plan.length <= 5, 'four or five steps');
  assert.equal(plan[plan.length - 1].last, true); assert.equal(T.TOUR_BUTTONS.create, 'Create your first listing');
  assert.deepEqual([T.TOUR_BUTTONS.next, T.TOUR_BUTTONS.skip], ['Next', 'Skip tour']);
  // The credits are said on the Rentletter check's own step, with the balance, when there are any.
  assert.equal(T.stepLine(plan[3], { ready: true, granted: 100, balance: 100 }), 'A Rentletter check phones the employer and the previous landlord for you. Each one uses 1 credit, and you have 100.');
  assert.equal(T.stepLine(plan[3], { ready: true, granted: 0, balance: 0 }), 'A Rentletter check phones the employer and the previous landlord for you.');
  assert.equal(T.stepLine(plan[3], null), plan[3].line); assert.equal(T.stepLine(plan[0], { ready: true, granted: 5, balance: 5 }), plan[0].line);
  for (const s of T.TOUR_STEPS) { assert.ok(s.line.length <= 90, `one short line: ${s.line}`); assert.ok(s.target && !/\s>\s*$/.test(s.target)); }
});

test('the tour with no sample listing: the steps that need it are left out, the credits are still shown, and it still ends on Create your first listing', () => {
  assert.deepEqual(T.tourPlan({ hasSample: false, hasCredits: true }).map((s) => s.key), ['credits', 'create']);
  assert.deepEqual(T.tourPlan({ hasSample: false, hasCredits: false }).map((s) => s.key), ['create'], 'with no credits either, nothing empty is pointed at');
  assert.deepEqual(T.tourPlan().map((s) => s.key), ['create']);
  // Every step that opens a listing or an applicant needs the sample: the tour never opens a real one.
  for (const s of T.TOUR_STEPS) if (s.page === 'sample' || s.open) assert.equal(s.sample, true, s.key);
  for (const s of T.tourPlan({ hasSample: false, hasCredits: true })) assert.equal(s.page, 'home', `${s.key} stays on the dashboard`);
  const tour = read('components/onboarding/Tour.js');
  assert.match(tour, /if \(step\.page === 'sample'\) \{ if \(place\.sampleId\) go\(paths\.listing\(place\.sampleId\)\); else \{ advance\(\); return undefined; \} \}/, 'a listing is opened by the sample listing\'s own id, and by nothing else');
  assert.match(tour, /const el = shown\('\[data-listing-card\]\[data-sample\], \[data-listing-row\]\[data-sample\]'\);/, 'and that id is read from the card that carries the sample mark');
  assert.equal((tour.match(/go\(paths\.listing\(/g) || []).length, 1);
  assert.match(tour, /if \(step\.sample === true && !id\) \{ const next = tourPlan\(\{ hasSample: false, hasCredits \}\)\[0\];/, 'no sample on the dashboard: straight to the steps that need none');
  assert.match(tour, /if \(Date\.now\(\) - started > WAIT_MS\) \{ advance\(\); return; \}/, 'a step whose part is not on screen is skipped');
  // The listing page opens a card for the tour only on the sample listing, and only a sample applicant.
  const view = read('components/dashboard/ListingView.js');
  assert.match(view, /if \(!sample\) return undefined;\n    const open = \(\) => \{ const a = applicants\.find\(\(x\) => isSampleApplicant\(x\) && x\.application\.full_name === SAMPLE_CHECK_NAME\);/);
  assert.equal(T.readPlace('{"key":"ranked","sampleId":"L7"}').sampleId, 'L7'); assert.equal(T.readPlace('{"key":"nope"}'), null); assert.equal(T.readPlace('not json'), null); assert.equal(T.readPlace(null), null);
});

test('the tour\'s card: real buttons, beside the part it points at and never over it, for a keyboard and a screen reader, with no motion', () => {
  const tour = read('components/onboarding/Tour.js');
  assert.match(tour, /<button ref=\{mainRef\} type="button" className="ds-btn ds-btn-ink" onClick=\{onPrimary\} aria-describedby=\{labelId\} data-tour-primary=""/);
  assert.match(tour, /<button ref=\{otherRef\} type="button" className="ds-btn ds-btn-quiet" onClick=\{onSecondary\} data-tour-skip=""/);
  assert.match(tour, /role="dialog" aria-modal="false" aria-labelledby=\{labelId\} tabIndex=\{-1\}/, 'a labelled dialog that does not shut the page away');
  assert.match(tour, /if \(e\.key === 'Escape'\) \{ e\.stopPropagation\(\); onSecondary\(\); return; \}/, 'Escape is Skip tour');
  assert.match(tour, /if \(!e\.shiftKey && document\.activeElement === mainRef\.current\) \{ e\.preventDefault\(\); otherRef\.current\.focus/, 'Tab moves between its two buttons in every browser');
  assert.match(tour, /if \(!spot \|\| focused\.current \|\| !mainRef\.current\) return;\n    mainRef\.current\.focus\(\{ preventScroll: true \}\); focused\.current = true;/, 'each step takes the focus, once its card can be seen');
  assert.match(tour, /aria-live="polite"/); assert.match(tour, /target\.setAttribute\('aria-describedby', 'tour-line'\)/);
  // Placed in the page under or over its part, so it scrolls with it: never on top of it.
  assert.match(tour, /return \{ position: 'absolute', left: left \+ window\.scrollX, top: under \? pageBottom \+ GAP : pageTop - GAP - h \};/);
  assert.match(tour, /return \{ position: 'fixed', left, top: under \? t\.bottom \+ GAP : Math\.max\(12, t\.top - GAP - h\) \};/, 'and beside a part that stays put, it stays put');
  assert.doesNotMatch(tour.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'), /transition|animation|@keyframes|requestAnimationFrame|behavior: 'smooth'/, 'nothing moves or fades');
  assert.doesNotMatch(tour, /C\.red|redFill/, 'the ring and the card are ink');
  // Seen once across devices: the answer to the offer is kept on the account.
  assert.match(tour, /const seen = \(\) => fetch\('\/api\/onboarding\/tour', \{ method: 'POST'/);
  assert.match(tour, /const start = \(\) => \{ setAnswered\(true\); seen\(\);/); assert.match(tour, /const skip = \(\) => \{ setAnswered\(true\); seen\(\); end\(\); \};/);
  assert.match(tour, /profile\.tour_seen_at === null/, 'offered only to an account that has not seen it');
  assert.match(tour, /const ready = adapter\.kind === 'real' && !!profile && Object\.prototype\.hasOwnProperty\.call\(profile, 'tour_seen_at'\);/, 'never in the sandbox, never before db/039');
  assert.match(read('pages/api/onboarding/tour.js'), /\.update\(\{ tour_seen_at: new Date\(\)\.toISOString\(\) \}\)\.eq\('id', user\.id\)/);
  // Separate from Trent: the tour reads nothing of lib/trent and registers nothing with it.
  assert.doesNotMatch(tour.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'), /lib\/trent|useTrentScreen|registerScreen/);
});

test('Replay tour is in the menu once there is a tour, and Trent presses neither the tour\'s buttons nor Remove sample listing', () => {
  const find = (query, canTour) => Q.commandResults({ query, listings: [], applicantsByListing: {}, canArchive: true, canTour });
  assert.deepEqual(find('', true).filter((r) => r.kind === 'action').map((r) => r.label), ['New listing', 'Pipeline', 'Circle', 'Shared with you', 'Profile', 'Archived listings', 'Replay tour']);
  assert.ok(!find('', false).some((r) => r.action === 'tour'), 'not before db/039, and not in the sandbox');
  assert.deepEqual(find('replay', true).map((r) => r.action), ['tour']); assert.deepEqual(find('tour', true).map((r) => r.action), ['tour']);
  assert.ok(!Q.COMMAND_ACTIONS.find((a) => a.action === 'tour').words.includes('applicant'));
  const shell = read('components/dashboard/DashShell.js');
  assert.match(shell, /if \(a === 'tour'\) \{ window\.dispatchEvent\(new CustomEvent\(TOUR_EVENT\)\); return; \}/);
  assert.match(shell, /\{!locked \? <Tour profile=\{profile\} offer=\{tourOffer\} \/> : null\}/);
  for (const id of ['dash.removeSample', 'dash.tourStart', 'dash.tourNext', 'dash.tourCreate', 'dash.tourSkip']) {
    assert.ok(R.NEVER_PRESS.includes(id), id); assert.equal(R.neverPressed(id), true);
    const screen = { route: '/dashboard', title: 'Listings', step: '', fields: [], actions: [{ id, label: 'A button', confirm: false }, { id: 'dash.new', label: 'New listing', confirm: false }] };
    assert.deepEqual(R.cleanSnapshot(screen).actions.map((a) => a.id), ['dash.new'], `${id} never leaves the page`);
  }
  const ids = [...read('components/onboarding/Tour.js').matchAll(/['"](dash\.tour\w+)['"]/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(ids)].sort(), ['dash.tourCreate', 'dash.tourNext', 'dash.tourSkip', 'dash.tourStart'], 'every id the tour puts on a button is on the list');
  assert.match(read('components/onboarding/SampleTag.js'), /data-trent="dash\.removeSample"/);
});

test('every new file: no em dash, no en dash, no hyphen as punctuation, and no province named in its copy', () => {
  assert.ok(NEW_FILES.length >= 25);
  for (const f of NEW_FILES) {
    const text = read(f);
    assert.ok(!/[–—]/.test(text), `${f}: no em dash or en dash`);
    // The words of the file: its comments, its quoted strings and the text between its tags. Code
    // itself (a subtraction, a pattern) is not copy.
    const prose = /\.sql$/.test(f) ? text.replace(/^\s*-- ──.*$/gm, '')
      : [...text.split('\n').filter((l) => /^\s*(\/\/|\*|\{\/\*)/.test(l)), ...[...text.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|(?<=[\w"'}\/])>([^<>{}\n]+)</g)].map((m) => m[1] || m[2] || m[3] || '')].join('\n');
    assert.ok(!/\w - \w/.test(prose.replace(/calc\([^\n]*?\)\)?/g, '')), // a length worked out in a style is not copy
      `${f}: no hyphen between words as punctuation: ${(prose.replace(/calc\([^\n]*?\)\)?/g, '').match(/.{0,30}\w - \w.{0,30}/) || [''])[0]}`);
    assert.doesNotMatch(text, /Ontario and BC|ON and BC/i, `${f}: never "Ontario and BC"`);
  }
  // What a realtor reads on the new screens names no province at all.
  for (const f of ['pages/pilot/[code].js', 'components/onboarding/ScreeningStep.js', 'components/onboarding/Tour.js', 'components/onboarding/SampleTag.js', 'lib/onboarding/tour.js', 'lib/onboarding/compare.js', 'lib/onboarding/screening.js', 'lib/pilot/emails.js']) {
    assert.doesNotMatch(read(f), /Ontario|British Columbia|\bBC\b/, f);
  }
  // No key and no address in any of them.
  for (const f of NEW_FILES) assert.doesNotMatch(read(f), /sk-ant-|re_[A-Za-z0-9]{12,}|eyJ[A-Za-z0-9_-]{20,}/, `${f}: no key`);
});
