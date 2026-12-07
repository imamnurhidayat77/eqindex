// Unit: the in-flight write counter behind the global "Saving…" indicator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tracked, onSaving, isWrite } from '../saving.mjs';

test('counts writes while they run, also when they fail', async () => {
  const seen = [];
  const off = onSaving((n) => seen.push(n));
  await tracked(Promise.resolve(1));
  await assert.rejects(tracked(Promise.reject(new Error('x'))));
  off();
  assert.deepEqual(seen, [1, 0, 1, 0]);
});

test('only non-GET calls are writes', () => {
  assert.equal(isWrite({ method: 'POST' }), true);
  assert.equal(isWrite({ method: 'get' }), false);
  assert.equal(isWrite({}), false);
});
