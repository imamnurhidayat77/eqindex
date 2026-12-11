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

test('eqxFilters keeps known values only, eqxQuery drops blanks', async () => {
  const { eqxFilters, eqxQuery } = await import('../eqx.mjs');
  const url = new URLSearchParams('type=lease&price=10k-25k&region=Waikato&age=old&sort=new&x=1');
  const f = eqxFilters((k) => url.get(k));
  assert.deepEqual(f, { type: 'lease', price: '10k-25k', region: 'Waikato' });
  assert.equal(eqxQuery(f), 'type=lease&price=10k-25k&region=Waikato');
  assert.equal(eqxQuery({}), '');
});

test('eqxShares and horseHint', async () => {
  const { eqxShares, horseHint } = await import('../eqx.mjs');
  assert.equal(eqxShares({ listing_type: 'syndicate', shares: 4 }), '4 shares on offer');
  assert.equal(eqxShares({ listing_type: 'sale', shares: 4 }), null);
  assert.equal(horseHint({ sire: 'Cassini', year_of_birth: 2016, starts: 1, last_start: '2026-03-01' }), 'by Cassini · born 2016 · 1 start · last 2026');
  assert.equal(horseHint({}), '0 starts');
});

test('claimProofError: an ESNZ number, or "not registered" with a short note', async () => {
  const { claimProofError } = await import('../eqx.mjs');
  assert.match(claimProofError({}), /how you are linked/);
  assert.match(claimProofError({ relation: 'owner', esnz_number: '  ' }), /ESNZ registration number/);
  assert.equal(claimProofError({ relation: 'owner', esnz_number: 'NZ-1' }), null);
  assert.match(claimProofError({ relation: 'agent', esnz_unregistered: true, note: 'import' }), /not registered/);
  assert.equal(claimProofError({ relation: 'agent', esnz_unregistered: true, note: 'Imported from Australia in May' }), null);
});
