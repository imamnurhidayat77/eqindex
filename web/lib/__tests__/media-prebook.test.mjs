import test from 'node:test';
import assert from 'node:assert/strict';
import { prebookPairs, bookedFor, prebookBody } from '../media-prebook.mjs';

const single = {
  ref: 'EN-ABC123', event_id: 'ev1', email: 'r@x.nz', rider_name: 'Ann Lee', horse_name: 'Apollo', cart: null,
  classes: [{ name: '1.20m', class_date: '2026-12-13' }, { name: 'GP', class_date: '2026-12-12' }, { name: 'Old', class_date: '2026-12-11', scratched: true }],
};

test('prebookPairs: one pair, scratched classes left out', () => {
  const p = prebookPairs(single);
  assert.equal(p.length, 1);
  assert.equal(p[0].rider_name, 'Ann Lee');
  assert.deepEqual(p[0].classes.map((c) => c.name), ['1.20m', 'GP']);
});

test('prebookPairs: same rider on two horses is two options, same pair twice is one', () => {
  const o = { ...single, cart: [
    { rider_name: 'Ann Lee', horse_name: 'Apollo', classes: [{ name: 'A' }] },
    { rider_name: 'ann lee ', horse_name: 'apollo', classes: [{ name: 'B' }] },
    { rider_name: 'Ann Lee', horse_name: 'Zeus', classes: [] },
    { rider_name: 'Jo', horse_name: 'Apollo', classes: [] },
  ] };
  const p = prebookPairs(o);
  assert.deepEqual(p.map((x) => `${x.rider_name}/${x.horse_name}`), ['Ann Lee/Apollo', 'Ann Lee/Zeus', 'Jo/Apollo']);
  assert.deepEqual(p[0].classes.map((c) => c.name), ['A', 'B']);
});

test('bookedFor: matches rider + horse, an older booking without rider counts for the horse', () => {
  const pair = { rider_name: 'Ann Lee', horse_name: 'Apollo' };
  const bookings = [
    { rider_name: 'ANN LEE', horse_name: ' apollo' },
    { rider_name: 'Jo', horse_name: 'Apollo' },
    { rider_name: null, horse_name: 'Apollo' },
    { rider_name: 'Ann Lee', horse_name: 'Zeus' },
  ];
  assert.equal(bookedFor(bookings, pair).length, 2);
  assert.equal(bookedFor(undefined, pair).length, 0);
});

test('prebookBody: prefilled from the entry with the rider, earliest class date, stable key', () => {
  const pair = prebookPairs(single)[0];
  const product = { id: '11111111-2222-3333-4444-555555555555' };
  const b = prebookBody({ o: single, pair, product, token: 't/k', origin: 'https://eqevents.vercel.app' });
  assert.equal(b.rider_name, 'Ann Lee');
  assert.equal(b.horse_name, 'Apollo');
  assert.equal(b.email, 'r@x.nz');
  assert.equal(b.class_name, '1.20m; GP');
  assert.equal(b.shooting_date, '2026-12-12');
  assert.equal(b.cancel_path, '/enter/order/EN-ABC123?t=t%2Fk');
  assert.equal(b.success_path, '/enter/order/EN-ABC123?t=t%2Fk&media=1');
  assert.match(b.idempotency_key, /^[A-Za-z0-9_-]{8,128}$/);
  assert.equal(b.idempotency_key, prebookBody({ o: single, pair, product, token: 'x', origin: '' }).idempotency_key);
});
