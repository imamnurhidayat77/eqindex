import test from 'node:test';
import assert from 'node:assert/strict';
import { groupKey, pairsFor, planMerges, profileNotes } from '../merge-plan.mjs';

const r = (id) => ({ id, name: id.toUpperCase() });
const ids = (pairs) => pairs.map((p) => `${p.from.id}>${p.into.id}`);

test('groupKey ignores order', () => {
  assert.equal(groupKey([r('b'), r('a')]), groupKey([r('a'), r('b')]));
});

test('pairsFor merges every other record into the keeper', () => {
  assert.deepEqual(ids(pairsFor([r('a'), r('b'), r('c')], 'b')), ['a>b', 'c>b']);
  assert.deepEqual(ids(pairsFor([r('a'), r('b')], 'missing')), ['b>a']);
});

test('planMerges skips a record already merged and orders chains', () => {
  const plan = planMerges([
    { items: [r('b'), r('c')], keepId: 'c' },
    { items: [r('a'), r('b')], keepId: 'b' },
    { items: [r('a'), r('d')], keepId: 'd' },
  ]);
  assert.deepEqual(ids(plan), ['a>b', 'b>c']);
});

test('profileNotes shows filled values and conflicts', () => {
  const n = profileNotes({
    filled: { sire: 'Power', year_of_birth: 2015, image_url: 'https://x/y.jpg' },
    conflicts: [{ field: 'dam', keep: 'Bella', other: 'Bela' }],
  });
  assert.deepEqual(n.filled, ['sire Power', 'born 2015', 'photo']);
  assert.deepEqual(n.conflicts, ['dam: keeps Bella, drops Bela']);
  assert.deepEqual(profileNotes({ ok: false }), { filled: [], conflicts: [] });
});
