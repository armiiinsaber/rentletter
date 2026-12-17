// components/verification/VerificationSection.js  The Verification section of an applicant's open
// card on the realtor's listing page (components/dashboard/ListingView.js): one heading over the
// three checks, always in this order:
//   1. the Rentletter check     the phone check, whose result is headed Confirmed by Rentletter
//                               (components/verification/RentletterCheck.js)
//   2. Document matching        the documents read and matched against the application
//                               (components/dashboard/ApplicantDocIntel.js)
//   3. Checked for edits        the edit check on a credit report
//                               (components/documentCheck/EditCheck.js)
// The section only groups them. Each item keeps its own label, colour and wording rules: the
// Rentletter result stays on the ink instrument surface with no tick and no red, Checked for
// edits stays on paper in ink and grey, and nothing here is a verified label. What the realtor
// confirmed by their own call (Employer confirmed) is not here: it stays in the screening
// checklist above this section.
// An item that has not run says in one plain line what it is and how it starts (VerificationIdle),
// beside a real button where the realtor can start it. Checked for edits holds its own line
// (components/documentCheck/EditCheck.js EDIT_COPY.idle), so every word of the edit check stays
// in the files its word rules are read from.
// A fourth item, Source check, comes last, after Checked for edits: what public sources said
// about the employer and the previous landlord (components/sourceCheck/SourceCheckItem.js). The
// section draws it itself, after whatever the card put inside, so it is always the last one. It
// asks the server by the applicant's link and shows nothing until that realtor's own Rentletter
// check is done; while the source check is switched off it never shows.
import { C } from '../theme';
import { noWidow } from '../../lib/typeset';
import SourceCheckItem from '../sourceCheck/SourceCheckItem';

export const VERIFICATION_ORDER = Object.freeze(['rentletter', 'matching', 'edits']);
// The item the section draws itself, after the three above.
export const VERIFICATION_LAST = 'sourceCheck';
export const VERIFICATION_COPY = Object.freeze({
  heading: 'Verification',
  matching: 'Document matching',
  addDocuments: 'Add documents',
  idle: Object.freeze({
    rentletter: 'Not requested yet. Rentletter phones the employer and the previous landlord this applicant listed.',
    matching: 'No documents read yet. They are read and matched against the application when the tenant uploads them, or when you add them.',
  }),
});

const eyebrow = { fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' };

// The label of one item, in the quiet capitals every block of the card uses.
export function VerificationLabel({ children }) {
  return <div data-verification-label="" style={{ ...eyebrow, color: C.inkMute }}>{children}</div>;
}

// The one plain line of an item that has not run.
export function VerificationIdle({ kind, style = null }) {
  const line = VERIFICATION_COPY.idle[kind];
  if (!line) return null;
  return <p data-verification-idle={kind} style={{ fontSize: 'var(--t-body-2)', lineHeight: 1.45, textWrap: 'balance', margin: 'var(--s-1) 0 0', color: C.inkSoft, ...(style || {}) }}>{noWidow(line)}</p>;
}

// sample: 'edited' or 'checked' on the two sample applicants the first run tour points at
// (lib/onboarding/sampleData.js SAMPLE_TOUR_NAMES), nothing on anyone else.
export default function VerificationSection({ linkId, sample = '', children }) {
  const id = `verification-${linkId}`;
  return (
    <section data-verification="" data-verification-sample={sample || undefined} aria-labelledby={id} style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
      <h3 id={id} data-verification-heading="" style={{ margin: 0, fontSize: 'var(--t-body)', fontWeight: 700, letterSpacing: '-0.01em', color: C.ink, lineHeight: 1.3 }}>{VERIFICATION_COPY.heading}</h3>
      {children}
      {/* A sample applicant is never researched, so the sample asks for nothing. */}
      {sample ? null : <SourceCheckItem linkId={linkId} />}
    </section>
  );
}
