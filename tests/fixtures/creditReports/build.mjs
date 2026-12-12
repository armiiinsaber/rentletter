// tests/fixtures/creditReports/build.mjs  Makes the synthetic credit report PDFs the edit check is
// tested on (lib/documentCheck). Nobody's report: the bureau, the person, the address and every
// figure are invented here. The files beside this one are its output, written once and committed:
//   node tests/fixtures/creditReports/build.mjs
// makeReport(kind, { date, name, address }) is also called by the tests and the walks, which need
// a report dated near the day they run.
//
//   clean        the original: one font, made once, never saved again
//   resaved      the same file saved again an hour later in a general purpose editor (an
//                incremental update with a later modified date)
//   font         one figure set in another font, at the size of the figures around it
//   coverup      a white box drawn over the score, and a new score written on it
//   image        a page that is only a picture, with no text
//   name         another person's name
//   old          dated 45 days before the day the tests call today
//   later-only   weak: a modified date later than the created date and nothing else
//   update-only  weak: saved again (an incremental update) with no later date and no editor
//   few-figures  weak: a figure in another font on a page with too few figures to compare
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const TODAY = new Date('2026-12-01T15:00:00Z');           // the day the unit tests call today
export const PERSON = Object.freeze({ name: 'Jordan Sample', address: '12 Example Street, Toronto, ON M5V 1A1' });
export const OTHER_PERSON = 'Casey Otherperson';
export const BUREAU = 'Sample Bureau';
const day = 86400000;
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const pdfDate = (d) => `D:${new Date(d).toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;
export const KINDS = Object.freeze(['clean', 'resaved', 'font', 'coverup', 'image', 'name', 'old', 'later-only', 'update-only', 'few-figures']);

// The figures of the invented report: a label and a number a line.
const ROWS = [
  ['Credit score', '712'], ['Score range', '300 to 900'], ['Open accounts', '4'], ['Total balances', '$3,210'],
  ['Credit limit', '$12,500'], ['Credit used', '26%'], ['Collections', '0'], ['Inquiries, last 12 months', '2'],
  ['Late payments, last 24 months', '0'], ['Oldest account opened', '2017'], ['Newest account opened', '2024'], ['Accounts closed', '1'],
];

// A small grey PNG with a little noise in it, for the page that is only a picture.
export function png(w = 64, h = 84) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = 200 + ((x * 7 + y * 13) % 40); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// An incremental update written after the file: a new information dictionary with a later
// modified date, a cross reference section that points back at the first one, and a second end
// of file marker. This is what a PDF editor leaves when it saves over a file.
function saveAgain(bytes, { created, modified, producer }) {
  const text = Buffer.from(bytes).toString('latin1');
  const size = Number(text.match(/\/Size\s+(\d+)/)[1]);
  const root = text.match(/\/Root\s+(\d+ \d+ R)/)[1];
  const prev = Number(text.match(/startxref\s+(\d+)\s+%%EOF\s*$/)[1]);
  const at = text.length;
  const info = `${size} 0 obj\n<< /Producer (${producer}) /Creator (${BUREAU} Report Writer) /CreationDate (${pdfDate(created)}) /ModDate (${pdfDate(modified)}) >>\nendobj\n`;
  const xrefAt = at + info.length;
  const xref = `xref\n0 1\n0000000000 65535 f \n${size} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size + 1} /Root ${root} /Info ${size} 0 R /Prev ${prev} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.concat([Buffer.from(bytes), Buffer.from(info + xref, 'latin1')]);
}

// One report.  -> Buffer
export async function makeReport(kind = 'clean', { date = null, name = null, address = PERSON.address, today = TODAY } = {}) {
  const reportDate = date || iso(new Date(today).getTime() - (kind === 'old' ? 45 : 11) * day);
  const person = name || (kind === 'name' ? OTHER_PERSON : PERSON.name);
  const created = new Date(`${reportDate}T14:05:00Z`);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Consumer credit report'); pdf.setProducer(`${BUREAU} Report Writer`); pdf.setCreator(`${BUREAU} Report Writer`);
  pdf.setCreationDate(created);
  pdf.setModificationDate(kind === 'later-only' ? new Date(created.getTime() + 3600000) : created);
  const page = pdf.addPage([612, 792]);
  if (kind === 'image') {
    const picture = await pdf.embedPng(png());
    page.drawImage(picture, { x: 0, y: 0, width: 612, height: 792 });
  } else {
    const body = await pdf.embedFont(StandardFonts.Helvetica);
    const other = await pdf.embedFont(StandardFonts.TimesRoman);
    const line = (text, x, y, font = body, size = 11) => page.drawText(text, { x, y, size, font, color: rgb(0.06, 0.06, 0.07) });
    line(`${BUREAU} consumer credit report`, 56, 730, body, 16);
    line(`Name: ${person}`, 56, 700);
    line(`Address: ${address}`, 56, 684);
    line(`Report date: ${reportDate}`, 56, 668);
    const rows = kind === 'few-figures' ? ROWS.slice(0, 5) : ROWS;
    rows.forEach(([label, value], i) => {
      const y = 630 - i * 20;
      line(label, 56, y);
      const swapped = (kind === 'font' || kind === 'few-figures') && i === 0;
      if (kind === 'coverup' && i === 0) {
        line('548', 320, y);
        page.drawRectangle({ x: 316, y: y - 4, width: 44, height: 16, color: rgb(1, 1, 1) });
        line(value, 320, y);
      } else line(swapped ? '798' : value, 320, y, swapped ? other : body);
    });
    line('This report was prepared for the person named above.', 56, 370, body, 9);
  }
  const bytes = Buffer.from(await pdf.save({ useObjectStreams: false, updateFieldAppearances: false }));
  if (kind === 'resaved') return saveAgain(bytes, { created, modified: new Date(created.getTime() + 3600000), producer: 'Adobe Acrobat Pro' });
  if (kind === 'update-only') return saveAgain(bytes, { created, modified: created, producer: `${BUREAU} Report Writer` });
  return bytes;
}
export const fixturePath = (kind) => fileURLToPath(new URL(`./${kind}.pdf`, import.meta.url));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const kind of KINDS) { writeFileSync(fixturePath(kind), await makeReport(kind)); console.log(`${kind}.pdf`); }
}
