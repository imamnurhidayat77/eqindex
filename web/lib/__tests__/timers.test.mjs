// Unit: timer presets and the ALGE impulse parser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIMERS, timerKey, parseImpulse, makeLineParser } from '../timers.mjs';

test('ALGE impulse line gives channel and time of day', () => {
  assert.deepEqual(parseImpulse(' 0033 C0 07:50:40.2828 00'), { channel: 0, secs: 7 * 3600 + 50 * 60 + 40.2828 });
  assert.equal(parseImpulse('hello'), null);
});

test('ALGE run time is finish minus start, once', () => {
  const parse = makeLineParser('alge');
  assert.equal(parse('0001 C0 10:00:00.0000 00'), null);
  assert.equal(parse('0001 C1 10:01:12.4500 00'), 72.45);
  assert.equal(parse('0002 C1 10:02:00.0000 00'), null); // finish without a start
});

test('plain parser reads a run time and unknown brands fall back', () => {
  assert.equal(makeLineParser('plain')('72.45'), 72.45);
  assert.equal(timerKey('nope'), 'plain');
  assert.equal(TIMERS.alge.baud, 38400);
});
