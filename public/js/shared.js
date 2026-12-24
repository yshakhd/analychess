// Keeps this browser's copy and the shared one on the server the same. Works offline: changes wait here until it can be reached.
import { mergeCards, mergeGame, mergeProfile } from './merge.js';

export const on = globalThis.document?.body?.dataset?.shared === 'on';
export const link = { ok: null, at: 0 }; // for the settings page

const post = async (op, body) => {
  const r = await fetch('/data/' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(40_000) });
  if (!r.ok) throw new Error('unreachable');
  return r.json();
};

/** `local` gives access to what is stored here: state, putGame, dropGame, putKv, getKv, wipe, changed. */
export function createShared(local, { send = post, batch = 15 } = {}) {
  const { state } = local, dirty = new Map();
  let memo = { epoch: null, known: {}, gone: [] }, tick = 0, running = null, again = false, timer;
  const keep = () => local.putKv('shared', memo);

  async function once() {
    const now = state.games, waiting = [...now.values()].filter(g => !memo.known[g.id] || dirty.has(g.id));
    const out = waiting.slice(0, batch), ticks = new Map(out.map(g => [g.id, dirty.get(g.id)])), gone = [...memo.gone];
    const r = await send('sync', { epoch: memo.epoch, profile: state.profile, cards: state.cards, games: out, gone });
    if (r.erased) { // someone pressed "Erase everything"
      dirty.clear(); await local.wipe(); memo = { epoch: r.epoch, known: {}, gone: [] };
      state.profile = r.profile; state.cards = r.cards || {};
      await local.putKv('profile', state.profile); await local.putKv('cards', state.cards); await keep();
      local.changed('reset'); return Object.keys(r.revs).length > 0;
    }
    if (memo.epoch !== r.epoch) memo = { epoch: r.epoch, known: {}, gone: memo.gone };
    memo.gone = memo.gone.filter(id => !gone.includes(id));
    const had = !!state.profile;
    state.profile = mergeProfile(r.profile, state.profile); state.cards = mergeCards(r.cards, state.cards);
    await local.putKv('profile', state.profile); await local.putKv('cards', state.cards);
    for (const id of r.took) if (r.revs[id]) { memo.known[id] = r.revs[id]; if (dirty.get(id) === ticks.get(id)) dirty.delete(id); }
    for (const id of Object.keys(memo.known)) if (!r.revs[id]) { delete memo.known[id]; if (state.games.delete(id)) await local.dropGame(id); }
    await keep();
    const want = Object.keys(r.revs).filter(id => memo.known[id] !== r.revs[id] && !memo.gone.includes(id));
    if (!had && state.profile) local.changed('joined', want.length);
    for (let i = 0; i < want.length; i += 30) {
      for (const { rev, game } of (await send('get', { ids: want.slice(i, i + 30) })).games) {
        const mine = state.games.get(game.id), both = mergeGame(game, mine);
        // changed in place, because the page and the analysis may be holding on to it
        if (mine) Object.assign(mine, both); else state.games.set(game.id, both);
        await local.putGame(state.games.get(game.id));
        // what only this browser has still needs sending
        if (JSON.stringify([both.analysis, both.review]) === JSON.stringify([game.analysis, game.review])) dirty.delete(game.id); else dirty.set(game.id, ++tick);
        memo.known[game.id] = rev;
      }
      await keep(); local.changed('games');
    }
    return [...state.games.values()].some(g => !memo.known[g.id] || dirty.has(g.id));
  }

  /** Exchange changes now. Resolves false if the shared copy can't be reached. */
  function exchange() {
    if (running) { again = true; return running; }
    return (running = (async () => {
      try { do { again = false; while (await once()); } while (again); link.ok = true; link.at = Date.now(); return true; }
      catch (e) { if (e.message !== 'unreachable' && !(e instanceof TypeError) && e.name !== 'TimeoutError') console.error(e); link.ok = false; return false; }
      finally { running = null; local.changed('link'); }
    })());
  }
  return {
    exchange,
    async start() { memo = (await local.getKv('shared')) || memo; },
    /** Something changed here; send it shortly. */
    touch(id) { if (id) { dirty.set(id, ++tick); if (memo.known[id]) { delete memo.known[id]; keep(); } } clearTimeout(timer); timer = setTimeout(exchange, 1500); },
    dropped(id) { dirty.delete(id); if (memo.known[id]) { delete memo.known[id]; memo.gone.push(id); } return keep(); },
    /** Forget what has been exchanged, so everything here is offered again. */
    async forget() { memo.known = {}; memo.gone = []; await keep(); },
    async erase() { await running; const r = await send('erase', {}); dirty.clear(); memo = { epoch: r.epoch, known: {}, gone: [] }; await keep(); },
  };
}
