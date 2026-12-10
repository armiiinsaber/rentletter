// /api/trent and the helper's name, through the real handlers over the fake stack
// (tests/helpers/fakeStack.mjs): nothing on the network, the model's answers scripted here.
//   who it answers: nobody without a session, never a tenant only login, never a locked realtor,
//   and, while Trent is the founder office's alone, only a browser that also holds a live office
//   session; the shell's one question is answered for anyone else with no read at all;
//   a turn: the model is asked once with Trent's model, a short limit, the four tools and a
//   screen that carries nothing but listing form fields; an id that is not on the screen, a value
//   that does not fit, a fill of the photos or the address and a route off the list are dropped
//   and the reply says so; a press of a confirm action comes back as needsTap, never a press;
//   1,000 characters at most; 20 turns a minute, then a calm line and no model call; a provider
//   that fails or declines is a plain line; nothing of a turn is logged or stored;
//   the name: saved through the profile route, checked there, Trent before db/033 has run.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from '../helpers/fakeStack.mjs';
import { tables, USER, ago } from './fixture.mjs';

const trent = (await import('../../pages/api/trent.js')).default;
const profileUpdate = (await import('../../pages/api/profile/update.js')).default;
const { createAdminSession, ADMIN_COOKIE } = await import('../../lib/adminAuth.js');
const P = await import('../../lib/trent/prompt.js');
const R = await import('../../lib/trent/rules.js');
const L = await import('../../lib/trent/limit.js');

const TENANT = { id: 'tenant-login-1', email: 'tenant@example.com', user_metadata: {}, app_metadata: { account_kind: 'tenant' } };
let stack; let office = '';
after(() => { if (stack) stack.restore(); });
// A fresh stack; office: this browser also holds a live founder office session.
async function up({ user = USER, fixture = {}, admin = true, absentColumns = [] } = {}) {
  if (stack) stack.restore();
  stack = installFakeStack({ tables: tables(fixture), user, absentColumns, env: { ADMIN_PASSWORD: 'office-password-for-tests' } });
  office = admin ? `${ADMIN_COOKIE}=${encodeURIComponent(await createAdminSession())}` : '';
  return stack;
}
const call = async (body, { cookie = office, method = 'POST' } = {}) => { const res = fakeRes(); await trent(fakeReq({ method, body, headers: cookie ? { cookie } : {} }), res); return res; };

const SCREEN = {
  route: '/dashboard', title: 'New listing', step: 'Step 2 of 3: Rent and basics',
  fields: [
    { id: 'listing.photos', label: 'Photos', type: 'photos', value: null },
    { id: 'listing.address', label: 'Address', type: 'address', value: '' },
    { id: 'listing.rent', label: 'Monthly rent in dollars', type: 'number', value: '' },
    { id: 'listing.propertyType', label: 'Property type', type: 'choice', value: '', options: [{ value: 'condo', label: 'Condo' }, { value: 'house', label: 'House' }] },
  ],
  actions: [{ id: 'listing.continue', label: 'Continue to the next step', confirm: false }, { id: 'listing.save', label: 'Create listing', confirm: true }],
};
const use = (name, input) => ({ type: 'tool_use', id: `t-${name}-${Math.random().toString(16).slice(2, 8)}`, name, input });
const answerWith = (text, uses = []) => { stack.anthropic.answer = () => ({ stop_reason: uses.length ? 'tool_use' : 'end_turn', content: [...(text ? [{ type: 'text', text }] : []), ...uses] }); };

