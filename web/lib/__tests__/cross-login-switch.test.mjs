// Unit: one session across the sites (Imam 2026-12-13). A sister-site link
// always asks the site the visitor came from, so a session here for another
// user is replaced; a plain visit keeps a working session; the code step
// hands the old session to the API so it is revoked.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_PRODUCT = 'eqevents';
process.env.NEXT_PUBLIC_EQINDEX_URL = 'https://i.example';
process.env.NEXT_PUBLIC_EQEVENTS_URL = 'https://e.example';
const { continueHere } = await import('../cross-login.js');

const API = 'https://api.example';
const STATE = 'a'.repeat(64);
const CODE = 'b'.repeat(64);
const req = (path, cookies = {}) => {
  const url = new URL(path, 'https://e.example');
  return { method: 'GET', url: url.href, nextUrl: url, cookies: { get: (k) => (k in cookies ? { value: cookies[k] } : undefined) }, headers: { get: () => null } };
};
function withFetch(fn) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, opts });
    return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'set-cookie': 'eq_session=new; Path=/; HttpOnly' } });
  };
  return fn(calls).finally(() => { globalThis.fetch = real; });
}

test('sister link with a session here still asks the site it came from', () => withFetch(async (calls) => {
  const res = await continueHere(req('/auth/continue?next=%2Fadmin%2Fbrands&from=eqindex', { eq_session: 'old' }), API);
  const to = new URL(res.headers.get('location'));
  assert.equal(to.origin + to.pathname, 'https://i.example/auth/handoff');
  assert.equal(to.searchParams.get('from'), 'eqevents');
  assert.equal(to.searchParams.get('next'), '/admin/brands');
  assert.equal(calls.length, 0);
}));

test('plain visit with a working session keeps it', () => withFetch(async (calls) => {
  const res = await continueHere(req('/auth/continue?next=%2Faccount', { eq_session: 'old' }), API);
  assert.equal(res.headers.get('location'), 'https://e.example/account');
  assert.equal(calls[0].url, `${API}/auth/me`);
}));

test('code step sends the old session to be revoked and sets the new one', () => withFetch(async (calls) => {
  const res = await continueHere(req(`/auth/continue?code=${CODE}&next=%2Fadmin`, { eq_session: 'old', eq_handoff: STATE }), API);
  assert.equal(res.headers.get('location'), 'https://e.example/admin');
  assert.equal(calls[0].url, `${API}/auth/handoff/redeem`);
  assert.equal(calls[0].opts.headers.cookie, 'eq_session=old');
  assert.equal(calls[0].opts.headers.origin, 'https://e.example');
  assert.match(res.headers.get('set-cookie'), /eq_session=new/);
}));

test('no session on the site it came from: the session here stays', () => withFetch(async (calls) => {
  const res = await continueHere(req('/auth/continue?none=1&next=%2Faccount', { eq_session: 'old', eq_handoff: STATE }), API);
  assert.equal(res.headers.get('location'), 'https://e.example/account');
  assert.equal(calls.length, 0);
  assert.doesNotMatch(res.headers.get('set-cookie') || '', /eq_session=;/);
}));

test('a bad code never reaches the API', () => withFetch(async (calls) => {
  await continueHere(req('/auth/continue?code=zz&next=%2F', { eq_session: 'old', eq_handoff: STATE }), API);
  await continueHere(req(`/auth/continue?code=${CODE}&next=%2F`, { eq_session: 'old' }), API);
  assert.equal(calls.length, 0);
}));
