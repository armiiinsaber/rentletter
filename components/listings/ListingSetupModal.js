// components/listings/ListingSetupModal.js
// Create or edit a listing. Maps 1:1 to the Supabase `listings` columns, and what it saves is
// exactly what it always saved (buildPayload below is unchanged); only how each answer is asked
// changed. What it collects:
//   the photos   up to 15 (PhotoGrid.js), the first thing on the form, on a new listing and an edit;
//   the unit     address (an address search where the public Google settings are set: a pick also keeps
//                where the listing is, as one `location`, lib/places.js; typed by hand it saves as
//                typed and the listing has no map), unit or suite, monthly rent, when it is available (now, or from a date:
//                available_now and possession_date), the property type with the bedrooms, dens and
//                bathrooms that follow it (lib/unitType.js), parking with a short line of details,
//                the square footage, a short description, pets (allowed, or allowed with
//                restrictions and a note), smoking;
//   the landlord client   name, email, phone;
//   Advanced settings, closed, at the end: rent to income (25 to 50 in steps of 5, 40 by default),
//                a landlord reference, employer verification, the credit report ask, a guarantor
//                accepted (all four checked on a new listing), notes;
//   board details  MLS number, listing brokerage name, address and phone (from the profile), the
//                cooperating brokerage and its commission, lease term, parking spaces, locker,
//                furnished, heat, hydro, water. The deposits are no longer asked for or sent: a stored
//                value stays in its column, untouched;
//   and once, at the first listing, the realtor's province (written to the profile, never here).
// Required: the province when asked, the address, the rent, the bedrooms, the landlord's name and
// email (five, six with the province, so no grouping is needed on a desktop).
// How it asks: the photos first, as a marketplace listing starts: one large drop zone, then the grid
// once there are photos, with a quiet Skip photos for now that goes straight to the details. On a
// new listing nothing is uploaded before the save: the photos wait in this browser as previews, can
// be reordered and a cover made, and upload once the listing is saved, in the grid's order, the
// form showing only them with each one's progress (and Retry on one that failed); leaving without
// saving stores none. Then the address, then the rent and the basics, then the landlord client;
// everything optional sits behind one Add details link, with its defaults set. Taps before typing: the
// province, the availability, the bedrooms, the dens, pets, smoking and parking are chips; the rent is
// one large field with the $ shown, and every amount and count is formatted as it is typed
// (lib/numberFormat.js, components/ui.js NumberInput). Labels sit above the fields, one column. An
// error shows beside its field once the realtor leaves it, in plain words; nothing typed is lost.
// On a phone (under 1024px) a new listing is three screens, one step each (the first reads the
// photos, then its title, Where is it?, then the address; the others keep their title in the top
// bar), with a thin progress line at the top, Back that keeps every answer, and Continue
// lifted above the keyboard
// (visualViewport). From 1024px it is one panel at the window's right edge (components/Sheet.js
// desktop="side"), over the Listings view: the form in one column
// about 520px wide on the left, what tenants see on the right; Enter moves to the next field,
// Escape closes and keeps the draft, Tab stays inside the panel. What is typed is kept in this
// browser as a draft (localStorage, every read and write in try), restored when the form opens
// again, and cleared on save. After the save the screen is the apply link: one large Copy, and
// the system share sheet where there is one (done). Editing is the same form with no steps.
// inline: the same form in the page flow, with no sheet.
import { useEffect, useRef, useState } from 'react';
import css from 'styled-jsx/css';
import { DEFAULT_RENT_SHARE_CAP, RENT_SHARE_CAP_CHOICES, clampCap, capHelper, capSummary, affordabilityPayload, DESCRIPTION_MAX, descriptionLength, cleanDescription, cleanSqft, SQFT_ERROR } from '../../lib/listingForm';
import { C, R } from '../theme';
import Sheet from '../Sheet';
import { displayAddress } from '../../lib/listingAddress';
import { isValidEmail } from '../../lib/validation';
import { formatUnit, formatBaths, formatSqft, PROPERTY_TYPES, ROOM_TYPE, ROOM_BEDROOMS, bedroomChoices, bathroomChoices, bedroomChipLabel, bathroomChipLabel, unitAfterTypeChange, DENS_CHOICES, DENS_DEFAULT, densChipLabel, densCount, hasDens, splitLegacyDen } from '../../lib/unitType';
import { PETS_CHOICES, PETS_ALLOWED, PETS_RESTRICTED, PETS_NOTE_MAX, petsChoice, petsLabel, PARKING_DETAILS_MAX, parkingIncluded, parkingLabel, AVAILABLE_NOW, AVAILABLE_DATE, availabilityChoice, availabilityLabel, todayIso, isPastDay, PAST_DATE_ERROR } from '../../lib/unitRules';
import PhotoGrid from './PhotoGrid';
import { needsRentConfirm, RENT_WARNING } from '../../lib/listingEditWarning';
import { PROVINCE_OPTIONS } from '../../lib/provinces';
import { CREDIT_ASK_LABEL } from '../../lib/creditShared';
import { BOARD_FIELDS, normalizeBoardDetails } from '../../lib/boardDetails';
import { Icon, NumberInput } from '../ui';
import { formatNumber } from '../../lib/numberFormat';
import { Pending } from '../brand/Loader';
import AddressField from '../maps/AddressField';
import { MAPS_ON, locationOf } from '../../lib/places';
import { useTrentScreen } from '../trent/useTrentScreen';

// The form: six unit facts, the five criteria Fit reads, notes, the landlord client. The
// employment type, move in window, lease term, occupants, guarantor, parking spots, pets policy,
// smoking allowed and EV parking columns are no longer written or read; they stay in the table.
const EMPTY = {
  address: '', unit: '', monthly_rent: '', bedrooms: '',
  // Where the listing is (db/032, lib/places.js): the place the realtor picked for the address, or
  // null for one typed by hand. Typing in the Address field clears it; it is saved whole or not at all.
  location: null,
  // The property type, its bathrooms and the pets note (db/028). Empty where the listing has none.
  property_type: '', bathrooms: '', pets_note: '',
  // From realtor feedback (db/030): the dens, 0 on a new listing; when it is available ('' not said,
  // 'now', or 'date' with possession_date below), which the form holds as one choice and saves as
  // available_now and possession_date; the short description; the parking details; the square footage.
  dens: DENS_DEFAULT, availability: '', description: '', parking_details: '', square_feet: '',
  allows_pets: PETS_ALLOWED, allows_smoking: 'no', parking_included: 'no',
  landlord_name: '', landlord_email: '', landlord_phone: '',
  // AFFORDABILITY (lib/listingForm.js): the rent share cap defaults to 40 on a new listing (the
  // database column default is 40 once db/029 has run; a null cap reads as 40 everywhere). The minimum annual
  // income is a separate criterion, empty by default, stored only when the realtor types it.
  pref_rent_to_income_max_pct: DEFAULT_RENT_SHARE_CAP,
  // What applicants are asked to provide: all four checked on a new listing. A stored listing keeps
  // what it holds, and the realtor can uncheck any of them.
  pref_requires_landlord_reference: true, pref_requires_employer_verification: true,
  pref_ask_credit_report: true, // the upload step shows the credit row first; never required (lib/creditShared.js)
  pref_guarantor_accepted: true, // a guarantor may be invited on this listing, the same for every applicant (lib/parties.js)
  pref_notes: '',
  // BOARD DETAILS (lib/boardDetails.js, docs/form-data.md): what the board's forms ask for, typed
  // once here, every one optional, none a criterion, none read by Fit. The deposit columns are not
  // among them any more: the form neither asks for them nor sends them (FORM_BOARD_FIELDS).
  mls_number: '', listing_brokerage_name: '', listing_brokerage_address: '', listing_brokerage_phone: '',
  coop_brokerage_name: '', coop_commission: '', possession_date: '', lease_term_months: '',
  utilities_heat: '', utilities_hydro: '', utilities_water: '',
  parking_spaces: '', locker: '', furnished: '',
};
// The board details this form writes: every one but the deposits, which stay as stored.
export const FORM_BOARD_FIELDS = Object.freeze(BOARD_FIELDS.filter((k) => !/^deposit_/.test(k)));
const BOARD_PREFILL = ['listing_brokerage_name', 'listing_brokerage_address', 'listing_brokerage_phone'];

function intOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
}

// What the form saves, from the answers as the form holds them. feedback: db/030 has run, so the
// dens, the availability, the description, the parking details and the square footage go too; without
// it the payload is what it was before them, and the date is the Move in field's.
export function listingPayload(form, { askProvince = false, province = '', depositProvince = null, feedback = false } = {}) {
  const rentNum = parseInt(String(form.monthly_rent).replace(/[^\d]/g, ''), 10);
  const name = String(form.address).trim().slice(0, 80) || 'New listing';
  // Availability: now, from a date, or not said. The date lives in possession_date only for a date.
  const fromDate = form.availability === AVAILABLE_DATE && !!form.possession_date;
  const board = feedback ? { ...form, possession_date: fromDate ? form.possession_date : '' } : form;
  const sqft = cleanSqft(form.square_feet);
  return {
    ...(askProvince && province ? { province } : {}),
    name,
    address: String(form.address).trim(),
    // Where it is goes only with a picked address: a listing typed by hand saves as it always did.
    ...(form.location ? { location: form.location } : {}),
    unit: String(form.unit).trim() || null,
    monthly_rent: intOrNull(form.monthly_rent),
    // The type and its bathrooms go only once a type is chosen: a listing without one saves as before.
    ...(form.property_type ? { property_type: form.property_type } : {}),
    bedrooms: String(form.bedrooms).trim(),
    ...(feedback && form.property_type ? { dens: hasDens(form.property_type) ? densCount(form.dens) : null } : {}),
    ...(form.property_type ? { bathrooms: String(form.bathrooms || '').trim() || null } : {}),
    ...(feedback ? {
      square_feet: sqft.error ? null : sqft.value,
      available_now: form.availability === AVAILABLE_NOW ? true : fromDate ? false : null,
      description: cleanDescription(form.description).value || null,
      parking_details: parkingIncluded(form.parking_included) ? String(form.parking_details || '').trim().slice(0, PARKING_DETAILS_MAX) || null : null,
    } : {}),
    // Pets: allowed, or allowed with restrictions and its optional note. Never "no pets".
    allows_pets: petsChoice(form.allows_pets) || null,
    ...(petsChoice(form.allows_pets) === PETS_RESTRICTED ? { pets_note: String(form.pets_note || '').trim().slice(0, PETS_NOTE_MAX) || null } : {}),
    allows_smoking: form.allows_smoking,
    parking_included: form.parking_included,
    landlord_name: String(form.landlord_name).trim() || null,
    landlord_email: String(form.landlord_email).trim().toLowerCase() || null,
    landlord_phone: String(form.landlord_phone).trim() || null,
    // AFFORDABILITY: the cap as typed, the one affordability rule (lib/listingForm.js). No income floor.
    ...affordabilityPayload(form),
    pref_requires_landlord_reference: !!form.pref_requires_landlord_reference,
    pref_requires_employer_verification: !!form.pref_requires_employer_verification,
    pref_ask_credit_report: !!form.pref_ask_credit_report,
    pref_guarantor_accepted: !!form.pref_guarantor_accepted,
    pref_notes: String(form.pref_notes).trim() || null,
    // BOARD DETAILS: cleaned the way the route cleans them. No deposit is sent.
    ...normalizeBoardDetails(Object.fromEntries(FORM_BOARD_FIELDS.map((k) => [k, board[k]])), { province: depositProvince, monthlyRent: rentNum }).values,
  };
}
export const EMPTY_LISTING_FORM = EMPTY;

