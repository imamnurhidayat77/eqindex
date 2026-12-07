// Unit: live scoring pilot rules (start times, placings, sign-off, import records). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('./src/lib/liveScoring.js');

const entries = (n) => Array.from({ length: n }, (_, i) => ({
  id: `e${i + 1}`, start_order: i + 1, rider_name: `Rider ${i + 1}`, horse_name: `Horse ${i + 1}`, scratched: false,
}));
let clock = 0;
const s = (entry_id, round, faults, time_seconds, extra = {}) => ({
  entry_id, round, faults, time_faults: 0, time_seconds, status: 'finished', created_at: new Date(1e12 + (clock++) * 1000).toISOString(), ...extra,
});
const places = (ranked) => ranked.map((r) => [r.entry.id, r.place, r.state]);

test('estimated times: class start + one interval per rider, delay shifts all, scratched keep no slot', () => {
  const es = entries(21);
  const cls = { starts_at: '12:00', interval_seconds: 120, delay_minutes: 0 };
  const t = L.estimatedTimes(cls, es);
  assert.equal(t.e1, '12:00');
  assert.equal(t.e21, '12:40'); // Charles' example: 21st rider of a 2-minute class at 12:00
  assert.equal(L.estimatedTimes({ ...cls, delay_minutes: 15 }, es).e21, '12:55');
  es[0].scratched = true;
  const t2 = L.estimatedTimes(cls, es);
  assert.equal(t2.e1, undefined);
  assert.equal(t2.e2, '12:00');
  assert.deepEqual(L.estimatedTimes({ ...cls, starts_at: null }, es), {});
  // 90 second interval rounds to the minute; past midnight wraps.
  assert.equal(L.estimatedTimes({ starts_at: '23:59', interval_seconds: 90, delay_minutes: 0 }, entries(3)).e3, '00:02');
});

test('delayToMatch: the delay that puts a rider at "now"', () => {
  const es = entries(10);
  const cls = { starts_at: '12:00', interval_seconds: 120, delay_minutes: 30 };
  assert.equal(L.delayToMatch(cls, es, 'e5', 12 * 60 + 20), 12); // e5 was 12:08 with no delay
  assert.equal(L.delayToMatch(cls, es, 'e1', 11 * 60 + 50), -10);
  assert.equal(L.delayToMatch({ ...cls, starts_at: null }, es, 'e1', 600), null);
});

test('currentScores: latest event per entry and round wins', () => {
  const a = s('e1', 'r1', 4, 70);
  const b = s('e1', 'r1', 0, 70, { reason: 'fence 5 was the wind' });
  const c = s('e1', 'r2', 0, 40);
  const cur = L.currentScores([b, a, c]);
  assert.equal(cur.e1.r1, b);
  assert.equal(cur.e1.r2, c);
});

test('currentScores: a removed score counts as no score, a new one after it counts again', () => {
  const a = s('e1', 'r1', 0, 70);
  const gone = s('e1', 'r1', null, null, { status: 'voided' });
  assert.equal(L.currentScores([a, gone]).e1.r1, undefined);
  const again = s('e1', 'r1', 4, 66);
  assert.equal(L.currentScores([a, gone, again]).e1.r1, again);
  const clean = L.cleanScore({ entry_id: '00000000-0000-4000-8000-000000000001', round: 'r1', status: 'voided', reason: 'wrong rider', faults: 4 });
  assert.deepEqual([clean.status, clean.faults, clean.time_seconds], ['voided', null, null]);
});

