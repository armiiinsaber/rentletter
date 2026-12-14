// lib/pilot/shape.js  The shape of a pilot code, for the server and for the sign up page alike:
// the company's slug, a dash, then four characters. Pure, with nothing of the server in it.
// db/039-pilot-onboarding.sql holds the same shape (pilot_links_code_check).
export const PILOT_CODE = /^[a-z0-9]+(-[a-z0-9]+)*-[a-z2-9]{4}$/;
export const normalizePilotCode = (s) => String(s || '').trim().toLowerCase();
export const isPilotCode = (s) => typeof s === 'string' && s.length <= 60 && PILOT_CODE.test(s);
