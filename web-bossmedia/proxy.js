// One login with the sister sites (lib/cross-login.js). Pages here are gated
// in the browser, so this proxy only runs the handshake.
import { NextResponse } from 'next/server';
import { CONTINUE_PATH, HANDOFF_PATH, continueHere, handOff, silentLoginUrl } from './lib/cross-login';

const API = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function proxy(req) {
  const { pathname } = req.nextUrl;
  if (pathname === CONTINUE_PATH) return continueHere(req, API);
  if (pathname === HANDOFF_PATH) return handOff(req, API);
  const silent = silentLoginUrl(req);
  if (silent) return NextResponse.redirect(silent);
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|mjs|map|txt|xml|woff2?|glb|gltf|mp4|webm)$).*)',
  ],
};
