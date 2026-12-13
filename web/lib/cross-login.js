// One login across EQIndex, EQEvents, EQ365, EQX, PIX6 and EQMedia (own
// domains, no shared cookies). EQMedia (web-bossmedia) runs the same
// handshake in its own proxy.js.
// Handshake, all server side in proxy.js:
//  1. B /auth/continue?next=P&from=A  a sister-site link (or no session on
//     B): keep a random state in an httpOnly cookie, send the browser to
//     A /auth/handoff?state=S&next=P&from=B
//  2. A /auth/handoff          logged in on A: API mints a 60 s code bound
//     to S and B, browser goes to B /auth/continue?code=C&next=P
//  3. B /auth/continue?code=C  API trades C + S (from the cookie) for a
//     session on B (replacing and revoking any session B had), then P. Any
//     failure just lands on P with B's session as it was.
// Sessions made this way share one sso_group with the site that minted the
// code, so logging out on any site ends them all (api /auth/logout).
import { NextResponse } from 'next/server.js';
import { PRODUCT_NAMES, currentProduct, otherProduct, productUrls } from './products.js';
import { BOSSMEDIA_URL, EQMEDIA } from './bossmedia.js';

export const CONTINUE_PATH = '/auth/continue';
export const HANDOFF_PATH = '/auth/handoff';
const STATE_COOKIE = 'eq_handoff';
// Set once a handshake has run (logged in or not), so a logged-out visitor
// is asked the sister site at most once per half hour, never in a loop.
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

// Every site in the handshake: the products of this app plus EQMedia.
const SISTERS = [...Object.keys(PRODUCT_NAMES), EQMEDIA];
const handoffUrls = () => ({ ...productUrls(), [EQMEDIA]: BOSSMEDIA_URL });

// `from` (a site key from the query) picks the sister site; old links
// without it fall back to the EQIndex <-> EQEvents pair.
export function sites(from, product = currentProduct(), urls = handoffUrls()) {
  const sister = from && from !== product && SISTERS.includes(from) ? from : otherProduct(product);
  return { product, here: urls[product] || '', there: urls[sister] || '' };
}

const go = (req, path) => NextResponse.redirect(new URL(safePath(path), req.url));

async function api(path, { cookie, origin, body }) {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

// Step 1 and 3, on the site the visitor is going to.
export async function continueHere(req, apiBase) {
  const q = req.nextUrl.searchParams;
  const next = safePath(q.get('next'));
  const { product, here, there } = sites(q.get('from'));
  const code = q.get('code');
  if (code || q.has('none')) {
    const state = req.cookies.get(STATE_COOKIE)?.value || '';
    const res = go(req, next);
    res.cookies.set(STATE_COOKIE, '', { path: CONTINUE_PATH, maxAge: 0 });
    res.cookies.set(TRIED_COOKIE, '1', {
      httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', path: '/', maxAge: TRIED_SECONDS,
    });
    if (!code || !CODE_RE.test(code) || !STATE_RE.test(state) || !here) return res;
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
  const res = NextResponse.redirect(`${there}${HANDOFF_PATH}?state=${state}&next=${encodeURIComponent(next)}&from=${product}`);
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', path: CONTINUE_PATH, maxAge: STATE_SECONDS,
  });
  return res;
}

// A visitor who opens a page here without a session may be logged in on the
// sister site: send them through the handshake once (step 1) instead of
// waiting for a cross-site link. Only real page loads in a browser (no
// prefetch, no crawler: those send no sec-fetch-dest), never the handshake.
export function silentLoginUrl(req, product = currentProduct(), urls = handoffUrls()) {
  const { pathname, search } = req.nextUrl;
  if (req.method !== 'GET' || req.cookies.get('eq_session') || req.cookies.get(TRIED_COOKIE)) return null;
  if (req.headers.get('sec-fetch-dest') !== 'document' || req.headers.get('sec-purpose')) return null;
  if (pathname.startsWith('/auth/') || !sites(null, product, urls).there) return null;
  return new URL(`${CONTINUE_PATH}?next=${encodeURIComponent(pathname + search)}`, req.url);
}

// Step 2, on the site the visitor came from.
export async function handOff(req, apiBase) {
  const q = req.nextUrl.searchParams;
  const next = safePath(q.get('next'));
  const state = q.get('state') || '';
  const { here, there } = sites(q.get('from'));
  if (!there) return go(req, next);
  const back = (extra) => NextResponse.redirect(`${there}${CONTINUE_PATH}?${extra}&next=${encodeURIComponent(next)}`);
  const token = req.cookies.get('eq_session')?.value;
  if (!token || !STATE_RE.test(state) || !here) return back('none=1');
  try {
    const r = await api(`${apiBase}/auth/handoff`, { cookie: `eq_session=${token}`, origin: here, body: { state, to: there } });
    const code = r.ok ? (await r.json())?.data?.code : '';
    return CODE_RE.test(code || '') ? back(`code=${code}`) : back('none=1');
  } catch {
    return back('none=1');
  }
}
