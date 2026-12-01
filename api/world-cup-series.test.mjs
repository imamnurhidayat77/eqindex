// Unit: World Cup league config (migration 128) passes the scoring validator,
// and broken per-series overrides are rejected (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validateParams } = require('./src/routes/scoring.js');

const WC = {
  byRider: true, bestOf: 3, scale: 'none',
  table: [20, 17, 15, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  placesCounted: 16, zeroFaultThreshold: null,
  multipliers: [{ eventKinds: [], eventNameContains: ['final'], mult: 1.5 }],
};
const params = (wc) => ({
  mode: 'esnz',
  esnz: {
    scope: 'series_only', placesCounted: 6,
    scales: { grand_prix: [10, 8, 6, 4, 2, 1], premier: [20, 17, 14, 11, 8, 4] },
    zeroFaultThreshold: 12, youngHorse: { firstClear: 4, doubleClearTotal: 6 },
    series: { 'world-cup-series': wc },
  },
});

test('the World Cup league config is valid', () => {
  assert.equal(validateParams(params(WC)), null);
});

test('broken World Cup overrides are rejected', () => {
  assert.match(validateParams(params({ ...WC, table: [] })), /table/);
  assert.match(validateParams(params({ ...WC, placesCounted: 0 })), /placesCounted/);
  assert.match(validateParams(params({ ...WC, zeroFaultThreshold: -1 })), /zeroFaultThreshold/);
  assert.match(validateParams(params({ ...WC, byRider: 'yes' })), /byRider/);
  assert.match(validateParams(params({ ...WC, multipliers: [{ eventKinds: [], eventNameContains: [1], mult: 1.5 }] })), /multipliers/);
});

test('moveUp must be a boolean', () => {
  assert.equal(validateParams(params({ ...WC, moveUp: true })), null);
  assert.match(validateParams(params({ ...WC, moveUp: 'yes' })), /moveUp/);
});

test('equal totals: more wins first, then more 2nd places', () => {
  const { placingsTieBreak } = require('./src/routes/public.js');
  const rows = [
    { name: 'two seconds', places: [2, 2, 5] },
    { name: 'one win', places: [1, 6, 9] },
    { name: 'one second', places: [2, 3, 3] },
  ];
  rows.sort((a, b) => placingsTieBreak(a.places, b.places));
  assert.deepEqual(rows.map((r) => r.name), ['one win', 'two seconds', 'one second']);
  assert.equal(placingsTieBreak([1, 4], [1, 4]), 0);
});
