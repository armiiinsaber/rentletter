// lib/realtorWrites.js  SERVER ONLY (takes the service role client). The realtor's writes, one
// function per concern, each with the explicit ownership check, the event, the signals cache
// and the pending nudge set. The routes under pages/api are thin: withRealtor, then one of
// these. Every function answers { status, body } and never throws for a bad request.
//
// deps: { admin, userId, profile, invalidate(profileId), srem(linkId), now }
import { ownedApplicant, realtorName } from './ownApplicant.js';
import { sendReconsiderInvite } from './reconsiderInvite.js';
import { purgeStoredDocuments } from './documentStore.js';
import { DEFAULT_RENT_SHARE_CAP, isCapChoice, CAP_ERROR, cleanDescription, cleanSqft } from './listingForm.js';
import { purgeListingPhotos } from './listingPhotos.js';
import { LOCATION_FIELDS, CLEARED_LOCATION, cleanLocation } from './places.js';
import { isPropertyType, unitChoiceError, isDensChoice, hasDens } from './unitType.js';
import { PETS_ALLOWED, PETS_RESTRICTED, PETS_NOTE_MAX, PARKING_DETAILS_MAX, parkingIncluded, isPastDay, todayIso, LISTING_TIME_ZONE, PAST_DATE_ERROR } from './unitRules.js';
import { ownedListing, statusPatch } from './listingStatus.js';
import { recordEvent } from './events.js';
import { reasonLabel, SET_ASIDE_REASONS } from './setAsideReasons.js';
import { DECISION_STATUS, DECISION_PRIORITY } from './listingApplicantsVocabulary.js';
import { normalizeProvince } from './provinces.js';
import { displayLabel } from './listingAddress.js';
import { BOARD_FIELDS, PROFILE_BOARD_FIELDS, BOARD_OPTIONS, normalizeBoardDetails } from './boardDetails.js';
import { APPLICATION_STATE, ACTOR_TYPE, LEGACY_LISTING_STATUS, LISTING_DELETED, LISTING_STATE, RECONSIDER_REASONS, RECONSIDER_UNDONE, TransitionError, applicationStateOf, isTransitionError, oldColumnsOf, stateAfterDecision, stateAfterWithdrawal, reconsideredOldColumns } from './application-state.js';
import { transitionApplication, transitionListing, lastMove, refusal, listingRefusal } from './applicationTransitions.js';
import { cleanAssistantName, NAME_ERROR } from './trent/rules.js';

const notOwned = (own) => ({ status: own === null ? 404 : 403, body: { error: own === null ? 'Not found.' : 'Not yours.' } });
const missingColumn = (error) => error && (error.code === '42703' || error.code === 'PGRST204' || /column|schema cache/i.test(String(error.message || '')));
const str = (v, n) => (v == null ? null : String(v).slice(0, n));

