// Trent's ears and voice in the browser (lib/trent/speech.js), run here against a stand in for the
// browser: a microphone, a recorder, a decoder, the browser's own recognition, its voices and an
// audio player, each faked below. Nothing reaches a microphone, a speaker or a network.
//   hold to talk records, makes a 16 kHz mono WAV of whatever the recorder gave (an iPhone's MP4
//   included) and asks our server; the microphone is let go the moment the hold ends;
//   the order: our server first; where it could not hear, the browser's own recognition from the
//   next hold on; where that fails too, an error the caller answers with its text field;
//   each failure has a code of its own: the microphone refused, no connection, too many;
//   a quick tap is nothing said; a hold stops by itself at 30 seconds;
//   the sound is never stored: nothing is written to any storage but the one note of which ears
//   to use, and no recording outlives its request;
//   the voice: the device's own, woken inside the press, never one that sends the text away; with
//   TRENT_VOICE 'google' the reply is asked of /api/trent/speak and played on the player the press
//   woke; where the hosted voice fails the device's says it; where nothing can, false, never an error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const read = (p) => readFileSync(`${root}${p}`, 'utf8');
let copy = 0;
// A fresh copy of the module for each case: which ears to use is the module's own memory.
const fresh = () => import(`../lib/trent/speech.js?case=${++copy}`);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// The browser, as far as speech.js reaches into it. log is everything that happened, in order.
function browser({ mic = 'ok', type = 'audio/webm;codecs=opus', decode = 'ok', recognition = 'ok', voices = 'local', rate = 16000, player = 'ok' } = {}) {
  const log = []; const stored = {}; const tracks = [];
  const store = (name) => ({ getItem: (k) => (k in stored ? stored[k] : null), setItem: (k, v) => { stored[k] = String(v); log.push(`${name}.set ${k}`); }, removeItem: (k) => { delete stored[k]; } });
  class Recorder {
    constructor(stream, opts) { this.stream = stream; this.mimeType = (opts && opts.mimeType) || type; this.state = 'inactive'; log.push(`recorder ${this.mimeType}`); }
    static isTypeSupported(t) { return t === type; }
    start() { this.state = 'recording'; log.push('recorder.start'); }
    stop() { this.state = 'inactive'; log.push('recorder.stop'); setTimeout(() => { this.ondataavailable({ data: new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], { type: this.mimeType }) }); this.onstop(); }, 2); }
  }
  class Offline {
    constructor(channels, length, sampleRate) { if (sampleRate !== rate && rate !== 16000 && sampleRate === 16000) throw new Error('rate not taken'); this.sampleRate = sampleRate; }
    decodeAudioData(bytes, ok, bad) {
      log.push(`decode ${bytes.byteLength}`);
      if (decode !== 'ok') { bad(new Error('cannot decode')); return undefined; }
      const frames = this.sampleRate / 10; const left = new Float32Array(frames).fill(0.5); const right = new Float32Array(frames).fill(-0.25);
      const sound = { sampleRate: this.sampleRate, length: frames, numberOfChannels: 2, getChannelData: (c) => (c === 0 ? left : right) };
      return Promise.resolve(sound);
    }
  }
  class Recognition {
    start() { log.push('recognition.start'); if (recognition === 'missing') throw new Error('none'); setTimeout(() => { if (recognition === 'ok') this.onstart(); else { this.onerror({ error: recognition }); this.onend(); } }, 2); }
    stop() { setTimeout(() => { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'heard by the browser' }], { isFinal: true })] }); this.onend(); }, 2); }
    abort() {}
  }
  const said = [];
  const synth = {
    getVoices: () => (voices === 'local' ? [{ name: 'Remote', lang: 'en-CA', localService: false }, { name: 'Device', lang: 'en-CA', localService: true }] : voices === 'remote' ? [{ name: 'Remote', lang: 'en-CA', localService: false }] : []),
    speak(u) { said.push({ text: u.text, voice: u.voice ? u.voice.name : null, volume: u.volume }); setTimeout(() => u.onend && u.onend(), 2); },
    cancel() { log.push('synth.cancel'); },
  };
  const players = [];
  class Player {
    constructor() { this.plays = []; players.push(this); }
    setAttribute() {}
    play() { this.plays.push(this.src); log.push(`play ${String(this.src).slice(0, 14)}`); if (player !== 'ok' && !String(this.src).startsWith('data:')) return Promise.reject(new Error('not allowed')); if (!String(this.src).startsWith('data:')) setTimeout(() => this.onended && this.onended(), 2); return Promise.resolve(); }
    pause() { log.push('pause'); if (this.onpause) this.onpause(); }
  }
  const urls = [];
  const window = {
    navigator: { mediaDevices: mic === 'none' ? undefined : { getUserMedia: async (c) => { log.push(`mic ${JSON.stringify(Object.keys(c))}`); if (mic === 'denied') throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); if (mic === 'broken') throw Object.assign(new Error('no'), { name: 'NotFoundError' }); const t = { stopped: false, stop() { this.stopped = true; log.push('mic.released'); } }; tracks.push(t); return { getTracks: () => [t] }; } } },
    MediaRecorder: mic === 'none' ? undefined : Recorder,
    OfflineAudioContext: Offline,
    SpeechRecognition: recognition === 'none' ? undefined : Recognition,
    speechSynthesis: voices === 'none' ? undefined : synth,
    SpeechSynthesisUtterance: function Utterance(text) { this.text = text; },
    Audio: Player,
    URL: { createObjectURL: (b) => { const u = `blob:fake/${urls.length}`; urls.push({ url: u, size: b.size, live: true }); return u; }, revokeObjectURL: (u) => { const x = urls.find((y) => y.url === u); if (x) x.live = false; } },
    btoa: (s) => Buffer.from(s, 'latin1').toString('base64'),
    sessionStorage: store('session'), localStorage: store('local'),
  };
  globalThis.window = window;
  return { log, stored, tracks, said, players, urls, window };
}
// One hold: start listening, hold for ms, let go. server(payload) answers /api/trent/transcribe.
async function hold(S, { ms = 300, server = null } = {}) {
  let release; const stop = new Promise((r) => { release = r; });
  const sent = []; let live = 0;
  const heard = S.listen(() => { live += 1; }, stop, { transcribe: server ? async (payload) => { sent.push(payload); return server(payload); } : null });
  heard.catch(() => {});
  await tick(ms); release();
  return heard.then((text) => ({ text, sent, live }), (e) => ({ code: e.code, sent, live }));
}
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('hold to talk records and transcribes: a 16 kHz mono WAV of what the recorder gave, and the microphone is let go', async () => {
  const b = browser(); const S = await fresh();
  const r = await hold(S, { server: () => answer(200, { transcript: '  set the   rent to 2450 ' }) });
  assert.equal(r.text, 'set the rent to 2450'); assert.equal(r.live, 1, 'the caller is told once, when the microphone is live');
  assert.deepEqual(b.log.filter((l) => !l.startsWith('decode')), ['mic ["audio"]', 'recorder audio/webm;codecs=opus', 'recorder.start', 'recorder.stop', 'mic.released']);
  assert.ok(b.tracks.every((t) => t.stopped), 'the microphone is released');
  // What was sent: a WAV, 16 kHz, mono, 16 bit, the two channels mixed.
  assert.equal(r.sent.length, 1); assert.deepEqual(Object.keys(r.sent[0]), ['audio', 'type']); assert.equal(r.sent[0].type, 'audio/wav');
  const wav = Buffer.from(r.sent[0].audio, 'base64');
  assert.deepEqual([wav.toString('latin1', 0, 4), wav.toString('latin1', 8, 16), wav.readUInt16LE(20), wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34), wav.readUInt32LE(40)], ['RIFF', 'WAVEfmt ', 1, 1, 16000, 16, 3200]);
  assert.equal(wav.length, 44 + 3200); assert.equal(wav.readInt16LE(44), Math.trunc(0.125 * 0x7fff), '0.5 and -0.25 mixed to one channel');
  // An iPhone records MP4, which the service does not read: it is sent as the same WAV.
  const iphone = browser({ type: 'audio/mp4' }); const S2 = await fresh();
  const r2 = await hold(S2, { server: () => answer(200, { transcript: 'from an iPhone' }) });
  assert.equal(r2.text, 'from an iPhone'); assert.ok(iphone.log.includes('recorder audio/mp4')); assert.equal(r2.sent[0].type, 'audio/wav');
  assert.equal(Buffer.from(r2.sent[0].audio, 'base64').readUInt32LE(24), 16000);
  // A browser that decodes at its own rate only: brought down to 16 kHz here.
  browser({ rate: 44100 }); const S3 = await fresh();
  const r3 = await hold(S3, { server: () => answer(200, { transcript: 'ok' }) });
  const w3 = Buffer.from(r3.sent[0].audio, 'base64');
  assert.deepEqual([w3.readUInt32LE(24), w3.readUInt32LE(40)], [16000, 3200], 'a tenth of a second is 1,600 samples at 16 kHz');
  // Nothing was said: no words, and not a failure.
  browser(); const S4 = await fresh();
  assert.equal((await hold(S4, { server: () => answer(200, { transcript: '' }) })).text, '');
});

