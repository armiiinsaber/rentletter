// components/maps/AddressField.js
// The listing form's Address field (components/listings/ListingSetupModal.js). Where the two public
// Google settings are set (lib/places.js MAPS_ON) it is an address search: the realtor types, a
// list of Canadian street addresses opens under the field, and a pick fills the street line and
// hands the form where it is (lib/places.js parsePlace: city, province, postal code, the point on
// the map, the place id). With either setting missing it is the plain text field it always was, the same
// markup, and nothing here runs.
//
// The list is ours, in the form's own look, never Google's widget: Places (New) through the Maps
// JavaScript API's data calls (AutocompleteSuggestion, Place.fetchFields). A search and its pick
// share one session token, so they cost one session; a new token starts after each pick. Canada
// only (includedRegionCodes), street addresses only (includedPrimaryTypes). The script loads the
// first time the realtor types three characters, never with the form.
//
// The realtor is never held up by it. Whatever is typed stays in the field and saves as typed:
// when Google finds nothing, cannot be reached or refuses the key, the list simply does not open.
//
// A combobox for the keyboard and a screen reader (ARIA 1.2, a list that does not fill the field
// on its own): Down and Up move through the suggestions, Enter picks the one that is marked, Escape
// closes the list and leaves the form open, Tab moves on. The count is said when it changes.
// The list is drawn from spans, so it can sit inside the field's own label, as the form's fields do.
import { useEffect, useRef, useState } from 'react';
import { C, SH } from '../theme';
import { GOOGLE_MAPS_KEY, MAPS_ON, parsePlace } from '../../lib/places';
import { loadGoogleMaps } from './googleMaps';

export const SEARCH_FROM = 3;      // characters before the first search
export const SEARCH_WAIT_MS = 180; // after the last key
export const SEARCH_MAX = 5;       // suggestions shown
const TYPES = ['street_address', 'premise', 'subpremise'];

