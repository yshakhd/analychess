import { cardId, done, habitReport, openings, patterns } from '../coach.js';
import { RESULT, btn, day, fill, h, para, plural, rich } from '../dom.js';
import { allGames, events, focusKey, setFocus } from '../store.js';
import { arrow, mini } from '../study.js';

const pct = x => Math.round(x) + '%';
const example = ({ g, m }, label) => h('a.example', { href: '#/drill/' + encodeURIComponent(cardId(g, m)) }, mini(m.fen, g.me, [arrow(m.played, 'bad')]), h('span', null, rich(`[[${m.san}]] ${label || `vs ${g.opp}`}`)));

function spark(t) {
  if (t.length < 2) return h('div.spark', null, h('small', null, 'Trend after 10 games'));
  const max = Math.max(...t, 1), w = 110, y = v => 30 - (v / max) * 26, x = i => 4 + (i / (t.length - 1)) * (w - 8);
  const el = h('div.spark', { title: `Points given away per game, in groups of five games, oldest first: ${t.map(v => Math.round(v)).join(', ')}` });
  el.innerHTML = `<svg viewBox="0 0 ${w} 34" role="img" aria-label="Trend: ${t.map(v => Math.round(v)).join(', ')}"><polyline points="${t.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/><circle cx="${x(t.length - 1)}" cy="${y(t.at(-1))}" r="4"/></svg>`;
  return el;
}

function accuracyChart(gs) {
  const list = [...gs].reverse(), v = list.map(g => g.analysis.accuracy), n = v.length;
  if (n < 5) return null;
  const lo = Math.max(0, Math.floor((Math.min(...v) - 5) / 10) * 10), y = a => ((100 - a) / (100 - lo)) * 100, x = i => 2 + (i / (n - 1)) * 96;
  const avg = v.map((_, i) => { const s = v.slice(Math.max(0, i - 9), i + 1); return s.reduce((a, b) => a + b, 0) / s.length; });
  const tip = h('div.tip', { hidden: true }), plot = h('div.plot');
  plot.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${avg.slice(4).map((a, i) => `${x(i + 4)},${y(a)}`).join(' ')}"/></svg>`;
  list.forEach((g, i) => plot.append(h('a.pt', { href: '#/game/' + encodeURIComponent(g.id), style: `left:${x(i)}%;top:${y(v[i])}%`, 'aria-label': `${v[i]}% accuracy, ${RESULT[g.result].toLowerCase()} vs ${g.opp}`,
    onpointerenter: () => { tip.hidden = false; tip.style.left = `${Math.max(12, Math.min(88, x(i)))}%`; fill(tip, h('b', null, pct(v[i])), ` ${RESULT[g.result]} vs ${g.opp}, ${day(g.date)}`); }, onpointerleave: () => { tip.hidden = true; } })));
  plot.append(tip);
  return h('section', null, h('h2', null, 'Accuracy, game by game'), h('div.chart', null, h('div.yaxis', null, h('span', null, '100%'), h('span', null, `${lo}%`)), plot), h('p.fine', null, 'Each dot is a game, oldest on the left. The line is the average of your last ten. This is Postmortem’s own measure, so it will not match the number either site shows you.'));
}

