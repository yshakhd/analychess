// The interactive part of coaching: find the move, see why, try things.
import { judge } from './analyze.js';
import { Chess, board, expand, other, play, scoreText, win } from './chess-util.js';
import { HABITS } from './diagnose.js';
import { btn, clock, day, fill, h, para, parts, rich, san } from './dom.js';
import { LABELS, judgeMove } from './review.js';
import { Study, arrow, liveEngine, ring } from './study.js';
import { createTalk, lessonFor, mistakeNotes, spell } from './talk.js';

export const labelMark = k => h('i.mark', { style: `background:${LABELS[k].color}`, title: LABELS[k].name, 'aria-label': LABELS[k].name, role: 'img' }, LABELS[k].glyph);
const askBtn = fn => btn('Ask the coach', fn, '.ask');
const NODES = 600_000;
const live = (fen, o) => liveEngine().latest(fen, o);
const RES = { win: 'win against', loss: 'loss to', draw: 'draw with' };

function prevMove(g, ply) {
  if (!ply) return null;
  const c = new Chess();
  let m;
  for (const s of g.sans.slice(0, ply)) m = c.move(s);
  return [m.from, m.to];
}

/** Clickable moves of one line. */
export function lineRow(study, title, fen, ucis, brush, last) {
  const steps = expand(fen, ucis, 8);
  if (!steps.length) return null;
  const ply0 = (Number(fen.split(' ')[5]) - 1) * 2 + (fen.split(' ')[1] === 'b' ? 1 : 0);
  const mark = i => chips.forEach((c, k) => c.classList.toggle('on', k === i));
  const chips = steps.map((s, i) => {
    const p = ply0 + i, no = p % 2 === 0 ? `${p / 2 + 1}.` : i === 0 ? `${(p + 1) / 2}…` : '';
    return h('button.chip', { type: 'button', onclick: () => { study.set({ fen: s.fen, last: [s.from, s.to], move: 'both', onmove: u => study.explore?.(s.fen, u, [s.from, s.to]) }); mark(i); } }, no && h('small', null, no), san(s.san, 'w'));
  });
  const run = async () => { study.panelMode?.(); await study.line(fen, ucis.slice(0, 8), { last, brush, onstep: mark }); const s = steps.at(-1); if (!study.dead && study.fen === s.fen) study.set({ fen: s.fen, last: [s.from, s.to], move: 'both', onmove: u => study.explore?.(s.fen, u, [s.from, s.to]) }); };
  return h('div.line.' + brush, null, h('div.linehead', null, h('strong', null, title), btn('Play it', run, '.text')), h('div.chips', null, chips));
}

