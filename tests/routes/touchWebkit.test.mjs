// The installed app's touch (native-feel), walked for real in WebKit (Safari's engine) and in Chrome
// on the fake stack, at 390 by 844 with an iPhone user agent and a phone's safe areas (59px at the
// top, 34 at the bottom, tests/helpers/typesetStates.mjs SAFE_AREAS):
//   1. The plus: the red disc inside the tab bar, nothing of it above the bar's top edge, its centre
//      level with the other tabs' icons, larger than them, a target at least a tab's, red with its
//      white plus; light and dark, in Safari and in the installed app.
//   2. The touch rules, read from the computed styles: touch-action manipulation on html, body and
//      the controls (no double tap zoom; a pinch still zooms: the viewport sets no maximum scale and
//      never user-scalable=no), no tap highlight, no selection on a button, a tab, a card and an
//      icon, selection kept on a field and on the address of a card; every field 16px or more on
//      the dashboard's search, the new listing form, the listing page and the profile. Under
//      reduced motion the press scales nothing.
//   3. The Pipeline on the dashboard, at 390 and 1440: with nobody in it no line and no section,
//      and nothing underlined in the main area; with one person and with two the section with its
//      title, the count and Open, the listing card's quiet Open, which goes to the Pipeline view in
//      place, with no page load.
//   4. The header in the installed app (navigator.standalone, as iOS sets it): html.rl-standalone
//      before any script of the page runs, the row 14px under the safe area and the bar 14px taller,
//      the page starting right under it; in Safari the bar as it was.
//   5. The keyboard, as iOS opens it (the visual viewport shrinks, the layout stays): with a field
//      focused the tab bar and its fade step out and the page does not move; the field low on the
//      page is brought above the keyboard; closed, the bar and the fade are back.
//   6. The first paint with JavaScript off, light and dark: html and body the theme's paper.
//   7. Chrome: pull to refresh in the installed app. A touch pull at the top past the mark shows the
//      spinner in its glass circle, reads the dashboard's signals and its listings again (the
//      signals route, the page's own data through Next's data route) with no page load, and the
//      spinner leaves; a short pull reads nothing; in Safari (not installed) there is none. The
//      read is fresh: with the Pipeline changed inside the signals route's 60 second cache, where a
//      plain read still answers the old one, the pull brings the Pipeline as it is now.
//      Playwright's WebKit takes no touch drag, so the pull is walked in Chrome only.
// Playwright cannot run a page as the installed app, draw the bounce, open the real keyboard or show
// the long press menu (-webkit-touch-callout is read where the engine has it): those are checked by
// hand on an iPhone. The pages are served from the run's one production build
// (tests/helpers/fakeBuild.mjs), in this walk's own copy, on its own port, with service workers
// blocked, and no request leaves the browser for a supabase.co host (tests/helpers/noSupabase.mjs).
// A WebKit walk fails, never skips, when the binary is missing (tests/helpers/browsers.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { blockSupabase, noSupabaseLeft } from '../helpers/noSupabase.mjs';
import { SAFE_AREAS, SAFE_TOP } from '../helpers/typesetStates.mjs';

const PORT = 3199; const BASE = `http://localhost:${PORT}`;
const ROOT = new URL('../..', import.meta.url).pathname;
const UA_PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
// The top bar's row (components/dashboard/DashboardHeader.js SHELL_BAR) and the installed app's gap
// above it (APP_TOP).
const BAR_ROW = 60; const APP_TOP = 14;
const PAPER = { light: [250, 248, 243], dark: [27, 25, 22] };

