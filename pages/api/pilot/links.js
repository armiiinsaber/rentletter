// /api/pilot/links  The founder office's pilot links (the Checks tab, pages/admin/checks.js).
// Open only to the founder's own session (requireAdmin).
//   GET                                  every link with its sign ups, the newest first
//   POST { action: 'create', company, credits, days, maxSignups }
//   POST { action: 'active', id, active }    switch a link off, or on again
//   POST { action: 'seen', id }              the founder opened a link's sign ups
import { requireAdmin, audit } from '../../../lib/adminAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { logServerError } from '../../../lib/serverLog';
import { PILOT_MIGRATION } from '../../../lib/pilot/store';
import { createLink, listLinks, setActive, markSeen, LINK_DEFAULTS } from '../../../lib/pilot/links';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAdmin(req, res))) return;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Not configured.' });
  const admin = getSupabaseAdminClient();
  const b = req.body || {};
  try {
    if (req.method === 'GET') return res.status(200).json({ migration: PILOT_MIGRATION, defaults: LINK_DEFAULTS, ...(await listLinks(admin)) });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    if (b.action === 'create') {
      const r = await createLink(admin, b);
      if (r.status === 200) await audit(req, 'pilot_link_create', { code: r.body.link.code, credits: r.body.link.credits, days: r.body.link.days, maxSignups: r.body.link.maxSignups });
      return res.status(r.status).json(r.body);
    }
    const id = String(b.id || '');
    if (!UUID.test(id) && !ID.test(id)) return res.status(400).json({ error: 'Bad id.' });
    if (b.action === 'active') {
      const r = await setActive(admin, id, b.active === true);
      if (r.status === 200) await audit(req, 'pilot_link_active', { id, active: b.active === true });
      return res.status(r.status).json(r.body);
    }
    if (b.action === 'seen') { const r = await markSeen(admin, id); return res.status(r.status).json(r.body); }
    return res.status(400).json({ error: 'Nothing to do.' });
  } catch (e) {
    logServerError('[pilot/links]', e, { action: b.action || req.method });
    return res.status(500).json({ error: 'That did not save.' });
  }
}
