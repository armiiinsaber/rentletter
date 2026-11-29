// lib/unitRules.js  PURE. Smoker and pets are unit rules, not a ranking (Compare shows them once
// under a "Unit rules" line with no rank beside them, or not at all when the listing allows both).
//
// Pets on a listing (db/028): 'yes' is pets allowed, 'restricted' is allowed with restrictions, with
// an optional note. 'any', the old column default, reads as allowed. 'no', the choice the form no
// longer has, reads as restricted wherever a row still holds it. Nothing chosen (null) has no pets
// line at all, on the listing and on the apply page, until the realtor picks one.
export const PETS_ALLOWED = 'yes';
export const PETS_RESTRICTED = 'restricted';
export const PETS_NOTE_MAX = 140;
export const PETS_CHOICES = Object.freeze([[PETS_ALLOWED, 'Pets allowed'], [PETS_RESTRICTED, 'Allowed with restrictions']]);
//   -> 'yes' | 'restricted' | '' (not chosen)
export const petsChoice = (v) => (v === 'yes' || v === 'any' ? PETS_ALLOWED : v === 'restricted' || v === 'no' ? PETS_RESTRICTED : '');
export const petsAllowed = (v) => petsChoice(v) === PETS_ALLOWED;
// The line a listing shows: 'Pets allowed', 'Pets allowed with restrictions', or '' when not chosen.
export const petsLabel = (v) => { const c = petsChoice(v); return c === PETS_ALLOWED ? 'Pets allowed' : c === PETS_RESTRICTED ? 'Pets allowed with restrictions' : ''; };
export const smokingAllowed = (v) => v === 'yes';
// rules: { pets: listing.allows_pets, smoking: listing.allows_smoking }
export const unitRulesApply = (rules) => !!rules && !((petsAllowed(rules.pets) || !petsChoice(rules.pets)) && smokingAllowed(rules.smoking));
export const ruleLine = (rules) => [petsChoice(rules && rules.pets) === PETS_RESTRICTED ? 'pets with restrictions' : null, smokingAllowed(rules && rules.smoking) ? null : (rules && rules.smoking === 'outdoor' ? 'smoking outdoors only' : 'no smoking')].filter(Boolean).join(' · ');
