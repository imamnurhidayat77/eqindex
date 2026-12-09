// Unit: EQX helpers (lib/eqx.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EQX_STATUS, eqxFacts, eqxPrice, eqxStatusFor } from '../eqx.mjs';

test('status from the marks map, unknown types and missing ids give null', () => {
  const marks = { h1: 'lease', h2: 'embryo' };
  assert.equal(eqxStatusFor(marks, 'h1'), EQX_STATUS.lease);
  assert.equal(eqxStatusFor(marks, 'h2'), null);
  assert.equal(eqxStatusFor(marks, null), null);
  assert.equal(eqxStatusFor(null, 'h1'), null);
});

test('price and facts lines', () => {
  assert.equal(eqxPrice({ price_cents: null }), 'Price on enquiry');
  assert.equal(eqxPrice({ price_cents: 2500000, listing_type: 'sale' }), '$25,000');
  assert.equal(eqxPrice({ price_cents: 450000, listing_type: 'lease' }), '$4,500 lease');
  assert.equal(eqxFacts({ age: 9, gender: 'Mare', sire: 'Cassini', region: 'Waikato' }), '9yo · Mare · by Cassini · Waikato');
  assert.equal(eqxFacts({ gender: 'Unknown' }), '');
});
