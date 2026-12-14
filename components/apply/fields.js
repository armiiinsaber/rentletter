// components/apply/fields.js
// The tenant form primitives, shared by /apply/[token] and the profile pages' edit forms. On the
// realtor tokens: the label at --t-eyebrow with no colon, a 44px bordered input at 16px (no iOS
// zoom), the hint and the error at --t-body-2. Classes come from ProfileStyles
// (components/tenant/ProfileFacts.js), which every page that mounts these renders once.
import { useId, useState, useEffect, useRef } from 'react';
import { C } from '../theme';
import { noWidow } from '../../lib/typeset';
import { cardTap } from '../../lib/motion';
import { NumberInput } from '../ui';
import { MONTHS, dayChoices, yearChoices, partsFromIso, isoFromParts, changePart } from './birthDate';

const Label = ({ children, required, htmlFor }) => (
  <label htmlFor={htmlFor} className="mp-label" style={{ display: 'block' }}>{children}{required && <span aria-hidden="true" style={{ marginLeft: 4 }}>*</span>}</label>
);
const Under = ({ error, hint }) => (error
  ? <div role="alert" className="mp-alert" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(error)}</div>
  : hint ? <div className="mp-note" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(hint)}</div> : null);

// autoComplete, enterKeyHint and field (the input's data-field, so a page can focus one field by
// its name) are optional: left out, the input is as it always was.
// format 'money' or 'count': the field shows the number as it is typed, with its separators and,
// for money, the dollar sign, and opens the number pad on a phone (components/ui.js NumberInput,
// lib/numberFormat.js); onChange still gets the plain number. under: a quiet line below the hint.
// maxLength: the most characters the field takes (a name's part, lib/tenantProfile.js NAME_MAX).
export function Field({ label, value, onChange, onBlur, placeholder, type = 'text', required, error, hint, inputMode, autoComplete, enterKeyHint, field, format = null, under = null, maxLength }) {
  const id = useId();
  const shared = { id, autoComplete, enterKeyHint, maxLength, 'data-field': field, placeholder, onBlur, 'aria-required': required || undefined, 'aria-invalid': error ? true : undefined, className: 'mp-input', style: { marginTop: 'var(--gap-line)', borderColor: error ? C.danger : undefined } };
  return (
    <div>
      <Label required={required} htmlFor={id}>{label}</Label>
      {format
        ? <NumberInput {...shared} money={format === 'money'} value={value == null ? '' : String(value)} onChange={onChange} />
        : <input {...shared} type={type} inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} />}
      <Under error={error} hint={hint} />
      {under && !error ? <div className="mp-note" data-field-under={field || ''} style={{ marginTop: 'var(--gap-line)' }}>{noWidow(under)}</div> : null}
    </div>
  );
}

// The date of birth: three real selects in one row, Month, Day and Year, so a phone opens its own
// wheel. Nothing is chosen at first. value and onChange speak the one string the forms have always
// kept, YYYY-MM-DD, which is '' until all three are chosen (components/apply/birthDate.js); the
// date still never leaves the device (lib/applyAge.js). youngestAge: the youngest age the form's
// age rule admits, which the newest year on offer follows. onBlur fires when the focus leaves the
// three, not as it moves between them.
export function DobField({ label, value, onChange, onBlur, required, error, hint, youngestAge = 18 }) {
  const id = useId();
  const [parts, setParts] = useState(() => partsFromIso(value));
  const held = isoFromParts(parts);
  // The page put another date here, or took it away: the selects follow it.
  useEffect(() => { if ((value || '') !== held && (value || held)) setParts(partsFromIso(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const row = useRef(null);
  const change = (key) => (e) => { const next = changePart(parts, key, e.target.value); setParts(next); onChange(isoFromParts(next)); };
  const left = (e) => {
    if (!onBlur) return;
    if (e.relatedTarget && row.current && row.current.contains(e.relatedTarget)) return;
    // A phone's wheel closes without naming where the focus goes: look once it has landed.
    setTimeout(() => { if (row.current && !row.current.contains(document.activeElement)) onBlur(); }, 0);
  };
  const years = yearChoices(new Date().getFullYear(), youngestAge);
  const shared = (key, name) => ({ 'data-dob': key, 'aria-label': name, 'aria-required': required || undefined, 'aria-invalid': error ? true : undefined, value: parts[key], onChange: change(key), 'data-empty': parts[key] ? undefined : '', className: 'mp-input mp-select', style: { borderColor: error ? C.danger : undefined } });
  return (
    <div>
      <label id={`${id}-l`} htmlFor={`${id}-m`} className="mp-label" style={{ display: 'block' }}>{label}{required && <span aria-hidden="true" style={{ marginLeft: 4 }}>*</span>}</label>
      <div ref={row} role="group" aria-labelledby={`${id}-l`} data-field="dateOfBirth" className="mp-dob" onBlur={left} style={{ marginTop: 'var(--gap-line)' }}>
        <select id={`${id}-m`} autoComplete="bday-month" {...shared('month', 'Month of birth')}>
          <option value="">Month</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select autoComplete="bday-day" {...shared('day', 'Day of birth')}>
          <option value="">Day</option>
          {dayChoices(parts.month, parts.year).map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select autoComplete="bday-year" {...shared('year', 'Year of birth')}>
          <option value="">Year</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <Under error={error} hint={hint} />
    </div>
  );
}

export function Textarea({ label, value, onChange, placeholder }) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={3} className="mp-input"
        style={{ marginTop: 'var(--gap-line)', padding: 'var(--s-3)', resize: 'vertical', lineHeight: 'var(--lh-body)' }} />
    </div>
  );
}

export function SelectField({ label, value, onChange, options, field, hint }) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <select id={id} data-field={field} value={value} onChange={(e) => onChange(e.target.value)} className="mp-input" style={{ marginTop: 'var(--gap-line)', appearance: 'none', cursor: 'pointer' }}>
        {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
      </select>
      <Under hint={hint} />
    </div>
  );
}

export function ToggleField({ label, value, onChange }) {
  return (
    // The whole row is the target: the switch, its words and the gap between them.
    <div data-tap-card="" onClick={cardTap(() => onChange(!value))} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, cursor: 'pointer' }}>
      <button type="button" role="switch" aria-checked={!!value} aria-label={label} onClick={() => onChange(!value)}
        style={{ width: 44, height: 24, background: value ? C.ink : C.rule, border: 'none', borderRadius: 12, position: 'relative', cursor: 'pointer', padding: 0, flexShrink: 0 }}>
        <span style={{ position: 'absolute', top: 2, left: value ? 22 : 2, width: 20, height: 20, borderRadius: '50%', background: C.paper }} />
      </button>
      <span className="mp-value" style={{ marginTop: 0, cursor: 'pointer', textWrap: 'balance' }}>{noWidow(label)}</span>
    </div>
  );
}
