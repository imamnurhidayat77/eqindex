import test from 'node:test';
import assert from 'node:assert/strict';
import * as DIV from '../divisions.mjs';
const { summaryDivisions, roundDivisionKey, divisionFor, DEFAULT_DIVS } = DIV;

const WITH_WC = [...DEFAULT_DIVS, { key: 'world_cup', label: 'World Cup', min: null, max: null }];

test('World Cup is dropped from the division summary', () => {
  assert.deepEqual(summaryDivisions(WITH_WC).map((d) => d.key), ['development', 'copper', 'bronze', 'silver', 'gold']);
  assert.equal(summaryDivisions(null).length, DEFAULT_DIVS.length);
});

test('World Cup rounds count as Gold at any height', () => {
  const divs = summaryDivisions(WITH_WC);
  assert.equal(roundDivisionKey({ is_world_cup: true, height_cm: 160 }, divs), 'gold');
  assert.equal(roundDivisionKey({ is_world_cup: true, height_cm: 140 }, divs), 'gold');
  assert.equal(roundDivisionKey({ is_world_cup: false, height_cm: 140 }, divs), 'silver');
  assert.equal(roundDivisionKey({ height_cm: null }, divs), '');
});

test('height bands: min included, max not', () => {
  assert.equal(divisionFor(145, DEFAULT_DIVS).key, 'gold');
  assert.equal(divisionFor(144, DEFAULT_DIVS).key, 'silver');
  assert.equal(divisionFor('', DEFAULT_DIVS), null);
});

test('a double clear counts as two clear rounds', () => {
  const { roundTally } = DIV;
  assert.deepEqual(roundTally({ clear_round: true, jumpoff_faults: 0 }), { rounds: 2, clears: 2 });
  assert.deepEqual(roundTally({ clear_round: true, round2_faults: '0' }), { rounds: 2, clears: 2 });
  assert.deepEqual(roundTally({ clear_round: true, jumpoff_faults: 4 }), { rounds: 2, clears: 1 });
  assert.deepEqual(roundTally({ clear_round: true, jumpoff_faults: null }), { rounds: 1, clears: 1 });
  assert.deepEqual(roundTally({ clear_round: false, total_faults: 8 }), { rounds: 1, clears: 0 });
});
