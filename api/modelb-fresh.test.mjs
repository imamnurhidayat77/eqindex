import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { createModelbFresh, CHECK_MS } = createRequire(import.meta.url)('./src/lib/modelbFresh.js');

function fakePool(fail = false) {
  const pool = { calls: 0, query() { pool.calls++; return fail ? Promise.reject(new Error('function modelb_refresh_if_dirty() does not exist')) : Promise.resolve({ rows: [{ rebuilt: false }] }); } };
  return pool;
}

test('checks at most once per interval and shares concurrent calls', async () => {
  let t = 1_000_000;
  const f = createModelbFresh({ now: () => t });
  const pool = fakePool();
  await Promise.all([f.ensure(pool), f.ensure(pool), f.ensure(pool)]);
  assert.equal(pool.calls, 1);
  t += CHECK_MS - 1;
  await f.ensure(pool);
  assert.equal(pool.calls, 1, 'still fresh inside the interval');
  t += 2;
  await f.ensure(pool);
  assert.equal(pool.calls, 2, 'checks again after the interval');
});

test('markStale forces the next read to check', async () => {
  const t = 5_000_000;
  const f = createModelbFresh({ now: () => t });
  const pool = fakePool();
  await f.ensure(pool);
  f.markStale();
  await f.ensure(pool);
  assert.equal(pool.calls, 2);
});

test('fails open before migration 125 and warns once', async () => {
  let t = 9_000_000;
  const logs = [];
  const f = createModelbFresh({ now: () => t, log: (...a) => logs.push(a.join(' ')) });
  const pool = fakePool(true);
  await f.ensure(pool);
  t += CHECK_MS + 1;
  await f.ensure(pool);
  assert.equal(pool.calls, 2);
  assert.equal(logs.length, 1);
});
