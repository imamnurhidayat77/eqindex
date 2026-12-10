// Unit: live scoring display helpers (paste parser, score text, reorder).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStartList, faultsText, timeText, move, delayText, shiftTime, delayShort, moveTo, refundEstimate, ringLabel } from '../live.mjs';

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

test('dayArenas groups by day then arena, and placesText', async () => {
  const { dayArenas, placesText } = await import('../live.mjs');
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
  assert.equal(placesText(null), '');
  assert.equal(placesText(0), 'Full');
  assert.equal(placesText(1), '1 place left');
});

test('mergeShows: live first, then soonest; entry status joined by id', async () => {
  const { mergeShows, opensLater, liveOrEntry } = await import('../live.mjs');
  const out = mergeShows(
    [{ id: 'a', name: 'A', date_start: '2027-01-20' }, { id: 'b', name: 'B', date_start: '2027-01-10' }],
    [{ id: 'a', name: 'A', date_start: '2027-01-20', opens_at: null, closes_at: '2027-01-15T04:00:00Z' }],
    [{ event_id: 'c', event_name: 'C', class_date: '2027-01-05', status: 'live' }, { event_id: 'd', event_name: 'D', status: 'official' }],
  );
  assert.deepEqual(out.map((s) => s.id), ['c', 'b', 'a']);
  assert.equal(out[2].entry.closes_at, '2027-01-15T04:00:00Z');
  assert.deepEqual(liveOrEntry(out).map((s) => s.id), ['c', 'a']);
  assert.equal(opensLater({ entry: { opens_at: '2027-01-01T00:00:00Z' } }, Date.parse('2026-12-01')), true);
  assert.equal(opensLater({ entry: { opens_at: null } }), false);
});

test('entryTotal: HC fee, late fee per class, extras and the office fee once', async () => {
  const { entryTotal, classFee } = await import('../live.mjs');
  const classes = [{ id: 'a', entry_fee_cents: 4000, hc_fee_cents: 6000 }, { id: 'b', entry_fee_cents: 3000, hc_fee_cents: null }];
  const extras = [{ id: 'x', price_cents: 15000, required: true }, { id: 'y', price_cents: 500 }];
  const base = { classes, extras, pickedExtras: new Set(), settings: { office_fee_cents: 1500, late_fee_cents: 2000 } };
  assert.equal(entryTotal({ ...base, picked: new Set(), hc: new Set(), late: false }).total, 0);
  assert.equal(entryTotal({ ...base, picked: new Set(['a', 'b']), hc: new Set(), late: false }).total, 4000 + 3000 + 15000 + 1500);
  assert.equal(entryTotal({ ...base, picked: new Set(['a']), hc: new Set(['a']), late: true }).total, 6000 + 2000 + 15000 + 1500);
  assert.equal(classFee(classes[1], { hc: true }), 3000);
});

test('refundLines: plain sentences for the policy', async () => {
  const { refundLines } = await import('../live.mjs');
  assert.deepEqual(refundLines({ closes_at: 'x', before_pct: 100, after_pct: 50, note: 'Vet certificate = full refund.' }, 1500), [
    'Full refund of class fees if you scratch before entries close.', '50% of class fees back if you scratch after entries close.',
    'The office fee is not refunded.', 'Vet certificate = full refund.',
  ]);
  assert.deepEqual(refundLines({ closes_at: 'x', before_pct: 0, after_pct: 0 }), ['No refund if you scratch before entries close.', 'No refund if you scratch after entries close.']);
});

test('shiftTime moves a clock time and wraps', () => {
  assert.equal(shiftTime('13:00', 5), '13:05');
  assert.equal(shiftTime('13:00', -15), '12:45');
  assert.equal(shiftTime('23:50', 20), '00:10');
  assert.equal(shiftTime('', 5), '');
});

test('delayShort labels', () => {
  assert.equal(delayShort(0), 'On time');
  assert.equal(delayShort(5), '+5 min');
  assert.equal(delayShort(-10), '−10 min');
});

