'use client';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { useSeason } from './global';
import Dropdown from './Dropdown';
import { useAuth } from './auth';
import { useDismiss } from './useDismiss';
import { isPublicPath } from '../lib/public-paths';
import AdminIcon from './AdminIcon';
import { groupNav } from '../lib/nav-groups.mjs';
import { BRAND_HEAD, BRAND_TAIL, EQ365, EQEVENTS, EQINDEX, EQX, PIX6, PRODUCT_NAMES, brandParts, SITE_NAME, crossUrl, currentProduct, onSite, productOf, productUrls, sisterSites } from '../lib/products';
import { SHOP_NAV, SavedLink, ShopSearch } from './eq365/ShopHeader';
import { BOSSMEDIA_URL, MEDIA_NAME } from '../lib/bossmedia';

// Short header for logged-out visitors: only the public tabs (PUBLIC_NAV).
// While /auth/me is still loading, show the app nav when the visitor is
// almost certainly signed in, so it doesn't pop in on every page load:
//  - gated pages: proxy already turned away anyone without a session
//  - public pages: the "signed in last visit" hint from AuthProvider
function useLandingHidden() {
  const { user, loading, hint } = useAuth();
  const pathname = usePathname() || '/';
  if (user) return false;
  if (!loading) return true;
  return !(hint || !isPublicPath(pathname));
}

const PRODUCT = currentProduct();

// Sister sites at the end of the nav: the other products (lib/products.js)
// and EQMedia, the photo and merch shop (Charles 2026-12-08). EQ365 goes
// and EQX (horses, Charles 2026-12-10) go last, the two marketplaces side by side.
const PRODUCT_SITES = sisterSites(PRODUCT);
const MARKETS = [EQ365, EQX];
const SISTER_SITES = [
  ...PRODUCT_SITES.filter((s) => !MARKETS.includes(s.product)),
  { href: crossUrl(BOSSMEDIA_URL, '/'), label: MEDIA_NAME },
  ...PRODUCT_SITES.filter((s) => MARKETS.includes(s.product)),
];

// Flat interest-group tabs. On a split deploy each site keeps its own tabs
// (lib/products.js) and links to the other site at the end.
const ALL_NAV = [
  // EQIndex has no Home tab: its logo goes home (Imam 2026-12-10, fewer tabs).
  { href: '/', label: 'Shows', match: (p) => p === '/', only: EQEVENTS },
  { href: '/events', label: 'Events', match: (p) => p.startsWith('/events') },
  // Shows lists the shows to enter, so EQEvents has no separate Enter tab
  // (Charles 2026-12-10 "Is Show and Enter the same thing??"). The combined
  // site keeps it, its home is results.
  { href: '/enter', label: 'Enter', match: (p) => p.startsWith('/enter'), not: EQEVENTS },
  { href: '/live', label: 'Live', match: (p) => p.startsWith('/live') },
  // Free picking game on featured classes (Charles 2026-12-10), its own
  // site since then: a header chip elsewhere, a tab only in combined mode.
  { href: '/picks', label: 'PIX6', match: (p) => p.startsWith('/picks'), not: PIX6 },
  // The PIX6 site's own tab: its game days.
  { href: '/', label: 'Game days', match: (p) => p === '/' || p.startsWith('/picks'), only: PIX6 },
  // Sponsors and their season and show deals (Charles 2026-12-10).
  { href: '/market', label: 'EQMarket', match: (p) => p.startsWith('/market') },
  { href: '/riders', label: 'Riders', match: (p) => p.startsWith('/riders') },
  // Tabs with the same group fold into one dropdown (NavGroup) named after it.
  { href: '/horses', label: 'All horses', group: 'Horses', match: (p) => p.startsWith('/horses') },
  { href: '/stallions', label: 'Stallions', group: 'Horses', match: (p) => p.startsWith('/stallions') },
  { href: '/breeders', label: 'Breeders / Producers', group: 'Horses', match: (p) => p.startsWith('/breeders') },
  { href: '/series', label: 'Series', match: (p) => p.startsWith('/series') },
  { href: '/standings', label: 'Standings', match: (p) => p.startsWith('/standings') },
  // The whole sport in numbers plus a per-venue breakdown (Charles 2026-12-09).
  { href: '/industry', label: 'Industry', match: (p) => p.startsWith('/industry') },
  // Horses for sale, lease or syndication (Charles 2026-12-09), public. Its
  // own site since 2026-12-10: a header chip elsewhere, a tab only in combined mode.
  { href: '/eqx', label: 'EQX', match: (p) => p.startsWith('/eqx'), not: EQX },
  // The EQX site's own tabs: its horse list, listing a horse (on EQX itself,
  // Imam 2026-12-11) and the member's own listings.
  { href: '/', label: 'Horses', match: (p) => p === '/' || p === '/eqx' || p.startsWith('/eqx/horse'), only: EQX },
  { href: '/eqx/list', label: 'List your horse', match: (p) => p.startsWith('/eqx/list'), only: EQX },
  { href: '/eqx/mine', label: 'My listings', match: (p) => p.startsWith('/eqx/mine'), only: EQX },
  // Watchlist sits in the account menu (UserMenu), not in the tabs.
  // A tab only on EQEvents: the combined site reaches it from the user menu.
  { href: '/account', label: 'My entries', match: (p) => p.startsWith('/account'), only: EQEVENTS },
];


