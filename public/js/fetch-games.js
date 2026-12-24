// Downloads and normalises games. Requests go through server.mjs (/get/...), which names the app to each site.
import { Chess } from './chess-util.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

export function openingName(raw) {
  if (!raw) return { name: 'Unknown opening', family: 'Unknown opening' };
  let s = raw.replace(/-?\d+\.+.*$/, '').replace(/[.\s-]+$/, '').replace(/-/g, ' ').replace(/['’]/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/\b(Queen|King|Bishop|Alekhine|Petrov|Philidor|Bird|Larsen|Grob|Damiano|Owen)s\b/g, "$1's").replace(/\bCaro Kann\b/, 'Caro-Kann');
  const cut = s.split(':')[0].match(/^.*?\b(Defen[sc]e|Game|Opening|Gambit|Attack|System|Pawn Opening)\b/);
  return { name: s, family: (cut ? cut[0] : s.split(':')[0]).trim() };
}

const secs = t => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);

export function fromChesscom(g, user) {
  if (g.rules !== 'chess' || !g.pgn) return null;
  const head = k => g.pgn.match(new RegExp(`\\[${k} "([^"]*)"`))?.[1];
  const fen = head('FEN');
  if (fen && !fen.startsWith(START)) return null;
  const me = g.white.username.toLowerCase() === user.toLowerCase() ? 'w' : 'b';
  const [mine, opp] = me === 'w' ? [g.white, g.black] : [g.black, g.white];
  const c = new Chess();
  try { c.loadPgn(g.pgn); } catch { return null; }
  const daily = g.time_class === 'daily';
  const [initial, increment] = daily ? [0, 0] : g.time_control.split('+').map(Number);
  const draws = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
  const result = mine.result === 'win' ? 'win' : draws.includes(mine.result) ? 'draw' : 'loss';
  return {
    id: 'cc:' + g.url.split('/').slice(-2).join('/'), source: 'Chess.com', url: g.url, date: g.end_time * 1000,
    speed: g.time_class, initial, increment: increment || 0, me, myRating: mine.rating, opp: opp.username, oppRating: opp.rating,
    result, how: (result === 'win' ? opp.result : mine.result), sans: c.history(),
    clocks: daily ? [] : [...g.pgn.matchAll(/\[%clk ([\d:.]+)\]/g)].map(m => secs(m[1])),
    opening: openingName(head('ECOUrl')?.split('/').pop()), eco: head('ECO'),
  };
}

export function fromLichess(g, user) {
  if (g.variant !== 'standard' || !g.moves) return null;
  const me = g.players.white.user?.id === user.toLowerCase() ? 'w' : 'b';
  const [mine, opp] = me === 'w' ? [g.players.white, g.players.black] : [g.players.black, g.players.white];
  return {
    id: 'li:' + g.id, source: 'Lichess', url: `https://lichess.org/${g.id}/${me === 'w' ? 'white' : 'black'}`, date: g.lastMoveAt || g.createdAt,
    speed: g.speed === 'correspondence' ? 'daily' : g.speed === 'classical' ? 'rapid' : g.speed === 'ultraBullet' ? 'bullet' : g.speed,
    initial: g.clock?.initial || 0, increment: g.clock?.increment || 0, me, myRating: mine.rating,
    opp: opp.user?.name || (opp.aiLevel ? `Stockfish level ${opp.aiLevel}` : 'Anonymous'), oppRating: opp.rating,
    result: !g.winner ? 'draw' : (g.winner === 'white') === (me === 'w') ? 'win' : 'loss', how: g.status,
    sans: g.moves.split(' '), clocks: (g.clocks || []).map(x => x / 100), opening: openingName(g.opening?.name), eco: g.opening?.eco,
  };
}

const keep = (g, speeds) => g && g.sans.length >= 12 && speeds.includes(g.speed);

export class NotFound extends Error {}

const clean = u => {
  if (!/^[\w-]+$/.test(u)) throw new NotFound(`“${u}” is not a valid username. Use letters, digits, - and _ only.`);
  return u;
};

export async function chesscom(user, { max, speeds, since = 0 }) {
  const base = `/get/chesscom/pub/player/${clean(user).toLowerCase()}/games/archives`;
  const r = await fetch(base);
  if (r.status === 404) throw new NotFound(`Chess.com has no player called “${user}”. Check the spelling.`);
  if (!r.ok) throw new Error(`Chess.com answered with an error (${r.status}). Try again in a minute.`);
  const months = (await r.json()).archives.reverse(), out = [];
  for (const url of months.slice(0, 24)) {
    const [y, m] = url.split('/').slice(-2).map(Number);
    if (Date.UTC(y, m, 1) < since) break;
    const res = await fetch('/get/chesscom' + new URL(url).pathname);
    if (!res.ok) throw new Error(`Chess.com answered with an error (${res.status}). Try again in a minute.`);
    for (const g of (await res.json()).games.reverse()) {
      if (g.end_time * 1000 <= since) continue;
      if (!speeds.includes(g.time_class)) continue; // cheap check before parsing the PGN
      const n = fromChesscom(g, user);
      if (keep(n, speeds)) out.push(n);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export async function lichess(user, { max, speeds, since = 0 }) {
  const perf = speeds.flatMap(s => ({ bullet: ['ultraBullet', 'bullet'], blitz: ['blitz'], rapid: ['rapid', 'classical'], daily: ['correspondence'] })[s] || []).join(',');
  const q = new URLSearchParams({ max, perfType: perf, opening: true, clocks: true, moves: true });
  if (since) q.set('since', since + 1);
  const r = await fetch(`/get/lichess/api/games/user/${clean(user)}?${q}`, { headers: { Accept: 'application/x-ndjson' } });
  if (r.status === 404) throw new NotFound(`Lichess has no player called “${user}”. Check the spelling.`);
  if (r.status === 429) throw new Error('Lichess is asking us to slow down. Wait a minute, then try again.');
  if (!r.ok) throw new Error(`Lichess answered with an error (${r.status}). Try again in a minute.`);
  return (await r.text()).split('\n').filter(Boolean).map(l => fromLichess(JSON.parse(l), user)).filter(g => keep(g, speeds));
}

/** One Lichess puzzle on a theme, near the player's level. Lichess serves anonymous visitors around 1500. */
export async function puzzle(theme, rating, seen) {
  const gap = rating - 1500;
  const difficulty = gap < -450 ? 'easiest' : gap < -150 ? 'easier' : gap < 150 ? 'normal' : gap < 450 ? 'harder' : 'hardest';
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`/get/lichess/api/puzzle/next?${new URLSearchParams({ angle: theme, difficulty })}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const { puzzle: p, game } = await r.json();
    if (seen.includes(p.id)) continue;
    const c = new Chess(), moves = game.pgn.split(' ');
    let last;
    for (const s of moves.slice(0, p.initialPly + 1)) last = c.move(s);
    return { id: p.id, rating: p.rating, theme, fen: c.fen(), last: last && [last.from, last.to], solution: p.solution, url: `https://lichess.org/training/${p.id}` };
  }
  return null;
}