test('moveTo drags one item to a new place', () => {
  assert.deepEqual(moveTo(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveTo(['a', 'b', 'c', 'd'], 3, 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moveTo(['a', 'b'], 0, 5), ['a', 'b']);
});

test('refundEstimate follows the policy before and after closing', () => {
  const policy = { closes_at: '2027-01-15T00:00:00Z', before_pct: 100, after_pct: 50 };
  assert.equal(refundEstimate(4500, policy, Date.parse('2027-01-01')), 4500);
  assert.equal(refundEstimate(4500, policy, Date.parse('2027-01-20')), 2250);
  assert.equal(refundEstimate(4500, null), 4500);
});

test('cardFee: percent plus fixed, rounded up, nothing on a free entry', async () => {
  const { cardFee } = await import('../live.mjs');
  assert.equal(cardFee(15000, { card_fee_pct: 3, card_fee_fixed_cents: 30 }), 480);
  assert.equal(cardFee(0, { card_fee_pct: 3, card_fee_fixed_cents: 30 }), 0);
  assert.equal(cardFee(5000, undefined), 0);
});

test('schedule: prize line in dollars like Equipe, arena start from its earliest class', async () => {
  const { prizeLine, arenaStart } = await import('../live.mjs');
  assert.equal(prizeLine([100000, 75000, 55000]), '$1,000, 750, 550');
  assert.equal(prizeLine([2050]), '$20.50');
  assert.equal(prizeLine([]), '');
  assert.equal(arenaStart([{ starts_at: '10:00' }, { starts_at: '08:30' }, { starts_at: null }]), '8:30am');
  assert.equal(arenaStart([{ starts_at: '12:05' }]), '12:05pm');
  assert.equal(arenaStart([{ starts_at: null }]), '');
});

import { groupByShow, liveLabelKey, LIVE_LABELS, matchesRider } from '../live.mjs';

test('groupByShow: one list per show by day, a show with a live class first', () => {
  const rows = [
    { id: 1, event_id: 'a', event_name: 'A', class_date: '2027-01-22', status: 'official' },
    { id: 2, event_id: 'a', event_name: 'A', class_date: '2027-01-23', status: 'scheduled' },
    { id: 3, event_id: 'b', event_name: 'B', class_date: '2027-01-23', status: 'live' },
    { id: 4, event_id: 'a', event_name: 'A', class_date: '2027-01-23', status: 'scheduled' },
  ];
  const g = groupByShow(rows);
  assert.deepEqual(g.map((s) => s.id), ['b', 'a']);
  const a = g[1];
  assert.deepEqual(a.days.map((d) => [d.date, d.rows.map((r) => r.id)]), [['2027-01-22', [1]], ['2027-01-23', [2, 4]]]);
});

test('class labels use Charles words', () => {
  assert.equal(LIVE_LABELS[liveLabelKey('live')], 'Live');
  assert.equal(LIVE_LABELS[liveLabelKey('official')], 'Completed');
  assert.equal(LIVE_LABELS[liveLabelKey('scheduled')], 'Coming Soon');
  assert.equal(LIVE_LABELS[liveLabelKey('anything')], 'Coming Soon');
});

test('matchesRider: every word must match rider or horse, any case', () => {
  const r = { rider_name: 'Jane Smith', horse_name: 'Blue Moon' };
  assert.equal(matchesRider(r, 'jane moon'), true);
  assert.equal(matchesRider(r, 'JANE blue'), true);
  assert.equal(matchesRider(r, 'jane red'), false);
  assert.equal(matchesRider(r, ''), true);
});

test('showLinks: entry window, class live now and live-page presence per show', async () => {
  const { showLinks } = await import('../live.mjs');
  const entries = [{ id: 'a', opens_at: null, closes_at: '2027-01-20T04:00:00Z', open_classes: 6 }];
  const live = [
    { id: 'c1', event_id: 'a', status: 'official', name: '1.10m' },
    { id: 'c2', event_id: 'a', status: 'live', name: '1.20m' },
    { id: 'c3', event_id: 'b', status: 'scheduled', name: '1.30m' },
  ];
  assert.deepEqual(showLinks('a', entries, live), {
    entry: { opens_at: null, closes_at: '2027-01-20T04:00:00Z', open_classes: 6 },
    live: { id: 'c2', name: '1.20m' },
    onLive: true,
  });
  assert.deepEqual(showLinks('b', entries, live), { entry: null, live: null, onLive: true });
  assert.deepEqual(showLinks('z', entries, live), { entry: null, live: null, onLive: false });
  assert.deepEqual(showLinks('z'), { entry: null, live: null, onLive: false });
});

test('ringLabel names the ring like the organiser programme', () => {
  assert.equal(ringLabel(null), 'Main arena');
  assert.equal(ringLabel('  '), 'Main arena');
  assert.equal(ringLabel('2'), 'Ring 2');
  assert.equal(ringLabel(' Grass ring '), 'Grass ring');
});
