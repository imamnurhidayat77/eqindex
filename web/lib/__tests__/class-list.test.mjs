import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sortClasses, filterClasses, tiedPlaces, winnersOf, clearSummary, classMeta, filterOptions,
} from '../class-list.mjs';

const r = (id, rider, horse, place, clear = false) => ({ id, rider, horse, finish_place: place, clear_round: clear, status: 'finished' });
const groups = [
  { class_id: 'a', class_number: 23, name: 'Six Year Old', height_cm: 120, format: 'Jump-off', series_key: 'six-yo-series', rounds: [r(1, 'Jane Roe', 'Blue Moon', 1, true)] },
  { class_id: 'b', class_number: '3', name: 'Open 1.30', height_cm: 130, format: null, class_type: 'Standard', rounds: [r(2, 'Sam Lee', 'Red Fox', 2)] },
  { class_id: 'c', class_number: null, name: 'Pony Club', height_cm: 80, format: 'Two-phase', rounds: [] },
  { class_id: 'd', class_number: '10A', name: 'Amateur', height_cm: 110, format: 'Two-phase', class_type: 'Amateur', rounds: [] },
  { class_id: 'e', class_number: 10, name: 'Speed', height_cm: 110, format: 'Two-phase', rounds: [] },
];

test('sortClasses: by class number, numberless last in original order', () => {
  assert.deepEqual(sortClasses(groups).map((g) => g.class_id), ['b', 'e', 'd', 'a', 'c']);
});

test('filterClasses: search hits class name, rider and horse; filters combine', () => {
  assert.deepEqual(filterClasses(groups, { q: 'red fox' }).map((g) => g.class_id), ['b']);
  assert.deepEqual(filterClasses(groups, { q: 'JANE' }).map((g) => g.class_id), ['a']);
  assert.deepEqual(filterClasses(groups, { q: 'pony' }).map((g) => g.class_id), ['c']);
  assert.deepEqual(filterClasses(groups, { height: '110', format: 'Two-phase' }).map((g) => g.class_id), ['d', 'e']);
  assert.deepEqual(filterClasses(groups, { category: '6YO' }).map((g) => g.class_id), ['a']);
  assert.deepEqual(filterClasses(groups, { category: 'Amateur' }).map((g) => g.class_id), ['d']);
});

test('tiedPlaces + winnersOf: shared placings are flagged', () => {
  const rs = [r(1, 'A', 'x', 1), r(2, 'B', 'y', 2), r(3, 'C', 'z', 2), r(4, 'D', 'w', null), r(5, 'E', 'v', null)];
  assert.deepEqual([...tiedPlaces(rs)], [2]);
  assert.equal(winnersOf([r(1, 'A', 'x', 1), r(2, 'B', 'y', 1)]).length, 2);
});

test('clearSummary, classMeta, filterOptions', () => {
  assert.equal(clearSummary([r(1, 'A', 'x', 1, true), r(2, 'B', 'y', 2)]), '1/2 clear');
  assert.equal(classMeta(groups[0]), '1.20m · Jump-off · 6YO');
  assert.equal(classMeta(groups[1]), '1.30m');
  const o = filterOptions(groups);
  assert.deepEqual(o.heights, [80, 110, 120, 130]);
  assert.deepEqual(o.categories, ['6YO', 'Amateur']);
});