// onChange(text): the realtor typed. onPick({ address, location }): the realtor picked a
// suggestion (location null when the place carries no point in Canada). The rest goes to the input.
// trent: the id Trent knows the field by (components/trent), written as data-trent on the field and
// its suggestions together, so both are ringed when Trent points at the address. Trent never fills it.
export default function AddressField({ id, value, onChange, onPick, onBlur, placeholder = '', className = '', invalid = false, describedBy = undefined, trent = undefined }) {
  const on = MAPS_ON;
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [said, setSaid] = useState('');
  const placesRef = useRef(null);  // the places library, once loaded
  const tokenRef = useRef(null);   // the session a search and its pick share
  const askedRef = useRef(0);      // the latest search; an older answer is dropped
  const timerRef = useRef(null);
  const liveRef = useRef(true);
  useEffect(() => { liveRef.current = true; return () => { liveRef.current = false; clearTimeout(timerRef.current); }; }, []);

  const listRef = useRef(null);
  // The list in view when it opens: on a phone the keyboard leaves little room under the field.
  useEffect(() => { if (open && listRef.current && listRef.current.scrollIntoView) listRef.current.scrollIntoView({ block: 'nearest' }); }, [open, items.length]);

  const close = () => { setOpen(false); setActive(-1); };
  const search = async (text) => {
    const asked = ++askedRef.current;
    try {
      if (!placesRef.current) placesRef.current = await (await loadGoogleMaps(GOOGLE_MAPS_KEY)).importLibrary('places');
      const places = placesRef.current;
      if (!tokenRef.current) tokenRef.current = new places.AutocompleteSessionToken();
      const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: text, includedRegionCodes: ['ca'], includedPrimaryTypes: TYPES, language: 'en', region: 'ca', sessionToken: tokenRef.current });
      if (!liveRef.current || asked !== askedRef.current) return;
      const found = (suggestions || []).map((s) => s && s.placePrediction).filter(Boolean).slice(0, SEARCH_MAX).map((p) => ({
        key: String(p.placeId || ''),
        main: String((p.mainText && p.mainText.text) || (p.text && p.text.text) || ''),
        rest: String((p.secondaryText && p.secondaryText.text) || ''),
        prediction: p,
      })).filter((p) => p.key && p.main);
      setItems(found); setActive(-1); setOpen(found.length > 0);
      setSaid(found.length ? `${found.length} ${found.length === 1 ? 'address' : 'addresses'} found. Use the arrow keys to choose one.` : 'No address found. It saves as typed.');
    } catch (e) {
      // Google could not be reached, or refused: the field is a text field, and what is typed stays.
      if (liveRef.current && asked === askedRef.current) { setItems([]); close(); }
    }
  };
  const typed = (text) => {
    onChange(text);
    clearTimeout(timerRef.current);
    if (!on) return;
    if (text.trim().length < SEARCH_FROM) { askedRef.current++; setItems([]); close(); setSaid(''); return; }
    timerRef.current = setTimeout(() => search(text.trim()), SEARCH_WAIT_MS);
  };
  const pick = async (item) => {
    clearTimeout(timerRef.current); askedRef.current++;
    close(); setItems([]);
    // The street line at once, so the field never waits; where it is follows with the details.
    onPick({ address: item.main, location: null, pending: true });
    try {
      const place = item.prediction.toPlace();
      await place.fetchFields({ fields: ['id', 'formattedAddress', 'addressComponents', 'location'] });
      const parsed = parsePlace(place);
      if (liveRef.current) { onPick(parsed ? { address: parsed.address, location: parsed.location, from: item.main } : { address: item.main, location: null, from: item.main }); setSaid(parsed && parsed.location ? `${parsed.address} chosen.` : ''); }
    } catch (e) {
      if (liveRef.current) onPick({ address: item.main, location: null, from: item.main });
    }
    // The pick ended the session: the next search starts a new one.
    tokenRef.current = null;
  };
  const onKeyDown = (e) => {
    if (!on) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      if (!open) { setOpen(true); setActive(e.key === 'ArrowDown' ? 0 : items.length - 1); return; }
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % items.length : (a <= 0 ? items.length : a) - 1));
      return;
    }
    // Enter picks the marked suggestion; with none marked it is the form's own Enter (the next field).
    if (e.key === 'Enter' && open && active >= 0 && items[active]) { e.preventDefault(); e.stopPropagation(); pick(items[active]); return; }
    // Escape closes the list alone: the form behind it stays open.
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); if (e.nativeEvent && e.nativeEvent.stopImmediatePropagation) e.nativeEvent.stopImmediatePropagation(); close(); }
  };

  if (!on) {
    return <input id={id} data-address-field="" data-trent={trent} type="text" inputMode="text" autoComplete="street-address" enterKeyHint="next" autoCapitalize="words" value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} placeholder={placeholder} className={className} aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy} />;
  }
  const listId = `${id}-list`;
  return (
    <span className="af" data-address-search="" data-trent={trent} data-open={open ? 'true' : 'false'}>
      {/* The browser's own address list is off here: two lists under one field would cover each other. */}
      <input id={id} data-address-field="" type="text" inputMode="text" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="next" autoCapitalize="words"
        role="combobox" aria-autocomplete="list" aria-expanded={open ? 'true' : 'false'} aria-controls={listId} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        value={value} onChange={(e) => typed(e.target.value)} onKeyDown={onKeyDown}
        onFocus={() => { if (items.length) setOpen(true); }}
        onBlur={(e) => { close(); if (onBlur) onBlur(e); }}
        placeholder={placeholder} className={className} aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy} />
      <span id={listId} ref={listRef} role="listbox" aria-label="Addresses" className="af-list" hidden={!open}>
        {items.map((item, i) => (
          // The press is kept from the field, so the field keeps the focus and the keyboard stays up.
          <span key={item.key} id={`${listId}-${i}`} role="option" aria-selected={i === active ? 'true' : 'false'} className="af-option" data-address-option=""
            onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)}
            onClick={(e) => { e.preventDefault(); pick(item); }}>
            <span className="af-main">{item.main}</span>
            {item.rest ? <span className="af-rest">{item.rest}</span> : null}
          </span>
        ))}
        {/* Google asks for its name beside its suggestions wherever they show without its map. */}
        <span className="af-by" aria-hidden="true">Powered by Google</span>
      </span>
      <span className="af-said" role="status" aria-live="polite">{said}</span>
      <style jsx>{`
        .af { position: relative; display: block; }
        .af-list { position: absolute; left: 0; right: 0; top: calc(100% + 6px); z-index: 30; display: block; padding: 6px; background: ${C.card}; border: 1px solid ${C.ruleDark}; border-radius: var(--card-radius); box-shadow: ${SH.raised}; max-height: 320px; overflow-y: auto; overscroll-behavior: contain; }
        .af-list[hidden] { display: none; }
        .af-option { display: flex; flex-direction: column; justify-content: center; gap: 2px; min-height: 52px; padding: 6px 10px; border-radius: 8px; cursor: pointer; min-width: 0; }
        .af-option[aria-selected='true'] { background: ${C.paperDeep}; }
        .af-main, .af-rest { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
        .af-main { font-size: var(--t-body); font-weight: 600; color: ${C.ink}; line-height: 1.3; }
        .af-rest { font-size: var(--t-body-2); font-weight: 400; color: ${C.inkMute}; line-height: 1.3; }
        .af-by { display: block; padding: 6px 10px 2px; font-size: 12px; font-weight: 500; color: ${C.inkMute}; line-height: 1.3; text-align: right; white-space: nowrap; }
        .af-said { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0; }
      `}</style>
    </span>
  );
}