// The listing columns the edit form still writes (the ones that survived C2). Anything else in
// the body is dropped, so a client can never set profile_id, status, invite_token or a pref
// column the form no longer has.
// unit (db/listing-unit.sql), pref_ask_credit_report (db/credit-shared.sql) and the board details
// (db/012-board-details.sql, lib/boardDetails.js) are optional: a write that lands before the
// migration retries without the column the error names, until it lands or nothing optional is left.
// property_type, bathrooms and pets_note (db/028-listing-details-photos.sql) are optional the same way,
// and so are dens, available_now, description, parking_details and square_feet (db/030-listing-feedback.sql).
// Where the listing is (db/032-listing-location.sql, lib/places.js): city, province, postal_code,
// latitude, longitude and place_id. They are optional the same way, and they are never among the
// fields a body may name: the form sends one `location` object, checked whole (locationWrite below).
export const FEEDBACK_LISTING_FIELDS = Object.freeze(['dens', 'available_now', 'description', 'parking_details', 'square_feet']);
export const OPTIONAL_LISTING_FIELDS = Object.freeze(['unit', 'pref_ask_credit_report', 'property_type', 'bathrooms', 'pets_note', ...FEEDBACK_LISTING_FIELDS, ...BOARD_FIELDS, ...LOCATION_FIELDS]);
export const LISTING_FIELDS = Object.freeze([
  'name', 'address', 'unit', 'monthly_rent', 'property_type', 'bedrooms', 'dens', 'bathrooms', 'square_feet', 'available_now', 'description',
  'allows_pets', 'pets_note', 'allows_smoking', 'parking_included', 'parking_details',
  'landlord_name', 'landlord_email', 'landlord_phone',
  'pref_rent_to_income_max_pct',
  'pref_requires_landlord_reference', 'pref_requires_employer_verification', 'pref_ask_credit_report', 'pref_guarantor_accepted', 'pref_notes',
  ...BOARD_FIELDS,
]);
export const PROFILE_FIELDS = Object.freeze(['full_name', 'brokerage', 'phone', 'license_number', 'province', 'report_signature', 'onboarding_step', 'onboarding_completed_at', 'assistant_name', ...PROFILE_BOARD_FIELDS]);
export const BRANDING_FIELDS = Object.freeze(['brand_color', 'brand_color_secondary', 'brand_palette', 'brand_fonts', 'logo_url']);
export const pickListingFields = (body) => Object.fromEntries(Object.entries(body || {}).filter(([k]) => LISTING_FIELDS.includes(k)));
// The error a write gets back before db/listing-unit.sql has run, and the row without that column.
export const optionalColumnMissing = (error, row) => missingColumn(error) && OPTIONAL_LISTING_FIELDS.some((c) => c in (row || {}));
// The row without the optional column the error names; without every optional column when the
// error names none of them (an older message shape).
export const withoutOptional = (row, error = null) => {
  const slim = { ...(row || {}) };
  const named = OPTIONAL_LISTING_FIELDS.filter((c) => c in slim && String(error && error.message || '').includes(c));
  for (const c of named.length ? named : OPTIONAL_LISTING_FIELDS) delete slim[c];
  // The location columns come from one file: where one is missing they all are, and they go together.
  if (named.some((c) => LOCATION_FIELDS.includes(c))) for (const c of LOCATION_FIELDS) delete slim[c];
  return slim;
};
// The location on a write (lib/places.js cleanLocation). The body's `location` is the place the
// realtor picked, or null for an address typed by hand.
//   · a location: checked whole and written as its six columns;
//   · null, or an address that changes with no location beside it (a page opened before this
//     change): the six columns are cleared, so a point never stays on another address. Only a
//     listing that holds one is cleared; one from before db/032 is never written a column it lacks;
//   · no location and the address as it was: nothing is written.
//   -> { values } | { error }
export function locationWrite(body, current = null, addressChanged = false) {
  const sent = !!body && Object.prototype.hasOwnProperty.call(body, 'location');
  if (sent && body.location != null && body.location !== '') {
    const clean = cleanLocation(body.location);
    return clean.error ? { error: clean.error } : { values: { ...clean.value } };
  }
  const holds = !!current && LOCATION_FIELDS.some((c) => current[c] != null);
  return { values: (sent || addressChanged) && holds ? { ...CLEARED_LOCATION } : {} };
}
// A listing write that keeps retrying without the optional columns the database does not have yet.
async function writeListing(run, row) {
  let values = row;
  let { data, error } = await run(values);
  for (let i = 0; error && optionalColumnMissing(error, values) && i < OPTIONAL_LISTING_FIELDS.length; i++) {
    const next = withoutOptional(values, error);
    if (Object.keys(next).length === Object.keys(values).length) break;
    values = next;
    ({ data, error } = await run(values));
  }
  return { data, error };
}
// The board details on a write (lib/boardDetails.js): cleaned, and refused when a deposit is above
// what the realtor's province allows. The rent they are measured against is the one being written,
// or the listing's current rent.
const boardFor = (values, profile, current) => normalizeBoardDetails(values, { province: profile && profile.province, monthlyRent: values.monthly_rent != null ? values.monthly_rent : current && current.monthly_rent });

