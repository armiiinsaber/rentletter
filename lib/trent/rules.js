// lib/trent/rules.js  PURE, shared by the browser and the server. What Trent may see and do.
// The route (pages/api/trent.js) runs these checks on every tool call before it answers, and the
// browser (components/trent/Trent.js) runs the same ones again on what the page holds at that
// moment, so nothing runs that is not on screen.
//
//   The name         cleanAssistantName, nameOf: 1 to 24 letters, numbers, spaces and apostrophes,
//                    the letters of any alphabet, accents included (db/033 made the column,
//                    db/034-trent-name-letters.sql lets it hold them), Trent by default.
//   The snapshot     cleanSnapshot: the one shape a screen is sent in. Only the keys named here
//                    leave the page, only ids under an allowed prefix (the listing form and the
//                    dashboard), every text cut to a length. Anything else a page registered is dropped.
//   The words        shortReply: one or two sentences, 25 words at most, cut at a sentence's end.
//                    The lines Trent says when something fails (FAILED), one for each cause.
//   The tool calls   checkCalls: every id must be in the snapshot; a fill must fit its field's
//                    type and choices; photos and the address are never filled; navigate only to
//                    ROUTES; a press of a confirm action becomes needsTap, never a press.
export const DEFAULT_NAME = 'Trent';
export const NAME_MAX = 24;
// Letters and numbers of any alphabet (Zoë, Hélène, Zoé written with a combining accent, Олена),
// spaces and apostrophes. No symbol, no punctuation, no emoji.
const NAME_RE = /^[\p{L}\p{M}\p{N} ']+$/u;
// -> { ok, value } The name as it is stored: a curly apostrophe typed on a phone reads as a plain
// one, the spaces at the ends dropped, runs of spaces as one, a letter and its accent as one
// character (NFC). Any other white space is refused. 24 characters as a person counts them.
export function cleanAssistantName(input) {
  if (typeof input !== 'string') return { ok: false, value: null };
  const value = input.normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/ +/g, ' ').replace(/^ | $/g, '');
  const length = [...value].length;
  return length >= 1 && length <= NAME_MAX && NAME_RE.test(value) && /[\p{L}\p{N}]/u.test(value) ? { ok: true, value } : { ok: false, value: null };
}
export const NAME_ERROR = 'Use 1 to 24 letters, numbers, spaces or apostrophes.';
// The name a realtor's helper answers to: their setting, or Trent (no setting, a profile from
// before db/033, or a stored value that does not pass the rule).
export function nameOf(profile) {
  const c = cleanAssistantName(profile && typeof profile.assistant_name === 'string' ? profile.assistant_name : '');
  return c.ok ? c.value : DEFAULT_NAME;
}

// The dashboard routes Trent may open. Nothing else, and never a route with an id in it.
export const ROUTES = Object.freeze(['/dashboard', '/dashboard?view=pipeline', '/dashboard?view=shared', '/circle', '/profile']);
export const ROUTE_LABELS = Object.freeze({ '/dashboard': 'Listings', '/dashboard?view=pipeline': 'Pipeline', '/dashboard?view=shared': 'Shared with you', '/circle': 'Circle', '/profile': 'Profile' });

// The screens registered: the listing form (listing.) and the dashboard's Listings view (dash.:
// its four tiles, its listing cards by their place on the page, never by a listing's id, its New
// listing control and its tabs). An id outside these never leaves the page and is never acted on.
export const ID_PREFIXES = Object.freeze(['listing.', 'dash.']);
const ID_RE = /^[a-z]+(\.[A-Za-z0-9_]+)+$/;
export const allowedId = (id) => typeof id === 'string' && id.length <= 60 && ID_RE.test(id) && ID_PREFIXES.some((p) => id.startsWith(p));

// The confirm actions Trent can never take, whatever a page registers and whatever flag it
// carries: asking for a Rentletter check, and the confirm that spends its credit
// (components/verification/RentletterCheck.js); Ask for a fresh download on the edit check, and
// the confirm that sends the tenant its email (components/documentCheck/EditCheck.js); Remove
// sample listing (components/onboarding/SampleTag.js); and the buttons of the first run tour,
// which is the realtor's own to start, step through and leave (components/onboarding/Tour.js).
// An id on this list never leaves the page in a
// snapshot, is never pointed at, never pressed and never rung for a tap: only the realtor's own
// hand reaches it. Checked here for the server and for the browser alike: both run checkCalls
// on every tool call, and cleanSnapshot builds what either of them sees.
export const NEVER_PRESS = Object.freeze(['listing.requestCheck', 'listing.confirmCheck', 'listing.askFresh', 'listing.confirmFresh', 'dash.removeSample', 'dash.tourStart', 'dash.tourNext', 'dash.tourCreate', 'dash.tourSkip']);
export const neverPressed = (id) => typeof id === 'string' && NEVER_PRESS.includes(id);

