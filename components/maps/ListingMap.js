// components/maps/ListingMap.js
// Where the listing is: one dark map of the building, on the apply page (under the listing's
// details, above the application) and on the realtor's listing page. Never on a dashboard card.
//
// It draws only for a listing whose address the realtor picked (lib/places.js locationOf: a point
// on the map) and only where both public settings are set (GOOGLE_MAPS_KEY, GOOGLE_MAP_ID). Without
// either, nothing is drawn and nothing is left in its place: no frame, no gap.
//
// The frame is the listing card's (components/dashboard/ListingCard.js): the same corner radius, no
// border and the same depth, the full width of its column, 220px tall under 640px and 320px from
// there. Its height is fixed before anything loads, so nothing on the page moves. It is an
// instrument surface (components/theme.js inst), the same near black in the light theme and the dark
// one, and the map asks for the Map ID's dark style in both.
//
// The script loads only when the frame comes near the screen (IntersectionObserver, 400px ahead;
// components/maps/googleMaps.js). Until then, and if the script never arrives or Google refuses the
// key, the frame holds its still face: the pin on the dark surface, with Open in Maps, which works
// with script off.
//
// The map: vector, tilted 55 degrees, zoom 17, centred on the building. One marker, our own: a white
// pin with a soft glow. No other marker, no full screen button, no street view, no map type control.
// On a phone one finger scrolls the page and two fingers move the map (gestureHandling cooperative).
// Open in Maps opens the address in the phone's maps app: Apple Maps on an iPhone, an iPad or a Mac,
// Google Maps elsewhere. Motion is the still face's opacity alone, behind prefers-reduced-motion.
import { useEffect, useRef, useState } from 'react';
import { C, RGB } from '../theme';
import { GOOGLE_MAPS_KEY, GOOGLE_MAP_ID, MAPS_ON, mapsLink } from '../../lib/places';
import { loadGoogleMaps, onMapsRefused } from './googleMaps';

export const MAP_ZOOM = 17;
export const MAP_TILT = 55;
const NEAR = '400px 0px';

// The pin, drawn here and nowhere else: white, with a soft glow. The same drawing is the marker on
// the map and the mark on the still face, so the one takes the other's place without a change.
const PIN_PATH = 'M14 1.5c-6.35 0-11.5 5.03-11.5 11.24 0 7.9 9.6 19.3 10.83 20.72a.88.88 0 0 0 1.34 0C15.9 32.04 25.5 20.64 25.5 12.74 25.5 6.53 20.35 1.5 14 1.5Z';
// White is the plate token, the same in both themes; the eye of the pin is the instrument surface.
const PIN_GLOW = `drop-shadow(0 0 6px rgba(${RGB.plate}, 0.85)) drop-shadow(0 0 18px rgba(${RGB.plate}, 0.45))`;
function Pin() {
  return (
    <svg width="28" height="36" viewBox="0 0 28 36" aria-hidden="true" focusable="false" style={{ display: 'block', overflow: 'visible', filter: PIN_GLOW }}>
      <path d={PIN_PATH} style={{ fill: C.plate }} />
      <circle cx="14" cy="12.6" r="4.1" style={{ fill: C.inst }} />
    </svg>
  );
}
// The marker's own element, made outside React: Google moves it into the map.
function pinElement() {
  const NS = 'http://www.w3.org/2000/svg';
  const el = document.createElement('div');
  el.setAttribute('data-map-pin', '');
  el.style.cssText = 'width:28px;height:36px;pointer-events:none;';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '28'); svg.setAttribute('height', '36'); svg.setAttribute('viewBox', '0 0 28 36'); svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = `display:block;overflow:visible;filter:${PIN_GLOW};`;
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', PIN_PATH); path.style.fill = C.plate;
  const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('cx', '14'); dot.setAttribute('cy', '12.6'); dot.setAttribute('r', '4.1'); dot.style.fill = C.inst;
  svg.appendChild(path); svg.appendChild(dot); el.appendChild(svg);
  return el;
}

