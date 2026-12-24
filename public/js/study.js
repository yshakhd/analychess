// The board, its player strips, and helpers for animating lines on it.
import { Chessground } from '../vendor/chessground.js';
import { board, expand } from './chess-util.js';
import { Engine } from './engine.js';
import { evalBar } from './evalbar.js';
import { h, wait } from './dom.js';

export const long = c => (c === 'w' ? 'white' : 'black');
export const arrow = (uci, brush = 'good') => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush });
export const ring = (sq, brush = 'good') => ({ orig: sq, brush });
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const brush = (key, color, lineWidth = 11) => ({ key, color, opacity: 0.92, lineWidth });
export const brushes = {
  green: brush('g', '#2f9e74'), red: brush('r', '#d8475a'), blue: brush('b', '#e0a021'), yellow: brush('y', '#e0a021'),
  good: brush('good', '#2f9e74'), bad: brush('bad', '#d8475a'), hint: brush('hint', '#e0a021'),
};

let live;
/** The engine used for whatever is on screen right now. */
export const liveEngine = () => (live ??= new Engine());

export class Study {
  constructor(me = 'w') {
    this.me = me; this.token = 0;
    this.mount = h('div.cg-wrap'); this.over = h('div.over', { hidden: true }); this.tag = h('div.tag', { hidden: true });
    this.box = h('div.board', null, this.mount, this.tag, this.over);
    this.bar = evalBar(); this.bar.turn(long(me));
    this.top = h('div.strip'); this.bottom = h('div.strip'); this.under = h('div.under');
    this.el = h('div.boardcol', null, this.top, h('div.boardrow', null, this.bar.el, this.box), this.bottom, this.under);
    this.panel = h('section.panel', { 'aria-live': 'polite' });
    this.root = h('div.study', null, this.el, this.panel);
    this.cg = Chessground(this.mount, {
      orientation: long(me), animation: { enabled: !calm.matches, duration: 220 }, highlight: { lastMove: true, check: true },
      movable: { free: false, showDests: true }, premovable: { enabled: false }, draggable: { showGhost: true }, drawable: { brushes },
    });
    // the board measures itself, so tell it when its box changes
    this.watch = new ResizeObserver(() => this.cg.redrawAll()); this.watch.observe(this.box);
  }
  get dead() { return this.gone; }
  destroy() { this.gone = true; this.token++; this.watch.disconnect(); this.cg.setAutoShapes([]); this.cg.destroy(); this.bar.destroy(); live?.cancel(); }
  orient(c) { this.me = c; this.cg.set({ orientation: long(c) }); this.bar.turn(long(c)); }
  flip() { this.cg.toggleOrientation(); this.bar.turn(this.cg.state.orientation); if (this.tagged) this.badge(this.tagged, this.tagLabel); }

  /** move: 'w' | 'b' | 'both' | null, who may move. onmove receives a UCI string. */
  set({ fen, last, shapes = [], move = null, onmove }) {
    this.token++;
    this.fen = fen; this.over.hidden = true;
    this.place(fen, last, shapes, move, onmove);
  }
  place(fen, last, shapes, move, onmove) {
    this.bar.show(fen); this.badge();
    this.cg.state.dom.bounds.clear(); // it may have been measured before it was on the page
    const c = board(fen), turn = c.turn(), can = move === 'both' || move === turn, dests = new Map();
    if (can) for (const m of c.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) || []), m.to]);
    this.cg.set({
      fen, turnColor: long(turn), lastMove: last || undefined, check: c.inCheck() ? long(turn) : false, selected: undefined,
      movable: { color: can ? long(turn) : undefined, dests, events: { after: (from, to) => this.moved(c, from, to, onmove) } },
      drawable: { autoShapes: shapes, shapes: [] },
    });
  }
  /** Mark the move just played with its label, on the corner of its square. Cleared by the next position. */
  badge(sq, l) {
    this.tag.hidden = !l; this.tagged = l && sq;
    if (!l) return;
    const flip = this.cg.state.orientation === 'black', f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
    this.tag.textContent = l.glyph; this.tag.title = l.name;
    this.tag.style.cssText = `left:${(flip ? 7 - f : f) * 12.5 + 12.5}%;top:${(flip ? r : 7 - r) * 12.5}%;background:${l.color}`; this.tagLabel = l;
  }
  shapes(s) { this.cg.setAutoShapes(s); }
  async moved(c, from, to, onmove) {
    const p = c.get(from);
    let promo = '';
    if (p.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promo = await this.promotion(p.color, to);
      if (!promo) return this.place(this.fen, null, [], p.color, onmove);
    }
    onmove?.(from + to + promo);
  }
  promotion(color, sq) {
    return new Promise(res => {
      const flip = this.cg.state.orientation === 'black', f = sq.charCodeAt(0) - 97, left = (flip ? 7 - f : f) * 12.5;
      const top = (sq[1] === '8') !== flip;
      const end = v => { this.over.hidden = true; this.over.replaceChildren(); res(v); };
      this.over.replaceChildren(h('div.promo', { style: `left:${left}%;${top ? 'top:0' : 'bottom:0'}`, role: 'dialog', 'aria-label': 'Promote to' },
        ['q', 'n', 'r', 'b'].map(t => h('button', { type: 'button', 'aria-label': { q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[t], onclick: e => { e.stopPropagation(); end(t); } }, h(`i.fig.${color}${t}`)))));
      this.over.hidden = false; this.over.onclick = () => end('');
      this.over.querySelector('button').focus();
    });
  }
  /** Ask the player to click a square. */
  pick(onpick) {
    this.over.replaceChildren(); this.over.hidden = false;
    this.over.onclick = e => {
      const r = this.over.getBoundingClientRect(), flip = this.cg.state.orientation === 'black';
      let f = Math.floor(((e.clientX - r.left) / r.width) * 8), k = 7 - Math.floor(((e.clientY - r.top) / r.height) * 8);
      if (flip) { f = 7 - f; k = 7 - k; }
      if (f >= 0 && f < 8 && k >= 0 && k < 8) onpick('abcdefgh'[f] + (k + 1));
    };
  }
  /** Play a line out on the board. Resolves false if something else took over the board. */
  async line(fen, ucis, { last, gap = 750, brush = 'good', onstep, shapes = [] } = {}) {
    this.set({ fen, last });
    const t = this.token, steps = expand(fen, ucis);
    for (const [i, s] of steps.entries()) {
      await wait(i ? gap : 350);
      if (t !== this.token) return false;
      this.fen = s.fen;
      this.place(s.fen, [s.from, s.to], i === steps.length - 1 ? shapes : steps[i + 1] ? [arrow(steps[i + 1].uci, brush)] : []);
      onstep?.(i);
    }
    return t === this.token;
  }
}

export function mini(fen, me, shapes = []) {
  const el = h('div.cg-wrap'), box = h('div.board.mini', { 'aria-hidden': 'true' }, el);
  // chessground needs a laid-out element
  requestAnimationFrame(() => el.isConnected && Chessground(el, { fen, orientation: long(me), viewOnly: true, coordinates: false, drawable: { brushes, autoShapes: shapes } }));
  return box;
}
