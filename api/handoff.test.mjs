// Unit: one login across EQIndex and EQEvents (src/lib/handoff.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('./src/lib/handoff.js');

const ALLOWED = ['https://eqindex.example', 'https://eqevents.example'];
const STATE = 'a'.repeat(43);

test('mint: only to our own other site, with a real state', () => {
  assert.deepEqual(H.cleanMintRequest({ state: STATE, to: 'https://eqevents.example/x' }, ALLOWED, 'https://eqindex.example'),
    { state: STATE, to: 'https://eqevents.example' });
  assert.ok(H.cleanMintRequest({ state: STATE, to: 'https://evil.example' }, ALLOWED, 'https://eqindex.example').error);
  assert.ok(H.cleanMintRequest({ state: STATE, to: 'https://eqindex.example' }, ALLOWED, 'https://eqindex.example').error);
  assert.ok(H.cleanMintRequest({ state: 'short', to: 'https://eqevents.example' }, ALLOWED, '').error);
  assert.ok(H.cleanMintRequest({ state: STATE, to: 'javascript:alert(1)' }, ALLOWED, '').error);
  assert.ok(H.cleanMintRequest(null, ALLOWED, '').error);
});

test('redeem: needs the same state and the site it was minted for', () => {
  const row = { state_hash: H.sha256(STATE), target_origin: 'https://eqevents.example' };
  assert.equal(H.redeemable(row, { state: STATE, origin: 'https://eqevents.example' }), true);
  assert.equal(H.redeemable(row, { state: 'b'.repeat(43), origin: 'https://eqevents.example' }), false);
  assert.equal(H.redeemable(row, { state: STATE, origin: 'https://eqindex.example' }), false);
  assert.equal(H.redeemable(undefined, { state: STATE, origin: 'https://eqevents.example' }), false);
});

test('codes are 64 hex chars and never repeat', () => {
  const a = H.newCode(); const b = H.newCode();
  assert.match(a, H.CODE_RE); assert.notEqual(a, b);
});
