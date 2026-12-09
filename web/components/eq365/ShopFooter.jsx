'use client';
// Site footer on every EQ365 page, in Boss Media's footer pattern: wordmark,
// line and sister sites, four link columns, then a thin bottom bar. Only
// pages that exist. FooterSwitch puts it in place of the site footer.
import Link from 'next/link';
import { MARKETS, SPONSOR_DEALS } from '../../lib/eq365.mjs';
import { SHOP_SISTERS, SisterLink, useShopHeader } from '../Navbar';
import css from './shop.module.css';

const COLUMNS = [
  ['Shop', [...MARKETS.map((m) => [m.path, m.name]), [`/eq365/market?category=${SPONSOR_DEALS}`, 'Sponsor deals']]],
  ['Your shop', [['/eq365/saved', 'Saved'], ['/eq365/cart', 'Cart'], ['/eq365/all', 'Search everything']]],
  ['Sell and help', [['/eq365/sell', 'Sell with EQ365'], ['/eq365/supplements#ask-expert', 'Ask a supplement expert'], ['/contact', 'Contact']]],
  ['Legal', [['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/about', 'About']]],
];

export default function ShopFooter() {
  return (
    <footer className="mx-auto w-full max-w-shell px-4 md:px-8">
      <div className={css.footer}>
        <div className={css.footBrand}>
          <p className="text-[22px] font-extrabold tracking-[-0.03em] text-white">EQ<span className="text-[#ffc400]">365</span></p>
          <p className={css.footTag}>Gear, supplements and horses for New Zealand riders.</p>
          <div className="flex flex-wrap gap-2">{SHOP_SISTERS.map((s) => <SisterLink key={s.href} site={s} />)}</div>
        </div>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2 className={css.footHead}>{title}</h2>
            <ul className={css.footList}>
              {links.map(([href, label]) => <li key={href}><Link href={href} className={css.footLink}>{label}</Link></li>)}
            </ul>
          </nav>
        ))}
        <div className={css.footBar}>
          <span>© 2026 EQ365</span>
          <span>New Zealand equestrian marketplace</span>
        </div>
      </div>
    </footer>
  );
}

// The shop footer on shop pages, the site footer everywhere else.
export function FooterSwitch({ children }) {
  return useShopHeader() ? <ShopFooter /> : children;
}
