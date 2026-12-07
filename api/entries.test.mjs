// Unit: online show entries (input checks, pricing, refs) and the start-order draw. No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('./src/lib/entries.js');
const { shuffle } = require('./src/lib/liveScoring.js');

const ev = '11111111-1111-4111-8111-111111111111';
const c1 = '22222222-2222-4222-8222-222222222222';
const c2 = '33333333-3333-4333-8333-333333333333';
const ok = { event_id: ev, class_ids: [c1, c2, c1], rider_name: ' Ann  Lee ', horse_name: 'Bo Peep', email: 'Ann@Example.com ' };

test('cleanEntry: trims, lowercases email, drops duplicate classes', () => {
  assert.deepEqual(E.cleanEntry(ok), { event_id: ev, class_ids: [c1, c2], email: 'ann@example.com', phone: null, rider_name: 'Ann Lee', horse_name: 'Bo Peep' });
});

test('cleanEntry: refuses bad input with readable messages', () => {
  assert.throws(() => E.cleanEntry({ ...ok, event_id: 'x' }), /Unknown show/);
  assert.throws(() => E.cleanEntry({ ...ok, class_ids: [] }), /at least one class/);
  assert.throws(() => E.cleanEntry({ ...ok, class_ids: ['nope'] }), /Unknown class/);
  assert.throws(() => E.cleanEntry({ ...ok, email: 'not-an-email' }), /valid email/);
  assert.throws(() => E.cleanEntry({ ...ok, rider_name: '$' }), /does not look like a name/);
  assert.throws(() => E.cleanEntry({ ...ok, horse_name: '' }), /Horse name is required/);
  assert.throws(() => E.cleanEntry({ ...ok, phone: 'call me' }), /phone/);
  assert.equal(E.cleanEntry({ ...ok, phone: '+64 21 555 1234' }).phone, '+64 21 555 1234');
});

test('priceEntry: sums the fees, refuses closed classes and classes of another show', () => {
  const open = (id, fee, extra = {}) => ({ id, event_id: ev, name: `Class ${id.slice(0, 2)}`, entry_fee_cents: fee, entries_open: true, status: 'scheduled', ...extra });
  assert.equal(E.priceEntry(ev, [c1, c2], [open(c1, 4500), open(c2, 3000)]), 7500);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, 4500, { entries_open: false })]), /closed/);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, 4500, { status: 'live' })]), /closed/);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, null)]), /closed/);
  assert.throws(() => E.priceEntry(ev, [c1], [open(c1, 4500, { event_id: c2 })]), /not part of this show/);
  assert.throws(() => E.priceEntry(ev, [c1, c2], [open(c1, 4500)]), /not part of this show/);
});

test('refs and tokens', () => {
  for (let i = 0; i < 50; i++) assert.match(E.newRef(), /^EN-[A-HJ-NP-Z2-9]{6}$/);
  const t = E.newToken();
  assert.ok(t.length >= 32);
  assert.equal(E.tokenMatches(t, t), true);
  assert.equal(E.tokenMatches(`${t}x`, t), false);
  assert.equal(E.tokenMatches('', ''), false);
});

test('shuffle keeps every rider exactly once', () => {
  const list = Array.from({ length: 30 }, (_, i) => i);
  const out = shuffle(list);
  assert.deepEqual([...out].sort((a, b) => a - b), list);
  assert.deepEqual(list, Array.from({ length: 30 }, (_, i) => i)); // input untouched
});
