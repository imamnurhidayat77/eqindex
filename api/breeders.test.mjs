import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { breederNorm, breederInput } = require('./src/lib/breeders.js');

test('breederNorm ignores case and extra spaces, blank is null', () => {
  assert.equal(breederNorm('  John   SMITH '), 'john smith');
  assert.equal(breederNorm('   '), null);
  assert.equal(breederNorm(null), null);
});

test('breederInput requires a name on create and cleans it', () => {
  assert.ok(breederInput({}, { create: true }).error);
  assert.deepEqual(breederInput({ name: ' Waikato  Stud ' }, { create: true }).values, { name: 'Waikato Stud' });
});

test('breederInput only returns sent fields and checks limits', () => {
  assert.deepEqual(breederInput({ country: ' NZ ' }).values, { country: 'NZ' });
  assert.deepEqual(breederInput({ notes: '' }).values, { notes: null });
  assert.ok(breederInput({ name: 'x'.repeat(201) }).error);
  assert.ok(breederInput({ website: 'javascript:alert(1)' }).error);
  assert.equal(breederInput({ website: 'https://stud.co.nz' }).values.website, 'https://stud.co.nz');
});