// EQ365 pages wear the shop's own header (brand, marketplace tabs, cart),
// also while the shop is served under EQIndex/EQEvents before it has its domain.
const isShopPath = (p) => p === '/eq365' || p.startsWith('/eq365/');
export function useShopHeader() {
  const pathname = usePathname() || '/';
  return isShopPath(pathname) || (PRODUCT === EQ365 && !pathname.startsWith('/admin'));
}

// From the shop: the other two products (their own site when it has a URL,
// else this deploy when it serves them) and EQMedia.
const homeHere = { [EQINDEX]: '/', [EQEVENTS]: '/enter', [EQX]: '/eqx' };
export const SHOP_SISTERS = [
  ...[EQINDEX, EQEVENTS, EQX].map((p) => {
    const url = productUrls()[p];
    const href = url ? crossUrl(url, '/') : !PRODUCT || PRODUCT === p ? homeHere[p] : null;
    return { href, label: PRODUCT_NAMES[p] };
  }).filter((s) => s.href),
  { href: crossUrl(BOSSMEDIA_URL, '/'), label: MEDIA_NAME },
];

export const NAV = ALL_NAV.filter((item) => (item.only ? item.only === PRODUCT
  : item.not !== PRODUCT && onSite(productOf(item.href), PRODUCT)));

// Tabs a visitor without an account can open (everything else asks to log in).
export const PUBLIC_NAV = NAV.filter((item) => isPublicPath(item.href));

