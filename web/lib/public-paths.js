// Pages anyone can open. Everything else needs a session: proxy sends
// visitors without one to /login, so a gated page can assume the user is
// (very likely) signed in before /auth/me answers.
export const PUBLIC_PATHS = new Set([
  '/', '/login', '/register', '/register/organizer', '/forgot',
  '/about', '/contact', '/privacy', '/terms', '/glossary',
]);

// Sections open to everyone, every page under them included: /live is the
// live scoring page spectators open at the show, /enter lists shows and
// their classes (the entry form itself needs an account, see below), /eq365 is
// second-hand tack, /eqx lists horses for sale and /market sponsor deals.
// /picks (was /pick-six): anyone can read the game and leaderboard; picking needs a login.
export const PUBLIC_PREFIXES = ['/live', '/enter', '/picks', '/pick-six', '/market', '/eq365', '/eqx'];

// The entry form needs an account (Imam 2026-12-11: no guest entries), so
// the horses and riders entered link to EQIndex. Order pages stay open by link.
const ENTRY_FORM = /^\/enter\/[^/]+\/new\/?$/;

export const isPublicPath = (pathname) => !ENTRY_FORM.test(pathname) && (PUBLIC_PATHS.has(pathname)
  || PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)));

// Line the login page shows when it was opened for `next`; null = none.
export function loginReason(next) {
  const [path] = String(next || '').split(/[?#]/);
  return ENTRY_FORM.test(path)
    ? 'Log in or create an account to enter this show. Your riders and horses are then linked to EQIndex, so you never type them again. You come straight back to your entry.'
    : null;
}