// The answers the form opens with, from a stored listing (or none, for a new one): every column the
// form asks about, as its inputs hold them; prefill fills the listing brokerage from the profile
// where the listing has none.
export function listingFormSeed(initial, prefill = null) {
  const seed = { ...EMPTY };
  if (initial) {
    for (const k of Object.keys(EMPTY)) {
      if (initial[k] !== null && initial[k] !== undefined) seed[k] = initial[k];
    }
    // Existing listings keep whatever they stored; a null cap shows the 40 it reads as, and one
    // outside 25 to 50 the nearest allowed value (lib/listingForm.js clampCap).
    seed.pref_rent_to_income_max_pct = clampCap(initial.pref_rent_to_income_max_pct);
    // Where it is, from the listing's own columns; a Duplicate carries it with the address.
    seed.location = locationOf(initial);
    // Pets as the two choices: 'any' reads as allowed, 'no' as restricted, nothing as not chosen.
    seed.allows_pets = petsChoice(initial.allows_pets);
    // Availability as the one choice the form holds; the dens as a count. A bedroom value that still
    // carries its den reads as the plain count and one den, once the listing has the dens column.
    seed.availability = availabilityChoice(initial);
    seed.dens = densCount(initial.dens);
    const den = Object.prototype.hasOwnProperty.call(initial, 'dens') ? splitLegacyDen(initial.bedrooms) : null;
    if (den) { seed.bedrooms = den.bedrooms; seed.dens = Math.max(seed.dens, den.dens); }
  }
  // Numbers and the furnished answer as the inputs hold them (strings); the brokerage from the profile.
  for (const k of ['lease_term_months', 'parking_spaces', 'square_feet']) seed[k] = seed[k] == null || seed[k] === '' ? '' : String(seed[k]);
  for (const k of ['monthly_rent']) seed[k] = seed[k] == null || seed[k] === '' ? '' : String(seed[k]).replace(/[^\d]/g, '');
  // Three states each, as the select holds them: included, not included, or not set.
  for (const k of ['utilities_heat', 'utilities_hydro', 'utilities_water']) seed[k] = seed[k] === true ? 'yes' : seed[k] === false ? 'no' : '';
  seed.furnished = seed.furnished === true ? 'yes' : seed.furnished === false ? 'no' : '';
  seed.possession_date = seed.possession_date ? String(seed.possession_date).slice(0, 10) : '';
  for (const k of BOARD_PREFILL) if (!String(seed[k] || '').trim() && prefill && prefill[k]) seed[k] = String(prefill[k]);
  return seed;
}

// What an edit compares against: the answers the stored listing gave the form (before any prefill)
// and the name it stores, which the form has no field for (an empty string when it stores none).
export function listingStored(initial) {
  return { ...listingFormSeed(initial), name: initial && initial.name != null ? String(initial.name) : '' };
}

// Is the stored name still the old address? The same text, case and surrounding spaces aside, or
// the first 80 characters of it, the name a new listing takes from its address; an empty name too.
// A name that differs was set on purpose, by the realtor or an import. Without a stored name to read
// (stored.name absent) nothing is known, and the name is left alone.
function nameIsAddress(stored) {
  if (typeof stored.name !== 'string') return false;
  const name = stored.name.trim().toLowerCase();
  const old = String(stored.address ?? '').trim();
  return !name || name === old.toLowerCase() || name === old.slice(0, 80).trim().toLowerCase();
}

// What an edit saves: only what the realtor changed. Each column the form writes is built from the
// answers now and from the stored listing (listingStored), and only the columns that differ go to
// the route, which writes only what it is sent; every other column stays as it was. The name
// follows the address only while it is the address: when the address changes and the stored name
// is the old address or empty, the new address goes as the name too (as a new listing takes it);
// a name of its own stays, and an edit that leaves the address alone never sends the name.
export function listingEditPayload(form, stored, opts = {}) {
  const after = listingPayload(form, opts);
  const before = listingPayload(stored, { ...opts, askProvince: false });
  const out = {};
  for (const [k, v] of Object.entries(after)) {
    if (k === 'name') continue;
    if (k === 'province' || JSON.stringify(v) !== JSON.stringify(before[k])) out[k] = v;
  }
  if ('address' in out && nameIsAddress(stored)) out.name = after.name;
  // An address typed over a picked one has no location any more: that is said, so the point goes.
  if (!('location' in after) && before.location) out.location = null;
  return out;
}

// ── The draft: this browser only, every read and write in try (a private window, blocked storage). ──
export const DRAFT_KEY = 'rl-listing-draft';
export function readListingDraft(key = DRAFT_KEY) { try { const raw = window.localStorage.getItem(key); const d = raw ? JSON.parse(raw) : null; return d && typeof d === 'object' && d.form ? d : null; } catch (e) { return null; } }
export function writeListingDraft(key, value) { try { window.localStorage.setItem(key || DRAFT_KEY, JSON.stringify(value)); } catch (e) { /* the form still works */ } }
export function clearListingDraft(key = DRAFT_KEY) { try { window.localStorage.removeItem(key); } catch (e) { /* nothing to clear */ } }

// ── Small pure helpers, shared with the tests ──
export const formatRent = (digits) => formatNumber(digits);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Now, and the first of each of the next two months.
export function moveInChoices(now = new Date()) {
  const first = (k) => new Date(now.getFullYear(), now.getMonth() + k, 1);
  return [{ key: 'now', label: 'Now', value: ymd(now) }, ...[1, 2].map((k) => { const d = first(k); return { key: `m${k}`, label: `${MONTHS[d.getMonth()]} 1`, value: ymd(d) }; })];
}
const BEDS = [['Studio', 'Studio'], ['1', '1'], ['2', '2'], ['3', '3'], ['4+', '4+']];
const BEDS_MORE = [['Loft', 'Loft'], ['2-storey loft', '2-storey loft']];
// The steps on a phone, a new listing only.
export const STEPS = [
  { key: 'where', title: 'Where is it?' },
  { key: 'basics', title: 'Rent and basics' },
  { key: 'landlord', title: 'Your landlord client' },
];
// Under an address that was typed, not picked. One quiet line; the listing saves all the same.
export const NO_MAP_LINE = 'No map for this address. Pick a suggestion to add one.';
// The words beside a field the realtor left, empty or wrong.
export const FIELD_ERRORS = {
  province: 'Choose the province.',
  address: 'Enter the street address.',
  monthly_rent: 'Enter the monthly rent.',
  property_type: 'Choose the property type.',
  bedrooms: 'Choose the bedrooms.',
  bathrooms: 'Choose the bathrooms.',
  availability: 'Choose the date it is available from.',
  square_feet: SQFT_ERROR,
  allows_pets: 'Choose the pets rule.',
  landlord_name: 'Enter your landlord client’s name.',
  landlord_email: 'Enter your landlord client’s email.',
  landlord_email_bad: 'This email does not look right.',
};

// The four checks of Advanced settings, by the id Trent knows each one by (components/trent).
const TRENT_CHECKS = { pref_requires_landlord_reference: 'listing.landlordReference', pref_requires_employer_verification: 'listing.employerVerification', pref_ask_credit_report: 'listing.creditReport', pref_guarantor_accepted: 'listing.guarantor' };

// A row of chips, one answer: a radio group (arrow keys move, Space and Enter pick).
function Chips({ id, label, options, value, onChange, optional = false, cols = null }) {
  const pick = (v) => onChange(optional && v === value ? '' : v);
  return (
    <div role="radiogroup" aria-labelledby={`${id}-label`} className={`lf-chips${cols ? ` lf-chips-${cols}` : ''}`} data-chips={id}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v ? 'true' : 'false'} className="lf-chip" data-chip={v}
          onClick={() => pick(v)}
          onKeyDown={(e) => {
            const i = options.findIndex(([x]) => x === v);
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); const n = options[(i + 1) % options.length]; pick(n[0]); e.currentTarget.parentElement.children[(i + 1) % options.length].focus(); }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); const n = options[(i - 1 + options.length) % options.length]; pick(n[0]); e.currentTarget.parentElement.children[(i - 1 + options.length) % options.length].focus(); }
          }}>{text}</button>
      ))}
    </div>
  );
}

// What tenants see on the apply page, built from what is typed (pages/apply/[token].js reads the
// same columns): the address, the rent, the bedrooms, the bathrooms, the move in date, pets, smoking, parking, and
// the realtor who sends the link.
// cover: the first photo (components/listings/PhotoGrid.js onCover), drawn at the top the way the
// apply page leads with it (components/apply/ListingGallery.js: one frame, three by two). With no
// photo nothing is drawn there and the card is as it was.
export function ListingPreview({ form, realtor = null, feedback = false, cover = '' }) {
  const rent = formatRent(form.monthly_rent);
  const where = displayAddress({ address: String(form.address || '').trim(), unit: String(form.unit || '').trim() });
  const move = !feedback && form.possession_date ? new Date(`${String(form.possession_date).slice(0, 10)}T12:00:00`).toLocaleDateString('en-CA', { month: 'long', day: 'numeric' }) : '';
  const available = feedback ? availabilityLabel({ available_now: form.availability === AVAILABLE_NOW, possession_date: form.availability === AVAILABLE_DATE ? form.possession_date : null }) : '';
  const about = feedback ? cleanDescription(form.description).value : null;
  const facts = [
    rent ? `$${rent} a month` : null,
    available || null,
    formatUnit(form.bedrooms, feedback && hasDens(form.property_type) ? form.dens : 0) || null,
    formatBaths(form.bathrooms) || null,
    feedback ? formatSqft(cleanSqft(form.square_feet).value) || null : null,
    move ? `Move in ${move}` : null,
    petsLabel(form.allows_pets) || null,
    form.allows_smoking === 'yes' ? 'Smoking allowed' : form.allows_smoking === 'outdoor' ? 'Smoking outdoors' : 'No smoking',
    parkingLabel(form.parking_included, feedback ? form.parking_details : ''),
  ];
  return (
    <section className="lf-preview" aria-label="What tenants see" data-listing-preview="">
      <div className="lf-eyebrow">What tenants see</div>
      <div className={`lf-pcard${cover ? ' lf-pcard-led' : ''}`}>
        {cover ? <div className="lf-pcover" data-preview-cover=""><img src={cover} alt="The cover photo" decoding="async" draggable={false} /></div> : null}
        <div className="lf-pcard-k">Rental application</div>
        <div className={`lf-pcard-h${where ? '' : ' lf-pcard-empty'}`} data-preview-address="">{where || 'The address'}</div>
        {/* Facts, not statuses: a plain list, never pills. */}
        {/* The description as plain text, its line breaks kept; never a link, never markup. */}
        {about ? <p className="lf-pabout" data-preview-description="">{about}</p> : null}
        <ul className="lf-pfacts" aria-label="The listing">{facts.filter(Boolean).map((f) => <li key={f}>{f}</li>)}</ul>
        {realtor && realtor.name ? <div className="lf-pcard-by">Listed by {realtor.name}{realtor.brokerage ? `, ${realtor.brokerage}` : ''}</div> : null}
      </div>
    </section>
  );
}

