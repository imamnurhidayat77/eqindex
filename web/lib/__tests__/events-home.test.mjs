import test from 'node:test';
import assert from 'node:assert/strict';
import { closesIn } from '../events-home.mjs';

test('closesIn', () => {
  const now = new Date('2027-01-07T04:00:00Z').getTime();
  assert.equal(closesIn('2027-01-19T04:00:00Z', now), 'Closes in 12 days');
  assert.equal(closesIn('2027-01-08T04:00:00Z', now), 'Closes tomorrow');
  assert.equal(closesIn('2027-01-07T06:00:00Z', now), 'Closes today');
  assert.equal(closesIn('2027-01-01T04:00:00Z', now), '');
  assert.equal(closesIn(null, now), '');
});
