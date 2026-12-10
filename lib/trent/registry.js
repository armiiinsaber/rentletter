// lib/trent/registry.js  BROWSER. What is on screen, as the pages say it. No screenshot is ever
// taken: a page registers its own screen (components/trent/useTrentScreen.js) and Trent reads it
// here. A screen is
//   { route, title, step,
//     fields:  [{ id, label, type, options?, value, max?, required?, set(value) }],
//     actions: [{ id, label, confirm, disabled?, run() }] }
// with type one of lib/trent/rules.js FIELD_TYPES, options [{ value, label }] for a choice, and
// confirm true on anything that sends, publishes, deletes, saves or marks something verified.
// Each element carries the matching data-trent attribute (data-trent="listing.rent").
//
//   registerScreen(read) -> leave()   read() answers the screen as it is at that moment, so a
//                                     value and its setter are never stale; the last one
//                                     registered is the screen on view (a sheet over a page)
//   snapshot()                        the compact JSON that is sent: lib/trent/rules.js
//                                     cleanSnapshot, so no setter, handler or unlisted key leaves
//   fieldOf(id), actionOf(id)         the live field or action, for the tool runner
//   elementOf(id)                     its element on the page
//   onScreens(fn) -> off()            told when a screen registers or leaves
import { cleanSnapshot, EMPTY_SNAPSHOT } from './rules.js';

const screens = [];
const listeners = new Set();
const tell = () => { for (const fn of [...listeners]) { try { fn(); } catch (e) { /* a listener's own error */ } } };

export function registerScreen(read) {
  const entry = { read };
  screens.push(entry);
  tell();
  return () => { const i = screens.indexOf(entry); if (i >= 0) { screens.splice(i, 1); tell(); } };
}
export function onScreens(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export const hasScreen = () => screens.length > 0;

// The screen on view, as its page reads it now, or null.
export function liveScreen() {
  const top = screens[screens.length - 1];
  if (!top) return null;
  try { const s = top.read(); return s && typeof s === 'object' ? s : null; } catch (e) { return null; }
}
export function snapshot() {
  const s = liveScreen();
  return s ? cleanSnapshot(s) : { ...EMPTY_SNAPSHOT, fields: [], actions: [] };
}
export function fieldOf(id) { const s = liveScreen(); return (s && Array.isArray(s.fields) && s.fields.find((f) => f && f.id === id)) || null; }
export function actionOf(id) { const s = liveScreen(); return (s && Array.isArray(s.actions) && s.actions.find((a) => a && a.id === id)) || null; }
export function elementOf(id) {
  if (typeof document === 'undefined' || typeof id !== 'string' || !/^[A-Za-z0-9_.]+$/.test(id)) return null;
  const all = [...document.querySelectorAll(`[data-trent="${id}"]`)];
  return all.find((el) => el.getClientRects().length) || null;
}
// For the tests alone: every screen gone.
export function clearScreens() { screens.length = 0; tell(); }
