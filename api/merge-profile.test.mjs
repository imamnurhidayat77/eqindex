// Unit: horse merge profile helpers (lib/mergeProfile.js). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { blankFields, profileConflicts } = require('./src/lib/mergeProfile.js');

test('blankFields finds empty or spaces-only text, not NULL or real values', () => {
  assert.deepEqual(blankFields({ sire: '', dam: '  ', breeder: null, color: 'Bay', year_of_birth: null }), ['sire', 'dam']);
  assert.deepEqual(blankFields(undefined), []);
});

test('profileConflicts lists fields both horses fill differently', () => {
  const into = { sire: 'Power', dam: 'Bella', breeder: 'A Smith', year_of_birth: 2015, color: null };
  const from = { sire: ' power ', dam: 'Bela', breeder: '', year_of_birth: 2014, color: 'Bay' };
  assert.deepEqual(profileConflicts(into, from), [
    { field: 'dam', keep: 'Bella', other: 'Bela' },
    { field: 'year_of_birth', keep: 2015, other: 2014 },
  ]);
});

test('no conflict when the kept horse is empty (merge_horse fills it)', () => {
  assert.deepEqual(profileConflicts({ sire: null, dam: '' }, { sire: 'Power', dam: 'X' }), []);
});
