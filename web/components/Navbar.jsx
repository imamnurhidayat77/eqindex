'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { useSeason } from './global';
import Dropdown from './Dropdown';
import { useAuth } from './auth';
import { useDismiss } from './useDismiss';
import { isPublicPath } from '../lib/public-paths';
import AdminIcon from './AdminIcon';

// Minimal header for logged-out visitors: logo + Join only.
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

// Flat interest-group tabs.
export const NAV = [
  { href: '/', label: 'Home', match: (p) => p === '/' },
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
];

export default function Navbar() {
  const pathname = usePathname() || '/';
  const hidden = useLandingHidden();
  const [open, setOpen] = useState(false);
  const menuRef = useDismiss(open, () => setOpen(false));
  if (hidden) return null;
  const linkCls = (active) =>
    `no-underline text-sm px-0.5 pt-5 pb-[18px] transition-colors hover:text-white ${
      active ? 'text-white border-b-2 border-gold' : 'text-muted'
    }`;
  return (
    <span ref={menuRef} className="contents">
      <nav aria-label="Main" className="hidden lg:flex gap-[14px] xl:gap-[18px]">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className={linkCls(item.match(pathname))}>
            {item.label}
          </Link>
        ))}
      </nav>
      <button
        className="lg:hidden inline-flex items-center justify-center bg-card border border-line rounded-md text-body w-8 h-8"
        onClick={() => setOpen((o) => !o)}
        aria-label="Menu"
        aria-expanded={open}
      >
        <AdminIcon name="menu" className="w-4 h-4" />
      </button>
      {/* 1024-1279px: tabs fit but the search box doesn't, so it opens in the panel. */}
      <button
        className="hidden lg:inline-flex xl:hidden items-center justify-center bg-card border border-line rounded text-muted hover:text-white w-8 h-8"
        onClick={() => setOpen((o) => !o)}
        aria-label="Search"
        aria-expanded={open}
      >
        <AdminIcon name="search" className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute top-[60px] left-0 right-0 xl:hidden bg-navbg border-b border-line px-7 py-2 flex flex-col max-h-[70vh] overflow-y-auto">
          <div className="py-2 border-b border-line/50">
            <NavSearch mobile onGo={() => setOpen(false)} />
          </div>
          {NAV.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`lg:hidden no-underline text-sm py-2.5 border-b border-line/50 last:border-0 ${
                  active ? 'text-gold font-semibold' : 'text-muted'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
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
    <div className={`relative ${mobile ? 'block xl:hidden' : 'hidden xl:block'}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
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
        placeholder="⌕  Search..."
        aria-label="Search horses, riders and events"
        className={`bg-card border border-line rounded text-body px-3 py-[7px] text-[13px] placeholder:text-muted focus:border-gold/60 focus:outline-none ${mobile ? 'w-full' : 'w-[180px]'}`}
      />
      {open && !!hits.length && (
        <div className={`absolute z-20 mt-1 overflow-hidden rounded border border-line bg-card2 shadow-xl ${mobile ? 'left-0 right-0' : 'right-0 w-[260px]'}`}>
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
        <div className={`absolute z-20 mt-1 rounded border border-line bg-card2 px-3 py-2 text-[12px] text-muted ${mobile ? 'left-0 right-0' : 'right-0 w-[260px]'}`}>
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