// info: something on the page to read and point at (a tile's count, a listing card), never filled.
export const FIELD_TYPES = Object.freeze(['text', 'number', 'choice', 'boolean', 'date', 'photos', 'address', 'info']);
export const READ_ONLY = Object.freeze(['info']);
// The two fields Trent never fills: the realtor adds the photos, and only a suggestion the
// realtor taps stores where the listing is.
export const NEVER_FILLED = Object.freeze(['photos', 'address']);
export const TEXT_MAX = 600;
export const TRANSCRIPT_MAX = 1000;
export const TURNS_KEPT = 6;
export const CALLS_MAX = 8;
const FIELDS_MAX = 40; const ACTIONS_MAX = 24; const OPTIONS_MAX = 24;

const text = (v, max) => (v == null ? '' : String(v)).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, max);
const plainValue = (type, v) => {
  if (type === 'boolean') return v === true;
  if (type === 'photos') return null;
  return text(v, TEXT_MAX);
};

// The screen as it is sent: built key by key, so a page that registers more than this (by mistake,
// or a future screen that holds an applicant) sends none of it.
export function cleanSnapshot(input) {
  const s = input && typeof input === 'object' ? input : {};
  const fields = [];
  for (const f of Array.isArray(s.fields) ? s.fields : []) {
    if (fields.length >= FIELDS_MAX) break;
    if (!f || !allowedId(f.id) || neverPressed(f.id) || !FIELD_TYPES.includes(f.type)) continue;
    if (fields.some((x) => x.id === f.id)) continue;
    const out = { id: f.id, label: text(f.label, 80), type: f.type, value: plainValue(f.type, f.value) };
    if (f.type === 'choice') {
      out.options = (Array.isArray(f.options) ? f.options : []).slice(0, OPTIONS_MAX)
        .map((o) => (o && typeof o === 'object' ? { value: text(o.value, 60), label: text(o.label, 60) } : null)).filter((o) => o && o.value !== '');
    }
    if ((f.type === 'text') && Number.isFinite(f.max) && f.max > 0) out.max = Math.min(TEXT_MAX, Math.floor(f.max));
    if (f.required === true) out.required = true;
    fields.push(out);
  }
  const actions = [];
  for (const a of Array.isArray(s.actions) ? s.actions : []) {
    if (actions.length >= ACTIONS_MAX) break;
    if (!a || !allowedId(a.id) || neverPressed(a.id) || actions.some((x) => x.id === a.id) || fields.some((x) => x.id === a.id)) continue;
    const out = { id: a.id, label: text(a.label, 80), confirm: a.confirm === true };
    if (a.disabled === true) out.disabled = true;
    actions.push(out);
  }
  return { route: text(s.route, 80).split(/[?#]/)[0], title: text(s.title, 80), step: text(s.step, 80), fields, actions };
}
export const EMPTY_SNAPSHOT = Object.freeze({ route: '', title: '', step: '', fields: [], actions: [] });

// A fill's value as the field takes it, or undefined when it does not fit.
export function fitValue(field, value) {
  if (!field || NEVER_FILLED.includes(field.type) || READ_ONLY.includes(field.type)) return undefined;
  if (field.type === 'boolean') {
    if (value === true || value === false) return value;
    if (typeof value === 'string' && /^(true|yes|on)$/i.test(value.trim())) return true;
    if (typeof value === 'string' && /^(false|no|off)$/i.test(value.trim())) return false;
    return undefined;
  }
  if (field.type === 'number') {
    const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.replace(/[\s,$]/g, '') : '';
    return /^\d{1,9}$/.test(raw) ? String(Number(raw)) : undefined;
  }
  if (field.type === 'choice') {
    const v = typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
    return typeof v === 'string' && (field.options || []).some((o) => o.value === v) ? v : undefined;
  }
  if (field.type === 'date') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const d = new Date(`${value}T12:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : undefined;
  }
  if (field.type === 'text') {
    if (typeof value !== 'string') return undefined;
    const v = value.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim();
    return v.length <= (field.max || TEXT_MAX) ? v : undefined;
  }
  return undefined;
}

// Why a call was dropped, for the reply and for the tests.
export const DROPPED = Object.freeze({ unknown: 'unknown tool', id: 'not on this screen', value: 'a value that does not fit', never: 'a field only you can fill', read: 'something I can only read', route: 'a place I cannot open', disabled: 'a step that is not ready yet', many: 'too many steps at once', yours: 'a step only you can take' });

// raw: [{ tool, id?, value?, route? }] as the model asked. snapshot: a cleanSnapshot.
// -> { calls: [{ tool: 'highlight'|'fill'|'press'|'needsTap'|'navigate', ... }], dropped: [{ tool, id, why }] }
export function checkCalls(snapshot, raw) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : EMPTY_SNAPSHOT;
  const fields = new Map((snap.fields || []).map((f) => [f.id, f]));
  const actions = new Map((snap.actions || []).map((a) => [a.id, a]));
  const calls = []; const dropped = [];
  const drop = (c, why) => dropped.push({ tool: c && typeof c.tool === 'string' ? c.tool.slice(0, 20) : '', id: c && typeof c.id === 'string' ? c.id.slice(0, 60) : null, why });
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!c || typeof c !== 'object') { drop(c, DROPPED.unknown); continue; }
    if (calls.length >= CALLS_MAX) { drop(c, DROPPED.many); continue; }
    if (c.tool === 'navigate') {
      if (typeof c.route === 'string' && ROUTES.includes(c.route)) calls.push({ tool: 'navigate', route: c.route }); else drop(c, DROPPED.route);
      continue;
    }
    if (!['highlight', 'fill', 'press', 'needsTap'].includes(c.tool)) { drop(c, DROPPED.unknown); continue; }
    // A confirm action Trent can never take (NEVER_PRESS): dropped whatever the screen says of it.
    if (neverPressed(c.id)) { drop(c, DROPPED.yours); continue; }
    if (!allowedId(c.id) || !(fields.has(c.id) || actions.has(c.id))) { drop(c, DROPPED.id); continue; }
    if (c.tool === 'highlight') { calls.push({ tool: 'highlight', id: c.id }); continue; }
    if (c.tool === 'fill') {
      const field = fields.get(c.id);
      if (!field) { drop(c, DROPPED.id); continue; }
      if (NEVER_FILLED.includes(field.type)) { drop(c, DROPPED.never); continue; }
      if (READ_ONLY.includes(field.type)) { drop(c, DROPPED.read); continue; }
      const value = fitValue(field, c.value);
      if (value === undefined) { drop(c, DROPPED.value); continue; }
      calls.push({ tool: 'fill', id: c.id, value });
      continue;
    }
    // press, or a needsTap the server already made of one: an action, and a confirm action is
    // never pressed for the realtor.
    const action = actions.get(c.id);
    if (!action) { drop(c, DROPPED.id); continue; }
    if (action.disabled) { drop(c, DROPPED.disabled); continue; }
    calls.push({ tool: action.confirm || c.tool === 'needsTap' ? 'needsTap' : 'press', id: c.id });
  }
  return { calls, dropped };
}

// The words added to a reply when a step was left out.
export const DROPPED_LINE = "I skipped one step I can't do here.";
export const DROPPED_LINES = "I skipped some steps I can't do here.";
export const droppedLine = (dropped) => (!dropped || !dropped.length ? '' : dropped.length === 1 ? DROPPED_LINE : DROPPED_LINES);

// The last turns as they are sent and as the route takes them: { role, text } pairs, the newest
// six, each cut to a length, with no angle brackets (the prompt marks its parts with them).
export const plainSaid = (v, max = TRANSCRIPT_MAX) => (typeof v === 'string' ? v : '').replace(/[<>]/g, ' ').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export function cleanTurns(input) {
  const out = [];
  for (const t of Array.isArray(input) ? input : []) {
    if (!t || (t.role !== 'user' && t.role !== 'assistant')) continue;
    const said = plainSaid(t.text, t.role === 'user' ? TRANSCRIPT_MAX : 400);
    if (said) out.push({ role: t.role, text: said });
  }
  return out.slice(-TURNS_KEPT);
}

// ── What Trent says ──
// A reply as it is shown and said: one or two sentences, REPLY_WORDS words at most, cut at the end
// of a sentence. The route cuts what the model wrote and the browser cuts again what it was sent.
// A first sentence longer than the limit on its own is cut at its last whole word and closed.
export const REPLY_WORDS = 25;
export const REPLY_SENTENCES = 2;
export const wordsIn = (text) => (String(text || '').trim().match(/\S+/g) || []).length;
export function shortReply(text, maxWords = REPLY_WORDS) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const max = Math.max(1, Math.floor(maxWords));
  // A sentence ends at . ! or ? followed by a space: 2,450.50 and 4B. inside a line stay whole.
  const sentences = t.split(/(?<=[.!?])\s+/);
  const kept = []; let words = 0;
  for (const s of sentences) {
    const n = wordsIn(s);
    if (kept.length >= REPLY_SENTENCES || words + n > max) break;
    kept.push(s); words += n;
  }
  if (kept.length) return kept.join(' ');
  const cut = sentences[0].split(' ').slice(0, max).join(' ').replace(/[,;:]+$/, '');
  return /[.!?]$/.test(cut) ? cut : `${cut}.`;
}

// What Trent says, and shows, when a turn cannot be heard or answered: one line for each cause.
// Too many tries is lib/trent/limit.js LIMIT_LINE.
export const FAILED = Object.freeze({
  mic: "I can't use the microphone. Allow it for Rentletter in your settings, then hold again.",
  nothing: "I didn't hear anything. Hold the button while you speak.",
  offline: "There's no connection right now. Check it and try again.",
  other: "I couldn't get that. Try again.",
  type: 'Voice is not available here. Type instead.',
});
