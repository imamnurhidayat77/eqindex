// Single source for the admin console's pages: the sidebar, the mobile
// section picker and the ⌘K palette all read this list.
// Item: { href, label, icon, hint, badge? } — badge is a key of the counts
// AdminNav loads from /admin/overview.
import { EQ365, EQX, onSite, productOf } from './products.js';

export const ADMIN_NAV = [
  { title: null, items: [
    { href: '/admin', label: 'Overview', icon: 'home', hint: 'Console home' },
  ]},
  { title: 'Results', items: [
    { href: '/admin/season', label: 'Season', icon: 'calendar', hint: 'Missing results, drafts, calendar check' },
    { href: '/admin/results/review', label: 'Review results', icon: 'check', hint: 'Approve imports before they go public', badge: 'drafts' },
    { href: '/admin/import', label: 'CSV import', icon: 'upload', hint: 'Upload organiser results' },
    { href: '/admin/assistant', label: 'Import assistant', icon: 'sparkle', hint: 'Link, PDF or pasted results' },
    { href: '/admin/results/add', label: 'Add result', icon: 'plus', hint: 'Manual single entry' },
  ]},
  // EQEvents admin (lib/products.js): the shows organisers run.
  { title: 'Shows', items: [
    { href: '/admin/live', label: 'Live shows', icon: 'clock', hint: 'Organiser shows: watch, open, hide' },
    { href: '/admin/organizers', label: 'Organisers', icon: 'badge', hint: 'Approve organisers, link their shows' },
    { href: '/admin/sponsor-exchange', label: 'Sponsor Exchange', icon: 'users', hint: 'Rider sponsor profiles and brand briefs to check' },
    { href: '/admin/brands', label: 'Sponsor brands', icon: 'tag', hint: 'Link organisers\' sponsor logos to one brand, merge duplicates' },
  ]},
  // EQ365 second-hand tack (lib/products.js), its own admin on its own site.
  { title: 'EQ365', items: [
    { href: '/admin/eq365', label: 'Overview', icon: 'gauge', hint: 'Listings and what needs you' },
    { href: '/admin/eq365/listings', label: 'Rider listings', icon: 'check', hint: 'Approve tack riders post', badge: 'eq365Listings' },
    { href: '/admin/eq365/products', label: 'All listings', icon: 'tag', hint: 'Every listing, photos and prices' },
    { href: '/admin/eq365/enquiries', label: 'Enquiries', icon: 'users', hint: 'Messages buyers sent sellers', badge: 'eq365Enquiries' },
    { href: '/admin/eq365/banners', label: 'Home banners', icon: 'sparkle', hint: 'Carousel slides and sponsor ads on the EQ365 home' },
    { href: '/admin/eq365/categories', label: 'Categories', icon: 'layers', hint: 'Tack categories' },
  ]},
  // EQX horses for sale, lease or syndication: its own admin on its own site.
  { title: 'EQX', items: [
    { href: '/admin/eqx', label: 'EQX horses', icon: 'horse', hint: 'Horses marked for sale, lease or syndication', badge: 'eqxListings' },
    { href: '/admin/horse-claims', label: 'Horse claims', icon: 'badge', hint: 'Owners claiming a horse to list it on EQX', badge: 'horseClaims' },
  ]},
  { title: 'Queues', items: [
    { href: '/admin/review', label: 'Naming review', icon: 'type', hint: 'Resolve ambiguous names', badge: 'review' },
    { href: '/admin/claims', label: 'Rider claims', icon: 'badge', hint: 'Approve ownership', badge: 'claims' },
    { href: '/admin/corrections', label: 'Corrections', icon: 'inbox', hint: 'Triage public reports', badge: 'corrections' },
    { href: '/admin/breeders/missing', label: 'Missing breeders', icon: 'horse', hint: 'New horses with no breeder', badge: 'breeders' },
    { href: '/admin/stallions/missing', label: 'Missing stallions', icon: 'horse', hint: 'New horses with no sire', badge: 'stallions' },
    { href: '/admin/series-review', label: 'Series review', icon: 'tag', hint: 'Classes without a series tag' },
  ]},
  { title: 'Records', items: [
    { href: '/admin/horses', label: 'Horses', icon: 'horse', hint: 'Profiles & visibility' },
    { href: '/admin/horses/merge', label: 'Merge horses', icon: 'merge', hint: 'Fold duplicates together' },
    { href: '/admin/breeders', label: 'Breeders / Producers', icon: 'badge', hint: 'Master list horses pick from' },
    { href: '/admin/talent', label: 'Talent squads', icon: 'trophy', hint: 'ESNZ squads and their ferns' },
    { href: '/admin/riders', label: 'Riders', icon: 'user', hint: 'Regions & visibility' },
    { href: '/admin/riders/merge', label: 'Merge riders', icon: 'merge', hint: 'Fold duplicates together' },
    { href: '/admin/events', label: 'Events', icon: 'calendar', hint: 'Details, on/off, edit results' },
    { href: '/admin/classes', label: 'Classes', icon: 'list', hint: 'Per-class tracking switches' },
  ]},
  { title: 'Setup', items: [
    { href: '/admin/seasons', label: 'Seasons', icon: 'clock', hint: 'Season dates' },
    { href: '/admin/series', label: 'Series', icon: 'trophy', hint: 'Qual rules & labelling' },
    { href: '/admin/categories', label: 'Categories', icon: 'layers', hint: 'Rider category titles & matching' },
    { href: '/admin/scoring', label: 'Scoring', icon: 'sliders', hint: 'Rules versions & preview' },
    { href: '/admin/rating', label: 'Rating', icon: 'gauge', hint: 'Model B weights' },
  ]},
  { title: 'System', items: [
    { href: '/admin/users', label: 'Users', icon: 'users', hint: 'Roles & sessions' },
    { href: '/admin/activity', label: 'Audit log', icon: 'history', hint: 'Every change, who and when' },
    { href: '/admin/data', label: 'Data tools', icon: 'database', hint: 'Backup & maintenance' },
    { href: '/admin/settings', label: 'Settings', icon: 'settings', hint: 'Password, sessions & workspace' },
  ]},
];

