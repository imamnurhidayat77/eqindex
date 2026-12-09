'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { useSeason } from './global';
import Dropdown from './Dropdown';
import { useAuth } from './auth';
import { useDismiss } from './useDismiss';
import { isPublicPath } from '../lib/public-paths';
import AdminIcon from './AdminIcon';
import { BRAND_TAIL, EQ365, EQEVENTS, EQINDEX, PRODUCT_NAMES, SITE_NAME, crossUrl, currentProduct, onSite, productOf, productUrls, sisterSites } from '../lib/products';
import { CartButton, SHOP_NAV, SavedLink, ShopSearch } from './eq365/ShopHeader';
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
// last so the marketplace button stands at the end (Charles 2026-12-09).
const PRODUCT_SITES = sisterSites(PRODUCT);
const SISTER_SITES = [
  ...PRODUCT_SITES.filter((s) => s.product !== EQ365),
  { href: BOSSMEDIA_URL, label: MEDIA_NAME },
  ...PRODUCT_SITES.filter((s) => s.product === EQ365),
];

// Flat interest-group tabs. On a split deploy each site keeps its own tabs
// (lib/products.js) and links to the other site at the end.
const ALL_NAV = [
  { href: '/', label: PRODUCT === EQEVENTS ? 'Shows' : 'Home', match: (p) => p === '/' },
  { href: '/events', label: 'Events', match: (p) => p.startsWith('/events') },
  // Riders enter shows here, spectators follow the ring (both public).
  { href: '/enter', label: 'Enter', match: (p) => p.startsWith('/enter') },
  { href: '/live', label: 'Live', match: (p) => p.startsWith('/live') },
  { href: '/series', label: 'Series', match: (p) => p.startsWith('/series') },
  { href: '/standings', label: 'Standings', match: (p) => p.startsWith('/standings') },
  { href: '/riders', label: 'Riders', match: (p) => p.startsWith('/riders') },
  { href: '/horses', label: 'Horses', match: (p) => p.startsWith('/horses') },
  { href: '/stallions', label: 'Stallions', match: (p) => p.startsWith('/stallions') },
  { href: '/breeders', label: 'Breeders', match: (p) => p.startsWith('/breeders') },
  // Watchlists — the old /dashboard URL redirects here.
  // Photos & reels live on Boss Media now (no nav entries here).
  { href: '/watchlist', label: 'Watchlist', match: (p) => p.startsWith('/watchlist') || p.startsWith('/dashboard') },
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
const homeHere = { [EQINDEX]: '/', [EQEVENTS]: '/enter' };
export const SHOP_SISTERS = [
  ...[EQINDEX, EQEVENTS].map((p) => {
    const url = productUrls()[p];
    const href = url ? crossUrl(url, '/') : !PRODUCT || PRODUCT === p ? homeHere[p] : null;
    return { href, label: PRODUCT_NAMES[p] };
  }).filter((s) => s.href),
  { href: BOSSMEDIA_URL, label: MEDIA_NAME },
];

export const NAV = ALL_NAV.filter((item) => (item.only ? item.only === PRODUCT : onSite(productOf(item.href), PRODUCT)));

// Tabs a visitor without an account can open (everything else asks to log in).
export const PUBLIC_NAV = NAV.filter((item) => isPublicPath(item.href));

export default function Navbar() {
  const pathname = usePathname() || '/';
  const visitor = useLandingHidden();
  const [open, setOpen] = useState(false);
  const menuRef = useDismiss(open, () => setOpen(false));
  const shop = useShopHeader();
  const items = shop ? SHOP_NAV : visitor ? PUBLIC_NAV : NAV;
  const sisters = shop ? SHOP_SISTERS : SISTER_SITES;
  // A few tabs plus three sister chips fit from 1024px, the full EQIndex set
  // needs 1440px. Narrower screens get the menu button (chips are in it).
  const few = shop || visitor || PRODUCT === EQEVENTS || PRODUCT === EQ365;
  // The shop row (tabs, EQ sites, search, saved, cart, log in) needs ~1200px.
  const wide = shop ? 'hidden min-[1200px]:flex' : few ? 'hidden lg:flex' : 'hidden min-[1440px]:flex';
  const narrow = shop ? 'min-[1200px]:hidden' : few ? 'lg:hidden' : 'min-[1440px]:hidden';
  const linkCls = (active) =>
    `no-underline whitespace-nowrap text-[14px] font-semibold px-3 py-2 transition-colors hover:text-white ${
      active ? 'text-white underline decoration-1 underline-offset-[10px]' : shop ? 'text-white/85' : 'text-white/60'
    }`;
  return (
    <span ref={menuRef} className="contents">
      <nav aria-label="Main" className={`${wide} gap-1`}>
        {items.map((item) => (
          <Link key={item.href} href={item.href} className={linkCls(item.match(pathname))}>
            {item.label}
          </Link>
        ))}
        {!!sisters.length && (shop ? (
          <span className="flex items-center gap-2 border-l border-line ml-2 pl-4">
            <span className="hidden min-[1440px]:flex items-center gap-2">
              {sisters.map((site) => <SisterLink key={site.href} site={site} arrow={false} />)}
            </span>
            <SisterMenu sites={sisters} className="min-[1440px]:hidden" />
          </span>
        ) : (
          <span className="flex items-center gap-2 border-l border-line ml-2 pl-4">
            {sisters.map((site) => <SisterLink key={site.href} site={site} />)}
          </span>
        ))}
      </nav>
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
          {items.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`no-underline text-[15px] py-3 border-b border-line/50 last:border-0 ${
                  active ? 'text-white font-semibold' : 'text-muted'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {!!sisters.length && (
            <div className="flex flex-wrap gap-2 py-3">
              {sisters.map((site) => <SisterLink key={site.href} site={site} />)}
            </div>
          )}
        </div>
      )}
    </span>
  );
}

// Wordmark at the start of the header: this site's, or EQ365's on shop pages.
export function SiteBrand() {
  const shop = useShopHeader();
  const name = shop ? PRODUCT_NAMES[EQ365] : SITE_NAME;
  const tail = shop ? name.slice(2) : BRAND_TAIL;
  const home = shop && PRODUCT !== EQ365 ? '/eq365' : '/';
  return (
    <Link href={home} aria-label={`${name} home`} className="flex items-center gap-2 no-underline font-semibold text-[18px] tracking-[-0.03em] whitespace-nowrap">
      <span className="text-[#FFD700] border-[1.5px] border-[#FFD700] rounded-full w-[24px] h-[24px] inline-flex items-center justify-center text-[13px]" aria-hidden="true">✕</span>
      <span><span className="text-white">EQ</span><span className="text-[#FFD700]">{tail}</span></span>
    </Link>
  );
}

// Right side of the header before the user menu: the shop's search and cart
// on shop pages, the horse/rider/event search on EQIndex, nothing on EQEvents.
export function HeaderTools() {
  if (useShopHeader()) return <span className="flex shrink-0 items-center gap-2"><ShopSearch /><SavedLink /><CartButton /></span>;
  return PRODUCT === EQEVENTS || PRODUCT === EQ365 ? null : <NavSearch />;
}

// Sister site as a small outlined chip with its wordmark ("EQ" white, tail
// gold), so it reads as a different site and not as one more tab.
export function SisterLink({ site, arrow = true }) {
  return (
    <a
      href={site.href}
      className="inline-flex items-center gap-1.5 h-9 px-3 border border-white/30 text-[14px] font-semibold tracking-[-0.02em] no-underline whitespace-nowrap transition-[border-color,background-color,transform] duration-150 ease-out hover:border-white hover:bg-white/[0.06] active:scale-[0.97] motion-reduce:active:scale-100"
    >
      <span><span className="text-white">EQ</span><span className="text-[#FFD700]">{site.label.slice(2)}</span></span>
      {arrow && <span aria-hidden="true" className="text-white/60 text-[12px]">↗</span>}
    </a>
  );
}

// The sister sites folded into one "EQ sites" button, for shop headers that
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
        <span className="absolute left-0 top-[calc(100%+8px)] z-20 flex min-w-[180px] flex-col border border-line bg-navbg p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          {sites.map((site) => (
            <a key={site.href} href={site.href} onClick={close} className="flex items-center justify-between gap-3 px-3 py-2 text-[14px] font-semibold no-underline hover:bg-white/[0.06]">
              <span><span className="text-white">EQ</span><span className="text-[#FFD700]">{site.label.slice(2)}</span></span>
              <span aria-hidden="true" className="text-white/60 text-[12px]">↗</span>
            </a>
          ))}
        </span>
      )}
    </span>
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
    <div className={`relative ${mobile ? 'block min-[1440px]:hidden' : 'hidden min-[1440px]:block'}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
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
