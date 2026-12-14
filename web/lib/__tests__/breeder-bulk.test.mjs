import test from 'node:test';
import assert from 'node:assert/strict';
import { bulkBreederChanges } from '../breeder-bulk.mjs';

test('bulkBreederChanges: typed pick wins, then suggestion, rows with neither are left out', () => {
  const horses = [
    { id: 'a', name: 'Kiwi Nickel', suggestion: { breeder: 'Fernhill Stud', source: 'name' } },
    { id: 'b', name: 'Scotch Xtreme', suggestion: { breeder: 'Xtreme', source: 'ai' } },
    { id: 'c', name: 'Wannabe A Bug' },
    { id: 'd', name: 'Blank Pick', suggestion: { breeder: 'Golden Grove Stud', source: 'ai' } },
  ];
  const out = bulkBreederChanges(horses, { b: ' Xtreme Sport Horses ', d: '   ' });
  assert.deepEqual(out.map((c) => [c.id, c.new_breeder, c.source]), [
    ['a', 'Fernhill Stud', 'name'],
    ['b', 'Xtreme Sport Horses', 'picked'],
    ['d', 'Golden Grove Stud', 'ai'],
  ]);
  assert.equal(out[0].old_breeder, '');
  assert.deepEqual(bulkBreederChanges([]), []);
});
