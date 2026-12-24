// Which positions are known opening theory, from Lichess's openings list (tools/make-book.mjs).
import { BOOK } from '../vendor/openings.js';
/** A short fingerprint of a position: pieces, side to move and castling rights. */
export function print(fen) {
  let h = 0x811c9dc5;
  for (const ch of fen.split(' ').slice(0, 3).join(' ')) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36);
}
let set;
export const inBook = fen => (set ??= new Set(BOOK.split(' '))).has(print(fen));
