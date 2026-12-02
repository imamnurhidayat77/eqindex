// Unit: editing a live result — which fields and values are accepted (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cleanRoundPatch } = require('./src/lib/roundEdit.js');

test('numbers are parsed and blanks clear the value', () => {
  assert.deepEqual(cleanRoundPatch({ finish_place: '3', jump_faults: '4', time_seconds: '61.25' }).fields,
    { finish_place: 3, jump_faults: 4, time_seconds: 61.25 });
  assert.deepEqual(cleanRoundPatch({ finish_place: '', jump_faults: '' }).fields, { finish_place: null, jump_faults: 0 });
});

test('bad values are refused with a readable message', () => {
  assert.throws(() => cleanRoundPatch({ finish_place: '1.5' }), /Place must be a whole number/);
  assert.throws(() => cleanRoundPatch({ finish_place: 0 }), /Place/);
  assert.throws(() => cleanRoundPatch({ jump_faults: '-4' }), /Faults/);
  assert.throws(() => cleanRoundPatch({ time_seconds: 'abc' }), /Time/);
  assert.throws(() => cleanRoundPatch({ status: 'DROP TABLE' }), /Status must be one of/);
  assert.throws(() => cleanRoundPatch({ rider: '  ' }), /Rider cannot be empty/);
  assert.throws(() => cleanRoundPatch({ horse: 'x'.repeat(201) }), /Horse is too long/);
  assert.throws(() => cleanRoundPatch({}), /Nothing to change/);
});

test('only known fields pass, names are trimmed', () => {
  const out = cleanRoundPatch({ status: 'eliminated', rider: ' Ann Lee ', points: 999, class_id: 'x' });
  assert.deepEqual(out, { fields: { status: 'eliminated' }, rider: 'Ann Lee', horse: null });
});

test('second phase and jump-off can be set or cleared', () => {
  assert.deepEqual(cleanRoundPatch({ round2_faults: '4', round2_time_seconds: '38.98' }).fields,
    { round2_faults: 4, round2_time_seconds: 38.98 });
  assert.deepEqual(cleanRoundPatch({ jumpoff_faults: '', jumpoff_time_seconds: '' }).fields,
    { jumpoff_faults: null, jumpoff_time_seconds: null });
  assert.throws(() => cleanRoundPatch({ round2_faults: '-1' }), /Phase II faults/);
});

test('Equipe phase II penalties add fence and time faults', () => {
  const { secondPenalties } = require('./src/lib/equipe.js');
  assert.equal(secondPenalties({ fence_faults: 4, time_faults: 1 }), 5);
  assert.equal(secondPenalties({ fence_faults: '0' }), 0);
  assert.equal(secondPenalties({}), 0);
});

test('total faults: two-phase adds phase II, a jump-off does not', () => {
  const { totalFaults } = require('./src/lib/roundEdit.js');
  assert.equal(totalFaults({ jump_faults: 0, time_faults: 2, round2_faults: 0 }), 2);
  assert.equal(totalFaults({ jump_faults: 4, time_faults: 1, round2_faults: '1' }), 6);
  assert.equal(totalFaults({ jump_faults: 0, time_faults: 0, round2_faults: 4, jumpoff_faults: 4 }), 0);
  assert.equal(totalFaults({ jump_faults: 8 }), 8);
});

test('Equipe round captions decide jump-off, two-phase or two rounds', () => {
  const { secondKind } = require('./src/lib/equipe.js');
  const r = (...k) => k.map((caption_key) => ({ caption_key }));
  assert.equal(secondKind(r('first_round', 'jump_off'), 'Open Horse 1.30m - Article 238.2.2'), 'jump_off');
  assert.equal(secondKind(r('phase_one', 'phase_two'), 'Open Horse 1.45m - Article 238.2.2'), 'two_phase');
  assert.equal(secondKind(r('round_one', 'round_two'), 'FEI Jumping World Cup Qualifier'), 'two_round');
  // No captions: fall back to the class name.
  assert.equal(secondKind([], 'Pony GP - Article 261.5.1.2'), 'jump_off');
  assert.equal(secondKind(undefined, 'Open Horse 1.20m two phase'), 'two_phase');
});

