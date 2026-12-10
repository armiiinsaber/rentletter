// components/maps/googleMaps.js  BROWSER ONLY. The one place the Google Maps script is loaded:
// once a page, the first time something asks for it (the listing form's address field when it is
// typed in, a map when it comes near the screen), never with the page itself.
//   loadGoogleMaps(key)  -> a promise of google.maps (its importLibrary is what callers use)
//   onMapsRefused(fn)    -> fn is called if Google refuses the key (gm_authFailure); returns a
//                           function that stops listening
// The key is the public one (lib/places.js GOOGLE_MAPS_KEY), restricted at Google to this site and
// to the two services used here. A failed load can be tried again: nothing is remembered of it.
const SRC = 'https://maps.googleapis.com/maps/api/js';
const READY = '__rlGoogleMapsReady';

let pending = null;
let refused = false;
const listeners = new Set();

export function loadGoogleMaps(key) {
  if (typeof window === 'undefined' || !key) return Promise.reject(new Error('Google Maps is not set up.'));
  if (window.google && window.google.maps && typeof window.google.maps.importLibrary === 'function') return Promise.resolve(window.google.maps);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => { pending = null; script.remove(); try { delete window[READY]; } catch (e) { window[READY] = undefined; } reject(new Error('The Google Maps script did not load.')); };
    window[READY] = () => { if (window.google && window.google.maps) resolve(window.google.maps); else fail(); };
    // Google calls this by name when it refuses the key; each map then keeps its still frame.
    window.gm_authFailure = () => { refused = true; for (const fn of [...listeners]) { try { fn(); } catch (e) { /* a listener's own error */ } } };
    script.src = `${SRC}?key=${encodeURIComponent(key)}&v=weekly&loading=async&language=en&region=CA&callback=${READY}`;
    script.async = true;
    script.dataset.googleMaps = '';
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return pending;
}

export function onMapsRefused(fn) {
  if (refused) { fn(); return () => {}; }
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
