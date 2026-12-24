import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, idea } from '../public/js/diagnose.js';
import { Chess, hanging, motif, see, board, win } from '../public/js/chess-util.js';
import { GOAL, ROUND, dueCards, focusStatus, grade, planRound, DAY } from '../public/js/coach.js';
import { fromChesscom, fromLichess, openingName } from '../public/js/fetch-games.js';
import { parseInfo } from '../public/js/engine.js';

test('exchange evaluation counts defenders', () => {
  assert.equal(see(board('4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1'), 'e5'), -2 + 0 || -2);
  assert.equal(see(board('4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1'), 'e5'), 1);
});
test('hanging finds an attacked, undefended piece whoever is to move', () => {
  assert.deepEqual(hanging('4k3/8/8/4n3/8/5N2/8/4K3 w - - 0 1', 'b').map(h => h.sq), ['e5']);
});
test('names tactics', () => {
  assert.equal(motif('4k3/8/8/3N4/8/8/8/r3K3 w - - 0 1'.replace('/r3K3', '/4K3').replace('4k3', 'r3k3'), 'd5c7').name, 'fork');
  assert.equal(motif('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8').name, 'back-rank mate');
  assert.equal(motif('4k3/4n3/8/8/8/8/8/R5K1 w - - 0 1', 'a1e1').name, 'pin');
});
const D = (fen, played, best, reply) => diagnose({ fen, played, best, reply, ply: 40 });
test('a piece already attacked and ignored is a missed threat', () => {
  // from a real game: the queen on h4 hangs to the queen on e1
  const d = D('r3k2r/5ppp/p1Nbp3/2pp1b2/5P1q/1P1Pn2P/PBP3P1/RN2QRK1 b kq - 1 15', 'e3f1',
    { w: 89, mate: null, pv: ['h4e1', 'f1e1'] }, { w: 11, mate: null, pv: ['e1h4', 'f1e3'] });
  assert.equal(d.habit, 'threat'); assert.equal(d.probe.square, 'h4');
});
test('moving onto an attacked square is a loose piece', () => {
  const d = D('r4rk1/3b2b1/3q2pp/2pN4/ppPpN3/8/P4PPP/1RRQ2K1 b - - 0 27', 'd6f4',
    { w: 44, mate: null, pv: ['d6e5'] }, { w: 10, mate: null, pv: ['d5f4'] });
  assert.equal(d.habit, 'loose'); assert.match(d.why, /knight can take it/);
});
test('taking a queen is described as winning it, not as a retreat', () => {
  assert.match(idea('r2q1rk1/pp3ppp/2nb4/3p2B1/3Pn1b1/1BNQ1N2/PPP3PP/4RRK1 w - - 8 14', 'g5d8'), /wins/);
});
test('trading a threatened queen is described as a trade', () => {
  assert.match(idea('r3k2r/5ppp/p1Nbp3/2pp1b2/5P1q/1P1Pn2P/PBP3P1/RN2QRK1 b kq - 1 15', 'h4e1'), /trades your queen/);
});
test('missed and allowed mates', () => {
  const f = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
  assert.equal(D(f, 'g1f1', { w: 100, mate: 1, pv: ['a1a8'] }, { w: 90, mate: null, pv: ['h7h6'] }).habit, 'mate');
  assert.equal(D('r5k1/5ppp/8/8/8/8/R4PPP/6K1 w - - 0 1', 'a2b2', { w: 50, mate: null, pv: ['a2a8'] }, { w: 0, mate: -1, pv: ['a8a1'] }).habit, 'king');
});
test('spaced repetition grows on success and resets on failure', () => {
  let c = grade(null, true, 0); assert.equal(c.box, 1); assert.ok(c.due > 2 * DAY); c = grade(c, true, 0); assert.equal(c.box, 2);
  c = grade(c, false, 0); assert.equal(c.box, 0); assert.ok(c.due <= DAY); assert.equal(dueCards({ x: { due: 5 }, y: { due: 50 } }, 10).length, 1);
});
const G = (id, date, habit, plies = [20]) => ({ id, date, result: 'loss', me: 'w', opening: { family: 'X' }, analysis: { evals: [{ w: 50 }], moments: plies.map(ply => ({ ply, habit, loss: 30, fen: '', played: '' })) } });
test('a round has six different positions, reviews first', () => {
  const gs = [G('a', 5, 'loose', [20, 22]), G('b', 4, 'loose'), G('c', 3, 'plan', [1, 3, 5, 7])];
  const r = planRound(gs, { 'a#20': { game: 'a', ply: 20, due: 0 } }, 'loose', 100);
  assert.equal(r.length, ROUND); assert.equal(r[0].why, 'review');
  const own = r.filter(x => x.id).map(x => x.id); assert.equal(new Set(own).size, own.length);
  assert.equal(planRound([], {}, null).length, ROUND);
});
test('focus is only ready after practice and new games', () => {
  const gs = Array.from({ length: GOAL.games }, (_, i) => G('g' + i, 1000 + i, 'plan'));
  assert.equal(focusStatus({ habit: 'loose', since: 1, baseline: 20, clean: GOAL.clean }, gs).better, true);
  assert.equal(focusStatus({ habit: 'loose', since: 1, baseline: 20, clean: 0 }, gs).ready, false);
});
test('both sites normalise to the same shape', () => {
  const pgn = '[White "Me"]\n[Black "You"]\n[ECOUrl "https://www.chess.com/openings/Queens-Gambit-Declined-3.Nc3"]\n\n1. d4 {[%clk 0:09:58.5]} 1... d5 {[%clk 0:09:55]} 2. c4 {[%clk 0:09:50]} 1-0\n';
  const a = fromChesscom({ rules: 'chess', pgn, url: 'https://www.chess.com/game/live/1', end_time: 1, time_class: 'rapid', time_control: '600+5', white: { username: 'Me', rating: 1, result: 'win' }, black: { username: 'You', rating: 2, result: 'resigned' } }, 'me');
  const b = fromLichess({ id: 'x', variant: 'standard', speed: 'rapid', moves: 'd4 d5 c4', winner: 'black', status: 'mate', players: { white: { user: { id: 'me', name: 'Me' } }, black: { user: { id: 'you', name: 'You' } } }, clock: { initial: 600, increment: 5 }, clocks: [59850] }, 'Me');
  assert.deepEqual(a.sans, b.sans); assert.equal(a.clocks[0], 598.5); assert.equal(b.clocks[0], 598.5);
  assert.equal(a.result, 'win'); assert.equal(b.result, 'loss'); assert.equal(a.opening.family, "Queen's Gambit");
  assert.equal(openingName('Caro-Kann-Defense-Exchange-Variation...4.Bd3').name, 'Caro-Kann Defense Exchange Variation');
});
test('engine output parsing and win curve', () => {
  assert.deepEqual(parseInfo('info depth 9 seldepth 12 multipv 2 score mate -3 nodes 1 nps 2 pv e2e4 e7e5'), { depth: 9, multipv: 2, mate: -3, pv: ['e2e4', 'e7e5'] });
  assert.equal(parseInfo('info depth 9 score cp 3 lowerbound nodes 1 pv e2e4'), null);
  assert.equal(win({ cp: 0 }), 50); assert.equal(win({ mate: -2 }), 0);
});