let fake = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome)) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true; // one walk at a time (tests/helpers/devServer.mjs)
  onStuck(() => { if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  fake = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fake, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fake.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
  for (const u of ['/dashboard', '/listing/L1', '/profile']) await fetch(`${BASE}${u}`).catch(() => null);
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fake) { try { process.kill(-fake.pid); } catch (e) { /* gone */ } }
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

const people = (n) => fetch(`${BASE}/__fake/pipeline?people=${n}`).then((r) => r.text());
// The installed app, as iOS sets it; and whether the mark was on html before any script of the page
// ran (the document is parsed, its deferred scripts not yet run).
const STANDALONE = () => {
  Object.defineProperty(window.navigator, 'standalone', { get: () => true, configurable: true });
  document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive' && window.__markedAtParse == null) window.__markedAtParse = document.documentElement.classList.contains('rl-standalone'); });
};
// The keyboard, as iOS opens it: the visual viewport shrinks and the layout viewport stays.
const KEYBOARD = () => {
  const fake = new EventTarget(); let cover = 0;
  for (const [k, get] of [['height', () => window.innerHeight - cover], ['width', () => window.innerWidth], ['offsetTop', () => 0], ['offsetLeft', () => 0], ['scale', () => 1], ['pageTop', () => window.scrollY], ['pageLeft', () => 0]]) Object.defineProperty(fake, k, { get });
  Object.defineProperty(window, 'visualViewport', { get: () => fake, configurable: true });
  window.__keyboard = (px) => { cover = px; fake.dispatchEvent(new Event('resize')); };
};
const phone = async (browser, { width = 390, height = 844, scheme = 'light', app = false, motion = 'no-preference', js = true, keyboard = false } = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, serviceWorkers: 'block', viewport: { width, height }, colorScheme: scheme, reducedMotion: motion, userAgent: width < 1024 ? UA_PHONE : undefined, isMobile: width < 1024, hasTouch: width < 1024, javaScriptEnabled: js });
  await blockSupabase(ctx);
  await ctx.addInitScript(SAFE_AREAS);
  if (app) await ctx.addInitScript(STANDALONE);
  if (keyboard) await ctx.addInitScript(KEYBOARD);
  return ctx;
};
const settle = async (page, ms = 400) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(ms); };
const dashboard = async (page, path = '/dashboard') => { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); await page.locator('[data-listing-card]').first().waitFor({ state: 'attached', timeout: 60000 }); await settle(page); };
const near = (a, b, d = 0.5) => Math.abs(a - b) <= d;
const rgb = (s) => (String(s).match(/[\d.]+/g) || []).slice(0, 3).map(Number);
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// ── 1. The plus ─────────────────────────────────────────────────────────────────────────────
const PLUS = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, cy: r.top + r.height / 2, cx: r.left + r.width / 2 }; };
  const nav = document.querySelector('[data-main-nav]'); const btn = nav.querySelector('[data-tab-new]'); const disc = btn.querySelector('.mn-new-disc');
  const d = box(disc);
  const icons = [...nav.querySelectorAll('[data-nav] .mn-icon')].map(box);
  const tabs = [...nav.querySelectorAll('[data-nav]')].map(box);
  const plus = disc.querySelector('svg');
  // What is on top just above the bar's top edge, over the disc: never the plus.
  const above = document.elementFromPoint(d.cx, box(nav).top - 2);
  const inside = document.elementFromPoint(d.cx, d.cy);
  return { nav: box(nav), btn: box(btn), disc: d, icons, tabs, bg: getComputedStyle(disc).backgroundColor, color: getComputedStyle(disc).color, plusStroke: plus ? getComputedStyle(plus).stroke : null, plusW: plus ? plus.getBoundingClientRect().width : 0,
    aboveIsPlus: !!(above && btn.contains(above)), insideIsPlus: !!(inside && btn.contains(inside)), red: getComputedStyle(document.documentElement).getPropertyValue('--c-red-fill').trim(), onRed: getComputedStyle(document.documentElement).getPropertyValue('--c-on-red').trim() };
};
async function plusWalk(browser, engine) {
  walkStep(`${engine}: the plus inside the tab bar`);
  for (const scheme of ['light', 'dark']) for (const app of [false, true]) {
    const tag = `${engine} ${scheme}${app ? ', installed' : ', Safari'}`;
    const ctx = await phone(browser, { scheme, app });
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await dashboard(page);
    const p = await page.evaluate(PLUS);
    assert.ok(p.disc.top >= p.nav.top, `${tag}: the plus's top edge (${p.disc.top}) is not above the tab bar's top edge (${p.nav.top})`);
    assert.ok(p.disc.bottom <= p.nav.bottom, `${tag}: the plus inside the bar (${p.disc.bottom} to ${p.nav.bottom})`);
    assert.equal(p.aboveIsPlus, false, `${tag}: nothing of the plus above the bar`);
    assert.equal(p.insideIsPlus, true, `${tag}: the disc is the plus's target`);
    const level = p.icons.map((i) => i.cy);
    for (const cy of level) assert.ok(near(p.disc.cy, cy, 1), `${tag}: the disc's centre (${p.disc.cy}) level with the tabs' icons (${level.join(', ')})`);
    assert.ok(p.disc.w > Math.max(...p.icons.map((i) => i.w)) && p.plusW > Math.max(...p.icons.map((i) => i.w)), `${tag}: larger than the other icons (disc ${p.disc.w}, plus ${p.plusW})`);
    assert.ok(p.btn.h >= Math.min(...p.tabs.map((t) => t.h)) - 0.5 && p.btn.w >= Math.min(...p.tabs.map((t) => t.w)) - 0.5, `${tag}: a target at least a tab's (${JSON.stringify({ btn: [p.btn.w, p.btn.h], tabs: p.tabs.map((t) => [t.w, t.h]) })})`);
    assert.deepEqual(rgb(p.bg), hexRgb(p.red), `${tag}: a red disc (${p.bg})`);
    assert.deepEqual(rgb(p.color), hexRgb(p.onRed), `${tag}: a white plus (${p.color})`);
    assert.deepEqual(errors, [], `${tag}: no page error`);
    noSupabaseLeft(ctx, tag);
    await ctx.close();
  }
}