test('who it answers: no session 401, a tenant only login 401, a locked realtor 402, and without the office session nobody', async () => {
  await up({ user: null });
  assert.equal((await call({ transcript: 'hello', screen: SCREEN })).code, 401);
  assert.equal((await call({ action: 'on' })).code, 401, 'the office cookie alone opens nothing');
  await up({ user: TENANT });
  const t = await call({ transcript: 'hello', screen: SCREEN });
  assert.equal(t.code, 401, 'a tenant session is refused, as on every realtor route'); assert.equal(stack.anthropic.calls.length, 0);
  assert.equal((await call({ action: 'on' })).code, 401);
  await up({ fixture: { plan: 'trial', profileOver: { trial_ends_at: ago(2) } } });
  assert.equal((await call({ transcript: 'hello', screen: SCREEN })).code, 402);
  assert.equal(stack.anthropic.calls.length, 0);
  // A realtor whose browser holds no office session: the shell's question is answered off, with no
  // session read and no database read; a turn is not there at all.
  await up({ admin: false });
  const before = stack.db.queries.length;
  const off = await call({ action: 'on' });
  assert.deepEqual([off.code, off.body], [200, { on: false }]);
  assert.equal(stack.db.queries.length, before, 'no read for a browser with no office cookie');
  assert.equal(off.headers['Cache-Control'], 'no-store');
  const turn = await call({ transcript: 'hello', screen: SCREEN });
  assert.equal(turn.code, 404); assert.equal(stack.anthropic.calls.length, 0, 'the model is never asked');
  // A cookie that is not a live office session is no session.
  assert.deepEqual((await call({ action: 'on' }, { cookie: `${ADMIN_COOKIE}=${'x'.repeat(40)}` })).body, { on: false });
  assert.equal((await call({ transcript: 'hello', screen: SCREEN }, { cookie: `${ADMIN_COOKIE}=${'x'.repeat(40)}` })).code, 404);
  assert.equal((await call(null, { method: 'GET' })).code, 405);
  // With the office session: on, with the realtor's own name for it.
  await up();
  assert.deepEqual((await call({ action: 'on' })).body, { on: true, name: 'Trent' });
  await up({ fixture: { profileOver: { assistant_name: 'Ada' } } });
  assert.deepEqual((await call({ action: 'on' })).body, { on: true, name: 'Ada' });
});

test('a turn: what the model is sent, and every tool call checked against the screen before it is answered', async () => {
  await up({ fixture: { profileOver: { assistant_name: 'Ada' } } });
  answerWith('The rent is set.', [
    use('highlight', { id: 'listing.photos' }),
    use('fill', { id: 'listing.rent', value: '2,450' }),
    use('fill', { id: 'listing.address', value: '88 Bay Street' }),
    use('fill', { id: 'listing.photos', value: 'photo.jpg' }),
    use('fill', { id: 'listing.propertyType', value: 'castle' }),
    use('highlight', { id: 'applicant.name' }),
    use('fill', { id: 'listing.bedrooms', value: '2' }),
    use('navigate', { route: '/admin' }),
    use('press', { id: 'listing.save' }),
    use('press', { id: 'listing.continue' }),
    use('navigate', { route: '/circle' }),
    use('highlight', { id: 'listing.address' }),
  ]);
  const junk = { ...SCREEN, owner_token: 'SECRETTOKEN', applicants: [{ name: 'Priya Tenant' }], fields: [...SCREEN.fields, { id: 'applicant.name', label: 'Applicant', type: 'text', value: 'Priya Tenant' }, { id: 'listing.rent', label: 'again', type: 'text', value: 'SECRETTOKEN' }] };
  const r = await call({ transcript: 'Set the rent to twenty four fifty', screen: junk, turns: [{ role: 'user', text: 'New listing please' }, { role: 'assistant', text: 'Add the photos first.' }] });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.calls, [
    { tool: 'highlight', id: 'listing.photos' },
    { tool: 'fill', id: 'listing.rent', value: '2450' },
    { tool: 'needsTap', id: 'listing.save' },
    { tool: 'press', id: 'listing.continue' },
    { tool: 'navigate', route: '/circle' },
    { tool: 'highlight', id: 'listing.address' },
  ]);
  assert.equal(r.body.calls.some((c) => c.tool === 'press' && c.id === 'listing.save'), false, 'a confirm action is never a press');
  assert.equal(r.body.calls.some((c) => c.tool === 'fill' && (c.id === 'listing.photos' || c.id === 'listing.address')), false, 'photos and the address are highlighted, never filled');
  assert.equal(r.body.dropped, 6);
  assert.equal(r.body.reply, `The rent is set. ${R.DROPPED_LINES}`, 'the reply says steps were left out');
  // What the model was sent.
  assert.equal(stack.anthropic.calls.length, 1);
  const sent = stack.anthropic.calls[0];
  assert.equal(sent.model, P.TRENT_MODEL); assert.equal(sent.max_tokens, P.TRENT_MAX_TOKENS);
  assert.deepEqual(sent.tools.map((t) => t.name), ['highlight', 'fill', 'press', 'navigate']);
  assert.deepEqual(sent.thinking, { type: 'between_tools' }); assert.deepEqual(sent.output_config, { effort: 'low' });
  for (const k of ['temperature', 'top_p', 'top_k', 'tool_choice']) assert.equal(k in sent, false, k);
  assert.match(sent.system, /^You are Ada, the helper inside Rentletter/, 'the realtor\'s own name for it');
  assert.deepEqual(sent.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  const all = JSON.stringify(sent);
  assert.doesNotMatch(all, /SECRETTOKEN|owner_token|Priya|applicant\.name|sarah@example\.com|Sarah Chen|realtor-1/, 'nothing but the listing form\'s own fields, and nothing about who is asking');
  assert.match(sent.messages[2].content[0].text, /<said>\nSet the rent to twenty four fifty\n<\/said>$/);
  // One dropped step reads in the singular; no dropped step adds nothing.
  answerWith('Opening Circle.', [use('navigate', { route: '/billing' })]);
  assert.equal((await call({ transcript: 'open billing', screen: SCREEN })).body.reply, `Opening Circle. ${R.DROPPED_LINE}`);
  answerWith('Here are the photos.', [use('highlight', { id: 'listing.photos' })]);
  assert.deepEqual((await call({ transcript: 'photos', screen: SCREEN })).body, { reply: 'Here are the photos.', calls: [{ tool: 'highlight', id: 'listing.photos' }], dropped: 0 });
  // No words from the model: Trent still says something. No screen: nothing can be acted on.
  answerWith('', [use('press', { id: 'listing.save' })]);
  assert.deepEqual((await call({ transcript: 'create it', screen: SCREEN })).body, { reply: P.TAP_LINE, calls: [{ tool: 'needsTap', id: 'listing.save' }], dropped: 0 });
  answerWith('Done.', [use('fill', { id: 'listing.rent', value: '2450' }), use('press', { id: 'listing.save' })]);
  const none = await call({ transcript: 'set the rent' });
  assert.deepEqual(none.body.calls, [], 'no screen sent: no call survives'); assert.equal(none.body.dropped, 2);
});