// The unit details and the cap on a write, checked here and not only in the form.
//   · rent to income: 25 to 50 in steps of 5, nothing else (lib/listingForm.js);
//   · pets: allowed, or allowed with restrictions and an optional note of 140 characters at most.
//     'no', which a page opened before this change may still send, is stored as restricted;
//   · the property type is one of the nine, and the bedrooms and bathrooms are choices of that type
//     (the type being written, or the one the listing holds). A listing with no type keeps its
//     bedrooms as free text, as it always was;
//   · dens (db/030): 0 to 3, on every type but a room, where they are cleared;
//   · availability: available_now is true, false or nothing, and a date written with false
//     (possession_date, from the Availability field) is today or later, by the day in Toronto;
//   · the description: plain text, 300 characters at most; parking details: 80 at most, and only
//     while parking is included (choosing no parking clears them); square footage: a whole number
//     from 100 to 20,000.
//   -> { values } | { error }
export function listingDetails(values, current = null, { now = new Date() } = {}) {
  const out = { ...values };
  if ('pref_rent_to_income_max_pct' in out && !isCapChoice(out.pref_rent_to_income_max_pct)) return { error: CAP_ERROR };
  if ('pref_rent_to_income_max_pct' in out) out.pref_rent_to_income_max_pct = Number(out.pref_rent_to_income_max_pct);
  if ('allows_pets' in out) {
    if (out.allows_pets === 'no') out.allows_pets = PETS_RESTRICTED;
    if (out.allows_pets !== PETS_ALLOWED && out.allows_pets !== PETS_RESTRICTED) return { error: 'Choose pets allowed, or allowed with restrictions.' };
    // The note belongs to the restrictions: choosing pets allowed clears it.
    if (out.allows_pets === PETS_ALLOWED && (current ? current.pets_note != null : 'pets_note' in out)) out.pets_note = null;
  }
  if ('pets_note' in out && out.pets_note != null) {
    const note = String(out.pets_note).trim();
    if (note.length > PETS_NOTE_MAX) return { error: `The pets note is ${PETS_NOTE_MAX} characters at most.` };
    out.pets_note = note || null;
  }
  if ('property_type' in out && (out.property_type === '' || out.property_type == null)) {
    // A type is never cleared once chosen; an empty one on a listing that has none is not written.
    if (current && isPropertyType(current.property_type)) return { error: 'Choose a property type from the list.' };
    delete out.property_type;
  }
  if ('bathrooms' in out && (out.bathrooms === '' || out.bathrooms == null)) out.bathrooms = null;
  const type = 'property_type' in out ? out.property_type : (current && current.property_type) || null;
  if ('property_type' in out || (type && ('bedrooms' in out || 'bathrooms' in out))) {
    const error = unitChoiceError(type, { bedrooms: 'bedrooms' in out ? out.bedrooms : undefined, bathrooms: 'bathrooms' in out ? out.bathrooms : undefined });
    if (error) return { error };
  } else if ('bathrooms' in out && out.bathrooms != null) return { error: 'Choose a property type before the bathrooms.' };
  if ('dens' in out) {
    if (out.dens === '' || out.dens == null) out.dens = null;
    else if (!isDensChoice(out.dens)) return { error: 'Choose 0 to 3 dens.' };
    else out.dens = Number(out.dens);
  }
  // A room has no dens: becoming one clears them, and none is written for one.
  if (type && !hasDens(type) && ('dens' in out || (current && current.dens != null))) out.dens = null;
  if ('available_now' in out) out.available_now = out.available_now === true || out.available_now === 'true' ? true : out.available_now === false || out.available_now === 'false' ? false : null;
  // The date the Availability field sends (it goes with available_now false) is today or later.
  // A date written on its own, the board's possession date, is not judged here.
  if (out.available_now === false && 'possession_date' in out && out.possession_date && isPastDay(out.possession_date, todayIso(now, LISTING_TIME_ZONE))) return { error: PAST_DATE_ERROR };
  if ('description' in out) {
    const d = cleanDescription(out.description);
    if (d.error) return { error: d.error };
    out.description = d.value;
  }
  if ('parking_included' in out && !parkingIncluded(out.parking_included) && (current ? current.parking_details != null : 'parking_details' in out)) out.parking_details = null;
  if ('parking_details' in out && out.parking_details != null) {
    const details = String(out.parking_details).trim();
    if (details.length > PARKING_DETAILS_MAX) return { error: `The parking details are ${PARKING_DETAILS_MAX} characters at most.` };
    const included = 'parking_included' in out ? parkingIncluded(out.parking_included) : parkingIncluded(current && current.parking_included);
    out.parking_details = included ? (details || null) : null;
  }
  if ('square_feet' in out) {
    const sq = cleanSqft(out.square_feet);
    if (sq.error) return { error: sq.error };
    out.square_feet = sq.value;
  }
  return { values: out };
}

