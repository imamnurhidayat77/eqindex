// Unit: cross-site login handshake guards (lib/cross-login.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { safePath } from '../cross-login.js';

test('safePath: only same-site paths, never back into the handshake', () => {
  assert.equal(safePath('/organizer/shows/4?tab=entries'), '/organizer/shows/4?tab=entries');
  assert.equal(safePath('https://evil.example'), '/');
  assert.equal(safePath('//evil.example'), '/');
  assert.equal(safePath('/\\evil.example'), '/');
  assert.equal(safePath('/auth/continue?next=/x'), '/');
  assert.equal(safePath(null), '/');
});
