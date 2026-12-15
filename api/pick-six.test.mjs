// Unit: Pick Six rules (Charles' build plan 2026-12-10, "Ready when" checks). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('./src/lib/pickSix.js');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// 12 starters, riders A..F with two horses each (rider of horse n = floor((n-1)/2)).
const RIDERS = ['Amy Ash', 'Ben Bell', 'Cat Cole', 'Dan Dee', 'Eve Ely', 'Fay Fox'];
const startList = (n = 12) => Array.from({ length: n }, (_, i) => ({
  id: id(i + 1), horse_name: `Horse ${i + 1}`, rider_name: RIDERS[Math.floor(i / 2) % RIDERS.length], scratched: false, hc: false,
}));
const first = () => 0;
const last = (n) => n - 1;

test('a valid five with a White Knight passes; a third horse from the same rider is rejected', () => {
  const es = startList();
  const entry = P.cleanEntry({ picks: [id(1), id(3), id(5), id(7), id(9)], white_knight: id(3), submit: true });
  assert.deepEqual(P.checkLineup(entry, es), []);
  // Rider Amy Ash rides 1 and 2; give her a third horse.
  const extra = [...es, { id: id(20), horse_name: 'Horse 20', rider_name: 'amy  ash', scratched: false, hc: false }];
  const three = P.cleanEntry({ picks: [id(1), id(2), id(20), id(7), id(9)], white_knight: id(1), submit: true });
  assert.match(P.checkLineup(three, extra).join(' '), /rides more than 2/);
});

test('submit needs exactly five distinct horses and a White Knight among them', () => {
  const es = startList();
  assert.throws(() => P.cleanEntry({ picks: [id(1), id(1)], submit: true }), /once/);
  assert.throws(() => P.cleanEntry({ picks: [id(1), id(2), id(3), id(4), id(5), id(6)] }), /at most 5/);
  assert.throws(() => P.cleanEntry({ picks: [id(1)], white_knight: id(2) }), /White Knight must be one/);
  const four = P.cleanEntry({ picks: [id(1), id(3), id(5), id(7)], white_knight: id(1), submit: true });
  assert.match(P.checkLineup(four, es).join(' '), /Pick 5 horses/);
  const noWk = P.cleanEntry({ picks: [id(1), id(3), id(5), id(7), id(9)], submit: true });
  assert.match(P.checkLineup(noWk, es).join(' '), /White Knight/);
  // A draft may be incomplete.
  assert.deepEqual(P.checkLineup({ ...four, submit: false }, es), []);
});

test('scratched horse: flagged on submit, allowed to sit in a draft', () => {
  const es = startList();
  es[0].scratched = true;
  const e = P.cleanEntry({ picks: [id(1), id(3), id(5), id(7), id(9)], white_knight: id(1), submit: true });
  assert.match(P.checkLineup(e, es).join(' '), /Horse 1 is scratched/);
  assert.deepEqual(P.checkLineup({ ...e, submit: false }, es), []);
});

test('a scratched White Knight passes double points to its random replacement', () => {
  const es = startList();
  es[2].scratched = true; // Horse 3 = White Knight
  const entry = { picks: [id(1), id(3), id(5), id(7), id(9)], white_knight: id(3), names: { [id(3)]: 'Horse 3' } };
  const final = P.resolveLineup(entry, P.eligible(es), first);
  const wk = final.picks.find((p) => p.white_knight);
  assert.notEqual(wk.entry_id, id(3));
  assert.equal(wk.replaced.horse_name, 'Horse 3');
  assert.equal(final.picks.length, 5);
  // Replacement wins: 20 points as White Knight.
  const places = new Map([[wk.entry_id, 1]]);
  assert.equal(P.scoreLineup(final, places).points, 20);
});

test('Dark Horse is never already in the lineup and respects the rider limit', () => {
  const es = startList();
  const entry = { picks: [id(1), id(2), id(3), id(5), id(7)], white_knight: id(1) };
  for (const rnd of [first, last, (n) => Math.floor(n / 2)]) {
    const final = P.resolveLineup(entry, P.eligible(es), rnd);
    const ids = final.picks.map((p) => p.entry_id);
    assert.ok(final.dark_horse);
    assert.ok(!ids.includes(final.dark_horse.entry_id));
    // Amy Ash already rides two (1 and 2): the draw never adds her.
    assert.notEqual(final.dark_horse.rider_name, 'Amy Ash');
    assert.equal(final.dark_horse.white_knight, false);
  }
});

test('two players with identical picks draw independently (same or different Dark Horse)', () => {
  const es = P.eligible(startList());
  const entry = { picks: [id(1), id(3), id(5), id(7), id(9)], white_knight: id(1) };
  const a = P.resolveLineup(entry, es, first);
  const b = P.resolveLineup(entry, es, last);
  const c = P.resolveLineup(entry, es, first);
  assert.notEqual(a.dark_horse.entry_id, b.dark_horse.entry_id);
  assert.equal(a.dark_horse.entry_id, c.dark_horse.entry_id);
});

