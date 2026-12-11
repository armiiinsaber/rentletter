// lib/trent/speech.js  BROWSER. Trent's ears and voice, behind two functions:
//
//   listen(start, stop, { transcribe }) -> Promise<string>
//       hears until stop settles and answers the transcript ('' when nothing was said). start()
//       is called once the microphone is live. stop is a promise the caller settles when the
//       realtor lets go. transcribe(payload) posts { audio, type } to /api/trent/transcribe and
//       answers the Response. Rejects with an Error whose code says why:
//         denied       the microphone was refused
//         offline      the request did not leave the device
//         limited      too many in a minute
//         server       our server could not hear it; the next hold uses the browser's own ears
//         unavailable  no way to hear in this browser
//         failed       the browser's own recognition did not start, or broke
//   speak(text, { synthesize }) -> Promise<boolean>
//       says the text and resolves when it ends: true when a voice said it, false when none
//       could (the words are on screen either way). synthesize(text) posts to /api/trent/speak
//       and answers the Response; it is asked only while TRENT_VOICE is 'google'.
//
// EARS, in this order.
//   1. Our server. While the control is held the browser records with MediaRecorder, in whatever
//      format it has (WebM in Chrome, MP4 on an iPhone, in Safari and in the installed app alike),
//      for RECORD_MAX_MS at most. The recording is made into a 16 kHz mono WAV here, because the
//      service reads no MP4, and sent to /api/trent/transcribe.
//   2. The browser's own recognition, where our server could not hear (from the next hold on, for
//      the rest of the browser session) or where this browser cannot record at all (in the same
//      hold). It sends the sound to the browser maker's service.
//   3. Neither: the caller puts its text field in the control's place.
// THE SOUND IS NEVER KEPT. A recording lives in this page's memory from the hold to the answer
// and is dropped: nothing is written to storage of any kind, and the microphone is let go the
// moment the realtor lets go, so an iPhone gives the speaker back to the voice.
// The microphone is asked for by the browser itself at the first hold, never before.
//
// VOICE. TRENT_VOICE picks it: 'device', a voice installed on the device (one that would send
// the text away is never used), or 'google', GOOGLE_VOICE through /api/trent/speak. Where the
// hosted voice fails the device's says it.
// ready() is called inside the realtor's own press, at the press and again at the release: an
// iPhone lets a page speak only from inside a tap, and on a touch screen it is the release that
// counts as one. It wakes the device's voice and the page's one audio player there, so the reply
// can be heard when it arrives a moment later. quiet() stops what is being said.
export const TRENT_VOICE = 'device'; // 'device' | 'google'
// The hosted voice: Charon, a Chirp 3 HD voice, United States English (the service has no
// Canadian English voice). An even, plain speaking man's voice.
export const GOOGLE_VOICE = 'en-US-Chirp3-HD-Charon';

const fail = (code) => Object.assign(new Error(`speech ${code}`), { code });
const recognitionOf = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
const synthOf = () => (typeof window === 'undefined' ? null : window.speechSynthesis || null);
export const LANGUAGE = 'en-CA';
// How long recognition may take to give its last words once it is told to stop.
const END_WAIT = 2500;
// A hold this long with the microphone still not live is a recognition that did not start.
export const START_WAIT = 700;
export const RECORD_MAX_MS = 30000;
// A hold shorter than this is a tap: nothing was said.
export const TAP_MS = 250;
export const WAV_RATE = 16000;
// Which ears the next hold uses, kept for the browser session once our server could not hear.
export const EAR_KEY = 'rl-trent-ear';
let ear = null;
const earNow = () => {
  if (ear) return ear;
  try { ear = window.sessionStorage.getItem(EAR_KEY) === 'browser' ? 'browser' : 'server'; } catch (e) { ear = 'server'; }
  return ear;
};
const useBrowserEars = () => { ear = 'browser'; try { window.sessionStorage.setItem(EAR_KEY, 'browser'); } catch (e) { /* this page alone */ } };
const canRecord = () => typeof window !== 'undefined' && !!window.navigator && !!window.navigator.mediaDevices && typeof window.navigator.mediaDevices.getUserMedia === 'function' && typeof window.MediaRecorder === 'function';

