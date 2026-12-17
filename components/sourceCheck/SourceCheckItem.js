// components/sourceCheck/SourceCheckItem.js  Source check: the fourth item of the Verification
// section of an applicant's open card on the realtor's listing page
// (components/verification/VerificationSection.js draws it last, after Checked for edits).
//
// It shows only once the founder office has marked this realtor's Rentletter check done and its
// source check finished with findings (GET /api/sourceCheck/findings, read by the card itself
// when it is open, as Checked for edits is). Then: each finding in one plain line with the page
// it came from, and which numbers Rentletter called with where each came from. Before that, and
// while the switch is off, it draws nothing at all: a browser that was told the switch is off
// does not ask again until the page is loaded again.
//
// It is not a verified label and is drawn apart from every one of them on purpose: its own block
// on paper, in ink and grey, with no tick, no icon, no red and no ink surface. It never takes the
// place, the colour or the mark of Employer confirmed, of Confirmed by Rentletter or of any
// verified label, it has no button, and no word in it is on the banned list
// (lib/sourceCheck/words.js BANNED_WORDS, tests/sourceCheckWords.test.mjs). Nothing of it
// reaches the landlord.
import { useEffect, useRef, useState } from 'react';
import { C } from '../theme';
import { noWidow } from '../../lib/typeset';
import { useAdapter } from '../../lib/dashboardAdapter';
import { SOURCE_LABEL, PARTIES, PARTY_WORD, ITEM_COPY } from '../../lib/sourceCheck/words';

const eyebrow = { fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' };
const line = { fontSize: 'var(--t-body-2)', lineHeight: 1.45, textWrap: 'balance', margin: 0 };
// Told once that the switch is off, this page asks no more.
let knownOff = false;

export default function SourceCheckItem({ linkId }) {
  const adapter = useAdapter();
  const [view, setView] = useState(null);
  const alive = useRef(true);
  const wanted = adapter.kind === 'real' && !!linkId;
  useEffect(() => {
    alive.current = true;
    if (!wanted || knownOff) return () => { alive.current = false; };
    (async () => {
      try {
        const r = await adapter.fetch(`/api/sourceCheck/findings?linkId=${encodeURIComponent(linkId)}`);
        const j = r.ok ? await r.json() : null;
        if (j && j.on === false) knownOff = true;
        if (alive.current && j && typeof j === 'object') setView(j);
      } catch (e) { /* the item stays hidden */ }
    })();
    return () => { alive.current = false; };
  }, [wanted, adapter, linkId]);

  if (!wanted || !view || view.on !== true || view.show !== true) return null;
  const findings = Array.isArray(view.findings) ? view.findings : [];
  const called = Array.isArray(view.called) ? view.called : [];
  return (
    <div data-source-check="" data-verification-item="sourceCheck" id={`source-check-${linkId}`} style={{ marginTop: 'var(--s-4)' }}>
      <div style={{ ...eyebrow, color: C.inkMute }}>{SOURCE_LABEL}</div>
      <p style={{ ...line, color: C.inkSoft, marginTop: 'var(--s-1)' }}>{noWidow(ITEM_COPY.intro)}</p>
      {PARTIES.map((party) => {
        const own = findings.filter((f) => f.party === party);
        if (!own.length) return null;
        return (
          <div key={party} data-source-party={party} style={{ marginTop: 'var(--s-3)' }}>
            <div style={{ ...line, color: C.ink, fontWeight: 700 }}>{PARTY_WORD[party]}</div>
            {own.map((f) => (
              <p key={f.kind} data-source-finding={f.kind} style={{ ...line, color: C.inkSoft, marginTop: 2 }}>
                {noWidow(f.statement)}{f.url ? <> <a href={f.url} target="_blank" rel="noopener noreferrer" data-inline-link="" className="sc-item-source">{ITEM_COPY.source}</a></> : null}
              </p>
            ))}
          </div>
        );
      })}
      <div data-source-called="" style={{ marginTop: 'var(--s-3)' }}>
        <div style={{ ...line, color: C.ink, fontWeight: 700 }}>{ITEM_COPY.called}</div>
        {called.map((c) => (
          <p key={c.party} data-source-called-line={c.party} style={{ ...line, color: C.inkSoft, marginTop: 2 }}>
            {noWidow(c.phone ? `${c.label}: ${c.phone}. ${c.source}.` : `${c.label}: ${ITEM_COPY.noCall}.`)}
          </p>
        ))}
      </div>
      <style jsx global>{`
        .sc-item-source[data-inline-link] { color: ${C.inkSoft}; text-decoration: underline; white-space: nowrap; }
      `}</style>
    </div>
  );
}
