// The report's dates through the routes, on the fake stack. The clock is held at 9:30 in the evening
// in Toronto and in Vancouver, in summer and in winter, on the last day of a month, and the machine
// is set to UTC (where the server runs), America/Toronto, Europe/Berlin and America/Vancouver in
// turn. The listing's province is its realtor's, ON or BC. Each reads the listing's day:
//   the send (pages/api/listings/send-report.js): the PDF's name and its Prepared line;
//   the landlord page the send opens (pages/r/[token].js): getServerSideProps and the page;
//   the preview (pages/api/listings/report-pdf.js): the PDF's name;
//   the documents summary (pages/api/applicants/verify-confirm-pdf.js): its name and its Prepared
//   line, and the documents text (pages/api/applicants/verify-confirm-text.js).
// And the tenant's move in date (pages/api/generate.js), a day with no time, is the day chosen on a
// machine in any zone.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
import { clockAt } from '../helpers/clockAt.mjs';
import { installFakeStack, fakeReq, fakeRes, fakeCtx } from '../helpers/fakeStack.mjs';
import { tables, USER, INVITE_TOKEN, NOW } from './fixture.mjs';

const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const sendReport = (await import('../../pages/api/listings/send-report.js')).default;
const reportPdf = (await import('../../pages/api/listings/report-pdf.js')).default;
const docsPdf = (await import('../../pages/api/applicants/verify-confirm-pdf.js')).default;
const docsText = (await import('../../pages/api/applicants/verify-confirm-text.js')).default;
const generate = (await import('../../pages/api/generate.js')).default;
const page = await import('../../pages/r/[token].js');
const { rowToForm } = await import('../../lib/pipelinePrefill.js');
const { ageRuleFor, AGE_ROLE, ageForSubmit, withdrawnForSubmit } = await import('../../lib/applyAge.js');

async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages; p++) { const c = await (await doc.getPage(p)).getTextContent(); text += c.items.map((i) => i.str).join(' ') + '\n'; }
  await doc.destroy();
  return text.replace(/\s+/g, ' ');
}
const pageText = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ');

const MACHINES = ['UTC', 'America/Toronto', 'Europe/Berlin', 'America/Vancouver'];
const startTz = process.env.TZ;
after(() => { if (startTz === undefined) delete process.env.TZ; else process.env.TZ = startTz; });
const onMachine = (zone) => { process.env.TZ = zone; assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, zone, `the machine reads in ${zone}`); };

const EVENINGS = [
  { name: 'Toronto, summer', province: 'ON', at: '2026-09-01T01:30:00Z', iso: '2026-08-31', long: 'August 31, 2026' },
  { name: 'Toronto, winter', province: 'ON', at: '2027-01-01T02:30:00Z', iso: '2026-12-31', long: 'December 31, 2026' },
  { name: 'Vancouver, summer', province: 'BC', at: '2026-09-01T04:30:00Z', iso: '2026-08-31', long: 'August 31, 2026' },
  { name: 'Vancouver, winter', province: 'BC', at: '2027-01-01T05:30:00Z', iso: '2026-12-31', long: 'December 31, 2026' },
];
const named = (res) => (/filename="([^"]+)"/.exec(String(res.headers['Content-Disposition'] || '')) || [])[1] || '';

