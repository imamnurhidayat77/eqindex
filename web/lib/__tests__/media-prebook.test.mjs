import test from 'node:test';
import assert from 'node:assert/strict';
import { prebookHorses, bookedFor, prebookBody } from '../media-prebook.mjs';

const single = {
  ref: 'EN-ABC123', event_id: 'ev1', email: 'r@x.nz', horse_name: 'Apollo', cart: null,
  classes: [{ name: '1.20m', class_date: '2026-12-13' }, { name: 'GP', class_date: '2026-12-12' }, { name: 'Old', class_date: '2026-12-11', scratched: true }],
};

test('prebookHorses: one horse, scratched classes left out', () => {
  const h = prebookHorses(single);
  assert.equal(h.length, 1);
  assert.deepEqual(h[0].classes.map((c) => c.name), ['1.20m', 'GP']);
});

test('prebookHorses: a cart with the same horse twice is one option', () => {
  const o = { ...single, cart: [
    { horse_name: 'Apollo', classes: [{ name: 'A' }] },
    { horse_name: 'apollo ', classes: [{ name: 'B' }] },
    { horse_name: 'Zeus', classes: [] },
  ] };
  const h = prebookHorses(o);
  assert.deepEqual(h.map((x) => x.horse_name), ['Apollo', 'Zeus']);
  assert.deepEqual(h[0].classes.map((c) => c.name), ['A', 'B']);
});

test('bookedFor: matches the horse name loosely', () => {
  assert.equal(bookedFor([{ horse_name: ' APOLLO' }, { horse_name: 'Zeus' }], 'apollo').length, 1);
  assert.equal(bookedFor(undefined, 'apollo').length, 0);
});

test('prebookBody: prefilled from the entry, earliest class date, stable key', () => {
  const horse = prebookHorses(single)[0];
  const product = { id: '11111111-2222-3333-4444-555555555555' };
  const b = prebookBody({ o: single, horse, product, token: 't/k', origin: 'https://eqevents.vercel.app' });
  assert.equal(b.horse_name, 'Apollo');
  assert.equal(b.email, 'r@x.nz');
  assert.equal(b.class_name, '1.20m; GP');
  assert.equal(b.shooting_date, '2026-12-12');
  assert.equal(b.cancel_path, '/enter/order/EN-ABC123?t=t%2Fk');
  assert.equal(b.success_path, '/enter/order/EN-ABC123?t=t%2Fk&media=1');
  assert.match(b.idempotency_key, /^[A-Za-z0-9_-]{8,128}$/);
  assert.equal(b.idempotency_key, prebookBody({ o: single, horse, product, token: 'x', origin: '' }).idempotency_key);
});