export default function Navbar() {
  const pathname = usePathname() || '/';
  const visitor = useLandingHidden();
  const [open, setOpen] = useState(false);
  const menuRef = useDismiss(open, () => setOpen(false));
  const shop = useShopHeader();
  const { user } = useAuth();
  const items = shop ? SHOP_NAV.filter((i) => !i.signedIn || user) : visitor ? PUBLIC_NAV : NAV;
  const sisters = shop ? SHOP_SISTERS : SISTER_SITES;
  const entries = useMemo(() => (shop ? items : groupNav(items)), [shop, items]);
  // The shop row (tabs, EQ sites, search, saved, cart, log in) needs ~1200px.
  // EQIndex/EQEvents show their tabs from 1024px: whatever does not fit goes
  // into a "More" menu (PriorityTabs), so the row never runs past the page.
  const wide = shop ? 'hidden min-[1200px]:flex' : 'hidden lg:flex';
  const narrow = shop ? 'min-[1200px]:hidden' : 'lg:hidden';
  const linkCls = (active) =>
    `no-underline whitespace-nowrap text-[14px] font-semibold px-3 py-2 transition-colors hover:text-white ${
      active ? 'text-white underline decoration-1 underline-offset-[10px]' : shop ? 'text-white/85' : 'text-white/60'
    }`;
  return (
    <span ref={menuRef} className="contents">
      {shop ? (
        <>
          <nav aria-label="Main" className={`${wide} gap-1`}>
            {items.map((item) => (
              <Link key={item.href} href={item.href} className={linkCls(item.match(pathname))}>
                {item.label}
              </Link>
            ))}
            {!!sisters.length && (
              <span className="flex items-center gap-2 border-l border-line ml-2 pl-4">
                <span className="hidden min-[1440px]:flex items-center gap-2">
                  {sisters.map((site) => <SisterLink key={site.href} site={site} arrow={false} />)}
                </span>
                <SisterMenu sites={sisters} className="min-[1440px]:hidden" />
              </span>
            )}
          </nav>
        </>
      ) : (
        <>
          <nav aria-label="Main" className={`${wide} flex-1 min-w-0 items-center gap-1`}>
            <PriorityTabs items={entries} pathname={pathname} linkCls={linkCls} />
            {!!sisters.length && (
              <span className="flex shrink-0 items-center gap-2 border-l border-line ml-2 pl-4">
                <span className="hidden xl:flex items-center gap-2">
                  {sisters.map((site) => <SisterLink key={site.href} site={site} arrow={false} />)}
                </span>
                <SisterMenu sites={sisters} className="xl:hidden" />
              </span>
            )}
          </nav>
        </>
      )}
      <button
        className={`${narrow} inline-flex items-center justify-center bg-card border border-line rounded-lg text-body w-10 h-10`}
        onClick={() => setOpen((o) => !o)}
        aria-label="Menu"
        aria-expanded={open}
      >
        <AdminIcon name="menu" className="w-4 h-4" />
      </button>
      {open && (
        <div className={`absolute top-[72px] left-0 right-0 ${narrow} bg-navbg border-b border-line px-7 py-2 flex flex-col max-h-[70vh] overflow-y-auto`}>
          {shop ? (
            <div className="py-2 border-b border-line/50">
              <ShopSearch mobile onGo={() => setOpen(false)} />
            </div>
          ) : !visitor && (
            <div className="py-2 border-b border-line/50">
              <NavSearch mobile onGo={() => setOpen(false)} />
            </div>
          )}
          {entries.map((entry) => (entry.items ? (
            <div key={entry.href} className="py-2 border-b border-line/50">
              <span className="block pt-1 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">{entry.label}</span>
              {entry.items.map((item) => (
                <Link key={item.href} href={item.href} onClick={() => setOpen(false)}
                  className={`block no-underline text-[15px] py-2 pl-3 ${item.match(pathname) ? 'text-white font-semibold' : 'text-muted'}`}>
                  {item.label}
                </Link>
              ))}
            </div>
          ) : (
            <Link
              key={entry.href}
              href={entry.href}
              onClick={() => setOpen(false)}
              className={`no-underline text-[15px] py-3 border-b border-line/50 last:border-0 ${
                entry.match(pathname) ? 'text-white font-semibold' : 'text-muted'
              }`}
            >
              {entry.label}
            </Link>
          )))}
          {!!sisters.length && (
            <div className="flex flex-wrap gap-2 py-3">
              {sisters.map((site) => <SisterLink key={site.href} site={site} />)}
            </div>
          )}
        </div>
      )}
      {/* Pushes the tools right; on EQIndex/EQEvents the wide nav fills this room itself. */}
      <span className={shop ? 'flex-1' : `flex-1 ${narrow}`} />
    </span>
  );
}

