import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, forLocal, wordsOnly } from '../chat.mjs';

globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.matchMedia = () => ({ matches: false });
globalThis.window = globalThis; globalThis.document = { createElement: () => ({}) };
const { planSteps } = await import('../public/js/talk.js');
const start = { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', last: null };

test('steps continue from each other, and can go back to the start', () => {
  const s = planSteps({ steps: [{ say: 'a', moves: ['1. e4 e5'] }, { say: 'b', moves: ['[[Nf3]]'], arrows: ['f3e5', 'bad'], circles: ['e5', 'z9'], tone: 'bad' }, { say: 'c', from: 'start', moves: ['d4'] }] }, start, start);
  assert.deepEqual(s[1].last, ['g1', 'f3']); assert.equal(s[1].base.fen, s[0].fen);
  assert.equal(s[1].shapes.length, 2); assert.equal(s[1].shapes[0].brush, 'bad'); assert.match(s[2].fen, /3P4/);
});
test('illegal moves and impossible positions are refused with something to act on', () => {
  assert.throws(() => planSteps({ steps: [{ say: 'a', moves: ['e4', 'Ke4'] }] }, start, start), /Step 1: Ke4 is not legal for Black.*Legal moves: .*e5/);
  assert.throws(() => planSteps({ steps: [{ say: 'a', from: '8/8/8/8/8/8/8/K7 w - - 0 1' }] }, start, start), /not a usable position/);
  assert.throws(() => planSteps({ steps: [{ say: 'a', from: '4k3/8/8/8/8/8/8/K3R3 w - - 0 1' }] }, start, start), /in check/);
  assert.throws(() => planSteps({}, start, start), /steps/);
  assert.equal(planSteps({ steps: [{ say: 'a', from: '4k3/8/8/8/8/8/8/K7' }] }, start, start)[0].fen, '4k3/8/8/8/8/8/8/K7 w - - 0 1');
});
test('history converts for the local model, dropping stale board notes', () => {
  const u = (...t) => ({ role: 'user', content: t.map(text => ({ type: 'text', text })) });
  const out = forLocal([u('<board>old', 'hi'), { role: 'assistant', content: [{ type: 'thinking', thinking: '' }, { type: 'tool_use', id: 'x', name: 'engine', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'r' }] }, u('<board>new', 'more')]);
  assert.deepEqual(out.map(m => m.role), ['system', 'user', 'assistant', 'tool', 'user']);
  assert.equal(out[1].content, 'hi'); assert.equal(out[3].tool_name, 'engine'); assert.match(out[4].content, /new/);
});
test('every tool has a closed schema', () => { for (const t of TOOLS) assert.equal(t.input_schema.additionalProperties, false); });

test('game positions go by move number, and miscopied ones are refused', () => {
  const ctx = { sans: ['e4', 'e5', 'Nf3'], seen: new Set() };
  assert.match(planSteps({ steps: [{ say: 'a', from: '2w', moves: ['Nf3'] }] }, start, start, ctx)[0].fen, /5N2/);
  assert.throws(() => planSteps({ steps: [{ say: 'a', from: '9b' }] }, start, start, ctx), /only 2 moves/);
  const off = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1';
  assert.throws(() => planSteps({ steps: [{ say: 'a', from: off }] }, start, start, ctx), /almost, but not quite/);
  assert.ok(planSteps({ steps: [{ say: 'a', from: off, changed: true }] }, start, start, ctx));
});

test('only answers that skip the board are sent back', () => {
  const u = t => [{ role: 'user', content: [{ type: 'text', text: t }] }];
  assert.equal(wordsOnly(u('why?'), { text: 'You played [[Nxf1]] and then [[Qxh4]] wins.', calls: [] }), true);
  assert.equal(wordsOnly(u('why?'), { text: 'You played Nxf1, Qxh4.', calls: [{}] }), false);
  assert.equal(wordsOnly(u('<board>still solving</board>'), { text: 'Nxf1 and Qxh4', calls: [] }), false);
  assert.equal(wordsOnly(u('thanks'), { text: 'Any time!', calls: [] }), false);
});
