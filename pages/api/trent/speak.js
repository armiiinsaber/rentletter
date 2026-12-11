// /api/trent/speak  POST { text } -> the words as sound (audio/mpeg)
// Trent's hosted voice, used only while lib/trent/speech.js TRENT_VOICE is 'google': the reply is
// sent here and Google Text to Speech says it (lib/trent/voice.js, the server only
// GOOGLE_VOICE_KEY, the one voice named in lib/trent/speech.js GOOGLE_VOICE). The text is cut to
// what a reply is: one or two sentences, 25 words (lib/trent/rules.js shortReply).
//
// Who: a signed in realtor with an unlocked plan (lib/realtorRoute.js withRealtor: a tenant only
// login is refused there, 401) who has Trent (lib/trent/gate.js: 404 otherwise). 20 a minute for
// each realtor, as a turn is (lib/trent/limit.js, a count of its own).
// NOTHING IS KEPT: the words and the sound are in this request's memory alone, and the answer is
// marked never to be stored. A failure is a short code: the browser then says the reply with the
// device's own voice, and the words are on screen either way.
import { withRealtor } from '../../../lib/realtorRoute';
import { trentOn, turnTaken } from '../../../lib/trent/gate';
import { say } from '../../../lib/trent/voice';
import { plainSaid, shortReply } from '../../../lib/trent/rules';

export const config = { api: { bodyParser: { sizeLimit: '20kb' } }, maxDuration: 30 };

const STATUS = { off: 503, sound: 400, refused: 502, limited: 503, failed: 502 };

export default withRealtor(async ({ user }, req, res) => {
  if (!(await trentOn(req))) return res.status(404).json({ error: 'Not found.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const text = shortReply(plainSaid(body.text, 600));
  if (!text) return res.status(400).json({ error: 'Nothing to say.', code: 'sound' });
  const limit = await turnTaken(user.id, 'say');
  if (!limit.ok) return res.status(429).json({ error: limit.message, limited: true });
  const said = await say(text);
  if (!said.ok) return res.status(STATUS[said.code] || 502).json({ error: 'That could not be said just now.', code: said.code });
  res.setHeader('Content-Type', said.type);
  res.setHeader('Content-Length', String(said.audio.length));
  return res.status(200).send(said.audio);
}, { label: '[trent speak]' });
