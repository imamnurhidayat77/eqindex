import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedLoad, cacheOwner, readCache, writeCache } from '../pix6-cache.mjs';

// Minimal localStorage stand-in.
const mem = new Map();
globalThis.window = { localStorage: {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
} };
// Object.keys(localStorage) lists stored keys in browsers: mirror that.
globalThis.window.localStorage = new Proxy(globalThis.window.localStorage, { ownKeys: () => [...mem.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });

test('cachedLoad shows the kept copy first, then the fresh one, and keeps it on failure', async () => {
  mem.clear();
  const seen = [];
  await cachedLoad('/a', async () => 1, (d) => seen.push(d));
  await cachedLoad('/a', async () => 2, (d) => seen.push(d));
  let failed = false;
  await cachedLoad('/a', async () => { throw new Error('offline'); }, (d) => seen.push(d), () => { failed = true; });
  assert.deepEqual(seen, [1, 1, 2, 2]);
  assert.equal(failed, false);
  let failedEmpty = false;
  await cachedLoad('/none', async () => { throw new Error('offline'); }, () => {}, () => { failedEmpty = true; });
  assert.equal(failedEmpty, true);
});

test('a different player (or log out) wipes the kept copies', () => {
  mem.clear();
  cacheOwner('u1');
  writeCache('/season', { me: 'u1' });
  cacheOwner('u1');
  assert.deepEqual(readCache('/season'), { me: 'u1' });
  cacheOwner(null);
  assert.equal(readCache('/season'), null);
});
