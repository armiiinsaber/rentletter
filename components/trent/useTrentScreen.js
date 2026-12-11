// components/trent/useTrentScreen.js
// How a page tells Trent what is on it (lib/trent/registry.js). The page calls the hook on every
// render with whether its screen is on view and the screen as it is in that render; the registry
// reads the latest one when it is asked, so each value and each setter is the current one.
//   useTrentScreen(open && !done, { route, title, step, fields, actions });
//   useTrentScreen(ready, { ... }, { base: true });   a page's own screen, under any sheet's
// While active is false, or once the page is gone, nothing of it is registered. Registered by the
// listing form (components/listings/ListingSetupModal.js) and by the dashboard's Listings and
// Pipeline views (components/dashboard/HomeView.js), the page's own screen.
import { useEffect, useRef } from 'react';
import { registerScreen } from '../../lib/trent/registry';

export function useTrentScreen(active, screen, { base = false } = {}) {
  const ref = useRef(screen);
  ref.current = screen;
  useEffect(() => {
    if (!active) return undefined;
    return registerScreen(() => ref.current, { base });
  }, [active, base]);
}
