import test from 'node:test';
import assert from 'node:assert/strict';
import { qrPath, groupKey } from '../qr-svg.mjs';
import { passwordStrength } from '../password-strength.mjs';

const URI = 'otpauth://totp/Boss%20Media:rider%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Boss%20Media&digits=6&period=30';

test('qrPath builds a square QR with quiet zone and finder pattern', () => {
  const { size, d } = qrPath(URI);
  assert.ok(size >= 25 && size <= 60, `size ${size}`);
  // Top-left finder starts right after the 2-module quiet zone.
  assert.ok(d.startsWith('M2 2h1v1h-1z'));
  assert.ok(!d.includes('M0 0'));
  assert.equal(qrPath(URI).d, d, 'deterministic');
});

test('groupKey splits a base32 key into blocks of 4', () => {
  assert.equal(groupKey('ABCDEFGHIJ'), 'ABCD EFGH IJ');
  assert.equal(groupKey('ABCD'), 'ABCD');
  assert.equal(groupKey(''), '');
});

test('passwordStrength matches the API length rule and flags weak picks', () => {
  assert.equal(passwordStrength('short').score, 0);
  assert.equal(passwordStrength('x'.repeat(73)).label, 'Too long');
  assert.equal(passwordStrength('Password123!').score, 1);
  assert.equal(passwordStrength('aaaaaaaaaa').score, 1);
  assert.ok(passwordStrength('horse-ribbon-Taupo-2026').score >= 3);
});
