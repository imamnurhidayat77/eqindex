// Unit: EQMedia side of the one-login handshake (lib/cross-login.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { safePath, silentLoginUrl, sisterOf } from '../cross-login.js';
import { crossUrl, sisterUrls } from '../sister-sites.mjs';

const urls = sisterUrls({ NEXT_PUBLIC_EQINDEX_URL: 'https://i.example/', NEXT_PUBLIC_EQEVENTS_URL: 'https://e.example' });

test('sisterOf: only allowlisted sites, unknown falls back to EQIndex', () => {
  assert.equal(sisterOf('eqevents', urls), 'https://e.example');
  assert.equal(sisterOf('evil', urls), 'https://i.example');
  assert.equal(sisterOf('__proto__', urls), 'https://i.example');
  assert.equal(sisterOf('eqx', urls), 'https://i.example'); // no EQX URL set
  assert.equal(sisterOf(null, urls), 'https://i.example');
});

test('safePath and crossUrl keep the visitor on same-site paths', () => {
  assert.equal(safePath('https://evil.example'), '/');
  assert.equal(safePath('//evil.example'), '/');
  assert.equal(safePath('/auth/handoff'), '/');
  assert.equal(safePath('/studio?tab=1'), '/studio?tab=1');
  assert.equal(crossUrl('https://i.example', '/eq365'), 'https://i.example/auth/continue?next=%2Feq365&from=eqmedia');
  assert.equal(crossUrl('', '/'), null);
});

test('silentLoginUrl: once, on a plain page load without a session', () => {
  const req = ({ method = 'GET', cookies = {}, headers = { 'sec-fetch-dest': 'document' }, path = '/raws?x=1' } = {}) => {
    const url = new URL(path, 'https://m.example');
    return {
      method, url: url.href, nextUrl: url,
      cookies: { get: (k) => (k in cookies ? { value: cookies[k] } : undefined) },
      headers: { get: (k) => headers[k] ?? null },
    };
  };
  assert.equal(silentLoginUrl(req(), urls).href, 'https://m.example/auth/continue?next=%2Fraws%3Fx%3D1');
  assert.equal(silentLoginUrl(req({ cookies: { eq_session: 'x' } }), urls), null);
  assert.equal(silentLoginUrl(req({ cookies: { eq_sso_tried: '1' } }), urls), null);
  assert.equal(silentLoginUrl(req({ headers: {} }), urls), null);
  assert.equal(silentLoginUrl(req({ path: '/auth/continue' }), urls), null);
});
