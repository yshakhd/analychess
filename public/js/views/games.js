import { expand } from '../chess-util.js';
import { cardId, story } from '../coach.js';
import { HABITS, idea } from '../diagnose.js';
import { RESULT, btn, clock, day, fill, h, para, parts, plural, rich, san } from '../dom.js';
import { explorer, labelMark, runDrill } from '../drill.js';
import { remember, settled } from '../evalbar.js';
import { LABELS, NOTABLE, REVIEW, choices, labelGame, positions, reviewGame, shown, worse } from '../review.js';
import { allGames, events, holdLabels, hurry, record, saveGame, state, sync } from '../store.js';
import { river } from '../river.js';
import { createTalk, gameNotes, mistakeNotes } from '../talk.js';
import { Study, arrow } from '../study.js';

export function gameRow(g) {
  const a = g.analysis, n = a?.moments.length;
  return h('a.game', { href: '#/game/' + encodeURIComponent(g.id) },
    h('div.gameinfo', null, h('strong', null, `${RESULT[g.result]} vs ${g.opp}`), h('small', null, `${g.opening.family}, ${day(g.date)}`)),
    river(g, { compact: true }).el,
    h('div.gamenum', null, a ? [h('span', null, n ? plural(n, 'key moment') : 'No big mistakes'), h('small', null, `${a.accuracy}% accuracy`)] : h('small', null, 'Waiting')));
}

export function games(view) {
  let filter = 'all';
  const list = h('div.strata');
  const chips = [['all', 'All'], ['loss', 'Losses'], ['win', 'Wins'], ['draw', 'Draws']].map(([k, l]) => btn(l, () => { filter = k; draw(); }, '.tab', { 'data-k': k }));
  const check = btn('Check for new games', async () => { check.disabled = true; const { added, problems } = await sync(); check.disabled = false; fill(msg, problems.length ? problems.map(p => p.message).join(' ') : added ? `${plural(added, 'new game')} added.` : 'No new games since last time.'); });
  const msg = h('p.formmsg', { role: 'status' });
  const draw = () => {
    chips.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.k === filter)));
    const gs = allGames().filter(g => filter === 'all' || g.result === filter);
    fill(list, gs.length ? gs.map(gameRow) : h('p', null, 'No games here yet.'));
  };
  fill(view, h('div.page', null, h('div.pagehead', null, h('h1', null, 'Games'), check), h('p.lede', null, 'The pale part is your share of the winning chances as the game went on. Red dots are the moves worth another look.'), msg, h('div.tabs', null, chips), list));
  draw();
  events.addEventListener('games', draw);
  return { destroy: () => events.removeEventListener('games', draw) };
}

const mark = l => (l >= 30 ? '??' : l >= 15 ? '?' : l >= 8 ? '?!' : '');

