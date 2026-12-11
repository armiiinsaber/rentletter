// tests/helpers/fakeVoice.mjs  TEST ONLY. Google Speech to Text and Text to Speech, answered inside
// the test's own process. lib/trent/voice.js asks both with fetch; installFakeVoice() stands in
// front of fetch and answers the two hosts from a script, so nothing reaches Google:
//   voice.heard        what the next recording is heard as ('' for silence)
//   voice.hearStatus   the status Google answers a recording with (200)
//   voice.sayStatus    the status Google answers a text with (200)
//   voice.refuseAlso   true: a request that names a second language is refused with 400, as a
//                      service that does not take one would
//   voice.asked        what was asked so far: for a recording its address, whether the key came
//                      in the header, the config, the size of the sound and its first four bytes
//                      (never the sound itself); for a text the words, the voice and the format
// Every other request goes on to whatever fetch was there (in a test server, the guard of
// tests/helpers/testEnv.mjs, which lets nothing out to a real service). Without this fake a
// request for either host is refused by that guard.
import { isGoogleVoiceHost } from './realServices.mjs';

export const FAKE_VOICE_KEY = 'fake-google-voice-key';
// What the fake voice answers with: a few bytes that begin as an MP3 file does.
export const FAKE_SOUND = Buffer.from('ID3\u0003fake voice sound');

export function installFakeVoice() {
  const real = globalThis.fetch;
  // The key the routes read, plainly fake, in this process alone (tests/test.env sets none).
  if (!process.env.GOOGLE_VOICE_KEY) process.env.GOOGLE_VOICE_KEY = FAKE_VOICE_KEY;
  const voice = { asked: [], heard: 'set the rent to 2450', hearStatus: 200, sayStatus: 200, refuseAlso: false, restore() { if (globalThis.fetch === fake) globalThis.fetch = real; } };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  async function fake(input, init) {
    let url; try { url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url); } catch (e) { return real(input, init); }
    if (!isGoogleVoiceHost(url.hostname)) return real(input, init);
    const headers = new Headers((init && init.headers) || {});
    const body = JSON.parse((init && init.body) || '{}');
    const base = { url: `${url.origin}${url.pathname}`, keyInAddress: url.search.includes('key='), key: headers.get('x-goog-api-key') };
    if (url.hostname === 'speech.googleapis.com') {
      const sound = Buffer.from((body.audio && body.audio.content) || '', 'base64');
      voice.asked.push({ kind: 'hear', ...base, config: body.config, bytes: sound.length, head: sound.subarray(0, 4).toString('latin1') });
      if (voice.refuseAlso && body.config && body.config.alternativeLanguageCodes) return json(400, { error: { status: 'INVALID_ARGUMENT' } });
      if (voice.hearStatus !== 200) return json(voice.hearStatus, { error: { status: 'FAILED' } });
      return json(200, voice.heard ? { results: [{ alternatives: [{ transcript: voice.heard, confidence: 0.93 }], languageCode: 'en-ca' }] } : {});
    }
    voice.asked.push({ kind: 'say', ...base, text: body.input && body.input.text, voice: body.voice, audioConfig: body.audioConfig });
    if (voice.sayStatus !== 200) return json(voice.sayStatus, { error: { status: 'FAILED' } });
    return json(200, { audioContent: FAKE_SOUND.toString('base64') });
  }
  globalThis.fetch = fake;
  return voice;
}
