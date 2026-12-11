// /api/trent/transcribe  POST { audio, type } -> { transcript }
// Trent's ears (components/trent, lib/trent/speech.js): what the realtor said while the talk
// control was held, recorded in the browser and sent here as base64, at most 30 seconds. This
// route hands it to Google Speech to Text (lib/trent/voice.js, the server only GOOGLE_VOICE_KEY),
// English (Canada) first, and answers the words. '' when nothing was said.
//
// Who: a signed in realtor with an unlocked plan (lib/realtorRoute.js withRealtor: a tenant only
// login is refused there, 401) who has Trent (lib/trent/gate.js: 404 otherwise, as if the route
// were not there). 20 a minute for each realtor, as a turn is (lib/trent/limit.js, a count of its
// own): past that 429 and nothing is sent to Google.
// THE SOUND IS NEVER KEPT. It is in this request's memory until Google has answered and nowhere
// after: no table, no file, no key value entry and no log line holds the sound or the words. A
// failure is answered with a short code and no detail.
import { withRealtor } from '../../../lib/realtorRoute';
import { trentOn, turnTaken } from '../../../lib/trent/gate';
import { hear, audioConfig, isBase64, AUDIO_MAX } from '../../../lib/trent/voice';

export const config = { api: { bodyParser: { sizeLimit: '2mb' } }, maxDuration: 30 };

const STATUS = { off: 503, sound: 400, refused: 502, limited: 503, failed: 502 };

export default withRealtor(async ({ user }, req, res) => {
  if (!(await trentOn(req))) return res.status(404).json({ error: 'Not found.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!audioConfig(body.type) || !isBase64(body.audio) || body.audio.length > AUDIO_MAX) return res.status(400).json({ error: 'That recording could not be read.', code: 'sound' });
  const limit = await turnTaken(user.id, 'hear');
  if (!limit.ok) return res.status(429).json({ error: limit.message, limited: true });
  const heard = await hear({ audio: body.audio, type: body.type });
  if (!heard.ok) return res.status(STATUS[heard.code] || 502).json({ error: 'That could not be heard just now.', code: heard.code });
  return res.status(200).json({ transcript: heard.transcript });
}, { label: '[trent transcribe]' });