test('the limits: 1,000 characters, a transcript at all, 20 turns a minute, then a calm line and no model call', async () => {
  await up();
  answerWith('Yes.');
  assert.equal((await call({ transcript: 'x'.repeat(1000), screen: SCREEN })).code, 200);
  for (const bad of ['x'.repeat(1001), '', '   ', null, 7, ['hello'], undefined]) {
    const r = await call({ transcript: bad, screen: SCREEN });
    assert.equal(r.code, 400, JSON.stringify(String(bad).slice(0, 12)));
  }
  assert.equal(stack.anthropic.calls.length, 1, 'only the one that passed reached the model');
  await up();
  answerWith('Yes.');
  for (let i = 1; i <= L.TURNS_A_MINUTE; i++) assert.equal((await call({ transcript: `turn ${i}`, screen: SCREEN })).code, 200, `turn ${i}`);
  const over = await call({ transcript: 'one more', screen: SCREEN });
  assert.equal(over.code, 429); assert.deepEqual(over.body, { reply: L.LIMIT_LINE, calls: [], limited: true });
  assert.equal(stack.anthropic.calls.length, L.TURNS_A_MINUTE, 'the twenty first turn never reached the model');
  // The shell's question is not a turn.
  assert.equal((await call({ action: 'on' })).code, 200);
});

