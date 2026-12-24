// A conversation with the coach, who can move the pieces. The model runs behind /chat; its tools run here.
import { win, board, expand, hanging, other, play, uciOf, NAME, Chess } from './chess-util.js';
import { validateFen } from '../vendor/chess.js';
import { done, habitReport } from './coach.js';
import { HABITS } from './diagnose.js';
import { btn, fill, h, rich, san, wait } from './dom.js';
import { allGames, focusKey, rating } from './store.js';
import { arrow, liveEngine, ring } from './study.js';
import { listen } from './voice.js';

const side = c => (c === 'w' ? 'White' : 'Black');
const SQ = /^[a-h][1-8]$/;
const clean = t => t.replace(/\*\*|^#+ /gm, '').replace(/\[\[[^\]]*\]?$/, '');
const paras = t => clean(t).split(/\n+/).filter(x => x.trim()).map(x => h('p', null, rich(x)));

/** A line in SAN that spells out captures, so nobody has to remember what stood where. */
export const spell = (fen, ucis, max = 7) => expand(fen, ucis, max).map(s => s.san + (s.captured ? ` (takes ${NAME[s.captured]})` : '')).join(' ');

/** Stockfish's view of a position as text for the coach. */
export async function report(fen, me, lines = 2, nodes = 500_000, secret = false) {
  const c = board(fen);
  if (c.isCheckmate()) return `FEN ${fen}\nCheckmate. ${side(other(c.turn()))} has won.`;
  if (c.isStalemate() || c.isInsufficientMaterial()) return `FEN ${fen}\nThe game is drawn here.`;
  const res = await liveEngine().go(fen, { nodes, multipv: lines });
  const mine = l => (c.turn() === me ? win(l) : 100 - win(l));
  const loose = col => hanging(fen, col).map(x => `${NAME[x.type]} ${x.sq}`).join(', ') || 'none';
  return [`FEN ${fen}`, `${side(c.turn())} to move${c.inCheck() ? ', in check' : ''}. The student is ${side(me)}, with a ${Math.round(mine(res[0]))}% winning chance.`,
    ...(secret ? ['The best move is left out because the student is still solving.'] : res).map((l, i) => secret ? l : `Line ${i + 1} (student ${Math.round(mine(l))}%${l.mate != null ? `, ${(l.mate > 0) === (c.turn() === me) ? 'student mates' : 'student gets mated'} in ${Math.abs(l.mate)}` : ''}): ${spell(fen, l.pv)}`),
    `Pieces that can be won by capture: White's ${loose('w')}; Black's ${loose('b')}.`].join('\n');
}

/** Positions the coach can jump to by label. Labels stay the same for the whole visit. */
const marks = new Map();
const labelOf = (g, m) => {
  for (const [k, v] of marks) if (v.g.id === g.id && v.m.ply === m.ply) return k;
  const k = `m${marks.size + 1}`; marks.set(k, { g, m }); return k;
};

function record(habit) {
  const gs = done(allGames());
  if (!gs.length) return 'No analysed games yet.';
  const ex = gs.flatMap(g => g.analysis.moments.filter(m => !habit || m.habit === habit).map(m => ({ g, m }))).sort((a, b) => b.m.loss - a.m.loss).slice(0, 6);
  return [`${gs.length} games analysed. Current focus: ${focusKey()}. Rating about ${rating()} (Lichess scale).`,
    'Winning chance given away per game, by habit:', ...habitReport(allGames()).filter(x => x.count).map(x => `${x.key} (${x.name}): ${x.cost.toFixed(0)} points, ${x.count} times in ${x.inGames} games`),
    'Their costliest mistakes, worst first:', ...ex.map(({ g, m }) => `${labelOf(g, m)}: vs ${g.opp}, move ${Math.floor(m.ply / 2) + 1}, student is ${side(g.me)}. Played, from "${labelOf(g, m)}": ${spell(m.fen, [m.played, ...m.reply], 4)} (${Math.round(m.before)}% to ${Math.round(m.after)}%). Should have played, from "${labelOf(g, m)}": ${spell(m.fen, m.line, 4)}. ${m.why.replace(/\[\[|\]\]/g, '')}`)].join('\n');
}

/** Check a show request and work out every position in it. Throws with a message the coach can act on. */
export function planSteps(input, here, start, ctx = {}) {
  if (!Array.isArray(input?.steps) || !input.steps.length) throw new Error('steps must be a non-empty list.');
  let at = here;
  const steps = input.steps.slice(0, 12).filter(s => s?.say?.trim?.() || s?.moves?.length);
  if (!steps.length) throw new Error('Every step needs "say" as text.');
  return steps.map((s, i) => {
    try { at = follow(place(s.from, at, start, ctx, s.changed), s.moves); } catch (e) { throw new Error(`Step ${i + 1}: ${e.message}`); }
    const squares = (list, ok) => (Array.isArray(list) ? list.filter(x => typeof x === 'string' && ok(x)) : []);
    const brush = { bad: 'bad', idea: 'hint' }[s.tone] || 'good';
    const shapes = [...squares(s.arrows, a => SQ.test(a.slice(0, 2)) && SQ.test(a.slice(2, 4)) && a.length === 4).map(a => arrow(a, brush)), ...squares(s.circles, q => SQ.test(q)).map(q => ring(q, brush))];
    return { say: String(s.say || '').trim() || expand(at.base.fen, at.ucis).map(x => `[[${x.san}]]`).join(' '), ...at, shapes };
  });
}
const cells = fen => fen.split(' ')[0].replace(/\//g, '').replace(/\d/g, n => '.'.repeat(n));
const apart = (a, b) => { let n = 0; const x = cells(a), y = cells(b); for (let i = 0; i < 64; i++) if (x[i] !== y[i]) n++; return n; };
/** ctx.sans is the open game; ctx.seen holds the positions already discussed. */
function place(from, here, start, { sans = [], seen = new Set() } = {}, changed = false) {
  if (!from || from === 'here') return { fen: here.fen, last: here.last, ucis: [] };
  if (from === 'start') return { fen: start.fen, last: start.last, ucis: [] };
  const known = marks.get(String(from).trim().toLowerCase());
  if (known) return { fen: known.m.fen, last: null, ucis: [], me: known.g.me };
  if (/^m\d+$/i.test(from)) throw new Error(`There is no example called ${from}. Use student_record to see them.`);
  const ref = String(from).trim().match(/^(\d+)\s*\.*\s*([wb])$/i);
  if (ref) {
    const n = (ref[1] - 1) * 2 + (ref[2].toLowerCase() === 'b' ? 1 : 0), c = new Chess();
    if (!sans.length) throw new Error(`No game is open, so "${from}" means nothing here.`);
    if (n < 0 || n > sans.length) throw new Error(`The game has only ${Math.ceil(sans.length / 2)} moves.`);
    let m;
    for (const s of sans.slice(0, n)) m = c.move(s);
    return { fen: c.fen(), last: m ? [m.from, m.to] : null, ucis: [] };
  }
  const fen = String(from).trim().split(/\s+/), full = [...fen, ...['w', '-', '-', '0', '1'].slice(fen.length - 1)].join(' '), v = validateFen(full);
  if (!v.ok) throw new Error(`"${from}" is not a usable position: ${v.error}`);
  const c = board(full), k = c.findPiece({ type: 'k', color: other(c.turn()) })[0];
  if (c.isAttacked(k, c.turn())) throw new Error(`"${from}" is impossible: the side not to move is in check.`);
  // a hand-copied position with a few wrong squares would teach something false
  if (!changed) for (const known of [...[...marks.values()].map(x => x.m.fen), here.fen, start.fen, ...seen]) {
    const d = apart(full, known);
    if (d > 0 && d <= 5) throw new Error(`"${from}" is almost, but not quite, a position from this conversation (${d} squares differ from ${known}). Use "here", "start" or a move number such as "15b", and add moves to get there.`);
  }
  return { fen: full, last: null, ucis: [] };
}
function follow(p, moves = []) {
  if (!Array.isArray(moves)) throw new Error('moves must be a list of SAN moves.');
  const c = board(p.fen);
  let last = p.last;
  const ucis = [];
  // tolerate move numbers and several moves in one string
  for (const mv of moves.flatMap(x => String(x).replace(/\[\[|\]\]|\d+\.+/g, ' ').split(/\s+/)).filter(Boolean)) {
    let m;
    try { m = c.move(mv); } catch {
      throw new Error(`${mv} is not legal for ${side(c.turn())} in ${c.fen()}. Legal moves: ${c.moves().join(' ') || 'none, the game is over'}.`);
    }
    ucis.push(uciOf(m)); last = [m.from, m.to];
  }
  return { base: p, ucis, fen: c.fen(), last };
}

let choice = localStorage.getItem('coach'), available;
const check = async () => (available = await fetch('/chat/status').then(r => r.json()).catch(() => ({ claude: false, local: null, why: 'The app’s server is not running. Start it with npm start.' })));

/**
 * lesson: background for the coach, sent once. status(): one line sent with every message.
 * onask runs when the student sends something.
 */
export function createTalk(study, { fen, last = null, lesson = '', status = () => '', solving = () => false, ideas = [], hello, sans = [], onexit, exitLabel = 'Back', onask }) {
  const start = { fen, last }, history = [];
  let me = study.me, cur = { ...start }, made = [], madeFrom = null, seen = new Set([fen]), busy = null, waiting = false, open = false, playing = Promise.resolve(), skip = false, active;

  const log = h('div.log', { role: 'log' }), who = h('select', { 'aria-label': 'Coach', onchange: () => { choice = who.value; localStorage.setItem('coach', choice); } });
  const text = h('textarea', { rows: 1, 'aria-label': 'Message to the coach', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }, oninput: () => { text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, 140) + 'px'; } });
  const go = btn('Send', () => (busy ? stop() : send()), '.main');
  const mic = btn('', () => talk(), '.mic', { 'aria-label': 'Speak', title: 'Speak instead of typing', hidden: true });
  mic.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const starters = h('div.ideas', null, ideas.map(t => btn(t, () => send(t))));
  const el = h('div.talkbox', null,
    h('div.talkhead', null, h('h2', null, 'Coach'), who, onexit && btn(exitLabel, () => { stop(); open = false; onexit(); })),
    log, starters, h('form.compose', { onsubmit: e => e.preventDefault() }, text, mic, go));
  if (hello) log.append(h('div.coach', null, paras(hello)));

  const down = () => { log.scrollTop = log.scrollHeight; };
  const hintText = () => { text.placeholder = waiting ? 'Play your move on the board, or type' : made.length ? `Ask about ${made.join(' ')}, or just press Send` : 'Ask anything, or move a piece'; };
  const idle = () => { if (open && !busy) study.set({ fen: cur.fen, last: cur.last, move: 'both', shapes: active?.shapes || [], onmove: moved }); hintText(); };
  const moved = uci => {
    const c = board(cur.fen), m = play(c, uci);
    if (!m) return idle();
    if (!made.length) madeFrom = cur.fen;
    cur = { fen: c.fen(), last: [m.from, m.to] }; made.push(m.san); seen.add(cur.fen); mark(null);
    if (waiting) return send(`I play [[${m.san}]].`);
    idle();
  };
  const mark = step => { active = step; el.querySelectorAll('.step').forEach(b => b.classList.toggle('on', b === step?.el)); };

  /* playing steps on the board */
  const nap = async ms => { for (let t = 0; t < ms && !skip; t += 60) await wait(60); };
  const perform = steps => {
    const box = h('div.steps');
    log.append(box);
    playing = playing.then(async () => {
      for (const s of steps) {
        if (!open || study.dead) return;
        s.el = h('button.step', { type: 'button', title: 'Show this on the board', onclick: () => { if (busy) return; cur = { fen: s.fen, last: s.last }; made = []; mark(s); idle(); } }, rich(clean(s.say)));
        box.append(s.el); mark(s); down();
        if (!skip) {
          if (s.base.me && s.base.me !== study.me) study.orient(s.base.me);
          study.set({ fen: s.base.fen, last: s.base.last });
          await nap(350);
          const all = expand(s.base.fen, s.ucis);
          for (const [i, m] of all.entries()) { if (skip || !open || study.dead) break; study.set({ fen: m.fen, last: [m.from, m.to] }); if (i < all.length - 1) await nap(850); }
        }
        if (!open || study.dead) return;
        if (me !== study.me) study.orient(me);
        study.set({ fen: s.fen, last: s.last, shapes: s.shapes });
        if (s !== steps.at(-1)) await nap(Math.min(7000, 1100 + s.say.length * 42)); else await nap(700);
      }
    });
  };

  const tools = {
    show(input) {
      const steps = planSteps(input, cur, start, { sans, seen }), end = steps.at(-1);
      cur = { fen: end.fen, last: end.last };
      me = steps.findLast(s => s.base.me)?.base.me || me;
      for (const s of steps) seen.add(s.fen);
      perform(steps);
      const c = board(cur.fen);
      return `Shown. Board now: ${cur.fen}. ${c.isCheckmate() ? 'Checkmate.' : `${side(c.turn())} to move.`}`;
    },
    engine: i => report(follow(place(i.from, cur, start, { sans, seen }), i.moves).fen, marks.get(i.from)?.g.me || me, Math.max(1, Math.min(4, i.lines || 2))),
    hand_over(i) {
      if (i.from && i.from !== 'here') { const p = place(i.from, cur, start, { sans, seen }); cur = { fen: p.fen, last: p.last }; playing = playing.then(() => { active = null; }); }
      if (typeof i.question !== 'string' || !i.question.trim()) throw new Error('hand_over needs a question.');
      waiting = true;
      const p = h('div.coach', null, paras(i.question));
      playing = playing.then(() => { log.append(p); down(); });
      return `The student has the board, ${side(board(cur.fen).turn())} to move, and has seen your question.`;
    },
    student_record: i => record(i.habit),
  };
  const LABEL = { engine: 'Checking with the engine…', student_record: 'Looking through your games…' };

  const stop = () => { busy?.abort(); skip = true; ear?.cancel(); };

  /* speaking: a pause ends the message and sends it, unless something was already typed */
  let ear = null, starting = false;
  const hearing = state => {
    mic.classList.toggle('on', state === 'on'); mic.classList.toggle('reading', state === 'reading'); mic.disabled = state === 'reading'; mic.style.removeProperty('--level');
    mic.setAttribute('aria-label', state === 'on' ? 'Stop listening' : 'Speak');
    if (state) text.placeholder = state === 'on' ? 'Listening. Pause to send' : 'Writing down what you said…'; else hintText();
  };
  async function talk() {
    if (ear) return ear.stop();
    if (starting || busy) return;
    starting = true; log.querySelector('.failed.nomic')?.remove();
    try {
      ear = await listen({ onlevel: l => mic.style.setProperty('--level', l.toFixed(2)), onstate: hearing });
      if (!open || study.dead || busy) ear.cancel(); else hearing('on');
      const said = await ear.text;
      ear = null; hearing();
      if (!said) return;
      const typed = text.value.trim();
      if (!typed && !busy && open && !study.dead) return send(said);
      text.value = typed ? `${typed} ${said}` : said; text.dispatchEvent(new Event('input'));
    } catch (e) { ear = null; hearing(); log.append(h('div.failed.nomic', null, h('p', null, e.message))); down(); } finally { starting = false; }
  }

  async function send(given) {
    const said = (given ?? text.value).trim() || (made.length ? `What about ${made.map(m => `[[${m}]]`).join(' ')}?` : '');
    if (!said || busy) return;
    ear?.cancel();
    text.value = ''; text.style.height = 'auto'; starters.remove(); waiting = false; onask?.();
    log.append(h('div.me', null, rich(said))); down();
    const ctl = (busy = new AbortController());
    controls(); study.set({ fen: cur.fen, last: cur.last });
    let note = '';
    try {
      note = await report(cur.fen, me, 2, 300_000, solving() && cur.fen === start.fen);
      if (made.length) note += `\nThe student just moved the pieces: ${made.join(' ')}. Before that, the engine said: ${(await report(madeFrom, me, 1, 300_000)).split('\n').slice(1, 3).join(' ')}`;
    } catch { note = `FEN ${cur.fen}`; }
    const content = [];
    if (!history.length && lesson) content.push({ type: 'text', text: `<lesson>\n${lesson}\n</lesson>` });
    content.push({ type: 'text', text: `<board>\nOn the board now: ${note}${solving() && cur.fen !== start.fen ? '\nThis is their try at the exercise. Say honestly whether it works and why, going by Line 1 above including the reply. If it works, tell them to go back to the lesson and play it.' : status() ? `\n${status()}` : ''}\n</board>` }, { type: 'text', text: said });
    history.push({ role: 'user', content });
    made = [];
    await run(ctl);
  }

  async function run(ctl) {
    const busyLine = h('p.thinking', null, 'Thinking…');
    let failed = '';
    skip = false;
    log.append(busyLine); down();
    try {
      for (let turn = 0; ; turn++) {
        if (turn === 14) throw new Error('The coach got stuck on this one. Try asking in another way.');
        let answer;
        try { answer = await ask(ctl, busyLine); } catch (e) {
          // Claude can't be used right now: carry on with the local model if there is one
          if (!e.unavailable || who.value !== 'claude' || !available.local) throw e;
          Object.assign(available, { claude: false, why: e.message }); options();
          busyLine.before(h('p.switched', null, `${e.message} Answering with the model on this computer for now. The first answer can take a minute.`));
          answer = await ask(ctl, busyLine);
        }
        const { content, stop: why, out } = answer;
        const calls = content.filter(b => b.type === 'tool_use');
        if (why === 'refusal') throw new Error('The coach would not answer that. Try asking in another way.');
        if (calls.length && why !== 'tool_use') throw new Error('The answer was cut off.');
        if (!calls.length) { if (content.length) history.push({ role: 'assistant', content }); break; }
        busyLine.textContent = LABEL[calls.find(c => LABEL[c.name])?.name] || 'Thinking…';
        const results = [];
        for (const c of calls) { // in order: show and engine can depend on where the board is
          let out, bad = false;
          try { if (!tools[c.name]) throw new Error(`There is no tool called ${c.name}.`); out = await tools[c.name](c.input || {}); } catch (e) { out = e.message; bad = true; }
          results.push({ type: 'tool_result', tool_use_id: c.id, content: out, ...(bad && { is_error: true }) });
        }
        ctl.signal.throwIfAborted();
        if (results.every(r => r.is_error)) out.remove(); // it will say this again when it gets it right
        // both go in together so the history never holds a call without its answer
        history.push({ role: 'assistant', content }, { role: 'user', content: results });
        if (waiting) break;
        log.append(busyLine);
      }
      await playing;
    } catch (e) { if (!ctl.signal.aborted) failed = e instanceof TypeError ? 'Lost the connection to the app’s server.' : e.message; }
    busyLine.remove();
    await playing;
    if (busy === ctl) busy = null;
    if (failed) { const f = h('div.failed', null, h('p', null, failed), btn('Try again', () => { if (busy) return; f.remove(); busy = new AbortController(); controls(); run(busy); })); log.append(f); }
    if (study.dead) return;
    controls(); idle(); down();
    if (open && innerWidth > 900) text.focus({ preventScroll: true });
  }

  /** One model turn. Text shows as it arrives, but never ahead of the steps still playing. */
  async function ask(ctl, busyLine) {
    const r = await fetch('/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify({ coach: who.value, messages: history }) });
    if (!r.ok) throw new Error(`The app’s server refused the message (${r.status}).`);
    const out = h('div.coach'), dec = new TextDecoder(), reader = r.body.getReader();
    let words = '', buf = '', result, shown = false;
    busyLine.before(out); // keeps its place ahead of any steps that follow
    const draw = () => { if (shown && words.trim()) { fill(out, paras(words)); down(); } };
    const ready = playing.then(() => { shown = true; draw(); });
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        const ev = JSON.parse(l);
        if (ev.error) { out.remove(); throw Object.assign(new Error(ev.error), { unavailable: ev.unavailable }); }
        if (ev.text) { words += ev.text; draw(); }
        if (ev.done) result = ev.done;
      }
    }
    if (!result) throw new Error('The answer was cut off.');
    if (result.content.some(b => b.type === 'tool_use')) ready.then(() => {}); else await ready;
    return { ...result, out };
  }

  const controls = () => { go.textContent = busy ? 'Stop' : 'Send'; go.classList.toggle('main', !busy); mic.hidden = !available?.voice || !!busy; el.classList.toggle('busy', !!busy); };

  const options = () => {
    const o = [available.claude && ['claude', 'Claude'], available.local && ['local', 'Local (free, simpler)']].filter(Boolean);
    fill(who, o.map(([v, l]) => h('option', { value: v }, l)));
    if (o.some(([v]) => v === choice)) who.value = choice;
    if (who.value === 'local') fetch('/chat/warm', { method: 'POST', headers: { 'content-type': 'application/json' } }).catch(() => {});
    who.hidden = o.length < 2; go.disabled = !o.length; mic.hidden = !available.voice || !o.length || !!busy;
    el.querySelector('.failed.setup')?.remove();
    if (!o.length) log.append(h('div.failed.setup', null, h('p', null, available.why || 'No coach is available.'), btn('Check again', async () => { await check(); options(); })));
  };
  log.addEventListener('click', e => { if (busy && !e.target.closest('button')) skip = true; });

  return {
    el,
    /** Show the conversation, starting from what is on the board if a position is given. */
    async open(slot, at) {
      open = true; skip = false; me = study.me;
      if (at) { cur = { ...at }; if (!history.length) Object.assign(start, at); mark(null); }
      fill(slot, el); idle(); down();
      if (!available?.claude && !available?.local) await check();
      options();
      if (innerWidth > 900) text.focus({ preventScroll: true });
    },
    close: stop,
  };
}

