// components/dashboard/PipelineSoon.js
// The dashboard's Pipeline section, under the listings (components/dashboard/HomeView.js), at every
// width, and only while someone is in the Pipeline: with nobody in it nothing is drawn, the
// dashboard ends after the listings, and the Pipeline tab (or the sidebar) is the way there.
// A card as the listing cards are (components/dashboard/ListingCard.js: white, 24px corners, 22
// under 1024, their soft shadow and padding): its title with the count, and Open, the listing
// card's own quiet Open (.lc-act-quiet, a pill with an arrow), which goes to the Pipeline view in
// place. Under them the same people as the Pipeline view (components/dashboard/PeopleList.js), the
// hold that ends soonest first (components/dashboard/homeData.js pipelineSoonest), the first five,
// each with the facts the Pipeline view shows on a closed row: the score, the date the hold lasts
// until, applied or invited, and the listing it was scored for. The people come with the
// dashboard's signals; nothing is read here.
import { C } from '../theme';
import { StatusPills, Icon } from '../ui';
import { pipelineSoonest, pipelinePills, pipelinePlace, PIPELINE_SOON_LIMIT } from './homeData';
import { useProvince } from './RealtorClock';

export default function PipelineSoon({ people = [], href, onOpen }) {
  const province = useProvince();
  const rows = pipelineSoonest(people);
  const shown = rows.slice(0, PIPELINE_SOON_LIMIT);
  const open = (e) => {
    if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); if (onOpen) onOpen();
  };
  if (rows.length === 0) return null;
  return (
    <section className="ps" aria-labelledby="ps-title" data-pipeline-soon="">
      <div className="ps-head">
        <h2 id="ps-title" className="ps-title">Pipeline</h2>
        <span className="ps-count" aria-label={`${rows.length} in Pipeline`} data-pipeline-count="">{rows.length}</span>
        <a href={href} onClick={open} className="lc-act lc-act-quiet ps-open" aria-label="Open Pipeline" data-pipeline-open="" data-press="">
          <span>Open</span><Icon name="arrow" size={16} strokeWidth={2} />
        </a>
      </div>
      <ul className="ps-list">
        {shown.map((p) => (
          <li key={p.id} className="ps-item" data-pipeline-soon-item={p.id}>
            <span className={`ps-name${p.status === 'pending' ? ' ps-waiting' : ''}`}>{p.display}</span>
            <StatusPills label="Status" items={pipelinePills(p, province)} className="rl-pills-wrap" />
            {pipelinePlace(p) ? <span className="ps-place rl-copy">{pipelinePlace(p)}</span> : null}
          </li>
        ))}
      </ul>
      {rows.length > PIPELINE_SOON_LIMIT ? <p className="ps-more">{`${rows.length - PIPELINE_SOON_LIMIT} more in Pipeline.`}</p> : null}
      <style jsx>{`
        .ps { padding: var(--s-5); background: ${C.card}; border-radius: 24px; color: ${C.ink}; box-shadow: 0 1px 2px rgba(var(--c-shadow-rgb), 0.05), 0 10px 30px rgba(var(--c-shadow-rgb), 0.06); }
        /* The title with its count at the left, Open at the right, as a listing card's top row. */
        .ps-head { display: flex; align-items: center; gap: var(--s-2) var(--s-3); }
        .ps-title { font-family: var(--f-display); font-size: 22px; font-weight: 600; letter-spacing: -0.015em; line-height: 1.2; color: ${C.ink}; margin: 0; }
        .ps-count { font-size: var(--t-body-2); font-weight: 700; color: ${C.inkSoft}; font-variant-numeric: tabular-nums; }
        .ps-open { margin-left: auto; flex-shrink: 0; }
        .ps-list { list-style: none; margin: var(--s-3) 0 0; padding: 0; }
        /* A row: the name, the pills, the listing. They share one line while it holds them and wrap
           under each other when it does not; the name keeps a column of its own while it fits. */
        .ps-item { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2) var(--s-5); min-height: 64px; padding: var(--s-3) 0; border-top: 1px solid ${C.rule}; }
        .ps-name { flex: 0 0 auto; min-width: 14em; font-size: var(--t-body); font-weight: 700; color: ${C.ink}; line-height: 1.35; white-space: nowrap; }
        .ps-waiting { color: ${C.inkMute}; }
        .ps-item :global(.rl-pills) { flex: 0 1 auto; min-width: 0; }
        .ps-place { flex: 1 1 14em; min-width: 0; font-size: var(--t-body-2); color: ${C.inkSoft}; line-height: 1.35; overflow-wrap: anywhere; text-wrap: balance; }
        .ps-more { font-size: var(--t-body-2); color: ${C.inkMute}; line-height: var(--lh-body); margin: 0; padding-top: var(--s-3); border-top: 1px solid ${C.rule}; text-wrap: balance; }
        /* Under 1024, as the compact listing card: 16px in, 22px corners, the title a size down; the
           name, the pills and the listing each a line of their own. */
        @media (max-width: 1023.98px) {
          .ps { padding: var(--s-4); border-radius: 22px; }
          .ps-title { font-size: 19px; }
          .ps-item { gap: var(--s-2); min-height: 0; }
          .ps-name { flex: 1 1 100%; min-width: 0; white-space: normal; overflow-wrap: anywhere; }
          .ps-place { flex-basis: 100%; }
        }
        @media (max-width: 344.98px) { .ps { padding: var(--s-3); } }
        @media (min-width: 1920px) {
          .ps-title { font-size: 24px; }
          .ps-item { min-height: 72px; }
          .ps-name { font-size: 17px; }
          .ps-place, .ps-more, .ps-count { font-size: 15px; }
        }
      `}</style>
    </section>
  );
}
