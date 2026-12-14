import test from 'node:test';
import assert from 'node:assert/strict';
import { bulkBreederChanges, likelihood, breederCounts } from '../breeder-bulk.mjs';

test('bulkBreederChanges: typed pick wins, then suggestion, rows with neither are left out', () => {
  const horses = [
    { id: 'a', name: 'Kiwi Nickel', suggestion: { breeder: 'Fernhill Stud', source: 'name' } },
    { id: 'b', name: 'Scotch Xtreme', suggestion: { breeder: 'Xtreme', source: 'ai' } },
    { id: 'c', name: 'Wannabe A Bug' },
    { id: 'd', name: 'Blank Pick', suggestion: { breeder: 'Golden Grove Stud', source: 'ai' } },
  ];
  const out = bulkBreederChanges(horses, { b: ' Xtreme Sport Horses ', d: '   ' });
  assert.deepEqual(out.map((c) => [c.id, c.new_breeder, c.source]), [
    ['b', 'Xtreme Sport Horses', 'picked'],
    ['a', 'Fernhill Stud', 'name'],
    ['d', 'Golden Grove Stud', 'ai'],
  ]);
  assert.equal(out[0].old_breeder, '');
  assert.deepEqual(bulkBreederChanges([]), []);
});

test('bulkBreederChanges sorts name matches by share; likelihood labels', () => {
  const s = (share, reason) => ({ breeder: 'X', source: 'name', share, reason });
  const out = bulkBreederChanges([
    { id: 'ai', name: 'A', suggestion: { breeder: 'Y', source: 'ai', reason: 'guess' } },
    { id: 'low', name: 'B', suggestion: s(55, '6 of 11 “B” horses') },
    { id: 'top', name: 'C', suggestion: s(100, '17 of 17 “C” horses') },
  ]);
  assert.deepEqual(out.map((c) => c.id), ['top', 'low', 'ai']);
  assert.deepEqual(likelihood(out[0]), { label: '100%', detail: '17 of 17 “C” horses' });
  const counts = breederCounts([{ name: 'Y  Stud', horses: 12 }, { name: 'One', horses: 1 }]);
  const ai = (b) => ({ source: 'ai', new_breeder: b, reason: 'guess' });
  assert.deepEqual(likelihood(ai(' y stud'), counts), { label: 'AI guess', detail: 'guess', evidence: 'Known breeder · 12 horses', isNew: false });
  assert.equal(likelihood(ai('One'), counts).evidence, 'Known breeder · 1 horse');
  assert.deepEqual(likelihood(ai('Made Up Stud'), counts).isNew, true);
  assert.deepEqual(likelihood({ source: 'picked' }), { label: 'Picked', detail: '' });
  // API without share yet: fall back to the confidence word.
  assert.equal(likelihood({ source: 'name', confidence: 'high' }).label, 'High');
});
