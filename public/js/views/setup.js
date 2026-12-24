import { btn, fill, h } from '../dom.js';
import { mini } from '../study.js';
import { link } from '../shared.js';
import { backup, dropSource, erase, events, restore, saveProfile, sharing, state, sync } from '../store.js';

export function setup(view) {
  const p = state.profile, first = !p;
  const field = (id, label, value) => h('label.field', { for: id }, label, h('input', { id, name: id, value: value || '', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'username' }));
  const speed = (v, label) => h('label.check', null, h('input', { type: 'checkbox', name: 'speeds', value: v, checked: (p?.speeds || ['rapid', 'blitz']).includes(v) }), label);
  const msg = h('p.formmsg', { role: 'alert' });
  const go = h('button.main', { type: 'submit' }, first ? 'Get my games' : 'Save');
  const form = h('form.setup', {
    onsubmit: async e => {
      e.preventDefault();
      const d = new FormData(form), next = { chesscom: d.get('chesscom').trim(), lichess: d.get('lichess').trim(), max: +d.get('max'), speeds: d.getAll('speeds'), edited: Date.now() };
      if (!next.chesscom && !next.lichess) return fill(msg, 'Enter a username for at least one site.');
      if (!next.speeds.length) return fill(msg, 'Pick at least one time control.');
      go.disabled = true; fill(msg, 'Getting your games…');
      const old = state.profile;
      if (old) {
        if (old.chesscom.toLowerCase() !== next.chesscom.toLowerCase()) await dropSource('Chess.com');
        if (old.lichess.toLowerCase() !== next.lichess.toLowerCase()) await dropSource('Lichess');
        if (old.chesscom !== next.chesscom || old.lichess !== next.lichess) { next.focus = undefined; next.reset = Date.now(); }
      }
      state.profile = { ...(old || {}), ...next, synced: 0 };
      const { problems } = await sync();
      go.disabled = false;
      if (problems.length && (first ? !state.games.size : true)) { if (first) state.profile = null; else await saveProfile(); return fill(msg, problems.map(x => x.message).join(' ')); }
      if (!state.games.size) { if (first) state.profile = null; return fill(msg, 'No games of 6 moves or more at those time controls. Try ticking more of them.'); }
      if (location.hash && location.hash !== '#/') location.hash = '#/'; else dispatchEvent(new Event('route'));
    },
  },
    h('div.pair', null, field('chesscom', 'Chess.com username', p?.chesscom), field('lichess', 'Lichess username', p?.lichess)),
    h('fieldset', null, h('legend', null, 'Time controls to learn from'), speed('rapid', 'Rapid'), speed('blitz', 'Blitz'), speed('bullet', 'Bullet'), speed('daily', 'Daily')),
    h('label.field', { for: 'max' }, 'Games to read from each site', h('select', { id: 'max', name: 'max' }, [20, 40, 80, 150].map(n => h('option', { value: String(n), selected: n === (p?.max || 40) }, `Latest ${n}`)))),
    h('div.actions', null, go), msg);

  if (first) {
    fill(view, h('div.welcome', null,
      h('div.pitch', null, h('h1', null, 'Your lost games know what you should practise.'),
        h('p.lede', null, 'Postmortem reads your recent games, finds the habit that costs you most, and works on it with you in rounds of six positions.'), form,
        h('p.fine', null, 'It only needs your usernames, because games on both sites are public. ' + (sharing ? 'Your games and progress are shared with your other devices through this app’s server.' : 'Your games and progress stay in this browser.'))),
      // Reti's endgame study: the king chases two things at once
      h('figure', null, mini('7K/8/k1P5/7p/8/8/8/8 w - - 0 1', 'w', [{ orig: 'h8', dest: 'g7', brush: 'good' }, { orig: 'g7', dest: 'f6', brush: 'good' }, { orig: 'f6', dest: 'e7', brush: 'hint' }, { orig: 'f6', dest: 'g5', brush: 'hint' }]),
        h('figcaption', null, 'Richard Réti, 1921. White looks lost and draws by walking the king toward both pawns at once.'))));
    return;
  }
  const file = h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async () => {
    try { await restore(await file.files[0].text()); location.hash = '#/'; } catch (e) { fill(note, e.message); }
  } });
  const note = h('p.formmsg', { role: 'alert' });
  const wipe = btn('Erase everything', async () => {
    if (wipe.dataset.sure) { try { await erase(); } catch (e) { return fill(note, e.message); } location.hash = '#/'; dispatchEvent(new Event('route')); return; }
    wipe.dataset.sure = 1; wipe.textContent = sharing ? 'Erase games and progress on every device?' : 'Erase all games and progress?';
  });
  const where = h('p.from', { role: 'status' });
  const tell = () => fill(where, link.ok === false ? 'The shared copy can’t be reached right now. Changes are kept here and sent when it is back.' : link.at ? `Up to date as of ${new Date(link.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.` : 'Checking…');
  tell(); events.addEventListener('link', tell);
  fill(view, h('div.page.narrow', null, h('h1', null, 'Settings'), form,
    h('h2', null, 'Your data'), sharing ? [h('p', null, 'Games and progress are shared by every device that opens this app. Restoring a backup adds to what is there.'), where] : h('p', null, 'Games and progress live in this browser only. Save a backup to move them to another one.'),
    h('div.actions', null, btn('Save a backup', () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([backup()], { type: 'application/json' })), download: 'postmortem-backup.json' });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }), btn('Restore a backup', () => file.click()), wipe, file), note));
  return { destroy: () => events.removeEventListener('link', tell) };
}
