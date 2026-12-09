'use client';
// EQ365 shop bar under the site header: the three marketplaces, search and
// the cart, on every /eq365 page.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { MARKETS } from '../../lib/eq365.mjs';
import { cartCount } from '../../lib/eq365.mjs';
import { useCart } from './useCart';
import AdminIcon from '../AdminIcon';

const TABS = [{ key: 'home', name: 'Shop home', path: '/eq365' }, ...MARKETS];

export default function ShopBar() {
  const pathname = usePathname() || '';
  const router = useRouter();
  const { cart } = useCart();
  const [q, setQ] = useState('');
  const n = cartCount(cart);
  const active = (t) => (t.key === 'home' ? pathname === '/eq365' : pathname.startsWith(t.path));
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-line pb-4 md:flex-row md:items-center md:justify-between">
      <nav aria-label="EQ365 marketplaces" className="-mx-1 flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <Link key={t.key} href={t.path} aria-current={active(t) ? 'page' : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-[14px] font-semibold no-underline transition-colors duration-150 ${
              active(t) ? 'bg-white/10 text-white' : 'text-muted hover:text-white'}`}>
            {t.key === 'home' ? t.name : <><span className="text-white">EQ</span><span className={active(t) ? 'text-gold' : ''}>{t.name.slice(2)}</span></>}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-2">
        <form role="search" className="relative min-w-0 flex-1 md:w-[280px] md:flex-none"
          onSubmit={(e) => { e.preventDefault(); const t = q.trim(); router.push(t ? `/eq365/all?q=${encodeURIComponent(t)}` : '/eq365/all'); }}>
          <AdminIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search EQ365" aria-label="Search EQ365"
            className="h-10 w-full rounded-lg border border-line bg-ink pl-9 pr-3 text-[14px] text-body placeholder:text-faint transition-[border-color] duration-150 focus:border-muted focus:outline-none" />
        </form>
        <Link href="/eq365/cart" aria-label={`Cart, ${n} ${n === 1 ? 'item' : 'items'}`}
          className="relative inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-line bg-card px-3 text-[14px] font-semibold text-body no-underline transition-colors duration-150 hover:text-white">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6" /><circle cx="9" cy="20" r="1.2" /><circle cx="17" cy="20" r="1.2" /></svg>
          Cart
          {n > 0 && <span className="min-w-5 rounded-full bg-gold px-1.5 text-center text-[12px] leading-5 text-black tabular-nums">{n}</span>}
        </Link>
      </div>
    </div>
  );
}
