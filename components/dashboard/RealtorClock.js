// components/dashboard/RealtorClock.js
// The clock a realtor's screens read their dates on: the realtor's province (lib/dates.js: Ontario
// in America/Toronto, British Columbia in America/Vancouver, anything else Toronto). The shell
// (components/dashboard/DashShell.js) provides it from the profile, and every date a realtor
// screen draws is formatted with it, so the server (UTC in production) and the realtor's browser,
// wherever it is, draw the same day at any hour. Never the clock of the machine that renders.
//   <RealtorClock.Provider value={profile.province}>   useProvince() -> the province, or null
import { createContext, useContext } from 'react';

export const RealtorClock = createContext(null);
export const useProvince = () => useContext(RealtorClock);