async function applicantName(admin, applicationId) {
  try { const { data } = await admin.from('applications').select('full_name').eq('id', applicationId).maybeSingle(); return data?.full_name || null; } catch (e) { return null; }
}

// Set aside, restore, finalist, priority, notes: { linkId, status, reasonCode, notes, priority }.
export async function decideApplicant(deps, body) {
  const { admin, userId, invalidate, srem, now = new Date() } = deps;
  const { linkId, status, reasonCode, notes, priority } = body || {};
  if (!linkId) return { status: 400, body: { error: 'linkId is required.' } };
  if (status != null && !Object.values(DECISION_STATUS).includes(status)) return { status: 400, body: { error: 'Unknown status.' } };
  if (priority != null && !Object.values(DECISION_PRIORITY).includes(priority)) return { status: 400, body: { error: 'Unknown priority.' } };
  if (reasonCode != null && reasonCode !== '' && !SET_ASIDE_REASONS.some((r) => r.code === reasonCode)) return { status: 400, body: { error: 'Unknown reason.' } };
  if (status === DECISION_STATUS.REJECT && !reasonCode) return { status: 400, body: { error: 'A screenable reason is required to set aside.' } };
  const own = await ownedApplicant(admin, linkId, userId);
  if (!own) return notOwned(own);
  const { junction, listing } = own;
  const changedAt = new Date(now).toISOString();
  const patch = { decision_changed_at: changedAt };
  if (status != null) patch.decision_status = status;
  if ('reasonCode' in (body || {})) patch.decision_reason_code = reasonCode || null;
  if ('notes' in (body || {})) patch.decision_notes = str(notes, 2000) || null;
  if (priority != null) patch.decision_priority = priority;
  // The state that keeps step with the old columns as they will read after this write
  // (lib/application-state.js stateAfterDecision): marked and not set aside is shortlisted, a
  // shortlisted applicant who is set aside or loses the mark is submitted again, the mark is the
  // way back from reconsidered and fell_through, and past that the state does not move.
  const from = applicationStateOf(junction, listing);
  const before = oldColumnsOf(junction);
  const after = { decision_status: status != null ? status : before.decision, decision_priority: priority != null ? priority : before.priority };
  const to = stateAfterDecision(from, after);
  let moved;
  try { moved = await transitionApplication(admin, { junction, listing, to, patch, actor: userId, actorType: ACTOR_TYPE.REALTOR, reason: to ? (to === APPLICATION_STATE.SHORTLISTED ? 'finalist_marked' : 'finalist_removed') : null }); }
  catch (e) { if (isTransitionError(e)) return refusal(e); throw e; }
  const error = moved.error;
  if (error) return { status: missingColumn(error) ? 503 : 500, body: { error: missingColumn(error) ? 'That column is not set up yet.' : 'Could not save your decision.' } };
  const name = await applicantName(admin, junction.application_id);
  const base = { profileId: userId, listingId: listing.id, applicationId: junction.application_id };
  const payload = { applicantName: name, listingName: displayLabel(listing) || null, linkId: junction.id };
  const was = before.decision;
  if (status === DECISION_STATUS.REJECT) { await recordEvent(admin, { ...base, type: 'applicant_set_aside', payload: { ...payload, reason: reasonLabel(reasonCode) } }); await srem?.(junction.id); }
  else if (status != null && was === DECISION_STATUS.REJECT && status !== DECISION_STATUS.REJECT) await recordEvent(admin, { ...base, type: 'applicant_restored', payload });
  if (priority != null && priority !== before.priority) await recordEvent(admin, { ...base, type: 'applicant_marked_finalist', payload: { ...payload, removed: priority !== DECISION_PRIORITY.TOP } });
  invalidate?.(userId);
  return { status: 200, body: { ok: true, linkId: junction.id, changedAt, patch, state: moved.stored ? moved.to : null } };
}

