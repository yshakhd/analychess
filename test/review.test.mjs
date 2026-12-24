import test from 'node:test';
import assert from 'node:assert/strict';
import { choices, judgeMove, sacrifices, worse } from '../public/js/review.js';
import { inBook } from '../public/js/book.js';
const label = o => judgeMove(o).label, L = (...x) => x.map(([cp, ...pv]) => ({ cp, pv }));
const quiet = '4k3/pppp1ppp/8/8/8/8/PPPP1PPP/4K1N1 w - - 0 20';

test('knows theory', () => {
  assert.ok(inBook('rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')); assert.ok(!inBook(quiet));
  assert.equal(label({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', uci: 'e2e4', lines: L([30, 'd2d4']), next: L([-25, 'e7e5']) }), 'book');
});
test('labels follow how much winning chance was lost', () => {
  const at = cp => label({ fen: quiet, uci: 'g1f3', lines: L([0, 'g1e2'], [-5, 'g1h3']), next: L([-cp, 'e8e7']) });
  assert.deepEqual([0, -15, -40, -80, -160, -400].map(at), ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder']);
});
test('a miss is a chance that was let go without getting into trouble', () => {
  const o = { fen: quiet, uci: 'g1f3', lines: L([500, 'g1e2']), next: L([0, 'e8e7']) };
  assert.equal(label({ ...o, gift: 30 }), 'miss'); assert.equal(label(o), 'blunder');
  assert.equal(label({ ...o, gift: 30, next: L([600, 'e8e7']) }), 'blunder');
});
test('the only good move is great, unless it just takes back', () => {
  assert.equal(label({ fen: quiet, uci: 'g1f3', lines: L([200, 'g1f3'], [-100, 'g1h3']), next: L([-200, 'e8e7']) }), 'great');
  const back = '4k3/pppp1ppp/8/8/8/5b2/PPPP1PPP/4K1N1 w - - 0 20';
  assert.equal(label({ fen: back, uci: 'g1f3', lines: L([200, 'g1f3'], [-100, 'g1h3']), next: L([-200, 'e8e7']), last: 'f3' }), 'best');
});
test('a sound sacrifice is brilliant, saving one of two attacked pieces is not', () => {
  const greek = 'r1bq1rk1/ppp1nppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R2QK2R w KQ - 0 10';
  assert.ok(sacrifices(greek, 'd3h7')); assert.ok(!sacrifices(greek, 'd3e2'));
  assert.equal(label({ fen: greek, uci: 'd3h7', lines: L([250, 'd3h7'], [60, 'd1d2']), next: L([-250, 'g8h7']) }), 'brilliant');
  assert.notEqual(label({ fen: greek, uci: 'd3h7', lines: L([60, 'd1d2'], [0, 'e1g1']), next: L([300, 'g8h7']) }), 'brilliant');
  assert.ok(!sacrifices('4k3/8/8/2p1p3/1R1N4/8/8/4K3 w - - 0 1', 'b4b1')); // the knight was already lost
});
test('options carry the change in evaluation, with the move played added', () => {
  const c = choices(L([50, 'g1e2'], [20, 'g1h3']), L([90, 'e8e7']), 'g1f3', quiet);
  assert.deepEqual(c.map(x => [x.pv[0], x.cp, x.worse, x.played]), [['g1e2', 50, '', false], ['g1h3', 20, '0.3 worse', false], ['g1f3', -90, '1.4 worse', true]]);
  assert.equal(worse({ cp: 300 }, { mate: 2 }), 'loses the mate'); assert.equal(worse({ mate: -3 }, { cp: 0 }), 'gets mated');
});