// ── Ears 1: record, make a WAV, ask our server ──
const RECORD_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
// -> { blob, ms } | null (let go before anything was recorded). Rejects denied or norecord.
async function record(start, stop) {
  let released = false;
  Promise.resolve(stop).then(() => { released = true; });
  let stream;
  try { stream = await window.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { throw fail(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'norecord'); }
  const letGo = () => { try { for (const t of stream.getTracks()) t.stop(); } catch (e) { /* already gone */ } };
  if (released) { letGo(); return null; }
  try {
    const type = RECORD_TYPES.find((t) => { try { return window.MediaRecorder.isTypeSupported(t); } catch (e) { return false; } });
    const rec = type ? new window.MediaRecorder(stream, { mimeType: type }) : new window.MediaRecorder(stream);
    const parts = [];
    const ended = new Promise((resolve, reject) => {
      rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
      rec.onstop = () => resolve();
      rec.onerror = () => reject(fail('norecord'));
    });
    const began = Date.now();
    rec.start();
    try { if (start) start(); } catch (e) { /* the caller's own */ }
    let timer = 0;
    await Promise.race([Promise.resolve(stop), new Promise((r) => { timer = setTimeout(r, RECORD_MAX_MS); })]);
    clearTimeout(timer);
    const ms = Date.now() - began;
    try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { throw fail('norecord'); }
    await ended;
    return { blob: new Blob(parts, { type: rec.mimeType || type || '' }), ms };
  } catch (e) {
    throw e && e.code ? e : fail('norecord');
  } finally { letGo(); }
}

const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return window.btoa(s); };
// A recording of any kind the browser can read -> the bytes of a 16 kHz mono 16 bit WAV.
export async function toWav(blob) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx) throw fail('nowav');
  const bytes = await blob.arrayBuffer();
  let ctx;
  try { ctx = new Ctx(1, 1, WAV_RATE); } catch (e) { ctx = new Ctx(1, 1, 44100); }
  // Safari took a callback here before it gave a promise: both are heard.
  const sound = await new Promise((resolve, reject) => { const p = ctx.decodeAudioData(bytes, resolve, reject); if (p && typeof p.then === 'function') p.then(resolve, reject); });
  const from = sound.sampleRate; const frames = sound.length; const channels = sound.numberOfChannels;
  const mixed = new Float32Array(frames);
  for (let c = 0; c < channels; c++) { const data = sound.getChannelData(c); for (let i = 0; i < frames; i++) mixed[i] += data[i] / channels; }
  // To 16 kHz where the browser decoded at another rate: each sample out is the mean of the samples it spans.
  const step = from / WAV_RATE; const n = Math.max(0, Math.floor(frames / step));
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at, s) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); text(8, 'WAVE'); text(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, WAV_RATE, true); out.setUint32(28, WAV_RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step); const b = Math.max(a + 1, Math.min(frames, Math.floor((i + 1) * step)));
    let sum = 0; for (let k = a; k < b; k++) sum += mixed[k];
    const v = Math.max(-1, Math.min(1, sum / (b - a)));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Uint8Array(out.buffer);
}

async function hearByServer(start, stop, transcribe) {
  const taken = await record(start, stop);
  if (!taken || taken.ms < TAP_MS || !taken.blob.size) return '';
  let payload;
  try { payload = { audio: toBase64(await toWav(taken.blob)), type: 'audio/wav' }; }
  catch (e) {
    // No WAV could be made: a WebM or Ogg recording is one the service reads as it is.
    const type = String(taken.blob.type || '').split(';')[0];
    if (type !== 'audio/webm' && type !== 'audio/ogg') throw fail('server');
    payload = { audio: toBase64(new Uint8Array(await taken.blob.arrayBuffer())), type };
  }
  let res;
  try { res = await transcribe(payload); } catch (e) { throw fail('offline'); }
  payload = null;
  if (res.status === 429) throw fail('limited');
  if (!res.ok) throw fail('server');
  const j = await res.json().catch(() => null);
  if (!j || typeof j.transcript !== 'string') throw fail('server');
  return j.transcript.replace(/\s+/g, ' ').trim();
}

