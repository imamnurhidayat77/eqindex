// Unit: cross-site login handshake guards (lib/cross-login.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { safePath, sites } from '../cross-login.js';

test('safePath: only same-site paths, never back into the handshake', () => {
  assert.equal(safePath('/organizer/shows/4?tab=entries'), '/organizer/shows/4?tab=entries');
  assert.equal(safePath('https://evil.example'), '/');
  assert.equal(safePath('//evil.example'), '/');
  assert.equal(safePath('/\\evil.example'), '/');
  assert.equal(safePath('/auth/continue?next=/x'), '/');
  assert.equal(safePath(null), '/');
});

test('sites: ?from= picks the sister site, old links keep the EQIndex/EQEvents pair', () => {
  const urls = { eqindex: 'https://i.example', eqevents: 'https://e.example', eq365: 'https://s.example' };
  assert.deepEqual(sites('eqindex', 'eq365', urls), { product: 'eq365', here: 'https://s.example', there: 'https://i.example' });
  assert.equal(sites('eq365', 'eqevents', urls).there, 'https://s.example');
  assert.equal(sites(null, 'eqevents', urls).there, 'https://i.example');
  assert.equal(sites(null, 'eq365', urls).there, '');
  assert.equal(sites('evil', 'eqindex', urls).there, 'https://e.example');
  assert.equal(sites('__proto__', 'eqindex', urls).there, 'https://e.example');
  assert.equal(sites('eq365', 'eq365', urls).there, '');
});
