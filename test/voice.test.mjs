import test from 'node:test';
import assert from 'node:assert/strict';
import { heard } from '../voice.mjs';
import { wav } from '../public/js/voice.js';
import { describe, settled } from '../public/js/evalbar.js';

test('only the spoken words are kept from the transcript', () => {
  assert.equal(heard('Loading audio file: "a.wav"\nProcessing 27121 samples (1.70s)...\n\nWhy was my last move bad?\nShow me.\n'), 'Why was my last move bad? Show me.');
  assert.equal(heard('Processing 100 samples (0.1s)...\n\n[BLANK_AUDIO]\n'), '');
});
test('recordings are 16 kHz mono WAV', () => {
  const b = Buffer.from(wav(new Float32Array([0, 1, -1, 2])));
  assert.equal(b.length, 52); assert.equal(b.toString('latin1', 0, 4), 'RIFF'); assert.equal(b.readUInt32LE(24), 16000);
  assert.deepEqual([b.readInt16LE(46), b.readInt16LE(48), b.readInt16LE(50)], [32767, -32767, 32767]);
});
test('the bar reads scores from White’s side whoever is to move', () => {
  assert.deepEqual([describe({ cp: 130 }, 'w').text, describe({ cp: 130 }, 'w').words], ['1.3', 'White is ahead by 1.3']);
  const b = describe({ cp: 130 }, 'b'); assert.ok(b.white < 50); assert.equal(b.words, 'Black is ahead by 1.3');
  assert.deepEqual([describe({ mate: -3 }, 'b').white, describe({ mate: -3 }, 'b').words], [100, 'White mates in 3']);
  assert.equal(describe({ cp: -3 }, 'w').words, 'Level');
});
test('finished games need no engine', () => {
  assert.equal(settled('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3').white, 0);
  assert.equal(settled('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').text, '0.0');
  assert.equal(settled('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), null);
});
