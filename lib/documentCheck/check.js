// lib/documentCheck/check.js  SERVER ONLY. The edit check on a credit report a tenant uploads:
// the file is read in memory (lib/documentCheck/pdf.js), weighed here, and only the answer leaves:
//   checkCreditReport({ bytes, mime, applicant: { name, address }, read, now })
//     -> { result, reasons: code[], ageDays: number|null, mismatch: 'name'|'address'|'name_address'|null, version }
// No text of the file, no figure, no date and no metadata value is in the answer, and the file is
// neither copied nor stored. It never throws: a file it cannot read answers could_not_check.
// It costs nothing: no model is asked, and nothing leaves the server.
//
// What it looks for (the words for each are in lib/documentCheck/rules.js):
//   1. File history. Saved again: a modified date at least five minutes after the created date,
//      together with a later save in the file itself (an incremental update) or a general purpose
//      PDF editor named as its producer or creator. One of those alone is unclear.
//   2. Mixed text. A number set in a face used for nothing else in the file, at the size of the
//      numbers around it, on a page with at least eight other numbers to compare it to. With
//      three to seven, or when the face is a cut of the page's own family, it is unclear.
//   3. Cover ups. A filled shape or a picture painted after text and lying over it. Clear when
//      the shape is the white of the page or new text is written on it, or a picture hides the
//      text whole; unclear otherwise. A page background and a see through overlay are neither.
//   4. Not an original. A page that is only a picture, a photo, a scan: could_not_check. So is
//      a file too long to read whole in the time an upload may take (lib/documentCheck/pdf.js
//      READ_LIMITS): what was read is weighed, and no signs is never said of the rest.
//   5. Mismatch. The name and the address on the report against the application: a note only.
//   6. Age. A report dated more than 30 days before the upload: a note only.
// 5 and 6 read the facts the upload's own document read already found (`read`: the name as
// printed, the report's date, whether the address matched; lib/creditShared.js), and fall back to
// the labelled lines of the file's own text. On their own they never change the result.
import { readPdf } from './pdf.js';
import { resolve, mismatchOf, RESULT, CHECK_VERSION } from './rules.js';
import { GENERAL_EDITORS, EDIT_AFTER_MS } from '../documentFile.js';
import { nameOnDocMatches } from '../documentAuthority.js';
import { addressMatches } from '../creditShared.js';
import { parseDate } from '../incomeAnnualize.js';

export const LIMITS = Object.freeze({
  compareWith: 8,        // other numbers on the page before a lone face is clear
  compareWithFew: 3,     // and before it is even unclear
  loneRuns: 2,           // a face is lone when it sets at most this many runs in the whole file
  sizeWithin: 0.2,       // the lone number is within this share of the size of the numbers around it
  coverShare: 0.6,       // the share of a run a shape must lie over to cover it
  hideShare: 0.9,        // the share a picture must lie over to hide it whole
  smallShare: 0.3,       // a shape or picture larger than this share of the page is a background
  pictureShare: 0.5,     // a picture this large on a page with no text makes it a picture page
});

const DAY = 86400000;
const NUMBER = /^[\s$€£(+-]*\d[\d\s,.%$)/:-]*$/;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const areaOf = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const shareUnder = (run, over) => {
  const w = Math.min(run[2], over[2]) - Math.max(run[0], over[0]), h = Math.min(run[3], over[3]) - Math.max(run[1], over[1]);
  const a = areaOf(run);
  return w > 0 && h > 0 && a > 0 ? (w * h) / a : 0;
};

// 1. File history.
function historySignal(history) {
  const { created, modified, updates, producer, creator } = history;
  const later = created instanceof Date && modified instanceof Date && modified.getTime() - created.getTime() >= EDIT_AFTER_MS;
  const editor = [producer, creator].some((t) => t && GENERAL_EDITORS.some((re) => re.test(t)));
  if (later && (updates > 0 || editor)) return 'saved_again';
  if (later || updates > 0) return 'history_unclear';
  return null;
}

// 2. Mixed text.
function fontSignal(pages) {
  const all = pages.flatMap((p) => p.runs.filter((r) => r.visible));
  const byFont = new Map();
  for (const r of all) { if (!byFont.has(r.font)) byFont.set(r.font, []); byFont.get(r.font).push(r); }
  let unclear = false;
  for (const page of pages) {
    const numbers = page.runs.filter((r) => r.visible && NUMBER.test(r.text));
    for (const run of numbers) {
      const sameFace = byFont.get(run.font) || [];
      // Lone: the face sets nothing in the file but one or two numbers.
      if (sameFace.length > LIMITS.loneRuns || !sameFace.every((r) => NUMBER.test(r.text))) continue;
      const others = numbers.filter((r) => r.font !== run.font);
      if (others.length < LIMITS.compareWithFew) continue;
      const usual = median(others.map((r) => r.size));
      if (!usual || Math.abs(run.size - usual) / usual > LIMITS.sizeWithin) continue; // a headline figure in a display face
      const ownFamily = others.some((r) => r.family && r.family === run.family);
      if (others.length >= LIMITS.compareWith && !ownFamily) return 'different_font';
      unclear = true;
    }
  }
  return unclear ? 'font_unclear' : null;
}

