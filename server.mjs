// Serves the app and passes game downloads through to Chess.com and Lichess under a named client,
// which both sites ask for. The engine and all storage run in the browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// settings can also be kept in a .env file next to this one
try { for (const l of (await readFile(new URL('./.env', import.meta.url), 'utf8')).split('\n')) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) process.env[m[1]] ??= m[2].trim(); } } catch {}

// COACH=off leaves out the conversation and speech, and then the app needs no npm packages
const talks = process.env.COACH !== 'off';
const { chat, status, warm } = talks ? await import('./chat.mjs') : {};
const { canHear, voice } = talks ? await import('./voice.mjs') : {};
const { DATA_DIR, DATA_URL } = process.env;
const data = DATA_DIR || DATA_URL ? await (await import('./store.mjs')).dataHandler({ dir: DATA_DIR, url: DATA_URL }) : null;

const root = fileURLToPath(new URL('./public', import.meta.url));
const port = Number(process.env.PORT || 4180);
const host = process.env.HOST || '127.0.0.1';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

const agent = 'postmortem-chess-coach/0.1';
const upstream = [
  [/^\/get\/chesscom(\/pub\/player\/[\w-]+\/games\/(archives|\d{4}\/\d{2}))$/, 'https://api.chess.com'],
  [/^\/get\/lichess(\/api\/(games\/user\/[\w-]+|puzzle\/next))$/, 'https://lichess.org'],
];

async function relay(req, res, url) {
  for (const [re, origin] of upstream) {
    const m = url.pathname.match(re);
    if (!m) continue;
    try {
      const r = await fetch(origin + m[1] + url.search, { headers: { 'User-Agent': agent, Accept: req.headers.accept || '*/*' }, signal: AbortSignal.timeout(90_000) });
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'text/plain', 'cache-control': 'no-store' });
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch { res.writeHead(502).end('Could not reach ' + origin); }
    return;
  }
  res.writeHead(404).end('Not found');
}

// /chat can spend money and /voice takes work, so only this app's own page may use them, or the shared data: no other sites, no rebound host names.
function own(req, type = 'application/json') {
  let name;
  try { name = new URL('http://' + req.headers.host).hostname; } catch { return false; }
  const known = name === 'localhost' || name === '[::1]' || /^\d+(\.\d+){3}$/.test(name) || name.endsWith('.ts.net') || name === process.env.PUBLIC_HOST;
  return known && req.headers['content-type'] === type && (!req.headers.origin || new URL(req.headers.origin).host === req.headers.host);
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!talks && /^\/(chat|voice)(\/|$)/.test(url.pathname)) return res.writeHead(404).end('Not found');
  if (url.pathname === '/chat/status') {
    const { claude, why, local } = await status();
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ claude, why, local, voice: canHear() }));
  }
  if (url.pathname === '/chat/warm') { if (req.method === 'POST' && own(req)) warm(); return res.writeHead(202).end(); }
  if (url.pathname === '/chat') return req.method === 'POST' && own(req) ? chat(req, res) : res.writeHead(403).end('Not allowed');
  if (url.pathname === '/voice') return req.method === 'POST' && own(req, 'audio/wav') ? voice(req, res) : res.writeHead(403).end('Not allowed');
  if (data && url.pathname.startsWith('/data/')) return req.method === 'POST' && own(req) ? data(req, res, url.pathname.slice(6)) : res.writeHead(403).end('Not allowed');
  if (url.pathname.startsWith('/get/')) return relay(req, res, url);
  try {
    const path = normalize(decodeURIComponent(url.pathname));
    const file = join(root, path.endsWith(sep) ? path + 'index.html' : path);
    if (!file.startsWith(root + sep)) throw new Error('outside root');
    let body = await readFile(file);
    if (file === join(root, 'index.html')) body = body.toString().replace('<body', `<body${talks ? '' : ' data-coach="off"'}${data ? ' data-shared="on"' : ''}`);
    const vendor = path.startsWith('/vendor/');
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': vendor ? 'max-age=86400' : 'no-cache' });
    res.end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, host, () => console.log(`Postmortem is at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