test('Equipe second round: time faults count, a failed round is not a clear', () => {
  const { applySecond } = require('./src/lib/equipe.js');
  const ok = {};
  applySecond(ok, { phase: 2, time: 45.12, fence_faults: 0, time_faults: 1 }, 'two_phase');
  assert.deepEqual(ok, { format: 'Two-phase', round2_faults: 1, round2_time: 45.12 });

  const dq = {};
  applySecond(dq, { phase: 2, time: 999, faults: 999, fence_faults: 999, status: 'suspended' }, 'two_phase');
  assert.deepEqual(dq, { format: 'Two-phase', notes: 'Phase II: suspended' });

  const ret = {};
  applySecond(ret, { phase: 2, time: 999, faults: 999, fence_faults: 999, status: 'retired' }, 'jump_off');
  assert.deepEqual(ret, { format: 'Jump-off', notes: 'Jump-off: retired' });

  const dns = {};
  applySecond(dns, { phase: 2, fence_faults: 999, status: 'did_not_start' }, 'jump_off');
  assert.equal(dns.jumpoff_faults, undefined);
  assert.equal(dns.notes, 'Jump-off: did not start');

  const wc = {};
  applySecond(wc, { phase: 2, time: 70.1, fence_faults: 0, time_faults: 4 }, 'two_round');
  assert.deepEqual(wc, { round_kind: 'two_round', round2_faults: 4, round2_time: 70.1 });

  const none = {};
  applySecond(none, {}, 'jump_off');
  assert.deepEqual(none, {});
});

test('Equipe: a rider who did not reach round two gets no second round', () => {
  const { applySecond } = require('./src/lib/equipe.js');
  const rec = {};
  applySecond(rec, { id: 1, type: 'ShowJumping', phase: 2, position: 30 }, 'two_round');
  assert.deepEqual(rec, {});
});

test('second round by class article (PDF/CSV sources)', () => {
  const { secondKindFromName, placeSecondRound } = require('./src/lib/secondRound.js');
  assert.equal(secondKindFromName('Open Horse 1.20m Article 274.1.5.3 two phase'), 'two_phase');
  assert.equal(secondKindFromName('Intro Pony 70cm 274.2.5.1 special 2 phase'), 'two_phase');
  assert.equal(secondKindFromName('Open Horse 1.10m Art 238.2.2 Art 245.3 IJO'), 'jump_off');
  assert.equal(secondKindFromName('Amateur 1.10m Art 238 2.2'), 'jump_off');
  assert.equal(secondKindFromName('Pony GP Art 261.5.1.2'), 'jump_off');
  assert.equal(secondKindFromName('Open Horse 1.20m Art 238.2.1'), null);
  assert.equal(secondKindFromName('Introductory Pony (no jump off) 60cm Art 238.1.1'), null);
  assert.equal(secondKindFromName('Introductory Horse (no jump-off) 60cm Art 238.1.1'), null);
  // Jump-off held in round2 moves; a failed note follows it.
  assert.deepEqual(
    placeSecondRound({ class_name: '277 Open 1.10m Art 238.2.2', format: 'Jump-off', round2_faults: 4, round2_time: 40.1 }),
    { class_name: '277 Open 1.10m Art 238.2.2', format: 'Jump-off', jumpoff_faults: 4, jumpoff_time: 40.1 });
  assert.equal(placeSecondRound({ class_name: 'Open Art 238.2.2', notes: 'Round 2: retired' }).notes, 'Jump-off: retired');
  // Two-phase held in jumpoff moves to round2.
  const tp = placeSecondRound({ class_name: 'Open 1.20m 274.1.5.3', jumpoff_faults: 4, jumpoff_time: 30 });
  assert.equal(tp.round2_faults, 4); assert.equal(tp.jumpoff_faults, undefined); assert.equal(tp.format, 'Two-phase');
  // Unknown article: stays where the source put it.
  assert.equal(placeSecondRound({ class_name: 'YH 5yo 238.1.1', round2_faults: 0 }).round2_faults, 0);
  assert.equal(placeSecondRound({ class_name: 'Open 1.30', jumpoff_faults: 0 }).jumpoff_faults, 0);
  // No second round: untouched.
  assert.deepEqual(placeSecondRound({ class_name: 'Open 238.2.2', faults: 4 }), { class_name: 'Open 238.2.2', faults: 4 });
});

test('source match ignores a team suffix on the horse name', () => {
  const { indexSource, horseKey } = require('./src/lib/sourceMatch.js');
  assert.equal(horseKey('Prima Versarchi (CHB Gold)'), horseKey('Prima Versarchi'));
  const src = { rider_name: 'Ann Lee', horse_name: 'Prima Versarchi', class_name: '12 Open 1.20m', placing: 1 };
  const lookup = indexSource([src]);
  const row = { rider: 'Ann Lee', horse: 'Prima Versarchi (CHB Gold)', raw_name: '12 Open 1.20m', class_name: 'Open 1.20m' };
  assert.equal(lookup(row), src);
  assert.deepEqual(lookup.allFor(row), [src]);
});
