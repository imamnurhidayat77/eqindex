// Unit: live scoring display helpers (paste parser, score text, reorder).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStartList, faultsText, timeText, move, delayText } from '../live.mjs';

test('start list paste: slash, dash, tab and comma, start numbers dropped, bad lines reported', () => {
  const { rows, errors } = parseStartList('1. Ann Lee / Bo Peep\n2) Tom Ray - Kahu\nSam\tNZPH Zip\n\nJo Smith, Tui\nOnlyOneName');
  assert.deepEqual(rows, [
    { rider_name: 'Ann Lee', horse_name: 'Bo Peep' }, { rider_name: 'Tom Ray', horse_name: 'Kahu' },
    { rider_name: 'Sam', horse_name: 'NZPH Zip' }, { rider_name: 'Jo Smith', horse_name: 'Tui' },
  ]);
  assert.deepEqual(errors, ['Line 6: write "Rider / Horse"']);
});

test('score text', () => {
  assert.equal(faultsText({ status: 'finished', faults: 4, time_faults: 0 }), '4');
  assert.equal(faultsText({ status: 'finished', faults: 4, time_faults: 1 }), '5 (4+1)');
  assert.equal(faultsText({ status: 'eliminated' }), 'E');
  assert.equal(faultsText(null), '');
  assert.equal(timeText({ status: 'finished', time_seconds: 70.1 }), '70.10');
  assert.equal(timeText({ status: 'retired', time_seconds: 70.1 }), '');
});

test('reorder and delay text', () => {
  assert.deepEqual(move([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(move([1, 2, 3], 0, -1), [1, 2, 3]);
  assert.equal(delayText(0), 'On time');
  assert.equal(delayText(15), 'Running 15 min late');
  assert.equal(delayText(75), 'Running 1 h 15 min late');
  assert.equal(delayText(-5), 'Running 5 min early');
});

test('money and dollar input', async () => {
  const { money, toCents } = await import('../live.mjs');
  assert.equal(money(4500), 'NZ$45.00');
  assert.equal(money(0), 'Free');
  assert.equal(toCents('45.5'), 4550);
  assert.equal(toCents('$30'), 3000);
  assert.equal(toCents(''), null);
  assert.ok(Number.isNaN(toCents('abc')));
});

test('dayArenas groups by day then arena, heightLimit and placesText', async () => {
  const { dayArenas, heightLimit, placesText } = await import('../live.mjs');
  const rows = [
    { id: 1, class_date: '2027-01-10', ring: 'Main', class_no: 1 },
    { id: 2, class_date: '2027-01-10', ring: 'Arena 2', class_no: 2 },
    { id: 3, class_date: '2027-01-10', ring: 'Main', class_no: 3 },
    { id: 4, class_date: '2027-01-11', ring: null, class_no: 4 },
  ];
  const d = dayArenas(rows);
  assert.equal(d.length, 2);
  assert.deepEqual(d[0].arenas.map((a) => [a.ring, a.rows.map((r) => r.id)]), [['Main', [1, 3]], ['Arena 2', [2]]]);
  assert.equal(d[1].arenas[0].ring, '');
  const extras = [{ id: 'a', max_height_cm: 110 }, { id: 'b', max_height_cm: 100, required: true }, { id: 'c', max_height_cm: null }];
  assert.equal(heightLimit(extras, new Set()), 100);
  assert.equal(heightLimit(extras.slice(0, 1), new Set(['a'])), 110);
  assert.equal(heightLimit(extras.slice(0, 1), new Set()), null);
  assert.equal(placesText(null), '');
  assert.equal(placesText(0), 'Full');
  assert.equal(placesText(1), '1 place left');
});

test('mergeShows: live first, then soonest; entry status joined by id', async () => {
  const { mergeShows, opensLater } = await import('../live.mjs');
  const out = mergeShows(
    [{ id: 'a', name: 'A', date_start: '2027-01-20' }, { id: 'b', name: 'B', date_start: '2027-01-10' }],
    [{ id: 'a', name: 'A', date_start: '2027-01-20', opens_at: null, closes_at: '2027-01-15T04:00:00Z' }],
    [{ event_id: 'c', event_name: 'C', class_date: '2027-01-05', status: 'live' }, { event_id: 'd', event_name: 'D', status: 'official' }],
  );
  assert.deepEqual(out.map((s) => s.id), ['c', 'b', 'a']);
  assert.equal(out[2].entry.closes_at, '2027-01-15T04:00:00Z');
  assert.equal(opensLater({ entry: { opens_at: '2027-01-01T00:00:00Z' } }, Date.parse('2026-12-01')), true);
  assert.equal(opensLater({ entry: { opens_at: null } }), false);
});
