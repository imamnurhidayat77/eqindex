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

test('rider-paid email to the office names the rider, amount and cart reference', () => {
  const c = N.riderPaidCopy({ rider_name: 'Ann Lee', horse_name: 'Bob', ref: 'EN-B', group_ref: 'EN-A' }, 'Takapoto', 19000);
  assert.match(c.title, /Ann Lee says they paid: Takapoto/);
  assert.match(c.body, /NZ\$190\.00 by bank transfer, reference EN-A/);
  assert.match(c.body, /Nothing changes until you do/);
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

test('card fee is a percent plus a fixed amount, rounded up, and only on a paid entry', () => {
  assert.equal(E.cardFeeCents(15000, { card_fee_pct: 3, card_fee_fixed_cents: 30 }), 480);
  assert.equal(E.cardFeeCents(1001, { card_fee_pct: 2.9, card_fee_fixed_cents: 0 }), 30);
  assert.equal(E.cardFeeCents(15000, { card_fee_pct: 0, card_fee_fixed_cents: 0 }), 0);
  assert.equal(E.cardFeeCents(0, { card_fee_pct: 3, card_fee_fixed_cents: 30 }), 0);
  assert.equal(E.cardFeeCents(15000, null), 0);
});

test('a bank order holds its places for days, a card order for the Stripe window', () => {
  assert.equal(E.holdMinutes('bank', { bank_hold_days: 2 }), 2880);
  assert.equal(E.holdMinutes('bank', null), 4320);
  assert.equal(E.holdMinutes(null, { bank_hold_days: 2 }), E.HOLD_MINUTES);
});

test('payment settings: one way to pay at least, bank details when bank is on', () => {
  assert.equal(E.cleanSettings({}).pay_card, true);
  assert.equal(E.cleanSettings({}).pay_bank, false);
  assert.throws(() => E.cleanSettings({ pay_card: false }), /at least one/);
  assert.throws(() => E.cleanSettings({ pay_bank: true }), /account name and number/);
  const ok = E.cleanSettings({ pay_card: false, pay_bank: true, bank_account_name: 'Takapoto Events', bank_account_number: '12-3456-7890123-00', card_fee_pct: '2.5', bank_hold_days: '5' });
  assert.equal(ok.card_fee_pct, 2.5);
  assert.equal(ok.bank_hold_days, 5);
  assert.throws(() => E.cleanSettings({ card_fee_pct: 11 }), /0 to 10/);
  assert.throws(() => E.cleanSettings({ bank_hold_days: 30 }), /1 to 14/);
});

test('platform fee: percent of the entry total in cents, 0 to 10 with an optional override', () => {
  const PS = require('./src/lib/platformSettings.js');
  assert.equal(PS.applicationFeeCents(15000, 1), 150);
  assert.equal(PS.applicationFeeCents(1999, 1.5), 30);
  assert.equal(PS.applicationFeeCents(15000, 0), 0);
  assert.equal(PS.cleanFeePct(''), 0);
  assert.equal(PS.cleanFeePct('', { allowNull: true }), null);
  assert.equal(PS.cleanFeePct('2.555'), 2.56);
  assert.throws(() => PS.cleanFeePct(11), /0 to 10/);
  assert.throws(() => PS.cleanFeePct('abc'), /0 to 10/);
});

test('schedule lines take the rules article out of the class name, unless the class has its own', () => {
  const { scheduleParts } = require('./src/lib/entries.js');
  assert.deepEqual(scheduleParts({ name: 'Open Horse 1.20m, Art. 238.2.1' }), { article: '238.2.1', short_name: 'Open Horse 1.20m' });
  assert.deepEqual(scheduleParts({ name: 'Grand Prix (Art 273 3.3.1)' }), { article: '273 3.3.1', short_name: 'Grand Prix' });
  assert.deepEqual(scheduleParts({ name: '1.10m Speed' }), { article: null, short_name: '1.10m Speed' });
  assert.deepEqual(scheduleParts({ name: '1.20m', article: '238 2.2' }), { article: '238 2.2', short_name: '1.20m' });
  const L = require('./src/lib/liveScoring.js');
  assert.deepEqual(L.cleanClass({ article: '  238  2.1 ', note: '' }), { article: '238 2.1', note: null });
  assert.throws(() => L.cleanClass({ article: 'x'.repeat(41) }), /Article/);
});
