// Everything the app remembers, kept in this browser (and shared through the server if it has a place for it), plus syncing and background analysis.
import { analyzeGame, VERSION } from './analyze.js';
import { cardId, done, focusStatus, grade, newFocus, pickFocus } from './coach.js';
import { Engine } from './engine.js';
import { NotFound, chesscom, lichess } from './fetch-games.js';
import { REVIEW, reviewGame } from './review.js';
import { createShared, on as sharing } from './shared.js';

export const state = { games: new Map(), cards: {}, profile: null, busy: '', error: '', working: false, labelling: false };
export const events = new EventTarget();
const emit = name => events.dispatchEvent(new Event(name));
export const allGames = () => [...state.games.values()].sort((a, b) => b.date - a.date);

let db;
const tx = (store, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(store, mode), r = fn(t.objectStore(store));
  t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
});

export async function load() {
  db = await new Promise((res, rej) => {
    const r = indexedDB.open('postmortem', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('games', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  for (const g of await tx('games', 'readonly', s => s.getAll())) state.games.set(g.id, g);
  state.cards = (await tx('kv', 'readonly', s => s.get('cards'))) || {};
  state.profile = (await tx('kv', 'readonly', s => s.get('profile'))) || null;
  navigator.storage?.persist?.();
  if (!sharing) return;
  await shared.start();
  const first = shared.exchange();
  // another device may have set everything up, or read games this one is about to start on
  await Promise.race([first, joined, new Promise(r => setTimeout(r, state.profile ? 1500 : 8000))]);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) shared.exchange(); });
  setInterval(() => { if (!document.hidden) shared.exchange(); }, 60_000);
}
const putGame = g => tx('games', 'readwrite', s => s.put(g)), putKv = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
export const saveGame = async g => { await putGame(g); if (sharing) shared.touch(g.id); };
const saveCards = async () => { await putKv('cards', state.cards); if (sharing) shared.touch(); };
export const saveProfile = async () => { await putKv('profile', state.profile); if (sharing) shared.touch(); };

let join;
const joined = new Promise(r => { join = r; });
const shared = createShared({
  state, putGame, putKv, getKv: k => tx('kv', 'readonly', s => s.get(k)), dropGame: id => tx('games', 'readwrite', s => s.delete(id)),
  async wipe() { await tx('games', 'readwrite', s => s.clear()); state.games.clear(); state.cards = {}; state.profile = null; },
  changed(what) {
    if (what === 'joined') join();
    if (what === 'reset') dispatchEvent(new Event('route'));
    emit(what === 'link' ? 'link' : 'status');
    if (what === 'games' || what === 'reset') { emit('games'); labelAhead(); }
  },
});
export { sharing };

/** Fetch new games. Returns { added, problems }. */
export async function sync() {
  const p = state.profile;
  if (!p || state.busy) return { added: 0, problems: [] };
  state.busy = 'Checking for new games'; state.error = ''; emit('status');
  const problems = [];
  let added = 0;
  const jobs = [['Chess.com', p.chesscom, chesscom], ['Lichess', p.lichess, lichess]].filter(j => j[1]);
  await Promise.all(jobs.map(async ([source, user, get]) => {
    try {
      const newest = Math.max(0, ...allGames().filter(g => g.source === source).map(g => g.date));
      const since = newest && p.fetched === fetchKey(p) ? newest - 864e5 : 0;
      for (const g of await get(user, { max: p.max, speeds: p.speeds, since })) {
        if (state.games.has(g.id)) continue;
        state.games.set(g.id, g); added++;
        await saveGame(g);
      }
    } catch (e) {
      problems.push({ source, missing: e instanceof NotFound, message: e instanceof TypeError ? `Could not reach ${source}. Check your connection.` : e.message });
    }
  }));
  if (!problems.length) p.fetched = fetchKey(p);
  p.synced = Date.now();
  await saveProfile();
  state.busy = ''; state.error = problems.map(x => x.message).join(' ');
  emit('status'); emit('games');
  if (sharing && state.games.size) await shared.exchange(); // another device may have read some of these already
  work();
  return { added, problems };
}
const fetchKey = p => [p.chesscom, p.lichess, p.max, p.speeds].join('|');

/* background analysis */
let wanted = null;
const taken = new Set(), failed = new Set();
const pending = () => allGames().filter(g => g.analysis?.v !== VERSION && !failed.has(g.id));
export const counts = () => ({ total: state.games.size - failed.size, left: pending().length });
export const hurry = id => { wanted = id; work(); };

export function work() {
  if (state.working) return;
  if (!pending().length) { labelAhead(); return; }
  state.working = true;
  const size = Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 4) / 2), pending().length));
  Promise.all(Array.from({ length: size }, worker)).finally(() => { state.working = false; emit('status'); emit('games'); work(); });
  emit('status');
}