test('no horse left that fits: the slot stays empty and scores zero', () => {
  // Five starters only, one scratched: the gap cannot be filled, no Dark Horse either.
  const es = startList(5);
  es[4].scratched = true;
  const entry = { picks: es.map((e) => e.id), white_knight: id(5) };
  const final = P.resolveLineup(entry, P.eligible(es), first);
  assert.equal(final.picks.filter((p) => p.entry_id === null).length, 1);
  assert.equal(final.dark_horse, null);
  assert.equal(P.scoreLineup(final, new Map([[id(1), 1]])).points, 10);
});

test("Charles' example scores 26: White Knight 3rd, Dark Horse 4th, another pick wins", () => {
  const final = {
    picks: [
      { entry_id: 'wk', white_knight: true }, { entry_id: 'win', white_knight: false },
      { entry_id: 'x1' }, { entry_id: 'x2' }, { entry_id: 'x3' },
    ],
    dark_horse: { entry_id: 'dark', white_knight: false, dark_horse: true },
  };
  const places = new Map([['wk', 3], ['dark', 4], ['win', 1], ['x1', 9], ['x2', 7]]);
  assert.equal(P.scoreLineup(final, places).points, 26);
  // Scoring the same result twice gives the same score.
  assert.equal(P.scoreLineup(final, places).points, 26);
});

test('points table: 10 8 6 4 2 1, White Knight doubles, outside top six or unplaced = 0', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, null].map((p) => P.pointsFor(p)), [10, 8, 6, 4, 2, 1, 0, 0]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((p) => P.pointsFor(p, true)), [20, 16, 12, 8, 4, 2, 0]);
});

test('status: open, locked, scored, cancelled; lock when the class starts', () => {
  assert.equal(P.playerStatus({}, { status: 'scheduled' }), 'open');
  assert.equal(P.playerStatus({ locked_at: 'x' }, { status: 'live' }), 'locked');
  assert.equal(P.playerStatus({ locked_at: 'x' }, { status: 'official' }), 'scored');
  assert.equal(P.playerStatus({ locked_at: 'x', cancelled_at: 'y' }, { status: 'official' }), 'cancelled');
  assert.equal(P.shouldLock({}, { status: 'scheduled' }), false);
  assert.equal(P.shouldLock({}, { status: 'scheduled', current_entry_id: 'e' }), true);
  assert.equal(P.shouldLock({}, { status: 'live' }), true);
  assert.equal(P.shouldLock({ locked_at: 'x' }, { status: 'live' }), false);
});

const lineup = (ids, wk) => ({ picks: ids.map((e) => ({ entry_id: e, white_knight: e === wk })), dark_horse: null });

test('leaderboard: totals, missed entries, cancelled class, corrected result without double counting', () => {
  const classes = [
    { id: 'c1', status: 'scored', places: new Map([['a', 1], ['b', 2]]) },
    { id: 'c2', status: 'cancelled', places: null },
    { id: 'c3', status: 'locked', places: null },
  ];
  const entries = [
    { user_id: 'u1', name: 'One', live_class_id: 'c1', final: lineup(['a', 'x'], 'a') }, // 20
    { user_id: 'u1', name: 'One', live_class_id: 'c2', final: lineup(['a'], 'a') }, // cancelled: 0
    { user_id: 'u2', name: 'Two', live_class_id: 'c1', final: lineup(['b'], 'x') }, // 8
    { user_id: 'u3', name: 'Three', live_class_id: 'c3', final: lineup(['a'], 'a') }, // not scored yet: 0
  ];
  const rows = P.leaderboard(classes, entries);
  assert.deepEqual(rows.map((r) => [r.name, r.total, r.rank]), [['One', 20, 1], ['Two', 8, 2], ['Three', 0, 3]]);
  // Officials correct c1: b now wins. Recalculating gives the new standings, no points added twice.
  classes[0].places = new Map([['b', 1], ['a', 2]]);
  const again = P.leaderboard(classes, entries);
  assert.deepEqual(again.map((r) => [r.name, r.total]), [['One', 16], ['Two', 10], ['Three', 0]]);
});

