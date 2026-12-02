import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankOptions, highlightParts, isNewValue } from '../combobox.mjs';

const opts = ['Fernhill Stud', 'New Zealand Performance Horses', 'Goldengrove Stud', 'Ewen Mackintosh', 'Kabo Stud']
  .map((label) => ({ value: label, label }));

test('rankOptions: prefix first, then word start, then anywhere; all words must match', () => {
  assert.deepEqual(rankOptions(opts, 'stud').map((o) => o.label), ['Fernhill Stud', 'Goldengrove Stud', 'Kabo Stud']);
  assert.deepEqual(rankOptions(opts, 'new z').map((o) => o.label), ['New Zealand Performance Horses']);
  assert.deepEqual(rankOptions(opts, 'ZEALAND horses').map((o) => o.label), ['New Zealand Performance Horses']);
  assert.deepEqual(rankOptions(opts, 'old').map((o) => o.label), ['Goldengrove Stud']);
  assert.equal(rankOptions(opts, '').length, 5);
  assert.equal(rankOptions(opts, '', 2).length, 2);
  assert.deepEqual(rankOptions(opts, 'zzz'), []);
});

test('highlightParts marks every matched word, keeps original case', () => {
  assert.deepEqual(highlightParts('New Zealand Performance Horses', 'new horses'), [
    { text: 'New', hit: true }, { text: ' Zealand Performance ', hit: false }, { text: 'Horses', hit: true },
  ]);
  assert.deepEqual(highlightParts('Kabo Stud', ''), [{ text: 'Kabo Stud', hit: false }]);
});

test('isNewValue ignores case and spacing', () => {
  assert.equal(isNewValue(opts, ' kabo   stud '), false);
  assert.equal(isNewValue(opts, 'Kabo Stud NZ'), true);
  assert.equal(isNewValue(opts, '  '), false);
});
