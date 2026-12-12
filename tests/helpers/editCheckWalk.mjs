// tests/helpers/editCheckWalk.mjs  What the three walks of the edit check share
// (tests/routes/editCheckCleanWebkit.test.mjs, editCheckFreshWebkit, editCheckPhotoWebkit): the
// tenant's upload step with a synthetic credit report (tests/fixtures/creditReports/build.mjs,
// nobody's report), the realtor's open card, and the line rule on what this work drew. Each walk
// file starts its own fake stack server in its own turn; nothing here starts one.
import assert from 'node:assert/strict';
import { readPage, pageProblems } from './textLines.mjs';
import { makeReport } from '../fixtures/creditReports/build.mjs';

export const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
export const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
export const HOT = /\.hot-update\.json|due to access control checks/;

// guard(ctx): the walk file's own stop on supabase.co, put on every context made here (the build
// inlines the Supabase address; tests/fakeBuild.test.mjs reads each walk file for it).
export function walkTools(BASE, guard) {
  const fake = (path) => fetch(`${BASE}${path}`).then((r) => r.json());
  const context = async (browser, width, { phone = false, height = 900 } = {}) => {
    const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce', ...(phone ? { userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
    await guard(ctx);
    return ctx;
  };
  const settle = async (page) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); };
  const open = async (page, path) => {
    try { await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
    catch (e) { if (!/interrupted by another navigation/.test(String(e.message))) throw e; await page.waitForLoadState('load'); await page.waitForTimeout(400); await page.goto(path, { waitUntil: 'load', timeout: 120000 }); }
    await page.locator('html[data-landed]').waitFor({ timeout: 60000 }).catch(() => {});
    await settle(page);
  };
  // The applicant's open card on the listing page, with the checklist in view and its reads done.
  const applicant = async (page, link) => {
    await open(page, `/listing/L1?applicant=${link}&panel=checklist`);
    await page.locator(`#checklist-${link}`).waitFor({ timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await settle(page);
  };
  // The tenant's upload step: the file goes in from the credit row's own Add, the row settles,
  // and the documents are sent. `at` is the upload page's path (a link the tenant was mailed) or
  // nothing, for a request minted here. file: { name, mimeType, buffer }.
  const upload = async (page, link, file, { at = null } = {}) => {
    const path = at || `/upload/${(await fake(`/__fake/docreq?link=${link}&credit=1&renew=1`)).token}`;
    await page.goto(path, { waitUntil: 'load', timeout: 120000 });
    await page.getByRole('list', { name: 'Your document set' }).waitFor({ timeout: 60000 });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Add your credit report' }).click()]);
    await chooser.setFiles(file);
    await page.getByRole('listitem', { name: /A credit report, added/ }).waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !/Reading…|Waiting|Analyzing/.test(document.body.innerText), null, { timeout: 60000 });
    await page.getByRole('button', { name: /Review .*& submit/ }).click();
    await page.getByRole('button', { name: /^Submit \d document/ }).click();
    await page.getByText(/Documents received|all set/).first().waitFor({ timeout: 60000 });
    await page.waitForLoadState('load');
  };
  // A synthetic report as the file chooser takes it. The name carries the applicant's, which the
  // fake model reads as the name on the report; "aged" in it dates the report 45 days back.
  const report = async (kind, name) => ({ name, mimeType: 'application/pdf', buffer: await makeReport(kind, { today: new Date() }) });
  // The line rule on what this work drew: no line of one word, none short beside its block.
  const lines = async (page) => pageProblems(await readPage(page)).filter((p) => /edit-check|data-edit|editCheck/i.test(p));
  // What the realtor's block says: the eyebrow, then each check's lines.
  const block = async (page, link) => {
    const el = page.locator(`#edit-check-${link}`);
    await el.waitFor({ timeout: 30000 });
    return {
      el,
      result: await el.getAttribute('data-edit-check'),
      count: Number(await el.getAttribute('data-edit-count')),
      eyebrow: flat(await el.locator('div').first().textContent()), // the text as written: the page draws it in capitals
      results: (await el.locator('[data-edit-line]').allInnerTexts()).map(flat),
      reasons: (await el.locator('[data-edit-reason]').allInnerTexts()).map(flat),
      notes: (await el.locator('[data-edit-note]').allInnerTexts()).map(flat),
      ask: await el.locator('[data-edit-ask]').count(),
    };
  };
  // How a control is drawn: a button with a surface of its own, never bare or underlined text.
  const look = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const clear = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent'; return { tag: el.tagName, line: c.textDecorationLine, h: Math.round(el.getBoundingClientRect().height) >= 44, surface: !clear(c.backgroundColor) || (c.borderTopStyle !== 'none' && parseFloat(c.borderTopWidth) > 0) }; });
  // The block is its own, on paper: no red, no ink instrument surface, no tick and no icon in it.
  const plainBlock = async (page, link) => {
    const found = await page.locator(`#edit-check-${link}`).evaluate((el) => {
      const rgb = (v) => (String(v).match(/\d+(\.\d+)?/g) || []).slice(0, 4).map(Number);
      const red = ([r, g, b, a = 1]) => a > 0 && r > 150 && g < 80 && b < 80;
      const dark = ([r, g, b, a = 1]) => a > 0.5 && r < 40 && g < 40 && b < 40;
      const out = { red: 0, inkSurface: 0, icons: el.querySelectorAll('svg, img').length, ticks: /[✓✔☑]/.test(el.textContent) ? 1 : 0 };
      for (const n of [el, ...el.querySelectorAll('*')]) { const c = getComputedStyle(n); if (red(rgb(c.color)) || red(rgb(c.backgroundColor)) || red(rgb(c.borderTopColor))) out.red++; if (n.tagName !== 'BUTTON' && dark(rgb(c.backgroundColor))) out.inkSurface++; }
      return out;
    });
    assert.deepEqual(found, { red: 0, inkSurface: 0, icons: 0, ticks: 0 }, 'the block has no red, no ink surface, no icon and no tick');
  };
  const mailTo = (to) => fake(`/__fake/mail?to=${encodeURIComponent(to)}`);
  return { fake, context, settle, open, applicant, upload, report, lines, block, look, plainBlock, mailTo };
}
