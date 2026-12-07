// Unit: show office rules (clashes, pace, ring plan, prize money, GST). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const O = require('./src/lib/showOffice.js');

const cls = (id, over = {}) => ({ id, name: id, ring: 'Main', class_date: '2027-01-22', starts_at: '09:00', delay_minutes: 0, interval_seconds: 120, status: 'scheduled', ...over });
const ent = (id, classId, rider, order, over = {}) => ({ id, live_class_id: classId, rider_name: rider, horse_name: `H${id}`, start_order: order, scratched: false, ...over });

test('riderClashes flags the same rider twice within the gap, across rings', () => {
  const classes = [cls('A'), cls('B', { ring: 'Arena 2', starts_at: '09:04' })];
  const entries = [ent('a1', 'A', 'Ann Lee', 1), ent('a2', 'A', 'Tom', 2), ent('b1', 'B', 'ann  lee', 1), ent('b2', 'B', 'Tom', 2)];
  const out = O.riderClashes(classes, entries);
  assert.equal(out.length, 2);
  const ann = out.find((c) => c.first.entry_id === 'a1');
  assert.equal(ann.gap_minutes, 4);
  assert.equal(ann.second.class_id, 'B');
});

test('riderClashes ignores other days, scratched riders and signed-off classes', () => {
  const classes = [cls('A'), cls('B', { class_date: '2027-01-23' }), cls('C', { status: 'official' }), cls('D', { starts_at: '09:02' })];
  const entries = [ent('a1', 'A', 'Ann', 1), ent('b1', 'B', 'Ann', 1), ent('c1', 'C', 'Ann', 1), ent('d1', 'D', 'Ann', 1, { scratched: true })];
  assert.deepEqual(O.riderClashes(classes, entries), []);
});

test('realPace is the median gap and skips breaks', () => {
  const t0 = Date.parse('2027-01-22T09:00:00Z');
  const s = [0, 90, 190, 280, 1500, 1590].map((x) => new Date(t0 + x * 1000).toISOString());
  assert.equal(O.realPace(s), 90);
  assert.equal(O.realPace(s.slice(0, 2)), null);
});

test('ringPlan pushes later classes back when an earlier one runs long', () => {
  const plan = O.ringPlan([
    cls('A', { status: 'live', starters: 30, done: 10, pace_seconds: 120 }),
    cls('B', { starts_at: '10:00', starters: 10 }),
    cls('C', { starts_at: '13:00', starters: 5 }),
  ], { nowMinutes: 9 * 60 + 30 });
  // A: 20 left x 2 min from 09:30 = 10:10, B starts 10:20 (10 min changeover).
  assert.equal(plan[0].projected_end, '10:10');
  assert.equal(plan[1].projected_start, '10:20');
  assert.equal(plan[1].late_by, 20);
  assert.equal(plan[1].suggested_delay, 20);
  assert.equal(plan[2].projected_start, '13:00');
  assert.equal(plan[2].late_by, 0);
});

test('prizeSplit pays places and splits ties', () => {
  const out = O.prizeSplit([
    { entry_id: 'a', place: 1 }, { entry_id: 'b', place: 2 }, { entry_id: 'c', place: 2 }, { entry_id: 'd', place: 4 }, { entry_id: 'e', place: null },
  ], [10000, 5000, 3001]);
  assert.deepEqual(out, { a: 10000, b: 4001, c: 4000 });
});

test('GST inside an inclusive price, and input checks', () => {
  assert.equal(O.gstIncluded(4600), 600);
  assert.deepEqual(O.cleanPrizes([10000, 5000, 0, 0]), [10000, 5000]);
  assert.throws(() => O.cleanPrizes([1.5]));
  assert.equal(O.cleanGstNumber('123456789'), '123-456-789');
  assert.throws(() => O.cleanGstNumber('12'));
  assert.equal(O.cleanGstNumber(''), null);
});