export function review(view, id) {
  const g = state.games.get(id);
  if (!g) { fill(view, h('div.page', null, h('h1', null, 'Game not found'), h('p', null, 'It may have been removed when you changed accounts.'), h('a.button', { href: '#/games' }, 'All games'))); return; }
  const study = new Study(g.me), pos = positions(g), foe = g.me === 'w' ? 'b' : 'w', n = g.sans.length;
  let ply = 0, rv, drilling = false, exploring = false, labels = null, job = null, tab = 'game';
  const story_ = h('div.story'), table = h('div.tally'), wait_ = h('p.reading', { role: 'status' }), verdict = h('div.judged'), options = h('div.options'), next = h('div.options.next'), slot = h('div.slot'), moves = h('div.moves', { 'aria-label': 'Moves' }), lesson = h('div.body'), main = h('div.reviewmain');
  const tabs = [['game', 'Summary'], ['moves', 'Move by move']].map(([k, l]) => btn(l, () => show(k), '.tab', { 'data-k': k }));
  const summary = h('div.reviewpart', null, story_), analysis = h('div.reviewpart.analysis', null, verdict, options, next);
  // a phone has room for one of these at a time
  const views = [['game', 'Summary'], ['move', 'Move'], ['options', 'Options'], ['next', 'Next'], ['list', 'All moves']].map(([k, l]) => btn(l, () => { if (k !== 'game') { main.dataset.part = k; list(); } show(k === 'game' ? k : 'moves'); }, '.tab', { 'data-k': k }));
  main.dataset.part = 'move';
  const list = () => { const on = cells[ply - 1]; moves.scrollTop = on ? on.offsetTop - moves.clientHeight / 2 : 0; };
  const show = k => { tab = k; tabs.forEach(t => t.setAttribute('aria-pressed', String(t.dataset.k === k))); summary.hidden = k !== 'game'; analysis.hidden = k !== 'moves'; main.dataset.tab = k; study.root.classList.toggle('home', k === 'game' && !drilling); views.forEach(t => t.setAttribute('aria-pressed', String(t.dataset.k === (k === 'game' ? k : main.dataset.part)))); if (k === 'moves') list(); };

  const cells = g.sans.map((s, i) => h('button.mv', { type: 'button', onclick: () => go(i + 1) }));
  const paint = () => g.sans.forEach((s, i) => {
    const l = labels?.[i].label, k = !labels && mark(g.analysis?.loss[i] || 0);
    fill(cells[i], san(s), l && (NOTABLE.has(l) || l === 'book') && labelMark(l), k && h('b', null, k)); cells[i].classList.toggle('slip', !!k && (i % 2 === 0) === (g.me === 'w'));
  });
  for (let i = 0; i < cells.length; i += 2) moves.append(h('span.no', null, `${i / 2 + 1}`), cells[i], cells[i + 1] || h('span'));

  const strips = p => {
    const last = col => { for (let i = p - 1; i >= 0; i--) if ((i % 2 === 0) === (col === 'w')) return g.clocks?.[i]; return g.initial; };
    const strip = (name, rating, col) => [h('span', null, name), h('small', null, rating || ''), g.clocks?.length ? h('time', null, clock(last(col) || 0)) : null];
    fill(study.top, strip(g.opp, g.oppRating, foe)); fill(study.bottom, strip('You', g.myRating, g.me));
  };
  const exp = explorer(study, slot, { onexit: () => { exploring = false; fill(slot); go(ply); }, exitLabel: 'Back to the game' });
  const explore = (fen, last, uci) => { exploring = true; show('moves'); analysis.hidden = true; exp.start(fen, last, uci); };

  /* one engine line: its score, how it compares, and moves that can be clicked through on the board */
  const line = (fen, last, l, note) => {
    const steps = expand(fen, l.pv, 8), t = shown(l, fen);
    const chips = steps.map((s, i) => h('button.lm', { type: 'button', onclick: () => {
      if (drilling) return;
      study.token++; at(i);
    } }, san(s.san)));
    const at = i => {
      const s = steps[i];
      study.set({ fen: s.fen, last: [s.from, s.to], move: 'both', onmove: u => explore(s.fen, [s.from, s.to], u) });
      main.querySelectorAll('.lm.on').forEach(x => x.classList.remove('on')); chips[i].classList.add('on');
    };
    const run = async () => {
      if (drilling) return;
      if (await study.line(fen, l.pv.slice(0, 8), { last, onstep: i => { main.querySelectorAll('.lm.on').forEach(x => x.classList.remove('on')); chips[i]?.classList.add('on'); } })) at(steps.length - 1);
    };
    return h('div.pv' + (l.played ? '.played' : ''), null, h('button.score' + (t[0] === '−' ? '.black' : ''), { type: 'button', title: 'Play this line on the board', onclick: run }, t.replace(/^([+−])#/, '$1#')),
      h('div.pvmoves', null, chips), h('small', null, note));
  };

  const analyse = () => {
    const i = ply - 1, m = g.analysis?.moments.find(x => x.ply === i);
    fill(verdict); fill(options); fill(next);
    if (!labels) { if (m) fill(verdict, para(m.why)); return; }
    if (!ply) fill(verdict, h('p.phone', null, 'The starting position. Step forward to see each move judged.'));
    const { lines } = g.review, now = pos[ply];
    if (ply) {
      const j = labels[i], l = LABELS[j.label], before = pos[i], mine = before.fen.split(' ')[1] === g.me;
      const was = lines[i][0] ? shown(lines[i][0], before.fen) : '0.0', is = lines[ply][0] ? shown(lines[ply][0], now.fen) : settled(now.fen)?.text || '0.0';
      const best = j.best && j.best !== now.uci && !['book', 'brilliant'].includes(j.label) ? expand(before.fen, [j.best])[0]?.san : null;
      const why = m ? m.why : mine && !best && ['best', 'great', 'brilliant'].includes(j.label) ? idea(before.fen, now.uci) : '';
      fill(verdict, h('div.judge', { style: `--c:${l.color}` }, labelMark(j.label), h('strong', null, san(now.san), ` ${l.says}`), h('span.shift', { title: 'Evaluation before and after the move. Plus is good for White.' }, was, ' to ', h('b', null, is))),
        j.label === 'miss' && h('p', null, `${mine ? 'You' : 'They'} had a chance to punish the last move here and let it go.`),
        why && para(/[.!?]$/.test(why) ? why : why + '.'), best && j.loss >= 2 && h('p', null, 'Best was ', san(best), '. ', mine && !m && idea(before.fen, j.best) ? idea(before.fen, j.best) + '.' : ''),
        m && btn('Work on this one', () => walkThrough([m])));
      const all = choices(lines[i], lines[ply], now.uci, before.fen);
      if (all.length) fill(options, h('h3', null, mine ? 'Your options here' : 'Their options here'), all.map((c, k) => line(before.fen, before.last, c, [c.played && 'Played', k === 0 ? 'best' : c.worse || 'about as good'].filter(Boolean).join(', ').replace(/^./, x => x.toUpperCase()))));
    }
    if (lines[ply].length) fill(next, h('h3', null, ply ? 'What comes next' : 'First moves'), ...lines[ply].map((x, k) => line(now.fen, now.last, x, k ? worse(x, lines[ply][0]).replace(/^./, c => c.toUpperCase()) || 'About as good' : 'Best')));
    if (!options.firstChild) fill(options, h('p.phone', null, ply ? 'No other moves to compare here.' : 'Step forward to compare a move with its alternatives.'));
    if (!next.firstChild) fill(next, h('p.phone', null, 'The game ends here.'));
  };

  const go = p => {
    if (drilling) return;
    ply = Math.max(0, Math.min(n, p));
    if (exploring) { exploring = false; fill(slot); }
    show(ply || tab === 'moves' ? 'moves' : 'game');
    const at = pos[ply], j = labels?.[ply - 1], m = g.analysis?.moments.find(x => x.ply === ply - 1);
    const better = j && j.loss >= 5 && j.best !== at.uci && j.label !== 'book';
    study.set({ fen: at.fen, last: at.last, move: 'both', shapes: better ? [arrow(j.best, 'good')] : !labels && m?.reply[0] ? [arrow(m.reply[0], 'bad')] : [], onmove: u => explore(at.fen, at.last, u) });
    if (j) study.badge(at.last[1], LABELS[j.label]);
    cells.forEach((x, i) => x.classList.toggle('on', i === ply - 1));
    list();
    rv?.set(ply); strips(ply); analyse();
  };

  const walkThrough = async list => {
    drilling = true; exploring = false; fill(slot);
    fill(study.panel, lesson); rv?.el.classList.add('locked');
    for (const [i, m] of list.entries()) {
      rv?.set(m.ply);
      const item = { kind: 'own', id: cardId(g, m), g, m, why: 'game' };
      const { clean } = await runDrill(study, lesson, item, { nextLabel: i === list.length - 1 ? 'Back to the game' : 'Next moment' });
      if (study.dead) return;
      await record(item, clean);
      ply = m.ply + 1;
    }
    drilling = false; rv?.el.classList.remove('locked');
    study.explore = null; layout(); go(ply);
  };

  let coach;
  const chat = () => {
    drilling = true; exploring = false; fill(slot); rv?.el.classList.add('locked'); study.root.classList.remove('home');
    const near = () => g.analysis?.moments.find(m => m.ply === ply - 1 || m.ply === ply);
    coach ??= createTalk(study, {
      fen: pos[ply].fen, last: pos[ply].last, lesson: gameNotes(g), sans: g.sans, exitLabel: 'Back to the game',
      status: () => `The student opened the chat while looking at the game after ${ply ? `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'}${g.sans[ply - 1]}` : 'no moves'}.${labels && ply ? ` The app labels that move "${LABELS[labels[ply - 1].label].name}".` : ''}${near() ? `\n${mistakeNotes(g, near())}` : ''}`,
      ideas: ['Where did this game turn?', 'What was my plan supposed to be here?', 'What would you play in this position?'],
      onexit: () => { drilling = false; rv?.el.classList.remove('locked'); layout(); go(ply); },
    });
    coach.open(study.panel, { fen: pos[ply].fen, last: pos[ply].last });
  };

  /* how many of each label, for both players; clicking a number steps through them */
  const tally = () => {
    const a = g.analysis, side = i => (i % 2 === 0 ? 'w' : 'b');
    const cell = (k, col) => {
      const at = labels.flatMap((l, i) => (l.label === k && side(i) === col ? [i + 1] : []));
      return at.length ? btn(String(at.length), () => go(at.find(p => p > ply) || at[0]), '.count', { 'aria-label': `${at.length} ${LABELS[k].name}, ${col === g.me ? 'you' : g.opp}. Go to the next one` }) : h('span.none', null, '0');
    };
    const head = (cls, them) => h('div.tallyrow.tallyhead' + cls, null, h('span'), h('strong', null, 'You'), h('span'), h('strong', null, them));
    fill(table, head('.wide', g.opp), head('.phone', 'Them'), head('.phone', 'Them'),
      h('div.tallyrow', null, h('span', null, 'Accuracy'), h('b', null, `${a.accuracy}%`), h('span'), h('b', null, `${a.oppAccuracy}%`)),
      Object.entries(LABELS).filter(([k]) => k !== 'forced' || labels.some(l => l.label === k)).map(([k, l]) => h('div.tallyrow', null, h('span', null, l.name), cell(k, g.me), labelMark(k), cell(k, foe))));
  };

  const label = async () => {
    if (labels || job || !g.analysis) return;
    let resume;
    try {
      if (g.review?.v !== REVIEW) {
        fill(wait_, 'Labelling every move…');
        resume = holdLabels();
        job = reviewGame(g, p => fill(wait_, h('progress', { max: 1, value: p, 'aria-label': 'Moves labelled' }), ` Labelling every move, ${Math.round(p * 100)}%`));
        const r = await job.result;
        job = null;
        if (!r) return;
        g.review = r;
        if (state.games.get(g.id) === g) saveGame(g).catch(e => console.error(e));
      }
      labels = labelGame(g, pos);
    } catch (e) { job = null; console.error(e); fill(wait_, 'The moves could not be labelled. Reload the page to try again.'); return; } finally { resume?.(); }
    fill(wait_);
    g.review.lines.forEach((l, i) => l[0] && remember(pos[i].fen, l[0]));
    rv = null;
    if (drilling) return; // shown when the exercise or chat closes
    layout();
    if (!exploring) { const t = tab; go(ply); show(t); }
  };

  const layout = () => {
    const a = g.analysis;
    if (a) {
      fill(story_, h('p.say', null, story(g)),
        parts(a.moments.length && ['Key moments', h('div.actions', null, btn(a.moments.length === 1 ? 'Work through the key moment' : `Work through ${a.moments.length} key moments`, () => walkThrough(a.moments), '.main')),
          h('ul.moments', null, a.moments.map(m => h('li', null, h('button', { type: 'button', onclick: () => go(m.ply + 1) }, h('span', null, `${Math.floor(m.ply / 2) + 1}${m.ply % 2 ? '…' : '.'} `, san(m.san)), h('span', null, HABITS[m.habit].name), h('span.drop', null, `${Math.round(m.before)}% to ${Math.round(m.after)}%`)))))], ['Move labels', table]));
      if (!rv) { rv = river(g, { onseek: go, labels: labels?.map(l => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(l.label) && LABELS[l.label].color) }); fill(study.under, rv.el); rv.set(ply); }
      if (labels) tally();
    } else fill(story_, h('p.say', null, 'Reading this game now. It takes a few seconds.'));
    paint();
    fill(main, h('h1', null, `${RESULT[g.result]} vs ${g.opp}`),
      h('p.from', null, `${g.opening.name}, ${day(g.date)}. `, h('a', { href: g.url, target: '_blank', rel: 'noopener' }, `Open on ${g.source}`)),
      h('div.tabs.widetabs', null, tabs), h('div.tabs.phonetabs', null, views), h('div.actions.nav', null, [['Start', '«', () => go(0)], ['Back', '‹', () => go(ply - 1)], ['Forward', '›', () => go(ply + 1)], ['End', '»', () => go(n)], ['Flip', '⇅', () => study.flip()]].map(([l, i, f]) => btn(l, f, '.icon', { 'data-i': i })), btn([h('span.wide', null, 'Ask the '), h('span', null, 'coach')], chat, '.main.ask'), btn([h('span.wide', null, 'Ask the '), h('span', null, 'engine')], () => explore(pos[ply].fen, pos[ply].last))), wait_, summary, analysis, slot,
      moves);
    fill(study.panel, main);
  };
  const key = e => {
    if (e.target.closest('input,select,textarea') || drilling || e.metaKey || e.ctrlKey || e.altKey) return;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -999, ArrowDown: 999 }[e.key];
    if (d) { e.preventDefault(); go(ply + d); }
  };
  const update = () => { if (g.analysis && !rv && !drilling && !labels) { layout(); go(ply); } label(); };
  addEventListener('keydown', key); events.addEventListener('games', update);
  fill(view, study.root);
  show('game'); layout(); go(0); label();
  if (!g.analysis) hurry(id);
  return { destroy() { job?.stop(); coach?.close(); study.destroy(); removeEventListener('keydown', key); events.removeEventListener('games', update); } };
}
