// lib/trent/voice.js  SERVER ONLY. Trent's hosted ears and voice: Google Speech to Text and Google
// Text to Speech, behind two functions. pages/api/trent/transcribe.js and pages/api/trent/speak.js
// are their only callers.
//
//   hear({ audio, type })  -> { ok: true, transcript } | { ok: false, code }
//   say(text)              -> { ok: true, audio: Buffer, type } | { ok: false, code }
//
// THE KEY is GOOGLE_VOICE_KEY, read here and nowhere else, sent in the x-goog-api-key header and
// never in an address, so no log of a request line can hold it. Without it both answer
// { ok: false, code: 'off' } and nothing is sent.
// NOTHING IS KEPT. The sound and the words pass through memory for the one request: no file, no
// table, no key value entry and no log line holds them, here or in the routes. A failure is
// answered with a short code (off, sound, refused, limited, failed) and never with what was said.
// WHAT GOOGLE TAKES. Speech to Text v1 reads a WAV file's own header, so a WAV is sent with no
// encoding and no rate. The browser sends a 16 kHz mono WAV (lib/trent/speech.js makes one of
// whatever its recorder gave, an iPhone's MP4 included, which Google does not read). A WebM or
// Ogg recording with Opus sound is taken as it is, where a browser could not make the WAV.
// English (Canada) first, then English (United States).
import { GOOGLE_VOICE } from './speech.js';

export const HEAR_URL = 'https://speech.googleapis.com/v1/speech:recognize';
export const SAY_URL = 'https://texttospeech.googleapis.com/v1/text:synthesize';
export const HEAR_LANGUAGE = 'en-CA';
export const HEAR_ALSO = Object.freeze(['en-US']);
// 30 seconds of 16 kHz mono 16 bit sound is 960,000 bytes, 1,280,000 characters of base64.
export const AUDIO_MAX = 1400000;
export const SAY_MAX = 400;
export const VOICE_TIMEOUT = 12000;

// The kinds of sound taken, by the type the browser names -> what Google is told.
export function audioConfig(type) {
  const t = String(type || '').toLowerCase().split(';')[0].trim();
  if (t === 'audio/wav' || t === 'audio/x-wav' || t === 'audio/wave') return {};
  if (t === 'audio/webm') return { encoding: 'WEBM_OPUS', sampleRateHertz: 48000 };
  if (t === 'audio/ogg') return { encoding: 'OGG_OPUS', sampleRateHertz: 48000 };
  return null;
}
export const isBase64 = (v) => typeof v === 'string' && v.length > 0 && v.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

const keyOf = () => process.env.GOOGLE_VOICE_KEY || '';
async function ask(url, body) {
  const key = keyOf();
  if (!key) return { ok: false, code: 'off' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), VOICE_TIMEOUT);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal });
    if (r.status === 429) return { ok: false, code: 'limited' };
    if (r.status === 400) return { ok: false, code: 'sound' };
    if (r.status === 401 || r.status === 403) return { ok: false, code: 'refused' };
    if (!r.ok) return { ok: false, code: 'failed' };
    const json = await r.json().catch(() => null);
    return json && typeof json === 'object' ? { ok: true, json } : { ok: false, code: 'failed' };
  } catch (e) {
    return { ok: false, code: 'failed' };
  } finally { clearTimeout(timer); }
}

export async function hear({ audio, type }) {
  const config = audioConfig(type);
  if (!config || !isBase64(audio) || audio.length > AUDIO_MAX) return { ok: false, code: 'sound' };
  const request = (also) => ask(HEAR_URL, {
    config: { ...config, languageCode: HEAR_LANGUAGE, ...(also ? { alternativeLanguageCodes: [...HEAR_ALSO] } : {}), maxAlternatives: 1, enableAutomaticPunctuation: true },
    audio: { content: audio },
  });
  let r = await request(true);
  // A request Google will not take is tried once more as English (Canada) alone: the second
  // language is an extra, and a hold must not be lost to it.
  if (!r.ok && r.code === 'sound') r = await request(false);
  if (!r.ok) return r;
  const results = Array.isArray(r.json.results) ? r.json.results : [];
  const transcript = results.map((x) => (x && Array.isArray(x.alternatives) && x.alternatives[0] && typeof x.alternatives[0].transcript === 'string' ? x.alternatives[0].transcript : '')).join(' ').replace(/\s+/g, ' ').trim();
  return { ok: true, transcript };
}

export async function say(text) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, SAY_MAX);
  if (!words) return { ok: false, code: 'sound' };
  const r = await ask(SAY_URL, { input: { text: words }, voice: { languageCode: GOOGLE_VOICE.slice(0, 5), name: GOOGLE_VOICE }, audioConfig: { audioEncoding: 'MP3' } });
  if (!r.ok) return r;
  if (!isBase64(r.json.audioContent)) return { ok: false, code: 'failed' };
  return { ok: true, audio: Buffer.from(r.json.audioContent, 'base64'), type: 'audio/mpeg' };
}
