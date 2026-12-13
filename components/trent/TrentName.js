// components/trent/TrentName.js
// The helper's name, on the realtor's profile page (components/dashboard/ProfileEditorBody.js draws
// it under Brokerage): one field in a card of its own, shown only where Trent is on
// (useTrentOn.js), so every other realtor's profile page is as it was. Trent by default. 1 to 24
// letters, numbers, spaces and apostrophes, the letters of any alphabet, accents included
// (lib/trent/rules.js cleanAssistantName, checked again in the route; db/033 made the column and
// db/034 lets it hold such letters). It saves as the page's other fields do: on leaving the field, through
// /api/profile/update, with a muted Saved beside the label for two seconds. A name that does not
// pass is said under the field and nothing is sent. Before db/033 has run the route answers that
// the column was skipped: the field says the name could not be kept, and the name stays Trent.
import { startTransition, useEffect, useRef, useState } from 'react';
import { C } from '../theme';
import { useAdapter } from '../../lib/dashboardAdapter';
import { cleanAssistantName, nameOf, DEFAULT_NAME, NAME_MAX, NAME_ERROR } from '../../lib/trent/rules';
import { useTrentOn } from './useTrentOn';

export const NAME_NOTE = 'What you call your voice helper.';
export const NAME_NOT_KEPT = 'This name could not be saved yet.';

export default function TrentName({ profile, onSaved, inputStyle }) {
  const adapter = useAdapter();
  const on = useTrentOn(adapter, profile && profile.id);
  const [value, setValue] = useState(nameOf(profile));
  const [saved, setSaved] = useState(nameOf(profile));
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!on) return null;
  const save = async () => {
    const typed = value.trim();
    // Left empty: the default again.
    const named = typed ? cleanAssistantName(typed) : { ok: true, value: DEFAULT_NAME };
    if (!named.ok) { setError(NAME_ERROR); return; }
    setError(''); setValue(named.value);
    if (named.value === saved) return;
    try {
      const r = await adapter.fetch('/api/profile/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assistant_name: named.value }) });
      const j = await r.json().catch(() => ({}));
      // A name with an accent or in another alphabet, before db/034 has run: the database still
      // holds the first rule (plain letters) and refuses it. The same line as before db/033.
      if ((!r.ok || j.error) && /[^\x20-\x7e]/.test(named.value) && /assistant_name/.test(String(j.error || ''))) { setError(NAME_NOT_KEPT); setValue(saved); return; }
      if (!r.ok || j.error) { startTransition(() => setError(j.error || 'Could not save. Please try again.')); return; }
      if (Array.isArray(j.skipped) && j.skipped.includes('assistant_name')) { setError(NAME_NOT_KEPT); setValue(saved); return; }
      // Drawn as a transition: the realtor may be typing in the next field of the profile by now
      // (pages/admin/checks.js answered).
      startTransition(() => { setSaved(named.value); if (j.profile && onSaved) onSaved(j.profile); setFlash(true); }); clearTimeout(timer.current); timer.current = setTimeout(() => setFlash(false), 2000);
    } catch (e) { startTransition(() => setError('Could not save. Please try again.')); }
  };
  return (
    <section className="rl-card pe-card" aria-labelledby="pe-helper" data-profile-group="helper">
      <h2 id="pe-helper" className="pe-h">Voice helper</h2>
      <div className="pe-grid">
        <div className="pe-field">
          <label htmlFor="profile-field-assistant_name" className="pe-label">Name{flash ? <span role="status" className="pe-saved">Saved</span> : null}</label>
          <input id="profile-field-assistant_name" type="text" autoComplete="off" autoCapitalize="words" spellCheck={false} maxLength={NAME_MAX} value={value} onChange={(e) => { setValue(e.target.value); if (error) setError(''); }} onBlur={save}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} placeholder={DEFAULT_NAME} style={inputStyle} aria-invalid={error ? 'true' : undefined} aria-describedby="profile-field-assistant_name-note" data-assistant-name="" />
          <div id="profile-field-assistant_name-note" className="pe-note" role={error ? 'alert' : undefined} style={error ? { color: C.danger } : undefined} data-assistant-name-note="">{error || NAME_NOTE}</div>
        </div>
      </div>
    </section>
  );
}
