// Explains one move: what kind of mistake it was, why it fails, and what the better move does.
// Moves inside text are wrapped as [[Nf3]] so the interface can draw them with piece figures.
import { NAME, VAL, after, board, expand, hanging, motif, other, phase, play, sanOf, see, swing, withTurn } from './chess-util.js';

export const HABITS = {
  loose: {
    name: 'Leaving pieces loose', short: 'loose pieces', teach: 1.3, themes: ['hangingPiece'],
    rule: 'Before you let go of the piece, look at the square it lands on and at what it stopped guarding. Can anything be taken?',
    hint: 'One of your pieces ends up undefended after the game move. Look for a move that keeps everything guarded.',
  },
  threat: {
    name: 'Missing their threat', short: 'their threats', teach: 1.3, themes: ['defensiveMove', 'hangingPiece'],
    rule: 'After every move they make, ask: if I passed, what would they do next?',
    hint: 'Something of yours is already under attack. Deal with that first.',
  },
  allowed: {
    name: 'Walking into tactics', short: 'tactics against you', teach: 1.0, themes: ['fork', 'pin', 'skewer', 'discoveredAttack'],
    rule: 'Check their forcing replies before you move: every check, every capture, then every threat.',
    hint: 'Pick a candidate move, then check every check and capture they have in reply.',
  },
  free: {
    name: 'Passing up free material', short: 'free material', teach: 1.2, themes: ['hangingPiece'],
    rule: 'Start each turn by scanning their pieces. Is anything attacked more times than it is defended?',
    hint: 'One of their pieces is not properly defended.',
  },
  tactic: {
    name: 'Missing your own tactics', short: 'your tactics', teach: 1.0, themes: ['fork', 'pin', 'discoveredAttack', 'sacrifice'],
    rule: 'Look at your forcing moves first, even the silly-looking ones: checks, captures, threats.',
    hint: 'There is a forcing move here. Go through your checks and captures.',
  },
  king: {
    name: 'Leaving your king exposed', short: 'king safety', teach: 1.2, themes: ['backRankMate', 'mateIn2', 'defensiveMove'],
    rule: 'When their pieces point at your king, count their checks before you do anything else.',
    hint: 'Your king is in more danger than it looks. Which of their checks worries you?',
  },
  mate: {
    name: 'Missing checkmate', short: 'checkmates', teach: 1.1, themes: ['mateIn1', 'mateIn2', 'mateIn3'],
    rule: 'If their king has few squares, look at every check until you are sure.',
    hint: 'Their king is nearly trapped. Look at every check.',
  },
  opening: {
    name: 'Drifting in the opening', short: 'openings', teach: 0.9, themes: ['opening'],
    rule: 'Until you have castled, every move should develop a new piece, fight for the centre, or answer a threat.',
    hint: 'Think about development, the centre and getting your king safe.',
  },
  endgame: {
    name: 'Endgame technique', short: 'endgames', teach: 0.8, themes: ['endgame', 'pawnEndgame', 'rookEndgame'],
    rule: 'In endgames, bring the king up, push passed pawns, and put rooks behind them.',
    hint: 'Think about king activity and passed pawns.',
  },
  plan: {
    name: 'Choosing the wrong plan', short: 'plans', teach: 0.6, themes: ['quietMove', 'advantage'],
    rule: 'No tactics? Find your worst-placed piece and improve it.',
    hint: 'Nothing is hanging. Which of your pieces is doing the least?',
  },
};

const AN = { fork: 'a fork', pin: 'a pin', skewer: 'a skewer', 'discovered attack': 'a discovered attack', 'discovered check': 'a discovered check', 'back-rank mate': 'mate on the back rank', checkmate: 'checkmate' };

export function worth(n) {
  n = Math.round(Math.abs(n));
  if (n <= 0) return 'nothing much';
  return n === 1 ? 'a pawn' : n === 2 ? 'the exchange or two pawns' : n <= 4 ? 'a piece' : n <= 6 ? 'a rook' : n <= 8 ? 'two pieces' : 'a queen';
}

