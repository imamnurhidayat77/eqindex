// Unit: Garage rules (migration 168) — listing permission, owner conflict,
// transfer state. Run: node --test horse-people.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const HP = createRequire(import.meta.url)('./src/lib/horse-people.js');
const DAY = 864e5;

test('canManageListing: the primary owner, or someone they allowed', () => {
  assert.equal(HP.canManageListing(null), false);
  assert.equal(HP.canManageListing({ relation: 'owner', is_primary: true, can_manage_listing: false }), true);
  assert.equal(HP.canManageListing({ relation: 'agent', is_primary: false, can_manage_listing: true }), true);
  assert.equal(HP.canManageListing({ relation: 'co_owner', is_primary: false, can_manage_listing: false }), false);
});

test('ownerConflict: two different people saying they own the horse', () => {
  const owner = (user_id, status = 'pending') => ({ user_id, relation: 'owner', status });
  assert.equal(HP.ownerConflict({ primaryUserId: 'a' }), false);
  assert.equal(HP.ownerConflict({ primaryUserId: 'a', claims: [owner('a')] }), false, 'the owner asking again');
  assert.equal(HP.ownerConflict({ primaryUserId: 'a', claims: [owner('b')] }), true);
  assert.equal(HP.ownerConflict({ claims: [owner('b'), owner('c')] }), true, 'two claims, nobody verified yet');
  assert.equal(HP.ownerConflict({ primaryUserId: 'a', claims: [owner('b', 'rejected')] }), false);
  assert.equal(HP.ownerConflict({ primaryUserId: 'a', claims: [{ user_id: 'b', relation: 'agent', status: 'pending' }] }), false, 'an agent is no rival');
});

test('transfers expire after 14 days and need the sender to still be primary', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const t = { to_user: 'r', status: 'pending', created_at: new Date(now - 13 * DAY).toISOString() };
  assert.equal(HP.transferExpired(t, now), false);
  assert.equal(HP.transferExpired({ ...t, created_at: new Date(now - 14 * DAY).toISOString() }, now), true);
  assert.equal(HP.transferAcceptError(t, { uid: 'r', fromStillPrimary: true, now }), null);
  assert.match(HP.transferAcceptError(t, { uid: 'x', fromStillPrimary: true, now }), /not found/);
  assert.match(HP.transferAcceptError({ ...t, status: 'cancelled' }, { uid: 'r', fromStillPrimary: true, now }), /no longer open/);
  assert.match(HP.transferAcceptError({ ...t, created_at: new Date(now - 15 * DAY).toISOString() }, { uid: 'r', fromStillPrimary: true, now }), /no longer open/);
  assert.match(HP.transferAcceptError(t, { uid: 'r', fromStillPrimary: false, now }), /no longer this horse/);
});
