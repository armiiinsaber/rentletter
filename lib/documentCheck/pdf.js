// lib/documentCheck/pdf.js  SERVER ONLY. Reads a PDF in memory for the edit check
// (lib/documentCheck/check.js) with one library, pdfjs-dist, and hands back only what the check
// weighs: the file history, and for each page the runs of text with their font and place, the
// filled shapes and the pictures, each with the order it was painted in. Nothing is written
// anywhere and nothing here is kept after the check: no text, no figure and no metadata value
// leaves lib/documentCheck/check.js.
//
//   readPdf(bytes, { maxPages, budgetMs }) -> { opened: false } | {
//     opened: true,
//     whole: false when the file has more pages than maxPages or reading passed budgetMs, so
//            some pages were not read (the upload that waits on this never waits long),
//     history: { producer, creator, created: Date|null, modified: Date|null, updates },
//     pages: [{ area, runs: [{ text, font, family, size, box, seq, visible }],
//               fills: [{ box, seq, white, opaque }], images: [{ box, seq }] }] }
//   updates: how many times the file was saved after it was first written (each save appends an
//   end of file marker; a file made for fast web view starts with two).

let lib = null;
// pdf.js runs its parser in a worker; on a server it runs it in the same thread, and finds it on
// globalThis.pdfjsWorker, so nothing is loaded by a path at run time.
async function pdfjs() {
  if (!lib) {
    const main = await import('pdfjs-dist/legacy/build/pdf.mjs');
    if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    lib = main;
  }
  return lib;
}

// "D:20261120140500Z", "D:20261120090500-05'00'"  -> Date, or null when it cannot be read.
export function pdfDate(v) {
  const m = String(v || '').match(/^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?\s*(Z|[+-]\d{2}'?\d{0,2}'?)?/);
  if (!m) return null;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', zone = 'Z'] = m;
  let offset = 0;
  if (zone !== 'Z') { const z = zone.match(/([+-])(\d{2})'?(\d{2})?/); if (z) offset = (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] || 0)); }
  const t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - offset * 60000;
  return Number.isFinite(t) ? new Date(t) : null;
}

// How many times the file was saved after it was first written.
export function countUpdates(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  const ends = (text.match(/%%EOF/g) || []).length;
  const fastWebView = /\/Linearized\b/.test(text.slice(0, 2048));
  return Math.max(0, ends - 1 - (fastWebView ? 1 : 0));
}

// Matrices as PDF writes them, [a, b, c, d, e, f]. mul(m1, m2): m2 first, then m1.
const I = [1, 0, 0, 1, 0, 0];
const mul = (m1, m2) => [m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1], m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3], m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]];
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
// The box around a rectangle (x0, y0, x1, y1) once a matrix has moved it: [left, bottom, right, top].
function boxOf(m, x0, y0, x1, y1) {
  const pts = [at(m, x0, y0), at(m, x1, y0), at(m, x0, y1), at(m, x1, y1)];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// The family of a font name: "ABCDEF+Helvetica-Bold" and "HelveticaNeue-BoldMT" read as
// helvetica and helveticaneue, so a bold or a slanted cut of the page's own face is not another face.
export function familyOf(name) {
  return String(name || '').replace(/^[A-Z]{6}\+/, '').replace(/[-,_ ]?(bold|italic|oblique|regular|roman|medium|light|semibold|demi|black|book|condensed|narrow|mt|ps|psmt)+/gi, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function readPage(OPS, list, fontNameOf, area) {
  const runs = [], fills = [], images = [];
  const fresh = () => ({ ctm: I, white: false, known: true, alpha: 1, font: null, size: 0, leading: 0, charSpace: 0, wordSpace: 0, hScale: 1, rise: 0, mode: 0 });
  let s = fresh(); const stack = [];
  let tm = I, tlm = I, path = null;
  const move = (x, y) => { tlm = mul(tlm, [1, 0, 0, 1, x, y]); tm = tlm; };
  const FILLS = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const IMAGES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask].filter((v) => v != null));
  const STRAIGHT = new Set([OPS.moveTo, OPS.lineTo, OPS.rectangle, OPS.closePath]);
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], a = list.argsArray[i] || [];
    if (fn === OPS.save) stack.push({ ...s });
    else if (fn === OPS.restore) { if (stack.length) s = stack.pop(); }
    else if (fn === OPS.transform) s.ctm = mul(s.ctm, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push({ ...s }); if (Array.isArray(a[0]) && a[0].length === 6) s.ctm = mul(s.ctm, a[0]); }
    else if (fn === OPS.paintFormXObjectEnd) { if (stack.length) s = stack.pop(); }
    else if (fn === OPS.setFillRGBColor) { s.white = a[0] >= 240 && a[1] >= 240 && a[2] >= 240; s.known = true; }
    else if (fn === OPS.setFillColorN || fn === OPS.shadingFill) { s.white = false; s.known = false; }
    else if (fn === OPS.setGState) { for (const [k, v] of Array.isArray(a[0]) ? a[0] : []) { if (k === 'ca') s.alpha = Number(v); if (k === 'SMask' && v) s.alpha = 0; } }
    else if (fn === OPS.beginText) { tm = I; tlm = I; }
    else if (fn === OPS.setTextMatrix) { tm = [a[0], a[1], a[2], a[3], a[4], a[5]]; tlm = tm; }
    else if (fn === OPS.moveText) move(a[0], a[1]);
    else if (fn === OPS.setLeadingMoveText) { s.leading = -a[1]; move(a[0], a[1]); }
    else if (fn === OPS.nextLine) move(0, -s.leading);
    else if (fn === OPS.setLeading) s.leading = a[0];
    else if (fn === OPS.setFont) { s.font = a[0]; s.size = Number(a[1]) || 0; }
    else if (fn === OPS.setCharSpacing) s.charSpace = a[0];
    else if (fn === OPS.setWordSpacing) s.wordSpace = a[0];
    else if (fn === OPS.setHScale) s.hScale = (Number(a[0]) || 100) / 100;
    else if (fn === OPS.setTextRise) s.rise = a[0];
    else if (fn === OPS.setTextRenderingMode) s.mode = a[0];
    else if (fn === OPS.showText) {
      let width = 0, text = '';
      for (const g of Array.isArray(a[0]) ? a[0] : []) {
        if (typeof g === 'number') width -= (g * s.size) / 1000;
        else if (g && typeof g === 'object') { text += g.unicode || ''; width += ((g.width || 0) * s.size) / 1000 + s.charSpace + (g.isSpace ? s.wordSpace : 0); }
      }
      width *= s.hScale;
      const m = mul(s.ctm, tm);
      if (text.trim()) {
        const name = fontNameOf(s.font);
        // The height the page draws the run at, whatever the matrices do to the font size.
        const tall = Math.hypot(m[2], m[3]) * Math.abs(s.size);
        runs.push({ text, font: name, family: familyOf(name), size: tall, box: boxOf(m, 0, s.rise, width, s.rise + s.size * 0.7), seq: i, visible: s.mode !== 3 && s.mode !== 7 });
      }
      tm = mul(tm, [1, 0, 0, 1, width, 0]);
    }
    else if (fn === OPS.constructPath) {
      const straight = Array.isArray(a[0]) && a[0].every((op) => STRAIGHT.has(op));
      const mm = a[2];
      path = straight && mm && mm.length === 4 && mm.every(Number.isFinite) ? boxOf(s.ctm, mm[0], mm[1], mm[2], mm[3]) : null;
    }
    else if (FILLS.has(fn)) { if (path) fills.push({ box: path, seq: i, white: s.white, opaque: s.known && s.alpha >= 0.95 }); path = null; }
    else if (fn === OPS.stroke || fn === OPS.closeStroke || fn === OPS.endPath) path = null;
    else if (IMAGES.has(fn)) images.push({ box: boxOf(s.ctm, 0, 0, 1, 1), seq: i });
  }
  return { area, runs, fills, images };
}

