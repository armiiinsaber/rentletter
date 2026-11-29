// /api/admin/crm — the founder CRM's only route. Session-checked server-side on every call.
//   GET                                  → { brokerages, leads, notes, pins, prospectFields, generatedAt }
//   POST { action: 'save_lead', ...fields }         → upsert (id present = edit, incl. stage moves)
//   POST { action: 'delete_lead', id }
//   POST { action: 'save_brokerage', ...fields }
//   POST { action: 'delete_brokerage', id }          (leads stay, unlinked)
//   POST { action: 'add_note', leadId | brokerageId, body }   (append-only)
//   POST { action: 'delete_note', id }
//   POST { action: 'save_prospect', id, ...fields }  the prospect fields of db/027 on one record:
//        category, priority, status, fit, screening_tool, contacts, reach, next_step
// Pre-migration: every call answers 503 { code: 'migration_missing', migration: 'db/crm.sql' }.
// Before db/027 has run the CRM works as it did: pins is null, prospectFields is false, and
// save_prospect answers 503 { code: 'prospects_missing' }.
import { requireAdmin, audit } from '../../../lib/adminAuth';
import { readAll, saveLead, deleteLead, saveBrokerage, deleteBrokerage, addNote, deleteNote } from '../../../lib/crmStore';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { logServerError } from '../../../lib/serverLog';

const UUID = /^[0-9a-f-]{36}$/i;
const PROSPECT_MIGRATION = 'db/027-office-updates-and-prospects.sql';

// ── the prospect fields (db/027), validated against the same vocabularies as its checks ──
export const CATEGORIES = ['A', 'B', 'C', 'D'];
export const STATUSES = ['to_contact', 'intro_drafted', 'talking', 'parked', 'watch'];
// Where a status puts a record on the board, as db/027 placed the list. A status change moves the
// stage only while the stage is still the one the old status put it in: a stage the founder set
// on the board stays.
export const STAGE_OF = { to_contact: 'new', intro_drafted: 'new', talking: 'contacted', parked: 'follow_up_later', watch: 'set_aside' };
const NO_TABLE = (e) => e && (e.code === '42P01' || /relation .* does not exist|could not find the table/i.test(e.message || ''));
const NO_COLUMN = (e) => e && (e.code === '42703' || e.code === 'PGRST204' || /column .* does not exist|could not find the '.*' column/i.test(e.message || ''));
class ProspectsMissing extends Error { constructor() { super('Run db/027 in Supabase to add the prospect fields.'); this.code = 'prospects_missing'; } }
// A value the prospect fields do not take: a 400 naming it, never logged as a server error.
class Refused extends Error { constructor(m) { super(m); this.code = 'refused'; } }
const text = (v, max) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); if (s.length > max) throw new Refused(`That field needs ${max} characters or fewer.`); return s || null; };

export function prospectPatchFrom(body) {
  const p = {};
  if ('category' in body) { const c = body.category == null || body.category === '' ? null : String(body.category); if (c !== null && !CATEGORIES.includes(c)) throw new Refused('Unknown category.'); p.category = c; }
  if ('status' in body) { const s = body.status == null || body.status === '' ? null : String(body.status); if (s !== null && !STATUSES.includes(s)) throw new Refused('Unknown status.'); p.status = s; }
  if ('priority' in body) {
    const raw = body.priority == null || body.priority === '' ? null : Number(body.priority);
    if (raw !== null && !(Number.isInteger(raw) && raw >= 1 && raw <= 999)) throw new Refused('A priority needs to be a whole number from 1 to 999.');
    p.priority = raw;
  }
  if ('fit' in body) p.fit = text(body.fit, 600);
  if ('screening_tool' in body) p.screening_tool = text(body.screening_tool, 160);
  if ('reach' in body) p.reach = text(body.reach, 200);
  if ('next_step' in body) p.next_step = text(body.next_step, 600);
  if ('contacts' in body) {
    if (body.contacts != null && !Array.isArray(body.contacts)) throw new Refused('Contacts needs a list.');
    const list = (body.contacts || []).map((c) => ({ name: text(c?.name, 120), role: text(c?.role, 160) })).filter((c) => c.name || c.role);
    if (list.some((c) => !c.name)) throw new Refused('A contact needs a name.');
    if (list.length > 12) throw new Refused('A record needs 12 contacts or fewer.');
    p.contacts = list.length ? list : null;
  }
  return p;
}