/** One clause on what a good move does. */
export function idea(fen, uci) {
  const c = board(fen), m = play(c, uci);
  if (!m) return '';
  const me = m.color, home = me === 'w' ? '1' : '8';
  if (c.isCheckmate()) return 'It is checkmate';
  if (m.san.startsWith('O-O')) return 'It gets your king to safety and brings a rook into play';
  if (m.promotion) return 'It makes a new queen';
  const takes = m.captured && !m.isEnPassant() ? see(board(fen), m.to) : 0;
  if (takes >= 1) return `It wins ${worth(takes)}`;
  const checked = board(fen).inCheck();
  const saved = checked ? [] : hanging(fen, me).filter(h => h.gain >= 2);
  if (saved.length) {
    const h = saved[0];
    if (m.from === h.sq && m.captured) return m.captured === m.piece ? `It trades your ${NAME[h.type]} before they can take it for free` : `It gets a ${NAME[m.captured]} for your ${NAME[h.type]}, which was going to be lost anyway`;
    if (m.from === h.sq) return `It moves your ${NAME[h.type]} out of danger`;
    if (!hanging(c.fen(), me).some(x => x.sq === h.sq && x.gain >= 2) && !m.captured) return `It protects your ${NAME[h.type]} on ${h.sq}`;
  }
  const hits = hanging(c.fen(), other(me)).filter(h => h.gain >= 2 && !hanging(fen, other(me)).some(x => x.sq === h.sq));
  if (m.captured) return `It ${checked ? 'answers the check by taking' : 'trades off'} their ${NAME[m.captured]}`;
  if (hits.length) return `It attacks their ${NAME[hits[0].type]} on ${hits[0].sq}`;
  if (c.inCheck()) return 'It gives check and forces them to react';
  if ('nb'.includes(m.piece) && m.from[1] === home) return `It brings your ${NAME[m.piece]} into the game`;
  if (m.piece === 'p' && 'de'.includes(m.to[0]) && '45'.includes(m.to[1])) return 'It stakes a claim in the centre';
  if (checked) return '';
  const mid = q => Math.abs(q.charCodeAt(0) - 100.5) + Math.abs(+q[1] - 4.5);
  if (m.piece === 'k' && !/q/i.test(fen.split(' ')[0]) && phase(fen, 99) === 'endgame' && mid(m.to) < mid(m.from)) return 'It activates your king, which is a fighting piece now';
  if (m.piece === 'p' && +(me === 'w' ? m.to[1] : 9 - m.to[1]) >= 6) return 'It pushes a pawn closer to promoting';
  if (m.piece === 'r') {
    const file = [1, 2, 3, 4, 5, 6, 7, 8].map(r => c.get(m.to[0] + r)).filter(p => p?.type === 'p');
    if (!file.some(p => p.color === me)) return 'It puts your rook on an open file';
  }
  const mob = f => board(withTurn(f, me)).moves({ verbose: true }).filter(x => x.piece === m.piece).length;
  if (m.piece !== 'p' && !board(fen).inCheck() && !c.inCheck() && mob(c.fen()) > mob(fen) + 2) return `It gives your ${NAME[m.piece]} more squares`;
  return '';
}

/**
 * best / reply: { w, mate, pv } with w and mate from the mover's point of view.
 * reply.pv starts with the opponent's answer to the played move.
 */
