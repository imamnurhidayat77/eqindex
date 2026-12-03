import test from 'node:test';
import assert from 'node:assert/strict';
import { unrankedMatches } from '../unranked-matches.mjs';

test('keeps only search hits that are not on the ranking board', () => {
  const hits = [{ id: 'a', name: 'Indiana Malone GNZ' }, { id: 'b', name: 'Indiana Xtreme' }];
  const board = [{ horse_id: 'b', horse: 'Indiana Xtreme' }];
  assert.deepEqual(unrankedMatches(hits, board, 'horse_id').map((h) => h.id), ['a']);
});

test('copes with missing lists', () => {
  assert.deepEqual(unrankedMatches(undefined, undefined, 'rider_id'), []);
});
