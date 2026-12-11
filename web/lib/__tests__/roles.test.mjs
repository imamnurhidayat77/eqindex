import test from 'node:test';
import assert from 'node:assert/strict';
import { rolesOf, hasRole, canActAs } from '../roles.mjs';

test('roles: reads roles[] with a fallback to the single role', () => {
  assert.deepEqual(rolesOf({ role: 'ORGANIZER' }), ['ORGANIZER']);
  assert.deepEqual(rolesOf({ role: 'ORGANIZER', roles: ['ORGANIZER', 'PHOTOGRAPHER'] }), ['ORGANIZER', 'PHOTOGRAPHER']);
  assert.deepEqual(rolesOf({ role: 'PUBLIC', roles: [] }), []);
  assert.equal(hasRole({ role: 'ORGANIZER', roles: ['PHOTOGRAPHER'] }, 'PHOTOGRAPHER'), true);
  assert.equal(hasRole({ role: 'ADMIN' }, 'SPONSOR'), false);
  assert.equal(canActAs({ role: 'ADMIN' }, 'SPONSOR'), true);
  assert.equal(canActAs(null, 'SPONSOR'), false);
});
