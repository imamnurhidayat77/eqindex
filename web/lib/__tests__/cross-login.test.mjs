// Unit: cross-site login handshake guards (lib/cross-login.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRIED_COOKIE, safePath, silentLoginUrl, sites } from '../cross-login.js';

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
  assert.equal(sites(null, 'eq365', urls).there, 'https://i.example');
  assert.equal(sites('evil', 'eqindex', urls).there, 'https://e.example');
  assert.equal(sites('__proto__', 'eqindex', urls).there, 'https://e.example');
  assert.equal(sites('eq365', 'eq365', urls).there, 'https://i.example');
  assert.equal(sites(null, 'eqindex', urls).there, 'https://e.example');
  assert.equal(sites(null, null, urls).there, '');
});

test('sites: EQMedia is a sister site of every product', () => {
  const urls = { eqindex: 'https://i.example', eqevents: 'https://e.example', eqmedia: 'https://m.example' };
  assert.equal(sites('eqmedia', 'eqindex', urls).there, 'https://m.example');
  assert.equal(sites('eqmedia', 'eqevents', urls).there, 'https://m.example');
});

test('silentLoginUrl: one handshake on a plain page load without a session', () => {
  const urls = { eqindex: 'https://i.example', eq365: 'https://s.example' };
  const req = ({ method = 'GET', path = '/eq365/p/demo-saddle?x=1', cookies = {}, headers = { 'sec-fetch-dest': 'document' } } = {}) => {
    const url = new URL(path, 'https://s.example');
    return {
      method, url: url.href, nextUrl: url,
      cookies: { get: (k) => (k in cookies ? { value: cookies[k] } : undefined) },
      headers: { get: (k) => headers[k] ?? null },
    };
  };
  const ok = silentLoginUrl(req(), 'eq365', urls);
  assert.equal(ok.href, 'https://s.example/auth/continue?next=%2Feq365%2Fp%2Fdemo-saddle%3Fx%3D1');
  assert.equal(silentLoginUrl(req({ method: 'POST' }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req({ cookies: { eq_session: 't' } }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req({ cookies: { [TRIED_COOKIE]: '1' } }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req({ headers: {} }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req({ headers: { 'sec-fetch-dest': 'image' } }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req({ headers: { 'sec-fetch-dest': 'document', 'sec-purpose': 'prefetch' } }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req({ path: '/auth/continue?none=1' }), 'eq365', urls), null);
  assert.equal(silentLoginUrl(req(), 'eq365', { eq365: 'https://s.example' }), null);
});
