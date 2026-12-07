// Pages anyone can open. Everything else needs a session: proxy sends
// visitors without one to /login, so a gated page can assume the user is
// (very likely) signed in before /auth/me answers.
export const PUBLIC_PATHS = new Set([
  '/', '/login', '/register', '/register/organizer', '/forgot',
  '/about', '/contact', '/privacy', '/terms', '/glossary',
]);

// Sections open to everyone, every page under them included: /live is the
// live scoring page spectators open at the show, /enter is where riders
// enter and pay for classes (no account needed for either).
export const PUBLIC_PREFIXES = ['/live', '/enter'];

export const isPublicPath = (pathname) => PUBLIC_PATHS.has(pathname)
  || PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
