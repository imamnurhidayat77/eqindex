'use client';
// EQ365 pieces of the site header (components/Navbar.jsx): the marketplace
// tabs, the shop search and the cart button, on every /eq365 page.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { useDismiss } from '../useDismiss';
import { MARKETS, cartCount } from '../../lib/eq365.mjs';
import { useCart } from './useCart';
import AdminIcon from '../AdminIcon';

// Header tabs, in the Navbar item shape ({ href, label, match }).
export const SHOP_NAV = [
  { href: '/eq365', label: 'Shop home', match: (p) => p === '/eq365' || p === '/' },
  ...MARKETS.map((m) => ({ href: m.path, label: m.name, match: (p) => p.startsWith(m.path) })),
  { href: '/eq365/sell', label: 'Sell', match: (p) => p === '/eq365/sell' },
];

const ICON_BTN = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-body no-underline transition-[color,transform] duration-150 ease-out hover:text-white active:scale-[0.97] motion-reduce:active:scale-100';

function SearchField({ autoFocus = false, onGo = null }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  return (
    <form role="search" className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        const t = q.trim();
        if (onGo) onGo();
        router.push(t ? `/eq365/all?q=${encodeURIComponent(t)}` : '/eq365/all');
      }}>
      <AdminIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
      <input type="search" autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search EQ365" aria-label="Search EQ365"
        className="h-10 w-full rounded-lg border border-line bg-card pl-9 pr-3 text-[14px] text-body placeholder:text-faint transition-[border-color] duration-150 focus:border-muted focus:outline-none" />
    </form>
  );
}

// Shop search: a full field in the phone menu; on desktop an icon that opens
// the field under it, so the header row never runs out of room.
export function ShopSearch({ mobile = false, onGo = null }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  if (mobile) return <SearchField onGo={onGo} />;
  return (
    <div ref={ref} className="relative hidden min-[1200px]:block">
      <button type="button" className={ICON_BTN} aria-label="Search EQ365" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <AdminIcon name="search" className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-20 w-[320px] border border-line bg-navbg p-2 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          <SearchField autoFocus onGo={close} />
        </div>
      )}
    </div>
  );
}

export function SavedLink() {
  return (
    <Link href="/eq365/saved" aria-label="Saved listings"
      className={ICON_BTN}>
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" /></svg>
    </Link>
  );
}

export function CartButton() {
  const { cart } = useCart();
  const n = cartCount(cart);
  return (
    <Link href="/eq365/cart" aria-label={`Cart, ${n} ${n === 1 ? 'item' : 'items'}`}
      className="relative inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-line bg-card px-3 text-[14px] font-semibold text-body no-underline transition-[color,transform] duration-150 ease-out hover:text-white active:scale-[0.97] motion-reduce:active:scale-100">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6" /><circle cx="9" cy="20" r="1.2" /><circle cx="17" cy="20" r="1.2" /></svg>
      <span className="hidden xl:inline">Cart</span>
      {n > 0 && <span className="min-w-5 rounded-full bg-gold px-1.5 text-center text-[12px] leading-5 text-black tabular-nums">{n}</span>}
    </Link>
  );
}