// ── Ears 2: the browser's own recognition ──
function hearByBrowser(start, stop) {
  return new Promise((resolve, reject) => {
    const Recognition = recognitionOf();
    if (!Recognition) { reject(fail('unavailable')); return; }
    const began = Date.now();
    let rec; let started = false; let settled = false; let finals = ''; let interim = ''; let timer = 0;
    const done = (fn, value) => { if (settled) return; settled = true; clearTimeout(timer); fn(value); };
    const heard = () => `${finals} ${interim}`.replace(/\s+/g, ' ').trim();
    try {
      rec = new Recognition();
      rec.lang = LANGUAGE; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
      rec.onstart = () => { started = true; try { if (start) start(); } catch (e) { /* the caller's own */ } };
      rec.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]; const said = r && r[0] ? r[0].transcript : '';
          if (r && r.isFinal) finals += ` ${said}`; else interim += ` ${said}`;
        }
      };
      rec.onerror = (e) => {
        const kind = e && e.error;
        if (kind === 'not-allowed' || kind === 'service-not-allowed') done(reject, fail(started ? 'failed' : 'denied'));
        else if (kind === 'no-speech' || kind === 'aborted') done(resolve, heard());
        else if (kind === 'network') done(reject, fail('offline'));
        else done(reject, fail('failed'));
      };
      rec.onend = () => { if (started) done(resolve, heard()); else done(reject, fail('failed')); };
      rec.start();
    } catch (e) { done(reject, fail('failed')); return; }
    Promise.resolve(stop).then(() => {
      if (settled) return;
      // Let go before it ever started. After a real hold that is a failure to start; after a
      // quick tap it is too soon to tell, and nothing was said.
      if (!started) { if (Date.now() - began >= START_WAIT) done(reject, fail('failed')); else done(resolve, ''); try { rec.abort(); } catch (e) { /* gone */ } return; }
      try { rec.stop(); } catch (e) { done(resolve, heard()); return; }
      timer = setTimeout(() => done(resolve, heard()), END_WAIT);
    });
  });
}

export function listen(start, stop, { transcribe = null } = {}) {
  if (typeof window === 'undefined') return Promise.reject(fail('unavailable'));
  if (earNow() === 'server' && transcribe && canRecord()) {
    return hearByServer(start, stop, transcribe).catch((e) => {
      // This browser could not record at all: its own recognition, in the same hold.
      if (e && e.code === 'norecord') return hearByBrowser(start, stop);
      // Our server could not hear it: the browser's own from the next hold on.
      if (e && e.code === 'server') useBrowserEars();
      throw e;
    });
  }
  return hearByBrowser(start, stop);
}

// ── The voice ──
// A voice on the device, in the realtor's English first. Never one that sends the text away.
function voiceOf(synth) {
  let voices = [];
  try { voices = synth.getVoices() || []; } catch (e) { voices = []; }
  const local = voices.filter((v) => v && v.localService === true && /^en([-_]|$)/i.test(v.lang || ''));
  return { known: voices.length > 0, voice: local.find((v) => /^en[-_]CA$/i.test(v.lang)) || local.find((v) => v.default) || local.find((v) => /^en[-_]US$/i.test(v.lang)) || local[0] || null };
}
// Some browsers list their voices a moment after the first ask.
const voicesListed = (synth) => new Promise((resolve) => {
  if (voiceOf(synth).known || typeof synth.addEventListener !== 'function') { resolve(); return; }
  const done = () => { clearTimeout(timer); try { synth.removeEventListener('voiceschanged', done); } catch (e) { /* gone */ } resolve(); };
  const timer = setTimeout(done, 300);
  synth.addEventListener('voiceschanged', done);
});