// ── 2. The touch rules ────────────────────────────────────────────────────────────────────────
const TOUCH = () => {
  const cs = (el) => getComputedStyle(el);
  const pick = (sel) => [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
  const select = (el) => { const c = cs(el); return c.webkitUserSelect || c.userSelect; };
  const read = (el) => ({ touch: cs(el).touchAction, select: select(el), callout: cs(el).webkitTouchCallout ?? null, tap: cs(el).webkitTapHighlightColor ?? null });
  return {
    html: read(document.documentElement), body: read(document.body),
    plus: read(pick('[data-tab-new]')), tab: read(pick('[data-main-nav] [data-nav]')), card: read(pick('[data-listing-card]')), icon: read(pick('[data-main-nav] svg')),
    button: read(pick('[data-select-mode], .hv-select')), address: read(pick('[data-listing-card] .lc-addr')),
    viewport: [...document.querySelectorAll('meta[name="viewport"]')].map((m) => m.content),
  };
};
// Every field on view and its size.
const FIELDS = () => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=file]), select, textarea')]
  .filter((el) => el.getClientRects().length).map((el) => ({ id: el.id || el.name || el.getAttribute('aria-label') || el.type, size: parseFloat(getComputedStyle(el).fontSize), select: getComputedStyle(el).webkitUserSelect || getComputedStyle(el).userSelect }));
