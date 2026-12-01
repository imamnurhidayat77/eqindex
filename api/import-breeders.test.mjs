import test from 'node:test';
import assert from 'node:assert/strict';
import { planImport } from './scripts/import-breeders.mjs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const horses = new Map([
  [A, { id: A, name: 'Alpha', breeder: null }],
  [B, { id: B, name: 'Bravo', breeder: 'John Smith' }],
  [C, { id: C, name: 'Charlie', breeder: 'Old Stud' }],
]);
const row = (id, breeder) => ({ 'Horse ID (do not edit)': id, Breeder: breeder });

test('planImport: new, same, blank, unknown and bad ids', () => {
  const { out, problems } = planImport([
    row(A, ' Waikato  Stud '),             // new breeder for a blank horse
    row(B, 'john smith'),                  // same breeder, other spelling: no change
    row(C, ''),                            // blank: skipped, never clears
    row('44444444-4444-4444-8444-444444444444', 'Ghost'), // merged or deleted horse
    row('not-an-id', 'Someone'),
  ], horses, new Set(['john smith', 'old stud']));
  assert.deepEqual(out, [{ id: A, horse: 'Alpha', old_breeder: '', new_breeder: 'Waikato Stud', new_to_master: 'yes' }]);
  assert.equal(problems.length, 2);
});

test('planImport: a new name is flagged new only once, known names never', () => {
  const { out } = planImport([row(A, 'New Farm'), row(C, 'NEW FARM'), row(B, 'Old Stud')],
    horses, new Set(['john smith', 'old stud']));
  assert.deepEqual(out.map((r) => r.new_to_master), ['yes', '', '']);
});
