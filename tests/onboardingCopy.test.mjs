// The first run tour's rules (lib/onboarding/tour.js, components/onboarding/Tour.js), Replay tour in
// the command menu, Trent's never press list, and the copy rules every new file of the pilot
// onboarding work holds: no em dash, no en dash, no hyphen as punctuation, and no province named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const T = await import('../lib/onboarding/tour.js');
const K = await import('../lib/onboarding/tourCopy.js');
const D = await import('../lib/onboarding/sampleData.js');
const Q = await import('../components/dashboard/commandSearch.js');
const R = await import('../lib/trent/rules.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const dir = (d) => readdirSync(new URL(`../${d}`, import.meta.url)).map((f) => `${d}/${f}`);
const NEW_FILES = [
  ...dir('lib/pilot'), ...dir('lib/onboarding'), ...dir('pages/pilot'), ...dir('pages/api/pilot'), ...dir('pages/api/onboarding'),
  ...['SampleTag.js', 'Tour.js', 'ScreeningStep.js', 'PilotLinks.js'].map((f) => `components/onboarding/${f}`),
  'db/039-pilot-onboarding.sql', 'tests/helpers/fakePilot.mjs',
];

test('the tour with the sample listing: eight steps that tell its story, ending on Create your first listing', () => {
  const plan = T.tourPlan({ hasSample: true, hasCredits: true });
  assert.deepEqual(plan.map((s) => s.key), ['welcome', 'listing', 'ranked', 'edited', 'checked', 'credits', 'soon', 'create']);
  assert.deepEqual(T.TOUR_KEYS, plan.map((s) => s.key), 'the whole tour, in its order');
  // A realtor who was never granted a credit is not shown an empty balance.
  assert.deepEqual(T.tourPlan({ hasSample: true, hasCredits: false }).map((s) => s.key), ['welcome', 'listing', 'ranked', 'edited', 'checked', 'soon', 'create']);
  assert.equal(plan[plan.length - 1].last, true); assert.equal(plan.filter((s) => s.last).length, 1); assert.equal(T.TOUR_BUTTONS.create, 'Create your first listing');
  assert.deepEqual([T.TOUR_OFFER.start, T.TOUR_OFFER.skip, T.TOUR_BUTTONS.next, T.TOUR_BUTTONS.back, T.TOUR_BUTTONS.skip], ['Start tour', 'Skip tour', 'Next', 'Back', 'Skip tour']);
  assert.equal(T.tourCount(3, 8), 'Step 3 of 8');
  // Welcome and Coming soon are cards of their own; every other step points at a real part.
  assert.deepEqual(plan.filter((s) => !s.target).map((s) => s.key), ['welcome', 'soon']);
  for (const s of plan) if (s.target) assert.ok(!/\s>\s*$/.test(s.target), s.key);
  // The tour opens applicant one, then applicant two, and the shortlist is seen with every card closed.
  assert.deepEqual(plan.filter((s) => s.open).map((s) => [s.key, s.open]), [['ranked', 'none'], ['edited', 'edited'], ['checked', 'checked']]);
  assert.deepEqual({ ...D.SAMPLE_TOUR_NAMES }, { edited: D.SAMPLE_EDITED_NAME, checked: D.SAMPLE_CHECK_NAME }, 'applicant one holds the report that looks edited, applicant two the finished Rentletter check');
  assert.notEqual(D.SAMPLE_EDITED_NAME, D.SAMPLE_CHECK_NAME);
  assert.match(plan[3].target, /^\[data-verification-sample="edited"\] \[data-edit-check\]$/, 'step 4 points at Checked for edits inside Verification');
  assert.match(plan[4].target, /^\[data-verification-sample="checked"\] \[data-rentletter-party="employer"\]$/, 'step 5 at what Rentletter confirmed by phone');
});

test('every word of the tour is in the one copy file, and each step says what it must', () => {
  assert.deepEqual(Object.keys(K.TOUR_COPY), T.TOUR_KEYS, 'one entry a step, in the tour\'s order');
  assert.equal(T.TOUR_COPY, K.TOUR_COPY); assert.equal(T.TOUR_OFFER, K.TOUR_OFFER); assert.equal(T.TOUR_BUTTONS, K.TOUR_BUTTONS);
  for (const key of T.TOUR_KEYS) {
    const c = T.stepCopy(T.TOUR_STEPS.find((s) => s.key === key), { ready: true, granted: 100, balance: 100 });
    assert.ok(c.title && c.title.length <= 32, `${key}: a short title`);
    assert.ok(c.line || c.items.length, `${key}: something to read`);
    assert.ok(c.line.length <= 150, `${key}: a short line: ${c.line}`);
    for (const text of [c.label, c.title, c.line, ...c.items]) {
      assert.doesNotMatch(text, /[–—]|\w - \w/, text); assert.doesNotMatch(text, /Ontario|British Columbia|\bBC\b/, text);
      assert.doesNotMatch(text, /\b(AI|fake|fraud\w*|forge\w*|verified)\b/i, `never said in the tour: ${text}`);
      assert.doesNotMatch(text, /\{\w+\}/, `nothing left to fill in: ${text}`);
    }
  }
  const copy = (key, credits) => T.stepCopy(T.TOUR_STEPS.find((s) => s.key === key), credits);
  assert.match(copy('edited').line, new RegExp(`^${D.SAMPLE_EDITED_NAME.split(' ')[0]} ranks first, but the credit report looks edited\\.`));
  assert.match(copy('edited').line, /The ranking stays as it is\./, 'the edit check never moves a rank, and the step says so');
  assert.match(copy('checked').line, new RegExp(`${D.SAMPLE_CHECK_NAME.split(' ')[0]} listed`)); assert.match(copy('checked').line, /This is your pick\.$/);
  assert.equal(copy('credits', { ready: true, granted: 100, balance: 97 }).line, 'Each Rentletter check uses 1 credit. You have 97.');
  // Coming soon: three things, one line each, under that label and nowhere said to exist today.
  const soon = copy('soon');
  assert.equal(soon.label, 'Coming soon');
  assert.deepEqual(soon.items, ['ID verification with a selfie', 'Credit reports straight from the bureau', 'Rent reporting that builds your tenants\' credit']);
  assert.equal(soon.line, '');
  for (const key of T.TOUR_KEYS) if (key !== 'soon') { assert.equal(copy(key).label, '', key); assert.deepEqual(copy(key).items, [], key); }
  // Neither file that draws or orders the tour holds a line of its own.
  const tour = read('components/onboarding/Tour.js');
  for (const c of Object.values(K.TOUR_COPY)) for (const text of [c.title, c.line, ...(c.items || [])].filter(Boolean)) { assert.ok(!tour.includes(text), `Tour.js: ${text}`); assert.ok(!read('lib/onboarding/tour.js').includes(text), `tour.js: ${text}`); }
  assert.doesNotMatch(tour, />\s*(Next|Back|Skip tour|Start tour|Close tour|Create your first listing)\s*</, 'and no button label of its own');
});

test('the tour with no sample listing: the steps that need it are left out, and it still shows welcome, the credits, Coming soon and the end', () => {
  assert.deepEqual(T.tourPlan({ hasSample: false, hasCredits: true }).map((s) => s.key), ['welcome', 'credits', 'soon', 'create']);
  assert.deepEqual(T.tourPlan({ hasSample: false, hasCredits: false }).map((s) => s.key), ['welcome', 'soon', 'create'], 'with no credits either, nothing empty is pointed at');
  assert.deepEqual(T.tourPlan().map((s) => s.key), ['welcome', 'soon', 'create']);
  // Every step that opens a listing or an applicant needs the sample: the tour never opens a real one.
  for (const s of T.TOUR_STEPS) if (s.page === 'sample' || s.open) assert.equal(s.sample, true, s.key);
  for (const s of T.TOUR_STEPS) if (/sample/.test(s.target || '')) assert.equal(s.sample, true, s.key);
  for (const s of T.tourPlan({ hasSample: false, hasCredits: true })) { assert.equal(s.page, 'home', `${s.key} stays on the dashboard`); assert.equal(s.open, undefined, `${s.key} opens no one`); }
  const tour = read('components/onboarding/Tour.js');
  assert.match(tour, /if \(step\.page === 'sample'\) \{ if \(place\.sampleId\) go\(paths\.listing\(place\.sampleId\)\); else \{ advance\(\); return undefined; \} \}/, 'a listing is opened by the sample listing\'s own id, and by nothing else');
  assert.match(tour, /const SAMPLE_CARD = '\[data-listing-card\]\[data-sample\], \[data-listing-row\]\[data-sample\]';/, 'and that id is read from the card that carries the sample mark');
  assert.match(tour, /const el = shown\(SAMPLE_CARD\);\n\s*const id = el \? el\.getAttribute\('data-listing-card'\) \|\| el\.getAttribute\('data-listing-row'\) : null;/);
  assert.equal((tour.match(/go\(paths\.listing\(/g) || []).length, 1);
  assert.match(tour, /if \(step\.sample === true && !id\) \{ const next = beside\(step\.key, null, 1\); if \(next\) move\(\{ key: next\.key, sampleId: null \}\); else onEnd\(\); return; \}/, 'no sample on the dashboard: straight to the next step that needs none');
  assert.match(tour, /if \(Date\.now\(\) - started > WAIT_MS\) \{ advance\(\); return; \}/, 'a step whose part is not on screen is skipped');
  assert.match(tour, /if \(step\.open\) window\.dispatchEvent\(new CustomEvent\(TOUR_OPEN_EVENT, \{ detail: \{ who: step\.open \} \}\)\);/, 'an applicant is opened by asking the sample listing\'s own page');
  // The listing page opens a card for the tour only on the sample listing, and only a sample applicant.
  const view = read('components/dashboard/ListingView.js');
  assert.match(view, /if \(!sample\) return undefined;\n    const open = \(e\) => \{ const who = e && e\.detail && e\.detail\.who; if \(who === 'none'\) \{ setOpenId\(null\); return; \} const name = SAMPLE_TOUR_NAMES\[who\]; const a = name \? applicants\.find\(\(x\) => isSampleApplicant\(x\) && x\.application\.full_name === name\) : null;/);
  assert.equal(T.readPlace('{"key":"ranked","sampleId":"L7"}').sampleId, 'L7'); assert.equal(T.readPlace('{"key":"nope"}'), null); assert.equal(T.readPlace('not json'), null); assert.equal(T.readPlace(null), null);
});

test('where the card goes: whole on screen, never over the part it points at, docked at the bottom on a phone', () => {
  const over = (p, card, target) => p.left < target.right && p.left + card.width > target.left && p.top < target.bottom && p.top + card.height > target.top;
  const inside = (p, card, view) => p.left >= T.TOUR_EDGE && p.left + card.width <= view.width - T.TOUR_EDGE && p.top >= (view.top || 0) + T.TOUR_EDGE && p.top + card.height <= view.height - T.TOUR_EDGE;
  // A card of its own: the middle of the screen, no pointer.
  for (const view of [{ width: 320, height: 568, top: 56 }, { width: 390, height: 844, top: 56 }, { width: 1440, height: 900, top: 0 }, { width: 1920, height: 1080, top: 0 }]) {
    const card = { width: Math.min(340, view.width - 24), height: 220 };
    const p = T.placeCard({ target: null, card, view });
    assert.equal(p.mode, 'centre'); assert.equal(p.side, ''); assert.ok(inside(p, card, view), `centre at ${view.width}`);
    assert.ok(Math.abs(p.left + card.width / 2 - view.width / 2) < 1);
  }
  // On a phone the card docks at the bottom edge, and its pointer stays over the part's middle.
  for (const view of [{ width: 320, height: 568, top: 56 }, { width: 390, height: 844, top: 56 }]) {
    const card = { width: view.width - 24, height: 200 };
    const target = { left: 16, right: view.width - 16, top: 120, bottom: 200 };
    const p = T.placeCard({ target, card, view });
    assert.equal(p.mode, 'dock'); assert.equal(p.side, 'under'); assert.equal(p.left, 12); assert.equal(p.top, view.height - card.height - 12, 'at the bottom edge');
    assert.equal(over(p, card, target), false); assert.ok(inside(p, card, view));
    assert.ok(Math.abs(p.left + p.arrow - view.width / 2) < 1, 'the pointer is over the part\'s middle');
    // A part at the left edge: the pointer follows it, and never leaves the card's edge.
    const small = { left: 20, right: 60, top: 120, bottom: 160 };
    const q = T.placeCard({ target: small, card, view });
    assert.ok(Math.abs(q.left + q.arrow - 40) < 1); assert.ok(q.arrow >= 18 && q.arrow <= card.width - 18);
    // A part down at the bottom (the tab bar's New listing): the card goes over it instead.
    const low = { left: view.width / 2 - 28, right: view.width / 2 + 28, top: view.height - 70, bottom: view.height - 14 };
    const r = T.placeCard({ target: low, card, view });
    assert.equal(r.mode, 'dock'); assert.equal(r.side, 'over'); assert.equal(over(r, card, low), false); assert.ok(inside(r, card, view));
    assert.equal(r.top + card.height, low.top - T.TOUR_GAP);
  }
  // On a desktop the card sits beside the part: under it, over it, or to its side, wherever it fits whole.
  const view = { width: 1440, height: 900, top: 0 }; const card = { width: 340, height: 200 };
  const cases = [
    [{ left: 300, right: 700, top: 100, bottom: 300 }, 'under'],
    [{ left: 300, right: 700, top: 500, bottom: 880 }, 'over'],
    [{ left: 300, right: 700, top: 100, bottom: 800 }, 'right'],
    [{ left: 900, right: 1420, top: 100, bottom: 800 }, 'left'],
  ];
  for (const [target, side] of cases) {
    const p = T.placeCard({ target, card, view });
    assert.equal(p.mode, 'beside'); assert.equal(p.side, side, JSON.stringify(target));
    assert.equal(over(p, card, target), false, `${side}: never over the part`); assert.ok(inside(p, card, view), `${side}: whole on screen`);
  }
  // Wherever the part is, at every width the walks measure, the card is whole on screen, and it is
  // off the part whenever the part leaves room for it on any side.
  for (const v of [{ width: 320, height: 568, top: 56 }, { width: 390, height: 844, top: 56 }, { width: 1440, height: 900, top: 0 }, { width: 1920, height: 1080, top: 0 }]) {
    const c = { width: Math.min(340, v.width - 24), height: 210 };
    for (let top = v.top; top < v.height - 40; top += 37) for (const height of [24, 80, 240]) for (const left of [0, 16, Math.round(v.width / 3), v.width - 140]) {
      const t = { left, right: Math.min(v.width, left + 120), top, bottom: Math.min(v.height, top + height) };
      const p = T.placeCard({ target: t, card: c, view: v });
      assert.ok(inside(p, c, v), `${v.width}: whole on screen for ${JSON.stringify(t)}`);
      const room = t.top - T.TOUR_GAP - v.top - T.TOUR_EDGE >= c.height || v.height - T.TOUR_EDGE - t.bottom - T.TOUR_GAP >= c.height;
      if (room) assert.equal(over(p, c, t), false, `${v.width}: off the part ${JSON.stringify(t)}`);
    }
  }
  // A part too tall to sit beside the card is pointed at by its top part instead, and the page is
  // scrolled so the part sits in the room the card leaves.
  assert.equal(T.partFits(200, { height: 844, top: 56 }), true); assert.equal(T.partFits(700, { height: 844, top: 56 }), false);
  const phone = { width: 390, height: 844, top: 56 }; const c = { width: 366, height: 200 };
  const far = { left: 16, right: 374, top: 1400, bottom: 1500 };
  const by = T.scrollFor({ target: far, card: c, view: phone });
  const moved = { ...far, top: far.top - by, bottom: far.bottom - by };
  const p = T.placeCard({ target: moved, card: c, view: phone });
  assert.ok(moved.top >= phone.top && moved.bottom <= phone.height, 'the part is on screen'); assert.equal(p.top, phone.height - c.height - 12); assert.equal(over(p, c, moved), false);
});

test('the tour\'s card: real buttons, a pointer at its part, the rest of the screen dimmed, for a keyboard and a screen reader, with no motion', () => {
  const tour = read('components/onboarding/Tour.js');
  assert.match(tour, /<button ref=\{mainRef\} type="button" className="ds-btn ds-btn-ink" onClick=\{onPrimary\} aria-describedby="tour-line" data-tour-primary=""/);
  assert.match(tour, /\{onBack \? <button ref=\{backRef\} type="button" className="ds-btn ds-btn-line" onClick=\{onBack\} data-tour-back="">\{TOUR_BUTTONS\.back\}<\/button> : null\}/, 'Back is a real button');
  assert.match(tour, /<button ref=\{otherRef\} type="button" className="ds-btn ds-btn-quiet" onClick=\{onSecondary\} data-tour-skip=""/);
  assert.equal((tour.match(/<button /g) || []).length, 3, 'three buttons, and nothing else to press');
  assert.doesNotMatch(tour, /<a\s|textDecoration|underline/, 'no link and no underlined action');
  assert.match(tour, /role="dialog" aria-modal="false" aria-labelledby=\{labelId\}/, 'a labelled dialog that does not shut the page away');
  assert.match(tour, /if \(e\.key === 'Escape'\) \{ e\.stopPropagation\(\); onSecondary\(\); return; \}/, 'Escape is Skip tour');
  assert.match(tour, /const order = \[mainRef\.current, backRef\.current, otherRef\.current\]\.filter\(Boolean\);\n\s*const at = order\.indexOf\(document\.activeElement\);\n\s*const next = at < 0 \? null : order\[at \+ \(e\.shiftKey \? -1 : 1\)\];\n\s*if \(next\) \{ e\.preventDefault\(\); next\.focus\(\{ preventScroll: true \}\); \}/, 'Tab moves between its buttons in every browser');
  assert.match(tour, /if \(!spot \|\| focused\.current \|\| !mainRef\.current\) return;\n    mainRef\.current\.focus\(\{ preventScroll: true \}\); focused\.current = true;/, 'each step takes the focus, once its card can be seen');
  assert.match(tour, /aria-live="polite"/); assert.match(tour, /target\.setAttribute\('aria-describedby', 'tour-line'\)/);
  // Placed by the one pure rule, again whenever the page scrolls or changes size.
  assert.equal((tour.match(/placeCard\(\{ target: box, card: size, view \}\)/g) || []).length, 2);
  assert.match(tour, /window\.addEventListener\('scroll', place, \{ capture: true, passive: true \}\);/);
  assert.match(tour, /window\.addEventListener\('resize', sized\);/);
  // The rest of the screen is dimmed around the part, which stays clear; nothing of it takes a tap.
  assert.equal((tour.match(/<div data-tour-dim="" aria-hidden="true"/g) || []).length, 5, 'four panels around the part, one whole for a card of its own');
  assert.match(tour, /const dim = \{ position: 'fixed', zIndex: 88, background: 'rgba\(var\(--c-shadow-rgb\), 0\.32\)', pointerEvents: 'none' \};/);
  assert.match(tour, /<span data-tour-arrow=\{spot\.side\} aria-hidden="true"/, 'the pointer');
  assert.doesNotMatch(tour.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'), /transition|animation|@keyframes|requestAnimationFrame|behavior: 'smooth'/, 'nothing moves or fades');
  assert.doesNotMatch(tour, /C\.red|redFill/, 'the frame, the pointer and the card are ink');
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
  for (const f of ['pages/pilot/[code].js', 'components/onboarding/ScreeningStep.js', 'components/onboarding/Tour.js', 'components/onboarding/SampleTag.js', 'lib/onboarding/tour.js', 'lib/onboarding/tourCopy.js', 'lib/onboarding/compare.js', 'lib/onboarding/screening.js', 'lib/pilot/emails.js']) {
    assert.doesNotMatch(read(f), /Ontario|British Columbia|\bBC\b/, f);
  }
  // No key and no address in any of them.
  for (const f of NEW_FILES) assert.doesNotMatch(read(f), /sk-ant-|re_[A-Za-z0-9]{12,}|eyJ[A-Za-z0-9_-]{20,}/, `${f}: no key`);
});
