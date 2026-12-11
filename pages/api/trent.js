// /api/trent  POST. Trent, the voice helper in the realtor's dashboard (components/trent).
//
//   { action: 'on' }                         is Trent on for this browser? { on, name }. Asked once
//                                            a browser session by the shell (components/trent/
//                                            useTrentOn.js). While Trent is the founder office's
//                                            alone (lib/trent/access.js, lib/trent/gate.js) a
//                                            browser with no live office session is answered
//                                            { on: false } before any session or database read.
//   { transcript, screen, turns, carried }   one turn: what the realtor said (1,000 characters at
//                                            most), the screen as the page registered it and the
//                                            last six turns -> { reply, calls }. carried: the
//                                            second half of one request, after its first half
//                                            opened another screen (the form, from the dashboard).
// The reply is one or two sentences and 25 words at most, cut here at the end of a sentence
// before it is sent (lib/trent/rules.js shortReply), whatever the model wrote. What the realtor
// said aloud is heard by /api/trent/transcribe and, with the hosted voice, said by
// /api/trent/speak: this route takes and gives words alone.
//
// A turn needs a signed in realtor with an unlocked plan (lib/realtorRoute.js withRealtor: a tenant
// only login is refused there, 401) and, until the switch is thrown, the office session too (404
// otherwise, as if the route were not there). It writes nothing: no table, no file, no log line
// holds the transcript, the screen or the reply. It asks the Anthropic API once, with the four
// tools of lib/trent/prompt.js, and checks every tool call against the screen it was sent before
// answering (lib/trent/rules.js checkCalls): an id that is not on the screen, a value that does not
// fit its field, a fill of the photos or the address and a route off the list are dropped and the
// reply says so; a press of a confirm action goes back as needsTap, never as a press.
// 20 turns a minute for each realtor (lib/trent/limit.js): past that the answer is a calm line to
// say aloud, 429, and no model call.
import Anthropic from '@anthropic-ai/sdk';
import { withRealtor } from '../../lib/realtorRoute';
import { describeAiError } from '../../lib/aiErrors';
import { trentOn, turnTaken } from '../../lib/trent/gate';
import { nameOf, cleanSnapshot, cleanTurns, plainSaid, checkCalls, droppedLine, wordsIn, TRANSCRIPT_MAX, REPLY_WORDS } from '../../lib/trent/rules';
import { TRENT_MODEL, TRENT_MAX_TOKENS, TRENT_REQUEST, TRENT_CALL, TRENT_TOOLS, systemPrompt, buildMessages, readAnswer, fallbackReply, spoken, REFUSED_LINE, UNREACHED_LINE } from '../../lib/trent/prompt';

export const config = { api: { bodyParser: { sizeLimit: '100kb' } }, maxDuration: 30 };

const realtor = withRealtor(async ({ user, gate }, req, res) => {
  if (!(await trentOn(req))) return res.status(404).json({ error: 'Not found.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = nameOf(gate && gate.profile);
  if (body.action === 'on') return res.status(200).json({ on: true, name });

  if (typeof body.transcript !== 'string' || body.transcript.length > TRANSCRIPT_MAX) return res.status(400).json({ error: `Say it in ${TRANSCRIPT_MAX.toLocaleString('en-CA')} characters or fewer.` });
  const transcript = plainSaid(body.transcript);
  if (!transcript) return res.status(400).json({ error: 'Nothing was said.' });
  const snapshot = cleanSnapshot(body.screen);
  const turns = cleanTurns(body.turns);

  const limit = await turnTaken(user.id);
  if (!limit.ok) return res.status(429).json({ reply: limit.message, calls: [], limited: true });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ reply: UNREACHED_LINE, calls: [] });

  let answer;
  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const message = await anthropic.messages.create({
      model: TRENT_MODEL,
      max_tokens: TRENT_MAX_TOKENS,
      ...TRENT_REQUEST,
      system: systemPrompt(name),
      tools: TRENT_TOOLS,
      messages: buildMessages({ turns, snapshot, transcript, carried: body.carried === true }),
    }, { ...TRENT_CALL });
    answer = readAnswer(message);
  } catch (e) {
    // The structured line names the failure and never the words said or the screen.
    const ai = describeAiError(e, '[trent]');
    return res.status(ai.status).json({ reply: UNREACHED_LINE, calls: [], code: ai.code });
  }
  if (answer.refused) return res.status(200).json({ reply: REFUSED_LINE, calls: [] });

  const { calls, dropped } = checkCalls(snapshot, answer.calls);
  const left = droppedLine(dropped);
  // The whole reply keeps to the limit: the model's words give way to the line about a skipped step.
  const said = (left ? spoken(answer.reply, REPLY_WORDS - wordsIn(left)) : answer.reply) || fallbackReply(calls);
  return res.status(200).json({ reply: left ? `${said} ${left}` : said, calls, dropped: dropped.length });
}, { label: '[trent]' });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // The shell's one question a session, answered for a browser with no office session before
  // anything is read: no realtor's page pays for a helper it does not have.
  if (req.method === 'POST' && req.body && req.body.action === 'on' && !(await trentOn(req))) return res.status(200).json({ on: false });
  return realtor(req, res);
}
