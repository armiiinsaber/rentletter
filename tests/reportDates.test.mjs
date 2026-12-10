// Report dates on the listing's own clock (lib/dates.js). A listing's province is its realtor's:
// Ontario reads in America/Toronto, British Columbia in America/Vancouver, anything else in Toronto,
// and the zone is always passed, so the day printed never depends on the machine. Each case is 9:30
// in the evening on the last day of a month, in Toronto and in Vancouver, in summer and in winter:
// a moment that is already the next day (the next month, in winter the next year) in UTC, where the
// server runs, and in Berlin, and for Vancouver also in Toronto. Each is read with the machine set
// to UTC, America/Toronto, Europe/Berlin and America/Vancouver in turn: the snapshot (the frozen
// confirmed line, the sent lines), the PDF text (the lines it draws and the text in the bytes, the
// landlord report and the documents summary, and the documents text), the text pasted to the
// landlord, and the landlord page as the server renders it, which must be the same in every machine
// zone. The routes over the fake stack are in tests/routes/reportDates.test.mjs, and the page in a
// browser wherever the landlord is in tests/routes/reportDatesWebkit.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/fakeStackHook.mjs', import.meta.url);

const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const { formatListingDate, listingTimeZone, SHORT_DATE, LONG_DATE, ISO_DAY } = await import('../lib/dates.js');
const { buildSnapshot, forLandlordPage, sentLine, snapshotLine, shortDate, confirmedSummary } = await import('../lib/reportSnapshot.js');
const { reportLines, buildLandlordReportPdf, buildVerificationPdf } = await import('../lib/landlordReportPdf.js');
const { verificationConfirmText } = await import('../lib/listingReportData.js');
const { reportText } = await import('../lib/reportText.js');
const { default: ReportPage } = await import('../pages/r/[token].js');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const textOf = async (bytes) => {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) out += `${(await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ')} `;
  return out.replace(/\s+/g, ' ');
};
// The page's text as a reader sees it: no tags, no React's text separators, plain spaces.
const pageText = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;| /g, ' ').replace(/\s+/g, ' ');

// The machine's zone, set for the length of one read and checked to have taken effect.
const MACHINES = ['UTC', 'America/Toronto', 'Europe/Berlin', 'America/Vancouver'];
const startTz = process.env.TZ;
after(() => { if (startTz === undefined) delete process.env.TZ; else process.env.TZ = startTz; });
async function onMachine(zone, fn) {
  process.env.TZ = zone;
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, zone, `the machine reads in ${zone}`);
  return fn();
}

// 9:30 in the evening, local time: the listing's day, and the day the moment already is elsewhere.
const EVENINGS = [
  { name: 'Toronto, summer', province: 'ON', at: '2026-09-01T01:30:00Z', short: 'Aug 31', long: 'August 31, 2026' },
  { name: 'Toronto, winter', province: 'ON', at: '2027-01-01T02:30:00Z', short: 'Dec 31', long: 'December 31, 2026' },
  { name: 'Vancouver, summer', province: 'BC', at: '2026-09-01T04:30:00Z', short: 'Aug 31', long: 'August 31, 2026' },
  { name: 'Vancouver, winter', province: 'BC', at: '2027-01-01T05:30:00Z', short: 'Dec 31', long: 'December 31, 2026' },
];

const listing = { id: 'L1', address: '210 Carlaw Ave, Unit 4, Toronto', name: '210 Carlaw Ave, Unit 4', monthly_rent: 2600, bedrooms: '2', pref_rent_to_income_max_pct: 40, pref_requires_landlord_reference: true, pref_requires_employer_verification: true, landlord_name: 'Marco Rossi', landlord_email: 'marco@example.com' };
const profileIn = (province) => ({ id: 'P1', full_name: 'Sarah Chen', brokerage: 'Demo Realty', phone: '416 555 0100', email: 'sarah@example.com', province });
const p = (name, l, value) => ({ name, label: l, assessed: true, value, facts: [] });
const fit = { score: 4.8, scoreExact: 4.8, label: 'verified', model: 'fit-v2', ratio: 34, incomeUsed: 92000, assessed: 3, of: 3, notAssessed: [], basis: 'Stated income.', incomplete: null, flags: [], pillars: [p('ability', 'Ability', 5), p('truth', 'Truth', 5), p('conduct', 'Conduct', 5)], parts: { landlordRef: true, recentMonths: 0 }, evidence: { employerConfirmed: true }, A: 5, E: 5, R: 5 };
// One applicant whose employer the realtor called at that evening's moment.
const applicantsAt = (at) => [{ linkId: 'J1', decisionStatus: 'none', withdrawnAt: null, confirmations: { employer: { at, by: 'Sarah Chen' } }, application: { id: 'A1', full_name: 'Priya Sharma', job_title: 'Registered Nurse', employer: 'Sunnybrook', years_at_job: '5', annual_income: 92000, prev_landlord_name: 'Gail', references: [{}, {}], fit } }];
const snapshotAt = (e) => buildSnapshot({ listing, applicants: applicantsAt(e.at), profile: profileIn(e.province), now: new Date(e.at) });
const verifiedLine = (e) => `Verified means the realtor confirmed the employer by phone on ${e.short}.`;