test('one round: penalties then time, ties share a place, E/R/W unplaced, then to go, then scratched', () => {
  const es = entries(6);
  es[5].scratched = true;
  const scores = L.currentScores([
    s('e1', 'r1', 4, 70), s('e2', 'r1', 0, 75), s('e3', 'r1', 0, 72),
    s('e4', 'r1', null, null, { status: 'eliminated' }),
  ]);
  const r = L.rankEntries('none', es, scores);
  assert.deepEqual(places(r), [
    ['e3', 1, 'placed'], ['e2', 2, 'placed'], ['e1', 3, 'placed'],
    ['e4', null, 'not_placed'], ['e5', null, 'to_go'], ['e6', null, 'scratched'],
  ]);
  const tie = L.rankEntries('none', entries(2), L.currentScores([s('e1', 'r1', 0, 70), s('e2', 'r1', 0, 70)]));
  assert.deepEqual(tie.map((x) => x.place), [1, 1]);
  // Time faults count as penalties.
  const tf = L.rankEntries('none', entries(2), L.currentScores([s('e1', 'r1', 0, 60, { time_faults: 1 }), s('e2', 'r1', 0, 80)]));
  assert.deepEqual(places(tf).map((x) => x[0]), ['e2', 'e1']);
});

test('jump-off: jump-off finishers first, then failed jump-off, then clears waiting, then round 1 faults', () => {
  const es = entries(5);
  const scores = L.currentScores([
    s('e1', 'r1', 0, 70), s('e2', 'r1', 0, 72), s('e3', 'r1', 4, 65), s('e4', 'r1', 0, 71), s('e5', 'r1', 0, 74),
    s('e1', 'r2', 4, 38), s('e2', 'r2', 0, 41),
    s('e5', 'r2', null, null, { status: 'retired' }),
  ]);
  const r = L.rankEntries('jump_off', es, scores);
  assert.deepEqual(places(r).map((x) => x.slice(0, 2)), [['e2', 1], ['e1', 2], ['e5', 3], ['e4', 4], ['e3', 5]]);
  assert.equal(r.find((x) => x.entry.id === 'e4').second_round_due, true);
  assert.equal(r.find((x) => x.entry.id === 'e3').second_round_due, false);
});

test('two-phase: Phase II penalties + time decide among Phase I clears', () => {
  const es = entries(3);
  const scores = L.currentScores([
    s('e1', 'r1', 0, 50), s('e2', 'r1', 0, 49), s('e3', 'r1', 8, 45),
    s('e1', 'r2', 0, 30), s('e2', 'r2', 0, 32, { time_faults: 1 }),
  ]);
  assert.deepEqual(places(L.rankEntries('two_phase', es, scores)).map((x) => x[0]), ['e1', 'e2', 'e3']);
});

test('sign-off blockers: riders to go and clears without a second round', () => {
  const es = entries(3);
  const none = L.rankEntries('jump_off', es, {});
  assert.equal(L.signOffBlockers('jump_off', none).length, 2); // 3 to go + nobody scored
  const part = L.rankEntries('jump_off', es, L.currentScores([s('e1', 'r1', 0, 70), s('e2', 'r1', 4, 70), s('e3', 'r1', 8, 70)]));
  const b = L.signOffBlockers('jump_off', part);
  assert.equal(b.length, 1);
  assert.match(b[0], /Jump-off score/);
  const done = L.rankEntries('jump_off', es, L.currentScores([s('e1', 'r1', 0, 70), s('e2', 'r1', 4, 70), s('e3', 'r1', 8, 70),
    s('e1', 'r2', null, null, { status: 'withdrawn' })]));
  assert.deepEqual(L.signOffBlockers('jump_off', done), []);
});

