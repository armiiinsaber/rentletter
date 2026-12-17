// tests/helpers/lanes.mjs  Which lane each browser walk runs in (scripts/walk-lanes.mjs). The route
// walks (tests/routes/*Webkit.test.mjs) run in three lanes at once, each lane one walk at a time with
// its own turn (tests/helpers/devServer.mjs), its own shared build (tests/helpers/fakeBuild.mjs)
// and its walks' own servers and ports; the split keeps the lanes about as long as each other.
//   TOGETHER   the walks whose checks are about timing (the back swipe's rounds, the taps, the edge
//              drags, the zoom), in one lane together, so the other lanes are the only load beside them
//   SHARED     walks that share a server's port and folder: one lane
//   AFTER      a walk that could not be made reliable beside another lane runs alone after the
//              lanes (none today)
// A walk file not named here runs in lane b. tests/lanes.test.mjs holds the rules.
// The split, from the serial run's turns in WebKit on 2026-11-26 (1043s in all): lane a 521s, lane
// b 522s, each lane besides paying its one build (about 20s). The dark walk (feat/dark-mode) and
// the phone's floating surfaces (fix/phone-standalone) joined lane a; the phone's shell
// (fix/phone-shell) joined lane b, the shorter one by then. The listing photos walk
// (listing-details-photos, about 50s an engine) joined lane a, the shorter one by 60s or more. The
// installed app's touch walk (native-feel) joined lane a, the shorter one by 20s or more. The phone
// shell walk's top bar scan (native-feel) made lane b the longer one by 31s in WebKit and 53s in
// Chrome, so the reconsider walk (about 20s an engine) moved to lane a (edge-swipe-flake). The
// document viewer's zoom (document-zoom) joined lane b, the shorter one by 6 to 23s. The two walks of
// the listing feedback work (listing-feedback: the realtor's side, and the tenant's) joined lane b,
// where a new walk file goes. The two walks of the tenant accounts (tenant-accounts: the account
// from sign up to sign out everywhere with the realtor's side, and the apply page) joined lane b.
// The listing form's photos first walk (photos-first) joined lane b, where a new walk file goes.
// That left lane b the longer one by about 260s (974s to 711s in WebKit on 2026-12-10), so the
// landlord page's dates wherever the landlord is (report-dates, a short walk) joined lane a.
// That gate measured lane a 717s and lane b 972s in WebKit, 714s and 985s in Chrome: lane b about
// 215s under the 1200s ceiling. Before anything was added (address-map), three short walks moved
// from lane b to lane a, about 100s in all: the tenant accounts' apply page (about 43s an engine),
// the listing form's photos first (about 41s) and the profile and Circle layout (about 15s), which
// leaves the lanes within about 60s of each other. The address search and the map
// (address-map: tests/routes/addressMapWebkit.test.mjs, with a build of its own for its fake Google
// settings) then joined lane a, where a new walk file goes.
// Trent's walk (trent-build-1: tests/routes/trentWebkit.test.mjs, about 110s an engine) joined lane
// a, the shorter one by 7s in WebKit and 29s in Chrome on 2026-12-10 (887s and 894s, 882s and
// 911s), and the listing photos walk (about 50s an engine) moved from lane a to lane b, which
// leaves the lanes within about 60s of each other.
// Trent's walk grew with trent-build-2 (the ears, the dashboard, the bubble, every failure line, a
// screen reader's button and the character's moments: about 185s an engine, from about 110s). The
// lanes before it were 915s and 924s in WebKit, 904s and 935s in Chrome (2026-12-11), so the
// landlord page's dates and the profile and Circle layout (two short walks, about 35s together)
// moved from lane a to lane b, which leaves the lanes within about 60s of each other.
// polish-signin-buttons added two walk files: the evening (tests/routes/eveningWebkit.test.mjs, port
// 3209: the server in UTC with its clock moved, the browser in Toronto, about 35s an engine) in
// lane a, and the tenant profile's polish (tests/routes/tenantPolishWebkit.test.mjs, port 3210, about
// 28s an engine) in lane b, where the accounts walk also grew by the two doors and the switch.
// verification-build made the lanes three. The last gate on two lanes measured 1071s and 1011s in
// WebKit, 1051s and 1042s in Chrome (2026-12-12): about 2080s of turns in all, which two lanes can
// only hold at about 1040s each, 160s under the 1200s ceiling, with six walks still to come. Lane a
// keeps the walks about timing and the short ones beside them; lane c took Trent, the address map,
// photos first, the accounts' apply page and the reconsider walk from lane a, and the phone shell,
// the document zoom, the two feedback walks, the listing photos and the tenant profile's polish from
// lane b; the evening stayed in lane a. Measured on three lanes: 719s, 702s and 689s in WebKit,
// 728s, 703s and 712s in Chrome, every walk passing with the counts it had, about 470s under the
// ceiling. A new walk file goes in whichever lane a run shows shortest.
// The same build added three walks of the Rentletter check, one a lane so the lanes stay level:
// the realtor's request (tests/routes/verifyRequestWebkit.test.mjs, port 3211) in lane a, the
// founder's queue with the result and the landlord's report (verifyOfficeWebkit, port 3212) in
// lane b, and the tenant's consent (verifyTenantWebkit, port 3213) in lane c.
// edit-check-copy added three walks of the edit check on a credit report, one a lane again so the
// lanes stay level: a clean report (tests/routes/editCheckCleanWebkit.test.mjs, port 3214) in
// lane a, an edited one with Ask for a fresh download (editCheckFreshWebkit, port 3215) in lane b,
// and a photo (editCheckPhotoWebkit, port 3216) in lane c.
// name-and-birthdate added one walk: the name in two fields and the date of birth in three selects
// (tests/routes/nameBirthWebkit.test.mjs, port 3217, about 17s in WebKit and 47s in Chrome). With
// it in lane c the lanes measured 707s, 709s and 742s in WebKit and 742s, 765s and 810s in Chrome
// (2026-12-14), lane c the longest by 68s in Chrome, so it runs in lane a, the shortest in both.
// tour-story-prescreen added two walks: Before you apply (tests/routes/prescreenWebkit.test.mjs,
// port 3222, about 24s in WebKit and 112s in Chrome) in lane c, and the Verification section on a
// real applicant (verificationWebkit, port 3223, about 14s and 73s) in lane b. With them the lanes
// measured 740s, 755s and 752s in WebKit and 805s, 861s and 915s in Chrome (2026-12-16), lane c
// the longest by 110s in Chrome, so the edit check's photo walk (about 11s and 40s) and the
// reconsider walk (about 21s and 23s) moved from lane c to lane a, the shortest in both.
// contact-privacy added two walks: the footer of every public page (tests/routes/footerWebkit.test.mjs,
// port 3224, about 30s an engine) and the Terms and Privacy line (termsLineWebkit, port 3225, about
// 15s). Its first gate measured 760s, 755s and 768s in WebKit and 849s, 855s and 863s in Chrome with
// the footer walk in lane a, while the taps walk in lane a stopped at its first check after 15s of
// its usual 60 to 80s; with the taps walk whole, lane a would run about 60s past the others, so the
// footer walk runs in lane b and the Terms line walk in lane c.
// source-check added one walk: the founder's panel, the realtor's item and the switch
// (tests/routes/sourceCheckWebkit.test.mjs, port 3226, with a server of its own,
// tests/helpers/fakeSourceCheckServer.mjs, about 28s in WebKit and 85s in Chrome) in lane a. Its
// gate measured 799s, 784s and 774s in WebKit and 992s, 887s and 868s in Chrome (2026-12-17),
// lane a the longest by 124s in Chrome, so the name and birth date walk (about 18s and 47s) moved
// from lane a to lane c, the shortest in both.
export const LANES = Object.freeze({
  a: Object.freeze([
    'backWebkit', 'tapsWebkit', 'edgeWebkit', 'zoomWebkit',
    'pillsWebkit', 'appWebkit', 'homeWebkit', 'wordmarkWebkit', 'resetWebkit', 'darkWebkit', 'phoneBarWebkit', 'touchWebkit',
    'eveningWebkit',
    'verifyRequestWebkit',
    'editCheckCleanWebkit',
    'pilotWebkit',
    'editCheckPhotoWebkit', 'reconsiderWebkit',
    'sourceCheckWebkit',
  ]),
  b: Object.freeze([
    'onePlaceWebkit', 'wideWebkit', 'shellWebkit', 'nativeWebkit', 'listingsDeskWebkit', 'revealWebkit', 'doorRolloutWebkit',
    'mlsWebkit', 'docsFirstWebkit', 'brandKitWebkit', 'logoWebkit', 'fitWebkit',
    'doorWebkit', 'integrityWebkit', 'billingOffWebkit', 'officeWebkit', 'partiesWebkit', 'creditWebkit', 'dashboardWebkit',
    'applyWebkit', 'accountsWebkit',
    'reportDatesWebkit', 'profileCircleWebkit',
    'verifyOfficeWebkit',
    'editCheckFreshWebkit',
    'sampleWebkit',
    'screeningWebkit',
    'verificationWebkit',
    'footerWebkit',
  ]),
  c: Object.freeze([
    'trentWebkit', 'addressMapWebkit', 'photosFirstWebkit', 'accountsApplyWebkit',
    'phoneShellWebkit', 'docZoomWebkit', 'feedbackWebkit', 'feedbackTenantWebkit', 'photosWebkit',
    'tenantPolishWebkit',
    'verifyTenantWebkit',
    'tourWebkit',
    'prescreenWebkit',
    'termsLineWebkit',
    'nameBirthWebkit',
  ]),
});
export const AFTER = Object.freeze([]);
export const TOGETHER = Object.freeze(['backWebkit', 'tapsWebkit', 'edgeWebkit', 'zoomWebkit']);
export const SHARED = Object.freeze([['brandKitWebkit', 'docsFirstWebkit']]);
export const FALLBACK = 'b';
const nameOf = (file) => String(file).split('/').pop().replace(/\.test\.mjs$/, '');
// The lane of a walk file: 'a', 'b', 'c', or 'after'.
export function laneOf(file) {
  const name = nameOf(file);
  if (AFTER.includes(name)) return 'after';
  for (const [lane, names] of Object.entries(LANES)) if (names.includes(name)) return lane;
  return FALLBACK;
}