export function diagnose({ fen, played, best, reply, ply = 40 }) {
  const c = board(fen), me = c.turn(), foe = other(me);
  const fen1 = after(fen, played);
  const san = `[[${sanOf(fen, played)}]]`, bestSan = `[[${sanOf(fen, best.pv[0])}]]`;
  const res = { habit: 'plan', motif: null, why: '', better: '', probe: null };
  const answer = reply.pv[0], ans = answer ? `[[${sanOf(fen1, answer)}]]` : null;
  const lost = swing(fen, [played, ...reply.pv], me, 8), gained = swing(fen, best.pv, me, 7);
  const what = idea(fen, best.pv[0]);
  res.better = `${bestSan} was the move${what ? `. ${what}` : ''}.`;

  if (best.mate > 0 && best.mate <= 5 && !(reply.mate > 0)) {
    res.habit = 'mate';
    res.why = best.mate === 1 ? `You had checkmate on the board with ${bestSan}.` : `You had a forced mate in ${best.mate}, starting with ${bestSan}.`;
    res.better = best.mate === 1 ? '' : `Each move after it is a check or leaves them no useful reply. Step through the line below.`;
    return res;
  }
  if (reply.mate != null && reply.mate <= 0 && reply.mate >= -5 && !(best.mate < 0)) {
    res.habit = 'king';
    const n = Math.max(1, Math.abs(reply.mate));
    res.why = n === 1 && ans ? `${san} allows ${ans}, and that is mate.` : `${san} lets them force mate in ${n}${ans ? `, starting with ${ans}` : ''}.`;
    if (answer) res.motif = motif(fen1, answer);
    return res;
  }

  if (gained - lost >= 1.5 && lost <= -1 && lost - Math.min(0, gained) <= -1 && answer) {
    const a = play(board(fen1), answer);
    const target = a?.captured && !a.isEnPassant() ? a.to : null;
    const gain = target ? see(board(fen1), target) : 0;
    if (gain >= 1) {
      const t = board(fen1).get(target);
      const piece = `${NAME[t.type]} on ${target}`;
      const was = hanging(fen, me).find(h => h.sq === target);
      const cheap = VAL[a.piece] < VAL[t.type];
      if (played.slice(2, 4) === target) {
        res.habit = 'loose';
        res.why = cheap
          ? `Your ${NAME[t.type]} lands on ${target}, where a ${NAME[a.piece]} can take it: ${ans}. That is a bad trade for you.`
          : `Your ${NAME[t.type]} lands on ${target} without enough protection, so ${ans} just takes it.`;
      } else if (was) {
        res.habit = 'threat';
        res.why = `Your ${piece} was already under attack. ${san} did nothing about it, and ${ans} takes it.`;
      } else {
        res.habit = 'loose';
        const guarded = board(fen).attackers(target, me).includes(played.slice(0, 2));
        res.why = guarded
          ? `Your ${NAME[c.get(played.slice(0, 2)).type]} was guarding the ${piece}. Once it moves, ${ans} takes it.`
          : `${san} leaves your ${piece} short of protection, and ${ans} takes it.`;
      }
      res.probe = res.habit === 'threat'
        ? { fen, square: target, ask: 'First, find the problem. Which of your pieces is under attack? Click it.' }
        : { fen: fen1, last: [played.slice(0, 2), played.slice(2, 4)], square: target, ask: `This is the position after your move, ${san}. Which of your pieces can they win? Click it.` };
      return res;
    }
    res.habit = 'allowed';
    // the point of the tactic may only show on the follow-up move
    const line = expand(fen1, reply.pv, 5);
    for (let i = 0; i < line.length && !res.motif; i += 2) {
      res.motif = motif(i ? line[i - 1].fen : fen1, line[i].uci);
      if (res.motif) res.motif.at = i;
    }
    const mo = res.motif;
    res.why = `${san} runs into ${ans}${mo ? (mo.at ? `, which sets up ${AN[mo.name]} with [[${line[mo.at].san}]]` : `, ${AN[mo.name]}`) : ''}. It costs you about ${worth(lost)}.`;
    return res;
  }

  if (gained - lost >= 1.5 && gained >= 1) {
    const b = play(board(fen), best.pv[0]);
    const gain = b.captured && !b.isEnPassant() ? see(board(fen), b.to) : 0;
    if (gain >= 1) {
      res.habit = 'free';
      res.why = `Their ${NAME[b.captured]} on ${b.to} was there to be won with ${bestSan}. ${san} let it go.`;
      res.better = `Count attackers and defenders of ${b.to}: you come out ${worth(gain)} ahead.`;
      return res;
    }
    res.habit = 'tactic';
    const line = expand(fen, best.pv, 5);
    for (let i = 0; i < line.length && !res.motif; i += 2) {
      res.motif = motif(i ? line[i - 1].fen : fen, line[i].uci);
      if (res.motif) res.motif.at = i;
    }
    const mo = res.motif;
    res.why = `You had a shot here: ${bestSan}${mo ? (mo.at ? `, leading to ${AN[mo.name]} with [[${line[mo.at].san}]]` : `, ${AN[mo.name]}`) : ''}. It wins about ${worth(gained)}.`;
    res.better = mo ? '' : `Follow the line below to see how it works.`;
    return res;
  }

  const ph = phase(fen, ply);
  const upshot = reply.w <= 25 ? 'they are winning now' : best.w >= 75 ? 'most of your advantage is gone' : reply.w < 45 ? 'they have the easier game' : 'your edge gets smaller';
  res.habit = ph === 'opening' ? 'opening' : ph === 'endgame' ? 'endgame' : 'plan';
  res.why = lost <= -1 && ans
    ? `${san} gives up ${worth(lost)} over the next few moves, starting with ${ans}.`
    : ans ? `${ans} is the strong reply to ${san}. No material goes straight away, but ${upshot}.` : `${san} makes your position harder to play.`;
  return res;
}