for (const e of EVENINGS) {
  test(`${e.name}, 9:30 in the evening: the send, the landlord page, the preview and the documents read the listing's day in every machine zone`, async (t) => {
    clockAt(t, e.at);
    for (const zone of MACHINES) {
      onMachine(zone);
      const s = installFakeStack({ tables: tables({ profileOver: { province: e.province } }), user: USER });
      try {
        const sent = fakeRes(); await sendReport(fakeReq({ body: { listingId: 'L1' } }), sent);
        assert.equal(sent.code, 200, `${zone}: ${JSON.stringify(sent.body)}`);
        const mail = s.resend.sent[0];
        assert.equal(mail.attachments[0].filename, `applicants-${e.iso}.pdf`, `${zone}: the PDF the landlord gets is named for the listing's day`);
        assert.ok((await pdfText(mail.attachments[0].content)).includes(`Prepared ${e.long}`), `${zone}: and says it was prepared that day`);
        const row = s.db.tables.report_snapshots[0];
        assert.equal(row.payload.realtor.province, e.province, `${zone}: the province frozen with the report`);
        const open = await page.getServerSideProps(fakeCtx({ params: { token: row.token } }));
        assert.equal(open.props && open.props.state, 'ok', `${zone}: the landlord page opens`);
        const text = pageText(renderToStaticMarkup(React.createElement(page.default, open.props)));
        assert.ok(text.includes(`Prepared ${e.long}`), `${zone}: the landlord page says it was prepared that day`);
        const preview = fakeRes(); await reportPdf(fakeReq({ method: 'GET', query: { listingId: 'L1' } }), preview);
        assert.equal(preview.code, 200, `${zone}: the preview`);
        assert.match(named(preview), new RegExp(`^shortlist-[a-z0-9-]+-${e.iso}\\.pdf$`), `${zone}: the preview is named for the listing's day (${named(preview)})`);
        const docs = fakeRes(); await docsPdf(fakeReq({ body: { listingId: 'L1', linkId: 'J1', applicationId: 'A1' } }), docs);
        assert.equal(docs.code, 200, `${zone}: the documents summary (${JSON.stringify(docs.body && docs.body.error)})`);
        assert.match(named(docs), new RegExp(`^documents-[a-z0-9-]+-${e.iso}\\.pdf$`), `${zone}: the documents summary is named for the listing's day (${named(docs)})`);
        assert.ok((await pdfText(docs.body)).includes(`Prepared ${e.long}`), `${zone}: and says it was prepared that day`);
        const words = fakeRes(); await docsText(fakeReq({ body: { listingId: 'L1', linkId: 'J1', applicationId: 'A1' } }), words);
        assert.equal(words.code, 200, `${zone}: the documents text`);
        assert.ok(words.body.text.includes(`Prepared ${e.long}`), `${zone}: the documents text says it was prepared that day`);
      } finally { s.restore(); }
    }
  });
}

test('the tenant\'s move in date is the day chosen, on a machine in any zone', async (t) => {
  clockAt(t, NOW + 30 * 60 * 1000);
  const RULE = ageRuleFor('ON', AGE_ROLE.APPLICANT);
  const row = { id: 'A9', application_number: 'RL-2026-TEST-MOVE', full_name: 'Nadia Test', email: 'nadia@example.com', phone: '416 555 0199', job_title: 'Nurse', employer: 'Northwind Sample Clinic Inc.', years_at_job: '3', annual_income: 90000, prev_address: '1 Old St', years_at_previous: '2', age_confirmed: true, scorecard: null };
  let n = 0;
  for (const zone of MACHINES) {
    onMachine(zone);
    const s = installFakeStack({ tables: tables(), user: null, env: { RESEND_API_KEY: 're_fake' } });
    s.kv.values[`linvite:${INVITE_TOKEN}`] = { realtorName: 'Sarah Chen', listingName: '210 Carlaw Ave, Unit 4', unit: { monthlyRent: '2600' }, submissionCount: 0 };
    try {
      const form = { ...rowToForm(row), moveInDate: '2026-09-01' };
      const res = fakeRes();
      await generate(fakeReq({ body: { ...form, withdrawnFromParentalControl: withdrawnForSubmit(form, RULE), dateOfBirth: undefined, age: undefined, ageConfirmed: ageForSubmit(form, RULE), mode: 'application', inviteToken: INVITE_TOKEN }, ip: `203.0.113.${40 + n++}` }), res);
      assert.equal(res.code, 200, `${zone}: ${JSON.stringify(res.body)}`);
      let app = null;
      for (let i = 0; i < 100 && !app; i++) { app = s.kv.values[`app:${res.body.applicationNumber}`] || null; if (!app) await new Promise((r) => setTimeout(r, 5)); }
      assert.ok(app, `${zone}: the application is stored`);
      assert.equal(app.move && app.move.moveInDate, 'September 1, 2026', `${zone}: the day chosen, never the day before`);
    } finally { s.restore(); }
  }
});
