// lib/onboarding/screening.js  The one optional question after sign up: "What do you use to
// screen tenants today?" The choices, in the order they are shown, and what an answer may be.
// Pure. db/039-pilot-onboarding.sql holds the same keys (profiles_screening_tool_check).
export const SCREENING_QUESTION = 'What do you use to screen tenants today?';
export const SCREENING_TOOLS = Object.freeze([
  Object.freeze({ key: 'singlekey', label: 'SingleKey' }),
  Object.freeze({ key: 'frontlobby', label: 'FrontLobby' }),
  Object.freeze({ key: 'certn', label: 'Certn' }),
  Object.freeze({ key: 'naborly', label: 'naborly' }),
  Object.freeze({ key: 'proptx_verify', label: 'PropTx Verify' }),
  Object.freeze({ key: 'bureau_direct', label: 'Equifax or TransUnion directly' }),
  Object.freeze({ key: 'paper_email', label: 'Paper and email' }),
  Object.freeze({ key: 'other', label: 'Something else' }),
]);
export const OTHER_MAX = 120;
export const toolLabel = (key) => { const t = SCREENING_TOOLS.find((x) => x.key === key); return t ? t.label : null; };

// -> { value: { screening_tool, screening_tool_other } } or { error }.
export function cleanScreening(input = {}) {
  const tool = String(input.tool || '').trim();
  if (!SCREENING_TOOLS.some((t) => t.key === tool)) return { error: 'Pick one of the answers.' };
  const other = tool === 'other' ? String(input.other || '').replace(/\s+/g, ' ').trim().slice(0, OTHER_MAX) : '';
  return { value: { screening_tool: tool, screening_tool_other: other || null } };
}

// The answer as the founder office reads it.
export function screeningShown(profile) {
  if (!profile || !profile.screening_tool) return null;
  const label = toolLabel(profile.screening_tool) || profile.screening_tool;
  return profile.screening_tool === 'other' && profile.screening_tool_other ? `${label}: ${profile.screening_tool_other}` : label;
}

// Whether the question is still to be put to this account: a new one (the tour not yet answered)
// that has neither answered nor skipped. An account from before db/039 is never asked.
export const screeningDue = (profile) => !!profile && Object.prototype.hasOwnProperty.call(profile, 'screening_answered_at') && profile.screening_answered_at === null && profile.tour_seen_at === null;
