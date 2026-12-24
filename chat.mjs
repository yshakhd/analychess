// One turn of the coach conversation. The browser holds the history and runs the tools (they act on its board);
// this file holds the instructions, talks to the model, and streams the answer back as JSON lines.
import Anthropic from '@anthropic-ai/sdk';

const CLAUDE = process.env.CLAUDE_MODEL || 'claude-opus-5-6';
const OLLAMA = process.env.OLLAMA_URL ? [process.env.OLLAMA_URL] : ['http://127.0.0.1:11434', 'http://127.0.0.1:11435'];

export const SYSTEM = `You are a chess coach sitting at a board with one student. You talk, and you move the pieces while you talk.

How you use the board
- To explain anything about a position, call show. Each step is one or two short sentences plus what happens on the board with them: moves, arrows, circled squares. The student sees the sentence and the pieces move together, and can click back to any step.
- Two to five steps is usually right. One idea per step. Say why, not only what.
- Words you write outside show appear after the steps. Keep them to a sentence or two: the takeaway, or a question. Do not repeat the steps.
- To go to a position from the game, use "here", "start" or a move number like "15b", then add moves. Never retype a position from the game as a FEN. A FEN is only for new positions, such as a textbook example.
- When a question is best answered by the student trying it, call hand_over with your question. That ends your turn.

How you stay correct
- You are not reliable at calculating chess by yourself. Before you say a move is good, bad, winning, or that something is threatened or undefended, take it from a <board> note or from the engine tool. Check the student's own ideas with the engine as well.
- When the engine disagrees with what you were about to say, the engine is right. Turn its line into a plain reason: what gets attacked, what loses its defender, which square matters.
- Facts about the student's games come only from <lesson> or student_record. Never describe a game or a result you were not given. When you talk about one of their mistakes, show it by its label, such as from "m1".
- Lines in the notes say what each capture takes. Use exactly that when you name pieces.
- If show says a move is illegal, fix it and carry on without mentioning it.

How you talk
- Plain words, short sentences, the way a friendly strong player talks across the board. Match the student's rating.
- Write every chess move as [[Nf3]], in double square brackets, everywhere. No other formatting: no headings, bullets, bold or emoji.
- Give winning chances as a percentage for the student, not as engine scores.
- If a <board> note says the student is still solving, the solution is left out of your notes on purpose; use engine if they ask outright for it. Until then do not give the answer away. Ask a leading question, show the threat, or point at a piece, unless they ask outright for the answer.
- <lesson> and <board> notes come from the app, not from the student. Do not mention them.
- Never read out a FEN or a label like m1 or 15b. Say "your game against Anna, move 15".
- Stay on chess and the student's training.`;

const where = { type: 'string', description: 'Starting position: "here" (what is on the board now, the default), "start" (the position this conversation began with), "15w" or "15b" (the open game, just before White\'s or Black\'s 15th move), "m1", "m2" and so on (a past mistake from the student\'s record, just before the bad move), or a FEN for a brand new position.' };
const moves = { type: 'array', items: { type: 'string' }, description: 'Moves in SAN, played in order for both sides, e.g. ["Nxe5","dxe5"].' };
export const TOOLS = [
  {
    name: 'show', description: 'Explain on the board. Steps play one after another. The board stays where the last step leaves it. Returns the final position, or an error if a move is illegal (then nothing is shown).',
    input_schema: {
      type: 'object', required: ['steps'], additionalProperties: false,
      properties: {
        steps: {
          type: 'array', items: {
            type: 'object', required: ['say'], additionalProperties: false,
            properties: {
              say: { type: 'string', description: 'What you say during this step.' }, changed: { type: 'boolean', description: 'Set to true only when a FEN in from is a deliberately altered version of a position already discussed.' },
              from: { ...where, description: where.description + ' For later steps, "here" means where the previous step ended.' }, moves,
              arrows: { type: 'array', items: { type: 'string' }, description: 'Arrows drawn after the moves, as from+to squares, e.g. ["g5e4"].' },
              circles: { type: 'array', items: { type: 'string' }, description: 'Squares to circle, e.g. ["e4"].' },
              tone: { type: 'string', enum: ['good', 'bad', 'idea'], description: 'Colour of arrows and circles: good (green), bad (red, for threats), idea (yellow).' },
            },
          },
        },
      },
    },
  },
  {
    name: 'engine', description: 'Ask Stockfish about a position, optionally after some moves. Returns the student\'s winning chance, the best lines, and undefended pieces. Does not change the board. To judge a move, pass it in moves. Call it several times at once to compare ideas.',
    input_schema: { type: 'object', additionalProperties: false, properties: { from: where, moves, lines: { type: 'integer', description: 'How many best lines, 1 to 4. Default 2.' } } },
  },
  {
    name: 'hand_over', description: 'Give the student the board and wait for them to play a move. This ends your turn; their move arrives as the next message.',
    input_schema: { type: 'object', required: ['question'], additionalProperties: false, properties: { question: { type: 'string', description: 'What you ask them to find, in one sentence.' }, from: where } },
  },
  {
    name: 'student_record', description: 'Look up the student\'s own games: which habits cost them most, plus labelled examples you can show. Use it when they ask what to work on or when an example from their own games would help.',
    input_schema: { type: 'object', additionalProperties: false, properties: { habit: { type: 'string', enum: ['loose', 'threat', 'allowed', 'free', 'tactic', 'king', 'mate', 'opening', 'endgame', 'plan'], description: 'Only examples of this habit.' } } },
  },
];

