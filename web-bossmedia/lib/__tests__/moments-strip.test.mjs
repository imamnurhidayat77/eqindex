import test from 'node:test';
import assert from 'node:assert/strict';
import { momentsLayout, MOMENTS_SHOWCASE_MIN } from '../moments-strip.mjs';

test('no moments hides the strip', () => {
  assert.equal(momentsLayout(0), 'hidden');
  assert.equal(momentsLayout(undefined), 'hidden');
});

test('a few moments use the compact strip', () => {
  assert.equal(momentsLayout(1), 'compact');
  assert.equal(momentsLayout(MOMENTS_SHOWCASE_MIN - 1), 'compact');
});

test('enough moments get the full showcase', () => {
  assert.equal(momentsLayout(MOMENTS_SHOWCASE_MIN), 'full');
  assert.equal(momentsLayout(5), 'full');
});