test('the order: our server, then the browser\'s own recognition, then an error the caller answers with its text field', async () => {
  // 1. Our server cannot hear it: this hold fails with its own code, and the next one is the browser's.
  const b = browser(); const S = await fresh();
  const first = await hold(S, { server: () => answer(502, { code: 'failed' }) });
  assert.equal(first.code, 'server'); assert.equal(first.sent.length, 1);
  assert.equal(b.stored[S.EAR_KEY], 'browser', 'kept for the browser session');
  b.log.length = 0;
  const second = await hold(S, { server: () => answer(200, { transcript: 'never asked' }) });
  assert.equal(second.text, 'heard by the browser'); assert.equal(second.sent.length, 0, 'our server is not asked again');
  assert.deepEqual(b.log, ['recognition.start'], 'and the microphone is not opened by us');
  // A later page of the same session starts with the browser's ears.
  const S2 = await fresh();
  assert.equal((await hold(S2, { server: () => answer(200, { transcript: 'never asked' }) })).text, 'heard by the browser');
  // 2. The browser's own fails too: the caller's text field.
  browser({ recognition: 'audio-capture' }); const S3 = await fresh();
  await hold(S3, { server: () => answer(503, { code: 'off' }) });
  assert.equal((await hold(S3, { server: () => answer(200, {}) })).code, 'failed');
  browser({ recognition: 'none' }); const S4 = await fresh();
  await hold(S4, { server: () => answer(500, {}) });
  assert.equal((await hold(S4, { server: () => answer(200, {}) })).code, 'unavailable');
  // A browser that cannot record at all goes to its own recognition in the same hold.
  const old = browser({ mic: 'none' }); const S5 = await fresh();
  const r5 = await hold(S5, { server: () => answer(200, { transcript: 'never asked' }) });
  assert.deepEqual([r5.text, r5.sent.length, old.log], ['heard by the browser', 0, ['recognition.start']]);
  const noMic = browser({ mic: 'broken' }); const S6 = await fresh();
  assert.equal((await hold(S6, { server: () => answer(200, {}) })).text, 'heard by the browser'); assert.equal(noMic.stored[S6.EAR_KEY], undefined);
  // Neither way to hear: unavailable, from the first hold.
  browser({ mic: 'none', recognition: 'none' }); const S7 = await fresh();
  assert.equal((await hold(S7, { server: () => answer(200, {}) })).code, 'unavailable');
  // An answer that is not words is our server failing, and a recording nobody can make a WAV of
  // is sent as it is only where the service reads it.
  browser(); const S8 = await fresh();
  assert.equal((await hold(S8, { server: () => answer(200, { words: 'x' }) })).code, 'server');
  browser({ decode: 'no' }); const S9 = await fresh();
  const raw = await hold(S9, { server: () => answer(200, { transcript: 'as it is' }) });
  assert.deepEqual([raw.text, raw.sent[0].type, Buffer.from(raw.sent[0].audio, 'base64').length], ['as it is', 'audio/webm', 8]);
  browser({ decode: 'no', type: 'audio/mp4' }); const S10 = await fresh();
  const mp4 = await hold(S10, { server: () => answer(200, { transcript: 'never' }) });
  assert.deepEqual([mp4.code, mp4.sent.length], ['server', 0], 'an MP4 nobody could read is never sent');
});

