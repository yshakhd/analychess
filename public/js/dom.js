export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false));
  return el;
}
export const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(9).filter(k => k != null && k !== false)); return el; };

const PIECES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
/** A move with its piece letter drawn as a figure. */
export function san(s, color = 'w') {
  const f = PIECES[s[0]] && h(`i.fig.${color}${s[0].toLowerCase()}`, { role: 'img', 'aria-label': PIECES[s[0]] });
  return h('span.san', null, f, f ? s.slice(1) : s);
}
/** Text with [[Nf3]] turned into figures. */
export const rich = t => t.split(/\[\[(.+?)\]\]/).map((x, i) => (i % 2 ? san(x) : x)).filter(x => x !== '');
export const para = (t, cls = '') => h('p' + cls, null, rich(t));

export const btn = (label, onclick, cls = '', props = {}) => h('button' + cls, { type: 'button', onclick, ...props }, label);
export const day = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(Date.now() - d > 300 * 864e5 ? { year: 'numeric' } : {}) });
export const clock = s => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.round(s)}s`);
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const RESULT = { win: 'Won', loss: 'Lost', draw: 'Drew' };
export const wait = ms => new Promise(r => setTimeout(r, ms));

/** Sections that a phone shows one at a time behind tabs, and bigger screens show together. Each is [title, ...content]. */
export function parts(...list) {
  list = list.filter(Boolean);
  const els = list.map(([, ...kids]) => h('div.part', null, kids)), tabs = list.map(([t], i) => btn(t, () => pick(i), '.tab'));
  const pick = i => els.forEach((e, k) => { e.classList.toggle('on', k === i); tabs[k].setAttribute('aria-pressed', String(k === i)); });
  pick(0);
  return [h('div.tabs.phonetabs', null, tabs), ...els];
}
