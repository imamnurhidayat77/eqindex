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
