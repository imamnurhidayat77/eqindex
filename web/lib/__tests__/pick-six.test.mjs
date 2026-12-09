import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedReason, togglePick, submitProblems, enteredCount, rankText, ordinal } from '../pick-six.mjs';

const starters = [
  { id: 'a', horse_name: 'Ace', rider_name: 'Sam Lee' },
  { id: 'b', horse_name: 'Bolt', rider_name: 'sam  lee' },
  { id: 'c', horse_name: 'Cash', rider_name: 'Sam Lee' },
  { id: 'd', horse_name: 'Dot', rider_name: 'Ann Roe' },
  { id: 'e', horse_name: 'Echo', rider_name: 'Kim Day' },
  { id: 'f', horse_name: 'Fig', rider_name: 'Ty Ng' },
  { id: 'g', horse_name: 'Gem', rider_name: 'Jo Fox', scratched: true },
];

test('third horse of one rider and sixth horse are blocked, scratched too', () => {
  assert.match(blockedReason(starters[2], ['a', 'b'], starters), /2 of this rider/);
  assert.equal(blockedReason(starters[3], ['a', 'b'], starters), null);
  assert.equal(blockedReason(starters[6], [], starters), 'Scratched');
  assert.equal(blockedReason(starters[5], ['a', 'b', 'd', 'e', 'x'], starters), '5 picked');
});

test('toggle adds, removes, and clears the White Knight it removes', () => {
  let s = { picks: [], white_knight: null };
  s = togglePick(s, starters[0], starters);
  s = { ...s, white_knight: 'a' };
  s = togglePick(s, starters[0], starters);
  assert.deepEqual(s, { picks: [], white_knight: null });
  assert.deepEqual(togglePick({ picks: ['a', 'b'], white_knight: null }, starters[2], starters).picks, ['a', 'b']);
});

test('submit needs five, a White Knight and no scratched pick', () => {
  assert.equal(submitProblems({ picks: ['a', 'b', 'd', 'e', 'f'], white_knight: 'd' }, starters).length, 0);
  assert.equal(submitProblems({ picks: ['a', 'g'], white_knight: null }, starters).length, 3);
});

test('progress, shared rank and ordinals', () => {
  assert.equal(enteredCount([{ mine: { submitted: true } }, { mine: { submitted: false } }, { mine: null }]), 1);
  assert.equal(rankText({ rank: 3, shared: true }), '=3');
  assert.deepEqual([1, 2, 3, 4, 11, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '22nd']);
});
