// lib/trent/access.js  PURE, shared by the browser and the server. Who sees Trent.
//
//   TRENT_FOR_EVERYONE   THE SWITCH. false: Trent is drawn only for a signed in realtor whose
//                        browser also holds a live founder office session (the check /admin uses,
//                        lib/adminAuth.js isAdmin), and /api/trent answers nobody else. true: every
//                        entitled realtor has Trent, and the shell stops asking the route.
//
// The shell (components/trent/useTrentOn.js) and the route (pages/api/trent.js) both read it here
// and nowhere else. To turn Trent on for everyone, change false to true on the line below.
export const TRENT_FOR_EVERYONE = false;

// Where this browser session keeps the route's answer, per realtor, so a normal realtor's pages
// ask once a session and never again (sessionStorage: gone when the tab closes).
export const trentSeenKey = (userId) => `rl-trent-on:${userId || 'me'}`;
