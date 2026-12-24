import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../store.mjs';
import { createShared } from '../public/js/shared.js';
import { mergeProfile } from '../public/js/merge.js';

const game = (id, x = {}) => ({ id, sans: ['e4'], date: 1, ...x }), done = n => ({ v: 1, moments: [], n });
const copy = x => JSON.parse(JSON.stringify(x));
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pm-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = await openStore(dir);
  const device = () => {
    const d = { up: true, sent: 0, kv: {}, state: { games: new Map(), cards: {}, profile: null } };
    d.shared = createShared({ state: d.state, putGame: async () => {}, dropGame: async () => {}, putKv: async (k, v) => { d.kv[k] = v; }, getKv: async k => d.kv[k], changed() {},
      wipe: async () => { d.state.games.clear(); d.state.cards = {}; d.state.profile = null; } },
    { batch: 2, send: async (op, b) => { if (!d.up) throw new Error('unreachable'); d.sent++; assert.ok(d.sent < 60, 'keeps talking without end'); return copy(await store[op](copy(b))); } });
    d.add = (...gs) => gs.forEach(g => d.state.games.set(g.id, g));
    return d;
  };
  return { dir, store, device };
}
const me = x => ({ chesscom: 'me', lichess: '', max: 40, speeds: ['rapid'], edited: 1, log: [], ...x });

test('a second device gets everything the first one has', async t => {
  const { device, dir } = await setup(t), a = device(), b = device();
  a.state.profile = me(); a.state.cards = { 'g1#3': { last: 5, box: 1 } }; a.add(...[1, 2, 3, 4, 5].map(i => game('g' + i, { analysis: done(i) })));
  assert.ok(await a.shared.exchange()); assert.ok(await b.shared.exchange());
  assert.equal(b.state.games.size, 5); assert.equal(b.state.games.get('g4').analysis.n, 4); assert.equal(b.state.profile.chesscom, 'me'); assert.equal(b.state.cards['g1#3'].box, 1);
  assert.equal((await openStore(dir).then(s => s.sync({}))).profile.chesscom, 'me'); // and it survives a restart
  assert.ok(!(await readdir(join(dir, 'games'))).some(f => f.endsWith('.tmp')));
});
test('work done on two devices while apart is all kept', async t => {
  const { device } = await setup(t), a = device(), b = device();
  a.state.profile = me(); a.add(game('g1'), game('g2')); await a.shared.exchange(); await b.shared.exchange();
  b.up = false;
  a.state.cards = { x: { last: 10, box: 1 }, y: { last: 10, box: 1 } }; a.state.profile.log.push({ t: 1, habit: 'loose', clean: true }); a.state.games.get('g1').analysis = done('a'); a.shared.touch('g1');
  b.state.cards = { y: { last: 20, box: 0 } }; b.state.profile.log.push({ t: 2, habit: 'plan', clean: false }); b.state.games.get('g1').analysis = done('b'); b.state.games.get('g2').analysis = done('b'); b.shared.touch('g1'); b.shared.touch('g2');
  await a.shared.exchange(); assert.equal(await b.shared.exchange(), false);
  b.up = true; assert.ok(await b.shared.exchange()); await a.shared.exchange();
  for (const d of [a, b]) {
    assert.deepEqual(d.state.cards, { x: { last: 10, box: 1 }, y: { last: 20, box: 0 } }); assert.deepEqual(d.state.profile.log.map(l => l.t), [1, 2]);
    assert.equal(d.state.games.get('g1').analysis.n, 'a'); assert.equal(d.state.games.get('g2').analysis.n, 'b');
  }
  const n = b.sent; await b.shared.exchange(); assert.equal(b.sent, n + 1); // nothing left to say
});
test('erasing reaches every device, but a server that lost its data does not wipe anyone', async t => {
  const one = await setup(t), a = one.device(), b = one.device();
  a.state.profile = me(); a.add(game('g1')); await a.shared.exchange(); await b.shared.exchange();
  await a.shared.erase(); a.state.games.clear(); a.state.profile = null; await a.shared.exchange(); await b.shared.exchange();
  assert.equal(b.state.games.size, 0); assert.equal(b.state.profile, null); assert.deepEqual(await readdir(join(one.dir, 'games')), []);
  const c = one.device(); c.state.profile = me(); c.add(game('g9')); await c.shared.exchange();
  await rm(one.dir, { recursive: true }); const again = await openStore(one.dir), d = createShared({ state: c.state, putGame: async () => {}, dropGame: async () => {}, putKv: async () => {}, getKv: async () => c.kv.shared, changed() {}, wipe: () => assert.fail('wiped') }, { send: async (op, x) => copy(await again[op](copy(x))) });
  await d.start(); assert.ok(await d.exchange()); assert.equal(c.state.games.size, 1); assert.deepEqual(Object.keys((await again.sync({})).revs), ['g9']);
});
test('games removed with an old username go everywhere', async t => {
  const { device } = await setup(t), a = device(), b = device();
  a.state.profile = me(); a.add(game('g1'), game('g2')); await a.shared.exchange(); await b.shared.exchange();
  a.state.games.delete('g1'); await a.shared.dropped('g1'); await a.shared.exchange(); await b.shared.exchange();
  assert.deepEqual([...b.state.games.keys()], ['g2']); assert.deepEqual([...a.state.games.keys()], ['g2']);
});
test('profiles: newer settings win, and practice is not lost to an untouched focus', () => {
  const f = { habit: 'loose', since: 10, clean: 5 }, g = { habit: 'plan', since: 20, clean: 0 };
  for (const [x, y] of [[me({ focus: f }), me({ focus: g, edited: 2, max: 80 })], [me({ focus: g, edited: 2, max: 80 }), me({ focus: f })]]) { const r = mergeProfile(x, y); assert.equal(r.max, 80); assert.equal(r.focus.habit, 'loose'); }
  assert.equal(mergeProfile(me({ focus: f }), me({ focus: { ...g, picked: true } })).focus.habit, 'plan');
  assert.equal(mergeProfile(me({ focus: f }), me({ edited: 9, reset: 15 })).focus, undefined);
});
