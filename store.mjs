// The shared copy of games and progress, so every device sees the same. One file per game plus an index, all under DATA_DIR.
// With DATA_URL instead, requests are passed on to another copy of this app that holds the data.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mergeCards, mergeGame, mergeProfile } from './public/js/merge.js';

const LIMIT = 40e6;
const okId = id => typeof id === 'string' && id.length > 0 && id.length < 300 && id !== '__proto__';
const plain = x => x && typeof x === 'object' && !Array.isArray(x);

export async function openStore(dir) {
  await mkdir(join(dir, 'games'), { recursive: true });
  const path = id => join(dir, 'games', createHash('sha1').update(id).digest('hex') + '.json');
  const put = async (file, value) => { const tmp = `${file}.${randomUUID()}.tmp`; await writeFile(tmp, JSON.stringify(value), { mode: 0o600 }); await rename(tmp, file); };
  const fresh = erased => ({ epoch: randomUUID(), erased, n: 0, revs: {}, profile: null, cards: {} });
  let ix;
  try { ix = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; ix = fresh([]); await put(join(dir, 'index.json'), ix); }
  const read = async id => (ix.revs[id] ? JSON.parse(await readFile(path(id), 'utf8')) : null);
  let queue = Promise.resolve();
  const inTurn = fn => { const r = queue.then(fn); queue = r.catch(() => {}); return r; };
  const view = more => ({ epoch: ix.epoch, profile: ix.profile, cards: ix.cards, revs: ix.revs, ...more });

  return {
    /** Merge in what a device has and return the result. `took` lists games stored exactly as sent. */
    sync: b => inTurn(async () => {
      if (b.epoch && ix.erased.includes(b.epoch)) return view({ erased: true, took: [] });
      const next = { ...ix, revs: { ...ix.revs } }, took = [], gone = [];
      if (plain(b.profile)) next.profile = mergeProfile(ix.profile, b.profile);
      if (plain(b.cards)) next.cards = mergeCards(ix.cards, b.cards);
      for (const g of Array.isArray(b.games) ? b.games : []) {
        if (!okId(g?.id) || !Array.isArray(g.sans)) continue;
        const have = await read(g.id), out = mergeGame(have, g), text = JSON.stringify(out);
        if (!have || text !== JSON.stringify(have)) { await put(path(g.id), out); next.revs[g.id] = ++next.n; }
        if ((out.analysis?.v === g.analysis?.v && JSON.stringify(out.analysis) === JSON.stringify(g.analysis)) && JSON.stringify(out.review) === JSON.stringify(g.review)) took.push(g.id);
      }
      for (const id of Array.isArray(b.gone) ? b.gone : []) if (okId(id) && next.revs[id]) { delete next.revs[id]; gone.push(id); }
      if (JSON.stringify(next) !== JSON.stringify(ix)) { await put(join(dir, 'index.json'), next); ix = next; }
      for (const id of gone) await rm(path(id), { force: true });
      return view({ took });
    }),
    get: b => inTurn(async () => {
      const games = [];
      for (const id of (Array.isArray(b.ids) ? b.ids : []).slice(0, 50)) if (okId(id) && ix.revs[id]) games.push({ rev: ix.revs[id], game: await read(id) });
      return { games };
    }),
    erase: () => inTurn(async () => {
      const old = ix, next = fresh([...ix.erased, ix.epoch].slice(-50));
      await put(join(dir, 'index.json'), next); ix = next;
      for (const id of Object.keys(old.revs)) await rm(path(id), { force: true });
      return { epoch: ix.epoch };
    }),
  };
}

/** Handles POST /data/sync, /data/get and /data/erase. */
export async function dataHandler({ dir, url }) {
  const store = dir ? await openStore(dir) : null;
  return async (req, res, op) => {
    const end = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(body); };
    if (!['sync', 'get', 'erase'].includes(op)) return end(404, '{}');
    const parts = []; let size = 0;
    try { for await (const c of req) { size += c.length; if (size <= LIMIT) parts.push(c); } } catch { return; }
    if (size > LIMIT) return end(413, '{"error":"Too much at once."}');
    const text = Buffer.concat(parts).toString();
    if (!store) {
      try {
        const r = await fetch(new URL('/data/' + op, url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: text, signal: AbortSignal.timeout(30_000) });
        return end(r.ok ? 200 : 502, await r.text());
      } catch { return end(502, '{"error":"The shared copy could not be reached."}'); }
    }
    let body;
    try { body = JSON.parse(text); if (!plain(body)) throw 0; } catch { return end(400, '{"error":"Not JSON."}'); }
    try { end(200, JSON.stringify(await store[op](body))); } catch (e) { console.error('data:', e); end(500, '{"error":"The shared copy could not be saved."}'); }
  };
}