test('official records match the import columns', () => {
  const es = entries(3);
  const cls = { name: 'Takapoto 1.30m', class_date: '2026-12-12', height_cm: 130, format: 'jump_off' };
  const r = L.rankEntries('jump_off', es, L.currentScores([
    s('e1', 'r1', 0, 70.12), s('e2', 'r1', null, null, { status: 'eliminated' }), s('e3', 'r1', 0, 71),
    s('e1', 'r2', 4, 38.5, { time_faults: 1 }), s('e3', 'r2', null, null, { status: 'retired' }),
  ]));
  const recs = L.officialRecords(cls, r);
  assert.deepEqual(recs[0], {
    class_name: 'Takapoto 1.30m', class_date: '2026-12-12', rider_name: 'Rider 1', horse_name: 'Horse 1', start_order: 1,
    height_cm: 130, placing: 1, faults: 0, time_faults: 0, time: 70.12, format: 'Jump-off', jumpoff_faults: 5, jumpoff_time: 38.5,
  });
  assert.equal(recs[1].notes, 'Jump-off: retired');
  assert.equal(recs[1].placing, 2);
  assert.equal(recs[2].status, 'E');
  assert.equal(recs[2].placing, undefined);
  // The organiser's series choice travels with every row; 'none' adds nothing.
  assert.ok(L.officialRecords({ ...cls, series_key: 'grand-prix-series' }, r).every((x) => x.series_key === 'grand-prix-series'));
  assert.ok(L.officialRecords({ ...cls, series_key: 'none' }, r).every((x) => !('series_key' in x)));
});

test('series choice on a class: key, none or blank', () => {
  assert.deepEqual(L.cleanClass({ series_key: 'pro-am-series' }), { series_key: 'pro-am-series' });
  assert.deepEqual(L.cleanClass({ series_key: 'none' }), { series_key: 'none' });
  assert.deepEqual(L.cleanClass({ series_key: '' }), { series_key: null });
  assert.throws(() => L.cleanClass({ series_key: 'Grand Prix; drop' }), /Unknown series/);
});

test('input checks refuse bad values with readable messages', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.throws(() => L.cleanScore({ entry_id: 'x', round: 'r1' }), /Pick a rider/);
  assert.throws(() => L.cleanScore({ entry_id: id, round: 'r3' }), /Round/);
  assert.throws(() => L.cleanScore({ entry_id: id, round: 'r1' }), /Enter the faults/);
  assert.throws(() => L.cleanScore({ entry_id: id, round: 'r1', faults: -4 }), /Faults/);
  assert.throws(() => L.cleanScore({ entry_id: id, round: 'r1', faults: 0, status: 'drop' }), /Status/);
  assert.deepEqual(L.cleanScore({ entry_id: id, round: 'r1', status: 'eliminated', faults: 12, time_seconds: 40 }),
    { entry_id: id, round: 'r1', status: 'eliminated', faults: null, time_faults: 0, time_seconds: null, reason: null, client_key: null });
  assert.throws(() => L.cleanClass({ event_id: id, name: 'A', class_date: '12/12/2026' }, { create: true }), /YYYY-MM-DD/);
  assert.throws(() => L.cleanClass({ starts_at: '25:00' }), /HH:MM/);
  assert.throws(() => L.cleanClass({ interval_seconds: 5 }), /Interval/);
  assert.throws(() => L.cleanClass({}), /Nothing to change/);
  assert.deepEqual(L.cleanClass({ delay_minutes: '10', starts_at: '09:30' }), { delay_minutes: 10, starts_at: '09:30' });
  assert.throws(() => L.cleanStartList({ entries: [{ rider_name: 'A' }] }), /Row 1: horse is required/);
  assert.deepEqual(L.cleanStartList({ entries: [{ rider_name: ' Ann  Lee ', horse_name: 'Bo' }] }),
    [{ id: null, rider_name: 'Ann Lee', horse_name: 'Bo', scratched: false }]);
});

test('start list refuses the same rider on the same horse twice', () => {
  assert.throws(() => L.cleanStartList({ entries: [{ rider_name: 'Ann Lee', horse_name: 'Bo' }, { rider_name: 'ann  lee', horse_name: 'BO' }] }), /Row 2: ann lee on BO is already/);
  assert.equal(L.cleanStartList({ entries: [{ rider_name: 'Ann Lee', horse_name: 'Bo' }, { rider_name: 'Ann Lee', horse_name: 'Kahu' }] }).length, 2);
});

