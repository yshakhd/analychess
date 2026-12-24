// Runs the bundled engine in Node so tests use the same search as the app.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseInfo } from '../public/js/engine.js';
export function engine() {
  const p = spawn('node', [fileURLToPath(new URL('../public/vendor/stockfish/stockfish-19-lite-single.js', import.meta.url))], { cwd: '/' });
  let on = () => {}, q = Promise.resolve();
  createInterface({ input: p.stdout }).on('line', l => on(l));
  const send = s => p.stdin.write(s + '\n');
  const go = (fen, { nodes, multipv = 1 }) => (q = q.then(() => new Promise(res => {
    const lines = [];
    on = l => { const i = parseInfo(l); if (i) lines[i.multipv - 1] = i; if (l.startsWith('bestmove')) res(lines.filter(x => x?.pv?.length)); };
    send(`setoption name MultiPV value ${multipv}`); send(`position fen ${fen}`); send(`go nodes ${nodes}`);
  })));
  return { go, quit: () => p.kill() };
}
