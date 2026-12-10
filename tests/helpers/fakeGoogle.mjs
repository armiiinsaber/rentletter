// tests/helpers/fakeGoogle.mjs  TEST ONLY. Google Maps and Places, answered inside a walk's browser.
// The app loads one script (components/maps/googleMaps.js: maps.googleapis.com/maps/api/js) and asks
// it for three libraries: places (the address search), maps and marker (the map). fakeGoogle(ctx)
// answers that script request in the browser with the stand in below, which holds a few invented
// Canadian addresses, draws a flat dark surface where a map would be, and keeps a record of every
// call so a walk can read exactly what the app asked for:
//   window.__fakeGoogle = { scripts, src, libs: [...], tokens, searches: [{ input, regions, types,
//     token }], details: [{ id, fields, token }], maps: [{ options, width, height }],
//     markers: [{ position, title, own }], centers: [...] }
// Every other request for a Google map or places host stays stopped by the context's guard
// (tests/helpers/noSupabase.mjs blockSupabase, which must be on the context first). Nothing here
// reaches Google, and nothing here exists in the application.
import { isGoogleMapHost } from './realServices.mjs';

export const FAKE_MAPS_KEY = 'fake-maps-key';
export const FAKE_MAP_ID = 'fake-map-id';
export const FAKE_GOOGLE_ENV = Object.freeze({ NEXT_PUBLIC_GOOGLE_MAPS_KEY: FAKE_MAPS_KEY, NEXT_PUBLIC_GOOGLE_MAP_ID: FAKE_MAP_ID });

// Invented places, shaped as Places (New) answers through the Maps JavaScript API.
const parts = (number, route, city, province, provinceName, postal, extra = []) => [
  { longText: number, shortText: number, types: ['street_number'] },
  { longText: route, shortText: route, types: ['route'] },
  ...extra,
  { longText: city, shortText: city, types: ['locality', 'political'] },
  { longText: provinceName, shortText: province, types: ['administrative_area_level_1', 'political'] },
  { longText: 'Canada', shortText: 'CA', types: ['country', 'political'] },
  { longText: postal, shortText: postal, types: ['postal_code'] },
];
export const FAKE_PLACES = Object.freeze([
  { id: 'ChIJfake88BayToronto', main: '88 Bay Street', rest: 'Toronto, ON, Canada', formatted: '88 Bay St, Toronto, ON M5J 0B5, Canada', lat: 43.64261234567, lng: -79.37761234567, components: parts('88', 'Bay Street', 'Toronto', 'ON', 'Ontario', 'M5J 0B5', [{ longText: 'Old Toronto', shortText: 'Old Toronto', types: ['sublocality_level_1', 'sublocality', 'political'] }]) },
  { id: 'ChIJfake885GeorgiaVancouver', main: '885 West Georgia Street', rest: 'Vancouver, BC, Canada', formatted: '885 W Georgia St, Vancouver, BC V6C 3E8, Canada', lat: 49.2849, lng: -123.1175, components: parts('885', 'West Georgia Street', 'Vancouver', 'BC', 'British Columbia', 'V6C 3E8') },
  { id: 'ChIJfake2150LakeShoreToronto', main: '2150 Lake Shore Boulevard West', rest: 'Etobicoke, Toronto, ON, Canada', formatted: '2150 Lake Shore Blvd W, Toronto, ON M8V 0J1, Canada', lat: 43.6297, lng: -79.4776, components: parts('2150', 'Lake Shore Boulevard West', 'Toronto', 'ON', 'Ontario', 'M8V 0J1') },
]);

