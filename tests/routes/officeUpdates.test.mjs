// The founder office's Updates log and the prospect fields of the CRM (pages/api/admin/updates.js,
// pages/api/admin/crm.js, pages/admin/updates.js, components/admin/ProspectList.js,
// db/027-office-updates-and-prospects.sql), on the fake stack:
//   · both routes answer only the admin session, with the same guard as the CRM;
//   · a paste is split into its title (the first line) and its body (the rest);
//   · the log reads newest first, adds and deletes, and before db/027 has run says so and nothing throws;
//   · the prospect fields are validated against the same words as db/027's checks, a status change
//     moves the board stage only while the stage is still the one the old status gave it;
//   · before db/027 the CRM reads as it did: no pins, no prospect fields, and a write says so;
//   · the list sorts by priority (1 first, none last) and filters by category and status.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from '../helpers/fakeStack.mjs';

const updates = await import('../../pages/api/admin/updates.js');
const crm = await import('../../pages/api/admin/crm.js');
const L = await import('../../components/admin/ProspectList.js');
const { createAdminSession } = await import('../../lib/adminAuth.js');
const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const SQL = src('db/027-office-updates-and-prospects.sql');

const uuid = (n) => `0000000${n}-0000-4000-8000-00000000000${n}`;
const lead = (n, over = {}) => ({ id: uuid(n), name: `Lead ${n}`, brokerage_id: null, email: null, phone: null, instagram: null, source: 'other', referred_by: null, stage: 'new', stage_changed_at: '2026-11-01T15:00:00Z', demo_at: null, follow_up_at: null, follow_up_email_sent: false, follow_up_email_sent_at: null, created_at: '2026-11-01T15:00:00Z', updated_at: '2026-11-01T15:00:00Z', ...over });
const prospectCols = { category: null, fit: null, screening_tool: null, contacts: null, reach: null, next_step: null, status: null, priority: null };
const world = ({ after = true, log = true } = {}) => {
  const t = {
    crm_brokerages: [], crm_notes: [],
    crm_leads: [
      lead(1, { name: 'Shervin', stage: 'contacted' }),
      lead(2, { name: 'Property.ca', ...(after ? { ...prospectCols, category: 'B', priority: 1, status: 'to_contact', updated_at: '2026-11-20T15:00:00Z' } : {}) }),
      lead(3, { name: 'Qterra', stage: 'follow_up_later', ...(after ? { ...prospectCols, category: 'A', priority: 10, status: 'parked' } : {}) }),
    ],
  };
  if (after) { for (const l of t.crm_leads) Object.assign(l, { ...prospectCols, ...l }); t.crm_pinned_notes = [{ id: uuid(9), body: 'First call question.', created_at: '2026-11-28T15:00:00Z' }]; }
  if (log) t.office_updates = [{ id: uuid(5), created_at: '2026-11-26T15:00:00Z', title: 'Older', body: null }, { id: uuid(6), created_at: '2026-11-28T15:00:00Z', title: 'Prospect list loaded', body: 'Twelve are in.' }];
  return t;
};
async function call(route, t, { method = 'POST', body = null, signedIn = true, absentColumns = [] } = {}) {
  process.env.ADMIN_PASSWORD = 'made-up-for-this-test-only';
  const s = installFakeStack({ tables: t, absentColumns });
  try {
    const cookie = signedIn ? `rl_admin=${encodeURIComponent(await createAdminSession())}` : '';
    const res = fakeRes(); await route(fakeReq({ method, body, headers: cookie ? { cookie } : {} }), res);
    return { code: res.code, body: res.body };
  } finally { s.restore(); }
}

