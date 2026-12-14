// lib/pilot/code.js  The last part of a pilot link, /pilot/<code>: the company's slug, a dash,
// then four random characters, so nobody can guess another company's link. Pure but for the
// random source. db/039-pilot-onboarding.sql holds the same shape (pilot_links_code_check).
import { randomInt } from 'node:crypto';

// No 0, 1, i, l or o: a code read aloud or typed from a slide is never mistaken.
export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const CODE_TAIL = 4;
export const SLUG_MAX = 40;
export const PILOT_CODE = /^[a-z0-9]+(-[a-z0-9]+)*-[a-z2-9]{4}$/;

export const normalizePilotCode = (s) => String(s || '').trim().toLowerCase();
export const isPilotCode = (s) => typeof s === 'string' && s.length <= 60 && PILOT_CODE.test(s);

// "Dash Realty Inc." reads dash-realty-inc. Accents are folded, and a name with no letter or
// number at all reads pilot.
export function companySlug(company) {
  const slug = String(company || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '').slice(0, SLUG_MAX).replace(/-+$/, '');
  return slug || 'pilot';
}

export function randomTail(pick = randomInt) {
  let out = '';
  for (let i = 0; i < CODE_TAIL; i++) out += CODE_ALPHABET[pick(CODE_ALPHABET.length)];
  return out;
}

export const pilotCode = (company, pick = randomInt) => `${companySlug(company)}-${randomTail(pick)}`;

const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://rentletter.ca').replace(/\/+$/, '');
export const pilotUrl = (code) => `${siteBase()}/pilot/${code}`;
