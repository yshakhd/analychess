import { Chess } from '../vendor/chess.js';
export { Chess };

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const other = c => (c === 'w' ? 'b' : 'w');
export const uciOf = m => m.from + m.to + (m.promotion || '');
export const board = fen => new Chess(fen, { skipValidation: true });

export function play(chess, uci) {
  try { return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
}
export function sanOf(fen, uci) { return play(board(fen), uci)?.san ?? uci; }
export function after(fen, uci) { const c = board(fen); return play(c, uci) ? c.fen() : null; }

/** Turn a list of UCI moves into [{uci, san, fen, from, to}] */
export function expand(fen, ucis, max = 99) {
  const c = board(fen), out = [];
  for (const u of ucis.slice(0, max)) {
    const m = play(c, u);
    if (!m) break;
    out.push({ uci: u, san: m.san, fen: c.fen(), from: m.from, to: m.to, color: m.color, captured: m.captured });
  }
  return out;
}

/** Lichess's win-chance curve. cp and mate are from one side's point of view. Returns 0..100 for that side. */
export function win(line) {
  if (line.mate != null) return line.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, line.cp));
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}

/** "+1.3" or "−#4" from White's side, for a line seen from the side to move. */
export function scoreText(l, turn) {
  const s = turn === 'w' ? 1 : -1;
  if (l.mate != null) return `${l.mate * s > 0 ? '+' : '−'}#${Math.abs(l.mate)}`;
  if (Math.abs(l.cp) < 5) return '0.0';
  return `${l.cp * s >= 0 ? '+' : '−'}${(Math.abs(l.cp) / 100).toFixed(1)}`;
}

/** Net material the side to move wins by capturing on sq with best play. */
export function see(c, sq) {
  let best = null;
  for (const m of c.moves({ verbose: true })) {
    if (m.to === sq && m.captured && (!best || VAL[m.piece] < VAL[best.piece])) best = m;
  }
  if (!best) return 0;
  c.move({ from: best.from, to: best.to, promotion: best.promotion });
  const g = VAL[best.captured] - Math.max(0, see(c, sq));
  c.undo();
  return g;
}

export function withTurn(fen, color) {
  const p = fen.split(' ');
  if (p[1] === color) return fen;
  p[1] = color; p[3] = '-';
  return p.join(' ');
}

/** Pieces of `color` that the other side could profitably take if it were their move. */
export function hanging(fen, color) {
  const c0 = board(fen);
  if (c0.turn() === color && c0.inCheck()) return [];
  const c = board(withTurn(fen, other(color)));
  const targets = new Set(c.moves({ verbose: true }).filter(m => m.captured).map(m => m.to));
  const out = [];
  for (const sq of targets) {
    const p = c.get(sq);
    if (!p || p.type === 'k') continue;
    const gain = see(c, sq);
    if (gain >= 1) out.push({ sq, type: p.type, gain });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

export function material(fen, color) {
  let s = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = VAL[ch.toLowerCase()];
    if (v && v < 100) s += (ch === ch.toUpperCase()) === (color === 'w') ? v : -v;
  }
  return s;
}

/** Material change for `color` after a line settles down. */
export function swing(fen, ucis, color, plies = 7) {
  const line = expand(fen, ucis);
  if (!line.length) return 0;
  let i = Math.min(plies, line.length) - 1;
  while (i + 1 < line.length && line[i + 1].captured && i < plies + 4) i++;
  // a line cut off in the middle of an exchange would overstate the win
  let bal = material(line[i].fen, color);
  if (i === line.length - 1 && line[i].captured) {
    const c = board(line[i].fen), back = see(c, line[i].to);
    if (back > 0) bal += line[i].color === color ? -back : back;
  }
  return bal - material(fen, color);
}

export function phase(fen, ply) {
  const pieces = (fen.split(' ')[0].match(/[nbrq]/gi) || []).length;
  if (pieces <= 6) return 'endgame';
  return ply < 24 && pieces >= 10 ? 'opening' : 'middlegame';
}

const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
const sqAt = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null);

/** Name the tactic a move creates, if a simple geometric one is there. */
export function motif(fen, uci) {
  const c = board(fen), m = play(c, uci);
  if (!m) return null;
  const me = m.color, foe = other(me), type = m.promotion || m.piece;
  if (c.isCheckmate()) {
    const k = c.findPiece({ type: 'k', color: foe })[0];
    if ((type === 'r' || type === 'q') && k[1] === (foe === 'w' ? '1' : '8') && m.to[1] === k[1]) return { name: 'back-rank mate', targets: [k] };
    return { name: 'checkmate', targets: [k] };
  }
  const view = board(withTurn(c.fen(), me));
  const inCheck = c.inCheck();
  // fork: the moved piece hits two things worth having
  const hits = [];
  for (const row of view.board()) for (const p of row) {
    if (!p || p.color !== foe) continue;
    if (!view.attackers(p.square, me).includes(m.to)) continue;
    if (p.type === 'k' || VAL[p.type] > VAL[type] || (p.type !== 'p' && !view.attackers(p.square, foe).length)) hits.push(p.square);
  }
  if (hits.length >= 2) return { name: 'fork', targets: hits };
  // pin and skewer along a line
  if (DIRS[type]) {
    const f0 = m.to.charCodeAt(0) - 97, r0 = +m.to[1] - 1;
    for (const [df, dr] of DIRS[type]) {
      const seen = [];
      for (let i = 1; i < 8 && seen.length < 2; i++) {
        const s = sqAt(f0 + df * i, r0 + dr * i);
        if (!s) break;
        const p = c.get(s);
        if (p) { if (p.color !== foe) break; seen.push({ s, v: VAL[p.type], t: p.type }); }
      }
      if (seen.length < 2) continue;
      const [a, b] = seen;
      if (a.t !== 'p' && b.v > a.v && b.v > VAL[type]) return { name: 'pin', targets: [a.s, b.s] };
      if (a.v > b.v && b.t !== 'p' && (a.t === 'k' || a.v > VAL[type])) return { name: 'skewer', targets: [a.s, b.s] };
    }
  }
  // discovered attack: a piece behind the mover now bites
  if (inCheck) {
    const k = c.findPiece({ type: 'k', color: foe })[0];
    if (!c.attackers(k, me).includes(m.to)) return { name: 'discovered check', targets: [k] };
  }
  for (const h of hanging(c.fen(), foe)) {
    if (h.gain < 2) break;
    const now = view.attackers(h.sq, me), before = board(fen).attackers(h.sq, me);
    if (!now.includes(m.to) && now.some(s => !before.includes(s))) return { name: 'discovered attack', targets: [h.sq] };
  }
  return null;
}
