import { fill, h, plural } from './dom.js';
import { counts, events, labelsLeft, load, state, sync, work } from './store.js';
import { setup } from './views/setup.js';
import { train } from './views/train.js';
import { games, review } from './views/games.js';
import { habits, openingsView } from './views/insights.js';
import { talkView } from './views/talk.js';

const view = document.getElementById('view'), statusEl = document.getElementById('status');
let current;

const routes = [
  [/^#\/games$/, games], [/^#\/game\/(.+)$/, review], [/^#\/habits$/, habits], [/^#\/openings$/, openingsView], [/^#\/talk$/, talkView],
  [/^#\/settings$/, setup], [/^#\/drill\/(.+)$/, train], [/^#?\/?$/, train],
];

function route() {
  current?.destroy?.();
  current = null;
  document.body.classList.toggle('fresh', !state.profile);
  const hash = location.hash;
  for (const a of document.querySelectorAll('.top a')) {
    const on = a.getAttribute('href') === (hash || '#/');
    on && !a.classList.contains('brand') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  }
  const [re, fn] = state.profile ? routes.find(([r, f]) => r.test(hash) && !(f === talkView && document.body.dataset.coach === 'off')) || routes.at(-1) : [/$/, setup];
  view.replaceChildren(); scrollTo(0, 0);
  current = fn(view, ...(hash.match(re)?.slice(1).map(decodeURIComponent) || []));
}

function status() {
  const { total, left } = counts();
  if (state.busy) fill(statusEl, state.busy + '…');
  else if (state.working && left) fill(statusEl, h('progress', { max: total, value: total - left, 'aria-label': 'Games analysed' }), ` Reading your games, ${plural(left, 'one', 'more')} to go`.replace('1 one', 'one'));
  else if (state.labelling && labelsLeft()) fill(statusEl, `Labelling moves, ${plural(labelsLeft(), 'game')} to go`);
  else if (state.error) fill(statusEl, h('span.problem', null, state.error));
  else fill(statusEl);
}

events.addEventListener('status', status);
addEventListener('hashchange', route);
addEventListener('route', route);
addEventListener('unhandledrejection', e => { console.error(e.reason); });

try {
  await load();
  route(); status(); work();
  if (state.profile && Date.now() - (state.profile.synced || 0) > 10 * 60e3) sync();
} catch (e) {
  console.error(e);
  fill(view, h('div.page', null, h('h1', null, 'Postmortem could not open its storage'), h('p', null, 'It keeps your games in this browser. Private windows often block that. Open it in a normal window and reload.')));
}
