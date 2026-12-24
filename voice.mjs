// Turns a short recording into text with Whisper, through Voxtype's processor-only program. Nothing leaves this computer.
// The graphics card is left alone because the local coach fills it.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODEL = process.env.VOICE_MODEL || fileURLToPath(new URL('./models/ggml-small.en.bin', import.meta.url));
const bin = () => [process.env.VOXTYPE, '/usr/lib/voxtype/voxtype-avx512', '/usr/lib/voxtype/voxtype-baseline'].find(p => p && existsSync(p));
const LIMIT = 16000 * 2 * 65; // a little over a minute
// Without this it hears "bad" as "back" and writes squares as words
const VOCABULARY = 'Chess: knight takes f7, Nf3, bishop g5, queen h5 check, castle short, rook e1, pawn to e4. Why was my last move bad? Show me why.';

export const canHear = () => existsSync(MODEL) && !!bin();

/** The program prints notes about the file, then the text. Whisper marks sounds that aren't speech in brackets. */
export const heard = out => out.split('\n').slice(out.split('\n').findLastIndex(l => /^Processing \d+ samples/.test(l)) + 1).join(' ')
  .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

const run = file => new Promise((res, rej) => {
  const p = spawn(bin(), ['--model', MODEL, '--threads', '8', '--initial-prompt', VOCABULARY, 'transcribe', file], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 40_000 });
  let out = '';
  p.stdout.setEncoding('utf8').on('data', d => { out += d; });
  p.on('error', rej); p.on('close', c => (c === 0 ? res(heard(out)) : rej(new Error(`stopped with ${c}`))));
});

let queue = Promise.resolve();
export async function voice(req, res) {
  const end = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (!canHear()) return end(503, { error: 'Speech recognition is not set up on this computer. The README says how.' });
  const parts = []; let size = 0;
  try { for await (const c of req) { size += c.length; if (size <= LIMIT) parts.push(c); } } catch { return; }
  if (size > LIMIT) return end(413, { error: 'That was too long. Keep it under a minute.' });
  const wav = Buffer.concat(parts);
  if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') return end(400, { error: 'That is not a recording.' });
  const job = (queue = queue.then(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'postmortem-'));
    try { const f = join(dir, 'say.wav'); await writeFile(f, wav, { mode: 0o600 }); return { text: await run(f) }; }
    catch (e) { console.error('voice:', e.message); return { error: 'Could not turn that into text. Try again.' }; }
    finally { await rm(dir, { recursive: true, force: true }); }
  }));
  const r = await job;
  end(r.error ? 500 : 200, r);
}
