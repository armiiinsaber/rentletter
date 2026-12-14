// The first run tour, walked in WebKit and in Chrome over the fake stack in production
// (components/onboarding/Tour.js, lib/onboarding/tour.js, db/039-pilot-onboarding.sql):
//   1. a new realtor is offered the tour on their dashboard, once: Start tour and Skip tour
//   2. started, it walks five steps over real parts of the screen at 390 and at 1440: the sample
//      listing, its ranked applicants, the edit check, the Rentletter check with the credits,
//      then New listing. Each step is one short line with Next and Skip tour, both real buttons;
//      the card holds the focus, is whole on screen, and never lies over the part it points at
//   3. it ends on Create your first listing, which opens the new listing form
//   4. it is seen once across devices: a reload and a second device are not offered it
//   5. Replay tour in the menu starts it again; Skip tour and Escape leave it
//   6. replayed after the sample was removed, it skips the steps that need the sample, still
//      shows the credits and ends on Create your first listing, with nothing empty pointed at
//   7. it never opens a real listing: for a realtor with listings of their own and no sample, it
//      stays on the dashboard from its first step to its last
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { pilotTools, flat, HOT, OFFICE_PASSWORD } from '../helpers/pilotWalk.mjs';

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
    const over = b ? Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5 : false;
    const bar = document.querySelector('[data-shell-bar]'); const top = bar ? bar.getBoundingClientRect().bottom : 0;
    const buttons = [...c.querySelectorAll('button')];
    return {
      count: (c.querySelector('[data-tour-count]') || { textContent: '' }).textContent, line: c.querySelector('[data-tour-line]').textContent, buttons: buttons.map((x) => x.textContent), tags: buttons.map((x) => `${x.tagName}:${x.type}`),
      role: c.getAttribute('role'), labelled: !!document.getElementById(c.getAttribute('aria-labelledby')), focus: !!document.activeElement && !!document.activeElement.closest('[data-tour-card]'),
      rings: rings.length, ringed: t ? (t.getAttribute('data-listing-card') ? 'card' : t.getAttribute('data-listing-row') ? 'row' : t.hasAttribute('data-ranked-list') ? 'ranked' : t.hasAttribute('data-edit-check') ? 'edit' : t.getAttribute('data-rentletter-party') ? 'check' : t.hasAttribute('data-credit-line') ? 'credits' : t.hasAttribute('data-shell-new') || t.hasAttribute('data-tab-new') ? 'new' : t.tagName) : null,
      sample: t ? !!t.closest('[data-sample], [data-sample-check]') || !!document.querySelector('[data-sample-banner]') : false,
      described: t ? t.getAttribute('aria-describedby') : null, targetShown: b ? b.width > 0 && b.height > 0 : false,
      over, whole: a.top >= top - 1 && a.bottom <= window.innerHeight + 1 && a.left >= 0 && a.right <= document.documentElement.clientWidth + 1,
      part: b ? Math.min(b.bottom, window.innerHeight) - Math.max(b.top, 0) > 24 : false, path: location.pathname,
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

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const founder = await T.office();
    assert.equal(await T.migrated({ pilot: true }), true);
    const link = (await founder.post('/api/pilot/links', { action: 'create', company: `Tour ${tag}`, maxSignups: 10 })).body.link;

    for (const w of [390, 1440]) {
      // ── 1. The offer ──
      walkStep(`${tag} ${w}: the tour is offered`);
      const me = await T.realtor(browser, w, { email: `tour.${tag}.${w}@harbourhomes.ca`, name: 'Tess Tour', data: { pilot_code: link.code } });
      const page = await me.ctx.newPage(); watch(page);
      await T.open(page, '/dashboard'); await page.locator('[data-listing-card][data-sample]').waitFor({ timeout: 60000 });
      const offer = await step(page);
      assert.deepEqual([flat(offer.line), offer.buttons, offer.tags, offer.rings, offer.role, offer.labelled], ['New here? A short tour shows where things are.', ['Start tour', 'Skip tour'], ['BUTTON:button', 'BUTTON:button'], 0, 'dialog', true], `${tag} ${w}: one line, Start tour and Skip tour, pointing at nothing yet`);
      assert.ok(offer.whole, `${tag} ${w}: the offer is whole on screen`);
      for (const sel of ['[data-tour-primary]', '[data-tour-skip]']) await T.isButton(page.locator(sel), `${tag} ${w}: ${sel}`);
      assert.deepEqual(await T.lines(page, /data-tour-card/), [], `${tag} ${w}: the offer's line reads even`);
      assert.equal((await T.profileOf(me.email)).tour_seen_at, null, `${tag} ${w}: not yet marked seen`);
      await page.locator('[data-tour-primary]').click();

      // ── 2. The five steps ──
      walkStep(`${tag} ${w}: the steps`);
      const WANT = [
        ['Step 1 of 5', 'This is a sample listing. It works like a real one, and nothing in it is sent.', /^(card|row)$/, '/dashboard'],
        ['Step 2 of 5', 'Applicants are ranked against the criteria of the listing, best fit first.', /^ranked$/, '/listing/'],
        ['Step 3 of 5', 'A credit report a tenant uploads is checked for signs of editing.', /^edit$/, '/listing/'],
        ['Step 4 of 5', 'A Rentletter check phones the employer and the previous landlord for you. Each one uses 1 credit, and you have 100.', /^check$/, '/listing/'],
        ['Step 5 of 5', 'That is the tour. Start with a listing of your own.', /^new$/, '/dashboard'],
      ];
      for (let i = 0; i < WANT.length; i++) {
        const [count, line, ringed, where] = WANT[i]; const s = await step(page); const at = `${tag} ${w} step ${i + 1}`;
        assert.equal(flat(s.count), count, `${at}: its place`); assert.equal(flat(s.line), line, `${at}: one short line`);
        assert.match(String(s.ringed), ringed, `${at}: it points at the real part of the screen`); assert.ok(s.path.startsWith(where), `${at}: on ${where} (${s.path})`);
        assert.equal(s.rings, 1, `${at}: one ring`); assert.ok(s.targetShown, `${at}: the part is on the page, never an empty highlight`);
        assert.equal(s.over, false, `${at}: the card never lies over the part it points at`);
        assert.ok(s.whole, `${at}: the card is whole on screen`); assert.ok(s.part, `${at}: with its part in view beside it`);
        assert.ok(s.focus, `${at}: the card holds the focus`); assert.equal(s.described, 'tour-line', `${at}: and the part is described by its line`);
        assert.deepEqual(s.tags, ['BUTTON:button', 'BUTTON:button'], `${at}: two real buttons`);
        assert.deepEqual(s.buttons, i < 4 ? ['Next', 'Skip tour'] : ['Create your first listing', 'Close tour'], `${at}: its buttons`);
        if (i > 0 && i < 4) assert.ok(s.sample, `${at}: on the sample listing, and nothing else`);
        for (const sel of ['[data-tour-primary]', '[data-tour-skip]']) await T.isButton(page.locator(sel), `${at}: ${sel}`);
        assert.deepEqual(await T.lines(page, /data-tour-card/), [], `${at}: the line reads even`);
        if (w === 390 && tag === 'wk' && i === 2) await shot(page, 'tour-step-wk-390');
        if (i === 0) assert.ok((await T.profileOf(me.email)).tour_seen_at, `${at}: starting the tour marks it seen on the account`);
        if (i < 4) {
          // By the keyboard on one step: the focus is on Next, Tab goes to Skip tour and back, Enter goes on.
          if (i === 1) {
            const on = () => page.evaluate(() => document.activeElement && document.activeElement.textContent);
            assert.equal(await on(), 'Next', `${at}: the focus is on Next`);
            await page.keyboard.press('Tab'); assert.equal(await on(), 'Skip tour', `${at}: Tab reaches Skip tour`);
            await page.keyboard.press('Shift+Tab'); assert.equal(await on(), 'Next', `${at}: and back`);
            await page.keyboard.press('Enter');
          }
          else await page.locator('[data-tour-primary]').click();
          await page.waitForFunction((l) => { const el = document.querySelector('[data-tour-line]'); return !el || el.textContent !== l; }, s.line, { timeout: 60000 });
        }
      }
      // ── 3. Create your first listing ──
      await page.locator('[data-tour-primary]').click();
      await page.locator('.lf').first().waitFor({ timeout: 60000 });
      assert.equal(await page.locator('[data-tour-card], [data-tour-ring]').count(), 0, `${tag} ${w}: the tour is over, and the new listing form is open`);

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
      assert.deepEqual([flat(again.count), again.buttons, again.over], ['Step 1 of 5', ['Next', 'Skip tour'], false], `${tag} ${w}: it starts again at its first step`);
      await page.keyboard.press('Escape');
      await page.locator('[data-tour-card]').waitFor({ state: 'detached', timeout: 30000 });
      assert.equal(await page.locator('[data-tour-ring]').count(), 0, `${tag} ${w}: Escape leaves the tour, and the ring goes with it`);

      // ── 6. Replayed after the sample was removed ──
      walkStep(`${tag} ${w}: replayed with no sample`);
      assert.equal((await me.ctx.request.post(`${BASE}/api/onboarding/sample`, { data: { action: 'remove' } })).status(), 200);
      await T.open(page, '/dashboard'); await page.locator('[data-get-started]').waitFor({ timeout: 60000 }); await page.locator('[data-credit-line]').waitFor({ timeout: 30000 });
      const went = []; page.on('framenavigated', (f) => { if (f === page.mainFrame()) went.push(new URL(f.url()).pathname); });
      await menu(page, 'replay tour'); await page.keyboard.press('Enter');
      const credits = await step(page);
      assert.deepEqual([flat(credits.count), flat(credits.line), credits.ringed, credits.buttons], ['Step 1 of 2', 'Each Rentletter check uses 1 credit. Your balance is here.', 'credits', ['Next', 'Skip tour']], `${tag} ${w}: the steps that need the sample are left out, and the credits are still shown`);
      assert.deepEqual([credits.rings, credits.targetShown, credits.over, credits.whole, credits.focus], [1, true, false, true, true], `${tag} ${w}: no empty highlight, and the card beside its part`);
      await page.locator('[data-tour-primary]').click();
      await page.waitForFunction(() => /That is the tour/.test((document.querySelector('[data-tour-line]') || {}).textContent || ''), null, { timeout: 60000 });
      const end = await step(page);
      assert.deepEqual([flat(end.count), end.ringed, end.buttons, end.rings, end.over, end.whole], ['Step 2 of 2', 'new', ['Create your first listing', 'Close tour'], 1, false, true], `${tag} ${w}: and it ends on Create your first listing`);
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
      const first = await step(sp);
      assert.deepEqual([flat(first.count), first.ringed, first.rings, first.over], ['Step 1 of 2', 'credits', 1, false], `${tag}: it begins at the credits, pointing at no listing`);
      await sp.locator('[data-tour-primary]').click();
      await sp.waitForFunction(() => /That is the tour/.test((document.querySelector('[data-tour-line]') || {}).textContent || ''), null, { timeout: 60000 });
      const last = await step(sp);
      assert.deepEqual([flat(last.count), last.ringed, last.buttons], ['Step 2 of 2', 'new', ['Create your first listing', 'Close tour']]);
      await sp.locator('[data-tour-skip]').click();
      assert.deepEqual(went.filter((p) => p.startsWith('/listing')), [], `${tag}: no real listing was ever opened`);
      assert.equal(await sp.locator('[aria-expanded="true"].lv-head').count(), 0);
      await sc.close();
    }
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('the first run tour: offered once, five steps beside real parts of the screen, replayed from the menu, and without the sample it shows the credits and ends on Create your first listing, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
