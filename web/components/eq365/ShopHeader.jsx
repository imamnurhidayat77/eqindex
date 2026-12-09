'use client';
// EQ365 pieces of the site header (components/Navbar.jsx): the marketplace
// tabs, the shop search and the cart button, on every /eq365 page.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MARKETS, cartCount } from '../../lib/eq365.mjs';
import { useCart } from './useCart';
import AdminIcon from '../AdminIcon';

// Header tabs, in the Navbar item shape ({ href, label, match }).
export const SHOP_NAV = [
  { href: '/eq365', label: 'Shop home', match: (p) => p === '/eq365' || p === '/' },
  ...MARKETS.map((m) => ({ href: m.path, label: m.name, match: (p) => p.startsWith(m.path) })),
  { href: '/eq365/sell', label: 'Sell', match: (p) => p.startsWith('/eq365/sell') },
];

export function ShopSearch({ mobile = false, onGo = null }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  return (
    <form role="search" className={`relative ${mobile ? 'w-full' : 'hidden min-[1600px]:block w-[240px] shrink-0'}`}
      onSubmit={(e) => {
        e.preventDefault();
        const t = q.trim();
        if (onGo) onGo();
        router.push(t ? `/eq365/all?q=${encodeURIComponent(t)}` : '/eq365/all');
      }}>
      <AdminIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search EQ365" aria-label="Search EQ365"
        className="h-10 w-full rounded-lg border border-line bg-card pl-9 pr-3 text-[14px] text-body placeholder:text-faint transition-[border-color] duration-150 focus:border-muted focus:outline-none" />
    </form>
  );
}

export function SavedLink() {
  return (
    <Link href="/eq365/saved" aria-label="Saved listings"
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-body no-underline transition-[color,transform] duration-150 ease-out hover:text-white active:scale-[0.97] motion-reduce:active:scale-100">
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
      <span className="hidden sm:inline">Cart</span>
      {n > 0 && <span className="min-w-5 rounded-full bg-gold px-1.5 text-center text-[12px] leading-5 text-black tabular-nums">{n}</span>}
    </Link>
  );
}