test('each failure has a code of its own, a quick tap is nothing said, and a hold ends by itself at 30 seconds', async () => {
  const denied = browser({ mic: 'denied' }); const S = await fresh();
  const r = await hold(S, { server: () => answer(200, {}) });
  assert.deepEqual([r.code, r.sent.length, denied.log], ['denied', 0, ['mic ["audio"]']], 'refused: nothing recorded, and the browser\'s own is not tried (it would be refused too)');
  assert.equal(denied.stored[S.EAR_KEY], undefined);
  browser(); const S2 = await fresh();
  assert.equal((await hold(S2, { server: () => { throw new TypeError('Load failed'); } })).code, 'offline');
  const again = browser(); const S3 = await fresh();
  assert.equal((await hold(S3, { server: () => answer(429, { limited: true }) })).code, 'limited');
  assert.equal(again.stored[S3.EAR_KEY], undefined, 'too many, or no connection, is not our server failing: its ears stay');
  browser({ recognition: 'not-allowed', mic: 'none' }); const S4 = await fresh();
  assert.equal((await hold(S4)).code, 'denied');
  browser({ recognition: 'network', mic: 'none' }); const S5 = await fresh();
  assert.equal((await hold(S5)).code, 'offline');
  // A quick tap: shorter than a word.
  const tap = browser(); const S6 = await fresh();
  const quick = await hold(S6, { ms: 20, server: () => answer(200, { transcript: 'never asked' }) });
  assert.deepEqual([quick.text, quick.sent.length], ['', 0]); assert.ok(tap.tracks.every((t) => t.stopped));
  assert.ok(S6.TAP_MS >= 150 && S6.TAP_MS <= 400);
  // 30 seconds: the recorder is stopped by the clock, not by the finger.
  assert.equal(S6.RECORD_MAX_MS, 30000);
  assert.match(read('lib/trent/speech.js'), /await Promise\.race\(\[Promise\.resolve\(stop\), new Promise\(\(r\) => \{ timer = setTimeout\(r, RECORD_MAX_MS\); \}\)\]\);/);
});