test('a provider that fails or declines is a plain line, and nothing of a turn is logged or stored', async () => {
  await up();
  const said = []; const real = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(real)) console[k] = (...a) => said.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  let results;
  const writes = () => stack.db.queries.filter((q) => q.op && q.op !== 'select').length;
  const writes0 = writes(); const kv0 = Object.keys(stack.kv.values).length;
  try {
    answerWith('The rent is set.', [use('fill', { id: 'listing.rent', value: '2450' })]);
    const ok = await call({ transcript: 'UNIQUEWORDS rent twenty four fifty', screen: { ...SCREEN, title: 'UNIQUETITLE' } });
    stack.anthropic.answer = () => { throw Object.assign(new Error('socket hang up'), { name: 'APIConnectionError' }); };
    const down = await call({ transcript: 'UNIQUEWORDS again', screen: SCREEN });
    stack.anthropic.answer = () => ({ stop_reason: 'refusal', content: [] });
    const refused = await call({ transcript: 'UNIQUEWORDS third', screen: SCREEN });
    results = { ok, down, refused };
  } finally { Object.assign(console, real); }
  assert.equal(results.ok.code, 200);
  assert.equal(results.down.code, 503); assert.deepEqual([results.down.body.reply, results.down.body.calls], [P.UNREACHED_LINE, []]);
  assert.deepEqual([results.refused.code, results.refused.body], [200, { reply: P.REFUSED_LINE, calls: [] }]);
  const logged = said.join('\n');
  assert.doesNotMatch(logged, /UNIQUEWORDS|UNIQUETITLE|listing\.rent|The rent is set/, 'no line holds the words, the screen or the reply');
  assert.match(logged, /\[trent\] AI call failed/, 'the failure itself is named, as every AI route names it');
  assert.equal(writes(), writes0, 'no table is written');
  // The only thing kept is the count of turns in the realtor's minute.
  const added = Object.keys(stack.kv.values).slice(kv0);
  assert.equal(added.length, 1, JSON.stringify(added)); assert.match(added[0], /^rl:trent:realtor-1:\d+$/); assert.equal(stack.kv.values[added[0]], 3);
  assert.doesNotMatch(JSON.stringify(stack.kv.values) + JSON.stringify(stack.kv.lists), /UNIQUEWORDS|UNIQUETITLE/);
});

test('the name: saved through the profile route, checked there, and Trent while db/033 has not run', async () => {
  await up();
  const save = async (body) => { const res = fakeRes(); await profileUpdate(fakeReq({ body }), res); return res; };
  const row = () => stack.db.tables.profiles.find((p) => p.id === USER.id);
  const ok = await save({ assistant_name: '  Sarah’s Door ' });
  assert.equal(ok.code, 200, JSON.stringify(ok.body)); assert.equal(ok.body.profile.assistant_name, "Sarah's Door"); assert.equal(row().assistant_name, "Sarah's Door");
  assert.deepEqual((await call({ action: 'on' })).body, { on: true, name: "Sarah's Door" });
  for (const bad of ['A'.repeat(25), 'Trent!', '<script>', 'Tre-nt', "'", 7, {}]) {
    const r = await save({ assistant_name: bad });
    assert.deepEqual([r.code, r.body.error], [400, R.NAME_ERROR], JSON.stringify(bad));
  }
  assert.equal(row().assistant_name, "Sarah's Door", 'a refused name changes nothing');
  // Beside another field, a bad name stops the whole write.
  assert.equal((await save({ full_name: 'Someone Else', assistant_name: 'x!' })).code, 400); assert.equal(row().full_name, 'Sarah Chen');
  // Emptied: the default again.
  assert.equal((await save({ assistant_name: '' })).code, 200); assert.equal(row().assistant_name, null);
  assert.deepEqual((await call({ action: 'on' })).body, { on: true, name: 'Trent' });
  // Before db/033: the column is skipped, the answer says so, the other field still saves, the name is Trent.
  await up({ absentColumns: ['assistant_name'] });
  const early = await save({ phone: '416 555 0100', assistant_name: 'Ada' });
  assert.equal(early.code, 200, JSON.stringify(early.body)); assert.deepEqual(early.body.skipped, ['assistant_name']);
  assert.equal(row().phone, '416 555 0100'); assert.equal('assistant_name' in row(), false);
  assert.deepEqual((await call({ action: 'on' })).body, { on: true, name: 'Trent' });
  answerWith('Hello.');
  assert.equal((await call({ transcript: 'hello', screen: SCREEN })).code, 200);
  assert.match(stack.anthropic.calls[0].system, /^You are Trent,/);
});
