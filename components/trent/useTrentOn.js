// components/trent/useTrentOn.js
// Is Trent on for this realtor in this browser? (lib/trent/access.js). With the switch thrown
// (TRENT_FOR_EVERYONE) it is, and nothing is asked. Until then the route is asked once a browser
// session (POST /api/trent { action: 'on' }): the answer is kept in this page's memory and in
// sessionStorage under the realtor's id, so no later page of the session asks again. A browser
// that signs in to the founder office after its dashboard was open sees Trent in its next tab.
// Never in the sandbox (the demo adapter has no such route), and never on the server's render:
// the first paint is the dashboard without Trent, as it is for everyone else.
import { useEffect, useState } from 'react';
import { realAdapter } from '../../lib/dashboardAdapter';
import { TRENT_FOR_EVERYONE, trentSeenKey } from '../../lib/trent/access';

const known = new Map(); // realtor id -> true | false | Promise<boolean>

function ask(adapter, userId) {
  const held = known.get(userId);
  if (held !== undefined) return Promise.resolve(held);
  const key = trentSeenKey(userId);
  try { const seen = window.sessionStorage.getItem(key); if (seen === '1' || seen === '0') { known.set(userId, seen === '1'); return Promise.resolve(seen === '1'); } } catch (e) { /* no storage: this page's memory alone */ }
  const asking = adapter.fetch('/api/trent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'on' }) })
    .then(async (r) => { const j = await r.json().catch(() => ({})); return { settled: r.ok, on: r.ok && j.on === true }; })
    .catch(() => ({ settled: false, on: false }))
    .then(({ settled, on }) => {
      // An answer is kept for the session; a failed request is not, so the next page asks again.
      if (settled) { known.set(userId, on); try { window.sessionStorage.setItem(key, on ? '1' : '0'); } catch (e) { /* this page's memory alone */ } } else known.delete(userId);
      return on;
    });
  known.set(userId, asking);
  return asking;
}

export function useTrentOn(adapter, userId) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!userId || adapter !== realAdapter) { setOn(false); return undefined; }
    if (TRENT_FOR_EVERYONE) { setOn(true); return undefined; }
    let live = true;
    ask(adapter, userId).then((v) => { if (live) setOn(!!v); });
    return () => { live = false; };
  }, [adapter, userId]);
  return on;
}
