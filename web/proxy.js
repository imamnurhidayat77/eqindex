import { NextResponse } from 'next/server';

import { isPublicPath } from './lib/public-paths';
import { currentProduct, productUrls, redirectFor } from './lib/products';
import { CONTINUE_PATH, HANDOFF_PATH, continueHere, handOff, silentLoginUrl } from './lib/cross-login';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// Same landing as the login form (app/login/page.jsx) when no ?next= is given.
const HOME_BY_ROLE = { ADMIN: '/admin', ORGANIZER: '/organizer' };
function safeNext(v, role) {
  return v && v.startsWith('/') && !v.startsWith('//') && v !== '/login' && v !== '/register'
    ? v : HOME_BY_ROLE[role] || '/';
}

export async function proxy(req) {
  const { pathname, search } = req.nextUrl;
  // One login across EQIndex and EQEvents (lib/cross-login.js).
  if (pathname === CONTINUE_PATH) return continueHere(req, API);
  if (pathname === HANDOFF_PATH) return handOff(req, API);
  // Pages of the other product (EQIndex vs EQEvents) live on the other site.
  // 308 keeps old links, QR codes and printed show documents working.
  const elsewhere = redirectFor(pathname, search, currentProduct(), productUrls());
  if (elsewhere) return NextResponse.redirect(elsewhere, 308);
  // No session here yet: pick up the login from the sister site, once.
  const silent = silentLoginUrl(req);
  if (silent) return NextResponse.redirect(silent);
  // Logged-in visitors have no business on login/register — bounce them forward.
  if (pathname === '/login' || pathname === '/register') {
    const token = req.cookies.get('eq_session')?.value;
    if (!token) return NextResponse.next();
    try {
      const r = await fetch(`${API}/auth/me`, {
        headers: { cookie: `eq_session=${token}` },
      });
      if (r.ok) {
        const role = (await r.json().catch(() => ({})))?.data?.role;
        return NextResponse.redirect(new URL(safeNext(req.nextUrl.searchParams.get('next'), role), req.url));
      }
      const res = NextResponse.next();
      res.cookies.set('eq_session', '', { path: '/', maxAge: 0 });
      return res;
    } catch {
      return NextResponse.next();
    }
  }
  if (isPublicPath(pathname)) return NextResponse.next();

  const loginUrl = new URL('/login', req.url);
  const dest = `${pathname}${search}`;
  loginUrl.searchParams.set('next', dest.startsWith('/') && !dest.startsWith('//') ? dest : '/');

  const token = req.cookies.get('eq_session')?.value;
  if (!token) return NextResponse.redirect(loginUrl);

  // Opaque token — must be validated against the session store (presence alone proves nothing).
  try {
    const r = await fetch(`${API}/auth/me`, {
      headers: { cookie: `eq_session=${token}` },
    });
    if (!r.ok) {
      const res = NextResponse.redirect(loginUrl);
      res.cookies.set('eq_session', '', { path: '/', maxAge: 0 });
      return res;
    }
  } catch {
    // API unreachable — fail closed rather than serve gated pages blind.
    return NextResponse.redirect(loginUrl);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api/|_next/static|_next/image|favicon.ico|pdf.worker.min.mjs|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|mjs|map|txt|xml|woff2?|webmanifest)$).*)',
  ],
};