test('spacedDraw keeps the same rider apart', () => {
  const list = [];
  for (let i = 0; i < 3; i++) list.push({ id: `a${i}`, rider_name: 'Ann Smith' });
  for (let i = 0; i < 2; i++) list.push({ id: `b${i}`, rider_name: 'bob  jones' });
  for (let i = 0; i < 2; i++) list.push({ id: `B${i}`, rider_name: 'Bob Jones' });
  for (let i = 0; i < 10; i++) list.push({ id: `x${i}`, rider_name: `Solo ${i}` });
  for (let run = 0; run < 50; run++) {
    const { order, spacing } = L.spacedDraw(list);
    assert.equal(order.length, list.length);
    assert.equal(new Set(order).size, list.length);
    assert.ok(spacing >= 5, `spacing ${spacing}`);
    const pos = (p) => order.map((id, i) => (id.startsWith(p) ? i : -1)).filter((i) => i >= 0);
    const ann = pos('a');
    for (let i = 1; i < ann.length; i++) assert.ok(ann[i] - ann[i - 1] >= 5);
    const bob = order.map((id, i) => (/^b|^B/.test(id) ? i : -1)).filter((i) => i >= 0);
    assert.equal(bob.length, 4); // case and spaces do not split a rider
  }
});

test('spacedDraw shrinks the gap for a small class and handles one horse each', () => {
  const small = [{ id: 'a1', rider_name: 'A' }, { id: 'a2', rider_name: 'A' }, { id: 'b', rider_name: 'B' }, { id: 'c', rider_name: 'C' }];
  for (let run = 0; run < 30; run++) {
    const { order, spacing } = L.spacedDraw(small);
    assert.equal(order.length, 4);
    assert.ok(spacing >= 3);
  }
  const solo = L.spacedDraw([{ id: 'x', rider_name: 'X' }, { id: 'y', rider_name: 'Y' }]);
  assert.equal(solo.spacing, null);
  assert.deepEqual(L.spacedDraw([]).order, []);
});

test('HC starters are scored but take no place and stay out of the official results', () => {
  const es = entries(3);
  es[0].hc = true;
  const ranked = L.rankEntries('none', es, L.currentScores([s('e1', 'r1', 0, 60), s('e2', 'r1', 4, 70), s('e3', 'r1', 0, 75)]));
  assert.deepEqual(places(ranked), [['e3', 1, 'placed'], ['e2', 2, 'placed'], ['e1', null, 'placed']]);
  const recs = L.officialRecords({ name: '1.10m', class_date: '2027-01-22', format: 'none' }, ranked);
  assert.deepEqual(recs.map((r) => [r.rider_name, r.placing]), [[es[2].rider_name, 1], [es[1].rider_name, 2]]);
});

test('checkReorder: a scorer moves riders still to go, never the ones who went', () => {
  const list = entries(4);
  const fixed = new Set(['e1']);
  const ok = L.checkReorder(list, fixed, { order: [{ id: 'e1' }, { id: 'e3' }, { id: 'e2', scratched: true }, { id: 'e4' }] });
  assert.deepEqual(ok.map((e) => [e.id, e.scratched]), [['e1', false], ['e3', false], ['e2', true], ['e4', false]]);
  assert.throws(() => L.checkReorder(list, fixed, { order: [{ id: 'e2' }, { id: 'e1' }, { id: 'e3' }, { id: 'e4' }] }), /already gone/);
  assert.throws(() => L.checkReorder(list, fixed, { order: [{ id: 'e1', scratched: true }, { id: 'e2' }, { id: 'e3' }, { id: 'e4' }] }), /already gone/);
  assert.throws(() => L.checkReorder(list, fixed, { order: [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }] }), /changed while/);
  assert.throws(() => L.checkReorder(list, fixed, { order: [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }, { id: 'x9' }] }), /changed while/);
  assert.throws(() => L.checkReorder(list, fixed, { order: [{ id: 'e1' }, { id: 'e2' }, { id: 'e2' }, { id: 'e4' }] }), /changed while/);
  assert.throws(() => L.checkReorder(list, fixed, { order: 'nope' }), /must be a list/);
});