// 3. Cover ups.
function coverSignal(pages) {
  let unclear = false;
  for (const page of pages) {
    const runs = page.runs.filter((r) => r.visible);
    const small = (box) => areaOf(box) > 4 && areaOf(box) < page.area * LIMITS.smallShare;
    for (const fill of page.fills) {
      if (!fill.opaque || !small(fill.box)) continue;
      const under = runs.filter((r) => r.seq < fill.seq && shareUnder(r.box, fill.box) >= LIMITS.coverShare);
      if (!under.length) continue;
      const rewritten = runs.some((r) => r.seq > fill.seq && shareUnder(r.box, fill.box) >= LIMITS.coverShare);
      if (fill.white || rewritten) return 'covered';
      unclear = true;
    }
    for (const image of page.images) {
      if (!small(image.box)) continue;
      const shares = runs.filter((r) => r.seq < image.seq).map((r) => shareUnder(r.box, image.box));
      if (shares.some((s) => s >= LIMITS.hideShare)) return 'covered';
      if (shares.some((s) => s >= LIMITS.coverShare)) unclear = true;
    }
  }
  return unclear ? 'cover_unclear' : null;
}

// 4. Not an original.
function pictureSignal(pages) {
  const seen = (p) => p.runs.some((r) => r.visible);
  if (!pages.length) return 'no_text';
  const picture = (p) => !seen(p) && p.images.some((im) => areaOf(im.box) >= p.area * LIMITS.pictureShare);
  if (pages.some(picture)) return 'picture_page';
  if (!pages.some(seen)) return 'no_text';
  return null;
}

// The labelled lines of the file's own text, for the notes when the document read gave nothing.
function labelled(pages) {
  const out = { name: null, address: null, date: null };
  for (const page of pages) {
    const rows = new Map();
    for (const r of page.runs.filter((x) => x.visible)) { const y = Math.round(r.box[1] / 3); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(r); }
    for (const row of rows.values()) {
      const line = row.sort((a, b) => a.box[0] - b.box[0]).map((r) => r.text).join(' ').replace(/\s+/g, ' ').trim();
      let m;
      if (!out.name && (m = line.match(/^(?:consumer |full |your )?name\s*:\s*(.{2,120})$/i))) out.name = m[1];
      else if (!out.address && (m = line.match(/^(?:current |home |mailing )?address\s*:\s*(.{4,200})$/i))) out.address = m[1];
      else if (!out.date && (m = line.match(/^(?:report date|date of report|date issued|report issued|date)\s*:\s*(.{4,40})$/i))) out.date = m[1];
    }
  }
  return out;
}

// 5 and 6: { ageDays, mismatch }. Whole days, never the date; which of the two differ, never either.
function notes({ pages, applicant, read, now }) {
  const text = pages ? labelled(pages) : { name: null, address: null, date: null };
  const who = (read && read.name) || text.name;
  const nameDiffers = who && applicant && applicant.name ? nameOnDocMatches(applicant.name, who) === false : false;
  const addressSame = read && (read.addressMatches === true || read.addressMatches === false) ? read.addressMatches : (text.address && applicant && applicant.address ? addressMatches(text.address, applicant.address) : null);
  const dated = parseDate((read && read.reportDate) || text.date);
  const age = dated ? Math.floor((new Date(now).getTime() - dated.getTime()) / DAY) : null;
  return { ageDays: age != null && age >= 0 ? age : null, mismatch: mismatchOf(nameDiffers, addressSame === false) };
}

export async function checkCreditReport({ bytes, mime, applicant = null, read = null, now = new Date(), limits = undefined } = {}) {
  const answer = (codes, more = {}) => ({ ...resolve(codes), ageDays: null, mismatch: null, ...more, version: CHECK_VERSION });
  try {
    const kind = String(mime || '').toLowerCase();
    if (!bytes || !bytes.length) return answer(['not_opened']);
    // A photo or a scan sent as a picture: nothing of a file history to read. The notes still hold.
    if (kind !== 'application/pdf') return answer(['photo'], notes({ pages: null, applicant, read, now }));
    const pdf = await readPdf(bytes, limits);
    if (!pdf.opened) return answer(['not_opened'], notes({ pages: null, applicant, read, now }));
    // A file too long to read whole within the upload's time cannot be said to show no signs.
    const codes = [historySignal(pdf.history), fontSignal(pdf.pages), coverSignal(pdf.pages), pictureSignal(pdf.pages), pdf.whole ? null : 'too_long'].filter(Boolean);
    return answer(codes, notes({ pages: pdf.pages, applicant, read, now }));
  } catch (e) {
    return answer(['not_opened']);
  }
}
export { RESULT };
