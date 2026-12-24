// node tools/make-book.mjs DIR, where DIR holds a.tsv to e.tsv from github.com/lichess-org/chess-openings (CC0)
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
import { print } from '../public/js/book.js';
const seen = new Set();
for (const f of 'abcde') for (const row of readFileSync(`${process.argv[2]}/${f}.tsv`, 'utf8').trim().split('\n').slice(1)) {
  const c = new Chess();
  for (const t of row.split('\t')[2].trim().split(/\s+/)) if (!/^\d+\.+$/.test(t)) { c.move(t); seen.add(print(c.fen())); }
}
writeFileSync(new URL('../public/vendor/openings.js', import.meta.url), `// Opening positions from github.com/lichess-org/chess-openings (CC0), made by tools/make-book.mjs\nexport const BOOK = '${[...seen].join(' ')}';\n`);
console.log(seen.size, 'positions');