// Tabs that fit the row, the rest under "More" (priority+ navigation). Tab
// widths come from an invisible copy of the row, measured once per render;
// the row's own width is watched, so resizing moves tabs in and out.
// Tabs sit 4px apart (gap-1); a few pixels spare so rounding never clips.
const TAB_GAP = 4;
const FIT_SLACK = 4;
function PriorityTabs({ items, pathname, linkCls }) {
  const rowRef = useRef(null);
  const measureRef = useRef(null);
  const [shown, setShown] = useState(items.length);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return undefined;
    const fit = () => {
      const widths = [...measure.children].map((el) => el.getBoundingClientRect().width + TAB_GAP);
      const more = widths.pop(); // last child is the More button
      const room = row.clientWidth - FIT_SLACK;
      let used = 0;
      let n = 0;
      while (n < widths.length && used + widths[n] + (n + 1 < widths.length ? more : 0) <= room) used += widths[n++];
      setShown(n);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    return () => ro.disconnect();
  }, [items]);
  const rest = items.slice(shown);
  return (
    <span ref={rowRef} className="relative flex min-w-0 flex-1 items-center gap-1 [overflow-x:clip]">
      <span ref={measureRef} aria-hidden="true" className="invisible pointer-events-none absolute left-0 top-0 flex gap-1">
        {items.map((item) => (
          <span key={item.href} className={item.items ? `${linkCls(false)} inline-flex items-center gap-1` : linkCls(false)}>
            {item.label}{item.items && <Chevron />}
          </span>
        ))}
        <span className={`${linkCls(false)} inline-flex items-center gap-1`}>More<Chevron /></span>
      </span>
      {items.slice(0, shown).map((item) => (item.items ? (
        <MoreMenu key={item.href} label={item.label} items={item.items} pathname={pathname} linkCls={linkCls} />
      ) : (
        <Link key={item.href} href={item.href} className={`${linkCls(item.match(pathname))} shrink-0`}>{item.label}</Link>
      )))}
      {rest.length > 0 && <MoreMenu items={rest.flatMap((e) => e.items || [e])} pathname={pathname} linkCls={linkCls} />}
    </span>
  );
}

const Chevron = () => (
  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);

// A dropdown of tabs: a group (Horses) or the "More" overflow.
function MoreMenu({ label = 'More', items, pathname, linkCls }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const active = items.some((item) => item.match(pathname));
  return (
    <span ref={ref} className="relative shrink-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${linkCls(active)} inline-flex items-center gap-1`}>
        {label}<Chevron />
      </button>
      {open && (
        <span className="absolute left-0 top-[calc(100%+8px)] z-20 flex min-w-[180px] flex-col border border-line bg-navbg p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          {items.map((item) => (
            <Link key={item.href} href={item.href} onClick={close}
              className={`px-3 py-2 text-[14px] font-semibold no-underline hover:bg-white/[0.06] ${item.match(pathname) ? 'text-white' : 'text-white/70'}`}>
              {item.label}
            </Link>
          ))}
        </span>
      )}
    </span>
  );
}

// Wordmark at the start of the header: this site's, or EQ365's on shop pages.
export function SiteBrand() {
  const shop = useShopHeader();
  const name = shop ? PRODUCT_NAMES[EQ365] : SITE_NAME;
  const [head, tail] = shop ? brandParts(name) : [BRAND_HEAD, BRAND_TAIL];
  const home = shop && PRODUCT !== EQ365 ? '/eq365' : '/';
  return (
    <Link href={home} aria-label={`${name} home`} className="flex items-center gap-2 no-underline font-semibold text-[18px] tracking-[-0.03em] whitespace-nowrap">
      <span className="text-[#FFD700] border-[1.5px] border-[#FFD700] rounded-full w-[24px] h-[24px] inline-flex items-center justify-center text-[13px]" aria-hidden="true">✕</span>
      <span><span className="text-white">{head}</span><span className="text-[#FFD700]">{tail}</span></span>
    </Link>
  );
}

