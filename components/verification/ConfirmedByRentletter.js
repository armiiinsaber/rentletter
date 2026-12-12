// components/verification/ConfirmedByRentletter.js  What a finished Rentletter check found, as
// the landlord reads it on the report page (pages/r/[token].js): the heading Confirmed by
// Rentletter over plain facts, one line each ("Currently employed there, since March 2023",
// "Rented 2021 to 2024, paid on time"). The facts come frozen in the report's snapshot
// (lib/reportSnapshot.js, lib/verification/questions.js snapshotCheck), exactly as they were when
// the report was sent. Never an amount of income, the kind of income or a document.
//
// Drawn apart from the realtor's own confirmations on purpose. Those are a bold ink line with a
// date above the numbers, and a red tick beside a rule that was met. This is a block of its own
// under the rules, on the ink instrument surface, with no tick, no mark and no red, and it never
// uses the word that names the realtor's own call (tests/verificationWording.test.mjs).
import { C, R } from '../theme';
import { noWidow } from '../../lib/typeset';
import { CONFIRMED_HEADING } from '../../lib/verification/questions';
import { formatListingDate, LONG_DATE } from '../../lib/dates';

export default function ConfirmedByRentletter({ rentletter, province = null }) {
  const facts = rentletter && Array.isArray(rentletter.facts) ? rentletter.facts.filter(Boolean) : [];
  if (!facts.length) return null;
  return (
    <div data-confirmed-by-rentletter="" style={{ marginTop: 'var(--s-3)', background: C.inst, borderRadius: R.ctrl, padding: 'var(--s-3) var(--s-4)', minWidth: 0 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.instMute, marginBottom: 'var(--s-1)' }}>{CONFIRMED_HEADING}</div>
      {facts.map((line) => (
        <div key={line} data-rentletter-fact="" style={{ fontSize: 'var(--t-body-2)', color: C.instText, lineHeight: 'var(--lh-body)', overflowWrap: 'anywhere', textWrap: 'balance' }}>{noWidow(line)}</div>
      ))}
      {rentletter.finishedAt ? <div style={{ fontSize: 'var(--t-body-2)', color: C.instMute, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-1)', textWrap: 'balance' }}>{noWidow(`By phone, with the applicant's consent, ${formatListingDate(rentletter.finishedAt, province, LONG_DATE)}.`)}</div> : null}
    </div>
  );
}
