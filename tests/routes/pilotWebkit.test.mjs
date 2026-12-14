// Pilot links, walked in WebKit and in Chrome over the fake stack in production (lib/pilot,
// pages/pilot/[code].js, components/onboarding/PilotLinks.js, db/039-pilot-onboarding.sql):
//   0. before db/039 has run: no pilot page, and nothing of pilot links on the founder's Checks tab
//   1. the founder makes a link on the Checks tab: the company, 100 credits, 90 days and 5 sign
//      ups unless typed otherwise; the link is /pilot/<slug>-<four characters>, copied with a
//      real button
//   2. the page at 320, 390, 1440 and 1920: the company, one plain line from the link's own numbers and
//      one real button, Start your pilot, with no line broken to one word
//   3. a realtor signs up through it: the code is carried to the sign up, and on the first
//      dashboard the account holds 100 credits from one ledger row made by system with the link
//      and its expiry; a second load grants nothing more
//   4. the founder is told: one email, a New mark on the link until its sign ups are opened, and
//      the link's name beside the realtor in the pilot numbers
//   5. a full link and a link switched off: the page says the pilot link is no longer active, the
//      sign up still works as any other, and no credit is granted
// The fake stack server is this file's own, started in its turn (tests/helpers/devServer.mjs).
// RL_SHOTS=<folder> also writes screenshots there; it changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { takeTurn, giveTurn, leaveTurn, onStuck, walkStep, START_TIMEOUT, STOP_TIMEOUT } from '../helpers/devServer.mjs';
import { fakeBuild } from '../helpers/fakeBuild.mjs';
import { requireWebkit, playwright as pw, haveWebkit, haveChrome, chromeBin } from '../helpers/browsers.mjs';
import { reap } from '../helpers/reap.mjs';
import { pilotTools, flat, HOT, OFFICE_PASSWORD, FOUNDER_MAIL } from '../helpers/pilotWalk.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const PORT = 3218; const BASE = process.env.PILOT_BASE || `http://localhost:${PORT}`;
const SHOTS = process.env.RL_SHOTS || '';
let fakeServer = null; let turn = false;
const listeners = (port) => { try { return execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
before(async () => {
  if (!(haveWebkit || haveChrome) || process.env.PILOT_BASE) return;
  if (!(await takeTurn())) return; // the file is leaving: its hook already gave up
  turn = true;
  onStuck(() => { if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } } for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } } });
  walkStep('building the fake stack for production');
  for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  await fakeBuild(PORT); // one build a run, copied to this walk's own folder (tests/helpers/fakeBuild.mjs)
  walkStep('starting the fake stack server');
  fakeServer = spawn(process.execPath, ['tests/helpers/fakeNextServer.mjs', String(PORT), 'prod', '3'], { cwd: ROOT, env: { ...process.env, FAKE_AUTH: '1', ADMIN_PASSWORD: OFFICE_PASSWORD, VERIFICATION_EMAIL_TO: FOUNDER_MAIL }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); reap(fakeServer, 'the fake stack server');
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the fake stack server did not start')), 180000); fakeServer.stdout.on('data', (d) => { if (/ready/.test(String(d))) { clearTimeout(t); res(); } }); });
}, { timeout: START_TIMEOUT + 600000 });
after(async () => {
  leaveTurn();
  if (fakeServer) { try { process.kill(-fakeServer.pid); } catch (e) { /* gone */ } }
  if (!process.env.PILOT_BASE) for (const pid of listeners(PORT)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  if (turn) giveTurn();
}, { timeout: STOP_TIMEOUT });

// No request of a walk's browser reaches a supabase.co host: every context is guarded.
const T = pilotTools(BASE, (ctx) => ctx.route(/supabase\.co\//, (r) => r.abort()));
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const ledgerOf = async (profileId) => (await T.rows('credit_ledger')).filter((r) => r.profile_id === profileId);

async function walk(engine, launch, tag) {
  const browser = await engine.launch(launch);
  try {
    const errors = []; const watch = (p) => p.on('pageerror', (e) => { if (!HOT.test(e.message)) errors.push(e.message); });
    const founder = await T.office();

    // ── 0. Before db/039 ──
    walkStep(`${tag}: before the file`);
    await T.migrated({ pilot: tag === 'wk' ? false : true });
    if (tag === 'wk') {
      const gone = await fetch(`${BASE}/pilot/dash-7k2q`);
      assert.equal(gone.status, 404, `${tag}: before the file there is no pilot page`);
      const c0 = await T.context(browser, 1440); await founder.into(c0); const p0 = await c0.newPage(); watch(p0);
      await T.open(p0, '/admin/checks'); await p0.locator('[data-checks-grant]').waitFor({ timeout: 60000 });
      await p0.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      assert.equal(await p0.locator('[data-pilot-links]').count(), 0, `${tag}: and nothing of pilot links on the Checks tab`);
      assert.equal((await founder.post('/api/pilot/links', { action: 'create', company: 'Dash' })).status, 503);
      await c0.close();
      assert.equal(await T.migrated({ pilot: true }), true);
    }

    // ── 1. The founder makes a link ──
    walkStep(`${tag}: the founder makes a link`);
    const desk = await T.context(browser, 1440); await founder.into(desk); const office = await desk.newPage(); watch(office);
    await T.open(office, '/admin/checks'); await office.locator('[data-pilot-links]').waitFor({ timeout: 60000 });
    assert.deepEqual([await office.locator('[data-pilot-credits-field]').inputValue(), await office.locator('[data-pilot-days-field]').inputValue(), await office.locator('[data-pilot-max-field]').inputValue()], ['100', '90', '5'], `${tag}: 100 credits, 90 days and 5 sign ups unless typed otherwise`);
    const company = `Dash ${tag === 'wk' ? 'West' : 'East'}`; const slug = company.toLowerCase().replace(' ', '-');
    await office.locator('[data-pilot-company-field]').fill(company);
    await T.isButton(office.locator('[data-pilot-create]'), `${tag}: Create link`);
    await office.locator('[data-pilot-create]').click();
    const card = office.locator(`[data-pilot-link^="${slug}-"]`); await card.waitFor({ timeout: 30000 });
    const code = await card.getAttribute('data-pilot-link');
    assert.match(code, new RegExp(`^${slug}-[a-z2-9]{4}$`), `${tag}: the code is the company's slug and four random characters`);
    assert.equal(flat(await card.locator('[data-pilot-url]').innerText()), `https://rentletter.ca/pilot/${code}`);
    assert.equal(flat(await card.locator('[data-pilot-count]').innerText()), '0 of 5 signed up. 100 credits, 90 days.');
    for (const sel of ['[data-pilot-copy]', '[data-pilot-signups-open]', '[data-pilot-switch]']) assert.equal((await T.button(card.locator(sel))).tag, 'BUTTON', `${tag}: ${sel} is a button`);
    assert.equal(flat(await card.locator('[data-pilot-copy]').innerText()), 'Copy link');

    // ── 2. The page, at 320, 390 and on a desktop ──
    walkStep(`${tag}: the pilot page`);
    for (const w of [320, 390, 1440, 1920]) {
      const c = await T.context(browser, w); const p = await c.newPage(); watch(p);
      await T.open(p, `/pilot/${code}`); await p.locator('[data-pilot-start]').waitFor({ timeout: 60000 });
      assert.equal(flat(await p.locator('[data-pilot-company]').innerText()), company, `${tag} ${w}: the company's name`);
      assert.equal(flat(await p.locator('[data-pilot-line]').innerText()), '100 Rentletter checks to use over 90 days.', `${tag} ${w}: one plain line, from the link's own numbers`);
      assert.equal(flat(await p.locator('[data-pilot-start]').innerText()), 'Start your pilot');
      await T.isButton(p.locator('[data-pilot-start]'), `${tag} ${w}: Start your pilot`, { tag: 'A' });
      assert.equal(await p.locator('main a, main button').count(), 2, `${tag} ${w}: one action beside the wordmark`);
      assert.deepEqual(await T.lines(p), [], `${tag} ${w}: no line of the page breaks to one word or a few`);
      assert.doesNotMatch(await p.locator('body').innerText(), /Ontario|British Columbia|\bBC\b/, `${tag} ${w}: no province named`);
      if (w === 390) await shot(p, `pilot-page-${tag}-390`);
      await c.close();
    }

    // ── 3. A realtor signs up through it ──
    walkStep(`${tag}: a sign up through the link`);
    const email = `pilot.first.${tag}@harbourhomes.ca`;
    const rc = await T.context(browser, 390); const rp = await rc.newPage(); watch(rp);
    let carried = null;
    await rp.route(/supabase\.co\/auth\/v1\/signup/, async (route) => {
      const sent = JSON.parse(route.request().postData() || '{}'); carried = sent.data || null;
      await T.fake('/__fake/auth?limits=clear');
      const j = await T.fake('/__fake/auth?signup=1', { method: 'POST', body: JSON.stringify({ email: sent.email, password: sent.password, data: sent.data }) });
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(j.signedUp) });
    });
    await T.open(rp, `/pilot/${code}`);
    await Promise.all([rp.waitForURL(/\/signup\?pilot=/, { timeout: 60000 }), rp.locator('[data-pilot-start]').click()]);
    assert.equal(new URL(rp.url()).searchParams.get('pilot'), code, `${tag}: the button carries the code to the sign up`);
    await rp.locator('#email').waitFor({ timeout: 60000 }); await T.settle(rp);
    await rp.locator('#email').fill(email); await rp.locator('#password').fill('realtor-pass-123'); await rp.locator('#confirm').fill('realtor-pass-123');
    await rp.locator('input[type="checkbox"]').evaluate((el) => el.click());
    await rp.getByRole('button', { name: /Create account/ }).click();
    await rp.getByText('Check your email').first().waitFor({ timeout: 60000 });
    assert.equal(carried && carried.pilot_code, code, `${tag}: the new account carries the code in its own details`);
    assert.ok((await rc.cookies()).some((k) => k.name === 'rl_pilot' && k.httpOnly), `${tag}: and the browser holds it in a cookie no script can read`);
    await T.fake(`/__fake/auth?confirm=${encodeURIComponent(email)}`);
    await T.signedIn(rc, (await T.fake(`/__fake/auth?token=${encodeURIComponent(email)}`)).token);
    assert.equal((await rc.request.post(`${BASE}/api/profile/update`, { data: { full_name: `Pat Pilot ${tag}`, onboarding_step: 'done', onboarding_completed_at: new Date().toISOString() } })).status(), 200);
    const me = await T.profileOf(email);
    assert.equal((await ledgerOf(me.id)).length, 0, `${tag}: nothing is granted before the first dashboard`);
    await T.open(rp, '/dashboard');
    // The optional question comes first; skipped, the dashboard follows.
    await rp.locator('[data-screening-skip]').click({ timeout: 60000 });
    await rp.locator('[data-pilot-note="granted"]').waitFor({ timeout: 60000 }); await T.settle(rp);
    assert.equal(flat(await rp.locator('[data-pilot-note="granted"]').innerText()), `Your pilot has started with ${company}.`);
    await rp.locator('[data-credit-line]').waitFor({ timeout: 30000 });
    assert.match(flat(await rp.locator('[data-credit-line]').innerText()), /^100 Rentletter checks left\. Your pilot ends [A-Z][a-z]+ \d{1,2}, 20\d\d\.$/, `${tag}: 100 credits, and the day the pilot ends`);
    const mine = await ledgerOf(me.id);
    assert.equal(mine.length, 1, `${tag}: one ledger row`);
    const link = (await T.fake('/__fake/pilot')).links.find((l) => l.code === code);
    assert.deepEqual([mine[0].delta, mine[0].reason, mine[0].actor, mine[0].pilot_link_id, mine[0].note], [100, 'grant', 'system', link.id, `Pilot link ${code}`], `${tag}: a grant made by system that names its link`);
    const days = (new Date(mine[0].expires_at).getTime() - new Date(mine[0].created_at).getTime()) / 86400000;
    assert.ok(Math.abs(days - 90) < 0.01, `${tag}: with the link's expiry, 90 days (${days})`);
    assert.ok(!(await rc.cookies()).some((k) => k.name === 'rl_pilot' && k.value), `${tag}: the cookie is spent`);
    if (tag === 'wk') await shot(rp, 'pilot-dashboard-wk-390');
    // A second load, and the link opened again, grant nothing more.
    await T.open(rp, '/dashboard'); await rp.locator('[data-credit-line]').waitFor({ timeout: 60000 });
    assert.equal(await rp.locator('[data-pilot-note]').count(), 0, `${tag}: the note is said once`);
    await T.open(rp, `/pilot/${code}`); await T.open(rp, '/dashboard'); await rp.locator('[data-credit-line]').waitFor({ timeout: 60000 });
    assert.equal((await ledgerOf(me.id)).length, 1, `${tag}: one grant an account a link`);
    assert.match(flat(await rp.locator('[data-credit-line]').innerText()), /^100 Rentletter checks left\./);
    await rc.close();

    // ── 4. The founder is told ──
    walkStep(`${tag}: the founder is told`);
    const mail = (await T.mailTo(FOUNDER_MAIL)).filter((m) => m.subject.includes(company));
    assert.equal(mail.length, 1, `${tag}: one email to the founder`);
    assert.equal(mail[0].subject, `Pat Pilot ${tag} signed up through the ${company} pilot link`);
    assert.match(mail[0].text, /Granted: 100 credits, 90 days\. 1 of 5 places on this link are taken\./);
    await T.open(office, '/admin/checks'); await office.locator(`[data-pilot-link="${code}"] [data-pilot-new]`).waitFor({ timeout: 60000 });
    const again = office.locator(`[data-pilot-link="${code}"]`);
    assert.match(flat(await again.locator('[data-pilot-new]').textContent()), /^1 new$/, `${tag}: a New mark on the link`);
    assert.equal(flat(await again.locator('[data-pilot-count]').innerText()), '1 of 5 signed up. 100 credits, 90 days.');
    await again.locator('[data-pilot-signups-open]').click();
    await again.locator('[data-pilot-signup]').first().waitFor({ timeout: 30000 });
    assert.match(flat(await again.locator('[data-pilot-signup]').first().textContent()), new RegExp(`^Pat Pilot ${tag} \\(${email.replace(/\./g, '\\.')}\\), `), `${tag}: who signed up, the newest first`);
    assert.equal(await again.locator('[data-pilot-signup-new]').count(), 1, `${tag}: marked New`);
    await office.waitForFunction((c) => !document.querySelector(`[data-pilot-link="${c}"] [data-pilot-new]`), code, { timeout: 30000 });
    await T.open(office, '/admin/checks'); await office.locator(`[data-pilot-link="${code}"]`).waitFor({ timeout: 60000 });
    assert.equal(await office.locator(`[data-pilot-link="${code}"] [data-pilot-new]`).count(), 0, `${tag}: once its sign ups were opened, nothing of the link is new`);
    await office.locator('[data-checks-pilot] [data-pilot-row]').first().waitFor({ timeout: 60000 });
    const row = office.locator('[data-checks-pilot] [data-pilot-row]').filter({ hasText: `Pat Pilot ${tag}` });
    assert.equal(flat(await row.locator('[data-pilot-from]').innerText()), company, `${tag}: the pilot numbers name the link the realtor came from`);
    assert.equal(flat(await row.locator('[data-pilot-screening]').innerText()), 'Not answered');

    // ── 5. A full link, and a link switched off ──
    walkStep(`${tag}: a full link and a link switched off`);
    const small = (await founder.post('/api/pilot/links', { action: 'create', company: `Solo ${tag}`, credits: 25, days: 30, maxSignups: 1 })).body.link;
    const first = await T.realtor(browser, 390, { email: `solo.one.${tag}@harbourhomes.ca`, name: 'Sol One', data: { pilot_code: small.code } });
    const fp = await first.ctx.newPage(); watch(fp);
    await T.open(fp, '/dashboard'); await fp.locator('[data-pilot-note="granted"]').waitFor({ timeout: 60000 });
    assert.match(flat(await fp.locator('[data-credit-line]').innerText()), /^25 Rentletter checks left\./, `${tag}: the link's own credits`);
    await first.ctx.close();
    for (const w of [320, 390, 1440, 1920]) {
      const c = await T.context(browser, w); const p = await c.newPage(); watch(p);
      await T.open(p, `/pilot/${small.code}`); await p.locator('[data-pilot-page="inactive"]').waitFor({ timeout: 60000 });
      assert.equal(flat(await p.locator('h1').innerText()), 'This pilot link is no longer active.', `${tag} ${w}: a full link says one plain line`);
      await T.isButton(p.locator('[data-pilot-signup]'), `${tag} ${w}: Create your account`, { tag: 'A' });
      assert.equal(await p.locator('[data-pilot-signup]').getAttribute('href'), '/signup', `${tag} ${w}: and the sign up is the usual one`);
      assert.deepEqual(await T.lines(p), [], `${tag} ${w}: no line breaks to one word or a few`);
      assert.ok(!(await c.cookies()).some((k) => k.name === 'rl_pilot'), `${tag} ${w}: no code is kept`);
      await c.close();
    }
    // A sign up that still carried the full link's code: the account is as any other, with one plain line.
    const late = await T.realtor(browser, 390, { email: `solo.two.${tag}@harbourhomes.ca`, name: 'Sol Two', data: { pilot_code: small.code } });
    const lp = await late.ctx.newPage(); watch(lp);
    await T.open(lp, '/dashboard'); await lp.locator('[data-pilot-note="inactive"]').waitFor({ timeout: 60000 }); await T.settle(lp);
    assert.equal(flat(await lp.locator('[data-pilot-note="inactive"]').innerText()), 'That pilot link is no longer active. Your account is ready to use.');
    assert.deepEqual(await T.lines(lp, /data-pilot-note/), [], `${tag}: the line reads even`);
    const lateRow = await T.profileOf(late.email);
    assert.equal((await ledgerOf(lateRow.id)).length, 0, `${tag}: no credit was granted`);
    assert.equal(await lp.locator('[data-credit-line]').count(), 0);
    assert.equal(await lp.locator('[data-listing-card][data-sample]').count(), 1, `${tag}: and the account works as any other, its sample listing there`);
    await T.open(lp, '/dashboard'); await lp.locator('[data-listing-card]').first().waitFor({ timeout: 60000 });
    assert.equal(await lp.locator('[data-pilot-note]').count(), 0, `${tag}: said once`);
    await late.ctx.close();
    // Switched off, on the Checks tab.
    await T.open(office, '/admin/checks'); const mineCard = office.locator(`[data-pilot-link="${code}"]`); await mineCard.waitFor({ timeout: 60000 });
    assert.equal(flat(await mineCard.locator('[data-pilot-switch]').innerText()), 'Switch off');
    await mineCard.locator('[data-pilot-switch]').click();
    await office.locator(`[data-pilot-link="${code}"][data-pilot-active="false"]`).waitFor({ timeout: 30000 });
    assert.equal(await mineCard.locator('[data-pilot-off]').count(), 1, `${tag}: the link reads switched off`);
    const offCtx = await T.context(browser, 390); const op = await offCtx.newPage(); watch(op);
    await T.open(op, `/pilot/${code}`); await op.locator('[data-pilot-page="inactive"]').waitFor({ timeout: 60000 });
    assert.equal(flat(await op.locator('h1').innerText()), 'This pilot link is no longer active.');
    await offCtx.close();
    const offOne = await T.realtor(browser, 390, { email: `off.one.${tag}@harbourhomes.ca`, name: 'Off One', data: { pilot_code: code } });
    const fo = await offOne.ctx.newPage(); watch(fo);
    await T.open(fo, '/dashboard'); await fo.locator('[data-pilot-note="inactive"]').waitFor({ timeout: 60000 });
    assert.equal((await ledgerOf((await T.profileOf(offOne.email)).id)).length, 0, `${tag}: a link switched off grants nothing`);
    await offOne.ctx.close();
    assert.equal((await T.fake('/__fake/pilot')).signups.filter((s) => s.link_id === link.id).length, 1, `${tag}: the link holds the one sign up it had`);
    await desk.close();
    assert.deepEqual(errors, [], `${tag}: no page error`);
  } finally { await browser.close(); }
}

test('a pilot link: the founder makes it, a realtor signs up through it and holds 100 credits, a full or switched off link grants none, in WebKit', { timeout: 420000 }, async () => { requireWebkit(); await walk(pw.webkit, {}, 'wk'); });
test('the same in Chrome', { skip: haveChrome ? false : 'Chrome binary absent', timeout: 420000 }, () => walk(pw.chromium, { executablePath: chromeBin }, 'cr'));
