import { h, san } from './dom.js';
/** One game's win chance over time, drawn from the player's side: their share fills from the bottom. */
export function river(g, { onseek, compact, labels } = {}) {
  const ev = g.analysis?.evals, n = g.sans.length;
  const el = h('div.river' + (compact ? '.compact' : ''), { 'data-me': g.me });
  if (!ev) { el.classList.add('empty'); el.append(h('span', null, 'Not analysed yet')); return { el, set() {} }; }
  const mine = i => (g.me === 'w' ? ev[i].w : 100 - ev[i].w), x = i => (i / n) * 100;
  const pts = ev.map((_, i) => `${x(i).toFixed(2)},${(100 - mine(i)).toFixed(1)}`);
  el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,100 ${pts.join(' ')} 100,100"/><line x1="0" x2="100" y1="50" y2="50"/></svg>`;
  if (labels) labels.forEach((k, i) => k && el.append(h('i.dot', { style: `left:${x(i + 1)}%;top:${100 - mine(i + 1)}%;background:${k}` })));
  else for (const m of g.analysis.moments) el.append(h('i.dot', { style: `left:${x(m.ply + 1)}%;top:${100 - mine(m.ply + 1)}%` }));
  if (compact) return { el, set() {} };
  const cursor = h('i.cursor'), tip = h('div.tip', { hidden: true });
  el.append(cursor, tip);
  let ply = 0, down = false;
  const at = e => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n))); };
  const show = i => {
    tip.hidden = false;
    tip.replaceChildren(...(i ? [`${Math.ceil(i / 2)}${i % 2 ? '.' : '…'} `, san(g.sans[i - 1])] : ['Start']), h('b', null, ` ${Math.round(mine(i))}%`), ' for you');
    tip.style.left = `${Math.max(9, Math.min(91, x(i)))}%`;
  };
  el.addEventListener('pointermove', e => { const i = at(e); show(i); if (down) onseek(i); });
  el.addEventListener('pointerleave', () => { tip.hidden = true; });
  el.addEventListener('pointerdown', e => { down = true; el.setPointerCapture(e.pointerId); onseek(at(e)); });
  el.addEventListener('pointerup', () => { down = false; });
  Object.assign(el, { tabIndex: 0 });
  for (const [k, v] of Object.entries({ role: 'slider', 'aria-label': 'Position in the game', 'aria-valuemin': 0, 'aria-valuemax': n })) el.setAttribute(k, v);
  return {
    el,
    set(i) {
      ply = i; cursor.style.left = x(i) + '%';
      el.setAttribute('aria-valuenow', ply);
      el.setAttribute('aria-valuetext', `${i ? `after move ${Math.ceil(i / 2)}` : 'start'}, ${Math.round(mine(i))}% for you`);
    },
  };
}
