// The first run tour, walked in WebKit and in Chrome over the fake stack in production
// (components/onboarding/Tour.js, lib/onboarding/tour.js, lib/onboarding/tourCopy.js,
// db/039-pilot-onboarding.sql):
//   1. a new realtor is offered the tour on their dashboard, once: Start tour and Skip tour
//   2. started, it tells the sample listing's story in eight steps at 390 and at 1440: welcome,
//      the sample listing, the ranked shortlist, the first applicant (the tour opens them, and
//      Checked for edits says Looks edited), the second applicant (opened too: the finished
//      Rentletter check), the credits, Coming soon, then New listing. Each step is a card with a
//      title, one line, and Next, Back and Skip tour, all real buttons; the card holds the focus,
//      is whole on screen, carries a pointer aimed at its part and never covers that part, which
//      is whole on screen with the rest dimmed around it. At 390 the card docks at the bottom of
//      the screen. Scrolled, and at another window size, it is placed again. The words come from
//      the copy file
//   3. it ends on Create your first listing, which opens the new listing form
//   4. it is seen once across devices: a reload and a second device are not offered it
//   5. Replay tour in the menu starts it again; Skip tour and Escape leave it. At 320 by 568
//      every step docks, whole on screen and clear of its part
//   6. replayed after the sample was removed, it skips the steps that need the sample and still
//      shows welcome, the credits, Coming soon and Create your first listing, with nothing empty
//      pointed at
//   7. it never opens a real listing: for a realtor with listings of their own and no sample, it
//      stays on the dashboard from its first step to its last
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes a screenshot of every step at 390 there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { pilotTools, flat, HOT, OFFICE_PASSWORD } from '../helpers/pilotWalk.mjs';
import { TOUR_COPY as C, TOUR_OFFER } from '../../lib/onboarding/tourCopy.js';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3220; const BASE = process.env.TOUR_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.TOUR_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, FAKE_AUTH: '1', ADMIN_PASSWORD: OFFICE_PASSWORD }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.TOUR_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = pilotTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const CARD = '[data-tour-card]:not([data-tour-placed=""])';
// The step on screen, once its card is placed and has stopped moving.
async function step(page) {
  await page.locator(CARD).waitFor({ timeout: 60000 });
  let last = null;
  for (let i = 0; i < 40; i++) {
    const now = await page.evaluate(() => { const c = document.querySelector('[data-tour-card]'); const t = document.querySelector('[data-tour-ring]'); if (!c) return null; const a = c.getBoundingClientRect(); const b = t ? t.getBoundingClientRect() : null; return [Math.round(a.top), Math.round(a.left), b ? Math.round(b.top) : null, c.querySelector('[data-tour-line]').textContent].join('|'); });
    if (now && now === last) break; last = now; await page.waitForTimeout(350);
  }
  return page.evaluate(() => {
    const c = document.querySelector('[data-tour-card]'); const rings = [...document.querySelectorAll('[data-tour-ring]')]; const t = rings[0] || null;
    const a = c.getBoundingClientRect(); const b = t ? t.getBoundingClientRect() : null;
    const hit = (p, q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 0.5 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 0.5;
    const bar = [...document.querySelectorAll('[data-shell-bar]')].find((x) => x.getClientRects().length); const barBox = bar ? bar.getBoundingClientRect() : null;
    const top = barBox && barBox.top <= 0 && barBox.bottom > 0 && ['fixed', 'sticky'].includes(getComputedStyle(bar).position) ? barBox.bottom : 0;
    const buttons = [...c.querySelectorAll('button')];
    const dims = [...document.querySelectorAll('[data-tour-dim]')].map((d) => d.getBoundingClientRect());
    const arrow = c.querySelector('[data-tour-arrow]'); const ar = arrow ? arrow.getBoundingClientRect() : null;
    const side = c.getAttribute('data-tour-side');
    // The pointer aims at the part: its middle lies within the part's span, on the side the card is not.
    const aims = ar && b ? (side === 'under' || side === 'over' ? (ar.left + ar.width / 2 >= b.left - 1 && ar.left + ar.width / 2 <= b.right + 1) : (ar.top + ar.height / 2 >= b.top - 1 && ar.top + ar.height / 2 <= b.bottom + 1)) : null;
    const fixed = t ? (() => { for (let n = t; n && n !== document.body; n = n.parentElement) { if (['fixed', 'sticky'].includes(getComputedStyle(n).position)) return true; } return false; })() : false;
    const open = [...document.querySelectorAll('.lv-head[aria-expanded="true"]')].map((h) => ([...h.querySelectorAll('.lv-name-row span[title]')].pop() || { textContent: '' }).textContent);
    return {
      count: (c.querySelector('[data-tour-count]') || { textContent: '' }).textContent, label: (c.querySelector('[data-tour-label]') || { textContent: '' }).textContent,
      title: (c.querySelector('[data-tour-title]') || { textContent: '' }).textContent, line: c.querySelector('[data-tour-items]') ? '' : c.querySelector('[data-tour-line]').textContent,
      items: [...c.querySelectorAll('[data-tour-item]')].map((x) => x.textContent),
      buttons: buttons.map((x) => x.textContent), tags: buttons.map((x) => `${x.tagName}:${x.type}`),
      role: c.getAttribute('role'), labelled: !!document.getElementById(c.getAttribute('aria-labelledby')), focus: !!document.activeElement && !!document.activeElement.closest('[data-tour-card]'),
      rings: rings.length, ringed: t ? (t.getAttribute('data-listing-card') ? 'card' : t.getAttribute('data-listing-row') ? 'row' : t.hasAttribute('data-ranked-list') || (t.parentElement && t.parentElement.hasAttribute('data-ranked-list') && !t.previousElementSibling) ? 'ranked' : t.hasAttribute('data-edit-check') ? 'edit' : t.getAttribute('data-rentletter-party') || t.hasAttribute('data-rentletter-head') ? 'check' : t.hasAttribute('data-credit-line') ? 'credits' : t.hasAttribute('data-shell-new') || t.hasAttribute('data-tab-new') ? 'new' : t.tagName) : null,
      ringText: t ? t.textContent : '', inVerification: t ? !!t.closest('[data-verification]') : false,
      sample: t ? !!t.closest('[data-sample], [data-sample-check], [data-verification-sample]') || !!document.querySelector('[data-sample-banner]') : false,
      described: t ? t.getAttribute('aria-describedby') : null, targetShown: b ? b.width > 0 && b.height > 0 : false,
      over: b ? hit(a, b) : false, whole: a.top >= top - 1 && a.bottom <= window.innerHeight + 1 && a.left >= 0 && a.right <= document.documentElement.clientWidth + 1,
      // The part is whole on screen, under the bar, and no panel of the dim lies over it.
      clear: b ? b.top >= (fixed ? 0 : top) - 1 && b.bottom <= window.innerHeight + 1 && b.left >= -1 && b.right <= document.documentElement.clientWidth + 1 && !dims.some((d) => hit(d, b)) : null,
      dims: dims.length, dimmed: dims.reduce((sum, d) => sum + d.width * d.height, 0) / (window.innerWidth * window.innerHeight),
      placed: c.getAttribute('data-tour-placed'), side, arrow: !!arrow, aims,
      atBottom: Math.abs(window.innerHeight - a.bottom - 12) < 2, spans: Math.abs(a.width - (document.documentElement.clientWidth - 24)) < 2,
      open, path: location.pathname,
    };
  });
}
const menu = async (page, words) => {
  const openers = await page.locator('[data-command-open]').all(); let pressed = false;
  for (const o of openers) if (await o.isVisible()) { await o.click(); pressed = true; break; }
  assert.ok(pressed, 'the menu opens from the header');
  await page.locator('[data-command-input]').waitFor({ timeout: 30000 });
  await page.locator('[data-command-input]').fill(words);
};
const changed = (page, was) => page.waitForFunction((l) => { const c = document.querySelector('[data-tour-card]'); if (!c) return true; const now = (c.querySelector('[data-tour-count]') || { textContent: '' }).textContent; return now !== l; }, was, { timeout: 60000 });
const lineOf = (key, balance) => (C[key].line || '').replace('{balance}', String(balance));

// The steps with the sample listing, as the copy file words them: [key, the part, the page, the applicant open].
const STORY = [
  ['welcome', null, '/dashboard', null],
  ['listing', /^(card|row)$/, '/dashboard', null],
  ['ranked', /^ranked$/, '/listing/', null],
  ['edited', /^edit$/, '/listing/', 'Jordan Sample'],
  ['checked', /^check$/, '/listing/', 'Casey Example'],
  ['credits', /^credits$/, '/dashboard', null],
  ['soon', null, '/dashboard', null],
  ['create', /^new$/, '/dashboard', null],
];
const BARE = ['welcome', 'credits', 'soon', 'create'];

// One step, held to everything a step must be. docks: the screen is a phone's.
async function held(page, { key, ringed, where, opened, n, of, docks, balance, at }) {
  const s = await step(page);
  assert.equal(flat(s.count), `Step ${n} of ${of}`, `${at}: its place`);
  assert.equal(flat(s.title), C[key].title, `${at}: its title, from the copy file`);
  if (key === 'soon') {
    assert.equal(flat(s.label), 'Coming soon', `${at}: plainly labelled Coming soon`);
    assert.deepEqual(s.items.map(flat), ['ID verification with a selfie', 'Credit reports straight from the bureau', 'Rent reporting that builds your tenants\' credit'], `${at}: the three, one line each`);
    assert.deepEqual(s.items.map(flat), [...C.soon.items], `${at}: as the copy file words them`);
  } else assert.equal(flat(s.line), lineOf(key, balance), `${at}: one short line, from the copy file`);
  assert.ok(s.path.startsWith(where), `${at}: on ${where} (${s.path})`);
  assert.ok(s.whole, `${at}: the card is whole on screen`);
  assert.ok(s.focus, `${at}: the card holds the focus`); assert.deepEqual([s.role, s.labelled], ['dialog', true], `${at}: a labelled dialog`);
  if (ringed) {
    assert.match(String(s.ringed), ringed, `${at}: it points at the real part of the screen`);
    assert.equal(s.rings, 1, `${at}: one ring`); assert.ok(s.targetShown, `${at}: the part is on the page, never an empty highlight`);
    assert.equal(s.over, false, `${at}: the card never covers the part it points at`);
    assert.equal(s.clear, true, `${at}: the part is whole on screen and nothing of the dim is over it`);
    assert.equal(s.dims, 4, `${at}: the rest of the screen is dimmed around it`); assert.ok(s.dimmed > 0.3, `${at}: most of the screen is dimmed (${s.dimmed})`);
    assert.deepEqual([s.arrow, s.aims], [true, true], `${at}: a pointer on the card, aimed at the part (${s.side})`);
    assert.equal(s.described, 'tour-line', `${at}: and the part is described by its line`);
    assert.equal(s.placed, docks ? 'dock' : 'beside', `${at}: ${docks ? 'docked' : 'beside its part'}`);
    if (docks) assert.ok(s.spans, `${at}: the docked card spans the screen`);
    if (docks && key !== 'create') assert.ok(s.atBottom, `${at}: at the bottom of the screen`);
  } else {
    assert.deepEqual([s.rings, s.ringed, s.arrow, s.placed, s.dims], [0, null, false, 'centre', 1], `${at}: a card of its own, pointing at nothing, with the screen dimmed behind it`);
  }
  if (opened) assert.deepEqual(s.open, [opened], `${at}: the tour opened ${opened}, and only them`);
  if (key === 'edited') { assert.ok(s.inVerification, `${at}: inside the Verification section`); assert.match(flat(s.ringText), /Checked for edits.*Looks edited, ask for a fresh download/i, `${at}: and it says Looks edited`); }
  if (key === 'checked') assert.ok(s.inVerification, `${at}: inside the Verification section`);
  if (['listing', 'ranked', 'edited', 'checked'].includes(key)) assert.ok(s.sample, `${at}: on the sample listing, and nothing else`);
  const want = n === of ? ['Create your first listing', 'Back', 'Close tour'] : n === 1 ? ['Next', 'Skip tour'] : ['Next', 'Back', 'Skip tour'];
  assert.deepEqual(s.buttons, want, `${at}: its buttons`); assert.deepEqual(s.tags, want.map(() => 'BUTTON:button'), `${at}: every one a real button`);
  for (const sel of ['[data-tour-primary]', '[data-tour-skip]', ...(n > 1 ? ['[data-tour-back]'] : [])]) await T.isButton(page.locator(sel), `${at}: ${sel}`);
  assert.deepEqual(await T.lines(page, /data-tour-card/), [], `${at}: every line of the card reads even`);
  return s;
}

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const founder = await T.office();
    assert.equal(await T.migrated({ pilot: true }), true);
    const link = (await founder.post('/api/pilot/links', { action: 'create', company: `Tour ${tag}`, maxSignups: 10 })).body.link;

    for (const w of [390, 1440]) {
      const docks = w < 600;
      // ── 1. The offer ──
      walkStep(`${tag} ${w}: the tour is offered`);
      const me = await T.realtor(browser, w, { email: `tour.${tag}.${w}@harbourhomes.ca`, name: 'Tess Tour', data: { pilot_code: link.code } });
      const page = await me.ctx.newPage(); watch(page);
      await T.open(page, '/dashboard'); await page.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 });
      const offer = await step(page);
      assert.deepEqual([flat(offer.line), offer.buttons, offer.tags, offer.rings, offer.role, offer.labelled, offer.dims], [TOUR_OFFER.line, ['Start tour', 'Skip tour'], ['BUTTON:button', 'BUTTON:button'], 0, 'dialog', true, 0], `${tag} ${w}: one line, Start tour and Skip tour, pointing at nothing and dimming nothing yet`);
      assert.ok(offer.whole, `${tag} ${w}: the offer is whole on screen`);
      for (const sel of ['[data-tour-primary]', '[data-tour-skip]']) await T.isButton(page.locator(sel), `${tag} ${w}: ${sel}`);
      assert.deepEqual(await T.lines(page, /data-tour-card/), [], `${tag} ${w}: the offer's line reads even`);
      assert.equal((await T.profileOf(me.email)).tour_seen_at, null, `${tag} ${w}: not yet marked seen`);
      await page.locator('[data-tour-primary]').click();

      // ── 2. The eight steps of the story ──
      walkStep(`${tag} ${w}: the steps`);
      for (let i = 0; i < STORY.length; i++) {
        const [key, ringed, where, opened] = STORY[i]; const at = `${tag} ${w} step ${i + 1} (${key})`;
        const s = await held(page, { key, ringed, where, opened, n: i + 1, of: STORY.length, docks, balance: 100, at });
        if (w === 390) await shot(page, `tour-${tag}-390-step-${i + 1}-${key}`);
        if (i === 0) assert.ok((await T.profileOf(me.email)).tour_seen_at, `${at}: starting the tour marks it seen on the account`);
        // The page scrolls and the window changes size under a step: the card is placed again,
        // still whole on screen and still clear of its part.
        if (key === 'ranked') {
          await page.evaluate(() => window.scrollBy({ top: 90, behavior: 'instant' })); await page.waitForTimeout(500);
          const scrolled = await step(page);
          assert.deepEqual([scrolled.over, scrolled.whole, scrolled.rings], [false, true, 1], `${at}: scrolled, the card is placed again, whole and clear of its part`);
          if (!docks) {
            await page.setViewportSize({ width: 1100, height: 760 }); await page.waitForTimeout(500);
            const sized = await step(page);
            assert.deepEqual([sized.over, sized.whole, sized.aims], [false, true, true], `${at}: at another window size too, its pointer still on the part`);
            await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(500);
          }
          // Back goes to the step before, on its own page, and Next comes back.
          await page.locator('[data-tour-back]').click(); await changed(page, s.count);
          const before = await step(page);
          assert.deepEqual([flat(before.count), flat(before.title), before.path], ['Step 2 of 8', C.listing.title, '/dashboard'], `${at}: Back returns to the sample listing's step`);
          await page.locator('[data-tour-primary]').click(); await changed(page, before.count);
          const again = await step(page);
          assert.deepEqual([flat(again.count), again.over], ['Step 3 of 8', false], `${at}: and Next comes back`);
        }
        if (i < STORY.length - 1) {
          // By the keyboard on one step: the focus is on Next, Tab goes to Back, then Skip tour, and back; Enter goes on.
          if (key === 'edited') {
            const on = () => page.evaluate(() => document.activeElement && document.activeElement.textContent);
            assert.equal(await on(), 'Next', `${at}: the focus is on Next`);
            await page.keyboard.press('Tab'); assert.equal(await on(), 'Back', `${at}: Tab reaches Back`);
            await page.keyboard.press('Tab'); assert.equal(await on(), 'Skip tour', `${at}: then Skip tour`);
            await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Shift+Tab'); assert.equal(await on(), 'Next', `${at}: and back`);
            await page.keyboard.press('Enter');
          }
          else await page.locator('[data-tour-primary]').click();
          await changed(page, s.count);
        }
      }
      // ── 3. Create your first listing ──
      await page.locator('[data-tour-primary]').click();
      await page.locator('.lf').first().waitFor({ timeout: 60000 });
      assert.equal(await page.locator('[data-tour-card], [data-tour-ring], [data-tour-dim]').count(), 0, `${tag} ${w}: the tour is over, the dim is gone, and the new listing form is open`);

      // ── 4. Once, across devices ──
      walkStep(`${tag} ${w}: seen once`);
      await T.open(page, '/dashboard'); await page.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 }); await page.waitForTimeout(1200);
      assert.equal(await page.locator('[data-tour-card]').count(), 0, `${tag} ${w}: not offered again`);
      const other = await T.context(browser, w === 390 ? 1440 : 390); await T.signedIn(other, (await T.fake(`/__fake/auth?token=${encodeURIComponent(me.email)}`)).token); const op = await other.newPage(); watch(op);
      await T.open(op, '/dashboard'); await op.locator('[data-listing-card][data-sample], [data-listing-row][data-sample]').first().waitFor({ timeout: 60000 }); await op.waitForTimeout(1200);
      assert.equal(await op.locator('[data-tour-card]').count(), 0, `${tag} ${w}: nor on a second device`);
      await other.close();

      // ── 5. Replay tour ──
      walkStep(`${tag} ${w}: replayed`);
      await menu(page, 'replay');
      assert.deepEqual((await page.locator('[data-command-result] .cm-opt-label').allInnerTexts()).map(flat), ['Replay tour'], `${tag} ${w}: Replay tour is in the menu`);
      await page.keyboard.press('Enter');
      const again = await step(page);
      assert.deepEqual([flat(again.count), flat(again.title), again.buttons, again.over, again.focus], ['Step 1 of 8', C.welcome.title, ['Next', 'Skip tour'], false, true], `${tag} ${w}: it starts again at its first step`);
      await page.keyboard.press('Escape');
      await page.locator('[data-tour-card]').waitFor({ state: 'detached', timeout: 30000 });
      assert.equal(await page.locator('[data-tour-ring], [data-tour-dim]').count(), 0, `${tag} ${w}: Escape leaves the tour, and the ring and the dim go with it`);

      // ── 5b. The smallest phone: every step docks, whole on screen and clear of its part ──
      if (w === 390 && tag === 'wk') {
        walkStep(`${tag} 320: docked on the smallest phone`);
        const small = await T.context(browser, 320, { height: 568 }); await T.signedIn(small, (await T.fake(`/__fake/auth?token=${encodeURIComponent(me.email)}`)).token); const sp = await small.newPage(); watch(sp);
        await T.open(sp, '/dashboard'); await sp.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 });
        await menu(sp, 'replay tour'); await sp.keyboard.press('Enter');
        for (let i = 0; i < STORY.length; i++) {
          const [key, ringed, where, opened] = STORY[i];
          const s = await held(sp, { key, ringed, where, opened, n: i + 1, of: STORY.length, docks: true, balance: 100, at: `${tag} 320 step ${i + 1} (${key})` });
          if (i < STORY.length - 1) { await sp.locator('[data-tour-primary]').click(); await changed(sp, s.count); }
        }
        await sp.locator('[data-tour-skip]').click(); await sp.locator('[data-tour-card]').waitFor({ state: 'detached', timeout: 30000 });
        await small.close();
      }

      // ── 6. Replayed after the sample was removed ──
      walkStep(`${tag} ${w}: replayed with no sample`);
      assert.equal((await me.ctx.request.post(`${BASE}/api/onboarding/sample`, { data: { action: 'remove' } })).status(), 200);
      await T.open(page, '/dashboard'); await page.locator('[data-get-started]').waitFor({ timeout: 60000 }); await page.locator('[data-credit-line]').waitFor({ timeout: 30000 });
      const went = []; page.on('framenavigated', (f) => { if (f === page.mainFrame()) went.push(new URL(f.url()).pathname); });
      await menu(page, 'replay tour'); await page.keyboard.press('Enter');
      for (let i = 0; i < BARE.length; i++) {
        const key = BARE[i]; const row = STORY.find((x) => x[0] === key);
        const s = await held(page, { key, ringed: row[1], where: '/dashboard', opened: null, n: i + 1, of: BARE.length, docks, balance: 100, at: `${tag} ${w} with no sample, step ${i + 1} (${key})` });
        if (w === 390) await shot(page, `tour-${tag}-390-no-sample-step-${i + 1}-${key}`);
        if (i < BARE.length - 1) { await page.locator('[data-tour-primary]').click(); await changed(page, s.count); }
      }
      await page.locator('[data-tour-skip]').click();
      await page.locator('[data-tour-card]').waitFor({ state: 'detached', timeout: 30000 });
      assert.deepEqual(went.filter((p) => p.startsWith('/listing')), [], `${tag} ${w}: it opened no listing`);
      await me.ctx.close();
    }

    // ── Skip tour on the offer ──
    walkStep(`${tag}: skipped`);
    const no = await T.realtor(browser, 390, { email: `tour.skip.${tag}@harbourhomes.ca`, name: 'Nia No' });
    const np = await no.ctx.newPage(); watch(np);
    await T.open(np, '/dashboard'); await np.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 });
    await step(np); await np.locator('[data-tour-skip]').click();
    await np.locator('[data-tour-card]').waitFor({ state: 'detached', timeout: 30000 });
    await np.waitForFunction(async () => true); await np.waitForTimeout(500);
    assert.ok((await T.profileOf(no.email)).tour_seen_at, `${tag}: Skip tour is kept on the account`);
    await T.open(np, '/dashboard'); await np.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 }); await np.waitForTimeout(1200);
    assert.equal(await np.locator('[data-tour-card]').count(), 0, `${tag}: and the tour is not offered again`);
    // With no credits (this account came through no pilot link) the credits' step is left out: nothing empty is pointed at.
    await menu(np, 'replay tour'); await np.keyboard.press('Enter');
    const seven = await step(np);
    assert.deepEqual([flat(seven.count), flat(seven.title)], ['Step 1 of 7', C.welcome.title], `${tag}: seven steps for a realtor with no credits`);
    await np.keyboard.press('Escape'); await np.locator('[data-tour-card]').waitFor({ state: 'detached', timeout: 30000 });
    await no.ctx.close();

    // ── 7. A realtor with listings of their own and no sample: never a real listing ──
    if (tag === 'wk') {
      walkStep(`${tag}: never a real listing`);
      await T.fake('/__fake/verification?credits=5&days=90');
      const sc = await T.context(browser, 1440); await T.signedIn(sc, (await T.fake('/__fake/auth?token=sarah%40example.com')).token); const sp = await sc.newPage(); watch(sp);
      await T.open(sp, '/dashboard'); await sp.locator('[data-listing-card], [data-listing-row]').first().waitFor({ timeout: 60000 }); await sp.waitForTimeout(1200);
      assert.equal(await sp.locator('[data-tour-card]').count(), 0, `${tag}: an account from before the file is not offered the tour`);
      assert.ok(await sp.locator('[data-listing-card], [data-listing-row]').count() >= 2, `${tag}: it has real listings`);
      const went = []; sp.on('framenavigated', (f) => { if (f === sp.mainFrame()) went.push(new URL(f.url()).pathname); });
      await menu(sp, 'replay'); await sp.keyboard.press('Enter');
      for (let i = 0; i < BARE.length; i++) {
        const key = BARE[i]; const row = STORY.find((x) => x[0] === key);
        const s = await held(sp, { key, ringed: row[1], where: '/dashboard', opened: null, n: i + 1, of: BARE.length, docks: false, balance: 5, at: `${tag} real listings, step ${i + 1} (${key})` });
        if (i < BARE.length - 1) { await sp.locator('[data-tour-primary]').click(); await changed(sp, s.count); }
      }
      await sp.locator('[data-tour-skip]').click();
      assert.deepEqual(went.filter((p) => p.startsWith('/listing')), [], `${tag}: no real listing was ever opened`);
      assert.equal(await sp.locator('[aria-expanded="true"].lv-head').count(), 0);
      await sc.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('the first run tour: offered once, the sample listing\'s story in eight steps beside real parts of the screen, docked on a phone, replayed from the menu, and without the sample it shows welcome, the credits, Coming soon and Create your first listing, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
