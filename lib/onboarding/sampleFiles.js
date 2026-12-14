// lib/onboarding/sampleFiles.js  SERVER ONLY. The files of the sample listing, made from
// synthetic data when the sample is seeded: a credit report from an invented bureau, an
// employment letter and a pay stub from invented employers. No file is of a real person, a real
// bureau or a real employer, and every one says Sample on its first line.
//   creditReport({ name, address, reportDate, edited })  a one page report; with edited, the file
//       is saved over afterwards the way a PDF editor leaves it, which the edit check
//       (lib/documentCheck) reads as a sign of editing
//   employmentLetter(...) and payStub(...)               one page each
// Each returns a Buffer.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const SAMPLE_BUREAU = 'Sample Bureau';
const INK = rgb(0.06, 0.06, 0.07);
const pdfDate = (d) => `D:${new Date(d).toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;

const FIGURES = [
  ['Open accounts', '4'], ['Total balances', '$3,210'], ['Credit limit', '$12,500'], ['Credit used', '26%'],
  ['Collections', '0'], ['Inquiries, last 12 months', '2'], ['Late payments, last 24 months', '0'],
  ['Oldest account opened', '2017'], ['Newest account opened', '2024'], ['Accounts closed', '1'], ['Score range', '300 to 900'],
];

// A later save written after the file: a new information dictionary with a later modified date
// and a second cross reference section, as an editor leaves when it saves over a file.
function saveAgain(bytes, { created, modified }) {
  const text = Buffer.from(bytes).toString('latin1');
  const size = Number(text.match(/\/Size\s+(\d+)/)[1]);
  const root = text.match(/\/Root\s+(\d+ \d+ R)/)[1];
  const prev = Number(text.match(/startxref\s+(\d+)\s+%%EOF\s*$/)[1]);
  const at = text.length;
  const info = `${size} 0 obj\n<< /Producer (Sample Editor) /Creator (${SAMPLE_BUREAU} Report Writer) /CreationDate (${pdfDate(created)}) /ModDate (${pdfDate(modified)}) >>\nendobj\n`;
  const xrefAt = at + info.length;
  const xref = `xref\n0 1\n0000000000 65535 f \n${size} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size + 1} /Root ${root} /Info ${size} 0 R /Prev ${prev} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.concat([Buffer.from(bytes), Buffer.from(info + xref, 'latin1')]);
}

async function page(title, producer, created) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title); pdf.setProducer(producer); pdf.setCreator(producer);
  pdf.setCreationDate(created); pdf.setModificationDate(created);
  const sheet = pdf.addPage([612, 792]);
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const line = (text, x, y, size = 11) => sheet.drawText(String(text), { x, y, size, font: body, color: INK });
  return { pdf, line };
}
const done = async (pdf) => Buffer.from(await pdf.save({ useObjectStreams: false, updateFieldAppearances: false }));

export async function creditReport({ name, address, reportDate, score = '712', edited = false }) {
  const created = new Date(`${reportDate}T14:05:00Z`);
  const { pdf, line } = await page('Consumer credit report', `${SAMPLE_BUREAU} Report Writer`, created);
  line(`${SAMPLE_BUREAU} consumer credit report`, 56, 730, 16);
  line(`Name: ${name}`, 56, 700);
  line(`Address: ${address}`, 56, 684);
  line(`Report date: ${reportDate}`, 56, 668);
  [['Credit score', score], ...FIGURES].forEach(([label, value], i) => { const y = 630 - i * 20; line(label, 56, y); line(value, 320, y); });
  line('Sample document. Not a real person, and not a real bureau.', 56, 370, 9);
  const bytes = await done(pdf);
  return edited ? saveAgain(bytes, { created, modified: new Date(created.getTime() + 3600000) }) : bytes;
}

export async function employmentLetter({ name, employer, jobTitle, startDate, annual, date }) {
  const { pdf, line } = await page('Employment letter', 'Sample Letter Writer', new Date(`${date}T15:00:00Z`));
  line(employer, 56, 730, 16);
  line('Sample document. Not a real person, and not a real employer.', 56, 712, 9);
  line(`Date: ${date}`, 56, 680);
  line('To whom it may concern,', 56, 648);
  line(`${name} is employed with ${employer} as ${jobTitle},`, 56, 620);
  line(`full time and permanent, since ${startDate}.`, 56, 604);
  line(`Annual salary: $${Number(annual).toLocaleString('en-CA')}`, 56, 576);
  line('People and Culture', 56, 520);
  return done(pdf);
}

export async function payStub({ name, employer, periodStart, periodEnd, payDate, gross }) {
  const { pdf, line } = await page('Pay stub', 'Sample Payroll', new Date(`${payDate}T15:00:00Z`));
  line(`${employer} pay statement`, 56, 730, 16);
  line('Sample document. Not a real person, and not a real employer.', 56, 712, 9);
  line(`Employee: ${name}`, 56, 680);
  line(`Pay period: ${periodStart} to ${periodEnd}`, 56, 664);
  line(`Pay date: ${payDate}`, 56, 648);
  line('Gross pay for the period', 56, 612); line(`$${Number(gross).toFixed(2)}`, 320, 612);
  line('Hours', 56, 592); line('86.67', 320, 592);
  return done(pdf);
}
