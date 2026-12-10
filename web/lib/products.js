// One codebase, four sites (EQIndex, EQEvents, EQ365, EQX) (Charles 2026-12-08): EQIndex is performance
// analysis (results, series, rankings), EQEvents runs shows (entries, live
// scoring, organiser console). Each Vercel project sets NEXT_PUBLIC_PRODUCT;
// without it (local dev, old deploys) the app is one combined site.

export const EQINDEX = 'eqindex';
export const EQEVENTS = 'eqevents';
// EQ365 (Charles 2026-12-10): second-hand tack. EQX (horses) is part of
// EQIndex, EQMarket (sponsor deals) part of EQEvents.
// Will get its own domain; until then its page is served by whichever site
// links to it, because redirectFor never redirects to an unset URL.
export const EQ365 = 'eq365';
// EQX (Charles 2026-12-10, "its own button and www"): horses for sale,
// lease or syndication. Owners still mark a horse from its EQIndex profile,
// the coloured pill next to horse names links here.
export const EQX = 'eqx';
export const SHARED = 'shared';
export const PRODUCTS = [EQINDEX, EQEVENTS, EQ365, EQX];

export const PRODUCT_NAMES = { [EQINDEX]: 'EQIndex', [EQEVENTS]: 'EQEvents', [EQ365]: 'EQ365', [EQX]: 'EQX' };

// Sections that belong to EQEvents, every page under them included.
const EVENTS_PREFIXES = ['/enter', '/live', '/picks', '/pick-six', '/market', '/organizer', '/admin/live', '/admin/organizers'];
const EQ365_PREFIXES = ['/eq365', '/admin/eq365'];
const EQX_PREFIXES = ['/eqx', '/admin/eqx', '/admin/horse-claims'];

// Pages both sites serve. '/' and '/admin' are shared paths with a different
// page per site (show list vs results, show admin vs data admin).
const SHARED_PATHS = new Set(['/', '/login', '/register', '/forgot', '/account',
  '/about', '/contact', '/privacy', '/terms', '/admin', '/register/organizer']);
// /auth/* is the cross-site login handshake (lib/cross-login.js). Live
// results stay on EQEvents: EQIndex shows a "Live now" badge on the show
// that links there (Imam 2026-12-10, keep the sites separate).
const SHARED_PREFIXES = ['/admin/users', '/admin/activity', '/admin/settings', '/auth'];

const under = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function productOf(pathname) {
  const p = pathname || '/';
  if (SHARED_PATHS.has(p) || SHARED_PREFIXES.some((x) => under(p, x))) return SHARED;
  if (EVENTS_PREFIXES.some((x) => under(p, x))) return EQEVENTS;
  if (EQ365_PREFIXES.some((x) => under(p, x))) return EQ365;
  if (EQX_PREFIXES.some((x) => under(p, x))) return EQX;
  return EQINDEX;
}

export function currentProduct(value = process.env.NEXT_PUBLIC_PRODUCT) {
  const v = String(value || '').trim().toLowerCase();
  return PRODUCTS.includes(v) ? v : null;
}

const cleanBase = (v) => String(v || '').trim().replace(/\/+$/, '');

// NEXT_PUBLIC_* values reach the browser only when written out in full
// (Next inlines them at build time), so they are spelled here, not looked up.
export function productUrls(env = {
  NEXT_PUBLIC_EQINDEX_URL: process.env.NEXT_PUBLIC_EQINDEX_URL,
  NEXT_PUBLIC_EQEVENTS_URL: process.env.NEXT_PUBLIC_EQEVENTS_URL,
  NEXT_PUBLIC_EQ365_URL: process.env.NEXT_PUBLIC_EQ365_URL,
  NEXT_PUBLIC_EQX_URL: process.env.NEXT_PUBLIC_EQX_URL,
}) {
  return {
    [EQINDEX]: cleanBase(env.NEXT_PUBLIC_EQINDEX_URL),
    [EQEVENTS]: cleanBase(env.NEXT_PUBLIC_EQEVENTS_URL),
    [EQ365]: cleanBase(env.NEXT_PUBLIC_EQ365_URL),
    [EQX]: cleanBase(env.NEXT_PUBLIC_EQX_URL),
  };
}

// Where a path really lives when this site is `product`: null = serve it here.
// Never redirects when the other site's URL is unset, so a half-configured
// deploy keeps working instead of bouncing visitors to nowhere.
export function redirectFor(pathname, search, product, urls) {
  if (!product) return null;
  const owner = productOf(pathname);
  if (owner === SHARED || owner === product) return null;
  return crossUrl(urls[owner], `${pathname}${search || ''}`, product);
}

// Entry point on the other site: /auth/continue logs the visitor in there
// too (when they are logged in here), then lands on `path`. `from` names
// this site, so the other one knows which of its sisters to ask.
export function crossUrl(base, path, from = currentProduct()) {
  if (!base) return null;
  return `${base}/auth/continue?next=${encodeURIComponent(path)}${from ? `&from=${from}` : ''}`;
}

// Link target for an in-app path: relative when this site serves it,
// absolute (the other site) when it belongs to the other product.
export function hrefFor(path, product = currentProduct(), urls = productUrls()) {
  const [pathname] = String(path).split(/[?#]/);
  const owner = productOf(pathname);
  if (!product || owner === SHARED || owner === product) return path;
  return crossUrl(urls[owner], path, product) || path;
}

// Is this item shown on this site? Combined mode (no product) shows everything.
export const onSite = (itemProduct, product = currentProduct()) =>
  !product || !itemProduct || itemProduct === SHARED || itemProduct === product;

export const otherProduct = (product) => (product === EQEVENTS ? EQINDEX : product === EQINDEX ? EQEVENTS : null);

// The other split sites that have a URL, e.g. for "<name> admin" links.
export const otherSites = (product = currentProduct(), urls = productUrls()) =>
  (product ? PRODUCTS.filter((p) => p !== product && urls[p]) : []);

// The other products, as header chips: each one whose site is known, plus
// EQ365 and EQX always (their page is served here until they have a domain).
const LOCAL_HOME = { [EQ365]: '/eq365', [EQX]: '/eqx' };
export function sisterSites(product = currentProduct(), urls = productUrls()) {
  return PRODUCTS
    .filter((p) => p !== product)
    .map((p) => ({ product: p, label: PRODUCT_NAMES[p], href: urls[p] ? crossUrl(urls[p], '/', product) : LOCAL_HOME[p] || null }))
    .filter((s) => s.href);
}

// This site's name, for titles and the wordmark ("EQ" + tail).
export const SITE_NAME = PRODUCT_NAMES[currentProduct()] || PRODUCT_NAMES[EQINDEX];
export const BRAND_TAIL = SITE_NAME.slice(2);