// address: the listing's street line (with its unit, as the page shows it). location: lib/places.js
// locationOf(listing), or null. label: what the map is of, for a screen reader.
export default function ListingMap({ address = '', location = null, label = '', style = null }) {
  const frameRef = useRef(null);
  const canvasRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  // still: not near the screen yet · loading · ready · failed (the still face stays)
  const [state, setState] = useState('still');
  const [near, setNear] = useState(false);
  const [apple, setApple] = useState(false);
  const lat = location ? Number(location.latitude) : NaN;
  const lng = location ? Number(location.longitude) : NaN;
  const on = MAPS_ON && Number.isFinite(lat) && Number.isFinite(lng);

  useEffect(() => { setApple(/iPhone|iPad|iPod|Macintosh/.test(window.navigator.userAgent || '')); }, []);

  // Near the screen: only then is the script asked for.
  useEffect(() => {
    if (!on || near) return undefined;
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: NEAR });
    io.observe(el);
    return () => io.disconnect();
  }, [on, near]);

  // The map, once; a new point afterwards moves the map and its pin.
  useEffect(() => {
    if (!on || !near) return undefined;
    if (mapRef.current) {
      mapRef.current.setCenter({ lat, lng });
      if (markerRef.current) markerRef.current.position = { lat, lng };
      return undefined;
    }
    let gone = false;
    setState('loading');
    const stop = onMapsRefused(() => { if (!gone) setState('failed'); });
    (async () => {
      try {
        const maps = await loadGoogleMaps(GOOGLE_MAPS_KEY);
        const [m, mk] = await Promise.all([maps.importLibrary('maps'), maps.importLibrary('marker')]);
        if (gone || !canvasRef.current || mapRef.current) return;
        const map = new m.Map(canvasRef.current, {
          center: { lat, lng }, zoom: MAP_ZOOM, tilt: MAP_TILT, heading: 0,
          mapId: GOOGLE_MAP_ID,
          // The Map ID's dark style, whatever theme the app is in.
          colorScheme: m.ColorScheme ? m.ColorScheme.DARK : 'DARK',
          renderingType: m.RenderingType ? m.RenderingType.VECTOR : 'VECTOR',
          // What shows before the first tiles: the frame's own instrument surface, read as drawn.
          backgroundColor: window.getComputedStyle(frameRef.current || canvasRef.current).backgroundColor,
          // One finger scrolls the page; two fingers move the map.
          gestureHandling: 'cooperative',
          disableDefaultUI: true, fullscreenControl: false, streetViewControl: false, mapTypeControl: false,
          zoomControl: false, rotateControl: false, scaleControl: false, cameraControl: false,
          clickableIcons: false, keyboardShortcuts: false,
        });
        mapRef.current = map;
        markerRef.current = new mk.AdvancedMarkerElement({ map, position: { lat, lng }, content: pinElement(), title: label || address || 'The listing' });
        setState('ready');
      } catch (e) {
        if (!gone) setState('failed');
      }
    })();
    return () => { gone = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, near, lat, lng]);

  if (!on) return null;
  return (
    <section className="lm" data-listing-map="" data-map-state={state} aria-label={label ? `Map of ${label}` : 'Map of the listing'} style={style || undefined}>
      <div className="lm-frame" ref={frameRef}>
        <div className="lm-canvas" ref={canvasRef} data-map-canvas="" />
        <div className="lm-still" aria-hidden="true"><span className="lm-pin"><Pin /></span></div>
        <a className="lm-open" data-open-maps="" href={mapsLink({ address, location }, apple)} target="_blank" rel="noopener noreferrer">Open in Maps</a>
      </div>
      <style jsx>{`
        .lm { display: block; min-width: 0; }
        .lm-frame { position: relative; width: 100%; height: 220px; border-radius: 24px; overflow: hidden; background: ${C.inst}; box-shadow: 0 1px 2px rgba(var(--c-shadow-rgb), 0.05), 0 10px 30px rgba(var(--c-shadow-rgb), 0.06); isolation: isolate; }
        .lm-canvas { position: absolute; inset: 0; }
        .lm[data-map-state='failed'] .lm-canvas { visibility: hidden; }
        .lm-still { position: absolute; inset: 0; display: grid; place-items: center; background: ${C.inst}; pointer-events: none; }
        .lm-pin { display: block; translate: 0 -18px; }
        .lm[data-map-state='ready'] .lm-still { opacity: 0; }
        .lm-open { position: absolute; top: 12px; right: 12px; z-index: 2; display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px; border-radius: 999px; background: ${C.instRaise}; border: 1px solid ${C.instRule}; color: ${C.instInk}; font-size: var(--t-body-2); font-weight: 700; line-height: 1; text-decoration: none; white-space: nowrap; }
        .lm-open:focus-visible { outline: none; box-shadow: 0 0 0 2px ${C.inst}, 0 0 0 4px ${C.instInk}; }
        @media (min-width: 640px) { .lm-frame { height: 320px; } }
        @media (prefers-reduced-motion: no-preference) {
          .lm-still { transition: opacity 240ms ease; }
        }
      `}</style>
    </section>
  );
}
