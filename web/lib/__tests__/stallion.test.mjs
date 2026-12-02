import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightBands, fmtPct, fmtHeight } from '../stallion.mjs';

test('heightBands groups rounds into the directory bands', () => {
  const b = heightBands([
    { height_cm: 110, starts: 4, clears: 2, wins: 1 },
    { height_cm: 115, starts: 6, clears: 3, wins: 0 },
    { height_cm: 125, starts: 2, clears: 1, wins: 0 },
    { height_cm: 130, starts: 5, clears: 5, wins: 2 },
    { height_cm: 145, starts: 5, clears: 0, wins: 0 },
  ]);
  assert.deepEqual(b.map((x) => [x.key, x.starts, x.clears, x.wins]), [['u120', 10, 5, 1], ['120', 2, 1, 0], ['a130', 10, 5, 2]]);
  assert.equal(b[0].clear_pct, 50);
  assert.equal(heightBands([])[2].clear_pct, null);
});

test('formatters', () => {
  assert.equal(fmtPct('43.6'), '43.6%');
  assert.equal(fmtPct(50, 0), '50%');
  assert.equal(fmtPct(null), '—');
  assert.equal(fmtHeight(130), '1.30m');
  assert.equal(fmtHeight(null), '—');
});