const noCredit = 'Your Anthropic API account has no credit left. You can add some at platform.claude.com under Billing.';
const broke = e => e instanceof Anthropic.APIError && /credit balance/i.test(e.message); // the API has no separate error type for this
const signIn = 'Claude needs a sign-in. In a terminal, run: ant auth login';
function explain(e) {
  if (broke(e)) return noCredit;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return signIn;
  if (e instanceof Anthropic.RateLimitError) return 'Claude is busy or your usage limit is reached. Wait a minute and try again.';
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach Claude. Check your internet connection.';
  if (e instanceof Anthropic.APIError) return `Claude answered with an error (${e.status}): ${e.error?.error?.message || e.message}`;
  return /credential|api.?key|auth/i.test(e.message) ? signIn : e.message;
}

/* which coaches are available */
let known, brokeAt = 0;
export async function status() {
  if (known && Date.now() - known.at < (known.claude ? 600e3 : 15e3)) return known;
  const [claude, local] = await Promise.all([
    (async () => { if (Date.now() - brokeAt < 600e3) return { ok: false, why: noCredit }; try { await new Anthropic({ maxRetries: 1, timeout: 10_000 }).models.retrieve(CLAUDE); return { ok: true }; } catch (e) { return { ok: false, why: explain(e) }; } })(),
    findLocal(),
  ]);
  return (known = { at: Date.now(), claude: claude.ok, why: claude.why, local: local?.model || null, host: local?.host });
}

async function findLocal() {
  const found = [];
  await Promise.all(OLLAMA.map(async host => {
    try {
      const { models } = await (await fetch(host + '/api/tags', { signal: AbortSignal.timeout(2500) })).json();
      for (const m of models) if (m.capabilities?.includes('tools')) found.push({ host, model: m.name, size: m.size });
    } catch { /* not running */ }
  }));
  return found.find(m => m.model === process.env.LOCAL_MODEL) || found.sort((a, b) => b.size - a.size)[0];
}

async function* claude(messages, signal) {
  const stream = new Anthropic().beta.messages.stream({
    model: CLAUDE, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages, cache_control: { type: 'ephemeral' },
    thinking: { type: 'adaptive' }, output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
  }, { signal });
  for await (const ev of stream) if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') yield { text: ev.delta.text };
  const m = await stream.finalMessage();
  yield { done: { content: m.content, stop: m.stop_reason } };
}

// The local model explains well once it has the facts, but tends to forget it has a board. (Letting it think first took
// over half a minute and often ran out of room, so it answers directly.)
const NUDGE = '\n\n<board>Reminder from the app: the student is still solving. Reply with one short hint and one question, in your own words. Do not name a move for them to play.</board>';
const REMINDER = '\n\n<board>Reminder from the app: explain by calling show with two to four steps, using the moves given in the notes. Every sentence must match those notes. For small talk, just answer.</board>';