test('the sound is never stored: no storage is written but the one note of which ears to use', async () => {
  const b = browser(); const S = await fresh();
  await hold(S, { server: () => answer(200, { transcript: 'hello' }) });
  await hold(S, { server: () => answer(200, { transcript: 'hello again' }) });
  assert.deepEqual(b.stored, {}, 'two holds heard by our server: nothing in any storage');
  assert.deepEqual(b.log.filter((l) => /\.set /.test(l)), []);
  await hold(S, { server: () => answer(500, {}) });
  assert.deepEqual(b.stored, { 'rl-trent-ear': 'browser' }, 'the only thing ever kept: which ears to use, for the session');
  assert.deepEqual(b.urls, [], 'no recording is given an address in the page');
  // In the source: no storage of any kind beyond that note, no download, and no log line.
  const src = read('lib/trent/speech.js').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(src, /localStorage|indexedDB|caches\.|document\.cookie|console\.|\.download|FileReader|sendBeacon/);
  assert.deepEqual(src.match(/sessionStorage\.(setItem|getItem)\(EAR_KEY[^)]*\)/g), ['sessionStorage.getItem(EAR_KEY)', "sessionStorage.setItem(EAR_KEY, 'browser')"]);
  assert.equal((src.match(/sessionStorage/g) || []).length, 2);
  assert.equal((src.match(/createObjectURL/g) || []).length, 1, 'the one address made is the hosted voice\'s reply, and it is taken away after');
  assert.match(src, /finally \{ if \(url\) \{ try \{ window\.URL\.revokeObjectURL\(url\); \}/);
  assert.match(src, /\} finally \{ letGo\(\); \}/, 'the microphone is let go whatever happened');
  // The component hands the recording to the route and keeps nothing either.
  const host = read('components/trent/Trent.js').replace(/\/\/[^\n]*/g, '');
  assert.match(host, /const transcribe = \(payload\) => adapter\.fetch\('\/api\/trent\/transcribe'/);
  assert.doesNotMatch(host, /payload\)[^;]*localStorage|audio[^;]*setItem|Blob|FileReader/);
});

