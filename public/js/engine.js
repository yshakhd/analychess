const SRC = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url);

export function parseInfo(line) {
  const m = line.match(/^info depth (\d+) .*?(?:multipv (\d+) )?score (cp|mate) (-?\d+)( upperbound| lowerbound)?.*? pv (.+)$/);
  if (!m || m[5]) return null;
  return { depth: +m[1], multipv: +(m[2] || 1), [m[3]]: +m[4], pv: m[6].trim().split(' ') };
}

export class Engine {
  constructor() {
    this.queue = Promise.resolve();
    this.token = 0;
    this.w = new Worker(SRC);
    this.w.onmessage = e => this.on?.(String(e.data));
    this.w.onerror = e => { e.preventDefault?.(); this.fail?.(new Error('The chess engine stopped working. Reload the page.')); };
    this.w.postMessage('uci');
  }
  /** Resolves to lines from the side to move's point of view. */
  go(fen, { nodes, multipv = 1, onInfo, skill = 20 } = {}, stale = () => false) {
    const run = () => stale() ? null : new Promise((res, rej) => {
      const lines = [];
      this.fail = rej;
      this.on = l => {
        const i = parseInfo(l);
        if (i) { lines[i.multipv - 1] = i; if (onInfo && i.multipv === multipv && i.depth > 7) onInfo(lines.filter(Boolean)); }
        if (l.startsWith('bestmove')) { this.on = null; const out = lines.filter(x => x?.pv?.length); out.move = l.split(' ')[1]; res(stale() ? null : out); }
      };
      this.w.postMessage(`setoption name MultiPV value ${multipv}`);
      this.w.postMessage(`setoption name Skill Level value ${skill}`);
      this.w.postMessage(`position fen ${fen}`);
      this.w.postMessage(`go nodes ${nodes}`);
    });
    return (this.queue = this.queue.catch(() => {}).then(run));
  }
  /** Like go, but a newer request cancels an older one (which resolves to null). */
  latest(fen, opts) {
    const t = ++this.token;
    this.w.postMessage('stop');
    return this.go(fen, opts, () => t !== this.token);
  }
  cancel() { this.token++; this.w.postMessage('stop'); }
  quit() { this.w.terminate(); }
}
