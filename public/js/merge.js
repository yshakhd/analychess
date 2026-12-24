// Combines two copies of the same person's data. Used by the server and the browser, so both always reach the same answer.
const newer = (a, b) => ((b?.v ?? 0) > (a?.v ?? 0) ? b : a ?? b);

/** Of two analyses the first copy's is kept unless the other is a newer version, so exercises stay the same everywhere. */
export function mergeGame(a, b) {
  if (!a || !b) return a || b;
  const out = { ...b, ...a }, analysis = newer(a.analysis, b.analysis), review = newer(a.review, b.review);
  if (analysis) out.analysis = analysis; else delete out.analysis;
  if (review) out.review = review; else delete out.review;
  return out;
}
/** For each position, the copy practised last. */
export function mergeCards(a = {}, b = {}) {
  const out = { ...a };
  for (const [id, c] of Object.entries(b || {})) if (id !== '__proto__' && (!out[id] || (c.last || 0) > (out[id].last || 0))) out[id] = c;
  return out;
}
const idle = f => !f.picked && !f.clean;
function mergeFocus(a, b) {
  if (!a || !b) return a || b;
  if (a.since === b.since) return b.clean > a.clean ? b : a;
  if (idle(a) !== idle(b)) return idle(a) ? b : a; // one the app picked and nobody has worked on gives way
  return b.since > a.since ? b : a;
}
export function mergeProfile(a, b) {
  if (!a || !b) return a || b || null;
  const lead = (b.edited || 0) > (a.edited || 0) ? b : a, rest = lead === a ? b : a, reset = Math.max(a.reset || 0, b.reset || 0);
  const same = ['chesscom', 'lichess', 'max'].every(k => a[k] === b[k]) && String(a.speeds) === String(b.speeds);
  const live = f => (f && f.since >= reset ? f : undefined), log = new Map();
  for (const x of [...(a.log || []), ...(b.log || [])]) log.set(`${x.t} ${x.habit} ${x.clean}`, x);
  const out = { ...rest, ...lead, focus: mergeFocus(live(a.focus), live(b.focus)), log: [...log.values()].sort((x, y) => x.t - y.t).slice(-2000), seen: [...new Set([...(a.seen || []), ...(b.seen || [])])].slice(-300) };
  if (same) { out.synced = Math.max(a.synced || 0, b.synced || 0); out.fetched = lead.fetched || rest.fetched; } else out.fetched = lead.fetched;
  if (reset) out.reset = reset;
  return out;
}
