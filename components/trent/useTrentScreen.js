// components/trent/useTrentScreen.js
// How a page tells Trent what is on it (lib/trent/registry.js). The page calls the hook on every
// render with whether its screen is on view and the screen as it is in that render; the registry
// reads the latest one when it is asked, so each value and each setter is the current one.
//   useTrentScreen(open && !done, { route, title, step, fields, actions });
// While active is false, or once the page is gone, nothing of it is registered. Registered by the
// listing form alone in this build (components/listings/ListingSetupModal.js).
import { useEffect, useRef } from 'react';
import { registerScreen } from '../../lib/trent/registry';

export function useTrentScreen(active, screen) {
  const ref = useRef(screen);
  ref.current = screen;
  useEffect(() => {
    if (!active) return undefined;
    return registerScreen(() => ref.current);
  }, [active]);
}
