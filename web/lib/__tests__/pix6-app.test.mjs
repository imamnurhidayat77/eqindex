import test from 'node:test';
import assert from 'node:assert/strict';
import { countdownText, dayPhase, heroOrder, nzEpoch, podiumOrder } from '../pix6-app.mjs';

test('NZ wall time converts with daylight saving (NZDT +13, NZST +12)', () => {
  assert.equal(new Date(nzEpoch('2027-01-22', '09:30')).toISOString(), '2027-01-21T20:30:00.000Z');
  assert.equal(new Date(nzEpoch('2027-06-10', '09:30')).toISOString(), '2027-06-09T21:30:00.000Z');
});

test('countdown reads days, hours or mm:ss', () => {
  assert.equal(countdownText(2 * 86400e3 + 4 * 3600e3 + 5000), '2d 4h');
  assert.equal(countdownText(3 * 3600e3 + 5 * 60e3), '3h 05m');
  assert.equal(countdownText(12 * 60e3 + 9e3), '12:09');
  assert.equal(countdownText(-5), '00:00');
});

test('day phase: soon before the first class, live while classes are open, else closed', () => {
  const day = { game_date: '2027-01-22', first_start: '09:30', open_classes: 6 };
  const start = nzEpoch('2027-01-22', '09:30');
  assert.deepEqual(dayPhase(day, start - 60e3), { phase: 'soon', msLeft: 60e3 });
  assert.equal(dayPhase(day, start + 60e3).phase, 'live');
  assert.equal(dayPhase({ ...day, open_classes: 0 }, start - 60e3).phase, 'closed');
  assert.equal(dayPhase({ ...day, first_start: null }, start).phase, 'live');
});

test('podium shows 2nd, 1st, 3rd and copes with fewer players', () => {
  assert.deepEqual(podiumOrder(['a', 'b', 'c', 'd']), ['b', 'a', 'c']);
  assert.deepEqual(podiumOrder(['a']), ['a']);
});

test('hero picks an open day over a closed one, soonest first', () => {
  const days = [{ game_date: '2026-12-16', open_classes: 0 }, { game_date: '2026-12-19', open_classes: 6 }, { game_date: '2026-12-18', open_classes: 2 }];
  assert.deepEqual(heroOrder(days).map((d) => d.game_date), ['2026-12-18', '2026-12-19', '2026-12-16']);
});
