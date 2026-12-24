// The bar beside the board: White's share of the winning chances, with the evaluation in pawns.
import { board, other, scoreText, win, withTurn } from './chess-util.js';
import { Engine } from './engine.js';
import { h } from './dom.js';

let own; // its own engine, so it never cuts short what the coach or an exercise is working out
const seen = new Map();

/** Use a score that has already been worked out, so the bar agrees with it and needs no search. */
export const remember = (fen, line) => { seen.set(fen, describe(line, fen.split(' ')[1])); };

/** What is known without an engine, or null. */
export function settled(fen) {
  const c = board(fen), t = c.turn();
  if (c.isCheckmate()) return { white: t === 'w' ? 0 : 100, text: '#', words: `Checkmate, ${t === 'w' ? 'Black' : 'White'} won` };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { white: 50, text: '0.0', words: 'Drawn' };
  return null;
}
export function describe(line, turn) {
  const w = win(line), white = turn === 'w' ? w : 100 - w, up = line.mate != null ? (white > 50 ? 'White' : 'Black') : null;
  const t = scoreText(line, turn), size = t.replace(/^[+−]/, '');
  return { white, text: size, words: up ? `${up} mates in ${size.slice(1)}` : size === '0.0' ? 'Level' : `${t[0] === '+' ? 'White' : 'Black'} is ahead by ${size}` };
}

export function evalBar() {
  const fill = h('i'), num = h('b'), el = h('div.evalbar', { role: 'img', 'aria-label': 'Evaluation' }, fill, num);
  let now = '', gone = false;
  const draw = s => {
    el.style.setProperty('--white', `${Math.max(3, Math.min(97, s.white))}%`);
    if (s.white === 0 || s.white === 100) el.style.setProperty('--white', `${s.white}%`);
    el.classList.toggle('black', s.white < 50); num.textContent = s.text; el.title = s.words; el.setAttribute('aria-label', `Evaluation: ${s.words}`);
  };
  return {
    el,
    turn(orientation) { el.classList.toggle('flipped', orientation === 'black'); },
    async show(fen) {
      if (fen === now || gone) return;
      now = fen;
      const known = seen.get(fen) || settled(fen);
      own?.cancel();
      if (known) return draw(known);
      const turn = fen.split(' ')[1];
      if (board(withTurn(fen, other(turn))).inCheck()) return; // the side to move could take the king: no engine can judge that
      own ??= new Engine();
      try {
        const res = await own.latest(fen, { nodes: 900_000, onInfo: l => { if (now === fen && !gone) draw(describe(l[0], turn)); } });
        if (!res?.length) return;
        const s = describe(res[0], turn);
        if (seen.size > 2000) seen.clear();
        seen.set(fen, s);
        if (now === fen && !gone) draw(s);
      } catch { el.hidden = true; }
    },
    destroy() { gone = true; own?.cancel(); },
  };
}
