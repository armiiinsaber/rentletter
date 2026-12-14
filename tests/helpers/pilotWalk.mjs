// tests/helpers/pilotWalk.mjs  What the four walks of the pilot onboarding work share
// (tests/routes/pilotWebkit.test.mjs, sampleWebkit, tourWebkit, screeningWebkit): a new realtor
// account made the way the sign up makes one, the founder office's session, and the measures of
// the line rule and of a real button. Each walk file starts its own fake stack server in its own
// turn; nothing here starts one.
import assert from 'node:assert/strict';
import { readPage, pageProblems } from './textLines.mjs';

export const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
export const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
export const HOT = /\.hot-update\.json|due to access control checks/;
export const OFFICE_PASSWORD = 'pilot-office-walk-2026';
export const FOUNDER_MAIL = 'office@founder.test';
const PASSWORD = 'realtor-pass-123';

// guard(ctx): the walk file's own stop on supabase.co, put on every context made here (the build
// inlines the Supabase address; tests/fakeBuild.test.mjs reads each walk file for it).
export function pilotTools(BASE, guard) {
  const fake = (path, init) => fetch(`${BASE}${path}`, init).then((r) => r.json());
  const rows = async (table) => (await fake(`/__fake/rows?table=${table}`)).rows;
  const context = async (browser, width, { phone = width < 800, height = width < 800 ? 844 : 900 } = {}) => {
    const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
    await guard(ctx);
    return ctx;
  };
  const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
  const open = async (page, path) => {
    try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
    catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
    await settle(page);
  };
  // db/036, db/037 and db/039 have run (or, with pilot false, the first two alone).
  const migrated = async ({ pilot = true } = {}) => { await fake('/__fake/verification?on=1'); await fake('/__fake/checks?on=1'); return (await fake(`/__fake/pilot?on=${pilot ? 1 : 0}`)).on; };
  // A new realtor account, as the sign up page and the auth server make one: the user, the
  // confirmed email, the profiles row from the database's own trigger, and a session's token.
  // data is what the sign up page carries in the account's own details (a pilot code).
  const account = async (email, data = {}) => {
    await fake('/__fake/auth?limits=clear');
    await fake('/__fake/auth?signup=1', { method: 'POST', body: JSON.stringify({ email, password: PASSWORD, data }) });
    await fake(`/__fake/auth?confirm=${encodeURIComponent(email)}`);
    return (await fake(`/__fake/auth?token=${encodeURIComponent(email)}`)).token;
  };
  const signedIn = async (ctx, token) => ctx.addCookies([{ name: 'sb-fake-auth-token', value: token, url: BASE }]);
  // A context signed in as a new realtor who has given their name (the one onboarding step).
  // asked: the screening question was already skipped, so the dashboard is the first screen.
  const realtor = async (browser, width, { email, name = 'Pat Pilot', data = {}, asked = true } = {}) => {
    const token = await account(email, data);
    const ctx = await context(browser, width);
    await signedIn(ctx, token);
    const named = await ctx.request.post(`${BASE}/api/profile/update`, { data: { full_name: name, onboarding_step: 'done', onboarding_completed_at: new Date().toISOString() } });
    assert.equal(named.status(), 200, `${email} has a name`);
    if (asked) { const r = await ctx.request.post(`${BASE}/api/onboarding/screening`, { data: { skip: true } }); assert.ok([200, 503].includes(r.status()), 'the screening question is answered, or is not there yet'); }
    return { ctx, token, email };
  };
  const profileOf = async (email) => (await rows('profiles')).find((p) => p.email === email) || null;
  // The founder office's own session, through its sign in.
  const office = async () => {
    const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: OFFICE_PASSWORD }) });
    assert.equal(login.status, 200, 'the founder signs in to the office');
    const session = decodeURIComponent(/rl_admin=([^;]+)/.exec(login.headers.get('set-cookie') || '')[1]);
    return {
      session,
      into: (ctx) => ctx.addCookies([{ name: 'rl_admin', value: session, url: BASE, httpOnly: true, sameSite: 'Strict' }]),
      post: async (path, body) => { const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: `rl_admin=${encodeURIComponent(session)}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; },
      get: async (path) => { const r = await fetch(`${BASE}${path}`, { headers: { cookie: `rl_admin=${encodeURIComponent(session)}` } }); return { status: r.status, body: await r.json().catch(() => ({})) }; },
    };
  };
  // The line rule on the whole page, or on the blocks whose path holds `only`.
  const lines = async (page, only = null) => pageProblems(await readPage(page)).filter((p) => !only || only.test(p));
  // How a control is drawn and what it is: a real button (or a link drawn as one), 44px or taller,
  // with a surface of its own, never underlined text.
  const button = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const clear = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent'; return { tag: el.tagName, underlined: /underline/.test(c.textDecorationLine), tall: Math.round(el.getBoundingClientRect().height) >= 44, surface: !clear(c.backgroundColor) || (c.borderTopStyle !== 'none' && parseFloat(c.borderTopWidth) > 0) }; });
  const isButton = async (loc, what, { tag = 'BUTTON' } = {}) => { const b = await button(loc); assert.deepEqual(b, { tag, underlined: false, tall: true, surface: true }, `${what} is a real button`); };
  const mailTo = (to) => fake(`/__fake/mail?to=${encodeURIComponent(to)}`);
  return { fake, rows, context, settle, open, migrated, account, signedIn, realtor, profileOf, office, lines, button, isButton, mailTo };
}