async function touchWalk(browser, engine) {
  walkStep(`${engine}: the touch rules`);
  const ctx = await phone(browser);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await dashboard(page);
  const t = await page.evaluate(TOUCH);
  for (const k of ['html', 'body', 'plus', 'tab', 'card', 'button']) assert.equal(t[k].touch, 'manipulation', `${engine}: touch-action manipulation on ${k} (${t[k].touch}): no double tap zoom`);
  assert.equal(t.viewport.length, 1, `${engine}: one viewport`);
  assert.doesNotMatch(t.viewport[0], /maximum-scale|user-scalable/, `${engine}: a pinch still zooms (${t.viewport[0]})`);
  for (const k of ['html', 'plus', 'tab', 'card']) if (t[k].tap != null) assert.match(t[k].tap, /rgba\(0, 0, 0, 0\)|transparent/, `${engine}: no tap highlight on ${k} (${t[k].tap})`);
  assert.ok(t.html.tap != null || engine === 'WebKit', `${engine}: the tap highlight is read`);
  for (const k of ['plus', 'tab', 'card', 'icon', 'button']) {
    assert.equal(t[k].select, 'none', `${engine}: no selection on ${k}`);
    if (t[k].callout != null) assert.equal(t[k].callout, 'none', `${engine}: no long press menu on ${k}`);
  }
  assert.equal(t.address.select, 'text', `${engine}: the address on a card stays selectable`);
  // Every field 16px or more: the search, the new listing form, the listing page, the profile.
  const sizes = [];
  await page.locator('[data-command-open="phone"]').click(); await page.locator('.cm-input, [role="dialog"] input').first().waitFor({ timeout: 15000 }); await page.waitForTimeout(300);
  sizes.push(...(await page.evaluate(FIELDS)).map((f) => ({ ...f, at: 'the search' })));
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await page.locator('[data-tab-new]').click(); await page.locator('.lf-panel').waitFor({ timeout: 15000 }); await page.waitForTimeout(500);
  sizes.push(...(await page.evaluate(FIELDS)).map((f) => ({ ...f, at: 'the new listing form' })));
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await page.goto('/listing/L1', { waitUntil: 'load' }); await page.locator('#report').waitFor({ state: 'attached', timeout: 60000 }); await settle(page);
  const details = page.getByRole('button', { name: /^Details/ }).first();
  if (await details.count()) { await details.click(); await page.waitForTimeout(400); }
  sizes.push(...(await page.evaluate(FIELDS)).map((f) => ({ ...f, at: 'the listing page' })));
  await page.goto('/profile', { waitUntil: 'load' }); await page.locator('#profile-field-full_name').waitFor({ timeout: 60000 }); await settle(page);
  sizes.push(...(await page.evaluate(FIELDS)).map((f) => ({ ...f, at: 'the profile' })));
  assert.ok(sizes.length >= 8 && ['the search', 'the new listing form', 'the listing page', 'the profile'].every((at) => sizes.some((s) => s.at === at)), `${engine}: fields read on each page (${sizes.length})`);
  assert.deepEqual(sizes.filter((s) => s.size < 16), [], `${engine}: every field 16px or more, so a focus never zooms`);
  assert.deepEqual(sizes.filter((s) => s.select !== 'text'), [], `${engine}: every field keeps its selection`);
  assert.deepEqual(errors, [], `${engine}: no page error`);
  noSupabaseLeft(ctx, `${engine} touch`);
  await ctx.close();
  // Under reduced motion the press scales nothing (the opacity dip of lib/motion.js stands).
  const still = await phone(browser, { motion: 'reduce' });
  const sp = await still.newPage(); await dashboard(sp);
  const pressed = await sp.evaluate(async () => {
    const el = document.querySelector('[data-tab-new]'); const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, pointerId: 9 }));
    await new Promise((res) => setTimeout(res, 250));
    const out = { pressing: el.classList.contains('rl-pressing'), scale: getComputedStyle(el).scale };
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, pointerId: 9 }));
    return out;
  });
  assert.equal(pressed.pressing, true, `${engine}: the press under reduced motion`);
  assert.match(pressed.scale, /^(none|1)$/, `${engine}: under reduced motion the press scales nothing (${pressed.scale})`);
  await still.close();
}

