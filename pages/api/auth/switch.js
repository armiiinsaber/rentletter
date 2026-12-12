// /api/auth/switch  One login, two sides, and the button that moves between them with no second
// password (lib/tenantAccount.js, the two sides of one login).
//
//   GET                    -> { tenant, realtor }: the sides this request may switch to. It speaks
//                             only of the sessions the request itself holds: tenant is true for a
//                             realtor whose login owns a tenant profile, realtor is true for a
//                             tenant whose login is a realtor's too.
//   POST { to: 'tenant' }  asked with the realtor's session: the tenant's cookie is set for the
//                             profile that login owns   -> { ok, next: '/my-application' }
//   POST { to: 'realtor' } asked with the tenant's session: nothing is opened. With the realtor
//                             session of the same login in this browser -> { ok, next: '/dashboard' };
//                             with none, or another login's, the realtor's door -> { ok, next: '/signin' }
//
// A request with no session at all is answered 401, to GET as well, and a side the login does not
// have 403. A tenant only login never reaches the realtor side: the shared check refuses its
// session, and the tenant's cookie alone opens nothing here. Nothing here writes as a realtor:
// the one thing it can set is the tenant's own cookie, for the profile the same login owns, so the
// route is named in the entitlement scan as not a realtor write
// (tests/routes/entitlementScan.test.mjs NOT_A_REALTOR_WRITE): a realtor whose product is locked
// still reaches their own tenant profile.
import { getSupabaseServerClient, isSupabaseConfigured } from '../../../lib/supabase/server';
import { realtorUser } from '../../../lib/realtorSession';
import { sessionProfile } from '../../../lib/tenantProfileStore';
import { sidesOffered, tenantSideOf, openTenantSession, COPY } from '../../../lib/tenantAccount';
import { logServerError } from '../../../lib/serverLog';

export const SWITCH_COPY = Object.freeze({ none: 'Please sign in first.', noSide: 'This account has no other side to switch to.' });

export function createHandler({ sides = sidesOffered, tenantOf = tenantSideOf, open = openTenantSession } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
      // The realtor's session, through the shared check (a tenant only login is refused there), and
      // the tenant's own cookie.
      let realtor = null; let tenant = null;
      if (isSupabaseConfigured()) { try { realtor = await realtorUser(getSupabaseServerClient(req, res)); } catch (e) { realtor = null; } }
      try { tenant = await sessionProfile(req); } catch (e) { tenant = null; }
      if (!realtor && !tenant) return res.status(401).json({ error: SWITCH_COPY.none });
      if (req.method === 'GET') return res.status(200).json(await sides({ realtor, tenant }));
      const to = req.body && req.body.to;
      if (to === 'tenant') {
        if (!realtor) return res.status(401).json({ error: SWITCH_COPY.none });
        const profile = await tenantOf(realtor);
        if (!profile) return res.status(403).json({ error: SWITCH_COPY.noSide });
        // The tenant's cookie already open for this profile is kept as it is.
        if (!tenant || tenant.id !== profile.id) await open(res, profile, { proved: false });
        return res.status(200).json({ ok: true, next: '/my-application' });
      }
      if (to === 'realtor') {
        if (!tenant) return res.status(401).json({ error: SWITCH_COPY.none });
        if (!(await sides({ realtor, tenant })).realtor) return res.status(403).json({ error: SWITCH_COPY.noSide });
        const same = !!realtor && realtor.id === tenant.authUserId;
        return res.status(200).json({ ok: true, next: same ? '/dashboard' : '/signin' });
      }
      return res.status(400).json({ error: COPY.failed });
    } catch (e) {
      logServerError('[auth/switch]', e, {});
      return res.status(503).json({ error: COPY.failed });
    }
  };
}
export default createHandler();