// The stand in for the Maps JavaScript API, as the page's own script.
const script = (places) => `(() => {
  const PLACES = ${JSON.stringify(places)};
  const log = window.__fakeGoogle = window.__fakeGoogle || { scripts: 0, src: '', libs: [], tokens: 0, searches: [], details: [], maps: [], markers: [], centers: [] };
  const me = document.currentScript;
  log.scripts += 1; log.src = me ? me.src : '';
  const plain = (v) => JSON.parse(JSON.stringify(v));
  class LatLng { constructor(lat, lng) { this.a = lat; this.b = lng; } lat() { return this.a; } lng() { return this.b; } }
  class Map {
    constructor(el, options) {
      this.el = el; this.options = options;
      el.setAttribute('data-fake-map', '');
      const ground = document.createElement('div'); ground.setAttribute('data-fake-ground', '');
      ground.style.cssText = 'position:absolute;inset:0;background:repeating-linear-gradient(35deg, rgb(24,24,28) 0 34px, rgb(30,30,36) 34px 38px), rgb(20,20,24);';
      el.appendChild(ground);
      const r = el.getBoundingClientRect();
      log.maps.push({ options: plain(options), width: Math.round(r.width), height: Math.round(r.height) });
    }
    setCenter(c) { this.options.center = c; log.centers.push(plain(c)); for (const m of this.markers || []) m.place(); }
  }
  class AdvancedMarkerElement {
    constructor(o) {
      this.map = o.map; this.content = o.content; this.title = o.title; this._position = o.position;
      const holder = document.createElement('div'); holder.setAttribute('data-fake-marker', '');
      holder.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);';
      if (o.content) holder.appendChild(o.content);
      if (o.map) { o.map.el.appendChild(holder); (o.map.markers = o.map.markers || []).push(this); }
      this.holder = holder;
      log.markers.push({ position: plain(o.position), title: o.title || '', own: !!(o.content && o.content.hasAttribute && o.content.hasAttribute('data-map-pin')) });
    }
    place() {}
    get position() { return this._position; }
    set position(p) { this._position = p; log.markers[log.markers.length - 1].position = plain(p); }
  }
  class AutocompleteSessionToken { constructor() { log.tokens += 1; this.n = log.tokens; } }
  class Place {
    constructor(p, token) { this.p = p; this.token = token; }
    async fetchFields(request) {
      log.details.push({ id: this.p.id, fields: plain(request.fields), token: this.token });
      this.id = this.p.id; this.formattedAddress = this.p.formatted; this.addressComponents = this.p.components; this.location = new LatLng(this.p.lat, this.p.lng);
      return { place: this };
    }
  }
  const AutocompleteSuggestion = {
    async fetchAutocompleteSuggestions(request) {
      const token = request.sessionToken ? request.sessionToken.n : null;
      log.searches.push({ input: request.input, regions: plain(request.includedRegionCodes || null), types: plain(request.includedPrimaryTypes || null), token });
      const q = String(request.input || '').toLowerCase();
      const hits = PLACES.filter((p) => p.main.toLowerCase().startsWith(q) || (q.length >= 3 && p.main.toLowerCase().includes(q)));
      return { suggestions: hits.map((p) => ({ placePrediction: { placeId: p.id, text: { text: p.main + ', ' + p.rest }, mainText: { text: p.main }, secondaryText: { text: p.rest }, toPlace: () => new Place(p, token) } })) };
    },
  };
  const LIBS = {
    maps: { Map, ColorScheme: { DARK: 'DARK', LIGHT: 'LIGHT', FOLLOW_SYSTEM: 'FOLLOW_SYSTEM' }, RenderingType: { VECTOR: 'VECTOR', RASTER: 'RASTER', UNINITIALIZED: 'UNINITIALIZED' } },
    marker: { AdvancedMarkerElement },
    places: { AutocompleteSuggestion, AutocompleteSessionToken, Place },
  };
  window.google = window.google || {};
  window.google.maps = { importLibrary: async (name) => { log.libs.push(name); return LIBS[name]; }, LatLng };
  const ready = me ? new URL(me.src).searchParams.get('callback') : '';
  if (ready && typeof window[ready] === 'function') window[ready]();
})();`;

// Answers the Maps script in this context. guard: what blockSupabase(ctx) answered, so the request
// counts as kept in the browser. places: the addresses the search knows (FAKE_PLACES).
export async function fakeGoogle(ctx, guard, { places = FAKE_PLACES } = {}) {
  await ctx.route((url) => isGoogleMapHost(url.hostname) && url.hostname === 'maps.googleapis.com' && url.pathname === '/maps/api/js', (route) => {
    if (guard) guard.answered(route.request());
    return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: script(places) });
  });
}
// What the app asked Google for on this page so far, or null before the script has run.
export const googleLog = (page) => page.evaluate(() => (window.__fakeGoogle ? JSON.parse(JSON.stringify(window.__fakeGoogle)) : null));