async function worker() {
  const engine = new Engine();
  try {
    for (;;) {
      const list = pending().filter(g => !taken.has(g.id));
      // with two devices reading at once, a little chance keeps them off the same game
      const g = list.find(x => x.id === wanted) || list[Math.floor(Math.random() * Math.min(list.length, sharing ? 12 : 1))];
      if (!g) return;
      taken.add(g.id);
      try {
        g.analysis = await analyzeGame(g, (fen, o) => engine.go(fen, o));
        if (state.games.get(g.id) === g) await saveGame(g);
      } catch (e) { console.error('Could not analyse', g.id, e); failed.add(g.id); }
      taken.delete(g.id);
      await maybeFocus();
      emit('status'); emit('games');
    }
  } finally { engine.quit(); }
}

/* move labels, made ahead of time once every game has been read. Phones and tablets leave this to a computer, to save their battery. */
const handheld = globalThis.matchMedia?.('(pointer: coarse)').matches, unlabelable = new Set();
const unlabelled = () => allGames().filter(g => g.analysis?.v === VERSION && g.review?.v !== REVIEW && !unlabelable.has(g.id));
export const labelsLeft = () => unlabelled().length;
let labelJob = null, holds = 0;
/** Stops labelling ahead while an open game needs the processor. Call what it returns to go on. */
export function holdLabels() {
  let held = true;
  holds++; labelJob?.stop();
  return () => { if (held) { held = false; holds--; labelAhead(); } };
}
async function labelAhead() {
  if (state.labelling || state.working || holds || handheld || pending().length || !unlabelled().length) return;
  state.labelling = true;
  const size = Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2) - 1));
  while (!holds && !state.working) {
    const list = unlabelled(), g = list[Math.floor(Math.random() * Math.min(list.length, sharing ? 12 : 1))];
    if (!g) break;
    emit('status');
    try {
      labelJob = reviewGame(g, undefined, size);
      const r = await labelJob.result;
      if (r && state.games.get(g.id) === g && g.review?.v !== REVIEW) { g.review = r; await saveGame(g); }
    } catch (e) { console.error('Could not label', g.id, e); unlabelable.add(g.id); }
    labelJob = null;
  }
  state.labelling = false; emit('status');
}

/* focus and practice */
export const READY = 6;
export const ready = () => { const n = done(allGames()).length; return n >= READY || (n > 0 && !counts().left); };
async function maybeFocus() {
  // wait for a fair sample before committing, unless there are few games
  if (done(allGames()).length >= Math.min(12, counts().total)) await commitFocus();
}
export async function commitFocus() {
  if (state.profile?.focus) return;
  const key = pickFocus(allGames());
  if (key) { state.profile.focus = newFocus(allGames(), key); await saveProfile(); }
}
export const focusKey = () => state.profile?.focus?.habit || pickFocus(allGames());
export async function setFocus(key) { state.profile.focus = { ...newFocus(allGames(), key), picked: true }; await saveProfile(); emit('games'); }
export const status = () => (state.profile?.focus ? focusStatus(state.profile.focus, allGames()) : null);

export async function record(item, clean) {
  const p = state.profile;
  p.log = [...(p.log || []), { t: Date.now(), habit: item.m?.habit || focusKey(), clean, kind: item.kind }].slice(-2000);
  if (item.kind === 'own') { state.cards[item.id] = { ...grade(state.cards[item.id], clean), game: item.g.id, ply: item.m.ply }; await saveCards(); }
  else p.seen = [...(p.seen || []), item.puzzle.id].slice(-300);
  if (clean && p.focus && (item.kind === 'puzzle' ? item.why === 'puzzle' : item.m.habit === p.focus.habit)) p.focus.clean++;
  await saveProfile();
}

export function rating() {
  const g = allGames().find(x => x.myRating && x.speed !== 'daily');
  if (!g) return 1300;
  return g.source === 'Lichess' ? g.myRating : g.myRating + 200; // Lichess ratings run higher than Chess.com's
}

/* backup */
export const backup = () => JSON.stringify({ app: 'postmortem', profile: state.profile, cards: state.cards, games: allGames() });
export async function restore(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('That file is not a Postmortem backup.'); }
  if (d.app !== 'postmortem' || !d.profile || !Array.isArray(d.games)) throw new Error('That file is not a Postmortem backup.');
  await tx('games', 'readwrite', s => { s.clear(); d.games.forEach(g => s.put(g)); });
  state.games = new Map(d.games.map(g => [g.id, g])); state.cards = d.cards || {}; state.profile = d.profile;
  if (sharing) await shared.forget();
  await saveCards(); await saveProfile(); emit('games');
  if (sharing) await shared.exchange();
}
export async function erase() {
  if (sharing) try { await shared.erase(); } catch { throw new Error('The shared copy could not be reached, so nothing was erased. Try again when it is back.'); }
  await tx('games', 'readwrite', s => s.clear()); await tx('kv', 'readwrite', s => s.clear());
  state.games.clear(); state.cards = {}; state.profile = null; emit('games'); emit('status');
}
export async function dropSource(source) {
  for (const g of allGames()) if (g.source === source) { state.games.delete(g.id); if (sharing) await shared.dropped(g.id); await tx('games', 'readwrite', s => s.delete(g.id)); }
}
export const findItem = id => {
  const i = id.lastIndexOf('#'), g = state.games.get(id.slice(0, i)), m = g?.analysis?.moments.find(x => x.ply === +id.slice(i + 1));
  return m ? { kind: 'own', id: cardId(g, m), g, m, why: 'picked' } : null;
};