/** Move both sides freely with the engine watching. Mounted into `slot`. */
export function explorer(study, slot, { onexit, exitLabel = 'Back' } = {}) {
  let stack = [];
  const head = h('div.verdict'), said = h('div.said'), out = h('div.lines'), trail = h('div.chips');
  const draw = async () => {
    const cur = stack.at(-1), me = study.me, c = board(cur.fen);
    study.set({ fen: cur.fen, last: cur.last, move: 'both', onmove: push });
    fill(trail, stack.slice(1).map((s, i) => h('button.chip' + (i === stack.length - 2 ? '.on' : ''), { type: 'button', onclick: () => { stack = stack.slice(0, i + 2); draw(); } }, san(s.san))));
    if (c.isGameOver()) { fill(head, c.isCheckmate() ? 'Checkmate.' : 'Draw.'); fill(out); liveEngine().cancel(); return; }
    const white = c.turn() === 'w', from = stack.at(-2);
    fill(said);
    const render = lines => {
      if (study.dead || stack.at(-1) !== cur) return;
      cur.lines = lines;
      if (from?.lines) { // say how good the move just tried was
        const j = judgeMove({ fen: from.fen, uci: cur.uci, lines: from.lines, next: lines, last: from.last?.[1] }), l = LABELS[j.label];
        study.badge(cur.last[1], l);
        fill(said, labelMark(j.label), h('span', null, san(cur.san), ` ${l.says}.`, j.best !== cur.uci && j.loss >= 2 ? [' Best was ', san(expand(from.fen, [j.best])[0].san), '.'] : ''));
      }
      const w = win(lines[0]), mine = c.turn() === me ? w : 100 - w;
      fill(head, h('b', null, `${Math.round(mine)}%`), ` for you. ${mine >= 85 ? 'You are winning.' : mine >= 62 ? 'You are better.' : mine > 38 ? 'About level.' : mine > 15 ? 'They are better.' : 'They are winning.'}`);
      fill(out, lines.map(l => h('button.engine', { type: 'button', title: 'Play this move', onclick: () => push(l.pv[0]) },
        h('b', null, scoreText(l, white ? 'w' : 'b').replace('+#', '#')),
        h('span', null, expand(cur.fen, l.pv, 6).map(s => [san(s.san), ' '])))));
      study.shapes([arrow(lines[0].pv[0], 'good')]);
    };
    fill(head, 'Thinking…');
    const res = await live(cur.fen, { nodes: 1_500_000, multipv: 3, onInfo: render });
    if (res?.length) render(res);
  };
  const push = uci => {
    const c = board(stack.at(-1).fen), m = play(c, uci);
    if (m) { stack.push({ fen: c.fen(), last: [m.from, m.to], san: m.san, uci }); draw(); }
  };
  return {
    start(fen, last, uci) {
      stack = [{ fen, last }];
      fill(slot, h('div.explorer', null, head, said, out, trail, h('div.actions', null,
        btn('Take back', () => { if (stack.length > 1) { stack.pop(); draw(); } }), btn(['Play it out', h('span.wide', null, ' from here')], () => { const s = stack.at(-1); playOut(study, slot, s.fen, s.last, { onexit, exitLabel }); }),
        btn(exitLabel, () => { liveEngine().cancel(); onexit(); }))));
      slot.scrollIntoView({ block: 'nearest' });
      uci ? push(uci) : draw();
    },
  };
}

/** Play the position against the engine. */
export function playOut(study, slot, fen, last, { onexit, exitLabel = 'Back' }) {
  const me = study.me, stack = [{ fen, last }], note = h('div.verdict');
  let turn = 0;
  const step = async () => {
    const t = ++turn, cur = stack.at(-1), c = board(cur.fen);
    const mine = c.turn() === me;
    study.set({ fen: cur.fen, last: cur.last, move: mine ? me : null, onmove: go });
    if (c.isGameOver()) { fill(note, c.isCheckmate() ? (mine ? 'Checkmate. Take back a few moves and try again.' : 'Checkmate. You won it.') : 'Draw.'); return; }
    if (mine) return;
    fill(note, 'Thinking…');
    const res = await live(cur.fen, { nodes: 300_000 });
    if (!res?.length || study.dead || t !== turn) return;
    const w = 100 - win(res[0]);
    fill(note, h('b', null, `${Math.round(w)}%`), ' for you. Your move.');
    go(res[0].pv[0]);
  };
  const go = uci => { const c = board(stack.at(-1).fen), m = play(c, uci); if (m) { stack.push({ fen: c.fen(), last: [m.from, m.to] }); step(); } };
  fill(slot, h('div.explorer', null, h('p', null, 'You against the engine, at full strength.'), note, h('div.actions', null,
    btn('Take back', () => {
      if (stack.length < 2) return;
      do stack.pop(); while (stack.length > 1 && board(stack.at(-1).fen).turn() !== me);
      fill(note, 'Your move.'); step();
    }),
    btn(exitLabel, () => { turn++; liveEngine().cancel(); onexit(); }))));
  fill(note, 'Your move.');
  step();
}

/** Runs one exercise. Resolves { clean } once the player moves on. */
export function runDrill(study, body, item, { nextLabel = 'Next position', intro } = {}) {
  study.root.classList.remove('home');
  return item.kind === 'puzzle' ? runPuzzle(study, body, item, nextLabel) : runOwn(study, body, item, nextLabel, intro);
}