async function saveProspect(id, body) {
  const sb = getSupabaseAdminClient();
  const patch = prospectPatchFrom(body);
  const cur = await sb.from('crm_leads').select('id, stage, status').eq('id', id).maybeSingle();
  if (cur.error) { if (NO_COLUMN(cur.error)) throw new ProspectsMissing(); throw new Error(cur.error.message); }
  if (!cur.data) throw new Refused('Lead not found.');
  const now = new Date().toISOString();
  if ('status' in patch && patch.status && patch.status !== cur.data.status && cur.data.stage === (STAGE_OF[cur.data.status] || 'new') && STAGE_OF[patch.status] !== cur.data.stage) {
    patch.stage = STAGE_OF[patch.status]; patch.stage_changed_at = now;
  }
  patch.updated_at = now;
  const r = await sb.from('crm_leads').update(patch).eq('id', id).select().single();
  if (r.error) { if (NO_COLUMN(r.error)) throw new ProspectsMissing(); throw new Error(r.error.message); }
  return r.data;
}

// The pinned notes (db/027): null before the table exists.
async function readPins() {
  const r = await getSupabaseAdminClient().from('crm_pinned_notes').select('id, body, created_at').order('created_at', { ascending: true });
  if (r.error) { if (NO_TABLE(r.error)) return null; throw new Error(r.error.message); }
  return r.data || [];
}
// Whether db/027's columns exist: the rows say so; with no rows, one probe.
async function prospectFieldsOn(leads) {
  if (leads.length) return leads.some((l) => 'priority' in l);
  const r = await getSupabaseAdminClient().from('crm_leads').select('priority').limit(1);
  if (r.error) { if (NO_COLUMN(r.error)) return false; throw new Error(r.error.message); }
  return true;
}

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAdmin(req, res))) return;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return res.status(503).json({ error: 'Database not configured.' });
  const action = req.method === 'GET' ? 'read' : req.body?.action;
  try {
    if (req.method === 'GET') {
      const all = await readAll();
      const [pins, prospectFields] = await Promise.all([readPins(), prospectFieldsOn(all.leads)]);
      return res.status(200).json({ ...all, pins, prospectFields, generatedAt: new Date().toISOString() });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body || {};
    const id = b.id != null ? String(b.id) : null;
    if (['delete_lead', 'delete_brokerage', 'delete_note', 'save_prospect'].includes(action) && !UUID.test(id || '')) return res.status(400).json({ error: 'Bad id.' });
    switch (action) {
      case 'save_lead': { const lead = await saveLead(b); if (!b.id) await audit(req, 'crm_lead_created', { id: lead.id }); return res.status(200).json({ ok: true, lead }); }
      case 'delete_lead': await deleteLead(id); await audit(req, 'crm_lead_deleted', { id }); return res.status(200).json({ ok: true });
      case 'save_brokerage': return res.status(200).json({ ok: true, brokerage: await saveBrokerage(b) });
      case 'delete_brokerage': await deleteBrokerage(id); await audit(req, 'crm_brokerage_deleted', { id }); return res.status(200).json({ ok: true });
      case 'add_note': return res.status(200).json({ ok: true, note: await addNote({ leadId: b.leadId, brokerageId: b.brokerageId, body: b.body }) });
      case 'delete_note': await deleteNote(id); return res.status(200).json({ ok: true });
      case 'save_prospect': return res.status(200).json({ ok: true, lead: await saveProspect(id, b) });
      default: return res.status(400).json({ error: 'Unknown action.' });
    }
  } catch (e) {
    if (e?.code === 'migration_missing') return res.status(503).json({ error: e.message, code: 'migration_missing', migration: 'db/crm.sql' });
    if (e?.code === 'prospects_missing') return res.status(503).json({ error: e.message, code: 'prospects_missing', migration: PROSPECT_MIGRATION });
    if (e?.code === 'refused') return res.status(400).json({ error: e.message });
    logServerError('[admin/crm]', e, { action });
    return res.status(e?.message && /required|empty|Unknown|not found|needs/i.test(e.message) ? 400 : 500).json({ error: e?.message || 'Action failed.' });
  }
}
