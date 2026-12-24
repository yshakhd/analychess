import { GOAL, ROUND, dueCards, habitReport, planRound } from '../coach.js';
import { Chess, after } from '../chess-util.js';
import { HABITS } from '../diagnose.js';
import { btn, fill, h, para, plural, wait } from '../dom.js';
import { runDrill } from '../drill.js';
import { puzzle } from '../fetch-games.js';
import { river } from '../river.js';
import { READY, allGames, commitFocus, counts, events, findItem, focusKey, rating, ready, record, setFocus, state, status } from '../store.js';
import { Study, arrow } from '../study.js';
import { gameRow } from './games.js';

/** Progress through a round: a pawn walking from its home square to promotion. */
function walk() {
  const pawn = h('i.fig.wp'), el = h('div.walk', { role: 'img' }, Array.from({ length: ROUND + 1 }, () => h('span')), pawn);
  return {
    el,
    at(n, marks) {
      el.setAttribute('aria-label', `${n} of ${ROUND} positions done`);
      el.style.setProperty('--at', n);
      [...el.querySelectorAll('span')].forEach((s, i) => { s.className = i < marks.length ? (marks[i] ? 'ok' : 'miss') : ''; });
      if (n === ROUND) setTimeout(() => { pawn.className = 'fig wq crowned'; }, 380);
    },
  };
}

