// Unit: rider self-service and refunds (refundable, cleanRefund), entry email copy. No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.DEV_MAIL_SKIP = '1';
const E = require('./src/lib/entries.js');
const N = require('./src/lib/entryNotify.js');

const order = (over = {}) => ({ status: 'paid', total_cents: 10000, refunded_cents: 0, classes: [{ refund_due_cents: 4500 }, { refund_due_cents: null }], ...over });

test('refundable is the credit due, capped by what is left of the payment', () => {
  assert.equal(E.refundable(order()), 4500);
  assert.equal(E.refundable(order({ refunded_cents: 4500 })), 0);
  assert.equal(E.refundable(order({ total_cents: 3000 })), 3000);
  assert.equal(E.refundable(order({ status: 'pending' })), 0);
});

test('cleanRefund defaults to the credit and refuses too much', () => {
  assert.deepEqual(E.cleanRefund({}, order()), { amount: 4500, note: null });
  assert.equal(E.cleanRefund({ amount_cents: 10000, note: ' goodwill ' }, order()).note, 'goodwill');
  assert.throws(() => E.cleanRefund({ amount_cents: 10001 }, order()), /more than/);
  assert.throws(() => E.cleanRefund({ amount_cents: 0 }, order()));
  assert.throws(() => E.cleanRefund({}, order({ classes: [] })));
});

test('cleanHorseName checks the new horse', () => {
  assert.equal(E.cleanHorseName('  Big   Red '), 'Big Red');
  assert.throws(() => E.cleanHorseName('2'));
});

test('entry emails name the classes and start times', () => {
  const o = { ref: 'EN-ABC234', rider_name: 'Ann Lee', horse_name: 'Kahu', total_cents: 9000, classes: [{ name: '1.10m' }, { name: '1.20m', hc: true }] };
  const c = N.confirmationCopy(o, 'Takapoto Summer');
  assert.match(c.body, /1\.10m, 1\.20m \(HC\)/);
  assert.match(c.body, /NZ\$90\.00/);
  const t = N.startTimesCopy(o, 'Takapoto Summer', [{ name: '1.10m', class_date: '2027-01-22', ring: 'Main', est_time: '09:12', start_order: 7 }]);
  assert.match(t.body, /2027-01-22 09:12 · 1\.10m \(Main\) · no\. 7/);
});

test('settings keep a tidy GST number, classes a prize list', async () => {
  const { cleanSettings } = require('./src/lib/entries.js');
  const L = require('./src/lib/liveScoring.js');
  assert.equal(cleanSettings({ gst_number: '123 456 789' }).gst_number, '123-456-789');
  assert.equal(cleanSettings({}).gst_number, null);
  assert.throws(() => cleanSettings({ gst_number: '12' }), /GST number/);
  assert.deepEqual(L.cleanClass({ prize_cents: [50000, 0] }).prize_cents, [50000]);
  assert.throws(() => L.cleanClass({ prize_cents: [1.5] }), /cents/);
});
