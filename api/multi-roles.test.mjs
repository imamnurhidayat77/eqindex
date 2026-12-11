import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('./src/lib/roles.js');

test('rolesOf joins the primary role and extra roles, without PUBLIC or repeats', () => {
  assert.deepEqual(R.rolesOf(null), []);
  assert.deepEqual(R.rolesOf({ role: 'PUBLIC' }), []);
  assert.deepEqual(R.rolesOf({ role: 'ORGANIZER', roles: ['ORGANIZER', 'SPONSOR'] }), ['ORGANIZER', 'SPONSOR']);
});

test('canActAs: a held role or ADMIN; hasRole: held only', () => {
  const u = { role: 'ORGANIZER', roles: ['PHOTOGRAPHER'] };
  assert.equal(R.canActAs(u, 'PHOTOGRAPHER'), true);
  assert.equal(R.canActAs(u, 'ORGANIZER'), true);
  assert.equal(R.canActAs(u, 'SPONSOR'), false);
  assert.equal(R.canActAs({ role: 'ADMIN' }, 'SPONSOR'), true);
  assert.equal(R.hasRole({ role: 'ADMIN' }, 'SPONSOR'), false);
});

test('holdsPowerRole: MFA and the short idle timeout follow any power role', () => {
  assert.equal(R.holdsPowerRole({ role: 'RIDER', roles: ['RIDER', 'SPONSOR'] }), true);
  assert.equal(R.holdsPowerRole({ role: 'RIDER', roles: ['COACH'] }), false);
});

test('nextRoles: ADMIN is always primary; removing the primary falls back to the next role', () => {
  assert.deepEqual(R.nextRoles({ role: 'RIDER' }, { add: ['ORGANIZER'] }), { roles: ['RIDER', 'ORGANIZER'], primary: 'ORGANIZER' });
  assert.equal(R.nextRoles({ role: 'ORGANIZER' }, { add: ['ADMIN'] }).primary, 'ADMIN');
  assert.deepEqual(R.nextRoles({ role: 'ADMIN', roles: ['SPONSOR'] }, { remove: ['ADMIN'] }), { roles: ['SPONSOR'], primary: 'SPONSOR' });
  assert.deepEqual(R.nextRoles({ role: 'PHOTOGRAPHER' }, { remove: ['PHOTOGRAPHER'] }), { roles: [], primary: 'PUBLIC' });
  assert.deepEqual(R.nextRoles({ role: 'RIDER' }, { add: ['PUBLIC'] }).roles, ['RIDER']);
});

test('droppedProfileRoles: only console roles that a change takes away', () => {
  assert.deepEqual(R.droppedProfileRoles(['ORGANIZER', 'SPONSOR', 'RIDER'], ['SPONSOR']), ['ORGANIZER']);
  assert.deepEqual(R.droppedProfileRoles(['RIDER', 'ADMIN'], []), []); // no profile rows for these
  assert.deepEqual(R.droppedProfileRoles(['PHOTOGRAPHER'], ['PHOTOGRAPHER', 'SPONSOR']), []);
});