function runOwn(study, body, { g, m, why }, nextLabel) {
  return new Promise(resolve => {
    const me = g.me, foe = other(me), last = prevMove(g, m.ply), habit = HABITS[m.habit];
    let hints = 0, wrong = 0, shown = false, busy = false;
    study.orient(me);
    fill(study.top, h('span', null, g.opp), h('small', null, g.oppRating || '')); fill(study.bottom, h('span', null, 'You'), h('small', null, g.myRating || ''));
    const from = h('p.from', null, `${why === 'review' ? 'Back for review. ' : ''}From your ${RES[g.result]} ${g.opp}, ${day(g.date)}, move ${Math.floor(m.ply / 2) + 1}`);
    const talk = h('div.talk'), acts = h('div.actions'), slot = h('div.slot');
    fill(body, from, talk, acts, slot);
    const ask = () => study.set({ fen: m.fen, last, move: me, onmove: attempt });

    /* the coach can be asked at any point; before the answer is found, asking counts as a hint */
    let coach, leave, isSolved = false;
    const chat = (at, back) => {
      leave = back;
      coach ??= createTalk(study, {
        fen: at.fen, last: at.last, lesson: lessonFor(g, m, !isSolved), solving: () => !isSolved, sans: g.sans, exitLabel: 'Back to the lesson', onexit: () => { talk.hidden = false; fill(slot); leave(); },
        status: () => (isSolved ? `The student has finished this position.\n${mistakeNotes(g, m)}` : `The student is still solving this position (find a better move than ${m.san}).`),
        onask: () => { if (!isSolved) hints = Math.max(hints, 2); }, ideas: isSolved ? ['Explain this to me slowly', 'How do I spot this next time?', 'What was their threat?'] : ['Give me a nudge', 'What are they threatening?', 'Why was my move bad?'],
      });
      talk.hidden = true; fill(acts); coach.open(slot, at);
    };

    const pace = m.pace === 'rushed' ? `You took ${m.spent < 1 ? 'under a second' : clock(m.spent)} over this move with ${clock(m.left)} on your clock.`
      : m.pace === 'scramble' ? `You had ${clock(m.left)} left here, so the clock was part of it.` : '';

    const find = () => {
      ask();
      fill(talk, h('p.say', null, rich(`You played [[${m.san}]] here, and your winning chances went from ${Math.round(m.before)}% to ${Math.round(m.after)}%. Find something better.`)), pace && h('p.pace', null, pace));
      buttons();
    };
    const buttons = () => fill(acts, btn(hints ? 'Another hint' : 'Hint', hint, '', { disabled: hints >= 3 }), btn('Show me', () => { shown = true; solved(); }), askBtn(() => chat({ fen: m.fen, last }, find)));
    const hint = () => {
      hints++;
      const b = m.line[0];
      if (hints === 1) say(m.gift ? `${habit.hint} Their last move was a mistake, too.` : habit.hint);
      if (hints === 2) { ask(); study.shapes([ring(b.slice(0, 2), 'hint')]); say('This is the piece to move.'); }
      if (hints === 3) { ask(); study.shapes([arrow(b, 'hint')]); say('Like this. Play it to see why.'); }
      buttons();
    };
    const note = h('div.note');
    const say = (t, cls = '') => { note.className = 'note ' + cls; fill(note, ...[t].flat().map(x => (typeof x === 'string' ? para(x) : x))); if (!note.isConnected) talk.append(note); };

    const attempt = async uci => {
      if (busy) return;
      busy = true; fill(acts); say('Checking…');
      let r;
      try { r = await judge(m, uci, live); } catch (e) { busy = false; say(e.message, 'bad'); return; }
      busy = false;
      if (!r || study.dead) return;
      if (r.ok) return solved(uci, r);
      wrong++;
      const same = uci === m.played;
      const c = board(m.fen), mv = play(c, uci);
      const back = () => { ask(); note.remove(); buttons(); };
      if (r.reply.pv[0]) {
        const played = await study.line(c.fen(), [r.reply.pv[0]], { last: [mv.from, mv.to], shapes: [arrow(r.reply.pv[0], 'bad')] });
        if (!played) return;
      }
      say([same ? `That is the game move again. ${r.d.why}` : r.d.why], 'bad');
      fill(acts, btn('Try again', back, '.main'), btn('Show me', () => { shown = true; solved(); }), askBtn(() => chat({ fen: c.fen(), last: [mv.from, mv.to] }, find)));
      acts.querySelector('button').focus({ preventScroll: true });
    };

    const solved = (uci, r) => {
      isSolved = true;
      const clean = !shown && !wrong && hints < 2;
      const best = m.line[0], used = uci || best, c = board(m.fen), mv = play(c, used);
      const settle = () => study.set({ fen: c.fen(), last: [mv.from, mv.to], move: 'both', shapes: [arrow(used, 'good')], onmove: u => open(c.fen(), u, [mv.from, mv.to]) });
      settle();
      const head = shown ? 'Here is the idea.' : r.exact ? (clean ? 'That’s the move.' : 'You found it.') : 'That works.';
      const extra = r && !r.exact ? `[[${r.san}]] is good. The engine likes [[${expand(m.fen, [best])[0].san}]] slightly more.` : '';
      const answer = g.sans[m.ply + 1], punish = m.reply[0] && expand(m.fen, [m.played, m.reply[0]])[1]?.san;
      const escaped = answer && punish && answer !== punish ? `Your opponent played [[${answer}]] instead, so it was not fully punished this time.` : '';
      const next = btn(nextLabel, () => { coach?.close(); liveEngine().cancel(); resolve({ clean }); }, '.main');
      const exp = explorer(study, slot, { onexit: () => back(), exitLabel: 'Back to the lesson' });
      const back = () => { talk.hidden = false; fill(slot); actions(); settle(); };
      const open = (fen, u, l) => { talk.hidden = true; fill(acts, next); exp.start(fen, l, u); };
      study.explore = open;
      const actions = () => fill(acts, next, btn('Play it out', () => { talk.hidden = true; fill(acts, next); playOut(study, slot, c.fen(), [mv.from, mv.to], { onexit: back, exitLabel: 'Back to the lesson' }); }), btn('Explore', () => open(c.fen(), null, [mv.from, mv.to])), askBtn(() => { chat({ fen: m.fen, last }, () => { actions(); settle(); }); fill(acts, next); }));
      fill(talk, h('p.say', null, head), parts(
        ['What works', extra && para(extra), m.better && para(m.better), lineRow(study, 'What works', m.fen, m.line, 'good', last)],
        ['Your move', h('p', null, h('strong', null, 'The move you played. '), rich(m.why), escaped && [' ', rich(escaped)]), pace && h('p.pace', null, pace), lineRow(study, ['Why ', san(m.san), ' fails'], m.fen, [m.played, ...m.reply], 'bad', last)],
        ['The habit', h('div.rule', null, h('strong', null, habit.name), h('p', null, habit.rule))]));
      actions();
      next.focus({ preventScroll: true });
    };

    if (m.probe) {
      let miss = 0;
      study.set({ fen: m.probe.fen, last: m.probe.last || last });
      fill(talk, h('p.say', null, rich(m.probe.ask)));
      const got = () => { study.set({ fen: m.probe.fen, last: m.probe.last || last, shapes: [ring(m.probe.square, 'bad')] }); fill(acts, btn('Now find a better move', find, '.main')); };
      fill(acts, btn('Show me', () => { say(`It is the one on ${m.probe.square}.`); got(); }));
      study.pick(sq => {
        if (sq === m.probe.square) { say(`Yes, the piece on ${sq}.`, 'good'); got(); return; }
        const p = board(m.probe.fen).get(sq);
        miss++;
        say(!p || p.color !== me ? 'Click one of your own pieces.' : miss > 1 ? 'Not that one. Follow each of their pieces along the lines it attacks.' : 'That one holds. Look again.', 'bad');
      });
    } else find();
  });
}

