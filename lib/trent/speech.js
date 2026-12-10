// lib/trent/speech.js  BROWSER. Trent's ears and voice, behind two functions:
//
//   listen(start, stop) -> Promise<string>   hears until stop settles and answers the transcript
//                                            ('' when nothing was said). start() is called once
//                                            the microphone is live. stop is a promise the caller
//                                            settles when the realtor lets go. Rejects with an
//                                            Error whose code is 'unavailable' (no recognition in
//                                            this browser), 'denied' (the microphone was refused)
//                                            or 'failed' (it did not start, or broke).
//   speak(text) -> Promise<void>             says the text and resolves when it ends (at once
//                                            where there is no voice to say it with).
//
// Build 1 uses the browser's own speech recognition and speech synthesis. Build 2 puts hosted
// services behind the same two functions; nothing outside this file knows which it is.
// The microphone is asked for by the browser itself at the first listen, never before.
// Where the sound goes in this build: the browser's recognition sends it to the browser maker's
// service (Safari on an iPhone and a Mac: Apple; Chrome: Google). Nothing else leaves the device:
// the voice is one installed on the device (a voice that would send the text away is never used).
// quiet() stops what is being said. ready() is called inside the realtor's own tap or key press,
// so an iPhone lets the first reply be heard after the wait for the answer.
const fail = (code) => Object.assign(new Error(`speech ${code}`), { code });
const recognitionOf = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
const synthOf = () => (typeof window === 'undefined' ? null : window.speechSynthesis || null);
export const LANGUAGE = 'en-CA';
// How long recognition may take to give its last words once it is told to stop.
const END_WAIT = 2500;
// A hold this long with the microphone still not live is a recognition that did not start.
export const START_WAIT = 700;

export function listen(start, stop) {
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

// A voice on the device, in the realtor's English first. Never one that sends the text away.
function voiceOf(synth) {
  let voices = [];
  try { voices = synth.getVoices() || []; } catch (e) { voices = []; }
  const local = voices.filter((v) => v && v.localService === true && /^en([-_]|$)/i.test(v.lang || ''));
  return local.find((v) => /^en[-_]CA$/i.test(v.lang)) || local.find((v) => v.default) || local.find((v) => /^en[-_]US$/i.test(v.lang)) || local[0] || null;
}

export function speak(text) {
  return new Promise((resolve) => {
    const synth = synthOf();
    const said = String(text || '').trim();
    if (!synth || !said || typeof window.SpeechSynthesisUtterance !== 'function') { resolve(); return; }
    const voice = voiceOf(synth);
    if (!voice) { resolve(); return; }
    let over = false; let timer = 0;
    const end = () => { if (over) return; over = true; clearTimeout(timer); resolve(); };
    try {
      const u = new window.SpeechSynthesisUtterance(said);
      u.voice = voice; u.lang = voice.lang || LANGUAGE; u.rate = 1; u.pitch = 1;
      u.onend = end; u.onerror = end;
      synth.cancel();
      synth.speak(u);
      // Some browsers never say that a voice ended: the wait is bounded by the length of the words.
      timer = setTimeout(end, 4000 + said.length * 90);
    } catch (e) { end(); }
  });
}

export function quiet() { const synth = synthOf(); if (synth) { try { synth.cancel(); } catch (e) { /* nothing was being said */ } } }

let woken = false;
export function ready() {
  const synth = synthOf();
  if (woken || !synth || typeof window.SpeechSynthesisUtterance !== 'function') return;
  woken = true;
  try { synth.getVoices(); const u = new window.SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch (e) { /* the first reply may be silent */ }
}