export const ADMIN_ITEMS = ADMIN_NAV.flatMap((s) => s.items);

// The EQ365 shop admin is its own console: under /admin/eq365 the sidebar
// lists only the shop's pages, and the main admin links to it with one entry.
export const SHOP_ADMIN = '/admin/eq365';
export const isShopAdmin = (pathname) => pathname === SHOP_ADMIN || String(pathname || '').startsWith(`${SHOP_ADMIN}/`);
const SHOP_SECTION = ADMIN_NAV.find((s) => s.title === 'EQ365');
export const SHOP_ADMIN_NAV = [{ title: null, items: SHOP_SECTION.items }];
const SHOP_ENTRY = { href: SHOP_ADMIN, label: 'EQ365 admin', icon: 'tag', hint: 'Tack listings, enquiries and banners' };

// The sections one site's admin shows: its own pages plus the shared ones
// (Overview, Users, Audit log, Settings). No product = every page.
export function adminNavFor(product) {
  const shows = (href) => {
    const owner = productOf(href);
    // The EQ365 site's /admin redirects to the shop overview, so no second "Overview".
    if ((product === EQ365 || product === EQX) && href === '/admin') return false;
    // EQ365 pages only in the EQ365 admin (or combined local mode); other
    // admins don't mention the shop (Imam 2026-12-09). Before EQ365 has its
    // own site, the shop admin opens from the account menu on shop pages.
    return onSite(owner, product);
  };
  return ADMIN_NAV
    .map((s) => ({ ...s, items: s.items.filter((it) => shows(it.href)) }))
    .map((s) => (s.title === SHOP_SECTION.title && !product ? { ...s, items: [SHOP_ENTRY] } : s))
    .filter((s) => s.items.length);
}

// The nav item a path belongs to: longest matching href wins, so
// /admin/horses/merge lights up "Merge horses", not "Horses".
export function activeAdminHref(pathname) {
  const p = pathname || '/admin';
  let best = '/admin';
  for (const { href } of ADMIN_ITEMS) {
    if (href === '/admin') continue;
    if ((p === href || p.startsWith(`${href}/`)) && href.length > best.length) best = href;
  }
  return best;
}

// Breadcrumb trail for the console top bar: [{ label, href? }].
// Section title (no link), the nav page, then a detail crumb for deeper URLs.
export function adminCrumbs(pathname) {
  const p = (pathname || '/admin').replace(/\/+$/, '') || '/admin';
  const href = activeAdminHref(p);
  const item = ADMIN_ITEMS.find((i) => i.href === href);
  const section = ADMIN_NAV.find((s) => s.items.some((i) => i.href === href));
  const crumbs = [];
  if (section?.title) crumbs.push({ label: section.title });
  crumbs.push({ label: item?.label || 'Overview', href });
  if (p !== href && p.startsWith(`${href}/`)) {
    const rest = p.slice(href.length + 1).split('/');
    const last = rest[rest.length - 1];
    const detail = last === 'results' ? 'Edit results' : last === 'new' ? 'New' : href === '/admin/results/review' ? 'Draft' : 'Details';
    crumbs.push({ label: detail });
  }
  return crumbs;
}

// Audit log action codes ("horse.merge", "import_batch.undo") as words.
export function actionLabel(action) {
  const words = String(action || '').split(/[._-]/).filter(Boolean);
  if (!words.length) return 'Change';
  const s = words.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Audit actors are stored as "Name <user-uuid>"; the id is noise on screen.
export function actorName(actor) {
  const name = String(actor || '').replace(/\s*<[^>]*>\s*$/, '').trim();
  if (/^anonymous$/i.test(name)) return 'a visitor';
  return name || 'system';
}

// Boss Media (photos, merch, sponsors, studio) and EQ365 write to the same
// audit log. The EQIndex console overview only shows results and records work.
const BOSS_MEDIA_ACTION = /^(eq365|merch|buyer|moments|media|photo|reel|sponsor|prebook|pre_book|order|payout|studio|organi[sz]er|volunteer|stripe)\b|upload-code/i;
export function isConsoleActivity(action) {
  return !!action && !BOSS_MEDIA_ACTION.test(String(action));
}

// Audit detail JSON as one readable line: "rows 470 · source EVOEVENTS".
// Nested values are summarised so a big payload can't flood the table.
export function detailText(detail) {
  if (!detail || typeof detail !== 'object') return '';
  return Object.entries(detail)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => {
      const val = Array.isArray(v) ? `${v.length} item${v.length === 1 ? '' : 's'}`
        : typeof v === 'object' ? '{…}' : String(v);
      return `${k.replace(/_/g, ' ')} ${val.length > 40 ? `${val.slice(0, 39)}…` : val}`;
    })
    .join(' · ');
}
