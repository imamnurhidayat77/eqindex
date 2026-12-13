// EQMedia's side of the one login across EQIndex, EQEvents, EQ365, EQX and
// PIX6 (own domains, no shared cookies). Same handshake as web/lib/cross-login.js,
// all server side in proxy.js:
//  1. EQMedia /auth/continue?next=P&from=S  no session here: keep a random
//     state in an httpOnly cookie, send the browser to S /auth/handoff
//  2. S /auth/handoff  (logged in there) the API mints a 60 s code bound to
//     the state and this site, the browser comes back to step 3
//  3. EQMedia /auth/continue?code=C  the API trades code + state for a
//     session here, then P. Any failure just lands on P, logged out.
// The other way round, EQMedia is the site the visitor comes from:
// /auth/handoff here (step 2) mints the code for the sister site.
import { NextResponse } from 'next/server.js';
import { CONTINUE_PATH, EQMEDIA, sisterUrls } from './sister-sites.mjs';

export { CONTINUE_PATH };

export const HANDOFF_PATH = '/auth/handoff';
const STATE_COOKIE = 'eq_handoff';
// Set once a handshake has run, so a logged-out visitor is sent to the
// sister site at most once per half hour, never in a loop.
export const TRIED_COOKIE = 'eq_sso_tried';
const TRIED_SECONDS = 1800;
const STATE_SECONDS = 300;
const STATE_RE = /^[A-Za-z0-9_-]{32,128}$/;
const CODE_RE = /^[a-f0-9]{64}$/;

// Same-site path only: never an absolute or protocol-relative URL, never
// back into the handshake itself.
export function safePath(v) {
  const p = String(v || '');
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\') || p.startsWith('/auth/')) return '/';
  return p;
}

// `from` picks the sister site; unknown or missing falls back to EQIndex.
export function sisterOf(from, urls = sisterUrls()) {
  return (from && Object.hasOwn(urls, from) && urls[from]) || urls.eqindex || '';
}

// This site's origin as the browser sees it (the API binds codes to it).
// The Host header, not nextUrl: next dev rewrites 127.0.0.1 to localhost.
const originOf = (req) => `${req.nextUrl.protocol}//${req.headers.get('host') || req.nextUrl.host}`;

const go = (req, path) => NextResponse.redirect(new URL(safePath(path), req.url));

async function api(path, { cookie, origin, body }) {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

// Steps 1 and 3, on EQMedia.
export async function continueHere(req, apiBase) {
  const q = req.nextUrl.searchParams;
  const next = safePath(q.get('next'));
  const here = originOf(req);
  const there = sisterOf(q.get('from'));
  const code = q.get('code');
  if (code || q.has('none')) {
    const state = req.cookies.get(STATE_COOKIE)?.value || '';
    const res = go(req, next);
    res.cookies.set(STATE_COOKIE, '', { path: CONTINUE_PATH, maxAge: 0 });
    res.cookies.set(TRIED_COOKIE, '1', {
      httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', path: '/', maxAge: TRIED_SECONDS,
    });
    if (!code || !CODE_RE.test(code) || !STATE_RE.test(state)) return res;
    try {
      // The session this browser had here (maybe another user) is replaced and revoked.
      const had = req.cookies.get('eq_session')?.value;
      const r = await api(`${apiBase}/auth/handoff/redeem`, { origin: here, body: { code, state }, cookie: had ? `eq_session=${had}` : '' });
      if (r.ok) for (const c of r.headers.getSetCookie()) res.headers.append('set-cookie', c);
    } catch { /* lands on `next` logged out */ }
    return res;
  }
  // A sister-site link (from=...) always asks the site the visitor came from,
  // so a session here for someone else is replaced by theirs. A plain visit
  // (silent login, no from) keeps a working session as it is.
  const token = req.cookies.get('eq_session')?.value;
  if (token && !q.has('from')) {
    const me = await fetch(`${apiBase}/auth/me`, { headers: { cookie: `eq_session=${token}` }, cache: 'no-store' }).catch(() => null);
    if (me?.ok) return go(req, next);
  }
  if (!there) return go(req, next);
  const state = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  const res = NextResponse.redirect(`${there}${HANDOFF_PATH}?state=${state}&next=${encodeURIComponent(next)}&from=${EQMEDIA}`);
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', path: CONTINUE_PATH, maxAge: STATE_SECONDS,
  });
  return res;
}

// A plain page load without a session may be logged in on EQIndex: run the
// handshake once (step 1). Never for prefetches, crawlers or the handshake.
export function silentLoginUrl(req, urls = sisterUrls()) {
  const { pathname, search } = req.nextUrl;
  if (req.method !== 'GET' || req.cookies.get('eq_session') || req.cookies.get(TRIED_COOKIE)) return null;
  if (req.headers.get('sec-fetch-dest') !== 'document' || req.headers.get('sec-purpose')) return null;
  if (pathname.startsWith('/auth/') || !sisterOf(null, urls)) return null;
  return new URL(`${CONTINUE_PATH}?next=${encodeURIComponent(pathname + search)}`, req.url);
}

// Step 2, on EQMedia when the visitor goes to a sister site.
export async function handOff(req, apiBase) {
  const q = req.nextUrl.searchParams;
  const next = safePath(q.get('next'));
  const state = q.get('state') || '';
  const here = originOf(req);
  const from = q.get('from');
  // Only a known sister may ask; an unknown `from` gets nothing back.
  const urls = sisterUrls();
  const there = from && Object.hasOwn(urls, from) ? urls[from] : '';
  if (!there) return go(req, next);
  const back = (extra) => NextResponse.redirect(`${there}${CONTINUE_PATH}?${extra}&next=${encodeURIComponent(next)}`);
  const token = req.cookies.get('eq_session')?.value;
  if (!token || !STATE_RE.test(state)) return back('none=1');
  try {
    const r = await api(`${apiBase}/auth/handoff`, { cookie: `eq_session=${token}`, origin: here, body: { state, to: there } });
    const code = r.ok ? (await r.json())?.data?.code : '';
    return CODE_RE.test(code || '') ? back(`code=${code}`) : back('none=1');
  } catch {
    return back('none=1');
  }
}