async function sayByDevice(said) {
  const synth = synthOf();
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return false;
  await voicesListed(synth);
  const { known, voice } = voiceOf(synth);
  // Voices are listed and none is on the device in English: silence, and the words on screen.
  // No list at all (some phones never give one): the device's own default voice says it.
  if (known && !voice) return false;
  return new Promise((resolve) => {
    let over = false; let timer = 0;
    const end = (heard) => { if (over) return; over = true; clearTimeout(timer); resolve(heard); };
    try {
      const u = new window.SpeechSynthesisUtterance(said);
      if (voice) u.voice = voice;
      u.lang = (voice && voice.lang) || LANGUAGE; u.rate = 1; u.pitch = 1;
      u.onend = () => end(true); u.onerror = () => end(false);
      synth.cancel();
      synth.speak(u);
      // Some browsers never say that a voice ended: the wait is bounded by the length of the words.
      timer = setTimeout(() => end(true), 4000 + said.length * 90);
    } catch (e) { end(false); }
  });
}

// The page's one audio player, for the hosted voice. An iPhone plays a sound that was not started
// by a tap only on a player that a tap has already played: ready() plays a moment of silence on
// it inside the press, and the reply is played on the same one.
let player = null;
let silence = '';
const silenceUrl = () => {
  if (silence) return silence;
  // A tenth of a second of silence: an 8 kHz, 8 bit mono WAV.
  const n = 800; const b = new Uint8Array(44 + n); const v = new DataView(b.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) b[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + n, true); text(8, 'WAVE'); text(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); text(36, 'data'); v.setUint32(40, n, true);
  b.fill(128, 44);
  silence = `data:audio/wav;base64,${toBase64(b)}`;
  return silence;
};
function playerOf() {
  if (player || typeof window === 'undefined' || typeof window.Audio !== 'function') return player;
  player = new window.Audio();
  player.preload = 'auto';
  try { player.setAttribute('playsinline', ''); } catch (e) { /* not an element here */ }
  return player;
}
let busy = false;
function wakePlayer() {
  const p = playerOf();
  if (!p || busy) return;
  try { p.src = silenceUrl(); const playing = p.play(); if (playing && typeof playing.catch === 'function') playing.catch(() => {}); } catch (e) { /* the device's voice says the reply */ }
}

async function sayByGoogle(said, synthesize) {
  const p = playerOf();
  if (!p || typeof synthesize !== 'function') return false;
  let res;
  try { res = await synthesize(said); } catch (e) { return false; }
  if (!res || !res.ok) return false;
  let url = '';
  try {
    const sound = await res.blob();
    if (!sound.size) return false;
    url = window.URL.createObjectURL(sound);
    return await new Promise((resolve) => {
      let over = false; let timer = 0;
      const end = (heard) => { if (over) return; over = true; clearTimeout(timer); p.onended = null; p.onerror = null; p.onpause = null; busy = false; resolve(heard); };
      busy = true;
      p.onended = () => end(true); p.onerror = () => end(false);
      p.src = url;
      const playing = p.play();
      // Stopped by quiet(): it was being heard, and is over.
      const stopped = () => { p.onpause = () => end(true); };
      if (playing && typeof playing.then === 'function') playing.then(stopped, () => end(false)); else stopped();
      timer = setTimeout(() => end(true), 6000 + said.length * 110);
    });
  } catch (e) { busy = false; return false; } finally { if (url) { try { window.URL.revokeObjectURL(url); } catch (e) { /* gone */ } } }
}

export async function speak(text, { synthesize = null, voice = TRENT_VOICE } = {}) {
  const said = String(text || '').trim();
  if (!said || typeof window === 'undefined') return false;
  if (voice === 'google' && (await sayByGoogle(said, synthesize))) return true;
  return sayByDevice(said);
}

export function quiet() {
  const synth = synthOf();
  if (synth) { try { synth.cancel(); } catch (e) { /* nothing was being said */ } }
  if (player && busy) { try { player.pause(); } catch (e) { /* nothing was playing */ } }
}

export function ready({ voice = TRENT_VOICE } = {}) {
  if (typeof window === 'undefined') return;
  const synth = synthOf();
  if (synth && typeof window.SpeechSynthesisUtterance === 'function') {
    try { synth.getVoices(); const u = new window.SpeechSynthesisUtterance(''); u.volume = 0; synth.speak(u); } catch (e) { /* the first reply may be silent */ }
  }
  if (voice === 'google') wakePlayer();
}
