// components/tenant/NameJobSheet.js
// The Edit button beside the name and the job line on the tenant's card
// (components/tenant/ProfileCard.js) opens this sheet: First name, Last name, Job title and
// Employer, the four things the top of the card says. Saving goes through the route every edit
// uses (POST /api/tenant/profile update-facts, the whole draft, handed in as save), and the full
// name is rebuilt from the first and the last as every other save does (lib/tenantProfile.js
// joinName here, withName on the server). No save goes through without a first name. One sheet
// (components/Sheet.js): a bottom sheet on a phone, a centred dialog from 1024px.
import { startTransition, useEffect, useState } from 'react';
import Sheet from '../Sheet';
import { Field } from '../apply/fields';
import { Pending } from '../brand/Loader';
import { noWidow } from '../../lib/typeset';
import { joinName, splitFullName } from '../../lib/tenantProfile';

export const NAME_JOB = Object.freeze({
  title: 'Your name and work', line: 'Write your name the way it appears on your ID.',
  first: 'First name', last: 'Last name', job: 'Job title', employer: 'Employer',
  save: 'Save', cancel: 'Cancel', need: 'Add your first name to save.', needLast: 'Add your last name to save.', failed: 'Could not save just now. Please try again.',
});
const has = (v) => v != null && String(v).trim() !== '';

export default function NameJobSheet({ open, facts, email, save, onClose }) {
  const start = () => {
    const f = facts || {};
    const parts = has(f.firstName) || has(f.lastName) ? { firstName: f.firstName || '', lastName: f.lastName || '' } : splitFullName(f.fullName || '');
    return { firstName: parts.firstName || '', lastName: parts.lastName || '', jobTitle: f.jobTitle || '', employer: f.employer || '' };
  };
  const [draft, setDraft] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Each opening starts from what the profile holds now.
  useEffect(() => { if (open) { setDraft(start()); setError(''); setBusy(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch) => { setDraft((d) => ({ ...d, ...patch })); setError(''); };
  const was = start();
  const dirty = ['firstName', 'lastName', 'jobTitle', 'employer'].some((k) => String(draft[k] || '').trim() !== String(was[k] || '').trim());
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    if (!has(draft.firstName)) { setError(NAME_JOB.need); return; }
    // Both parts, as the apply form asks. A name stored whole as one word is not rewritten: the
    // sheet opens on it and waits for the last name before it saves.
    if (!has(draft.lastName)) { setError(NAME_JOB.needLast); return; }
    setBusy(true); setError('');
    const f = facts || {};
    const firstName = draft.firstName.trim(); const lastName = draft.lastName.trim(); const employer = draft.employer.trim();
    try {
      await save({ ...f, email, firstName, lastName, fullName: joinName(firstName, lastName), jobTitle: draft.jobTitle.trim(), employer, ...(f.employmentType === 'self-employed' ? { businessName: employer } : {}) });
      // Drawn as a transition, so an answer landing in the middle of a key never puts a field back.
      startTransition(() => { setBusy(false); onClose({ saved: true }); });
    } catch (err) { startTransition(() => { setError((err && err.message) || NAME_JOB.failed); setBusy(false); }); }
  };
  return (
    <Sheet open={open} onClose={() => onClose({ saved: false })} label={NAME_JOB.title} dirty={dirty} busy={busy} maxWidth={520}>
      <form className="nj" data-name-job="" noValidate onSubmit={submit}>
        <h2 className="mp-h2" data-sheet-drag="">{NAME_JOB.title}</h2>
        <p className="mp-p">{noWidow(NAME_JOB.line)}</p>
        <div className="nj-two">
          <Field label={NAME_JOB.first} field="firstName" value={draft.firstName} onChange={(v) => set({ firstName: v })} autoComplete="given-name" enterKeyHint="next" required />
          <Field label={NAME_JOB.last} field="lastName" value={draft.lastName} onChange={(v) => set({ lastName: v })} autoComplete="family-name" enterKeyHint="next" required />
        </div>
        <Field label={NAME_JOB.job} field="jobTitle" value={draft.jobTitle} onChange={(v) => set({ jobTitle: v })} autoComplete="organization-title" enterKeyHint="next" />
        <Field label={NAME_JOB.employer} field="employer" value={draft.employer} onChange={(v) => set({ employer: v })} autoComplete="organization" enterKeyHint="done" />
        {error && <p role="alert" className="mp-alert" data-name-job-error="">{noWidow(error)}</p>}
        <div className="nj-actions">
          <button type="submit" className="mp-btn mp-btn-red" data-name-job-save="" disabled={busy}><Pending busy={busy} label="Saving" tone="red">{NAME_JOB.save}</Pending></button>
          <button type="button" className="mp-link" data-name-job-cancel="" disabled={busy} onClick={() => onClose({ saved: false })}>{NAME_JOB.cancel}</button>
        </div>
      </form>
      <style jsx global>{`
        .nj { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-card); padding: var(--s-2) var(--s-4) var(--s-4); }
        .nj > .mp-p { margin-top: calc(-1 * var(--s-2)); }
        .nj-two { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-card); }
        @media (min-width: 480px) { .nj-two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
        .nj-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); margin-top: var(--s-1); }
        .nj-actions .mp-btn { width: auto; flex: 1 1 160px; }
      `}</style>
    </Sheet>
  );
}
