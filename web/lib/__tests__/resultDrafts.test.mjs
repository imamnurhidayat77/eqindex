import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessSource, sourceLabel, unpublishedRows, approvedRows } from '../resultDrafts.js';
import { classKey } from '../importReview.js';

const recs = [
  { class_name: 'Open 1.10m', class_date: '2026-11-14', rider_name: 'Ann', horse_name: 'Bolt' },
  { class_name: 'Pony 1.00m', class_date: '2026-11-14', rider_name: 'Kim', horse_name: 'Dot' },
  { class_name: 'Open Horse 1.10m', class_raw: 'Open 1.10m', class_date: '2026-11-14', rider_name: 'Lee', horse_name: 'Max' },
];

test('class key matches the API (original title + date)', () => {
  assert.equal(classKey(recs[2]), 'Open 1.10m|2026-11-14');
});

test('source guess and labels', () => {
  assert.equal(guessSource('equipe'), 'EQUIPE');
  assert.equal(guessSource('evoevents-rule'), 'EVOEVENTS');
  assert.equal(guessSource('ai'), '');
  assert.equal(guessSource('csv-rule', 'main-events-12572-northland.csv'), 'MAIN_EVENTS');
  assert.equal(sourceLabel('MAIN_EVENTS'), 'Main Events');
  assert.equal(sourceLabel('junk'), 'Other');
});

test('published classes leave the table and indexes map back', () => {
  const { rows, at } = unpublishedRows(recs, ['Open 1.10m|2026-11-14']);
  assert.deepEqual(rows.map((r) => r.rider_name), ['Kim']);
  assert.deepEqual(at, [1]);
  assert.equal(unpublishedRows(recs, []).rows.length, 3);
});

test('approved rows keep file order', () => {
  assert.deepEqual(approvedRows(recs, ['Open 1.10m|2026-11-14']).map((r) => r.rider_name), ['Ann', 'Lee']);
});
