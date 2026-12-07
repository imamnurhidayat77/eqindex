import test from 'node:test';
import assert from 'node:assert/strict';
import { readQueue, enqueue, flushQueue, parseTimerLine } from '../score-queue.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('queue keeps one item per key, in order', () => {
  const s = memory();
  enqueue({ key: 'a', n: 1 }, s); enqueue({ key: 'b', n: 2 }, s); enqueue({ key: 'a', n: 3 }, s);
  assert.deepEqual(readQueue(s).map((x) => x.key), ['b', 'a']);
});

test('flush sends, stops when offline, drops refusals', async () => {
  const s = memory();
  enqueue({ key: 'a' }, s); enqueue({ key: 'b' }, s); enqueue({ key: 'c' }, s);
  const out = await flushQueue(async (x) => { if (x.key === 'b') throw new Error('Class is signed off'); if (x.key === 'c') throw new TypeError('Failed to fetch'); }, s);
  assert.equal(out.sent, 1);
  assert.equal(out.refused[0].key, 'b');
  assert.equal(out.offline, true);
  assert.deepEqual(readQueue(s).map((x) => x.key), ['c']);
});

test('parseTimerLine reads the last time on a line', () => {
  assert.equal(parseTimerLine('72.45'), 72.45);
  assert.equal(parseTimerLine(' 0015 RT   00:01:12.450 00'), 72.45);
  assert.equal(parseTimerLine('1:05,3'), 65.3);
  assert.equal(parseTimerLine('START 12:00:01.00'), null); // a clock time, not a course time
  assert.equal(parseTimerLine('hello'), null);
});