// ── 3. The Pipeline on the dashboard ────────────────────────────────────────────────────────
const PIPE = () => {
  const main = document.querySelector('[data-shell] .ds-main');
  const sec = document.querySelector('[data-pipeline-soon]');
  const underlined = [...main.querySelectorAll('*')].filter((el) => el.getClientRects().length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && /underline/.test(getComputedStyle(el).textDecorationLine)).map((el) => el.textContent.trim().slice(0, 40));
  const text = main.innerText;
  const out = { section: !!sec, nobody: /Nobody in your Pipeline/.test(text), openPipeline: /Open Pipeline/.test(text), underlined };
  if (sec && sec.getClientRects().length) {
    const open = sec.querySelector('[data-pipeline-open]'); const oc = getComputedStyle(open); const card = getComputedStyle(sec);
    const lc = [...document.querySelectorAll('[data-listing-card] .lc-act')].find((e) => e.getClientRects().length); const lcc = lc && getComputedStyle(lc);
    const look = (c) => c && ({ font: `${c.fontSize} ${c.fontWeight}`, h: c.minHeight, radius: c.borderTopLeftRadius, border: c.borderTopWidth });
    out.title = sec.querySelector('.ps-title').textContent; out.count = sec.querySelector('[data-pipeline-count]').textContent;
    out.open = { text: open.textContent.trim(), cls: open.className.split(' ').filter((c) => /^lc-act/.test(c)), arrow: !!open.querySelector('svg'), look: look(oc), h: open.getBoundingClientRect().height };
    out.cardAct = look(lcc);
    out.card = { bg: card.backgroundColor, radius: card.borderTopLeftRadius, shadow: card.boxShadow !== 'none' };
    out.cardBg = getComputedStyle(document.querySelector('[data-listing-card]')).backgroundColor;
    out.rows = sec.querySelectorAll('[data-pipeline-soon-item]').length;
  }
  return out;
};
async function pipelineWalk(browser, engine) {
  walkStep(`${engine}: the Pipeline on the dashboard`);
  try {
    for (const width of [390, 1440]) {
      const tag = `${engine} ${width}`;
      const ctx = await phone(browser, { width, height: width < 1024 ? 844 : 900 });
      const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
      assert.equal(await people(0), '0');
      await dashboard(page);
      let p = await page.evaluate(PIPE);
      assert.deepEqual({ section: p.section, nobody: p.nobody, openPipeline: p.openPipeline }, { section: false, nobody: false, openPipeline: false }, `${tag}: nobody in the Pipeline, no line and no section (${JSON.stringify(p)})`);
      assert.deepEqual(p.underlined, [], `${tag}: nothing underlined on the dashboard`);
      for (const n of [1, 2]) {
        assert.equal(await people(n), String(n));
        await dashboard(page);
        p = await page.evaluate(PIPE);
        assert.equal(p.section, true, `${tag}: ${n} in the Pipeline, the section`);
        assert.deepEqual([p.title, p.count, p.rows], ['Pipeline', String(n), n], `${tag}: its title, the count and the people`);
        assert.deepEqual(p.open.cls, ['lc-act', 'lc-act-quiet'], `${tag}: Open is the listing card's quiet Open`);
        assert.equal(p.open.text, 'Open'); assert.equal(p.open.arrow, true, `${tag}: with its arrow`);
        if (p.cardAct) assert.deepEqual(p.open.look, p.cardAct, `${tag}: Open looks as the listing card's action (${JSON.stringify([p.open.look, p.cardAct])})`);
        assert.ok(p.open.h >= 44, `${tag}: Open 44px or more`);
        assert.deepEqual([p.card.bg, p.card.shadow], [p.cardBg, true], `${tag}: a card as the listing cards are (${JSON.stringify(p.card)})`);
        assert.deepEqual(p.underlined, [], `${tag}: nothing underlined on the dashboard`);
        assert.equal(p.openPipeline, false, `${tag}: no Open Pipeline line`);
      }
      // Open: the Pipeline view in place, no page load.
      await page.evaluate(() => { window.__samePage = true; });
      await page.locator('[data-pipeline-open]').click();
      await page.waitForURL((u) => u.searchParams.get('view') === 'pipeline', { timeout: 15000 }); await page.locator('[data-pipeline-head]').filter({ visible: true }).first().waitFor({ timeout: 15000 });
      assert.equal(await page.evaluate(() => window.__samePage === true), true, `${tag}: the Pipeline view in place, no page load`);
      assert.deepEqual(errors, [], `${tag}: no page error`);
      noSupabaseLeft(ctx, tag);
      await ctx.close();
    }
  } finally { await people(1); }
}