test('each case is an evening on the listing\'s clock and already the next day where the machine may be', () => {
  for (const e of EVENINGS) {
    const zone = listingTimeZone(e.province);
    assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(e.at)), '21:30', `${e.name}: 9:30 in the evening in ${zone}`);
    assert.equal(new Date(e.at).getUTCDate(), 1, `${e.name}: already the 1st in UTC`);
    assert.notEqual(new Date(e.at).toLocaleDateString('en-CA', { ...SHORT_DATE, timeZone: 'Europe/Berlin' }), e.short, `${e.name}: another day in Berlin`);
    if (e.province === 'BC') assert.notEqual(formatListingDate(e.at, 'ON', SHORT_DATE), e.short, `${e.name}: another day in Toronto, so the province decides`);
  }
});

test('lib/dates.js: the zone by province, always passed, and nothing for a value that is no date', () => {
  assert.equal(listingTimeZone('ON'), 'America/Toronto');
  assert.equal(listingTimeZone('BC'), 'America/Vancouver');
  assert.equal(listingTimeZone('British Columbia'), 'America/Vancouver');
  for (const v of [null, undefined, '', 'QC', 'Ontario', 'XX']) assert.equal(listingTimeZone(v), 'America/Toronto', `${JSON.stringify(v)} reads as Toronto`);
  const e = EVENINGS[2];
  assert.equal(formatListingDate(e.at, 'BC', { ...SHORT_DATE, timeZone: 'UTC' }), e.short, 'a zone in the options never wins over the listing\'s');
  assert.equal(formatListingDate(new Date(e.at), 'BC', LONG_DATE), e.long, 'a Date reads as its moment does');
  assert.equal(formatListingDate(Date.parse(e.at), 'BC', LONG_DATE), e.long, 'and so does a number');
  assert.equal(formatListingDate(e.at, 'BC', ISO_DAY), '2026-08-31', 'the day for a file name, year first');
  assert.equal(formatListingDate(e.at, 'ON', ISO_DAY), '2026-09-01', 'which is already the next day in Toronto');
  for (const v of [null, undefined, '', 'not a date']) assert.equal(formatListingDate(v, 'ON', SHORT_DATE), '', `${JSON.stringify(v)} prints nothing`);
  assert.equal(confirmedSummary({ employer: { at: 'not a date', by: 'Sarah Chen' } }, 'ON'), 'Confirmed by Sarah Chen: employer', 'a date that is no date leaves the line without one');
});