test('a paste: the first line that holds anything is the title, the rest the body', () => {
  const { splitUpdate } = updates;
  assert.deepEqual(splitUpdate('Prospect list loaded\n12 prospects are in.\nProperty.ca is first.'), { title: 'Prospect list loaded', body: '12 prospects are in.\nProperty.ca is first.' });
  assert.deepEqual(splitUpdate('\n\n  Title   with  spaces  \r\n\r\n\r\n\r\nBody after blank lines.  \n'), { title: 'Title with spaces', body: 'Body after blank lines.' });
  assert.deepEqual(splitUpdate('Only a title'), { title: 'Only a title', body: null });
  assert.deepEqual(splitUpdate('A\nOne\n\n\n\nTwo'), { title: 'A', body: 'One\n\nTwo' }, 'blank lines between paragraphs kept as one');
  assert.deepEqual(splitUpdate('   \n  '), { title: '', body: null });
  assert.deepEqual(splitUpdate(null), { title: '', body: null });
});

test('both routes answer only the admin session, the CRM route\'s own guard', async () => {
  for (const [name, route] of [['updates', updates.default], ['crm', crm.default]]) {
    for (const method of ['GET', 'POST']) {
      const r = await call(route, world(), { method, body: { action: 'add', text: 'x' }, signedIn: false });
      assert.equal(r.code, 401, `${name} ${method} without the session`);
    }
  }
  const guard = /if \(!\(await requireAdmin\(req, res\)\)\) return;/;
  assert.match(src('pages/api/admin/updates.js'), guard); assert.match(src('pages/api/admin/crm.js'), guard);
  assert.match(src('pages/api/admin/updates.js'), /import \{ requireAdmin, audit \} from '\.\.\/\.\.\/\.\.\/lib\/adminAuth';/);
  assert.match(src('pages/admin/updates.js'), /if \(!\(await isAdmin\(req\)\)\) return \{ redirect: \{ destination: '\/admin\?next=\/admin\/updates'/);
});

test('the log: newest first, a paste added, a delete, and the checks on what is pasted', async () => {
  const t = world();
  const read = await call(updates.default, t, { method: 'GET' });
  assert.equal(read.code, 200); assert.equal(read.body.exists, true);
  assert.deepEqual(read.body.updates.map((u) => u.title), ['Prospect list loaded', 'Older'], 'newest first');
  const added = await call(updates.default, t, { body: { action: 'add', text: 'Coffee booked\nThursday at 10 with the office manager.' } });
  assert.equal(added.code, 200);
  assert.deepEqual({ title: added.body.update.title, body: added.body.update.body }, { title: 'Coffee booked', body: 'Thursday at 10 with the office manager.' });
  assert.match(added.body.update.id, /^[0-9a-f-]{36}$/, 'a real id, so the delete route takes it');
  assert.equal(t.office_updates.length, 3);
  assert.equal((await call(updates.default, t, { body: { action: 'add', text: '  \n ' } })).code, 400, 'nothing pasted');
  assert.equal((await call(updates.default, t, { body: { action: 'add', text: 'x'.repeat(201) } })).code, 400, 'a title over 200 characters');
  assert.equal((await call(updates.default, t, { body: { action: 'add', text: `Title\n${'x'.repeat(8001)}` } })).code, 400, 'a body over 8000 characters');
  assert.equal((await call(updates.default, t, { body: { action: 'delete', id: 'not-an-id' } })).code, 400);
  const del = await call(updates.default, t, { body: { action: 'delete', id: added.body.update.id } });
  assert.equal(del.code, 200); assert.deepEqual(t.office_updates.map((u) => u.title), ['Older', 'Prospect list loaded']);
  assert.equal((await call(updates.default, t, { body: { action: 'what' } })).code, 400);
  // The page asks before deleting, and splits the body into paragraphs, never a forced break.
  assert.match(src('pages/admin/updates.js'), /if \(!window\.confirm\(`Delete “\$\{u\.title\}”\? This cannot be undone\.`\)\) return;/);
  assert.doesNotMatch(src('pages/admin/updates.js'), /white-space: pre/);
});

test('before db/027 the Updates tab reads one quiet line, and a write says so', async () => {
  const t = world({ log: false });
  const read = await call(updates.default, t, { method: 'GET' });
  assert.equal(read.code, 200); assert.equal(read.body.exists, false); assert.deepEqual(read.body.updates, []);
  const add = await call(updates.default, t, { body: { action: 'add', text: 'A title' } });
  assert.equal(add.code, 503); assert.equal(add.body.code, 'migration_missing'); assert.equal(add.body.migration, 'db/027-office-updates-and-prospects.sql');
  assert.match(src('pages/admin/updates.js'), /<p className="ad-quiet up-missing" data-updates-missing="">Run db\/027 in Supabase to turn on updates\.<\/p>/);
});

test('the CRM before db/027: the records as before, no pins, no prospect fields, and save_prospect says so', async () => {
  const t = world({ after: false });
  const read = await call(crm.default, t, { method: 'GET' });
  assert.equal(read.code, 200);
  assert.equal(read.body.leads.length, 3); assert.equal(read.body.pins, null); assert.equal(read.body.prospectFields, false);
  const save = await call(crm.default, t, { body: { action: 'save_prospect', id: uuid(2), status: 'talking' }, absentColumns: ['status', 'category', 'priority'] });
  assert.equal(save.code, 503); assert.equal(save.body.code, 'prospects_missing');
  // With no rows at all, one probe tells.
  const empty = { crm_brokerages: [], crm_notes: [], crm_leads: [] };
  assert.equal((await call(crm.default, empty, { method: 'GET', absentColumns: ['priority'] })).body.prospectFields, false);
  assert.equal((await call(crm.default, empty, { method: 'GET' })).body.prospectFields, true);
});

test('the CRM after db/027: pins, the fields, and a status that moves the board only when the board agreed', async () => {
  const t = world();
  const read = await call(crm.default, t, { method: 'GET' });
  assert.equal(read.body.prospectFields, true); assert.deepEqual(read.body.pins.map((p) => p.body), ['First call question.']);
  // To contact (New on the board) to Talking: the card moves to Contacted.
  let r = await call(crm.default, t, { body: { action: 'save_prospect', id: uuid(2), status: 'talking', next_step: '  Book   the demo. ', contacts: [{ name: 'Blair Anderson', role: 'Broker of Record' }, { name: ' George ', role: '' }] } });
  assert.equal(r.code, 200);
  assert.deepEqual([r.body.lead.status, r.body.lead.stage, r.body.lead.next_step], ['talking', 'contacted', 'Book the demo.']);
  assert.deepEqual(r.body.lead.contacts, [{ name: 'Blair Anderson', role: 'Broker of Record' }, { name: 'George', role: null }]);
  // The founder books the demo on the board; a later status change leaves that stage alone.
  t.crm_leads.find((l) => l.id === uuid(2)).stage = 'demo_booked';
  r = await call(crm.default, t, { body: { action: 'save_prospect', id: uuid(2), status: 'parked' } });
  assert.deepEqual([r.body.lead.status, r.body.lead.stage], ['parked', 'demo_booked']);
  // Every vocabulary checked, every refusal a 400 naming it.
  for (const [body, why] of [[{ category: 'E' }, /Unknown category/], [{ status: 'To contact' }, /Unknown status/], [{ priority: 0 }, /whole number/], [{ priority: 2.5 }, /whole number/], [{ contacts: [{ role: 'No name' }] }, /needs a name/], [{ contacts: 'Blair' }, /needs a list/], [{ fit: 'x'.repeat(601) }, /600 characters or fewer/]]) {
    const x = await call(crm.default, t, { body: { action: 'save_prospect', id: uuid(3), ...body } });
    assert.equal(x.code, 400, JSON.stringify(body)); assert.match(x.body.error, why);
  }
  assert.equal((await call(crm.default, t, { body: { action: 'save_prospect', id: 'nope', status: 'talking' } })).code, 400);
  assert.equal((await call(crm.default, t, { body: { action: 'save_prospect', id: uuid(7), status: 'talking' } })).code, 400, 'a record that is not there');
  // Clearing: an empty priority and category are null, not zero.
  r = await call(crm.default, t, { body: { action: 'save_prospect', id: uuid(3), priority: '', category: '', contacts: [] } });
  assert.deepEqual([r.body.lead.priority, r.body.lead.category, r.body.lead.contacts], [null, null, null]);
});

test('one vocabulary: the list, the route and db/027\'s checks name the same categories and statuses', () => {
  const sqlList = (name) => [...SQL.split(`CONSTRAINT ${name} CHECK`)[1].split(');')[0].matchAll(/'([A-Za-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(sqlList('crm_leads_category_known'), ['A', 'B', 'C', 'D']);
  assert.deepEqual(L.CATEGORIES.map((c) => c.key), crm.CATEGORIES); assert.deepEqual(crm.CATEGORIES, sqlList('crm_leads_category_known'));
  assert.deepEqual(L.STATUSES.map((s) => s.key), crm.STATUSES); assert.deepEqual(crm.STATUSES, sqlList('crm_leads_status_known'));
  assert.deepEqual(L.CATEGORIES.map((c) => `${c.key} ${c.label}`), ['A Rent guarantee PMs', 'B Leasing brokerages and teams', 'C Condo PMs for investors', 'D Later']);
  assert.deepEqual(L.STATUSES.map((s) => s.label), ['To contact', 'Intro drafted', 'Talking', 'Parked', 'Watch']);
  // db/027 placed each status on the board where the route's map says.
  const placed = [...SQL.matchAll(/'(new|contacted|follow_up_later|set_aside)', '([ABCD])',[\s\S]*?'(to_contact|intro_drafted|talking|parked|watch)', (\d+)\)/g)];
  assert.deepEqual(placed.map((m) => Number(m[4])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'all twelve prospects read, in priority order');
  for (const m of placed) assert.equal(crm.STAGE_OF[m[3]], m[1], `priority ${m[4]}: ${m[3]} sits in ${m[1]}`);
});

test('the list: priority first (1 at the top, none last, then the most recent), the filters, and who opens the sheet', () => {
  const rows = [
    { id: 'a', name: 'Shervin', priority: null, category: null, status: null, updated_at: '2026-11-27T00:00:00Z' },
    { id: 'b', name: 'Qterra', priority: 10, category: 'A', status: 'parked', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'c', name: 'Property.ca', priority: 1, category: 'B', status: 'to_contact', updated_at: '2026-11-02T00:00:00Z' },
    { id: 'd', name: 'Pouya', priority: null, category: null, status: null, updated_at: '2026-11-28T00:00:00Z' },
    { id: 'e', name: 'Baytree Real Estate Inc.', priority: 2, category: 'B', status: 'to_contact', updated_at: '2026-11-03T00:00:00Z' },
  ];
  assert.deepEqual(L.sortRecords(rows).map((r) => r.id), ['c', 'e', 'b', 'd', 'a']);
  assert.deepEqual(L.sortRecords(rows, 'name').map((r) => r.name), ['Baytree Real Estate Inc.', 'Pouya', 'Property.ca', 'Qterra', 'Shervin']);
  assert.deepEqual(L.sortRecords(rows, 'recent').map((r) => r.id), ['d', 'a', 'e', 'c', 'b']);
  assert.deepEqual(L.filterRecords(rows, { category: 'B' }).map((r) => r.id), ['c', 'e']);
  assert.deepEqual(L.filterRecords(rows, { status: 'parked' }).map((r) => r.id), ['b']);
  assert.deepEqual(L.filterRecords(rows, { category: 'B', status: 'parked' }), []);
  assert.equal(L.filterRecords(rows).length, 5);
  assert.deepEqual(rows.map(L.isProspect), [false, true, true, false, true]);
  assert.match(src('pages/admin/crm.js'), /const VIEWS = \[\{ key: 'today', label: 'Today' \}, \{ key: 'board', label: 'Board' \}, \{ key: 'list', label: 'List' \}, \{ key: 'firms', label: 'Firms' \}\];/);
  assert.match(src('components/admin/AdminShell.js'), /\{ key: 'realtors', href: '\/admin', label: 'Realtors' \},\n  \{ key: 'updates', href: '\/admin\/updates', label: 'Updates' \},\n  \{ key: 'crm', href: '\/admin\/crm', label: 'CRM' \},/);
});