// ── 4. The header in the installed app ─────────────────────────────────────────────────────
const HEAD = () => {
  const bar = document.querySelector('[data-shell-bar]'); const row = bar.querySelector('.rl-header-inner'); const mark = bar.querySelector('.rl-hdr-mark');
  const main = document.querySelector('[data-shell] .ds-main'); const first = [...main.querySelectorAll('*')].find((e) => e.getClientRects().length && e.getBoundingClientRect().height > 0);
  const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: b.height }; };
  return { standalone: document.documentElement.classList.contains('rl-standalone'), atParse: window.__markedAtParse ?? null, bar: r(bar), row: r(row), mark: r(mark), mainPad: parseFloat(getComputedStyle(main).paddingTop), first: first ? r(first).top : null };
};
async function headerWalk(browser, engine) {
  walkStep(`${engine}: the header in the installed app`);
  for (const scheme of ['light', 'dark']) for (const app of [false, true]) {
    const tag = `${engine} ${scheme}${app ? ', installed' : ', Safari'}`;
    const ctx = await phone(browser, { scheme, app });
    const page = await ctx.newPage();
    await dashboard(page);
    const h = await page.evaluate(HEAD);
    const gap = app ? APP_TOP : 0;
    assert.equal(h.standalone, app, `${tag}: html.rl-standalone ${app ? 'set' : 'not set'}`);
    if (app) assert.equal(h.atParse, true, `${tag}: marked before any script of the page ran`);
    assert.ok(near(h.bar.top, 0) && near(h.bar.h, SAFE_TOP + gap + BAR_ROW), `${tag}: the bar ${SAFE_TOP} + ${gap} + ${BAR_ROW} tall (${JSON.stringify(h.bar)})`);
    assert.ok(near(h.row.top, SAFE_TOP + gap) && near(h.row.h, BAR_ROW), `${tag}: the row ${gap}px under the safe area (${JSON.stringify(h.row)})`);
    assert.ok(h.mark.top >= h.row.top - 0.5 && h.mark.bottom <= h.row.bottom + 0.5, `${tag}: the wordmark in the row`);
    assert.ok(near(h.mainPad, h.bar.h), `${tag}: the page starts right under the bar (${h.mainPad} for ${h.bar.h})`);
    assert.ok(h.first >= h.bar.bottom - 0.5, `${tag}: the first content under the bar (${h.first}, the bar to ${h.bar.bottom})`);
    noSupabaseLeft(ctx, tag);
    await ctx.close();
  }
}

// ── 5. The keyboard ─────────────────────────────────────────────────────────────────────────
const KB_STATE = () => {
  const vis = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).visibility : null; };
  return { up: document.documentElement.hasAttribute('data-keyboard'), nav: vis('[data-main-nav]'), fade: vis('[data-tab-fade]'), y: window.scrollY, h: document.documentElement.scrollHeight };
};
async function keyboardWalk(browser, engine) {
  walkStep(`${engine}: the keyboard`);
  const ctx = await phone(browser, { keyboard: true });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/profile', { waitUntil: 'load' }); await page.locator('#profile-field-full_name').waitFor({ timeout: 60000 }); await settle(page);
  const KB = 336;
  // A field low on the page, under where the keyboard will be, focused without a scroll.
  const field = await page.evaluate((kb) => {
    const fields = [...document.querySelectorAll('[data-shell] input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]), [data-shell] textarea')].filter((e) => e.getClientRects().length);
    const el = fields[fields.length - 1]; el.setAttribute('data-test-field', '');
    // Low: its bottom 140px over the screen's bottom, between where the keyboard's top will be and the tab bar.
    el.scrollIntoView({ block: 'end', behavior: 'instant' });
    window.scrollBy({ top: el.getBoundingClientRect().bottom - (window.innerHeight - 140), behavior: 'instant' });
    return { bottom: el.getBoundingClientRect().bottom, ih: window.innerHeight };
  }, KB);
  assert.ok(field.bottom > field.ih - KB, `${engine}: the field sits where the keyboard will be (${field.bottom} of ${field.ih})`);
  const rest = await page.evaluate(KB_STATE);
  assert.deepEqual([rest.up, rest.nav, rest.fade], [false, 'visible', 'visible'], `${engine}: at rest, the bar and its fade`);
  await page.evaluate(() => document.querySelector('[data-test-field]').focus({ preventScroll: true }));
  await page.evaluate((px) => window.__keyboard(px), KB); await page.waitForTimeout(900);
  const up = await page.evaluate(KB_STATE);
  assert.deepEqual([up.up, up.nav, up.fade], [true, 'hidden', 'hidden'], `${engine}: the keyboard up, the bar and its fade out of its way (${JSON.stringify(up)})`);
  assert.equal(up.h, rest.h, `${engine}: the page's height unchanged: nothing jumps`);
  const kept = await page.evaluate(() => document.querySelector('[data-test-field]').getBoundingClientRect().bottom);
  assert.ok(kept <= field.ih - KB, `${engine}: the field brought above the keyboard (${kept}, the keyboard from ${field.ih - KB})`);
  await page.evaluate(() => window.__keyboard(0)); await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(300);
  const down = await page.evaluate(KB_STATE);
  assert.deepEqual([down.up, down.nav, down.fade], [false, 'visible', 'visible'], `${engine}: the keyboard closed, the bar and its fade back`);
  assert.deepEqual(errors, [], `${engine}: no page error`);
  noSupabaseLeft(ctx, `${engine} keyboard`);
  await ctx.close();
}

