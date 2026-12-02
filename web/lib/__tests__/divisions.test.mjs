import test from 'node:test';
import assert from 'node:assert/strict';
import { summaryDivisions, roundDivisionKey, divisionFor, DEFAULT_DIVS } from '../divisions.mjs';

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
