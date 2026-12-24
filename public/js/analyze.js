import { Chess, after, board, other, sanOf, uciOf, win } from './chess-util.js';
import { diagnose } from './diagnose.js';

export const VERSION = 1;
const SCAN = 100_000, CONFIRM = 600_000;

function terminal(c) {
  if (c.isCheckmate()) return { w: c.turn() === 'w' ? 0 : 100, mate: 0 };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { w: 50, cp: 0 };
  return null;
}

/** go(fen, {nodes, multipv}) resolves to [{cp|mate, pv}] from the side to move's point of view. */
export async function analyzeGame(game, go, onProgress = () => {}) {
  const c = new Chess(), fens = [c.fen()], ucis = [];
  for (const s of game.sans) { ucis.push(uciOf(c.move(s))); fens.push(c.fen()); }

  const evals = [], best = [];
  for (let i = 0; i < fens.length; i++) {
    const cc = board(fens[i]), t = terminal(cc);
    if (t) { evals.push(t); best.push(null); continue; }
    const [l] = await go(fens[i], { nodes: SCAN });
    if (!l) { evals.push(evals.at(-1) ?? { w: 50, cp: 0 }); best.push(null); continue; }
    const white = cc.turn() === 'w', w = win(l);
    evals.push({ w: +(white ? w : 100 - w).toFixed(1), ...(l.mate != null ? { mate: white ? l.mate : -l.mate } : { cp: white ? l.cp : -l.cp }) });
    best.push(l.pv[0]);
    onProgress((i + 1) / fens.length * 0.8);
  }

  const mine = w => (game.me === 'w' ? w : 100 - w);
  const moments = [];
  for (let i = 0; i < ucis.length; i++) {
    if ((i % 2 === 0) !== (game.me === 'w')) continue;
    if (ucis[i] === best[i] || mine(evals[i].w) - mine(evals[i + 1].w) < 8) continue;
    const m = await confirm(game, go, i, fens, ucis);
    if (m) {
      evals[i].w = +(game.me === 'w' ? m.before : 100 - m.before).toFixed(1);
      evals[i + 1].w = +(game.me === 'w' ? m.after : 100 - m.after).toFixed(1);
      if (i >= 1) m.gift = mine(evals[i].w) - mine(evals[i - 1].w) >= 10;
      moments.push(m);
    }
  }

  const loss = [];
  for (let i = 0; i < ucis.length; i++) {
    const s = i % 2 === 0 ? 1 : -1;
    loss.push(ucis[i] === best[i] ? 0 : Math.max(0, +(s * (evals[i].w - evals[i + 1].w)).toFixed(1)));
  }
  const accuracy = side => {
    const l = loss.filter((_, i) => (i % 2 === 0) === (side === 'w'));
    return l.length ? Math.round(l.reduce((a, x) => a + Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * x) - 3.1669)), 0) / l.length) : null;
  };
  return { v: VERSION, evals, loss, moments, accuracy: accuracy(game.me), oppAccuracy: accuracy(other(game.me)) };
}

async function confirm(game, go, i, fens, ucis) {
  const fen = fens[i], tops = await go(fen, { nodes: CONFIRM, multipv: 3 });
  if (!tops.length || tops[0].pv[0] === ucis[i]) return null;
  const t = terminal(board(fens[i + 1]));
  let reply;
  if (t) reply = { w: game.me === 'w' ? t.w : 100 - t.w, mate: t.mate, pv: [] };
  else {
    const [r] = await go(fens[i + 1], { nodes: CONFIRM });
    if (!r) return null;
    reply = { w: 100 - win(r), mate: r.mate != null ? -r.mate : null, pv: r.pv };
  }
  const best = { w: win(tops[0]), mate: tops[0].mate ?? null, pv: tops[0].pv };
  const lost = best.w - reply.w;
  if (lost < 10) return null;
  return {
    ply: i, fen, played: ucis[i], san: game.sans[i], before: +best.w.toFixed(1), after: +reply.w.toFixed(1), loss: +lost.toFixed(1),
    line: best.pv.slice(0, 10), reply: reply.pv.slice(0, 10), bestMate: best.mate, replyMate: reply.mate,
    alts: tops.map(l => ({ uci: l.pv[0], w: +win(l).toFixed(1) })),
    ...diagnose({ fen, played: ucis[i], best, reply, ply: i }), ...clockNote(game, i),
  };
}

function clockNote(game, i) {
  const { clocks, initial, increment = 0 } = game;
  if (!initial || game.speed === 'daily' || !clocks?.length || clocks[i] == null) return {};
  const had = i >= 2 ? clocks[i - 2] : initial;
  if (had == null) return {};
  const spent = Math.max(0, Math.round((had + increment - clocks[i]) * 10) / 10);
  let pace = null;
  if (had < Math.max(15, initial * 0.1)) pace = 'scramble';
  else if (initial >= 180 && i >= 10 && spent <= Math.max(2, initial / 180) && had > initial * 0.3) pace = 'rushed';
  return { spent, left: Math.round(had), pace };
}

/** Judge a move the player tries in a drill. */
export async function judge(m, uci, go) {
  const known = m.alts.find(a => a.uci === uci), top = m.alts[0].w;
  const next = after(m.fen, uci), t = terminal(board(next)), me = m.fen.split(' ')[1];
  let reply;
  if (t) reply = { w: me === 'w' ? t.w : 100 - t.w, mate: t.mate, pv: [] };
  else {
    const res = await go(next, { nodes: 400_000 });
    if (!res) return null;
    reply = { w: 100 - win(res[0]), mate: res[0].mate != null ? -res[0].mate : null, pv: res[0].pv };
  }
  if (known) reply.w = known.w;
  const lost = Math.max(0, top - reply.w);
  const ok = uci === m.alts[0].uci || lost <= 5;
  return {
    ok, exact: uci === m.alts[0].uci, lost, reply, san: sanOf(m.fen, uci),
    ...(ok ? {} : { d: diagnose({ fen: m.fen, played: uci, best: { w: top, mate: m.bestMate, pv: m.line }, reply, ply: m.ply }) }),
  };
}
