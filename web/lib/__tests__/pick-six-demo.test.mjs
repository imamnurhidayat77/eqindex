import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_CLASSES, demoView, emptyDemo, revealDemo, saveEntry } from '../pick-six-demo.mjs';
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

const teamFor = (c) => {
  const picks = [];
  for (const s of c.starters) if (picks.length < 5 && !blockedReason(s, picks, c.starters)) picks.push(s.id);
  return { picks, white_knight: picks[0] };
};
const confirmAll = (state, classes = DEMO_CLASSES) => classes.reduce((st, c) => saveEntry(st, c.id, { ...teamFor(c), submit: true }), state);

test('confirming a class only marks it picked: no result, points or leaderboard before reveal', () => {
  const c = DEMO_CLASSES[0];
  let state = saveEntry(emptyDemo(), c.id, { ...teamFor(c), submit: false });
  let v = demoView(state, '2026-12-13');
  assert.equal(v.classes[0].mine.submitted, false);
  assert.equal(v.reveal.picked, 0);
  state = saveEntry(state, c.id, { ...teamFor(c), submit: true });
  v = demoView(state, '2026-12-13');
  assert.equal(v.classes[0].status, 'open');
  assert.equal(v.classes[0].mine.submitted, true);
  assert.equal(v.classes[0].mine.final, null);
  assert.deepEqual(v.reveal, { picked: 1, total: 6, done: false });
  assert.equal(v.leaderboard.length, 0);
  // Revealing with 1/6 picked does nothing.
  assert.equal(demoView(revealDemo(state, first), '2026-12-13').reveal.done, false);
});

test('a confirmed team can still be edited and stays confirmed', () => {
  const c = DEMO_CLASSES[0];
  const team = teamFor(c);
  let state = saveEntry(emptyDemo(), c.id, { ...team, submit: true });
  state = saveEntry(state, c.id, { picks: team.picks, white_knight: team.picks[1], submit: true });
  const mine = demoView(state, '2026-12-13').classes[0].mine;
  assert.equal(mine.white_knight, team.picks[1]);
  assert.equal(mine.submitted, true);
});

test('reveal with all six picked runs every class and scores me and five sample players', () => {
  const picked = confirmAll(emptyDemo());
  assert.equal(demoView(picked, '2026-12-13').reveal.picked, 6);
  const v = demoView(revealDemo(picked, first), '2026-12-13');
  assert.equal(v.reveal.done, true);
  assert.equal(v.final, true);
  assert.ok(v.classes.every((c) => c.status === 'scored'));
  const c = DEMO_CLASSES[0];
  const mine = v.classes[0].mine.final;
  assert.equal(mine.horses.length, 6);
  const dark = mine.horses.find((h) => h.dark_horse);
  assert.ok(dark && !teamFor(c).picks.includes(dark.entry_id));
  assert.equal(mine.points, mine.horses.reduce((n, h) => n + h.points, 0));
  const wk = mine.horses.find((h) => h.white_knight);
  assert.equal(wk.points, ([10, 8, 6, 4, 2, 1][wk.place - 1] || 0) * 2);
  assert.equal(v.leaderboard.length, 6);
  assert.equal(v.leaderboard.filter((r) => r.me).length, 1);
  assert.ok(v.leaderboard.filter((r) => !r.me).every((r) => r.name.endsWith('(sample)')));
  assert.equal(v.leaderboard.find((r) => r.me).total, v.classes.reduce((n, x) => n + x.mine.final.points, 0));
  for (let i = 1; i < v.leaderboard.length; i++) assert.ok(v.leaderboard[i - 1].total >= v.leaderboard[i].total);
});

test('old saved state (a class already run on confirm) counts as picked, result hidden until reveal', () => {
  const c = DEMO_CLASSES[0];
  const old = { classes: { [c.id]: { ...teamFor(c), result: { places: {}, mine: {}, samples: [] } } } };
  const v = demoView(old, '2026-12-13');
  assert.equal(v.classes[0].status, 'open');
  assert.equal(v.classes[0].mine.submitted, true);
  assert.equal(v.leaderboard.length, 0);
  assert.equal(v.reveal.picked, 1);
  const done = demoView(revealDemo(confirmAll(old, DEMO_CLASSES.slice(1)), first), '2026-12-13');
  assert.equal(done.reveal.done, true);
  assert.equal(done.classes[0].mine.final.horses.length, 6);
  // Garbage in storage never crashes.
  assert.equal(demoView({ classes: { x: null, [c.id]: { picks: 'bad' } } }, '2026-12-13').reveal.picked, 0);
  assert.equal(demoView({}, '2026-12-13').reveal.picked, 0);
});

test('demo horses carry made-up form: same numbers for the same horse, percentages in range', async () => {
  const { DEMO_CLASSES } = await import('../pick-six-demo.mjs');
  const byHorse = new Map();
  for (const s of DEMO_CLASSES.flatMap((c) => c.starters)) {
    assert.ok(s.form.classes > 0 && s.form.clear_pct >= 0 && s.form.clear_pct <= 100);
    for (const v of Object.values(s.form.divisions)) assert.ok(v === null || (v >= 0 && v <= 100));
    if (byHorse.has(s.horse_name)) assert.deepEqual(s.form, byHorse.get(s.horse_name));
    byHorse.set(s.horse_name, s.form);
  }
});