test('the voice: the device\'s own, woken inside the press; with google the reply is played after an unlocked press; never an error', async () => {
  // The device's voice: a local one, never one that sends the text away.
  const b = browser(); const S = await fresh();
  S.ready();
  assert.deepEqual(b.said, [{ text: '', voice: null, volume: 0 }], 'inside the press: a silent word wakes the voice');
  assert.equal(b.players.length, 0, 'the audio player is not made for the device\'s voice');
  assert.equal(await S.speak('The rent is set.'), true);
  assert.deepEqual(b.said[1], { text: 'The rent is set.', voice: 'Device', volume: undefined });
  browser({ voices: 'remote' }); const S2 = await fresh();
  assert.equal(await S2.speak('Hello.'), false, 'only a voice that would send the text away: silence, and the words on screen');
  browser({ voices: 'none' }); const S3 = await fresh();
  assert.equal(await S3.speak('Hello.'), false); assert.equal(await S3.speak(''), false);
  const bare = browser({ voices: 'unlisted' }); const S4 = await fresh();
  assert.equal(await S4.speak('Hello.'), true); assert.equal(bare.said[0].voice, null, 'no list of voices at all: the device\'s default says it');
  // TRENT_VOICE 'google': woken by the press, asked of our route, played on the same player.
  const g = browser(); const S5 = await fresh();
  S5.ready({ voice: 'google' }); S5.ready({ voice: 'google' });
  assert.equal(g.players.length, 1, 'one player for the page'); assert.equal(g.players[0].plays.length, 2); assert.ok(g.players[0].plays.every((p) => p.startsWith('data:audio/wav;base64,')), 'the press plays a moment of silence on it');
  const asked = [];
  const heard = await S5.speak('The rent is set.', { voice: 'google', synthesize: async (text) => { asked.push(text); return new Response(new Uint8Array([73, 68, 51, 1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }); } });
  assert.equal(heard, true); assert.deepEqual(asked, ['The rent is set.'], 'speak asks the route once');
  assert.deepEqual(g.players[0].plays.slice(2), ['blob:fake/0'], 'and the sound plays on the player the press woke');
  assert.deepEqual(g.urls, [{ url: 'blob:fake/0', size: 6, live: false }], 'its address is taken away once it has played');
  assert.equal(g.said.filter((x) => x.text).length, 0, 'the device\'s voice says nothing when the hosted one did');
  // The hosted voice fails: the device's says it. Never silent where any voice can speak.
  for (const [what, synthesize, opts] of [
    ['the route fails', async () => new Response('{}', { status: 502 }), {}],
    ['no connection', async () => { throw new TypeError('Load failed'); }, {}],
    ['an empty answer', async () => new Response(new Uint8Array(0), { status: 200 }), {}],
    ['the phone will not play it', async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }), { player: 'blocked' }],
  ]) {
    const f = browser(opts); const Sx = await fresh();
    Sx.ready({ voice: 'google' });
    assert.equal(await Sx.speak('Still said.', { voice: 'google', synthesize }), true, what);
    assert.deepEqual(f.said.filter((x) => x.text).map((x) => [x.text, x.voice]), [['Still said.', 'Device']], `${what}: the device's voice says it`);
    assert.ok(f.urls.every((u) => !u.live), `${what}: no address left behind`);
  }
  // The default is the device's voice, and quiet stops either.
  const d = browser(); const S6 = await fresh();
  assert.equal(S6.TRENT_VOICE, 'device');
  let called = 0;
  await S6.speak('Hello.', { synthesize: async () => { called += 1; return new Response('', { status: 200 }); } });
  assert.equal(called, 0, 'with the device voice the route is never asked'); assert.equal(d.said.filter((x) => x.text).length, 1);
  S6.quiet(); assert.ok(d.log.includes('synth.cancel'));
  delete globalThis.window;
  const S7 = await fresh();
  assert.equal(await S7.speak('No browser here.'), false); S7.ready(); S7.quiet();
  await assert.rejects(S7.listen(null, Promise.resolve()), (e) => e.code === 'unavailable');
});