export const READ_LIMITS = Object.freeze({ maxPages: 60, budgetMs: 6000 });
export async function readPdf(bytes, { maxPages = READ_LIMITS.maxPages, budgetMs = READ_LIMITS.budgetMs } = {}) {
  let doc = null;
  const deadline = Date.now() + budgetMs;
  try {
    const { getDocument, OPS } = await pdfjs();
    // A copy: pdf.js takes the buffer it is given, and the caller's bytes stay the caller's.
    doc = await getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
    const { info } = await doc.getMetadata();
    const history = { producer: String((info && info.Producer) || ''), creator: String((info && info.Creator) || ''), created: pdfDate(info && info.CreationDate), modified: pdfDate(info && info.ModDate), updates: countUpdates(bytes) };
    const pages = [];
    let whole = doc.numPages <= maxPages;
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      if (n > 1 && Date.now() > deadline) { whole = false; break; }
      const page = await doc.getPage(n);
      const [x0, y0, x1, y1] = page.view;
      const list = await page.getOperatorList();
      const fontNameOf = (id) => { try { const f = id && page.commonObjs.has(id) ? page.commonObjs.get(id) : null; return (f && f.name) || String(id || ''); } catch (e) { return String(id || ''); } };
      pages.push(readPage(OPS, list, fontNameOf, Math.abs((x1 - x0) * (y1 - y0))));
      page.cleanup();
    }
    return { opened: true, whole, history, pages };
  } catch (e) {
    return { opened: false };
  } finally {
    if (doc) { try { await doc.destroy(); } catch (e) { /* gone */ } }
  }
}
