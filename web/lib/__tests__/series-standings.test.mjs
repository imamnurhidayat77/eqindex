import test from 'node:test';
import assert from 'node:assert/strict';
import { groupByHorse, groupByRider, HORSE_RANKED_SERIES } from '../series-standings.mjs';

const combos = [
  { rider: 'Ann', rider_id: 'r1', horse: 'Torben', horse_id: 'h1', total: 6 },
  { rider: 'Ben', rider_id: 'r2', horse: 'Torben', horse_id: 'h1', total: 8 },
  { rider: 'Ann', rider_id: 'r1', horse: 'Carla', horse_id: 'h2', total: 12 },
];

test('young horse series rank the horse across all its riders', () => {
  const t = groupByHorse(combos);
  assert.deepEqual(t.map((g) => [g.horse, g.total]), [['Torben', 14], ['Carla', 12]]);
  assert.deepEqual(t[0].riders.map((r) => r.rider), ['Ben', 'Ann']);
  assert.ok(HORSE_RANKED_SERIES.has('five-yo-series'));
});

test('other series still rank the rider across all their horses', () => {
  const t = groupByRider(combos);
  assert.deepEqual(t.map((g) => [g.rider, g.total]), [['Ann', 18], ['Ben', 8]]);
});