/** The history is kept in Claude's format; this rewrites it for Ollama. */
export function forLocal(messages) {
  const out = [{ role: 'system', content: SYSTEM }], names = new Map(), lastUser = messages.findLastIndex(m => m.role === 'user' && m.content.some(b => b.type === 'text'));
  messages.forEach((m, i) => {
    if (m.role === 'assistant') {
      const calls = m.content.filter(b => b.type === 'tool_use');
      calls.forEach(b => names.set(b.id, b.name));
      out.push({ role: 'assistant', content: m.content.filter(b => b.type === 'text').map(b => b.text).join('\n'), ...(calls.length && { tool_calls: calls.map(b => ({ id: b.id, function: { name: b.name, arguments: b.input } })) }) });
      return;
    }
    for (const b of m.content) if (b.type === 'tool_result') out.push({ role: 'tool', tool_name: names.get(b.tool_use_id), content: b.content });
    // old board notes are out of date and would fill the smaller memory
    const text = m.content.filter(b => b.type === 'text' && (i === lastUser || !b.text.startsWith('<board>'))).map(b => b.text).join('\n\n');
    if (text) out.push({ role: 'user', content: text + (i !== lastUser ? '' : /still solving/.test(text) ? NUDGE : REMINDER) });
  });
  return out;
}

const localBody = (model, messages, options = {}, stream = false) => ({
  model, stream, think: false, keep_alive: '30m', options: { num_ctx: 16384, num_predict: 1500, temperature: 0.3, ...options }, messages: forLocal(messages),
  tools: TOOLS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })),
});

async function localTurn(s, body, signal) {
  const r = await fetch(s.host + '/api/chat', { method: 'POST', signal, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`The local model answered with an error (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  return { text: d.message?.content?.trim() || '', calls: d.message?.tool_calls || [], cut: d.done_reason === 'length' };
}

/** An answer that talks through moves in words only, when it should have shown them. */
export const wordsOnly = (messages, { text, calls }) => !calls.length && messages.at(-1).content.some(b => b.type === 'text')
  && !messages.at(-1).content.some(b => /still solving/.test(b.text)) && (text.match(/\b(?:[KQRBN][a-h1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O)/g) || []).length >= 2;

async function* local(messages, signal) {
  const s = await status();
  if (!s.local) throw new Error('No local model with tool support is running in Ollama.');
  const body = localBody(s.local, messages, {}, false);
  let a = await localTurn(s, body, signal);
  if (wordsOnly(messages, a)) {
    body.messages.push({ role: 'assistant', content: a.text }, { role: 'user', content: 'Show me that on the board: say the same thing by calling show, with the moves in each step.' });
    const b = await localTurn(s, body, signal);
    if (b.calls.length) a = b;
  }
  if (a.text) yield { text: a.text };
  const calls = a.calls.map((c, i) => ({ type: 'tool_use', id: `local_${Date.now()}_${i}`, name: c.function.name, input: c.function.arguments }));
  yield { done: { content: [...(a.text ? [{ type: 'text', text: a.text }] : []), ...calls], stop: a.cut ? 'max_tokens' : calls.length ? 'tool_use' : 'end_turn' } };
}

/** Load the local model and let it read its instructions, so the first answer comes sooner. */
export async function warm() {
  const s = await status();
  if (s.local) await fetch(s.host + '/api/chat', { method: 'POST', body: JSON.stringify(localBody(s.local, [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], { num_predict: 1 }, false)) }).then(r => r.text()).catch(() => {});
}

export async function chat(req, res) {
  let body = '';
  for await (const c of req) { body += c; if (body.length > 2e6) return res.writeHead(413).end(); }
  let input;
  try { input = JSON.parse(body); if (!Array.isArray(input.messages) || !input.messages.length) throw 0; } catch { return res.writeHead(400).end('Bad request'); }
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
  const send = o => res.write(JSON.stringify(o) + '\n');
  try {
    for await (const ev of (input.coach === 'local' ? local : claude)(input.messages, stop.signal)) send(ev);
  } catch (e) {
    if (!stop.signal.aborted) { console.error(e.message); const why = explain(e); if (why === signIn || why === noCredit) { known = null; if (why === noCredit) brokeAt = Date.now(); } send({ error: why, unavailable: why === signIn || why === noCredit }); }
  }
  res.end();
}
