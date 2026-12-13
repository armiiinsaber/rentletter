// components/verification/useCredits.js  The signed in realtor's credits for Rentletter checks,
// read once through the dashboard adapter (GET /api/verification/credits) and again when asked:
//   const { credits, reload } = useCredits();
//   credits: { ready, balance, granted, used, pilotEndsAt }, or null until the first answer.
// ready is false where db/036-verification.sql has not run and in the sandbox, and then nothing
// of the feature shows.
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { useAdapter } from '../../lib/dashboardAdapter';

export default function useCredits() {
  const adapter = useAdapter();
  const [credits, setCredits] = useState(null);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    try {
      const r = await adapter.fetch('/api/verification/credits');
      const j = r.ok ? await r.json() : null;
      // Drawn as a transition: it can land while a field on the page is being typed in (pages/admin/checks.js).
      if (alive.current && j && typeof j === 'object') startTransition(() => setCredits(j));
    } catch (e) { /* the line and the button stay as they were */ }
  }, [adapter]);
  useEffect(() => { alive.current = true; reload(); return () => { alive.current = false; }; }, [reload]);
  return { credits, reload };
}
