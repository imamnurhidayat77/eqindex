import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanceToApply, payPlan } from '../merch-balance.mjs';

test('balanceToApply matches the API rule', () => {
  assert.equal(balanceToApply(0, 60000), 0);
  assert.equal(balanceToApply(2500, 60000), 2500);
  assert.equal(balanceToApply(90000, 60000), 60000);
  assert.equal(balanceToApply(59990, 60000), 59950);
  assert.equal(balanceToApply(undefined, 60000), 0);
});

test('payPlan: part balance, full balance, switched off, already applied', () => {
  const o = { totalCents: 60000, balanceUsedCents: 0, yourBalanceCents: 2500 };
  assert.deepEqual(payPlan(o, true), { locked: false, choice: true, available: 2500, balance: 2500, card: 57500 });
  assert.equal(payPlan(o, false).card, 60000);
  assert.equal(payPlan({ ...o, yourBalanceCents: 70000 }, true).card, 0);
  assert.equal(payPlan({ ...o, yourBalanceCents: undefined }, true).choice, false, 'guest link: no balance');
  assert.deepEqual(payPlan({ ...o, balanceUsedCents: 2500 }, false), { locked: true, choice: false, balance: 2500, card: 57500 });
});
