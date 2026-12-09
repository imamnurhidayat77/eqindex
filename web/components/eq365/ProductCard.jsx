// One product tile: photo (or a quiet placeholder), title, price, and the
// facts a shopper scans for (condition, stock, listing type, region).
import Link from 'next/link';
import { LISTING_TYPES, marketOf, priceLabel } from '../../lib/eq365.mjs';
import { badge, BADGE } from '../../lib/tokens';
import AdminIcon from '../AdminIcon';

export function ProductPhoto({ p, className = '' }) {
  const src = p.images?.[0];
  if (src) return <img src={src} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  return (
    <span className={`flex h-full w-full items-center justify-center bg-[radial-gradient(80%_80%_at_70%_20%,rgba(216,181,94,0.10),transparent_70%)] text-faint ${className}`}>
      <AdminIcon name={marketOf(p.market)?.icon || 'tag'} className="h-10 w-10 opacity-60" />
    </span>
  );
}

export function ProductFacts({ p }) {
  const sold = p.status === 'sold' || (p.sale_mode === 'buy' && !p.in_stock);
  return (
    <span className="flex flex-wrap gap-1.5">
      {sold && <span className={badge(BADGE.red)}>Sold</span>}
      {p.listing_type && <span className={badge(BADGE.gold)}>{LISTING_TYPES[p.listing_type]}</span>}
      {p.condition && <span className={badge(BADGE.gray)}>{p.condition === 'new' ? 'New' : 'Used'}</span>}
      {!sold && p.sale_mode === 'buy' && p.stock !== null && p.stock <= 2 && <span className={badge(BADGE.gray)}>Only {p.stock} left</span>}
    </span>
  );
}

export default function ProductCard({ p }) {
  return (
    <li>
      <Link href={`/eq365/p/${p.slug}`}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-card no-underline transition-[border-color] duration-150 hover:border-faint/60">
        <span className="block aspect-[4/3] overflow-hidden border-b border-line bg-ink">
          <ProductPhoto p={p} className="transition-transform duration-200 ease-out motion-safe:group-hover:scale-[1.02]" />
        </span>
        <span className="flex flex-1 flex-col gap-2 p-4">
          <ProductFacts p={p} />
          <span className="text-[15px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{p.title}</span>
          <span className="text-[13px] text-muted">{[p.brand, p.category?.name, p.region].filter(Boolean).join(' · ')}</span>
          <span className="mt-auto pt-1 font-display text-[18px] font-semibold tracking-tight text-white">{priceLabel(p)}</span>
        </span>
      </Link>
    </li>
  );
}

export function ProductGrid({ items }) {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {items.map((p) => <ProductCard key={p.id} p={p} />)}
    </ul>
  );
}
