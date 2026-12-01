import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELB_DEFAULTS as D, heightPoints, eventProfile, roundBreakdown, modelbProblems, pctChange, effectiveModelb } from '../modelb.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));

test('heightPoints: highest row at or below, else the low-fence line', () => {
  assert.equal(heightPoints(D, 120), 40);
  assert.equal(heightPoints(D, 112), 28);
  assert.equal(heightPoints(D, 200), 155);
  assert.equal(heightPoints(D, 70), 8); // 6 + (70 - 60) * 0.2
});

test('eventProfile: HOY, then Finals, then Premier tier, else Other', () => {
  assert.equal(eventProfile(D, 'hoy', 'Premier'), 'HOY');
  assert.equal(eventProfile(D, 'islands', null), 'Finals');
  assert.equal(eventProfile(D, 'regular', 'Premier'), 'Premier');
  assert.equal(eventProfile(D, 'regular', 'No Series'), 'Other');
});

test('roundBreakdown matches the SQL formula on a worked example', () => {
  // 120 cm -> 40, 4 faults -> 0.68, 1st of 20 -> 1.4, field 20 -> 0.4 + 0.6 * ln20/ln50,
  // half clear -> 1, regular show -> 0.7, jump-off -> 1, no double clear -> 1.
  const r = roundBreakdown(D, { heightCm: 120, faults: 4, place: 1, starters: 20, clearRate: 0.5, eventKind: 'regular', tier: null, format: 'Jump-off' });
  assert.equal(r.total, 22.9);
  const elim = roundBreakdown(D, { heightCm: 120, faults: 0, eliminated: true, place: null, starters: 20, clearRate: 0.5, eventKind: 'regular', tier: null, format: 'Speed' });
  assert.equal(elim.steps.find((s) => s.key === 'faults').value, 0.05);
  assert.equal(elim.steps.find((s) => s.key === 'format').value, 0.9);
  const solo = roundBreakdown(D, { heightCm: 100, faults: 0, place: 1, starters: 1, clearRate: 1, eventKind: 'hoy', tier: null, format: 'Two-phase', doubleClear: true });
  assert.equal(solo.steps.find((s) => s.key === 'place').value, 1.15);
  assert.equal(solo.steps.find((s) => s.key === 'doubleClear').value, 1.1);
});

test('modelbProblems: defaults are clean, bad values are flagged by field', () => {
  assert.deepEqual(modelbProblems(D), {});
  const m = clone(D);
  m.heightBase.push([120, 5]);
  m.faults['3'] = null;
  m.fieldFull = 1;
  m.rankWindows.horse.drop = 10;
  const p = modelbProblems(m);
  assert.ok(p[`heightBase.${m.heightBase.length - 1}.0`]);
  assert.ok(p['faults.3']);
  assert.ok(p.fieldFull);
  assert.ok(p['rankWindows.horse.drop']);
});

test('pctChange / effectiveModelb', () => {
  assert.equal(pctChange(1.15), '+15%');
  assert.equal(pctChange(0.7), '−30%');
  assert.equal(pctChange(1), 'no change');
  const old = clone(D); delete old.rankWindows;
  assert.deepEqual(effectiveModelb({ modelb: old }).rankWindows, D.rankWindows);
  assert.equal(effectiveModelb({}), D);
});