export function train(view, drillId) {
  const study = new Study(), below = h('div.below');
  fill(view, study.root, below);
  const update = () => { if (!study.dead && waiting && ready()) { waiting = false; start(); } else if (waiting) reading(); if (!study.dead) recent(); };
  let waiting = false;
  events.addEventListener('games', update); events.addEventListener('status', update);

  const recent = () => {
    const gs = allGames().filter(g => g.analysis).slice(0, 6);
    if (!gs.length) return fill(below);
    const key = gs.map(g => g.id).join();
    if (below.dataset.key === key) return;
    below.dataset.key = key;
    fill(below, h('div.belowhead', null, h('h2', null, 'Your latest games'), h('a', { href: '#/games' }, 'All games')), h('div.strata', null, gs.map(gameRow)));
  };

  /* while the first games are being read, replay the newest one */
  const said = h('div');
  const reading = () => {
    const { total, left } = counts();
    fill(said, h('p.say', null, 'Reading your games.'), h('p', null, `${total - left} of ${total} done. Your first round is ready after ${Math.min(READY, total)}.`), h('p', null, 'This happens on your own computer, once per game.'),
      allGames().filter(g => g.analysis).slice(0, 5).map(g => h('div.readgame', null, h('small', null, `vs ${g.opp}`), river(g, { compact: true }).el)));
  };
  const replay = async () => {
    const g = allGames()[0];
    if (!g) return;
    study.orient(g.me); fill(study.top, g.opp); fill(study.bottom, 'You');
    while (waiting && !study.dead) {
      const c = new Chess();
      for (const s of g.sans) { const m = c.move(s); study.set({ fen: c.fen(), last: [m.from, m.to] }); await wait(650); if (!waiting || study.dead) return; }
      await wait(1500);
    }
  };

  const start = async () => {
    if (!counts().left) await commitFocus();
    if (study.dead) return;
    if (drillId) return single();
    const key = focusKey();
    if (!key) {
      study.set({ fen: new Chess().fen() });
      fill(study.panel, h('p.say', null, 'No serious mistakes in these games.'), h('p', null, 'Read more games, or add faster time controls, in Settings.'), h('div.actions', null, h('a.button.main', { href: '#/settings' }, 'Open settings')));
      return;
    }
    const hab = habitReport(allGames()).find(x => x.key === key), st = status(), due = dueCards(state.cards).length;
    const ex = allGames().flatMap(g => (g.analysis?.moments || []).filter(m => m.habit === key).map(m => ({ g, m }))).sort((a, b) => b.m.loss - a.m.loss)[0];
    if (ex) {
      study.orient(ex.g.me); fill(study.top, h('span', null, ex.g.opp)); fill(study.bottom, h('span', null, 'You'));
      const f = after(ex.m.fen, ex.m.played);
      study.set({ fen: f, last: [ex.m.played.slice(0, 2), ex.m.played.slice(2, 4)], shapes: ex.m.reply[0] ? [arrow(ex.m.reply[0], 'bad')] : [arrow(ex.m.line[0], 'good')] });
      if (!ex.m.reply[0]) study.set({ fen: ex.m.fen, shapes: [arrow(ex.m.line[0], 'good')] });
    }
    study.root.classList.add('home');
    const w = walk(); w.at(0, []);
    const rank = habitReport(allGames())[0]?.key === key;
    fill(study.panel,
      h('h1', null, hab.name),
      h('p.say', null, `${rank ? 'This is the one to fix first, for how often it happens and how quickly it can improve. ' : 'This is your current focus. '}It shows up in ${hab.inGames} of your ${plural(counts().total - counts().left, 'game')} and gives away about ${Math.round(hab.cost)} points of winning chance per game.`),
      h('div.rule', null, h('strong', null, 'Your thought for this week'), h('p', null, hab.rule)),
      graduation(st, key), w.el,
      h('div.actions', null, btn('Start round', () => round(w), '.main'), h('a.button', { href: '#/habits' }, 'Choose another focus')),
      h('p.fine', null, `Six positions, mostly from your own games${due ? `, including ${plural(due, 'review')} due today` : ''}.`));
  };

  const graduation = (st, key) => {
    if (!st) return null;
    if (st.ready) {
      const next = habitReport(allGames()).find(x => x.key !== key && x.count);
      return h('div.grad', null, h('p', null, st.better ? `This is working. In your ${st.fresh} newest games it cost you ${Math.round(st.now)} points a game, down from ${Math.round(state.profile.focus.baseline)}.` : `Well practised, but it still costs you ${Math.round(st.now)} points a game in new games. Another week on it is worth it.`),
        st.better && next && btn(`Move on to ${next.short}`, async () => { await setFocus(next.key); start(); }));
    }
    return h('p.goal', null, `${Math.min(state.profile.focus.clean, GOAL.clean)} of ${GOAL.clean} clean solves, ${Math.min(st.fresh, GOAL.games)} of ${GOAL.games} new games played. After both, we check whether it worked.`);
  };

  const round = async w => {
    await commitFocus();
    const items = planRound(allGames(), state.cards, focusKey()), marks = [], missed = [], body = h('div.body');
    fill(study.panel, w.el, body);
    study.panel.scrollTop = 0;
    // fetch puzzles while the player works on the first positions
    for (const it of items) if (it.kind === 'puzzle') it.load = puzzle(it.theme, rating(), state.profile.seen || []).catch(() => null);
    for (let i = 0; i < items.length; i++) {
      let it = items[i];
      if (it.kind === 'puzzle') {
        it.puzzle = await it.load;
        if (study.dead) return;
        if (!it.puzzle) { // offline: use another position from the player's games
          const used = new Set(items.map(x => x.id));
          const spare = allGames().flatMap(g => (g.analysis?.moments || []).map(m => ({ kind: 'own', id: `${g.id}#${m.ply}`, g, m, why: 'mixed' }))).find(x => !used.has(x.id));
          if (!spare) { marks.push(true); w.at(marks.length, marks); continue; }
          it = items[i] = spare;
        }
      }
      const { clean } = await runDrill(study, body, it, { nextLabel: i === items.length - 1 ? 'Finish round' : 'Next position' });
      if (study.dead) return;
      await record(it, clean);
      marks.push(clean); if (!clean) missed.push(it);
      w.at(marks.length, marks);
    }
    const n = marks.filter(Boolean).length;
    study.root.classList.add('home');
    fill(body, h('h1', null, n === ROUND ? 'A clean round' : 'Round finished'),
      h('p.say', null, `${n} of ${ROUND} found without help.${missed.some(x => x.kind === 'own') ? ' The ones you missed come back tomorrow, then at longer and longer gaps.' : ''}`),
      h('div.rule', null, h('strong', null, 'Take this into your next game'), h('p', null, HABITS[focusKey()].rule)),
      graduation(status(), focusKey()),
      h('div.actions', null, btn('Another round', () => { start(); }, '.main'), missed.length && btn(`Retry the ${plural(missed.length, 'miss', 'misses')}`, async () => {
        for (const [k, it] of missed.entries()) { await runDrill(study, body, it, { nextLabel: k === missed.length - 1 ? 'Done' : 'Next position' }); if (study.dead) return; }
        start();
      })));
  };

  const single = async () => {
    const it = findItem(drillId);
    if (!it) { drillId = null; return start(); }
    const body = h('div.body'); fill(study.panel, body);
    const { clean } = await runDrill(study, body, it, { nextLabel: 'Done' });
    if (study.dead) return;
    await record(it, clean);
    history.length > 1 ? history.back() : (location.hash = '#/');
  };

  if (ready()) start(); else { waiting = true; fill(study.panel, said); reading(); replay(); }
  recent();
  return { destroy() { study.destroy(); events.removeEventListener('games', update); events.removeEventListener('status', update); } };
}