// Withdraw: { linkId, withdrawn } (withdrawn false undoes it, no event).
export async function withdrawApplicant(deps, body) {
  const { admin, userId, invalidate, srem, now = new Date() } = deps;
  const { linkId } = body || {};
  const withdrawn = (body || {}).withdrawn !== false;
  if (!linkId) return { status: 400, body: { error: 'linkId is required.' } };
  const own = await ownedApplicant(admin, linkId, userId);
  if (!own) return notOwned(own);
  const { junction, listing } = own;
  const withdrawnAt = withdrawn ? new Date(now).toISOString() : null;
  // Recording a withdrawal moves the application to withdrawn_by_applicant; undoing it returns
  // the application to where the finalist mark says it stood. Both are asserted before the write.
  const from = applicationStateOf(junction, listing);
  const to = stateAfterWithdrawal(from, junction, withdrawn);
  if (!withdrawn && from === APPLICATION_STATE.WITHDRAWN_BY_APPLICANT) {
    // Nothing but the realtor's own action enters reconsidered, so a withdrawal recorded from
    // there cannot be undone into it, and undoing it into submitted would skip the shortlist.
    const last = await lastMove(admin, junction.id);
    if (last && last.to_state === APPLICATION_STATE.WITHDRAWN_BY_APPLICANT && last.from_state === APPLICATION_STATE.RECONSIDERED) return refusal(new TransitionError('application', from, APPLICATION_STATE.RECONSIDERED));
  }
  let moved;
  try { moved = await transitionApplication(admin, { junction, listing, to, patch: { withdrawn_at: withdrawnAt, decision_reason_code: null, decision_changed_at: new Date(now).toISOString() }, actor: userId, actorType: ACTOR_TYPE.REALTOR, reason: withdrawn ? 'withdrawal_recorded' : 'withdrawal_undone' }); }
  catch (e) { if (isTransitionError(e)) return refusal(e); throw e; }
  const error = moved.error;
  if (error) return { status: missingColumn(error) ? 503 : 500, body: { error: missingColumn(error) ? 'Withdrawals are not set up yet (run db/listing-applicants-vocabulary.sql).' : 'Could not save that.' } };
  if (withdrawn) {
    const name = await applicantName(admin, junction.application_id);
    await recordEvent(admin, { profileId: userId, listingId: listing.id, applicationId: junction.application_id, type: 'applicant_withdrew', payload: { applicantName: name, listingName: listing.name || listing.address || null, linkId: junction.id } });
    await srem?.(junction.id);
  }
  invalidate?.(userId);
  return { status: 200, body: { ok: true, linkId: junction.id, withdrawnAt, state: moved.stored ? moved.to : null } };
}

