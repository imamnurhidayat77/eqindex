import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountProblem, defaultEventId, initialOf, parseAmountCents, volunteerError } from '../volunteers.mjs';
import { walletKindLabel, walletTxLabel } from '../wallet-labels.mjs';

const NOW = Date.parse('2026-11-28T00:00:00Z'); // 1 PM 28 Nov in NZ

test('parseAmountCents accepts dollars and cents, rejects junk', () => {
  assert.equal(parseAmountCents('25'), 2500);
  assert.equal(parseAmountCents('25.5'), 2550);
  assert.equal(parseAmountCents(' $1,000.05 '), 100005);
  assert.equal(parseAmountCents('NZ$10'), 1000);
  for (const bad of ['', 'abc', '1.234', '-5', '0', '0.00']) assert.equal(parseAmountCents(bad), null, bad);
});

test('amountProblem checks minimum, cap and balance', () => {
  assert.match(amountProblem(null, 5000), /Enter an amount/);
  assert.match(amountProblem(50, 5000), /smallest/);
  assert.match(amountProblem(1000001, 2000000), /largest/);
  assert.match(amountProblem(6000, 5000), /more than your balance/);
  assert.equal(amountProblem(5000, 5000), null);
  assert.equal(amountProblem(5000, undefined), null, 'balance still loading');
});

test('defaultEventId opens on the next live or upcoming event, else the latest past one', () => {
  const events = [
    { id: 'old', date_start: '2026-10-01', date_end: '2026-10-01' },
    { id: 'later', date_start: '2027-01-10', date_end: '2027-01-10' },
    { id: 'soon', date_start: '2026-12-01', date_end: '2026-12-01' },
  ];
  assert.equal(defaultEventId(events, NOW), 'soon');
  assert.equal(defaultEventId([events[0]], NOW), 'old');
  assert.equal(defaultEventId([], NOW), '');
});

test('volunteerError explains API errors', () => {
  assert.match(volunteerError('no user with that email — they need a Boss Media account first'), /^No Boss Media account/);
  assert.match(volunteerError('already on the roster'), /already on this event/);
  assert.match(volunteerError('insufficient balance'), /too low/);
  assert.equal(volunteerError(''), 'Something went wrong. Try again.');
});

test('wallet labels name who and which event', () => {
  assert.equal(walletTxLabel({ kind: 'grant_received', counterparty_name: 'Brookby', event_name: 'Summer Show' }), 'From Brookby · Summer Show');
  assert.equal(walletTxLabel({ kind: 'grant', counterparty_name: 'Sam' }), 'To Sam');
  assert.equal(walletTxLabel({ kind: 'grant_received' }), 'From an event organizer');
  assert.equal(walletTxLabel({ kind: 'topup', reason: 'Card top-up' }), 'Card top-up');
  assert.equal(walletTxLabel({ kind: 'organizer_share' }), 'Photo sale share');
  assert.equal(walletKindLabel('late_fee'), 'Late fee');
  assert.equal(initialOf('', 'sam@x.nz'), 'S');
});