// Right side of the header before the user menu: the shop's search and cart
// on shop pages, the horse/rider/event search on EQIndex, nothing on EQEvents.
export function HeaderTools() {
  if (useShopHeader()) return <span className="flex shrink-0 items-center gap-2"><ShopSearch /><SavedLink /></span>;
  return PRODUCT && PRODUCT !== EQINDEX ? null : <NavSearchButton />;
}

// Sister site as a small outlined chip with its wordmark ("EQ" white, tail
// gold), so it reads as a different site and not as one more tab.
export function SisterLink({ site, arrow = true }) {
  const [head, tail] = brandParts(site.label);
  return (
    <a
      href={site.href}
      className="inline-flex items-center gap-1.5 h-9 px-3 border border-white/30 text-[14px] font-semibold tracking-[-0.02em] no-underline whitespace-nowrap transition-[border-color,background-color,transform] duration-150 ease-out hover:border-white hover:bg-white/[0.06] active:scale-[0.97] motion-reduce:active:scale-100"
    >
      <span><span className="text-white">{head}</span><span className="text-[#FFD700]">{tail}</span></span>
      {arrow && <span aria-hidden="true" className="text-white/60 text-[12px]">↗</span>}
    </a>
  );
}

// The sister sites folded into one "EQ sites" button, for headers that
// lack the room for three chips.
function SisterMenu({ sites, className = '' }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  return (
    <span ref={ref} className={`relative ${className}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 h-9 px-3 border border-white/30 text-[14px] font-semibold tracking-[-0.02em] text-white whitespace-nowrap transition-[border-color,background-color,transform] duration-150 ease-out hover:border-white hover:bg-white/[0.06] active:scale-[0.97] motion-reduce:active:scale-100">
        EQ sites<svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-white/60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <span className={`absolute left-0 top-[calc(100%+8px)] z-20 flex min-w-[180px] flex-col border border-line bg-navbg p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]`}>
          {sites.map((site) => (
            <a key={site.href} href={site.href} onClick={close} className="flex items-center justify-between gap-3 px-3 py-2 text-[14px] font-semibold no-underline hover:bg-white/[0.06]">
              <span><span className="text-white">{head}</span><span className="text-[#FFD700]">{tail}</span></span>
              <span aria-hidden="true" className="text-white/60 text-[12px]">↗</span>
            </a>
          ))}
        </span>
      )}
    </span>
  );
}

// Desktop: a magnifier that opens the search under the header, so the row
// keeps its room for the tabs. Phones search from the menu.
function NavSearchButton() {
  const hidden = useLandingHidden();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  if (hidden) return null;
  return (
    <div ref={ref} className="relative hidden lg:block">
      <button type="button" aria-label="Search horses, riders and events" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="inline-flex h-10 w-10 items-center justify-center text-white transition-[opacity,transform] duration-150 ease-out hover:opacity-70 active:scale-[0.97] motion-reduce:active:scale-100">
        <AdminIcon name="search" className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-20 w-[320px] border border-line bg-navbg p-2 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          <NavSearch mobile onGo={close} />
        </div>
      )}
    </div>
  );
}

export function NavSearch({ mobile = false, onGo = null }) {
  const router = useRouter();
  const hidden = useLandingHidden();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [hits, setHits] = useState([]);
  const timer = useRef(null);
  const seq = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  function onType(v) {
    setQ(v); setHi(0);
    clearTimeout(timer.current);
    if (v.trim().length < 2) { setHits([]); setOpen(false); return; }
    timer.current = setTimeout(async () => {
      const my = ++seq.current;
      const s = v.trim();
      try {
        const [hj, rj, ej] = await Promise.all([
          (await fetch(`${API}/api/horses/search?q=${encodeURIComponent(s)}&limit=4`)).json().catch(() => ({})),
          (await fetch(`${API}/api/riders/search?q=${encodeURIComponent(s)}&limit=4`)).json().catch(() => ({})),
          (await fetch(`${API}/api/events/search?q=${encodeURIComponent(s)}&limit=4`)).json().catch(() => ({})),
        ]);
        if (seq.current !== my) return; // stale response
        const h = (Array.isArray(hj.data) ? hj.data : [])
          .map((x) => ({ id: x.id, name: x.name, kind: 'horse' }));
        const r = (Array.isArray(rj.data) ? rj.data : [])
          .map((x) => ({ id: x.id, name: x.name, kind: 'rider' }));
        const e = (Array.isArray(ej.data) ? ej.data : [])
          .map((x) => ({ id: x.id, name: x.name, sub: x.venue, kind: 'event' }));
        setHits([...h, ...r, ...e]);
        setOpen(true);
      } catch {
        if (seq.current === my) { setHits([]); setOpen(true); }
      }
    }, 250);
  }

  function go(i) {
    const t = hits[i];
    if (!t) return;
    setOpen(false); setQ(''); setHits([]); clearTimeout(timer.current);
    const base = t.kind === 'horse' ? 'horses' : t.kind === 'rider' ? 'riders' : 'events';
    if (onGo) onGo();
    router.push(`/${base}/${t.id}`);
  }

  return (
    hidden ? null :
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input
        value={q}
        onChange={(e) => onType(e.target.value)}
        onFocus={() => { if (hits.length) setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') go(hi);
          else if (e.key === 'Escape') setOpen(false);
        }}
        autoFocus={mobile}
        placeholder="Search…"
        aria-label="Search horses, riders and events"
        className={`bg-card border border-line rounded-lg text-body px-3 h-10 text-[14px] placeholder:text-faint transition-[border-color] duration-150 focus:border-muted focus:outline-none ${mobile ? 'w-full' : 'w-[180px] min-[1680px]:w-[260px]'}`}
      />
      {open && !!hits.length && (
        <div className={`absolute z-20 mt-1 overflow-hidden rounded-lg border border-line bg-card2 shadow-xl ${mobile ? 'left-0 right-0' : 'right-0 w-[260px]'}`}>
          {hits.map((t, i) => (
            <button key={`${t.kind}-${t.id}`} onMouseDown={(e) => e.preventDefault()} onClick={() => go(i)}
              onMouseEnter={() => setHi(i)}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] ${i === hi ? 'bg-white/10' : ''}`}>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-white">{t.name}</span>
                {t.sub ? <span className="block truncate text-[11px] text-muted">{t.sub}</span> : null}
              </span>
              <span className="ml-2 shrink-0 text-[12px] text-muted">
                {t.kind === 'horse' ? 'Horse' : t.kind === 'rider' ? 'Rider' : 'Event'}
              </span>
            </button>
          ))}
        </div>
      )}
      {open && q.trim().length >= 2 && !hits.length && (
        <div className={`absolute z-20 mt-1 rounded-lg border border-line bg-card2 px-3 py-2 text-[12px] text-muted ${mobile ? 'left-0 right-0' : 'right-0 w-[260px]'}`}>
          No horses, riders or events found.
        </div>
      )}
    </div>
  );
}

export function NavSeason() {
  const { season, seasons, setSeason } = useSeason();
  const hidden = useLandingHidden();
  if (hidden) return null;
  return (
    <span title="Season filter — applies to Horses, Riders & Events lists" className="hidden sm:block">
      <Dropdown ariaLabel="Season filter" value={season} placeholder="Season: All"
        options={[{ value: '', label: 'Season: All' },
          ...seasons.map((s) => ({ value: s, label: `Season ${s.replace('-', '/')}` }))]}
        onSelect={(o) => setSeason(o.value)}
        buttonClassName="bg-card max-w-[170px]" menuClassName="min-w-[170px]" />
    </span>
  );
}