// Look again at an applicant who was told no: { linkId, reason } moves not_selected to
// reconsidered, { linkId, undo: true } moves reconsidered back to not_selected. The guard in
// lib/application-state.js allows the first only for a realtor, only while the listing is live,
// only with one of RECONSIDER_REASONS, and only with its audit row written.
// It changes the state and nothing else. Documents are not touched: a file past its 14 days
// stays deleted, and the applicant is asked for it again (pages/api/applicants/request-documents.js).
// The applicant hears about it through a re invite, never a silent change: lib/reconsiderInvite.js,
// sent once the move is stored, never on undo, at most once per applicant per listing. A failed
// send leaves the move standing; the answer says invite.sent false and the card shows it.
// deps.resend is the mailer (null when email is not configured); deps.userEmail the reply to.
export async function reconsiderApplicant(deps, body) {
  const { admin, userId, invalidate } = deps;
  const { linkId, reason } = body || {};
  const undo = (body || {}).undo === true;
  if (!linkId) return { status: 400, body: { error: 'linkId is required.' } };
  if (!undo && !RECONSIDER_REASONS.includes(reason)) return { status: 400, body: { error: 'A reason is required.' } };
  const own = await ownedApplicant(admin, linkId, userId);
  if (!own) return notOwned(own);
  // The whole listing row: the guard reads its state.
  const listing = await ownedListing(admin, own.junction.listing_id, userId);
  if (!listing) return notOwned(listing);
  const to = undo ? APPLICATION_STATE.NOT_SELECTED : APPLICATION_STATE.RECONSIDERED;
  const from = applicationStateOf(own.junction, listing);
  // Standing there already is not a move: refused like any other, never answered as a success.
  if (from === to || (undo && from !== APPLICATION_STATE.RECONSIDERED)) return refusal(new TransitionError('application', from, to));
  let moved;
  // Entering reconsidered also writes the old columns that match it (not withdrawn, not set
  // aside, not marked), in the same update, so the two never disagree.
  try { moved = await transitionApplication(admin, { junction: own.junction, listing, to, patch: undo ? {} : reconsideredOldColumns(deps.now), actor: userId, actorType: ACTOR_TYPE.REALTOR, reason: undo ? RECONSIDER_UNDONE : reason }); }
  catch (e) { if (isTransitionError(e)) return refusal(e); throw e; }
  if (moved.error || !moved.stored) return { status: 503, body: { error: 'That could not be recorded, so nothing was changed.' } };
  invalidate?.(userId);
  if (undo) return { status: 200, body: { ok: true, linkId: own.junction.id, state: moved.to } };
  const invite = await sendReconsiderInvite({ admin, resend: deps.resend || null, linkId: own.junction.id, listing, realtorName: realtorName(deps.profile, { email: deps.userEmail }), realtorEmail: deps.userEmail || null });
  return { status: 200, body: { ok: true, linkId: own.junction.id, state: moved.to, invite } };
}

// The card was opened for the first time: reviewed_at.
export async function markReviewed(deps, body) {
  const { admin, userId, now = new Date() } = deps;
  const { linkId } = body || {};
  if (!linkId) return { status: 400, body: { error: 'linkId is required.' } };
  const own = await ownedApplicant(admin, linkId, userId);
  if (!own) return notOwned(own);
  const at = new Date(now).toISOString();
  const { error } = await admin.from('listing_applicants').update({ reviewed_at: at }).eq('id', own.junction.id);
  if (error && !missingColumn(error)) return { status: 500, body: { error: 'Could not save that.' } };
  return { status: 200, body: { ok: true, reviewedAt: at, skipped: !!error } };
}

