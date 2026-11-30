import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyTotals } from '../admin-stats.js';

const day = (i) => `2026-11-${String(i).padStart(2, '0')}`;

test('weeklyTotals: newest week is whole, totals are kept', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ day: day(i + 1), rounds: 1, imported: i === 9 ? 5 : 0 }));
  const w = weeklyTotals(rows);
  assert.deepEqual(w, [
    { day: '2026-11-01', rounds: 3, imported: 0 },
    { day: '2026-11-04', rounds: 7, imported: 5 },
  ]);
});

test('weeklyTotals: empty and junk values', () => {
  assert.deepEqual(weeklyTotals([]), []);
  assert.deepEqual(weeklyTotals([{ day: day(1), rounds: null, imported: '2' }]), [{ day: day(1), rounds: 0, imported: 2 }]);
});
