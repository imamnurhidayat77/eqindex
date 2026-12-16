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
  assert.deepEqual(podiumOrder(['a']), [null, 'a', null]);
});

test('hero picks an open day over a closed one, soonest first', () => {
  const days = [{ game_date: '2026-12-16', open_classes: 0 }, { game_date: '2026-12-19', open_classes: 6 }, { game_date: '2026-12-18', open_classes: 2 }];
  assert.deepEqual(heroOrder(days).map((d) => d.game_date), ['2026-12-18', '2026-12-19', '2026-12-16']);
});

test('pick hint walks the player through five picks, the crown, then lock in', async () => {
  const { pickHint } = await import('../pix6-app.mjs');
  assert.equal(pickHint({ picks: [], white_knight: null }), 'Pick 5 more horses');
  assert.equal(pickHint({ picks: ['a', 'b', 'c', 'd'], white_knight: 'a' }), 'Pick 1 more horse');
  assert.match(pickHint({ picks: ['a', 'b', 'c', 'd', 'e'], white_knight: null }), /Crown/);
  assert.match(pickHint({ picks: ['a', 'b', 'c', 'd', 'e'], white_knight: 'a' }), /Lock it in/);
});

test('share summary has the total, the place and only scored class points', async () => {
  const { shareSummary, dayIsLive } = await import('../pix6-app.mjs');
  const view = {
    event: { name: 'Takapoto' }, date: '2027-01-22',
    classes: [
      { status: 'scored', mine: { final: { points: 18 } } },
      { status: 'locked', mine: { final: { points: 0 } } },
      { status: 'open', mine: null },
    ],
    leaderboard: [{ rank: 1 }, { rank: 2, shared: true, total: 18, me: true }],
  };
  const s = shareSummary(view, view.leaderboard[1]);
  assert.equal(s.total, 18);
  assert.equal(s.place, '=2');
  assert.equal(s.players, 2);
  assert.deepEqual(s.classes.map((c) => c.points), [18, null, null]);
  assert.equal(dayIsLive(view.classes), true);
  assert.equal(dayIsLive([{ status: 'scored' }]), false);
});

test('form messages replace the browser bubble with plain words', async () => {
  const { fieldMessage } = await import('../pix6-validation.mjs');
  assert.equal(fieldMessage({ valueMissing: true }, { label: 'Email address' }), 'Email address is required.');
  assert.match(fieldMessage({ typeMismatch: true }, { label: 'Email address', type: 'email' }), /valid email/);
  assert.equal(fieldMessage({ tooShort: true }, { label: 'Password', minLength: 10 }), 'Password needs at least 10 characters.');
});
