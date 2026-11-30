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