const THEME = { hangingPiece: 'a loose piece', defensiveMove: 'a defence', fork: 'a fork', pin: 'a pin', skewer: 'a skewer', discoveredAttack: 'a discovered attack', sacrifice: 'a sacrifice', backRankMate: 'a back-rank mate', mateIn1: 'mate in one', mateIn2: 'mate in two', mateIn3: 'mate in three', opening: 'an opening tactic', endgame: 'an endgame', pawnEndgame: 'a pawn endgame', rookEndgame: 'a rook endgame', quietMove: 'a quiet move', advantage: 'a way to get ahead', mix: 'the best move' };

function runPuzzle(study, body, { puzzle: p }, nextLabel) {
  return new Promise(resolve => {
    const me = p.fen.split(' ')[1];
    let i = 0, wrong = false, hinted = 0, fen = p.fen, last = p.last;
    study.orient(me);
    fill(study.top); fill(study.bottom);
    const talk = h('div.talk'), acts = h('div.actions'), slot = h('div.slot'), note = h('div.note');
    fill(body, h('p.from', null, 'Fresh position from ', h('a', { href: p.url, target: '_blank', rel: 'noopener' }, 'Lichess'), `, rated ${p.rating}`), talk, acts, slot);
    fill(talk, h('p.say', null, `${me === 'w' ? 'White' : 'Black'} to play. Look for ${THEME[p.theme] || 'the best move'}.`), note);
    const say = (t, cls = '') => { note.className = 'note ' + cls; fill(note, t); };
    const ask = shapes => study.set({ fen, last, move: me, onmove: attempt, shapes });
    let coach, leave, over = false;
    const chat = back => {
      leave = back;
      coach ??= createTalk(study, {
        fen, last, exitLabel: 'Back to the puzzle', onexit: () => { talk.hidden = false; fill(slot); leave(); },
        lesson: `A Lichess puzzle, theme ${p.theme}, rated ${p.rating}. The student plays ${me === 'w' ? 'White' : 'Black'}. FEN: ${p.fen}. ${over ? '' : 'The solution is left out because the student is still solving.'}`, solving: () => !over,
        status: () => (over ? `The student has finished this puzzle. Solution from "start" or the puzzle position: ${spell(p.fen, p.solution, 20)}` : 'The student is still solving this puzzle.'),
        onask: () => { if (!over) hinted = Math.max(hinted, 2); }, ideas: over ? ['Explain the idea', 'How do I spot this next time?'] : ['Give me a nudge', 'What should I look for?'],
      });
      talk.hidden = true; fill(acts); coach.open(slot, { fen, last });
    };
    const end = () => {
      over = true;
      const clean = !wrong && hinted < 2;
      const free = u => { fill(acts, next); exp.start(fen, last, u); };
      const next = btn(nextLabel, () => { coach?.close(); liveEngine().cancel(); resolve({ clean }); }, '.main');
      const settle = () => { study.set({ fen, last, move: 'both', onmove: free }); fill(slot); fill(acts, next, btn('Explore', () => free()), askBtn(() => { chat(settle); fill(acts, next); })); };
      const exp = explorer(study, slot, { onexit: settle });
      settle(); next.focus({ preventScroll: true });
      say(clean ? 'Solved.' : 'That is the whole line. It will help to see it once more in your head.', clean ? 'good' : '');
    };
    const apply = u => { const c = board(fen), m = play(c, u); fen = c.fen(); last = [m.from, m.to]; return c; };
    const attempt = async u => {
      const c = board(fen), m = play(c, u);
      if (u !== p.solution[i] && !c.isCheckmate()) {
        wrong = true; say(rich(`[[${m.san}]] is not it. Look again.`), 'bad');
        const t = study.token;
        setTimeout(() => t === study.token && !study.dead && ask(), 450);
        return;
      }
      apply(u); i++;
      if (i >= p.solution.length || c.isCheckmate()) return end();
      say('Good. Keep going.', 'good');
      if (!(await study.line(fen, [p.solution[i]], { last }))) return;
      apply(p.solution[i++]); ask();
    };
    const hint = () => { hinted++; const b = p.solution[i]; ask(hinted === 1 ? [ring(b.slice(0, 2), 'hint')] : [arrow(b, 'hint')]); };
    const show = async () => {
      wrong = true; fill(acts);
      if (!(await study.line(fen, p.solution.slice(i), { last }))) return;
      while (i < p.solution.length) apply(p.solution[i++]);
      end();
    };
    const tools = () => { fill(acts, btn('Hint', hint), btn('Show me', show), askBtn(() => chat(() => { tools(); ask(); }))); };
    tools(); ask();
  });
}
export { Study };
