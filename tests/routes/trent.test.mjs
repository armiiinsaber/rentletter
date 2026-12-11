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
//   the name: saved through the profile route, checked there, Trent before db/033 has run, and
//   in the letters of any alphabet;
//   a reply is cut to one or two sentences and 25 words whatever the model wrote; the second half
//   of one request carries a note that the screen changed;
//   hearing and the hosted voice (/api/trent/transcribe, /api/trent/speak), with Google answered
//   here (tests/helpers/fakeVoice.mjs): who they answer (a tenant only login never), what Google is
//   sent (the key in a header, English (Canada) first, a WAV as it is), 20 a minute each in a count
//   of its own, a failure as a short code, and no sound or word kept or logged anywhere.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('../helpers/fakeStackHook.mjs', import.meta.url);
import { installFakeStack, fakeReq, fakeRes } from '../helpers/fakeStack.mjs';
import { tables, USER, ago } from './fixture.mjs';
import { installFakeVoice, FAKE_VOICE_KEY, FAKE_SOUND } from '../helpers/fakeVoice.mjs';

const trent = (await import('../../pages/api/trent.js')).default;
const transcribe = (await import('../../pages/api/trent/transcribe.js')).default;
const speakRoute = (await import('../../pages/api/trent/speak.js')).default;
const V = await import('../../lib/trent/voice.js');
const S = await import('../../lib/trent/speech.js');
const profileUpdate = (await import('../../pages/api/profile/update.js')).default;
const { createAdminSession, ADMIN_COOKIE } = await import('../../lib/adminAuth.js');
const P = await import('../../lib/trent/prompt.js');
const R = await import('../../lib/trent/rules.js');
const L = await import('../../lib/trent/limit.js');

const TENANT = { id: 'tenant-login-1', email: 'tenant@example.com', user_metadata: {}, app_metadata: { account_kind: 'tenant' } };
let stack; let office = ''; let voice = null;
after(() => { if (stack) stack.restore(); if (voice) voice.restore(); });
// A fresh stack; office: this browser also holds a live founder office session.
async function up({ user = USER, fixture = {}, admin = true, absentColumns = [], key = FAKE_VOICE_KEY } = {}) {
  if (stack) stack.restore();
  if (voice) voice.restore();
  stack = installFakeStack({ tables: tables(fixture), user, absentColumns, env: { ADMIN_PASSWORD: 'office-password-for-tests', GOOGLE_VOICE_KEY: key } });
  voice = installFakeVoice();
  // key: null is a server with no key set (the fake sets a plainly fake one otherwise).
  if (key == null) delete process.env.GOOGLE_VOICE_KEY; else process.env.GOOGLE_VOICE_KEY = key;
  office = admin ? `${ADMIN_COOKIE}=${encodeURIComponent(await createAdminSession())}` : '';
  return stack;
}
const call = async (body, { cookie = office, method = 'POST' } = {}) => { const res = fakeRes(); await trent(fakeReq({ method, body, headers: cookie ? { cookie } : {} }), res); return res; };
const hearCall = async (body, { cookie = office, method = 'POST' } = {}) => { const res = fakeRes(); await transcribe(fakeReq({ method, body, headers: cookie ? { cookie } : {} }), res); return res; };
const sayCall = async (body, { cookie = office, method = 'POST' } = {}) => { const res = fakeRes(); await speakRoute(fakeReq({ method, body, headers: cookie ? { cookie } : {} }), res); return res; };
// A 16 kHz mono WAV of a tenth of a second, as the browser sends one (lib/trent/speech.js toWav).
const wav = (samples = 1600) => {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(Math.sin(i / 5) * 9000), 44 + i * 2);
  return b;
};
const SOUND = { audio: wav().toString('base64'), type: 'audio/wav' };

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

