// lib/pilot/links.js  SERVER ONLY. Pilot links for the founder office and for the public page:
//   createLink    a new link for a company (the code is made here, lib/pilot/code.js)
//   listLinks     every link with its sign ups, the newest first, each sign up marked new until
//                 the founder has opened that link's details
//   setActive     switch a link off, or on again
//   markSeen      the founder opened a link's details: its sign ups are no longer new
//   linkForPage   what /pilot/<code> may say: the company, the credits and the days of a link
//                 that still takes sign ups, or that it does not
//   linkOfRealtor which link each realtor came from, for the pilot metrics
// Every read and write is the service role's (db/039-pilot-onboarding.sql grants nobody else).
import { pilotAbsent } from './store.js';
import { pilotCode, pilotUrl, isPilotCode, normalizePilotCode } from './code.js';

export const LINK_DEFAULTS = Object.freeze({ credits: 100, days: 90, maxSignups: 5 });
const MISSING = { status: 503, body: { error: 'Not available yet.', code: 'migration_missing' } };
const LINK_COLS = 'id, code, company, credits, days, max_signups, active, seen_at, created_at';
const whole = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

export function cleanLink(input = {}) {
  const company = String(input.company || '').trim().replace(/\s+/g, ' ');
  if (!company || company.length > 80) return { error: 'Give the company a name of 80 characters at most.' };
  const credits = whole(input.credits == null || input.credits === '' ? LINK_DEFAULTS.credits : input.credits, 1, 10000);
  if (credits == null) return { error: 'Credits are a whole number from 1 to 10000.' };
  const days = whole(input.days == null || input.days === '' ? LINK_DEFAULTS.days : input.days, 1, 3650);
  if (days == null) return { error: 'The pilot length is a whole number of days from 1 to 3650.' };
  const maxSignups = whole(input.maxSignups == null || input.maxSignups === '' ? LINK_DEFAULTS.maxSignups : input.maxSignups, 1, 1000);
  if (maxSignups == null) return { error: 'The number of sign ups is a whole number from 1 to 1000.' };
  return { value: { company, credits, days, max_signups: maxSignups } };
}

export async function createLink(admin, input) {
  const c = cleanLink(input);
  if (c.error) return { status: 400, body: { error: c.error } };
  // A code that is already taken is one chance in hundreds of thousands: try another.
  for (let tries = 0; tries < 5; tries++) {
    const row = { ...c.value, code: pilotCode(c.value.company) };
    const { data, error } = await admin.from('pilot_links').insert(row).select(LINK_COLS).maybeSingle();
    if (!error) return { status: 200, body: { ok: true, link: shown(data, []) } };
    if (pilotAbsent(error)) return MISSING;
    if (error.code !== '23505') throw error;
  }
  return { status: 500, body: { error: 'Could not make a code. Try again.' } };
}

const shown = (l, signups) => ({
  id: l.id, code: l.code, url: pilotUrl(l.code), company: l.company, credits: l.credits, days: l.days, maxSignups: l.max_signups, active: !!l.active,
  createdAt: l.created_at, taken: signups.length, full: signups.length >= l.max_signups,
  fresh: signups.filter((s) => s.fresh).length, signups,
});

// The newest sign up first. One is new while it is later than the last time its link was opened.
export function withSignups(links, signups, profiles) {
  const who = new Map((profiles || []).map((p) => [String(p.id), p]));
  return (links || []).map((l) => {
    const seen = l.seen_at ? Date.parse(l.seen_at) : 0;
    const mine = (signups || []).filter((s) => String(s.link_id) === String(l.id))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((s) => { const p = who.get(String(s.profile_id)) || {}; return { id: s.id, profileId: s.profile_id, name: p.full_name || p.email || 'A realtor', email: p.email || null, at: s.created_at, fresh: Date.parse(s.created_at) > seen }; });
    return shown(l, mine);
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function listLinks(admin) {
  const links = await admin.from('pilot_links').select(LINK_COLS);
  if (links.error) { if (pilotAbsent(links.error)) return { ready: false, links: [] }; throw links.error; }
  const signups = await admin.from('pilot_signups').select('id, link_id, profile_id, created_at');
  if (signups.error) { if (pilotAbsent(signups.error)) return { ready: false, links: [] }; throw signups.error; }
  const ids = [...new Set((signups.data || []).map((s) => s.profile_id))];
  let profiles = [];
  if (ids.length) { const p = await admin.from('profiles').select('id, full_name, email').in('id', ids); if (p.error) throw p.error; profiles = p.data || []; }
  return { ready: true, links: withSignups(links.data || [], signups.data || [], profiles) };
}

export async function setActive(admin, id, active) {
  const { data, error } = await admin.from('pilot_links').update({ active: !!active }).eq('id', id).select('id, active').maybeSingle();
  if (error) { if (pilotAbsent(error)) return MISSING; throw error; }
  if (!data) return { status: 404, body: { error: 'No such link.' } };
  return { status: 200, body: { ok: true, active: !!data.active } };
}

export async function markSeen(admin, id, now = Date.now()) {
  const { data, error } = await admin.from('pilot_links').update({ seen_at: new Date(now).toISOString() }).eq('id', id).select('id').maybeSingle();
  if (error) { if (pilotAbsent(error)) return MISSING; throw error; }
  if (!data) return { status: 404, body: { error: 'No such link.' } };
  return { status: 200, body: { ok: true } };
}

// For the public page. absent: db/039 has not run (the page is not there at all). inactive: an
// unknown code, a link switched off or a link that is full, all said the same way.
export async function linkForPage(admin, rawCode) {
  const code = normalizePilotCode(rawCode);
  if (!isPilotCode(code)) return { state: 'inactive' };
  const { data, error } = await admin.from('pilot_links').select('id, code, company, credits, days, max_signups, active').eq('code', code).maybeSingle();
  if (error) { if (pilotAbsent(error)) return { state: 'absent' }; throw error; }
  if (!data || !data.active) return { state: 'inactive' };
  const taken = await admin.from('pilot_signups').select('id').eq('link_id', data.id);
  if (taken.error) { if (pilotAbsent(taken.error)) return { state: 'absent' }; throw taken.error; }
  if ((taken.data || []).length >= data.max_signups) return { state: 'inactive' };
  return { state: 'active', code: data.code, company: data.company, credits: data.credits, days: data.days };
}

// Which link each realtor came from: { [profileId]: 'Company' }, the earliest sign up first.
export async function linkOfRealtor(admin) {
  const signups = await admin.from('pilot_signups').select('link_id, profile_id, created_at');
  if (signups.error) { if (pilotAbsent(signups.error)) return {}; throw signups.error; }
  const links = await admin.from('pilot_links').select('id, company');
  if (links.error) { if (pilotAbsent(links.error)) return {}; throw links.error; }
  const company = new Map((links.data || []).map((l) => [String(l.id), l.company]));
  const out = {};
  for (const s of [...(signups.data || [])].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
    const name = company.get(String(s.link_id)); if (!name) continue;
    const k = String(s.profile_id); out[k] = out[k] ? (out[k].split(', ').includes(name) ? out[k] : `${out[k]}, ${name}`) : name;
  }
  return out;
}
