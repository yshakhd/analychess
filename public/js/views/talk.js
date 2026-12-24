import { Chess } from '../chess-util.js';
import { btn, fill, h } from '../dom.js';
import { Study } from '../study.js';
import { createTalk, studentRecord } from '../talk.js';
import { focusKey } from '../store.js';
import { HABITS } from '../diagnose.js';

export function talkView(view) {
  const study = new Study('w'), fen = new Chess().fen(), key = focusKey();
  const lesson = `A free conversation. The board has the starting position. You can jump to any of the student's past mistakes below by its label.${key ? ` The app's current training focus for them is "${HABITS[key].name}" (${key}).` : ''}\nTheir record, the same as student_record returns:\n${studentRecord()}`;
  const talk = createTalk(study, {
    fen, lesson, hello: 'What shall we look at? Ask me anything about chess or about your games, and I’ll show you on the board. You can move the pieces too.',
    ideas: ['What should I work on?', 'Show me my worst mistake', 'Teach me a rook endgame I should know', 'What is a pin?'],
  });
  fill(view, study.root);
  fill(study.under, h('div.actions.flipbar', null, btn('Flip the board', () => { study.flip(); })));
  talk.open(study.panel);
  return { destroy() { talk.close(); study.destroy(); } };
}