// Create a listing: the form's fields only, profile_id from the session.
export async function createListing(deps, body) {
  const { admin, userId, profile, invalidate } = deps;
  const values = pickListingFields(body);
  if (!String(values.address || '').trim()) return { status: 400, body: { error: 'Address is required.' } };
  const board = boardFor(values, profile, null);
  if (board.error) return { status: 400, body: { error: board.error } };
  // The cap defaults to 40 when the body carries none (lib/listingForm.js); one it does carry is checked.
  if (values.pref_rent_to_income_max_pct == null || values.pref_rent_to_income_max_pct === '') values.pref_rent_to_income_max_pct = DEFAULT_RENT_SHARE_CAP;
  const details = listingDetails(values, null, { now: deps.now });
  if (details.error) return { status: 400, body: { error: details.error } };
  const where = locationWrite(body, null);
  if (where.error) return { status: 400, body: { error: where.error } };
  const row = { ...details.values, ...board.values, ...where.values, name: str(values.name, 80) || str(values.address, 80), profile_id: userId };
  const { data, error } = await writeListing((v) => admin.from('listings').insert(v).select().single(), row);
  if (error) return { status: missingColumn(error) ? 503 : 500, body: { error: error.message || 'Could not create the listing.' } };
  await recordEvent(admin, { profileId: userId, listingId: data.id, type: 'listing_created', payload: { listingName: displayLabel(data) || null } });
  invalidate?.(userId);
  return { status: 200, body: { ok: true, listing: data } };
}

// Edit a listing: { listingId, ...fields }.
export async function updateListing(deps, body) {
  const { admin, userId, profile, invalidate } = deps;
  const { listingId } = body || {};
  if (!listingId) return { status: 400, body: { error: 'listingId is required.' } };
  const own = await ownedListing(admin, listingId, userId);
  if (!own) return notOwned(own);
  const picked = pickListingFields(body);
  // The address as it will be against the address as it is: a new one drops the old point.
  const where = locationWrite(body, own, 'address' in picked && String(picked.address ?? '').trim() !== String(own.address ?? '').trim());
  if (where.error) return { status: 400, body: { error: where.error } };
  if (!Object.keys(picked).length && !Object.keys(where.values).length) return { status: 400, body: { error: 'Nothing to update.' } };
  const board = boardFor(picked, profile, own);
  if (board.error) return { status: 400, body: { error: board.error } };
  const details = listingDetails(picked, own, { now: deps.now });
  if (details.error) return { status: 400, body: { error: details.error } };
  const values = { ...details.values, ...board.values, ...where.values };
  const { data, error } = await writeListing((v) => admin.from('listings').update(v).eq('id', own.id).select().single(), values);
  if (error) return { status: missingColumn(error) ? 503 : 500, body: { error: error.message || 'Could not save changes.' } };
  await recordEvent(admin, { profileId: userId, listingId: own.id, type: 'listing_updated', payload: { listingName: displayLabel(data) || null, fields: Object.keys(values) } });
  invalidate?.(userId);
  return { status: 200, body: { ok: true, listing: data } };
}

// Delete a listing: closed first through the status helper (the invite link answers rented
// from then on), the pending set cleared, the event recorded WITHOUT listing_id (the events
// row cascades with the listing otherwise), then the delete.
export async function deleteListing(deps, body) {
  const { admin, userId, invalidate, srem, now = new Date() } = deps;
  const { listingId } = body || {};
  if (!listingId) return { status: 400, body: { error: 'listingId is required.' } };
  const own = await ownedListing(admin, listingId, userId);
  if (!own) return notOwned(own);
  let closed;
  try { closed = await transitionListing(admin, { listing: own, to: LISTING_STATE.WITHDRAWN, patch: statusPatch(LEGACY_LISTING_STATUS.CLOSED, { now }) }); }
  catch (e) { if (isTransitionError(e)) return listingRefusal(e); throw e; }
  if (closed.error && !missingColumn(closed.error)) return { status: 500, body: { error: 'Could not close the listing.' } };
  const { data: links } = await admin.from('listing_applicants').select('id').eq('listing_id', own.id);
  // Every held object under the listing goes before the cascade takes the rows (lib/documentStore.js).
  let purged = 0;
  for (const l of links || []) { await srem?.(l.id); try { purged += (await purgeStoredDocuments(admin, { linkId: l.id, deletedBy: 'listing deleted' })).count || 0; } catch (e) { console.error('[deleteListing] purge', e?.message || e); } }
  // The listing's photos: the stored files go before the cascade takes their rows (lib/listingPhotos.js).
  const purgedPhotos = await purgeListingPhotos(admin, own.id);
  await recordEvent(admin, { profileId: userId, listingId: null, type: 'listing_updated', payload: { status: LISTING_DELETED, listingName: displayLabel(own) || own.address || null, listingId: own.id } });
  const { error } = await admin.from('listings').delete().eq('id', own.id);
  if (error) return { status: 500, body: { error: 'Could not delete the listing.' } };
  invalidate?.(userId);
  return { status: 200, body: { ok: true, listingId: own.id, purgedDocuments: purged, purgedPhotos } };
}