test('ties: most firsts, then most seconds, then a shared placing; a horse counts once', () => {
  const classes = [{ id: 'c1', status: 'scored', places: new Map([['w', 1], ['s', 2], ['t', 3], ['f', 4], ['s2', 2]]) }];
  const entries = [
    { user_id: 'u1', name: 'Alpha', live_class_id: 'c1', final: lineup(['w'], null) }, // 10, firsts 1
    { user_id: 'u2', name: 'Bravo', live_class_id: 'c1', final: lineup(['s', 'f'], null) }, // 8 + 4 = 12
    { user_id: 'u3', name: 'Charlie', live_class_id: 'c1', final: lineup(['t', 'f'], null) }, // 6+4 = 10, firsts 0
    { user_id: 'u4', name: 'Delta', live_class_id: 'c1', final: lineup(['t', 'f'], null) }, // same as Charlie
  ];
  const rows = P.leaderboard(classes, entries);
  assert.deepEqual(rows.map((r) => [r.name, r.total, r.rank, r.shared]),
    [['Bravo', 12, 1, false], ['Alpha', 10, 2, false], ['Charlie', 10, 3, true], ['Delta', 10, 3, true]]);
  // Dark Horse counts in the tiebreaker, once per horse.
  const dark = { picks: [{ entry_id: 'w', white_knight: false }], dark_horse: { entry_id: 'w', dark_horse: true } };
  const r2 = P.leaderboard(classes, [{ user_id: 'u5', name: 'Echo', live_class_id: 'c1', final: dark }]);
  assert.equal(r2[0].firsts, 1);
});

test('day is final only when all six classes are scored or cancelled', () => {
  assert.equal(P.dayFinal(['scored', 'scored', 'cancelled', 'scored', 'scored', 'scored']), true);
  assert.equal(P.dayFinal(['scored', 'locked', 'cancelled', 'scored', 'scored', 'scored']), false);
  assert.equal(P.dayFinal(['scored']), false);
});

test('selection: at most six distinct classes; leaderboard names are first name + initial', () => {
  assert.throws(() => P.cleanSelection({ class_ids: Array.from({ length: 7 }, (_, i) => id(i)) }), /at most 6/);
  assert.throws(() => P.cleanSelection({ class_ids: [id(1), id(1)] }), /once/);
  assert.deepEqual(P.cleanSelection({ class_ids: [id(1)] }), [id(1)]);
  assert.equal(P.displayName('Samantha  van der Walt'), 'Samantha W.');
  assert.equal(P.displayName('Cher'), 'Cher');
  assert.equal(P.displayName(''), 'Player');
});

test('season board sums every game day per player, ties like a day, counts day wins', () => {
  const day1 = [
    { user_id: 'u1', name: 'Alpha', total: 30, firsts: 2, seconds: 0, rank: 1 },
    { user_id: 'u2', name: 'Bravo', total: 20, firsts: 1, seconds: 1, rank: 2 },
  ];
  const day2 = [
    { user_id: 'u2', name: 'Bravo', total: 10, firsts: 0, seconds: 1, rank: 1 },
    { user_id: 'u3', name: 'Cat', total: 0, firsts: 0, seconds: 0, rank: 2 },
  ];
  const rows = P.seasonBoard([day1, day2]);
  assert.deepEqual(rows.map((r) => [r.name, r.total, r.days, r.day_wins, r.rank, r.shared]),
    [['Alpha', 30, 1, 1, 1, false], ['Bravo', 30, 2, 1, 2, false], ['Cat', 0, 1, 0, 3, false]]);
  assert.deepEqual(P.seasonBoard([]), []);
});

test('season starts 1 August NZ', () => {
  assert.equal(P.seasonStart('2026-12-11'), '2026-08-01');
  assert.equal(P.seasonStart('2027-07-31'), '2026-08-01');
  assert.equal(P.seasonStart('2027-08-01'), '2027-08-01');
});

test('horse form: classes, clear rate, and Gold/Silver/Bronze clear rates like the horse page', () => {
  const divs = [
    { key: 'bronze', min: 120, max: 130 }, { key: 'silver', min: 130, max: 145 }, { key: 'gold', min: 145, max: null },
  ];
  const form = P.horseForm([
    { class_id: 'a', height_cm: 125, clear_round: true },
    { class_id: 'b', height_cm: 125, clear_round: false },
    { class_id: 'c', height_cm: 140, clear_round: true, jumpoff_faults: 0 }, // double clear = 2 of 2
    { class_id: 'd', height_cm: 120, clear_round: true, jumpoff_faults: 4 }, // 1 of 2
    { class_id: 'e', height_cm: 130, is_world_cup: true, clear_round: false }, // World Cup counts as Gold
    { class_id: 'f', height_cm: 110, clear_round: true }, // below Bronze: overall only
  ], divs);
  assert.deepEqual(form, { classes: 6, clear_pct: 63, divisions: { gold: 0, silver: 100, bronze: 50 } });
  assert.equal(P.horseForm([], divs), null);
  assert.equal(P.horseForm([{ class_id: 'a', height_cm: 100, clear_round: true }], divs).divisions.gold, null);
});