test('the test guard: no test server reaches Google\'s speech or text to speech host, and no walk\'s browser lets a request for one out', async () => {
  const { spawnSync } = await import('node:child_process');
  const { isGoogleVoiceHost, GOOGLE_VOICE_HOSTS, readTestEnv } = await import('./helpers/realServices.mjs');
  for (const host of ['speech.googleapis.com', 'texttospeech.googleapis.com', 'us-speech.googleapis.com', 'eu.texttospeech.googleapis.com']) assert.equal(isGoogleVoiceHost(host), true, host);
  for (const host of ['googleapis.com', 'speech.googleapis.com.example.com', 'notspeech.googleapis.com', 'localhost', '']) assert.equal(isGoogleVoiceHost(host), false, host);
  assert.ok(GOOGLE_VOICE_HOSTS instanceof RegExp);
  // A process on the test environment: a request for either host fails in the process.
  const preload = new URL('./helpers/testEnv.mjs', import.meta.url).href;
  const probe = "const out = []; for (const u of ['https://speech.googleapis.com/v1/speech:recognize', 'https://texttospeech.googleapis.com/v1/text:synthesize']) { try { await fetch(u, { method: 'POST', body: '{}' }); out.push('sent'); } catch (e) { out.push(e.message); } } process.stdout.write(JSON.stringify([out, process.env.GOOGLE_VOICE_KEY || null]));";
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/SUPABASE|RESEND|ANTHROPIC|^KV_|GOOGLE|NODE_OPTIONS|__NEXT/.test(k)) delete env[k];
  const run = spawnSync(process.execPath, ['--import', preload, '--input-type=module', '-e', probe], { env, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), [['fetch failed: a test server never reaches speech.googleapis.com', 'fetch failed: a test server never reaches texttospeech.googleapis.com'], null], 'refused in the process, and no key is set by the test environment');
  assert.equal(Object.keys(readTestEnv()).some((k) => /GOOGLE/.test(k)), false, 'tests/test.env sets no Google value');
  // The fake stands in front of both hosts, and sets a key that opens nothing.
  const fakeSrc = read('tests/helpers/fakeVoice.mjs');
  assert.match(fakeSrc, /if \(!isGoogleVoiceHost\(url\.hostname\)\) return real\(input, init\);/); assert.match(fakeSrc, /FAKE_VOICE_KEY = 'fake-google-voice-key'/);
  // A walk's browser: the same guard that stops the map hosts stops these, and counts them.
  const guard = read('tests/helpers/noSupabase.mjs');
  assert.match(guard, /const isGoogle = \(h\) => isGoogleMapHost\(h\) \|\| isGoogleVoiceHost\(h\);/); assert.match(guard, /await ctx\.route\(\(url\) => isGoogle\(url\.hostname\)/);
  // The app asks Google from the server alone: no browser code names either host.
  for (const f of ['lib/trent/speech.js', 'components/trent/Trent.js', 'components/trent/TrentTalk.js']) assert.doesNotMatch(read(f), /googleapis/, f);
  assert.equal((read('lib/trent/voice.js').match(/process\.env\.GOOGLE_VOICE_KEY/g) || []).length, 1, 'the key is read in one place');
});