// Profile columns that a later migration may not have added yet: dropped and retried once.
const OPTIONAL_PROFILE = ['brand_palette', 'brand_fonts', 'license_number', 'report_signature', 'onboarding_step', 'onboarding_completed_at', 'assistant_name', ...PROFILE_BOARD_FIELDS];
async function updateOwnProfile(admin, userId, patch) {
  const values = { ...patch };
  const skipped = [];
  for (let attempt = 0; attempt <= OPTIONAL_PROFILE.length; attempt++) {
    const { data, error } = await admin.from('profiles').update(values).eq('id', userId).select().single();
    if (!error) return { data, skipped };
    const absent = OPTIONAL_PROFILE.filter((c) => c in values && String(error.message || '').includes(c));
    if (!missingColumn(error) || !absent.length) return { error };
    for (const c of absent) { delete values[c]; skipped.push(c); }
    if (!Object.keys(values).length) return { data: null, skipped };
  }
  return { error: { message: 'Could not save.' } };
}

// The profile page's fields (and the signing name, and onboarding progress).
export async function updateProfile(deps, body) {
  const { admin, userId } = deps;
  const patch = {};
  for (const k of PROFILE_FIELDS) if (k in (body || {})) patch[k] = body[k] == null ? null : (k === 'province' ? normalizeProvince(body[k]) : k === 'board' ? (BOARD_OPTIONS.some((o) => o.value === body[k]) ? body[k] : null) : str(body[k], 200));
  // The helper's name (db/033, lib/trent/rules.js): 1 to 24 letters, numbers, spaces and
  // apostrophes, checked here whatever the page checked; nothing (null or empty) is the default.
  if ('assistant_name' in patch) {
    const named = body.assistant_name == null || String(body.assistant_name).trim() === '' ? { ok: true, value: null } : cleanAssistantName(body.assistant_name);
    if (!named.ok) return { status: 400, body: { error: NAME_ERROR } };
    patch.assistant_name = named.value;
  }
  if (!Object.keys(patch).length) return { status: 400, body: { error: 'Nothing to update.' } };
  const r = await updateOwnProfile(admin, userId, patch);
  if (r.error) return { status: 500, body: { error: r.error.message || 'Could not save.' } };
  return { status: 200, body: { ok: true, profile: r.data, skipped: r.skipped || [] } };
}

// The branding fields. Records branding_updated { what: the keys written }.
export async function updateBranding(deps, body) {
  const { admin, userId } = deps;
  const patch = {};
  const hex = (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : null);
  for (const k of BRANDING_FIELDS) {
    if (!(k in (body || {}))) continue;
    const v = body[k];
    if (k === 'brand_color' || k === 'brand_color_secondary') patch[k] = hex(v);
    else if (k === 'logo_url') patch[k] = v == null ? null : str(v, 500);
    else patch[k] = v && typeof v === 'object' ? v : null;
  }
  if (!Object.keys(patch).length) return { status: 400, body: { error: 'Nothing to update.' } };
  const r = await updateOwnProfile(admin, userId, patch);
  if (r.error) return { status: 500, body: { error: r.error.message || 'Could not save.' } };
  await recordEvent(admin, { profileId: userId, type: 'branding_updated', payload: { what: Object.keys(patch).join(', ') } });
  return { status: 200, body: { ok: true, profile: r.data, skipped: r.skipped || [] } };
}