export function habits(view) {
  const open = new Set();
  const draw = () => {
    const gs = done(allGames());
    if (!gs.length) return fill(view, h('div.page', null, h('h1', null, 'Habits'), h('p', null, 'Your games are still being read. The first results show up here in a few seconds.')));
    const rep = habitReport(allGames()).filter(x => x.count).sort((a, b) => b.cost - a.cost), max = rep[0]?.cost || 1, focus = focusKey(), p = patterns(allGames());
    const rows = rep.map(x => {
      const ex = gs.flatMap(g => g.analysis.moments.filter(m => m.habit === x.key).map(m => ({ g, m }))).sort((a, b) => b.m.loss - a.m.loss).slice(0, 6);
      const d = h('details.habit', { open: open.has(x.key), ontoggle: () => { if (d.open) { open.add(x.key); if (!box.childElementCount) fill(box, ex.map(e => example(e))); } else open.delete(x.key); } },
        h('summary', null, h('span.hname', null, x.name, x.key === focus && h('em', null, 'Current focus')), h('span.bar', { title: `${Math.round(x.cost)} points of winning chance per game` }, h('i', { style: `width:${Math.max(1, (x.cost / max) * 100)}%` })), h('span.num', null, x.cost.toFixed(0)), spark(x.trend)),
        h('div.habitbody', null, h('p', null, `${plural(x.count, 'time')} in ${plural(x.inGames, 'game')}. ${x.rule}`)));
      const box = h('div.examples');
      d.lastChild.append(box);
      if (x.key !== focus) d.lastChild.append(h('div.actions', null, btn('Make this my focus', async () => { await setFocus(x.key); location.hash = '#/'; })));
      return d;
    });
    const lines = [
      p.timed >= 10 && p.rushed / p.timed >= 0.12 && [`${pct((p.rushed / p.timed) * 100)} of your big mistakes were played almost instantly`, 'You had plenty of time on the clock for each of them. Slowing down on these costs nothing.'],
      p.timed >= 10 && p.scramble / p.timed >= 0.2 && [`${pct((p.scramble / p.timed) * 100)} of your big mistakes came with your clock nearly out`, 'Spend less time early on, or play with an increment.'],
      p.thrown.length > 0 && p.winning >= 3 && [`You were winning ${p.winning} games and did not win ${p.thrown.length} of them`, 'When you are ahead, trade pieces and keep asking what they threaten.', p.thrown.slice(0, 4)],
      p.moments >= 10 && p.gifts / p.moments >= 0.25 && [`${pct((p.gifts / p.moments) * 100)} of your big mistakes came right after one of theirs`, 'When a move surprises you, first ask what it leaves behind.'],
    ].filter(Boolean);
    fill(view, h('div.page', null, h('h1', null, 'Habits'),
      h('p.lede', null, `What your mistakes in ${plural(gs.length, 'game')} have in common, by how much winning chance each habit gives away per game. Recent games count more. Your focus is chosen by what you can fix fastest, so it is not always the longest bar.`),
      h('div.habits', null, h('div.habithead', { 'aria-hidden': 'true' }, h('span', null, 'Habit'), h('span', null, 'Points given away per game'), h('span'), h('span', null, 'Trend')), rows),
      lines.length ? h('section', null, h('h2', null, 'Patterns across your games'), h('div.patterns', null, lines.map(([a, b, l]) => h('div', null, h('strong', null, a), h('p', null, b), l && h('p.fine', null, l.map((g, i) => [i ? ', ' : '', h('a', { href: '#/game/' + encodeURIComponent(g.id) }, `vs ${g.opp}`)])))))) : null,
      accuracyChart(gs)));
  };
  draw(); events.addEventListener('games', draw);
  return { destroy: () => events.removeEventListener('games', draw) };
}

export function openingsView(view) {
  const draw = () => {
    const os = openings(allGames());
    const block = (me, title) => {
      const l = os.filter(o => o.me === me).slice(0, 8);
      if (!l.length) return null;
      return h('section', null, h('h2', null, title), l.map(o => {
        const s = o.slips.slice(0, 3);
        return h('article.opening', null, h('div', null, h('h3', null, o.family), h('p', null, `${plural(o.n, 'game')}, scoring ${pct(o.score)}. After 12 moves you usually stand at ${pct(o.leave)}${o.leave < 45 ? ', which is worse than level' : o.leave > 58 ? ', which is a good start' : ''}.`),
          h('p.fine', null, s.length ? (s[0].n > 1 ? `You have played the same early mistake ${s[0].n} times.` : `${plural(s.length, 'early move')} to fix.`) : 'No big mistakes in the first 12 moves.')),
        s.length ? h('div.examples', null, s.map(x => example(x, x.n > 1 ? `played ${x.n} times` : `move ${Math.floor(x.m.ply / 2) + 1}`))) : null);
      }));
    };
    fill(view, h('div.page', null, h('h1', null, 'Openings'), h('p.lede', null, 'How your openings actually turn out, and which early moves to replace. Click a position to practise it.'),
      os.length ? [block('w', 'With White'), block('b', 'With Black')] : h('p', null, 'Your games are still being read. Openings show up here in a few seconds.')));
  };
  draw();
  let t; const later = () => { clearTimeout(t); t = setTimeout(draw, 1500); };
  events.addEventListener('games', later);
  return { destroy: () => { clearTimeout(t); events.removeEventListener('games', later); } };
}