test('a reply is one or two sentences and 25 words whatever the model wrote, and the second half of one request says the screen changed', async () => {
  await up();
  const words = (t) => t.split(' ').length;
  const long = 'I set the monthly rent to 2,450 dollars for this listing just now. I also set the unit to 4B as you asked. Next you can add the property type. Then choose the bedrooms and the bathrooms for it.';
  answerWith(long, [use('fill', { id: 'listing.rent', value: '2450' })]);
  const cut = await call({ transcript: 'rent 2450 unit 4B', screen: SCREEN });
  assert.equal(cut.body.reply, 'I set the monthly rent to 2,450 dollars for this listing just now. I also set the unit to 4B as you asked.');
  assert.ok(words(cut.body.reply) <= R.REPLY_WORDS);
  // One sentence that runs on: 25 whole words and a full stop.
  answerWith(Array.from({ length: 70 }, (_, i) => `word${i}`).join(' '));
  const run = (await call({ transcript: 'talk', screen: SCREEN })).body.reply;
  assert.equal(words(run), 25); assert.match(run, /word24\.$/);
  // With a skipped step the whole reply still fits, and still says a step was skipped.
  answerWith(long, [use('fill', { id: 'listing.address', value: '88 Bay Street' })]);
  const skipped = (await call({ transcript: 'the address', screen: SCREEN })).body.reply;
  assert.ok(words(skipped) <= R.REPLY_WORDS, skipped); assert.ok(skipped.endsWith(R.DROPPED_LINE)); assert.match(skipped, /^I set the monthly rent to 2,450 dollars for this listing just now\. /);
  // Markup never reaches the voice, and a short reply is left alone.
  answerWith('**Done.** The `rent` is set.');
  assert.equal((await call({ transcript: 'ok', screen: SCREEN })).body.reply, 'Done. The rent is set.');
  // The second half of one request, after the form opened from the dashboard.
  answerWith('Add your photos first.', [use('highlight', { id: 'listing.photos' })]);
  stack.anthropic.calls.length = 0;
  const second = await call({ transcript: 'make a listing', screen: SCREEN, carried: true, turns: [{ role: 'user', text: 'make a listing' }, { role: 'assistant', text: 'Opening a new listing.' }] });
  assert.deepEqual(second.body, { reply: 'Add your photos first.', calls: [{ tool: 'highlight', id: 'listing.photos' }], dropped: 0 });
  const sent = stack.anthropic.calls[0];
  assert.deepEqual(sent.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.match(sent.messages[2].content[0].text, new RegExp(`^<note>\\n${P.CARRIED_NOTE.replace(/[.:]/g, '\\$&')}\\n</note>\\n\\n<screen>\\n`));
  assert.match(sent.messages[2].content[0].text, /<said>\nmake a listing\n<\/said>$/);
  assert.match(sent.system, /Never say that the screen is empty/);
  // Only true carries the note: anything else a page sent is an ordinary turn.
  stack.anthropic.calls.length = 0;
  await call({ transcript: 'make a listing', screen: SCREEN, carried: 'yes' });
  assert.doesNotMatch(stack.anthropic.calls[0].messages[0].content[0].text, /<note>/);
  // From the dashboard: New listing is pressed for the realtor, never handed back as a tap.
  const DASH = { route: '/dashboard', title: 'Listings', step: '', fields: [{ id: 'dash.tile.toSend', label: 'Ready to send', type: 'info', value: '1' }, { id: 'dash.listing.1', label: '88 Bay Street, Unit 4B', type: 'info', value: '$2,450 a month. Stage: Documents.' }], actions: [{ id: 'dash.new', label: 'New listing', confirm: false }, { id: 'dash.open.1', label: 'Open 88 Bay Street, Unit 4B', confirm: false }] };
  answerWith('Opening a new listing.', [use('press', { id: 'dash.new' }), use('fill', { id: 'dash.tile.toSend', value: '0' }), use('fill', { id: 'listing.unit', value: '4B' })]);
  const made = await call({ transcript: 'make a listing for unit 4B', screen: DASH });
  assert.deepEqual(made.body.calls, [{ tool: 'press', id: 'dash.new' }], 'pressed; a tile is never filled, and the form\'s field is not on this screen yet');
  assert.equal(made.body.dropped, 2);
});

test('hearing and the hosted voice: who they answer, and a tenant only login is refused by all three routes', async () => {
  for (const [name, route] of [['the turn', call], ['hearing', hearCall], ['the voice', sayCall]]) {
    const body = name === 'the turn' ? { transcript: 'hello', screen: SCREEN } : name === 'hearing' ? SOUND : { text: 'Hello.' };
    await up({ user: null });
    assert.equal((await route(body)).code, 401, `${name}: nobody without a session`);
    await up({ user: TENANT });
    assert.equal((await route(body)).code, 401, `${name}: a tenant only login is refused`);
    assert.equal(voice.asked.length, 0, `${name}: and nothing was sent to Google for it`); assert.equal(stack.anthropic.calls.length, 0);
    await up({ fixture: { plan: 'trial', profileOver: { trial_ends_at: ago(2) } } });
    assert.equal((await route(body)).code, 402, `${name}: a locked realtor`);
    await up({ admin: false });
    assert.equal((await route(body)).code, 404, `${name}: without the office session it is not there`);
    assert.equal((await route(body, { cookie: `${ADMIN_COOKIE}=${'x'.repeat(40)}` })).code, 404, `${name}: a cookie that is no session`);
    assert.equal((await route(null, { method: 'GET' })).code, 405, `${name}: POST only`);
    assert.equal(voice.asked.length, 0, `${name}: none of these reached Google`);
  }
  for (const src of ['pages/api/trent/transcribe.js', 'pages/api/trent/speak.js']) {
    const { readFileSync } = await import('node:fs');
    const code = readFileSync(new URL(`../../${src}`, import.meta.url), 'utf8');
    assert.match(code, /export default withRealtor\(async \(\{ user \}, req, res\) => \{\n  if \(!\(await trentOn\(req\)\)\) return res\.status\(404\)/, `${src}: the session, the entitlement and Trent's own gate, in that order`);
    assert.doesNotMatch(code.replace(/\/\/[^\n]*/g, ''), /console\.|logServerError|\.insert\(|\.update\(|\.upsert\(|\.upload\(|kvSet|recordEvent|writeFile|GOOGLE_VOICE_KEY/, `${src}: stores and logs nothing, and never reads the key itself`);
  }
});

test('hearing: what Google is sent, the words that come back, the limit, the failures, and no sound kept or logged', async () => {
  await up();
  const said = []; const real = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(real)) console[k] = (...a) => said.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  const writes = () => stack.db.queries.filter((q) => q.op && q.op !== 'select').length;
  const writes0 = writes(); const kv0 = Object.keys(stack.kv.values).length;
  let out;
  try {
    voice.heard = 'UNIQUEWORDS set the rent to 2450';
    const ok = await hearCall(SOUND);
    voice.heard = '';
    const silent = await hearCall(SOUND);
    voice.hearStatus = 500; const down = await hearCall(SOUND);
    voice.hearStatus = 429; const busy = await hearCall(SOUND);
    voice.hearStatus = 403; const refused = await hearCall(SOUND);
    voice.hearStatus = 200;
    out = { ok, silent, down, busy, refused };
  } finally { Object.assign(console, real); }
  assert.deepEqual([out.ok.code, out.ok.body], [200, { transcript: 'UNIQUEWORDS set the rent to 2450' }]);
  assert.equal(out.ok.headers['Cache-Control'], 'no-store');
  assert.deepEqual([out.silent.code, out.silent.body], [200, { transcript: '' }], 'nothing said: no words, and no failure');
  assert.deepEqual([out.down.code, out.down.body.code, out.busy.code, out.busy.body.code, out.refused.code, out.refused.body.code], [502, 'failed', 503, 'limited', 502, 'refused'], 'a failure is a short code');
  // What Google was sent.
  const first = voice.asked[0];
  assert.equal(first.url, 'https://speech.googleapis.com/v1/speech:recognize'); assert.equal(first.url, V.HEAR_URL);
  assert.deepEqual([first.key, first.keyInAddress], [FAKE_VOICE_KEY, false], 'the key in a header, never in the address');
  assert.deepEqual(first.config, { languageCode: 'en-CA', alternativeLanguageCodes: ['en-US'], maxAlternatives: 1, enableAutomaticPunctuation: true }, 'English (Canada) first; a WAV carries its own encoding and rate');
  assert.deepEqual([first.bytes, first.head], [44 + 3200, 'RIFF'], 'the sound as it was sent');
  assert.equal(voice.asked.length, 5); assert.ok(voice.asked.every((a) => a.kind === 'hear'));
  // Nothing of it is kept or logged: no table, no stored file, no log line, and in the key value
  // store only the count of this minute.
  assert.equal(writes(), writes0, 'no table is written'); assert.deepEqual(stack.db.storageCalls, [], 'no file is stored');
  const added = Object.keys(stack.kv.values).slice(kv0);
  assert.equal(added.length, 1, JSON.stringify(added)); assert.match(added[0], /^rl:trent:hear:realtor-1:\d+$/); assert.equal(stack.kv.values[added[0]], 5);
  const kept = JSON.stringify(stack.kv.values) + JSON.stringify(stack.kv.lists) + said.join('\n');
  assert.doesNotMatch(kept, /UNIQUEWORDS/); assert.ok(!kept.includes(SOUND.audio.slice(0, 64)) && !kept.includes(SOUND.audio.slice(-64)), 'the sound is in no log line and no stored value');
  assert.deepEqual(said, [], 'the route logs nothing at all');
  // A WebM or Ogg recording is sent as it is; anything else is not taken.
  voice.asked.length = 0; voice.heard = 'hello';
  assert.equal((await hearCall({ audio: Buffer.from('webm sound bytes!').toString('base64'), type: 'audio/webm;codecs=opus' })).code, 200);
  assert.deepEqual([voice.asked[0].config.encoding, voice.asked[0].config.sampleRateHertz], ['WEBM_OPUS', 48000]);
  assert.equal((await hearCall({ audio: SOUND.audio, type: 'audio/ogg' })).code, 200); assert.equal(voice.asked[1].config.encoding, 'OGG_OPUS');
  voice.asked.length = 0;
  for (const bad of [{ audio: SOUND.audio, type: 'audio/mp4' }, { audio: SOUND.audio, type: 'video/webm' }, { audio: SOUND.audio }, { audio: 'not base64!', type: 'audio/wav' }, { audio: '', type: 'audio/wav' }, { audio: 'A'.repeat(V.AUDIO_MAX + 4), type: 'audio/wav' }, { type: 'audio/wav' }, { audio: 7, type: 'audio/wav' }, null]) {
    const r = await hearCall(bad);
    assert.deepEqual([r.code, r.body.code], [400, 'sound'], JSON.stringify(bad && bad.type));
  }
  assert.equal(voice.asked.length, 0, 'a recording that cannot be read never reaches Google');
  assert.ok(V.AUDIO_MAX >= Math.ceil((30 * 16000 * 2 + 44) / 3) * 4, '30 seconds of 16 kHz sound fits'); assert.equal(S.RECORD_MAX_MS, 30000);
  // A service that will not take a second language is asked once more with English (Canada) alone.
  voice.refuseAlso = true;
  assert.deepEqual((await hearCall(SOUND)).body, { transcript: 'hello' });
  assert.deepEqual(voice.asked.map((a) => a.config.alternativeLanguageCodes || null), [['en-US'], null]);
  voice.refuseAlso = false;
  // 20 a minute for each realtor, in a count of its own: a turn's count is untouched.
  await up();
  answerWith('Yes.');
  for (let i = 1; i <= L.TURNS_A_MINUTE; i++) assert.equal((await hearCall(SOUND)).code, 200, `hold ${i}`);
  const over = await hearCall(SOUND);
  assert.deepEqual([over.code, over.body], [429, { error: L.LIMIT_LINE, limited: true }]);
  assert.equal(voice.asked.length, L.TURNS_A_MINUTE, 'the twenty first never reached Google');
  assert.equal((await call({ transcript: 'hello', screen: SCREEN })).code, 200, 'and a turn still has its own twenty');
  // No key: the route says so with a code, and nothing is sent.
  await up({ key: null });
  const off = await hearCall(SOUND);
  assert.deepEqual([off.code, off.body.code, voice.asked.length], [503, 'off', 0]);
});

test('the hosted voice: one named voice, the words as sound, the limit, the failures, and nothing kept', async () => {
  await up();
  assert.equal(S.TRENT_VOICE, 'device', 'the device\'s own voice for now');
  assert.match(S.GOOGLE_VOICE, /^en-(US|CA)-[A-Za-z0-9-]+$/, 'one English voice, named once');
  const writes = () => stack.db.queries.filter((q) => q.op && q.op !== 'select').length;
  const writes0 = writes(); const kv0 = Object.keys(stack.kv.values).length;
  const r = await sayCall({ text: 'UNIQUEWORDS the rent is set.' });
  assert.equal(r.code, 200); assert.ok(Buffer.isBuffer(r.body) && r.body.equals(FAKE_SOUND), 'the sound Google made, as bytes');
  assert.deepEqual([r.headers['Content-Type'], r.headers['Cache-Control'], r.headers['Content-Length']], ['audio/mpeg', 'no-store', String(FAKE_SOUND.length)]);
  const sent = voice.asked[0];
  assert.deepEqual([sent.kind, sent.url, sent.key, sent.keyInAddress], ['say', 'https://texttospeech.googleapis.com/v1/text:synthesize', FAKE_VOICE_KEY, false]);
  assert.deepEqual([sent.text, sent.voice, sent.audioConfig], ['UNIQUEWORDS the rent is set.', { languageCode: S.GOOGLE_VOICE.slice(0, 5), name: S.GOOGLE_VOICE }, { audioEncoding: 'MP3' }]);
  // Nothing kept: no table, no file, and in the key value store only this minute's count.
  assert.equal(writes(), writes0); assert.deepEqual(stack.db.storageCalls, []);
  const added = Object.keys(stack.kv.values).slice(kv0);
  assert.equal(added.length, 1); assert.match(added[0], /^rl:trent:say:realtor-1:\d+$/);
  assert.doesNotMatch(JSON.stringify(stack.kv.values) + JSON.stringify(stack.kv.lists), /UNIQUEWORDS/);
  // What is said is a reply's length, whatever was sent, with no markup tag.
  voice.asked.length = 0;
  await sayCall({ text: `One two three. Four five six. Seven eight nine. <b>Ten</b>.` });
  assert.equal(voice.asked[0].text, 'One two three. Four five six.');
  for (const bad of [{ text: '' }, { text: '   ' }, { text: 7 }, {}, null]) assert.equal((await sayCall(bad)).code, 400);
  assert.equal(voice.asked.length, 1);
  // Google fails: a short code (the browser then says it with the device's voice).
  voice.sayStatus = 500;
  const down = await sayCall({ text: 'Hello.' });
  assert.deepEqual([down.code, down.body.code], [502, 'failed']);
  voice.sayStatus = 200;
  await up();
  for (let i = 1; i <= L.TURNS_A_MINUTE; i++) assert.equal((await sayCall({ text: `Line ${i}.` })).code, 200);
  assert.equal((await sayCall({ text: 'One more.' })).code, 429); assert.equal(voice.asked.length, L.TURNS_A_MINUTE);
  await up({ key: null });
  assert.deepEqual([(await sayCall({ text: 'Hello.' })).body.code, voice.asked.length], ['off', 0]);
});

test('the name in the letters of any alphabet: saved through the profile route, and symbols still refused', async () => {
  await up();
  const save = async (body) => { const res = fakeRes(); await profileUpdate(fakeReq({ body }), res); return res; };
  const row = () => stack.db.tables.profiles.find((p) => p.id === USER.id);
  for (const [typed, kept] of [['Zoë', 'Zoë'], ['  Hélène ', 'Hélène'], ['Zoe\u0301', 'Zoé'], ['Олена', 'Олена'], ['李雷', '李雷'], ['Ë'.repeat(24), 'Ë'.repeat(24)]]) {
    const r = await save({ assistant_name: typed });
    assert.equal(r.code, 200, `${typed}: ${JSON.stringify(r.body)}`); assert.equal(row().assistant_name, kept);
    assert.deepEqual((await call({ action: 'on' })).body, { on: true, name: kept });
  }
  answerWith('Hello.');
  await save({ assistant_name: 'Zoë' });
  await call({ transcript: 'hello', screen: SCREEN });
  assert.match(stack.anthropic.calls[0].system, /^You are Zoë, the helper inside Rentletter/);
  for (const bad of ['Zoë!', 'Zoë😀', 'Ë'.repeat(25), 'Hé-lène', '«Zoë»', 'Zoë\u200b']) {
    const r = await save({ assistant_name: bad });
    assert.deepEqual([r.code, r.body.error], [400, R.NAME_ERROR], JSON.stringify(bad));
  }
  assert.equal(row().assistant_name, 'Zoë', 'a refused name changes nothing');
  // Before db/034 the database still refuses an accent: the route says so, and the name stays.
  stack.db.failWhen = (q) => (q.table === 'profiles' && q.op === 'update' && q.payload && typeof q.payload.assistant_name === 'string' && !/^[A-Za-z0-9 ']{1,24}$/.test(q.payload.assistant_name) ? { code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_assistant_name_check"' } : null);
  const early = await save({ assistant_name: 'Hélène' });
  assert.equal(early.code, 500); assert.match(early.body.error, /profiles_assistant_name_check/);
  assert.equal(row().assistant_name, 'Zoë');
  assert.equal((await save({ assistant_name: 'Helen' })).code, 200, 'a name in plain letters saves as before');
});
