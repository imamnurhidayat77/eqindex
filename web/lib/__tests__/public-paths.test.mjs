import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicPath, loginReason } from '../public-paths.js';

test('auth pages and the organiser application are open to visitors', () => {
  for (const p of ['/login', '/register', '/register/organizer', '/forgot', '/enter/abc', '/live']) {
    assert.equal(isPublicPath(p), true, p);
  }
  assert.equal(isPublicPath('/events'), false);
});

test('the entry form needs an account, the rest of /enter stays open', () => {
  assert.equal(isPublicPath('/enter/abc/new'), false);
  assert.equal(isPublicPath('/enter/abc/new/'), false);
  for (const p of ['/enter', '/enter/abc', '/enter/abc/schedule', '/enter/order/EN-ABCDEF']) assert.equal(isPublicPath(p), true, p);
  assert.match(loginReason('/enter/abc/new?x=1'), /create an account to enter this show/);
  assert.equal(loginReason('/enter/abc'), null);
  assert.equal(loginReason(null), null);
});
