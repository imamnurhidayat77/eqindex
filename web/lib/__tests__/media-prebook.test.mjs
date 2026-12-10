import test from 'node:test';
import assert from 'node:assert/strict';
import { prebookPairs, bookedFor, prebookUrl } from '../media-prebook.mjs';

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

test('prebookUrl: EQMedia pre-book page with the pair, classes and earliest date', () => {
  const u = new URL(prebookUrl('https://media.example', single, prebookPairs(single)[0]));
  assert.equal(u.origin + u.pathname, 'https://media.example/pre-book');
  assert.equal(u.searchParams.get('event'), 'ev1');
  assert.equal(u.searchParams.get('rider'), 'Ann Lee');
  assert.equal(u.searchParams.get('horse'), 'Apollo');
  assert.equal(u.searchParams.get('class'), '1.20m; GP');
  assert.equal(u.searchParams.get('date'), '2026-12-12');
});

test('prebookUrl: no classes means no class or date', () => {
  const u = new URL(prebookUrl('https://m.x', { ...single, classes: [] }, prebookPairs({ ...single, classes: [] })[0]));
  assert.equal(u.searchParams.has('class'), false);
  assert.equal(u.searchParams.has('date'), false);
});