test('the six places format through lib/dates.js and never call the formatter without the zone', () => {
  for (const file of ['lib/reportSnapshot.js', 'lib/landlordReportPdf.js', 'lib/listingReportData.js', 'pages/r/[token].js']) {
    const s = src(file);
    assert.doesNotMatch(s, /toLocaleDateString\(|toLocaleTimeString\(|Intl\.DateTimeFormat/, `${file} formats no date itself`);
    assert.match(s, /formatListingDate\(/, `${file} formats through lib/dates.js`);
  }
  assert.match(src('lib/dates.js'), /toLocaleDateString\('en-CA', \{ \.\.\.options, timeZone: listingTimeZone\(province\) \}\)/, 'the one call, the zone last');
});

test('the realtor\'s Sent pill reads the listing\'s province: Vancouver\'s evening is not Toronto\'s next day', () => {
  const view = src('components/dashboard/ListingView.js');
  assert.equal((view.match(/sentPills\(l\.snapshot, listingProvince\(l, profile\)\)/g) || []).length, 2, 'both calls pass the listing\'s own province, or its realtor\'s (lib/dates.js listingProvince)');
  assert.doesNotMatch(view, /sentPills\(l\.snapshot, profile\?\.province\)/, 'and none passes the realtor\'s alone');
  assert.doesNotMatch(view, /sentPills\(l\.snapshot\)/, 'and none reads without it');
  const e = EVENINGS[2];
  assert.equal(sentLine({ sentAt: e.at, openedCount: 0, answers: {} }, 'BC'), `Sent ${e.short} · opened 0 times · 0 want to meet`);
  assert.equal(sentLine({ sentAt: e.at, openedCount: 0, answers: {} }), 'Sent Sep 1 · opened 0 times · 0 want to meet', 'without a province it reads as Toronto');
});

for (const e of EVENINGS) {
  test(`${e.name}, 9:30 in the evening: the snapshot reads the listing's day in every machine zone`, async () => {
    for (const zone of MACHINES) {
      await onMachine(zone, () => {
        const snap = snapshotAt(e);
        assert.equal(snap.realtor.province, e.province, `${zone}: the province frozen with the report`);
        assert.equal(snap.generatedAt, new Date(e.at).toISOString(), `${zone}: the moment frozen as it is`);
        assert.equal(snap.applicants[0].confirmedLine, `Confirmed by Sarah Chen: employer · ${e.short}`, `${zone}: the confirmed line`);
        assert.equal(shortDate(e.at, e.province), e.short, `${zone}: the short date`);
        assert.equal(sentLine({ sentAt: e.at, openedCount: 1, answers: {} }, e.province), `Sent ${e.short} · opened 1 time · 0 want to meet`, `${zone}: the sent line`);
        assert.equal(snapshotLine({ sentAt: e.at, sentToName: 'Marco Rossi', openedCount: 2, answers: { 1: { answer: 'meet' } } }, e.province), `Sent to Marco Rossi · ${e.short} · opened 2 times · 1 answer`, `${zone}: the longer sent line`);
      });
    }
  });

  test(`${e.name}, 9:30 in the evening: the PDF text reads the listing's day in every machine zone`, async () => {
    for (const zone of MACHINES) {
      await onMachine(zone, async () => {
        const snap = snapshotAt(e);
        const lines = reportLines(snap);
        assert.equal(lines.header.prepared, `Prepared ${e.long} for Marco Rossi`, `${zone}: the report's prepared line`);
        assert.equal(lines.blocks[0].verified, verifiedLine(e), `${zone}: the verified line`);
        assert.equal(lines.blocks[0].confirmed, `Confirmed by Sarah Chen: employer · ${e.short}`, `${zone}: the confirmed line`);
        const report = await textOf(await buildLandlordReportPdf({ payload: snap }));
        assert.ok(report.includes(`Prepared ${e.long} for Marco Rossi`), `${zone}: the report PDF prints ${e.long}`);
        assert.ok(report.includes(`on ${e.short}`), `${zone}: and the call on ${e.short}`);
        const docs = await textOf(await buildVerificationPdf({ profile: profileIn(e.province), listing, applicantName: 'Priya Sharma', verification: { verified: false }, fonts: null, now: new Date(e.at) }));
        assert.ok(docs.includes(`Prepared ${e.long}`), `${zone}: the documents summary PDF prints ${e.long}`);
        const text = verificationConfirmText({ realtorName: 'Sarah Chen', brokerage: 'Demo Realty', phone: '', unitName: listing.name, applicantName: 'Priya Sharma', verification: { verified: false }, province: e.province, now: new Date(e.at) });
        assert.ok(text.includes(`Prepared ${e.long}`), `${zone}: the documents text prints ${e.long}`);
      });
    }
  });

  test(`${e.name}, 9:30 in the evening: the pasted text reads the listing's day in every machine zone`, async () => {
    for (const zone of MACHINES) {
      await onMachine(zone, () => {
        const text = reportText(snapshotAt(e), { pageUrl: 'https://rentletter.ca/r/TOKEN' });
        assert.ok(text.includes(verifiedLine(e)), `${zone}: the verified line in the text for the landlord (${text.split('\n').find((l) => l.startsWith('Verified')) || 'none'})`);
      });
    }
  });

  test(`${e.name}, 9:30 in the evening: the landlord page renders the listing's day, the same in every machine zone`, async () => {
    const rendered = [];
    for (const zone of MACHINES) {
      await onMachine(zone, () => {
        const html = renderToStaticMarkup(React.createElement(ReportPage, { token: 'x'.repeat(32), payload: forLandlordPage(snapshotAt(e)), answers: {}, state: 'ok', sandbox: false }));
        const text = pageText(html);
        assert.ok(text.includes(`Prepared ${e.long} for Marco Rossi`), `${zone}: the prepared line (${text.slice(0, 160)})`);
        assert.ok(text.includes(verifiedLine(e)), `${zone}: the verified line`);
        assert.ok(text.includes(`Confirmed by Sarah Chen: employer (${e.short})`), `${zone}: the confirmed line`);
        rendered.push(html);
      });
    }
    assert.equal(new Set(rendered).size, 1, 'the server renders the same page whatever zone it runs in');
  });
}
