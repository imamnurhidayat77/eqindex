// Shop links above the site footer on every EQ365 page: the marketplaces,
// the buyer's own pages and selling. Only pages that exist.
import Link from 'next/link';
import { MARKETS, SPONSOR_DEALS } from '../../lib/eq365.mjs';

const COLUMNS = [
  ['Shop', [...MARKETS.map((m) => [m.path, m.name]), [`/eq365/market?category=${SPONSOR_DEALS}`, 'Sponsor deals']]],
  ['Your shop', [['/eq365/saved', 'Saved'], ['/eq365/cart', 'Cart'], ['/eq365/all', 'Search everything']]],
  ['Sell and help', [['/eq365/sell', 'Sell with EQ365'], ['/eq365/supplements#ask-expert', 'Ask a supplement expert']]],
];

export default function ShopFooter() {
  return (
    <nav aria-label="Shop" className="mt-16 grid grid-cols-2 gap-8 border-t border-line pt-10 md:grid-cols-4">
      <div className="col-span-2 md:col-span-1">
        <p className="font-display text-[20px] font-semibold tracking-tight"><span className="text-white">EQ</span><span className="text-gold">365</span></p>
        <p className="mt-2 max-w-[32ch] text-[13px] leading-relaxed text-muted">Gear, supplements and horses for New Zealand riders.</p>
      </div>
      {COLUMNS.map(([title, links]) => (
        <div key={title}>
          <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">{title}</h2>
          <ul className="flex flex-col gap-2">
            {links.map(([href, label]) => <li key={href}><Link href={href} className="text-[14px] text-muted no-underline transition-colors duration-150 hover:text-white">{label}</Link></li>)}
          </ul>
        </div>
      ))}
    </nav>
  );
}
