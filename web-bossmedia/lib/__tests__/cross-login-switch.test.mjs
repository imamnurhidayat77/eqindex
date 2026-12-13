// Unit: EQMedia side of one session across the sites (Imam 2026-12-13).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_EQINDEX_URL = 'https://i.example';
process.env.NEXT_PUBLIC_EQEVENTS_URL = 'https://e.example';
const { continueHere } = await import('../cross-login.js');

const API = 'https://api.example';
const STATE = 'a'.repeat(64);
const CODE = 'b'.repeat(64);
const req = (path, cookies = {}) => {
  const url = new URL(path, 'https://m.example');
  return { method: 'GET', url: url.href, nextUrl: url, cookies: { get: (k) => (k in cookies ? { value: cookies[k] } : undefined) }, headers: { get: (k) => (k === 'host' ? 'm.example' : null) } };
};
async function withFetch(fn) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => { calls.push({ url, opts }); return new Response('{}', { status: 200 }); };
  try { await fn(calls); } finally { globalThis.fetch = real; }
}

test('sister link replaces a session here: it always asks the sister site', () => withFetch(async (calls) => {
  const res = await continueHere(req('/auth/continue?next=%2Forganizer&from=eqevents', { eq_session: 'old' }), API);
  assert.match(res.headers.get('location'), /^https:\/\/e\.example\/auth\/handoff\?/);
  assert.equal(calls.length, 0);
}));

test('plain visit keeps a working session; code step revokes the old one', () => withFetch(async (calls) => {
  const plain = await continueHere(req('/auth/continue?next=%2Fraws', { eq_session: 'old' }), API);
  assert.equal(plain.headers.get('location'), 'https://m.example/raws');
  await continueHere(req(`/auth/continue?code=${CODE}&next=%2F`, { eq_session: 'old', eq_handoff: STATE }), API);
  assert.equal(calls.at(-1).url, `${API}/auth/handoff/redeem`);
  assert.equal(calls.at(-1).opts.headers.cookie, 'eq_session=old');
}));