// ── 6. The first paint, with JavaScript off ──────────────────────────────────────────────
async function firstPaintWalk(browser, engine) {
  walkStep(`${engine}: the first paint with JavaScript off`);
  for (const scheme of ['light', 'dark']) {
    const ctx = await phone(browser, { scheme, js: false });
    const page = await ctx.newPage();
    await page.goto('/dashboard', { waitUntil: 'load', timeout: 120000 });
    const paint = await page.evaluate(() => ({ html: getComputedStyle(document.documentElement).backgroundColor, body: getComputedStyle(document.body).backgroundColor, first: !!document.querySelector('head style[data-first-paint]') }));
    assert.equal(paint.first, true, `${engine} ${scheme}: the first paint's paper in the head`);
    assert.deepEqual([rgb(paint.html), rgb(paint.body)], [PAPER[scheme], PAPER[scheme]], `${engine} ${scheme}: html and body the theme's paper before any script (${JSON.stringify(paint)})`);
    await ctx.close();
  }
}

// ── 7. Pull to refresh (Chrome) ─────────────────────────────────────────────────────────────
async function pullWalk(browser) {
  walkStep('Chrome: pull to refresh in the installed app');
  // Safari, not installed: none.
  const web = await phone(browser);
  const wp = await web.newPage(); await dashboard(wp);
  assert.equal(await wp.locator('[data-pull-refresh]').count(), 0, 'Safari: no pull to refresh');
  await web.close();
  const ctx = await phone(browser, { app: true });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  // The signals from their route, and the listings from the page's own data (Next's data route).
  let reads = 0; let data = 0;
  page.on('request', (r) => { if (r.url().includes('/api/assistant/signals')) reads += 1; if (/\/_next\/data\/[^/]+\/dashboard\.json/.test(r.url())) data += 1; });
  for (const view of ['/dashboard', '/dashboard?view=pipeline']) {
    await dashboard(page, view);
    await page.evaluate(() => { window.__samePage = true; window.__phases = []; const mo = new MutationObserver(() => { const el = document.querySelector('[data-pull-refresh]'); const ph = el && el.getAttribute('data-pull-refresh'); if (ph && window.__phases[window.__phases.length - 1] !== ph) window.__phases.push(ph); }); mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-pull-refresh'] }); });
    assert.equal(await page.evaluate(() => document.querySelector('[data-pull-refresh]')?.getAttribute('data-pull-refresh')), 'idle', `${view}: the spinner waits, unseen`);
    const cdp = await ctx.newCDPSession(page);
    const pull = async (dy) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 260 }] });
      for (let y = 20; y <= dy; y += 20) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 260 + y }] }); await page.waitForTimeout(16); }
      await page.waitForTimeout(80);
      const at = await page.evaluate(() => ({ phase: document.querySelector('[data-pull-refresh]').getAttribute('data-pull-refresh'), y: window.scrollY }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return at;
    };
    // Fresh, not the signals route's 60 second cache (pages/api/assistant/signals.js): a fresh read
    // puts the Pipeline as it stands in the cache, the Pipeline then changes on the fake stack, a
    // plain read inside the minute still answers the cached one, and the pull brings the change.
    const shown = () => page.evaluate(() => { const c = document.querySelector('[data-pipeline-count]'); return c ? Number(c.textContent) : document.querySelectorAll('[data-person]').length; });
    const read = (q) => page.evaluate((u) => fetch(u).then((r) => r.json()).then((j) => ({ cached: !!j.cached, people: ((j.signals && j.signals.people) || []).length })), `/api/assistant/signals${q}`);
    const plain = () => read('');
    const was = await shown(); const now = was === 1 ? 2 : 1;
    assert.deepEqual(await read('?fresh=1'), { cached: false, people: was }, `${view}: a fresh read answers the Pipeline as the page shows it`);
    assert.equal(await (await fetch(`${BASE}/__fake/pipeline?people=${now}`)).text(), String(now), `${view}: the Pipeline changed to ${now}`);
    assert.deepEqual(await plain(), { cached: true, people: was }, `${view}: a plain read inside the minute answers the cache, the Pipeline as it was`);
    // A short pull: shown, not armed, and nothing read.
    const before = reads; const dataBefore = data;
    let at = await pull(60);
    assert.equal(at.phase, 'pulling', `${view}: a short pull shows the circle on its way (${JSON.stringify(at)})`);
    await page.waitForTimeout(800);
    assert.deepEqual([reads, data], [before, dataBefore], `${view}: a short pull reads nothing`);
    // Past the mark: armed, then the read, the spinner, and it leaves.
    at = await pull(240);
    assert.deepEqual(at, { phase: 'armed', y: 0 }, `${view}: past the mark, armed, the page at its top`);
    await page.waitForFunction(() => document.querySelector('[data-pull-refresh]').getAttribute('data-pull-refresh') === 'idle', null, { timeout: 15000 });
    const phases = await page.evaluate(() => window.__phases);
    assert.deepEqual(phases.slice(phases.indexOf('armed')), ['armed', 'busy', 'leaving', 'idle'], `${view}: the spinner shows while it reads, then leaves (${phases.join(', ')})`);
    assert.deepEqual([reads, data], [before + 1, dataBefore + 1], `${view}: the signals and the listings read again, once each`);
    assert.equal(await shown(), now, `${view}: the pull brought the Pipeline as it is now (${now}), not the cached ${was}`);
    assert.equal(await page.evaluate(() => window.__samePage === true), true, `${view}: no page load`);
    const ring = await page.evaluate(() => { const r = document.querySelector('.pr-ring'); const b = r.getBoundingClientRect(); const bar = document.querySelector('[data-shell-bar]').getBoundingClientRect(); return { glass: r.classList.contains('rl-glass'), top: b.top, bar: bar.bottom }; });
    assert.ok(ring.glass && ring.top >= ring.bar, `${view}: a glass circle under the top bar (${JSON.stringify(ring)})`);
    await cdp.detach();
  }
  await fetch(`${BASE}/__fake/pipeline?people=1`);
  assert.deepEqual(errors, [], 'Chrome: no page error');
  noSupabaseLeft(ctx, 'Chrome pull');
  await ctx.close();
}

async function walk(browserType, launch, engine) {
  const browser = await browserType.launch(launch);
  try {
    await plusWalk(browser, engine);
    await touchWalk(browser, engine);
    await pipelineWalk(browser, engine);
    await headerWalk(browser, engine);
    await keyboardWalk(browser, engine);
    await firstPaintWalk(browser, engine);
    if (engine === 'Chrome') await pullWalk(browser);
  } finally { await browser.close(); }
}

test('the installed app\'s touch in WebKit at 390: the plus, the touch rules, the Pipeline, the header, the keyboard, the first paint', { timeout: 600000 }, async () => {
  requireWebkit();
  await walk(pw.webkit, {}, 'WebKit');
});
test('the same in Chrome, and pull to refresh', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 600000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'Chrome'));
