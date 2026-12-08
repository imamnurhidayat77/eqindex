import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qrPath, refFrom, checkinPath } from '../qr-svg.mjs';

test('qrPath: square with quiet zone, has dark modules', () => {
  const { size, d } = qrPath('https://eqevents.vercel.app/organizer/checkin?ref=EN-DM0001');
  assert.ok(size >= 21 + 8);
  assert.match(d, /^M\d+ \d+h1v1h-1z/);
});

test('refFrom: reads the ref from the check-in link or typed text', () => {
  assert.equal(refFrom(`https://x.app${checkinPath('EN-DM0A1B')}`), 'EN-DM0A1B');
  assert.equal(refFrom(' en-dm0a1b '), 'EN-DM0A1B');
  assert.equal(refFrom('hello'), null);
});
