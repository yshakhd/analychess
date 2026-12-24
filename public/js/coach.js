// Turns analysed games into a study plan. Pure functions, no DOM.
import { HABITS } from './diagnose.js';

export const DAY = 86400e3;
const STEPS = [1, 3, 7, 16, 35, 90];
export const GOAL = { clean: 12, games: 5 };
export const cardId = (g, m) => `${g.id}#${m.ply}`;
const sum = a => a.reduce((x, y) => x + y, 0);
const mean = a => (a.length ? sum(a) / a.length : 0);

export const done = games => games.filter(g => g.analysis).sort((a, b) => b.date - a.date);

/** What each habit costs, newest games counting most. */
export function habitReport(games) {
  const gs = done(games), out = [];
  for (const [key, h] of Object.entries(HABITS)) {
    const per = gs.map(g => sum(g.analysis.moments.filter(m => m.habit === key).map(m => m.loss)));
    const weights = gs.map((_, i) => 0.5 ** (i / 20));
    const cost = gs.length ? sum(per.map((x, i) => x * weights[i])) / sum(weights) : 0;
    const count = sum(gs.map(g => g.analysis.moments.filter(m => m.habit === key).length));
    const half = Math.floor(gs.length / 2);
    const recent = mean(per.slice(0, half)), older = mean(per.slice(half));
    // groups of five games, oldest first
    const trend = [];
    for (let i = 0; i + 5 <= per.length; i += 5) trend.unshift(mean(per.slice(i, i + 5)));
    // one bad game should not decide the focus, so each game's share is capped
    const spread = gs.length ? sum(per.map((x, i) => Math.min(x, 40) * weights[i])) / sum(weights) : 0;
    out.push({ key, ...h, cost, count, priority: spread * h.teach, recent, older, trend, inGames: per.filter(Boolean).length });
  }
  return out.sort((a, b) => b.priority - a.priority);
}

export function pickFocus(games, avoid) {
  const r = habitReport(games).filter(h => h.count > 0 && h.key !== avoid);
  return r[0]?.key ?? null;
}

export function newFocus(games, key) {
  return { habit: key, since: Date.now(), baseline: habitReport(games).find(h => h.key === key)?.cost ?? 0, clean: 0 };
}

/** The focus stays put until it is practised enough and shows up less in new games. */
export function focusStatus(focus, games) {
  const fresh = done(games).filter(g => g.date > focus.since);
  const now = mean(fresh.map(g => sum(g.analysis.moments.filter(m => m.habit === focus.habit).map(m => m.loss))));
  const ready = focus.clean >= GOAL.clean && fresh.length >= GOAL.games;
  return { fresh: fresh.length, now, ready, better: ready && now <= focus.baseline * 0.7 };
}

/** Things that cut across habits. */
export function patterns(games) {
  const gs = done(games), ms = gs.flatMap(g => g.analysis.moments), timed = ms.filter(m => m.spent != null);
  const mineAt = (g, i) => (g.me === 'w' ? g.analysis.evals[i].w : 100 - g.analysis.evals[i].w);
  const winning = gs.filter(g => g.analysis.evals.some((_, i) => i > 0 && mineAt(g, i) >= 85));
  return {
    timed: timed.length, rushed: timed.filter(m => m.pace === 'rushed').length, scramble: timed.filter(m => m.pace === 'scramble').length,
    winning: winning.length, thrown: winning.filter(g => g.result !== 'win'),
    gifts: ms.filter(m => m.gift).length, moments: ms.length,
  };
}

export function openings(games) {
  const by = new Map();
  for (const g of done(games)) {
    const key = g.me + g.opening.family;
    if (!by.has(key)) by.set(key, { key, me: g.me, family: g.opening.family, games: [] });
    by.get(key).games.push(g);
  }
  return [...by.values()].map(o => {
    const at = o.games.map(g => { const e = g.analysis.evals[Math.min(24, g.analysis.evals.length - 1)]; return g.me === 'w' ? e.w : 100 - e.w; });
    const slips = new Map();
    for (const g of o.games) for (const m of g.analysis.moments) if (m.ply < 24) {
      const k = m.fen.split(' ').slice(0, 2).join() + m.played;
      if (!slips.has(k)) slips.set(k, { m, g, n: 0 });
      slips.get(k).n++;
    }
    return {
      ...o, n: o.games.length, score: mean(o.games.map(g => ({ win: 1, draw: 0.5, loss: 0 })[g.result])) * 100, leave: mean(at),
      slips: [...slips.values()].sort((a, b) => b.n - a.n || b.m.loss - a.m.loss),
    };
  }).sort((a, b) => b.n - a.n);
}