/** Background on one mistake, for the coach. */
export const studentRecord = () => record();
export const lessonFor = (g, m, secret) => `${gameNotes(g)}\n${mistakeNotes(g, m, secret)}`;
export function mistakeNotes(g, m, secret = false) {
  const no = Math.floor(m.ply / 2) + 1, at = `${no}${g.me}`;
  const line = u => spell(m.fen, u, 8), plain = t => t.replace(/\[\[|\]\]/g, '');
  return [`The mistake to explain is the student's move ${no}. The position just before it is "${at}" for the tools.`,
    `The student played ${m.san}. Their winning chance went from ${Math.round(m.before)}% to ${Math.round(m.after)}%.${m.spent != null ? ` They spent ${m.spent}s with ${m.left}s on the clock.` : ''}`,
    `What they played and what it runs into, from "${at}": ${line([m.played, ...m.reply])}`, ...(secret ? [`What they should have played: ${plain(HABITS[m.habit].hint)}`] : [`What they should have played, from "${at}": ${line(m.line)}`, `The app's explanation: ${plain(m.why)} ${plain(m.better)}`])].join('\n');
}
export function gameNotes(g) {
  const c = new Chess(), out = [];
  g.sans.forEach((s, i) => { if (i % 2 === 0) out.push(`${i / 2 + 1}.`); out.push(c.move(s).san); });
  const a = g.analysis;
  return [`The student (${side(g.me)}, rated ${g.myRating || 'unknown'}) against ${g.opp} (${g.oppRating || 'unrated'}), ${g.speed}, ${g.opening.name}. Result for the student: ${g.result} (${g.how}).`, `Moves: ${out.join(' ')}`,
    a?.moments.length ? `Key mistakes by the student: ${a.moments.map(m => `${Math.floor(m.ply / 2) + 1}${m.ply % 2 ? '...' : '.'}${m.san} (${Math.round(m.before)}% to ${Math.round(m.after)}%, ${m.habit})`).join('; ')}` : ''].filter(Boolean).join('\n');
}
