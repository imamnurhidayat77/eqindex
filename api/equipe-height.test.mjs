// Class heights from Equipe titles and fence_height stay in 50..200 cm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseHeight, rangeUpper } = require('./src/lib/equipe.js');

test('title typo "1.40-150m" reads as 150 cm, not 15000', () => {
  assert.equal(rangeUpper('Property Brokers Grand Prix Series, 1.40-150m'), 150);
  assert.equal(rangeUpper('Open 1.45-1.55m'), 155);
  assert.equal(rangeUpper('Pony 80-90cm'), 90);
  assert.equal(rangeUpper('Something 1-500m'), null);
});

test('fence_height in metres or cm, nonsense dropped', () => {
  assert.equal(parseHeight('1.40'), 140);
  assert.equal(parseHeight(1.2), 120);
  assert.equal(parseHeight('120'), 120);
  assert.equal(parseHeight('15000'), null);
  assert.equal(parseHeight(null), null);
});