/* spaced repetition: a clean first solve waits three days, a miss comes back tomorrow */
export function grade(card, clean, now = Date.now()) {
  const box = clean ? Math.min((card?.box ?? 0) + 1, STEPS.length - 1) : 0;
  return { ...card, box, seen: (card?.seen ?? 0) + 1, last: now, due: now + STEPS[box] * DAY - DAY / 4 };
}

export function dueCards(cards, now = Date.now()) {
  return Object.values(cards).filter(c => c.due <= now).sort((a, b) => a.due - b.due);
}

/** Six positions, one per step of a pawn from its home square to promotion. */
export const ROUND = 6;
export function planRound(games, cards, focus, now = Date.now()) {
  const items = [], used = new Set();
  const add = (g, m, why) => { const id = cardId(g, m); if (!used.has(id) && items.length < ROUND) { used.add(id); items.push({ kind: 'own', id, g, m, why }); } };
  const byId = new Map(games.map(g => [g.id, g]));
  for (const c of dueCards(cards, now)) {
    if (items.length >= 2) break;
    const g = byId.get(c.game), m = g?.analysis?.moments.find(x => x.ply === c.ply);
    if (m) add(g, m, 'review');
  }
  const gs = done(games);
  const fresh = gs.flatMap((g, i) => g.analysis.moments.filter(m => !cards[cardId(g, m)]).map(m => ({ g, m, s: m.loss * 0.5 ** (i / 20) }))).sort((a, b) => b.s - a.s);
  let own = 0;
  for (const x of fresh) if (x.m.habit === focus && own < 3) { add(x.g, x.m, 'focus'); own++; }
  while (items.length < ROUND && items.filter(i => i.kind === 'puzzle').length < (own ? 1 : 2)) items.push({ kind: 'puzzle', theme: HABITS[focus]?.themes[items.length % HABITS[focus].themes.length] ?? 'mix', why: 'puzzle' });
  for (const x of fresh) add(x.g, x.m, 'mixed');
  while (items.length < ROUND) items.push({ kind: 'puzzle', theme: HABITS[focus]?.themes[items.length % HABITS[focus].themes.length] ?? 'mix', why: 'puzzle' });
  return items;
}

/** A few plain sentences on how one game went. */
export function story(g) {
  const a = g.analysis, mine = a.evals.map(e => (g.me === 'w' ? e.w : 100 - e.w));
  const peak = Math.max(...mine.slice(1)), low = Math.min(...mine.slice(1));
  const big = [...a.moments].sort((x, y) => y.loss - x.loss)[0];
  const at = m => `move ${Math.floor(m.ply / 2) + 1}`;
  if (g.result === 'loss' && /resign/.test(g.how) && mine.at(-1) >= 40) return 'You resigned while the position was still about even. This one was worth playing on.';
  if (g.result === 'loss' && /time/.test(g.how) && mine.at(-1) >= 50) return `Your position was fine at the end. You lost this one on the clock${a.moments.length ? ', though there are moves to look at too' : ''}.`;
  if (!a.moments.length) return g.result === 'win' ? 'A clean win. No serious mistakes to look at.' : g.result === 'draw' ? 'A solid draw with no serious mistakes.' : 'No single move lost this one. It slipped away a little at a time.';
  if (g.result !== 'win' && peak >= 80) return `You were winning this one. The biggest swing came on ${at(big)}, when your winning chances fell from ${Math.round(big.before)}% to ${Math.round(big.after)}%.`;
  if (g.result === 'loss') return `The game turned on ${at(big)}. Your winning chances fell from ${Math.round(big.before)}% to ${Math.round(big.after)}% with one move.`;
  if (g.result === 'draw') return `A draw, but not a quiet one. Your costliest move was on ${at(big)}, from ${Math.round(big.before)}% to ${Math.round(big.after)}%.`;
  return low <= 25 ? `You won, after being in real trouble. ${at(big).replace('m', 'M')} is the one to learn from.` : `You won, and there is still something to take from it, mainly ${at(big)}.`;
}
