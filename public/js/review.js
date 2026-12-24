// Labels every move of a game, from Brilliant to Blunder, using three engine lines for each position.
import { Chess, VAL, board, hanging, play, scoreText, see, uciOf, win } from './chess-util.js';
import { inBook } from './book.js';
import { Engine } from './engine.js';

export const LABELS = {
  brilliant: { name: 'Brilliant', glyph: '!!', color: '#2bc4b6', says: 'is brilliant' },
  great: { name: 'Great', glyph: '!', color: '#6ea8e0', says: 'is a great move' },
  best: { name: 'Best', glyph: '★', color: '#7cc45a', says: 'is the best move' },
  excellent: { name: 'Excellent', glyph: '✓✓', color: '#8fc57e', says: 'is excellent' },
  good: { name: 'Good', glyph: '✓', color: '#9fbf9a', says: 'is good' },
  book: { name: 'Book', glyph: '≡', color: '#c9a27c', says: 'is a book move' },
  forced: { name: 'Forced', glyph: '→', color: '#a8bcc0', says: 'was the only legal move' },
  inaccuracy: { name: 'Inaccuracy', glyph: '?!', color: '#f6c945', says: 'is an inaccuracy' },
  mistake: { name: 'Mistake', glyph: '?', color: '#f39a4a', says: 'is a mistake' },
  miss: { name: 'Miss', glyph: '×', color: '#ff8fa3', says: 'is a miss' },
  blunder: { name: 'Blunder', glyph: '??', color: '#ee5a5f', says: 'is a blunder' },
};
/** The labels worth pointing out in the move list. */
export const NOTABLE = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);

/** Winning chance (0 to 100) for the side to move. */
export function chance(fen, lines) {
  if (lines[0]) return win(lines[0]);
  return board(fen).isCheckmate() ? 0 : 50;
}
/** The same score seen by the other side. */
const turned = l => (l.mate != null ? { mate: -l.mate } : { cp: -l.cp });

/** A piece the move newly leaves to be taken for clearly less than it is worth. */
export function sacrifices(fen, uci) {
  const c = board(fen), wasCheck = c.inCheck(), before = wasCheck ? [] : hanging(fen, c.turn()), m = play(c, uci);
  if (!m || m.promotion || c.isGameOver()) return false;
  return hanging(c.fen(), m.color).some(p => p.type !== 'p' && p.gain - (m.captured ? VAL[m.captured] : 0) >= 2
    && (p.sq === m.to || !wasCheck) && !before.some(b => (b.sq === p.sq || (b.sq === m.from && p.sq === m.to)) && b.gain >= 2));
}

/** `lines` are the engine's for the position before the move, `next` for the one after. `gift` is what the opponent's last move gave away. */
export function judgeMove({ fen, uci, lines, next, gift = 0, last, atLeast = 0 }) {
  const c = board(fen), legal = c.moves().length, m = play(c, uci), after = c.fen();
  const before = chance(fen, lines), now = 100 - chance(after, next), top = lines[0]?.pv[0] === uci;
  const loss = top ? 0 : Math.max(atLeast, before - now, 0), out = { loss, before, now, best: lines[0]?.pv[0] };
  const is = label => ({ label, ...out });
  if (loss < 10 && inBook(after)) return is('book');
  if (legal === 1) return is('forced');
  const alt = lines.find(l => l.pv[0] !== uci), second = alt ? win(alt) : 0;
  if (loss < 2 && now >= 45 && second < 92 && sacrifices(fen, uci)) return is('brilliant');
  if (top || loss < 0.3) {
    const plain = m.captured && (last === m.to || see(board(fen), m.to) >= VAL[m.captured]); // taking back, or taking something free
    return is(top && !plain && alt && now >= 35 && now - second >= 12 ? 'great' : 'best');
  }
  if (loss < 2) return is('excellent');
  if (loss < 5) return is('good');
  if (loss >= 10 && now >= 40 && (gift >= 10 || lines[0].mate > 0)) return is('miss');
  if (loss >= 10 && next[0]?.mate > 0) return is('blunder'); // walks into mate
  return is(loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder');
}

/** How much worse a line is than the best one, in words, or '' if it is as good. */
export function worse(line, best) {
  if (best.mate > 0) return line.mate > 0 ? (line.mate > best.mate ? 'slower mate' : '') : 'loses the mate';
  if (line.mate < 0) return best.mate < 0 ? (line.mate > best.mate ? 'faster mate' : '') : 'gets mated';
  const d = (best.cp - line.cp) / 100;
  return d >= 0.05 ? `${d.toFixed(1)} worse` : '';
}

export function positions(game) {
  const c = new Chess(), out = [{ fen: c.fen() }];
  for (const s of game.sans) { const m = c.move(s); out.push({ fen: c.fen(), last: [m.from, m.to], uci: uciOf(m), san: m.san, color: m.color }); }
  return out;
}

/** One entry per move, from the stored engine lines. */
export function labelGame(game, pos = positions(game)) {
  const { lines } = game.review, out = [];
  for (let i = 0; i + 1 < pos.length; i++) {
    const deep = game.analysis?.moments.find(m => m.ply === i); // these were looked at more closely, so the two views agree
    out.push(judgeMove({ fen: pos[i].fen, uci: pos[i + 1].uci, lines: lines[i], next: lines[i + 1], gift: out[i - 1]?.loss, last: pos[i].last?.[1], atLeast: deep?.loss }));
  }
  return out;
}

/** The choices in the position before move i: the engine's lines and the move played, best first. */
export function choices(lines, next, uci, fen) {
  const out = lines.map(l => ({ ...l, played: l.pv[0] === uci }));
  if (!out.length) return out;
  if (!out[0].played) { // the search after the move saw further, so its score wins
    const c = board(fen);
    play(c, uci);
    const seen = { ...(next[0] ? turned(next[0]) : c.isCheckmate() ? { mate: 1 } : { cp: 0 }), pv: [uci, ...(next[0]?.pv || [])], played: true };
    const at = out.findIndex(l => l.played);
    if (at > 0) out[at] = seen; else out.push(seen);
  }
  return out.map(l => ({ ...l, worse: worse(l, lines[0]) }));
}
export const shown = (line, fen) => scoreText(line, fen.split(' ')[1]).replace('+#', '#');

export const REVIEW = 1;
const NODES = 400_000;
const half = Math.floor((globalThis.navigator?.hardwareConcurrency || 4) / 2);
/** Works out three lines for every position, `size` at once. Resolves null if stopped. */
export function reviewGame(game, onprogress = () => {}, size = Math.max(1, Math.min(4, half))) {
  const pos = positions(game), lines = Array(pos.length);
  const engines = Array.from({ length: size }, () => new Engine());
  let next = 0, done = 0, stopped = false, halt;
  const stop = () => { stopped = true; engines.forEach(e => e.quit()); halt(null); };
  const all = Promise.all(engines.map(async e => {
    while (next < pos.length && !stopped) {
      const i = next++, c = board(pos[i].fen);
      lines[i] = c.isGameOver() && (c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial()) ? []
        : (await e.go(pos[i].fen, { nodes: NODES, multipv: Math.min(3, c.moves().length) })).map(l => ({ ...(l.mate != null ? { mate: l.mate } : { cp: l.cp }), pv: l.pv.slice(0, 10) }));
      if (!stopped) onprogress(++done / pos.length);
    }
  })).then(() => (stopped ? null : { v: REVIEW, lines }));
  const result = Promise.race([all, new Promise(r => { halt = r; })]).finally(() => { if (!stopped) engines.forEach(e => e.quit()); });
  return { result, stop };
}
