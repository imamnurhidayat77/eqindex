import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicPath } from '../public-paths.js';

test('auth pages and the organiser application are open to visitors', () => {
  for (const p of ['/login', '/register', '/register/organizer', '/forgot', '/enter/abc', '/live']) {
    assert.equal(isPublicPath(p), true, p);
  }
  assert.equal(isPublicPath('/events'), false);
});
