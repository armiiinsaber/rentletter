// /api/admin/updates  The founder office's Updates log (db/027-office-updates-and-prospects.sql,
// public.office_updates). Founder only: the same admin session check as /api/admin/crm
// (requireAdmin) on every call, then the service role client. Nothing here is public.
//   GET                                -> { exists, updates: [{ id, created_at, title, body }], generatedAt }
//                                         newest first; before db/027 has run, exists is false
//   POST { action: 'add', text }       -> { ok, update }  the first line is the title, the rest the body
//   POST { action: 'delete', id }      -> { ok }
// A write before db/027 has run answers 503 { code: 'migration_missing', migration }.
import { randomUUID } from 'node:crypto';
import { requireAdmin, audit } from '../../../lib/adminAuth';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { logServerError } from '../../../lib/serverLog';

export const MIGRATION = 'db/027-office-updates-and-prospects.sql';
export const TITLE_MAX = 200;
export const BODY_MAX = 8000;
const UUID = /^[0-9a-f-]{36}$/i;
const MISSING = (e) => e && (e.code === '42P01' || /relation .* does not exist|could not find the table/i.test(e.message || ''));
class Missing extends Error { constructor() { super('Run db/027 in Supabase to turn on updates.'); this.code = 'migration_missing'; } }
class Refused extends Error { constructor(m) { super(m); this.code = 'refused'; } }
const check = (res) => { if (res.error) { if (MISSING(res.error)) throw new Missing(); throw new Error(res.error.message); } return res.data; };

// What was pasted: the first line that holds anything is the title, every line after it the body
// (blank lines between paragraphs kept as one, the rest trimmed). Null body when nothing follows.
export function splitUpdate(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((l) => l.trim());
  if (first < 0) return { title: '', body: null };
  const title = lines[first].trim().replace(/\s+/g, ' ');
  const body = lines.slice(first + 1).map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, body: body || null };
}

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAdmin(req, res))) return;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return res.status(503).json({ error: 'Database not configured.' });
  const action = req.method === 'GET' ? 'read' : req.body?.action;
  const sb = getSupabaseAdminClient();
  try {
    if (req.method === 'GET') {
      try {
        const updates = check(await sb.from('office_updates').select('id, created_at, title, body').order('created_at', { ascending: false }).limit(500));
        return res.status(200).json({ exists: true, updates: updates || [], generatedAt: new Date().toISOString() });
      } catch (e) {
        if (e?.code === 'migration_missing') return res.status(200).json({ exists: false, updates: [], migration: MIGRATION, generatedAt: new Date().toISOString() });
        throw e;
      }
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body || {};
    if (action === 'add') {
      const { title, body } = splitUpdate(b.text);
      if (!title) throw new Refused('Paste something first: the first line becomes the title.');
      if (title.length > TITLE_MAX) throw new Refused(`The first line is the title: keep it to ${TITLE_MAX} characters.`);
      if (body && body.length > BODY_MAX) throw new Refused(`Keep the update to ${BODY_MAX} characters after the title.`);
      const update = check(await sb.from('office_updates').insert({ id: randomUUID(), title, body }).select('id, created_at, title, body').single());
      await audit(req, 'office_update_added', { id: update.id });
      return res.status(200).json({ ok: true, update });
    }
    if (action === 'delete') {
      const id = String(b.id || '');
      if (!UUID.test(id)) return res.status(400).json({ error: 'Bad id.' });
      check(await sb.from('office_updates').delete().eq('id', id));
      await audit(req, 'office_update_deleted', { id });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    if (e?.code === 'migration_missing') return res.status(503).json({ error: e.message, code: 'migration_missing', migration: MIGRATION });
    if (e?.code === 'refused') return res.status(400).json({ error: e.message });
    logServerError('[admin/updates]', e, { action });
    return res.status(500).json({ error: 'That didn’t save.' });
  }
}
