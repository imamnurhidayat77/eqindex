// Unit: the show-day entry ticket (start lines, check-in items). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('./src/lib/entryTicket.js');

const order = 'o1';
const extra = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cls = { id: 'c1', name: '1.10m', class_no: 4, class_date: '2026-12-09', ring: null, status: 'scheduled', starts_at: '10:00', delay_minutes: 5, interval_seconds: 120 };

test('ticketClasses: start number and estimated time, scratched riders keep no slot', () => {
  const entries = [
    { id: 'e1', live_class_id: 'c1', start_order: 1, scratched: true, entry_order_id: 'x' },
    { id: 'e2', live_class_id: 'c1', start_order: 2, scratched: false, entry_order_id: 'y' },
    { id: 'e3', live_class_id: 'c1', start_order: 3, scratched: false, entry_order_id: order },
  ];
  const [line] = T.ticketClasses(order, [cls], entries);
  assert.equal(line.class_no, 4);
  assert.equal(line.start_order, 3);
  assert.equal(line.est_time, '10:07'); // 10:00 + 5 delay + 1 slot of 2 min
  assert.equal(line.scratched, false);
});

test('ticketClasses: scratched or not on the list yet has no time', () => {
  const [scratched] = T.ticketClasses(order, [cls], [{ id: 'e3', live_class_id: 'c1', start_order: 1, scratched: true, entry_order_id: order }]);
  assert.equal(scratched.scratched, true);
  assert.equal(scratched.est_time, null);
  const [none] = T.ticketClasses(order, [cls], []);
  assert.equal(none.start_order, null);
});

test('ticketItems: arrival first, then each extra with its check-in time', () => {
  const at = '2026-12-09T08:00:00Z';
  const items = T.ticketItems([{ id: extra, name: 'Stabling' }], [{ item: extra, checked_at: at }]);
  assert.deepEqual(items.map((i) => [i.item, i.checked_at]), [['arrival', null], [extra, at]]);
});

test('cleanItem: only arrival or an extra on this order', () => {
  const extras = [{ id: extra, name: 'Stabling' }];
  assert.equal(T.cleanItem('Arrival', extras), 'arrival');
  assert.equal(T.cleanItem(extra.toUpperCase(), extras), extra);
  assert.throws(() => T.cleanItem('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', extras), /not part of this entry/);
  assert.throws(() => T.cleanItem("'; drop", extras), /not part of this entry/);
});

test('usedMessage: says when, in NZ time', () => {
  assert.match(T.usedMessage('Stabling', '2026-12-08T21:30:00Z'), /^Stabling was already checked in Wed.*10:30/);
});
