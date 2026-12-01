import test from 'node:test';
import assert from 'node:assert/strict';
import { statusBadge, BADGE } from '../tokens.js';

// Only the win (gold) and a drop (red) get colour. Everything else is grey,
// so one placing per table stands out instead of a rainbow of pills.
test('statusBadge keeps colour for wins and drops only', () => {
  assert.match(statusBadge('1st'), new RegExp(BADGE.goldfill));
  assert.match(statusBadge('Declining'), new RegExp(BADGE.red));
  for (const l of ['2nd', '3rd', 'Improving', 'Live', 'Strong', 'Moderate', '', null]) {
    assert.match(statusBadge(l), new RegExp(BADGE.gray), String(l));
  }
});