// The screen after the save: the apply link, one large Copy, and Share where the system has it.
function DoneScreen({ done, onClose }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => { setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function'); }, []);
  const link = done.url || '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); } catch (e) {
      try { const t = document.createElement('textarea'); t.value = link; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } catch (err) { /* the link is on screen to copy */ }
    }
    setCopied(true); setTimeout(() => setCopied(false), 2400);
  };
  const share = async () => { try { await navigator.share({ title: done.label || 'Rental application', text: `Apply for ${done.label || 'the unit'}`, url: link }); } catch (e) { /* closed or not allowed */ } };
  return (
    <div className="lf-done" data-listing-done="">
      <div className="lf-eyebrow">Apply link</div>
      <h2 className="lf-done-h">{done.label || 'Your listing'}</h2>
      <p className="lf-done-p">Send this link to applicants.</p>
      {link ? (
        <>
          {/* The link on one line, without its scheme: Copy and Share carry it whole. */}
      <div className="lf-done-link" data-apply-link="" data-url={link}>{link.replace(/^https?:\/\//, '')}</div>
          <button type="button" className="lf-btn lf-btn-red lf-btn-big" onClick={copy} data-copy-link="">
            <Icon name={copied ? 'check' : 'copy'} size={18} strokeWidth={copied ? 2.5 : 1.75} /> {copied ? 'Copied' : 'Copy link'}
          </button>
          {canShare ? <button type="button" className="lf-btn lf-btn-line lf-btn-big" onClick={share} data-share-link="">Share</button> : null}
        </>
      ) : <p className="lf-done-p" role="status">The link could not be made just now. Open the listing to get it.</p>}
      <div className="lf-done-more">
        {done.onOpen ? <button type="button" className="lf-btn lf-btn-quiet" onClick={done.onOpen}>Open the listing</button> : null}
        <button type="button" className="lf-btn lf-btn-quiet" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

// draftKey: where this realtor's draft is kept (create only). realtor: { name, brokerage } for the
// preview. done: { url, label, onOpen } once the listing is saved: the screen is its apply link.
export default function ListingSetupModal({ open = true, mode = 'create', initial = null, activeApplicants = 0, askProvince = false, realtorProvince = null, prefill = null, onCancel, onSave, saving = false, inline = false, draftKey = null, realtor = null, done = null, photosRef = null, afterCreate = null }) {
  // The realtor's province, asked once, at the first listing (lib/justInTime.js), written to the profile.
  const [province, setProvince] = useState('');
  const seed = listingFormSeed(initial, prefill);
  const [form, setForm] = useState(seed);
  const [confirming, setConfirming] = useState(false); // the edit time rent warning
  const [touched, setTouched] = useState({});
  const [step, setStep] = useState(0);
  // Add details: closed on a new listing (its defaults are set), open when editing.
  const [detailsOpen, setDetailsOpen] = useState(mode !== 'create');
  // Board details: collapsed on every open.
  const [boardOpen, setBoardOpen] = useState(false);
  const [moreBeds, setMoreBeds] = useState(false);
  // Advanced settings: closed on every open, with one quiet line that says what is set.
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // The property type, the bathrooms, the pets note and the photos need db/028. A stored listing
  // says so itself (it carries the column); for a new one the photo grid asks once and answers here.
  const [extras, setExtras] = useState(!!initial && Object.prototype.hasOwnProperty.call(initial, 'property_type'));
  // The dens, the availability, the description, the parking details and the square footage need
  // db/030. A stored listing says so itself (it carries the dens column); for a new one the photo
  // grid's one question answers this too. Without it none of them shows and the form is as it was.
  const [feedback, setFeedback] = useState(!!initial && Object.prototype.hasOwnProperty.call(initial, 'dens'));
  const onPhotosAvailable = (available, has030) => { setExtras(!!available); setFeedback(!!available && !!has030); };
  // Today on this device, read after mount: the earliest date the availability takes.
  const [today, setToday] = useState('');
  useEffect(() => { setToday(todayIso(new Date())); }, []);
  const [otherDate, setOtherDate] = useState(false);
  const [restored, setRestored] = useState(false);
  // The new listing is saved and its photos are uploading: the form shows only them, each with its
  // progress, until the apply link (or, where one failed, Retry and Continue).
  const [sending, setSending] = useState(false);
  // The cover photo's address, from the grid: what tenants see leads with it.
  const [cover, setCover] = useState('');
  // A suggestion was picked and where it is has not come back yet: the no map line waits for it.
  const [locating, setLocating] = useState(false);
  // The move in chips are dated from the client's clock, after mount.
  const [choices, setChoices] = useState([]);
  useEffect(() => { setChoices(moveInChoices(new Date())); }, []);
  const seedRef = useRef(JSON.stringify(seed));
  // What the stored listing gave the form, before any prefill, and its name: an edit saves what
  // differs from it (listingEditPayload).
  const storedRef = useRef(JSON.stringify(listingStored(initial)));
  const rootRef = useRef(null);
  const creating = mode === 'create';
  // A laptop and wider (1024px): one panel with no steps. Read from the client after mount; the
  // sheet only ever draws there.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 1024px)'); const on = () => setWide(mq.matches);
    on(); if (mq.addEventListener) mq.addEventListener('change', on); else mq.addListener(on);
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', on); else mq.removeListener(on); };
  }, []);
  const stepped = creating && !inline && !wide;
  useEffect(() => {
    if (!open || inline) return;
    seedRef.current = JSON.stringify(seed);
    storedRef.current = JSON.stringify(listingStored(initial));
    const draft = creating && !initial && draftKey ? readListingDraft(draftKey) : null;
    if (draft) {
      setForm({ ...seed, ...draft.form }); setProvince(draft.province || ''); setStep(Math.max(0, Math.min(STEPS.length - 1, Number(draft.step) || 0))); setDetailsOpen(!!draft.detailsOpen); setRestored(true);
    } else {
      setForm(seed); setProvince(''); setStep(0); setDetailsOpen(mode !== 'create'); setRestored(false);
    }
    setConfirming(false); setTouched({}); setBoardOpen(false); setAdvancedOpen(false); setSending(false); setLocating(false);
    if (initial && mode !== 'create') { setExtras(Object.prototype.hasOwnProperty.call(initial, 'property_type')); setFeedback(Object.prototype.hasOwnProperty.call(initial, 'dens')); }
    const bed = draft ? draft.form.bedrooms : seed.bedrooms;
    setMoreBeds(BEDS_MORE.some(([v]) => v === bed));
    const date = draft ? draft.form.possession_date : seed.possession_date;
    setOtherDate(!!date && !moveInChoices(new Date()).some((c) => c.value === date));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // The rent warning belongs to the open form: when the form closes (the save went through, or it
  // was cancelled) the warning closes with it, and never stays over the page behind.
  useEffect(() => { if (!open) setConfirming(false); }, [open]);
  const dirty = JSON.stringify(form) !== seedRef.current || !!province;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const leave = (key) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }));

  // The draft follows every change, a new listing only; nothing typed means nothing kept.
  useEffect(() => {
    if (!open || inline || !creating || !draftKey || done) return;
    if (dirty) writeListingDraft(draftKey, { form, province, step, detailsOpen, at: Date.now() });
    else clearListingDraft(draftKey);
  }, [open, inline, creating, draftKey, done, dirty, form, province, step, detailsOpen]);

  // Continue above the keyboard: the panel is lifted by what the keyboard covers (iOS keeps the
  // layout viewport and shrinks the visual one).
  useEffect(() => {
    if (!open || inline || typeof window === 'undefined' || !window.visualViewport) return undefined;
    const vv = window.visualViewport; const root = document.documentElement;
    const fit = () => { const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)); root.style.setProperty('--rl-kb', `${kb}px`); };
    fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); root.style.removeProperty('--rl-kb'); };
  }, [open, inline]);

  // Required fields to create/save a listing. Rent is CRITICAL — ranking's rent to income
  // math depends on it — so it must be a positive number, not just non-empty. Screening
  // preferences stay optional.
  const rentNum = parseInt(String(form.monthly_rent).replace(/[^\d]/g, ''), 10);
  const emailValid = isValidEmail(form.landlord_email);
  // From a date: a date is chosen and it is not in the past (one a stored listing already holds stays).
  const storedDate = initial && initial.possession_date ? String(initial.possession_date).slice(0, 10) : '';
  const dateOk = !feedback || form.availability !== AVAILABLE_DATE || (!!form.possession_date && (form.possession_date === storedDate || !isPastDay(form.possession_date, today)));
  const sqftOk = !feedback || !cleanSqft(form.square_feet).error;
  const req = {
    address: !!String(form.address).trim(),
    monthly_rent: Number.isFinite(rentNum) && rentNum > 0,
    bedrooms: !!String(form.bedrooms).trim(),
    // A new listing names its type once db/028 has run; a stored one keeps none until one is picked.
    property_type: !extras || !creating || !!form.property_type,
    bathrooms: !form.property_type || !!String(form.bathrooms).trim(),
    availability: dateOk,
    square_feet: sqftOk,
    allows_pets: !!petsChoice(form.allows_pets),
    landlord_name: !!String(form.landlord_name).trim(),
    landlord_email: emailValid,
  };
  const provinceOk = !askProvince || !!province;
  // The province the board details are cleaned for (lib/boardDetails.js). No deposit is asked for
  // or sent, so nothing here can be above a province's cap.
  const depositProvince = askProvince && province ? province : realtorProvince;
  const allValid = Object.values(req).every(Boolean) && provinceOk;
  const canSave = allValid && !saving;
  // The words beside a field once the realtor left it.
  const errorOf = (key) => {
    if (!touched[key]) return '';
    if (key === 'province') return provinceOk ? '' : FIELD_ERRORS.province;
    if (key === 'landlord_email') return !String(form.landlord_email).trim() ? FIELD_ERRORS.landlord_email : (!emailValid ? FIELD_ERRORS.landlord_email_bad : '');
    if (key === 'availability') return req.availability ? '' : (form.possession_date ? PAST_DATE_ERROR : FIELD_ERRORS.availability);
    return req[key] ? '' : FIELD_ERRORS[key];
  };
  const stepValid = [provinceOk && req.address, req.monthly_rent && req.property_type && req.bedrooms && req.bathrooms && req.availability && req.square_feet, req.landlord_name && req.landlord_email && req.allows_pets];

  const buildPayload = () => listingPayload(form, { askProvince, province, depositProvince, feedback });
  // A new listing saves every answer; an edit saves only what changed (listingEditPayload), and an
  // edit that changed nothing saves nothing and closes as Cancel does.
  const save = () => {
    if (creating) { onSave(buildPayload()); return; }
    const changed = listingEditPayload(form, JSON.parse(storedRef.current), { askProvince, province, depositProvince, feedback });
    if (Object.keys(changed).length) onSave(changed); else onCancel?.();
  };

  // Save: a new listing saves at once (the preview showed it); an edit that moves the rent under
  // live applicants asks first (lib/listingEditWarning.js reads the rent from the whole answer).
  const handleSaveClick = () => {
    if (!allValid) {
      setTouched({ province: true, address: true, monthly_rent: true, property_type: true, bedrooms: true, bathrooms: true, availability: true, square_feet: true, allows_pets: true, landlord_name: true, landlord_email: true });
      // Pets sits behind Add details: the fold opens so the line that asks for it is on screen.
      if (!req.allows_pets) setDetailsOpen(true);
      return;
    }
    if (!creating && needsRentConfirm(initial, buildPayload(), activeApplicants)) { setConfirming(true); return; }
    save();
  };
  const focusFirst = () => { requestAnimationFrame(() => { const el = rootRef.current && rootRef.current.querySelector(`[data-step-body="${step + 1}"] input, [data-step-body="${step + 1}"] [role=radio]`); if (el) el.focus({ preventScroll: true }); }); };
  const next = () => {
    if (!stepValid[step]) return;
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
    const sc = rootRef.current && rootRef.current.querySelector('.lf-scroll'); if (sc) sc.scrollTop = 0;
    focusFirst();
  };
  const back = () => { setStep((s) => Math.max(0, s - 1)); const sc = rootRef.current && rootRef.current.querySelector('.lf-scroll'); if (sc) sc.scrollTop = 0; };
  // Skip photos for now: straight to the details, the first of them focused (the province where it is
  // asked, else the address). Focused in the tap itself, so a phone opens its keyboard; the zone folds
  // to its tile right after, and the field is then brought into view if it is not.
  const skipPhotos = () => {
    const root = rootRef.current; if (!root) return;
    const el = root.querySelector('[data-sec="1"] [role=radio], [data-sec="1"] input');
    if (!el) return;
    el.focus({ preventScroll: true });
    requestAnimationFrame(() => { if (el.isConnected) el.scrollIntoView({ block: 'nearest' }); });
  };
  const startOver = () => { if (draftKey) clearListingDraft(draftKey); setForm(JSON.parse(seedRef.current)); setProvince(''); setStep(0); setTouched({}); setRestored(false); setDetailsOpen(false); };

  // Enter moves to the next field (the last one saves, or continues on a phone); Tab stays inside.
  const onKeyDown = (e) => {
    const root = rootRef.current; if (!root) return;
    const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && !el.disabled;
    if (e.key === 'Enter' && !e.shiftKey && e.target.matches('input:not([type=checkbox]):not([type=radio])')) {
      e.preventDefault();
      const fields = [...root.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')].filter(visible);
      const i = fields.indexOf(e.target);
      if (i >= 0 && i < fields.length - 1) { fields[i + 1].focus(); return; }
      if (stepped && step < STEPS.length - 1) next(); else if (canSave) handleSaveClick();
      return;
    }
    // Tab moves through every control in the panel and wraps at its ends; the form moves the focus
    // itself, so it holds where the browser's own Tab skips buttons (Safari's default).
    if (e.key === 'Tab') {
      // The photos' file input is drawn 1px and taken out of the order (tabindex -1): the zone and the
      // Add photos tile open it.
      const all = [...root.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(visible)
        .filter((el) => el.getAttribute('tabindex') !== '-1')
        .filter((el) => !(el.getAttribute('role') === 'radio' && el.getAttribute('aria-checked') !== 'true' && el.parentElement.querySelector('[aria-checked="true"]')));
      if (!all.length) return;
      e.preventDefault();
      const i = all.indexOf(document.activeElement);
      const to = i < 0 ? (e.shiftKey ? all[all.length - 1] : all[0]) : all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length];
      to.focus();
    }
  };

  // A field is one label: its words above, the control and the error inside it, so the whole field
  // is the target a tap lands on (lib/motion.js), as the form's fields always were.
  const label = (id, text, optional = false) => <span id={`${id}-label`} className="lf-label">{text}{optional ? <span className="lf-opt"> (optional)</span> : null}</span>;
  const err = (key, id) => { const m = errorOf(key); return m ? <span className="lf-err" id={`${id}-err`} role="alert">{m}</span> : null; };
  const desc = (key, id) => (errorOf(key) ? `${id}-err` : undefined);

  // One quiet line under an address that has no place behind it, only where the search is on: the
  // realtor left the field (or is editing a stored listing) and the listing will save without a map.
  const noMap = MAPS_ON && req.address && !form.location && !locating && !errorOf('address') && (!!touched.address || !creating);

  // ── The three groups of fields ──
  const stepWhere = (
    <div className="lf-step" data-step-body="1">
      {askProvince && (
        <div className="lf-field">
          <span id="lf-province-label" className="lf-label">Province</span>
          <Chips id="lf-province" options={PROVINCE_OPTIONS.map((p) => [p.value, p.label])} value={province} onChange={(v) => { setProvince(v); leave('province'); }} cols={2} />
          {err('province', 'lf-province')}
        </div>
      )}
      <label className="lf-field" htmlFor="lf-address">
        {label('lf-address', 'Address')}
        {/* An address search where the public key is set, the plain field otherwise
            (components/maps/AddressField.js). Typing clears where the listing was; a pick fills the
            street line at once and where it is when it comes back, unless the realtor typed again
            meanwhile. The province above stays the one that decides the deposits. */}
        <AddressField id="lf-address" value={form.address} placeholder="88 Bay Street" className="lf-input"
          onChange={(text) => { setLocating(false); set({ address: text, location: null }); }}
          onPick={(p) => { setLocating(!!p.pending); if (p.pending) set({ address: p.address, location: null }); else setForm((f) => (f.address === p.from ? { ...f, address: p.address, location: p.location } : f)); }}
          onBlur={() => leave('address')} invalid={!!errorOf('address')} describedBy={desc('address', 'lf-address') || (noMap ? 'lf-address-nomap' : undefined)} trent="listing.address" />
        {err('address', 'lf-address')}
        {noMap ? <span className="lf-hint" id="lf-address-nomap" data-no-map="">{NO_MAP_LINE}</span> : null}
      </label>
      <label className="lf-field" htmlFor="lf-unit">
        {label('lf-unit', 'Unit or suite', true)}
        <input id="lf-unit" data-trent="listing.unit" type="text" inputMode="text" autoComplete="address-line2" enterKeyHint="next" value={form.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="4B" className="lf-input lf-input-short" />
      </label>
    </div>
  );
  const stepBasics = (
    <div className="lf-step" data-step-body="2">
      <label className="lf-field" htmlFor="lf-rent">
        {label('lf-rent', 'Monthly rent')}
        <span className="lf-rent" data-trent="listing.rent">
          <span className="lf-rent-sign" aria-hidden="true">$</span>
          {/* The $ is drawn beside the field, so the number alone is formatted (lib/numberFormat.js). */}
          <NumberInput id="lf-rent" enterKeyHint="next" value={form.monthly_rent} onChange={(v) => set({ monthly_rent: v })} onBlur={() => leave('monthly_rent')} placeholder="2,400" className="lf-input lf-rent-input" aria-invalid={errorOf('monthly_rent') ? 'true' : undefined} aria-describedby={desc('monthly_rent', 'lf-rent')} />
          <span className="lf-rent-per" aria-hidden="true">a month</span>
        </span>
        {err('monthly_rent', 'lf-rent')}
      </label>
      {/* Availability (db/030), under the price: now, or from a date that is today or later. */}
      {feedback ? (
        <div className="lf-field" data-availability={form.availability || 'none'} data-trent="listing.availability">
          <span id="lf-avail-label" className="lf-label">Availability<span className="lf-opt"> (optional)</span></span>
          <Chips id="lf-avail" optional options={[[AVAILABLE_NOW, 'Available immediately'], [AVAILABLE_DATE, 'Available from a date']]} value={form.availability}
            onChange={(v) => { set({ availability: v, ...(v === AVAILABLE_NOW ? { possession_date: '' } : {}) }); if (v !== AVAILABLE_DATE) leave('availability'); }} cols="wide" />
          {form.availability === AVAILABLE_DATE ? (
            <div className="lf-sub" data-trent="listing.availableFrom">
              <input id="lf-avail-date" type="date" aria-label="Available from" autoComplete="off" min={today || undefined} value={form.possession_date} onChange={(e) => set({ possession_date: e.target.value })} onBlur={() => leave('availability')} className="lf-input lf-input-short" aria-invalid={errorOf('availability') ? 'true' : undefined} aria-describedby={desc('availability', 'lf-avail')} />
            </div>
          ) : null}
          {err('availability', 'lf-avail')}
        </div>
      ) : null}
      {extras ? (
        <label className="lf-field" htmlFor="lf-type" data-trent="listing.propertyType">
          {label('lf-type', 'Property type', !creating)}
          <span className="lf-select">
          <select id="lf-type" data-property-type="" value={form.property_type} className="lf-input" aria-invalid={errorOf('property_type') ? 'true' : undefined} aria-describedby={desc('property_type', 'lf-type')}
            onChange={(e) => { const t = e.target.value; set({ property_type: t, ...unitAfterTypeChange(t, form, { legacy: !feedback }), ...(hasDens(t) ? {} : { dens: DENS_DEFAULT }) }); leave('property_type'); }} onBlur={() => leave('property_type')}>
            {/* A type is not cleared once chosen: the empty choice is there only until one is. */}
            {form.property_type ? null : <option value="">Choose a type</option>}
            {PROPERTY_TYPES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
          <span className="lf-select-chev" aria-hidden="true"><Icon name="chevronD" size={16} /></span>
          </span>
          {err('property_type', 'lf-type')}
        </label>
      ) : null}
      {form.property_type === ROOM_TYPE ? (
        <div className="lf-field" data-private-room="">
          <span id="lf-beds-label" className="lf-label">Bedrooms</span>
          <span className="lf-static">{ROOM_BEDROOMS}</span>
        </div>
      ) : form.property_type ? (
        <div className="lf-field" data-trent="listing.bedrooms">
          <span id="lf-beds-label" className="lf-label">Bedrooms</span>
          <Chips id="lf-beds" options={bedroomChoices(form.property_type, { legacy: !feedback }).map((v) => [v, bedroomChipLabel(v)])} value={form.bedrooms} onChange={(v) => { set({ bedrooms: v }); leave('bedrooms'); }} cols="beds" />
          {err('bedrooms', 'lf-beds')}
        </div>
      ) : extras && creating ? (
        <div className="lf-field" data-beds-wait="">
          <span id="lf-beds-label" className="lf-label">Bedrooms</span>
          <span className="lf-help">Choose the property type first.</span>
        </div>
      ) : (
        <div className="lf-field" data-trent="listing.bedrooms">
          <span id="lf-beds-label" className="lf-label">Bedrooms</span>
          <Chips id="lf-beds" options={[...BEDS, ['__more', moreBeds ? 'Fewer' : 'Loft']]} value={BEDS_MORE.some(([v]) => v === form.bedrooms) ? '__more' : form.bedrooms}
            onChange={(v) => { if (v === '__more') { setMoreBeds((m) => !m); return; } set({ bedrooms: v }); leave('bedrooms'); }} cols={6} />
          {moreBeds ? <div className="lf-sub"><Chips id="lf-beds-more" options={BEDS_MORE} value={form.bedrooms} onChange={(v) => { set({ bedrooms: v }); leave('bedrooms'); }} /></div> : null}
          {err('bedrooms', 'lf-beds')}
        </div>
      )}
      {feedback && hasDens(form.property_type) ? (
        <div className="lf-field" data-trent="listing.dens">
          <span id="lf-dens-label" className="lf-label">Dens</span>
          <Chips id="lf-dens" options={DENS_CHOICES.map((n) => [String(n), densChipLabel(n)])} value={String(densCount(form.dens))} onChange={(v) => set({ dens: Number(v) })} cols={4} />
        </div>
      ) : null}
      {form.property_type ? (
        <div className="lf-field" data-trent="listing.bathrooms">
          <span id="lf-baths-label" className="lf-label">Bathrooms</span>
          <Chips id="lf-baths" options={bathroomChoices(form.property_type).map((v) => [v, bathroomChipLabel(v)])} value={form.bathrooms} onChange={(v) => { set({ bathrooms: v }); leave('bathrooms'); }} cols={form.property_type === ROOM_TYPE ? 'wide' : 'beds'} />
          {err('bathrooms', 'lf-baths')}
        </div>
      ) : null}
      {/* Parking, under the bedrooms and bathrooms: yes or no, and with yes a short line of details. */}
      <div className="lf-field" data-trent="listing.parking">
        <span id="lf-parking-label" className="lf-label">Parking</span>
        <Chips id="lf-parking" options={[['yes', 'Yes'], ['no', 'No']]} value={form.parking_included} onChange={(v) => set({ parking_included: v })} cols={2} />
      </div>
      {feedback && parkingIncluded(form.parking_included) ? (
        <label className="lf-field" htmlFor="lf-parking-details" data-trent="listing.parkingDetails">
          {label('lf-parking-details', 'Parking details', true)}
          <input id="lf-parking-details" type="text" inputMode="text" autoComplete="off" enterKeyHint="next" maxLength={PARKING_DETAILS_MAX} value={form.parking_details || ''} onChange={(e) => set({ parking_details: e.target.value.slice(0, PARKING_DETAILS_MAX) })} placeholder="1 underground spot, included" className="lf-input" aria-describedby="lf-parking-details-count" />
          <span className="lf-help" id="lf-parking-details-count" data-parking-count="">{String(form.parking_details || '').length} of {PARKING_DETAILS_MAX} characters</span>
        </label>
      ) : null}
      {feedback ? (
        <>
          <label className="lf-field" htmlFor="lf-sqft" data-trent="listing.squareFeet">
            {label('lf-sqft', 'Square footage', true)}
            <span className="lf-unit">
              <NumberInput id="lf-sqft" enterKeyHint="next" value={form.square_feet} onChange={(v) => set({ square_feet: v })} onBlur={() => leave('square_feet')} placeholder="750" className="lf-input lf-input-short lf-unit-input" aria-invalid={errorOf('square_feet') ? 'true' : undefined} aria-describedby={desc('square_feet', 'lf-sqft')} />
              <span className="lf-unit-word" aria-hidden="true">sq ft</span>
            </span>
            {err('square_feet', 'lf-sqft')}
          </label>
          <label className="lf-field" htmlFor="lf-description" data-trent="listing.description">
            {label('lf-description', 'Short description', true)}
            <textarea id="lf-description" value={form.description || ''} rows={4} maxLength={DESCRIPTION_MAX} onChange={(e) => set({ description: [...e.target.value].slice(0, DESCRIPTION_MAX).join('') })} placeholder="Bright corner unit, five minutes from the subway." className="lf-input lf-textarea" aria-describedby="lf-description-count" />
            <span className="lf-help" id="lf-description-count" data-description-count="" aria-live="polite">{descriptionLength(form.description)} of {DESCRIPTION_MAX} characters</span>
          </label>
        </>
      ) : (
        <div className="lf-field">
          <span id="lf-move-label" className="lf-label">Move in<span className="lf-opt"> (optional)</span></span>
          <Chips id="lf-move" optional options={[...choices.map((c) => [c.value, c.label]), ['__other', 'Other']]} value={otherDate ? '__other' : form.possession_date}
            onChange={(v) => { if (v === '__other') { setOtherDate(true); return; } setOtherDate(false); set({ possession_date: v || '' }); }} cols={4} />
          {otherDate ? (
            <div className="lf-sub">
              <input id="lf-move-date" type="date" aria-label="Move in date" autoComplete="off" value={form.possession_date} onChange={(e) => set({ possession_date: e.target.value })} className="lf-input lf-input-short" />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
  // The photos (db/028), the first section, on a new listing and an edit: nothing is drawn where they
  // are not available, and the empty section takes no room. On a new listing the grid also answers
  // whether the type and the bathrooms are (the same file adds them), and tells the form when its
  // photos start to upload after the save.
  const photosSec = (
    <div className="lf-sec lf-sec-photos" data-sec="photos" data-photos-field="" data-trent="listing.photos">
      <PhotoGrid ref={photosRef} listingId={afterCreate ? afterCreate.id : (!creating && initial && initial.id) || null} available={creating ? null : extras} onAvailable={creating ? onPhotosAvailable : null} onSkip={skipPhotos} onUploadStart={() => setSending(true)} onCover={setCover} />
    </div>
  );
  const stepLandlord = (
    <div className="lf-step" data-step-body="3">
      <label className="lf-field" htmlFor="lf-landlord-name">
        {label('lf-landlord-name', 'Landlord’s name')}
        <input id="lf-landlord-name" type="text" inputMode="text" autoComplete="off" autoCapitalize="words" enterKeyHint="next" value={form.landlord_name} onChange={(e) => set({ landlord_name: e.target.value })} onBlur={() => leave('landlord_name')} placeholder="Pat Owner" className="lf-input" aria-invalid={errorOf('landlord_name') ? 'true' : undefined} aria-describedby={desc('landlord_name', 'lf-landlord-name')} />
        {err('landlord_name', 'lf-landlord-name')}
      </label>
      <label className="lf-field" htmlFor="lf-landlord-email">
        {label('lf-landlord-email', 'Landlord’s email')}
        <input id="lf-landlord-email" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" value={form.landlord_email} onChange={(e) => set({ landlord_email: e.target.value })} onBlur={() => leave('landlord_email')} placeholder="owner@email.com" className="lf-input" aria-invalid={errorOf('landlord_email') ? 'true' : undefined} aria-describedby={desc('landlord_email', 'lf-landlord-email')} />
        {err('landlord_email', 'lf-landlord-email')}
      </label>
    </div>
  );
  // A plain function, not a component: the row keeps its node (and its focus) as the form changes.
  const check = (k, text) => (
    <label className="lf-check" key={k} data-trent={TRENT_CHECKS[k]}>
      <input type="checkbox" checked={!!form[k]} onChange={(e) => set({ [k]: e.target.checked })} />
      {text}
    </label>
  );
  // Everything optional, behind one link, with its defaults set.
  const details = (
    <div className="lf-details">
      <button type="button" className="lf-more" onClick={() => setDetailsOpen((o) => !o)} aria-expanded={detailsOpen} aria-controls="listing-more-details" data-add-details="" data-trent="listing.addDetails">
        <span>{detailsOpen ? 'Hide details' : 'Add details'}</span>
        <span className={`m-chev ${detailsOpen ? 'open' : ''}`} aria-hidden="true" style={{ display: 'inline-flex' }}><Icon name="chevronD" size={16} /></span>
      </button>
      {!detailsOpen ? <p className="lf-hint">Pets, smoking and board details. The defaults are set.</p> : null}
      {detailsOpen && (
        <div id="listing-more-details" className="lf-more-body">
          <div className="lf-group">The unit</div>
          <div className="lf-field" data-trent="listing.pets">
            <span id="lf-pets-label" className="lf-label">Pets</span>
            <Chips id="lf-pets" options={PETS_CHOICES} value={petsChoice(form.allows_pets)} onChange={(v) => { set({ allows_pets: v }); leave('allows_pets'); }} cols="wide" />
            {err('allows_pets', 'lf-pets')}
          </div>
          {extras && petsChoice(form.allows_pets) === PETS_RESTRICTED ? (
            <label className="lf-field" htmlFor="lf-pets-note">
              {label('lf-pets-note', 'Restrictions', true)}
              <input id="lf-pets-note" type="text" inputMode="text" autoComplete="off" enterKeyHint="next" maxLength={PETS_NOTE_MAX} value={form.pets_note || ''} onChange={(e) => set({ pets_note: e.target.value.slice(0, PETS_NOTE_MAX) })} placeholder="Building rules, size limits" className="lf-input" aria-describedby="lf-pets-note-count" />
              <span className="lf-help" id="lf-pets-note-count">{String(form.pets_note || '').length} of {PETS_NOTE_MAX} characters</span>
            </label>
          ) : null}
          <div className="lf-field"><span id="lf-smoking-label" className="lf-label">Smoking</span><Chips id="lf-smoking" options={[['no', 'Not allowed'], ['outdoor', 'Outdoor only'], ['yes', 'Allowed']]} value={form.allows_smoking} onChange={(v) => set({ allows_smoking: v })} cols={3} /></div>
          <label className="lf-field" htmlFor="lf-landlord-phone">
            {label('lf-landlord-phone', 'Landlord’s phone', true)}
            <input id="lf-landlord-phone" type="tel" inputMode="tel" autoComplete="off" enterKeyHint="next" value={form.landlord_phone} onChange={(e) => set({ landlord_phone: e.target.value })} placeholder="(416) 555-0199" className="lf-input" />
          </label>

          {/* BOARD DETAILS (lib/boardDetails.js): one 44px toggle row, collapsed on every open. What the
              board's forms ask for, typed once here and read by Form data once a tenant is accepted.
              Nothing here is required, a criterion, or read by Fit. The date the unit is available
              (possession_date) is asked with the basics, and no deposit is asked for at all. */}
          <button type="button" onClick={() => setBoardOpen((o) => !o)} aria-expanded={boardOpen} aria-controls="listing-board-details" className="lf-board-toggle">
            <span className="lf-group lf-group-inline">Board details (optional)</span>
            <span className={`m-chev ${boardOpen ? 'open' : ''}`} aria-hidden="true" style={{ flexShrink: 0, display: 'inline-flex' }}><Icon name="chevronD" size={16} /></span>
          </button>
          {boardOpen && (
            <div id="listing-board-details" data-board-details="">
              <p className="lf-help" style={{ marginTop: 0 }}>What the board’s forms ask for, typed once. Form data lays it out to copy once a tenant is accepted.</p>
              {[
                ['mls_number', 'MLS number', 'C1234567', 'text'],
                ['listing_brokerage_name', 'Listing brokerage', 'Royal LePage Signature Realty', 'text'],
                ['listing_brokerage_address', 'Brokerage address', '8 Sample Ave, Toronto', 'text'],
                ['listing_brokerage_phone', 'Brokerage phone', '(416) 555 0100', 'tel'],
                ['coop_brokerage_name', 'Cooperating brokerage', 'Their brokerage', 'text'],
                ['coop_commission', 'Commission to the cooperating brokerage', 'Half a month’s rent plus HST', 'text'],
              ].map(([k, text, ph, type]) => (
                <label className="lf-field" key={k} htmlFor={`lf-${k}`}>
                  {label(`lf-${k}`, text)}
                  <input id={`lf-${k}`} type={type} inputMode={type === 'tel' ? 'tel' : 'text'} autoComplete="off" enterKeyHint="next" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} placeholder={ph} className="lf-input" />
                </label>
              ))}
              {[['lease_term_months', 'Lease term (months)', '12'], ['parking_spaces', 'Parking spaces', '1']].map(([k, text, ph]) => (
                <label className="lf-field" key={k} htmlFor={`lf-${k}`}>
                  {label(`lf-${k}`, text)}
                  <NumberInput id={`lf-${k}`} enterKeyHint="next" value={form[k]} onChange={(v) => set({ [k]: v })} placeholder={ph} className="lf-input lf-input-short" />
                </label>
              ))}
              <label className="lf-field" htmlFor="lf-locker">
                {label('lf-locker', 'Locker')}
                <input id="lf-locker" type="text" inputMode="text" autoComplete="off" enterKeyHint="next" value={form.locker} onChange={(e) => set({ locker: e.target.value })} placeholder="B12" className="lf-input lf-input-short" />
              </label>
              <label className="lf-field" htmlFor="lf-furnished">
                {label('lf-furnished', 'Furnished')}
                <select id="lf-furnished" value={form.furnished} onChange={(e) => set({ furnished: e.target.value })} className="lf-input">
                  <option value="">Not entered</option><option value="yes">Yes</option><option value="no">No</option>
                </select>
              </label>
              {/* Three states each: an untouched utility stays not set and reads Not entered on the listing page and in Form data. */}
              <div className="lf-group">Utilities</div>
              {[['utilities_heat', 'Heat'], ['utilities_hydro', 'Hydro'], ['utilities_water', 'Water']].map(([k, text]) => (
                <label className="lf-field" key={k} htmlFor={`lf-${k}`}>
                  {label(`lf-${k}`, text)}
                  <select id={`lf-${k}`} value={form[k]} onChange={(e) => set({ [k]: e.target.value })} className="lf-input">
                    <option value="">Not entered</option><option value="yes">Included</option><option value="no">Not included</option>
                  </select>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // What is set, in one quiet line while Advanced settings is closed.
  const advancedSummary = [
    capSummary(form.pref_rent_to_income_max_pct),
    form.pref_requires_landlord_reference ? 'Landlord reference' : null,
    form.pref_requires_employer_verification ? 'Employer verification' : null,
    form.pref_ask_credit_report ? 'Credit report asked' : null,
    form.pref_guarantor_accepted ? 'Guarantor accepted' : null,
  ].filter(Boolean);
  // Advanced settings, the last thing on the form: the settings the score and the application read.
  const advanced = (
    <div className="lf-details lf-advanced" data-advanced="">
      <button type="button" className="lf-more" onClick={() => setAdvancedOpen((o) => !o)} aria-expanded={advancedOpen} aria-controls="listing-advanced" data-advanced-toggle="" data-trent="listing.advanced">
        <span>Advanced settings</span>
        <span className={`m-chev ${advancedOpen ? 'open' : ''}`} aria-hidden="true" style={{ display: 'inline-flex' }}><Icon name="chevronD" size={16} /></span>
      </button>
      {!advancedOpen ? <p className="lf-hint" data-advanced-summary="">{advancedSummary.join(', ')}</p> : null}
      {advancedOpen && (
        <div id="listing-advanced" className="lf-more-body lf-advanced-body">
          {/* OHRC notice · preserved word-for-word */}
          <div className="lf-notice">
            <strong>Why some fields aren't here:</strong> Ontario's Human Rights Code prohibits screening tenants on gender, age, family status, race, religion, disability, or receipt of public assistance. The fields below are legally screenable criteria. Stating discriminatory preferences in writing can trigger HRTO complaints, for both you and your landlord{' '}client.
          </div>

          {/* Rent to income, the one affordability rule: 25 to 50 in steps of 5, 40 on a new listing. The rent share cap is the one affordability rule. No income floor
              exists anywhere in the product (docs/fit-v2.md). */}
          <div className="lf-field" data-trent="listing.rentToIncome">
            <span id="lf-cap-label" className="lf-label">Rent to income</span>
            <Chips id="lf-cap" options={RENT_SHARE_CAP_CHOICES.map((n) => [String(n), `${n}%`])} value={String(form.pref_rent_to_income_max_pct)} onChange={(v) => set({ pref_rent_to_income_max_pct: Number(v) })} cols={6} />
            <span className="lf-help" data-cap-help="">{capHelper(form.pref_rent_to_income_max_pct)}</span>
          </div>
          {/* 20px between the rows: each 24px row then reaches a 44px hit area (lib/motion.js planHitAreas). */}
          <div className="lf-checks">
            {check('pref_requires_landlord_reference', 'Require previous landlord reference')}
            {check('pref_requires_employer_verification', 'Require employer verification')}
            {/* The credit report switch: the tenant's upload step shows the credit row first. It is
                never required and never a criterion (lib/creditShared.js). */}
            {check('pref_ask_credit_report', CREDIT_ASK_LABEL)}
            {/* A guarantor: a listing level setting, the same for every applicant (OHRC). */}
            {check('pref_guarantor_accepted', 'Guarantor accepted')}
          </div>

          <label className="lf-field" htmlFor="lf-notes">
            {label('lf-notes', 'Additional notes', true)}
            <textarea id="lf-notes" value={form.pref_notes} onChange={(e) => set({ pref_notes: e.target.value })} rows={3} placeholder="e.g. Quiet building, no home business, long term tenant preferred." className="lf-input lf-textarea" />
            <span className="lf-help lf-warn">Reminder: do NOT include preferences about gender, age, family status, race, religion, disability, or income source. These can trigger HRTO complaints.</span>
          </label>

        </div>
      )}
    </div>
  );

  const title = creating ? 'New listing' : 'Listing setup';
  // The listing is saved and its photos are what is left: uploading, or one failed (afterCreate).
  const photosOnly = !!afterCreate || sending;
  const onLast = !stepped || step === STEPS.length - 1;
  const primary = (
    <button type="button" onClick={onLast ? handleSaveClick : next} disabled={onLast ? !canSave : !stepValid[step]} className="lf-btn lf-btn-red" data-lf-primary="" data-trent={onLast ? 'listing.save' : 'listing.continue'}>
      {onLast ? <Pending busy={saving} label={creating ? 'Creating your listing' : 'Saving your changes'}>{creating ? 'Create listing' : 'Save changes'}</Pending> : 'Continue'}
    </button>
  );
  // ── Trent (components/trent, lib/trent/registry.js): what is on this form now. Each field is
  // registered with its label, its type, its choices, its value and a setter that does exactly
  // what the control's own change does, so Trent never writes to the page itself; each element
  // carries the matching data-trent attribute. Only what is on screen is registered: on a phone
  // the step on view, and the folds that are open. Two fields have no setter and are never filled
  // for the realtor: the photos, and the address, where only a suggestion the realtor taps stores
  // where the listing is. Create listing and Save changes are confirm actions: Trent points at the
  // button and the realtor taps it. The landlord client's details, the notes and the board details
  // are not registered.
  const shows = (n) => !stepped || step === n;
  const pairs = (list) => list.map(([value, text]) => ({ value: String(value), label: String(text) }));
  const trentFields = [];
  if (shows(0)) {
    if (extras) trentFields.push({ id: 'listing.photos', label: 'Photos', type: 'photos', value: null });
    trentFields.push({ id: 'listing.address', label: 'Address', type: 'address', value: form.address, required: true });
    trentFields.push({ id: 'listing.unit', label: 'Unit or suite', type: 'text', max: 40, value: form.unit, set: (v) => set({ unit: v }) });
  }
  if (shows(1)) {
    trentFields.push({ id: 'listing.rent', label: 'Monthly rent in dollars', type: 'number', value: form.monthly_rent, required: true, set: (v) => { set({ monthly_rent: String(v).replace(/[^\d]/g, '') }); leave('monthly_rent'); } });
    if (feedback) {
      trentFields.push({ id: 'listing.availability', label: 'Availability', type: 'choice', options: pairs([[AVAILABLE_NOW, 'Available immediately'], [AVAILABLE_DATE, 'Available from a date']]), value: form.availability, set: (v) => { set({ availability: v, ...(v === AVAILABLE_NOW ? { possession_date: '' } : {}) }); if (v !== AVAILABLE_DATE) leave('availability'); } });
      if (form.availability === AVAILABLE_DATE) trentFields.push({ id: 'listing.availableFrom', label: 'Available from', type: 'date', value: form.possession_date, set: (v) => { set({ possession_date: v }); leave('availability'); } });
    }
    if (extras) trentFields.push({ id: 'listing.propertyType', label: 'Property type', type: 'choice', options: pairs(PROPERTY_TYPES), value: form.property_type, required: creating, set: (v) => { set({ property_type: v, ...unitAfterTypeChange(v, form, { legacy: !feedback }), ...(hasDens(v) ? {} : { dens: DENS_DEFAULT }) }); leave('property_type'); } });
    const bedOptions = form.property_type === ROOM_TYPE ? null : form.property_type ? bedroomChoices(form.property_type, { legacy: !feedback }).map((v) => [v, bedroomChipLabel(v)]) : extras && creating ? null : [...BEDS, ...(moreBeds ? BEDS_MORE : [])];
    if (bedOptions) trentFields.push({ id: 'listing.bedrooms', label: 'Bedrooms', type: 'choice', options: pairs(bedOptions), value: form.bedrooms, required: true, set: (v) => { set({ bedrooms: v }); leave('bedrooms'); } });
    if (feedback && hasDens(form.property_type)) trentFields.push({ id: 'listing.dens', label: 'Dens', type: 'choice', options: pairs(DENS_CHOICES.map((n) => [String(n), densChipLabel(n)])), value: String(densCount(form.dens)), set: (v) => set({ dens: Number(v) }) });
    if (form.property_type) trentFields.push({ id: 'listing.bathrooms', label: 'Bathrooms', type: 'choice', options: pairs(bathroomChoices(form.property_type).map((v) => [v, bathroomChipLabel(v)])), value: form.bathrooms, required: true, set: (v) => { set({ bathrooms: v }); leave('bathrooms'); } });
    trentFields.push({ id: 'listing.parking', label: 'Parking', type: 'choice', options: pairs([['yes', 'Yes'], ['no', 'No']]), value: form.parking_included, set: (v) => set({ parking_included: v }) });
    if (feedback && parkingIncluded(form.parking_included)) trentFields.push({ id: 'listing.parkingDetails', label: 'Parking details', type: 'text', max: PARKING_DETAILS_MAX, value: form.parking_details || '', set: (v) => set({ parking_details: String(v).slice(0, PARKING_DETAILS_MAX) }) });
    if (feedback) {
      trentFields.push({ id: 'listing.squareFeet', label: 'Square footage', type: 'number', value: form.square_feet, set: (v) => { set({ square_feet: String(v).replace(/[^\d]/g, '') }); leave('square_feet'); } });
      trentFields.push({ id: 'listing.description', label: 'Short description', type: 'text', max: DESCRIPTION_MAX, value: form.description || '', set: (v) => set({ description: [...String(v)].slice(0, DESCRIPTION_MAX).join('') }) });
    }
  }
  const trentActions = [];
  if (shows(2)) {
    if (detailsOpen) trentFields.push({ id: 'listing.pets', label: 'Pets', type: 'choice', options: pairs(PETS_CHOICES), value: petsChoice(form.allows_pets), required: true, set: (v) => { set({ allows_pets: v }); leave('allows_pets'); } });
    trentActions.push({ id: 'listing.addDetails', label: detailsOpen ? 'Hide details' : 'Add details: pets, smoking and board details', confirm: false, run: () => setDetailsOpen((o) => !o) });
    if (advancedOpen) {
      trentFields.push({ id: 'listing.rentToIncome', label: 'Rent to income, the most of an income the rent may take, in percent', type: 'choice', options: pairs(RENT_SHARE_CAP_CHOICES.map((n) => [String(n), `${n}%`])), value: String(form.pref_rent_to_income_max_pct), set: (v) => set({ pref_rent_to_income_max_pct: Number(v) }) });
      for (const [k, text] of [['pref_requires_landlord_reference', 'Require previous landlord reference'], ['pref_requires_employer_verification', 'Require employer verification'], ['pref_ask_credit_report', CREDIT_ASK_LABEL], ['pref_guarantor_accepted', 'Guarantor accepted']]) {
        trentFields.push({ id: TRENT_CHECKS[k], label: text, type: 'boolean', value: !!form[k], set: (v) => set({ [k]: v === true }) });
      }
    }
    trentActions.push({ id: 'listing.advanced', label: advancedOpen ? 'Close Advanced settings' : 'Open Advanced settings', confirm: false, run: () => setAdvancedOpen((o) => !o) });
  }
  if (stepped && step > 0) trentActions.push({ id: 'listing.back', label: 'Back', confirm: false, run: back });
  if (onLast) trentActions.push({ id: 'listing.save', label: creating ? 'Create listing' : 'Save changes', confirm: true, disabled: !canSave });
  else trentActions.push({ id: 'listing.continue', label: 'Continue to the next step', confirm: false, disabled: !stepValid[step], run: next });
  useTrentScreen(open && !done && !photosOnly && !confirming, {
    route: typeof window === 'undefined' ? '' : window.location.pathname,
    title,
    step: stepped ? `Step ${step + 1} of ${STEPS.length}: ${STEPS[step].title}` : '',
    fields: trentFields,
    actions: trentActions,
  });
  const body = done ? <DoneScreen done={done} onClose={onCancel} /> : (
    <div className={`lf${stepped ? ' lf-stepped' : ''}`} ref={rootRef} onKeyDown={onKeyDown} data-step-now={photosOnly ? 1 : step + 1} data-listing-form="" data-after-create={afterCreate ? '' : undefined} data-photos-only={photosOnly ? '' : undefined}>
      <div className="lf-top" data-sheet-drag={inline ? undefined : ''}>
        {/* The steps are done once the listing is saved: no progress line or step over its photos. */}
        {stepped && !photosOnly ? <div className="lf-progress" role="progressbar" aria-label="Steps" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}><span style={{ transform: `scaleX(${(step + 1) / STEPS.length})` }} /></div> : null}
        <div className="lf-title-row">
          <h3 className="lf-title">{title}</h3>
          {stepped && !photosOnly ? <span className="lf-stepof">Step {step + 1} of {STEPS.length}</span> : null}
        </div>
        {/* Step 1's title is not up here: it sits under the photos, over the address (data-sec 1). */}
        {stepped && !photosOnly && step > 0 ? <div className="lf-step-title" aria-live="polite">{STEPS[step].title}</div> : null}
        {restored ? <p className="lf-restored" data-draft-restored=""><span>Your draft is back.</span><button type="button" className="lf-link" onClick={startOver}>Start over</button></p> : null}
      </div>
      <div className="lf-cols">
        <div className="lf-col">
          <div className="lf-scroll">
            {photosSec}
            {/* On a phone's steps this is step 1's title, under the photos: photos, Where is it?, the address. */}
            <div className="lf-sec" data-sec="1"><div className={`lf-sec-h${stepped ? ' lf-sec-h-step' : ''}`} data-step-heading={stepped ? '' : undefined}>Where is it?</div>{stepWhere}</div>
            <div className="lf-sec" data-sec="2"><div className="lf-sec-h">Rent and basics</div>{stepBasics}</div>
            <div className="lf-sec" data-sec="3"><div className="lf-sec-h">Your landlord client</div>{stepLandlord}{details}{advanced}</div>
            <div className="lf-preview-under"><ListingPreview form={form} realtor={realtor} feedback={feedback} cover={cover} /></div>
          </div>
          <div className="lf-foot" data-trent-dock="">
            {afterCreate ? (
              <p className="lf-after" role="status" data-after-create-note="">The listing is saved. Some photos did not upload: press Retry on each, or Continue to go on without them.</p>
            ) : stepped && step > 0 && !sending ? (
              <button type="button" onClick={back} className="lf-btn lf-btn-line lf-back" data-lf-back="" data-trent="listing.back"><span style={{ transform: 'rotate(180deg)', display: 'inline-flex' }}><Icon name="arrow" size={16} /></span> Back</button>
            ) : (
              <button type="button" onClick={onCancel} className="lf-btn lf-btn-line">Cancel</button>
            )}
            {afterCreate ? <button type="button" onClick={afterCreate.onContinue} className="lf-btn lf-btn-red" data-after-create-continue="">Continue</button> : primary}
          </div>
        </div>
        <aside className="lf-aside"><ListingPreview form={form} realtor={realtor} feedback={feedback} cover={cover} /></aside>
      </div>
    </div>
  );
  // The edit warning: one more check before the rent changes under live applicants.
  const confirmSheet = (
    <Sheet open={confirming} onClose={() => { if (!saving) setConfirming(false); }} role="alertdialog" busy={saving} maxWidth={440} panelClassName="rl-modal" label="Save these changes?">
      <div style={{ padding: '4px clamp(20px, 4vw, 28px) clamp(20px, 4vw, 28px)' }}>
        <h3 style={{ fontSize: 'clamp(18px, 4vw, 22px)', fontWeight: 800, color: C.ink, letterSpacing: '-0.01em', lineHeight: 1.2, marginBottom: 6 }}>Save these changes?</h3>
        <p style={{ fontSize: 14, color: C.inkSoft, lineHeight: 1.5, marginBottom: 16, textWrap: 'balance' }}>{RENT_WARNING}</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setConfirming(false)} disabled={saving} className="lf-btn lf-btn-line">Cancel</button>
          <button type="button" onClick={() => { if (allValid && !saving) save(); }} disabled={saving} className="lf-btn lf-btn-red"><Pending busy={saving} label="Saving your changes" tone="red">Save changes</Pending></button>
        </div>
      </div>
    </Sheet>
  );
  const styles = <style jsx global>{LF_CSS}</style>;
  if (inline) {
    return (
      <div style={{ display: 'block' }}>
        <div className="rl-modal lf-inline" style={{ background: C.card, width: '100%', border: `1px solid ${C.rule}` }}>{body}</div>
        {confirmSheet}{styles}
      </div>
    );
  }
  return (
    <>
      <Sheet open={open} onClose={onCancel} label={done ? 'Apply link' : title} busy={saving} maxWidth={done ? 560 : 1120} tall={!done} flush={!done} padSafe={!!done} desktop="side"
        panelClassName={`rl-modal lf-panel${done ? ' lf-panel-done' : ''}`}>
        {body}
      </Sheet>
      {confirmSheet}{styles}
    </>
  );
}

// Global: the sheet renders on the body (components/Sheet.js). Every class is lf-, this form's own.
// Tagged with css.global (styled-jsx/css), which gives the style its own name at build time; a plain
// string has none, and two of them on one page took the same blank name (tests/styleNames.test.mjs).
const LF_CSS = css.global`
  .lf { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .lf-top { flex: none; padding: 0 clamp(20px, 4vw, 28px) var(--s-3); border-bottom: 1px solid ${C.rule}; }
  .lf-progress { height: 3px; border-radius: 2px; background: ${C.rule}; overflow: hidden; margin: 0 0 var(--s-3); }
  .lf-progress span { display: block; height: 100%; background: ${C.ink}; transform-origin: 0 50%; }
  @media (prefers-reduced-motion: no-preference) { .lf-progress span { transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1); } }
  .lf-title-row { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-3); }
  .lf-title { font-family: var(--f-display); font-size: var(--t-d2); font-weight: 600; letter-spacing: -0.015em; line-height: var(--lh-display); color: ${C.ink}; margin: 0; }
  .lf-stepof { font-size: var(--t-body-2); color: ${C.inkMute}; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .lf-step-title { font-size: var(--t-body); font-weight: 700; color: ${C.ink}; margin-top: var(--s-1); }
  .lf-restored { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2) var(--s-3); font-size: var(--t-body-2); color: ${C.inkSoft}; margin: var(--s-2) 0 0; }
  /* Start over: the dashboard's outlined button (components/dashboard/DashShell.js .ds-btn-line). */
  .lf-link { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 var(--gap-card); border-radius: var(--btn-radius); background: ${C.card}; border: 1px solid ${C.ruleDark}; font: inherit; font-weight: 700; line-height: 1.2; color: ${C.ink}; white-space: nowrap; cursor: pointer; }
  .lf-cols { flex: 1 1 auto; min-height: 0; display: flex; }
  .lf-col { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
  .lf-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: none; -webkit-overflow-scrolling: touch; padding: var(--s-4) clamp(20px, 4vw, 28px) var(--s-5); }
  .lf-aside { display: none; }
  .lf-sec + .lf-sec { margin-top: var(--s-6); }
  /* The photos, the first section: empty where they are not available, and then it takes no room. */
  .lf-sec-photos:empty { display: none; }
  .lf-sec-photos:empty + .lf-sec { margin-top: 0; }
  .lf .lf-sec-photos .pg { margin-bottom: 0; }
  .lf-sec-h { font-size: var(--t-eyebrow); font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: ${C.inkMute}; margin-bottom: var(--s-3); }
  .lf-field { display: flex; flex-direction: column; gap: var(--s-2); margin-bottom: var(--s-4); }
  .lf-label { display: block; font-size: var(--t-body-2); font-weight: 700; color: ${C.ink}; line-height: 1.3; }
  .lf-opt { font-weight: 500; color: ${C.inkMute}; }
  .lf-input { width: 100%; min-height: 48px; padding: 0 14px; font-size: var(--t-body); font-family: inherit; color: ${C.ink}; background: ${C.card}; border: 1px solid ${C.ruleDark}; border-radius: var(--card-radius); box-sizing: border-box; }
  .lf-input:focus { outline: none; border-color: ${C.ink}; box-shadow: 0 0 0 1px ${C.ink}; }
  .lf-input[aria-invalid='true'] { border-color: ${C.danger}; }
  .lf-input-short { max-width: 240px; }
  .lf-textarea { min-height: 96px; padding: 12px 14px; resize: vertical; line-height: var(--lh-body); }
  select.lf-input { appearance: auto; }
  .lf-rent { position: relative; display: flex; align-items: center; }
  .lf-rent-sign { position: absolute; left: 16px; font-size: 28px; font-weight: 700; color: ${C.ink}; pointer-events: none; }
  .lf-rent-per { position: absolute; right: 16px; font-size: var(--t-body-2); color: ${C.inkMute}; pointer-events: none; }
  .lf-rent-input { min-height: 64px; padding-left: 40px; padding-right: 88px; font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
  .lf-unit { position: relative; display: flex; align-items: center; max-width: 240px; }
  .lf-unit-input { padding-right: 56px; font-variant-numeric: tabular-nums; }
  .lf-unit-word { position: absolute; right: 14px; font-size: var(--t-body-2); color: ${C.inkMute}; pointer-events: none; }
  .lf-pabout { margin: var(--s-3) 0 0; font-size: var(--t-body-2); color: ${C.inkSoft}; line-height: var(--lh-body); white-space: pre-line; overflow-wrap: anywhere; text-wrap: pretty; }
  .lf-err { display: block; font-size: var(--t-body-2); color: ${C.danger}; line-height: 1.4; margin: 0; }
  .lf-help { display: block; font-size: 13px; color: ${C.inkMute}; line-height: 1.5; text-wrap: balance; }
  .lf-help-err { color: ${C.danger}; }
  .lf-warn { color: ${C.danger}; }
  .lf-chips { display: grid; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); gap: var(--s-2); }
  .lf-chips-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lf-chips-3 { grid-template-columns: minmax(0, 1fr); }
  @media (min-width: 400px) { .lf-chips-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  .lf-chips-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .lf-chips-6 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  @media (min-width: 400px) { .lf-chips-6 { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
  .lf-chip { min-height: 44px; padding: 0 var(--s-2); border-radius: var(--btn-radius); border: 1px solid ${C.ruleDark}; background: ${C.card}; color: ${C.ink}; font-family: inherit; font-size: var(--t-body-2); font-weight: 600; cursor: pointer; white-space: nowrap; }
  .lf-chip[aria-checked='true'] { border-color: ${C.ink}; box-shadow: inset 0 0 0 1px ${C.ink}; background: ${C.paperDeep}; font-weight: 800; }
  .lf-chip:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
  .lf-chips-beds { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  @media (min-width: 400px) { .lf-chips-beds { grid-template-columns: repeat(auto-fit, minmax(64px, 1fr)); } }
  .lf-chips-wide { grid-template-columns: minmax(0, 1fr); }
  @media (min-width: 480px) { .lf-chips-wide { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .lf-select { position: relative; display: block; }
  .lf-select select.lf-input { appearance: none; -webkit-appearance: none; padding-right: 40px; cursor: pointer; }
  .lf-select-chev { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); display: inline-flex; color: ${C.inkSoft}; pointer-events: none; }
  .lf-static { display: flex; align-items: center; min-height: 44px; font-size: var(--t-body); font-weight: 600; color: ${C.ink}; }
  .lf-advanced { margin-top: 0; }
  .lf-advanced-body > .lf-notice:first-child { margin-top: 0; margin-bottom: var(--s-4); }
  .lf-after { flex: 1 1 100%; margin: 0; font-size: var(--t-body-2); color: ${C.inkSoft}; line-height: 1.5; text-wrap: balance; }
  .lf[data-photos-only] .lf-sec:not([data-sec='photos']), .lf[data-photos-only] .lf-preview-under, .lf[data-photos-only] .lf-aside { display: none; }
  .lf[data-after-create] .lf-foot { flex-wrap: wrap; }
  .lf-sub { margin-top: var(--s-2); }
  .lf-details { margin-top: var(--s-2); }
  .lf-more { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 48px; padding: 0; background: transparent; border: none; border-top: 1px solid ${C.rule}; font: inherit; font-size: var(--t-body); font-weight: 700; color: ${C.ink}; cursor: pointer; text-align: left; }
  .lf-hint { font-size: var(--t-body-2); color: ${C.inkMute}; line-height: var(--lh-body); margin: 0; text-wrap: balance; }
  .lf-more-body { padding-top: var(--s-3); }
  .lf-group { font-size: var(--t-eyebrow); font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: ${C.inkMute}; margin: var(--s-5) 0 var(--s-3); }
  .lf-more-body > .lf-group:first-child { margin-top: 0; }
  .lf-group-inline { margin: 0; }
  .lf-notice { margin: var(--s-5) 0 0; padding: 12px 14px; background: ${C.paperDeep}; border-radius: ${R.ctrl}px; border-left: 4px solid ${C.inkSoft}; font-size: 13px; color: ${C.inkSoft}; line-height: 1.55; }
  .lf-checks { display: grid; row-gap: 20px; margin-bottom: var(--s-4); }
  .lf-check { display: flex; align-items: center; gap: 10px; font-size: var(--t-body-2); color: ${C.ink}; cursor: pointer; }
  .lf-check input { width: 18px; height: 18px; margin: 0; accent-color: ${C.ink}; }
  .lf-board-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; margin-top: var(--s-2); padding: 0; background: transparent; border: none; border-top: 1px solid ${C.rule}; cursor: pointer; font: inherit; color: ${C.ink}; text-align: left; }
  .lf-foot { flex: none; display: flex; gap: var(--s-2); justify-content: flex-end; padding: var(--s-3) clamp(20px, 4vw, 28px) calc(var(--s-3) + env(safe-area-inset-bottom, 0px)); border-top: 1px solid ${C.rule}; background: ${C.paper}; }
  .lf-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--s-2); min-height: 48px; padding: 0 var(--gap-card); border-radius: var(--btn-radius); font-family: inherit; font-size: var(--t-body); font-weight: 700; cursor: pointer; white-space: nowrap; }
  .lf-btn-red { background: ${C.redFill}; color: ${C.onRed}; border: 1px solid ${C.redFill}; }
  .lf-btn-red:disabled { background: ${C.sand}; border-color: ${C.sand}; color: ${C.paper}; cursor: not-allowed; }
  .lf-btn-line { background: ${C.card}; color: ${C.ink}; border: 1px solid ${C.ruleDark}; }
  .lf-btn-quiet { background: transparent; color: ${C.ink}; border: 1px solid transparent; }
  .lf-btn-big { width: 100%; min-height: 56px; font-size: 18px; }
  .lf-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.paper}, 0 0 0 4px ${C.ink}; }
  .lf-foot .lf-btn { flex: 1 1 0; }
  .lf-eyebrow { font-size: var(--t-eyebrow); font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: ${C.inkMute}; margin-bottom: var(--s-2); }
  .lf-preview-under { margin-top: var(--s-6); }
  .lf-pcard { background: ${C.card}; border: 1px solid ${C.rule}; border-radius: var(--card-radius); padding: var(--s-5); }
  /* The cover leads the card, edge to edge at its top, three by two, as on the apply page. */
  .lf-pcard-led { padding-top: 0; overflow: hidden; }
  .lf-pcover { margin: 0 calc(-1 * var(--s-5)) var(--s-4); aspect-ratio: 3 / 2; background: ${C.paperDeep}; }
  .lf-pcover img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .lf-pcard-k { font-size: var(--t-body-2); color: ${C.inkMute}; }
  .lf-pcard-h { font-family: var(--f-display); font-size: var(--t-d2); font-weight: 600; line-height: var(--lh-display); color: ${C.ink}; margin-top: var(--s-1); overflow-wrap: anywhere; text-wrap: balance; }
  .lf-pcard-empty { color: ${C.ghost}; }
  .lf-pfacts { list-style: none; margin: var(--s-3) 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s-1) var(--s-4); font-size: var(--t-body-2); color: ${C.ink}; line-height: var(--lh-body); }
  .lf-pfacts li { white-space: nowrap; }
  .lf-pcard-by { font-size: var(--t-body-2); color: ${C.inkSoft}; margin-top: var(--s-4); padding-top: var(--s-3); border-top: 1px solid ${C.rule}; text-wrap: balance; }
  /* A phone, a new listing: one step at a time, Continue lifted above the keyboard. */
  @media (max-width: 1023.98px) {
    .lf-stepped[data-step-now='1'] .lf-sec:not([data-sec='1']):not([data-sec='photos']),
    .lf-stepped[data-step-now='2'] .lf-sec:not([data-sec='2']),
    .lf-stepped[data-step-now='3'] .lf-sec:not([data-sec='3']) { display: none; }
    .lf-stepped .lf-sec-h:not(.lf-sec-h-step) { display: none; }
    /* Step 1's title, in the form under the photos, as the step titles read in the top bar. */
    .lf-stepped .lf-sec-h-step { font-size: var(--t-body); font-weight: 700; letter-spacing: 0; text-transform: none; line-height: 1.3; color: ${C.ink}; }
    .rl-sh-root .rl-sh-panel.lf-panel:not(.lf-panel-done) { margin-bottom: var(--rl-kb, 0px); height: calc(100dvh - max(24px, env(safe-area-inset-top, 0px)) - var(--rl-kb, 0px)); }
  }
  /* A laptop and wider: no steps, the form in one column of about 520px, what tenants see beside it. */
  @media (min-width: 1024px) {
    .lf-top { padding: 0 var(--s-6) var(--s-4); }
    .lf-cols { display: grid; grid-template-columns: minmax(0, 568px) minmax(0, 1fr); }
    .lf-scroll { padding: var(--s-5) var(--s-6) var(--s-6); }
    .lf-foot { padding: var(--s-3) var(--s-6) var(--s-4); }
    .lf-foot .lf-btn { flex: 0 0 auto; min-width: 160px; }
    .lf-preview-under { display: none; }
    .lf-aside { display: block; padding: var(--s-6); background: ${C.paperDeep}; border-left: 1px solid ${C.rule}; overflow-y: auto; }
    .lf-aside .lf-preview { position: sticky; top: 0; max-width: 460px; }
  }
  /* The apply link, after the save. */
  .lf-done { padding: 4px clamp(20px, 4vw, 28px) clamp(20px, 4vw, 28px); display: flex; flex-direction: column; gap: var(--s-3); }
  .lf-done-h { font-family: var(--f-display); font-size: var(--t-d2); font-weight: 600; line-height: var(--lh-display); color: ${C.ink}; margin: 0; overflow-wrap: anywhere; text-wrap: balance; }
  .lf-done-p { font-size: var(--t-body); color: ${C.inkSoft}; margin: 0; }
  .lf-done-link { font-size: clamp(16px, 5vw, 22px); font-weight: 700; color: ${C.ink}; padding: var(--s-4); background: ${C.card}; border: 1px solid ${C.rule}; border-radius: var(--card-radius); white-space: nowrap; overflow-x: auto; font-variant-numeric: tabular-nums; user-select: all; -webkit-user-select: all; }
  .lf-done-more { display: flex; justify-content: space-between; gap: var(--s-2); }
`;

