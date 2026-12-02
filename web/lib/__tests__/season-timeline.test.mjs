import test from 'node:test';
import assert from 'node:assert/strict';
import { resultOf, monthGroups, hasSeveralPartners, heightTrend, placeLabel } from '../season-timeline.mjs';

test('resultOf tells clear, double clear, faults and non-finish apart', () => {
  assert.equal(resultOf({ clear_round: true }).kind, 'clear');
  assert.equal(resultOf({ clear_round: true, jumpoff_faults: 0 }).kind, 'double');
  assert.equal(resultOf({ clear_round: true, jumpoff_faults: 4 }).kind, 'clear');
  assert.deepEqual(resultOf({ clear_round: false, total_faults: 8, status: 'finished' }),
    { kind: 'faults', code: '8', label: '8 faults' });
  assert.equal(resultOf({ clear_round: false, total_faults: 0, status: 'retired' }).code, 'R');
  assert.equal(resultOf({ clear_round: false, total_faults: null, status: 'eliminated' }).code, 'E');
  assert.equal(resultOf({ clear_round: false, total_faults: null }).kind, 'none');
});

test('monthGroups groups consecutive rounds by month', () => {
  const g = monthGroups([
    { class_date: '2026-09-19' }, { class_date: '2026-09-26' }, { class_date: '2026-10-22' },
  ]);
  assert.deepEqual(g.map((x) => [x.label, x.start, x.count]), [['Sep', 0, 2], ['Oct', 2, 1]]);
});

test('partner row shows only with more than one partner', () => {
  assert.equal(hasSeveralPartners([{ rider: 'Lucy Ivory' }, { rider: 'lucy ivory ' }], 'rider'), false);
  assert.equal(hasSeveralPartners([{ rider: 'Lucy Ivory' }, { rider: 'Sam Lee' }], 'rider'), true);
});

test('heightTrend maps highest to top and keeps gaps', () => {
  assert.deepEqual(heightTrend([{ height_cm: 130 }, { height_cm: 150 }, {}, { height_cm: 140 }]), [1, 0, null, 0.5]);
  assert.deepEqual(heightTrend([{ height_cm: 130 }]), [null]);
});

test('placeLabel falls back to a dash', () => {
  assert.equal(placeLabel({ finish_place: 3 }), '3');
  assert.equal(placeLabel({ finish_place: null }), '–');
});
