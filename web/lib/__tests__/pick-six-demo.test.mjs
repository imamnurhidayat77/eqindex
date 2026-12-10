import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_CLASSES, demoView, emptyDemo, saveEntry } from '../pick-six-demo.mjs';
import { blockedReason } from '../pick-six.mjs';

// Deterministic draws: always the first option.
const first = () => 0;

test('demo classes: six classes, ten starters, no horse twice, some riders with two horses', () => {
  assert.equal(DEMO_CLASSES.length, 6);
  for (const c of DEMO_CLASSES) {
    assert.equal(c.starters.length, 10);
    assert.equal(new Set(c.starters.map((s) => s.horse_name)).size, 10);
    const riders = c.starters.map((s) => s.rider_name);
    assert.ok(riders.some((r) => riders.filter((x) => x === r).length === 2));
    assert.ok(riders.every((r) => riders.filter((x) => x === r).length <= 2));
  }
});

test('a draft stays open; submitting runs the class and scores me and five sample players', () => {
  const c = DEMO_CLASSES[0];
  const picks = [];
  for (const s of c.starters) if (picks.length < 5 && !blockedReason(s, picks, c.starters)) picks.push(s.id);
  let state = saveEntry(emptyDemo(), c.id, { picks, white_knight: picks[0], submit: false }, first);
  let v = demoView(state, '2026-12-11');
  assert.equal(v.classes[0].status, 'open');
  assert.equal(v.leaderboard.length, 0);
  state = saveEntry(state, c.id, { picks, white_knight: picks[0], submit: true }, first);
  v = demoView(state, '2026-12-11');
  assert.equal(v.classes[0].status, 'scored');
  assert.equal(v.final, false);
  const mine = v.classes[0].mine.final;
  assert.equal(mine.horses.length, 6);
  const dark = mine.horses.find((h) => h.dark_horse);
  assert.ok(dark && !picks.includes(dark.entry_id));
  assert.equal(mine.points, mine.horses.reduce((n, h) => n + h.points, 0));
  const wk = mine.horses.find((h) => h.white_knight);
  assert.equal(wk.points, ([10, 8, 6, 4, 2, 1][wk.place - 1] || 0) * 2);
  assert.equal(v.leaderboard.length, 6);
  assert.equal(v.leaderboard.filter((r) => r.me).length, 1);
  assert.ok(v.leaderboard.filter((r) => !r.me).every((r) => r.name.endsWith('(sample)')));
  // Ranks follow totals.
  for (let i = 1; i < v.leaderboard.length; i++) assert.ok(v.leaderboard[i - 1].total >= v.leaderboard[i].total);
});
