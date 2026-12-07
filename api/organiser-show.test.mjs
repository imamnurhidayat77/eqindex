// Unit: organiser console rules (build checklist, lifecycle, clone dates, input). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('./src/lib/organiserShow.js');

const show = (over = {}) => ({
  name: 'Takapoto', venue: 'Takapoto Estate', date_start: '2027-01-22', date_end: '2027-01-24', contact_email: 'a@b.nz',
  opens_at: '2026-12-01T00:00:00Z', closes_at: '2027-01-15T00:00:00Z', combined_roles: true, published_at: null, closed_at: null, ...over,
});
const cls = (over = {}) => ({ name: '1.10m', class_date: '2027-01-22', starts_at: '09:00', entries_open: true, entry_fee_cents: 4500, status: 'scheduled', starters: 0, ...over });
const now = Date.parse('2027-01-01T00:00:00Z');

test('a complete draft only waits for Publish', () => {
  const steps = S.checklist({ show: show(), classes: [cls()], team: [], now });
  assert.deepEqual(S.publishBlockers(steps), []);
  assert.equal(steps.find((s) => s.key === 'publish').done, false);
});

test('the checklist names what is missing', () => {
  const steps = S.checklist({ show: show({ venue: 'TBC', contact_email: null, closes_at: null, combined_roles: false }), classes: [cls({ class_date: '2027-02-01', starts_at: null, entries_open: false })], team: [], now });
  const b = S.publishBlockers(steps).join(' | ');
  for (const t of ['venue', 'contact', 'outside the show days', 'start time', 'Open at least one class', 'entries close', 'scorer', 'verifier']) {
    assert.ok(b.toLowerCase().includes(t.toLowerCase()), `missing "${t}" in ${b}`);
  }
});

test('separate roles are satisfied by a scorer and a verifier on the team', () => {
  const steps = S.checklist({ show: show({ combined_roles: false }), classes: [cls()], team: [{ role: 'scorer' }, { role: 'verifier' }], now });
  assert.deepEqual(S.publishBlockers(steps), []);
});

test('close needs every run class official and no unpaid entries', () => {
  const pub = show({ published_at: '2027-01-02' });
  let steps = S.checklist({ show: pub, classes: [cls({ status: 'live', starters: 3 }), cls({ name: 'Empty', starters: 0 })], team: [], pendingOrders: 2, now });
  const b = S.closeBlockers(steps).join(' | ');
  assert.ok(b.includes('1.10m'));
  assert.ok(b.includes('2 unpaid'));
  assert.ok(!b.includes('Empty'), 'a class nobody entered does not block');
  steps = S.checklist({ show: pub, classes: [cls({ status: 'official', starters: 3 })], team: [], now });
  assert.deepEqual(S.closeBlockers(steps), []);
});

test('lifecycle: no state row = published (shows from before the console)', () => {
  assert.equal(S.lifecycle(null, true), 'published');
  assert.equal(S.lifecycle(null, false), 'hidden');
  assert.equal(S.lifecycle({ published_at: null }, false), 'draft');
  assert.equal(S.lifecycle({ published_at: 'x', closed_at: 'y' }, true), 'closed');
});

test('clone moves class dates with the show, across a month end', () => {
  assert.equal(S.shiftDate('2026-01-24', '2026-01-23', '2027-01-22'), '2027-01-23');
  assert.equal(S.shiftDate('2026-01-31', '2026-01-30', '2026-02-27'), '2026-02-28');
});

test('show input: partial edit, dates, phone, season', () => {
  assert.deepEqual(S.cleanShow({ venue: '  Takapoto  Estate ' }, { partial: true }), { venue: 'Takapoto Estate' });
  assert.throws(() => S.cleanShow({ name: '', venue: 'x', date_start: '2027-01-01' }), /Show name/);
  assert.throws(() => S.cleanShow({ date_start: '2027-13-40' }, { partial: true }), /First day/);
  assert.throws(() => S.checkDates('2027-01-05', '2027-01-04'), /before/);
  assert.throws(() => S.checkDates('2027-01-01', '2027-02-01'), /at most/);
  assert.throws(() => S.cleanShow({ contact_phone: 'call me' }, { partial: true }), /phone/);
  assert.equal(S.seasonOf('2027-01-22'), '2026-2027');
  assert.equal(S.seasonOf('2026-08-01'), '2026-2027');
  assert.equal(S.cleanPayment(undefined), 'unpaid');
  assert.throws(() => S.cleanPayment('card'), /Payment/);
  assert.throws(() => S.cleanMember({ email: 'x@y.nz', role: 'owner' }), /role/);
});

test('running late in a ring moves this class and the later ones, not other rings or official classes', () => {
  const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
  const classes = [
    { id: id(1), class_date: '2027-01-22', ring: null, starts_at: '08:00', status: 'official' },
    { id: id(2), class_date: '2027-01-22', ring: 'main arena', starts_at: '10:00', status: 'live' },
    { id: id(3), class_date: '2027-01-22', ring: 'Main arena', starts_at: '13:00', status: 'scheduled' },
    { id: id(4), class_date: '2027-01-22', ring: 'Ring 2', starts_at: '13:00', status: 'scheduled' },
    { id: id(5), class_date: '2027-01-23', ring: 'Main arena', starts_at: '09:00', status: 'scheduled' },
    { id: id(6), class_date: '2027-01-22', ring: 'Main arena', starts_at: '09:00', status: 'scheduled' },
  ];
  const ids = (v) => S.shiftTargets(classes, S.cleanShift(v)).map((c) => c.id);
  assert.deepEqual(ids({ minutes: 10, from_class_id: id(2) }), [id(2), id(3)]);
  assert.deepEqual(ids({ minutes: -5, from_class_id: id(2), include_from: false }), [id(3)]);
  assert.deepEqual(ids({ minutes: 5, from_class_id: id(1) }), [id(6), id(2), id(3)]);
  assert.equal(S.shiftTargets(classes, { from_class_id: id(9), include_from: true }), null);
  assert.throws(() => S.cleanShift({ minutes: 0, from_class_id: id(2) }), /whole number/);
  assert.throws(() => S.cleanShift({ minutes: 700, from_class_id: id(2) }), /up to 600/);
  assert.throws(() => S.cleanShift({ minutes: 5 }), /Pick the class/);
  assert.equal(S.clampDelay(700), 600);
});
