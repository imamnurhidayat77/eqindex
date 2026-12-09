// One product tile: photo (or a quiet placeholder), title, price, and the
// facts a shopper scans for (condition, stock, listing type, region).
import Link from 'next/link';
import { LISTING_TYPES, horseFacts, isSponsorDeal, marketOf, priceLabel } from '../../lib/eq365.mjs';
import { hrefFor } from '../../lib/products';
import { badge, BADGE } from '../../lib/tokens';
import AdminIcon from '../AdminIcon';
import SaveButton from './SaveButton';

export function ProductPhoto({ p, className = '' }) {
  const src = p.images?.[0];
  if (src) return <img src={src} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  return (
    <span className={`flex h-full w-full items-center justify-center bg-[radial-gradient(80%_80%_at_70%_20%,rgba(216,181,94,0.10),transparent_70%)] text-faint ${className}`}>
      <AdminIcon name={marketOf(p.market)?.icon || 'tag'} className="h-10 w-10 opacity-60" />
    </span>
  );
}

// Status chips. On a photo they sit on a dark plate so they read on any image.
const ON_PHOTO = 'inline-block rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-semibold backdrop-blur';
export function ProductFacts({ p, onPhoto = false, stock = true }) {
  const sold = p.status === 'sold' || (p.sale_mode === 'buy' && !p.in_stock);
  const chip = (color, gold = false) => (onPhoto ? `${ON_PHOTO} ${gold ? 'text-gold' : 'text-white'}` : badge(color));
  return (
    <span className="flex flex-wrap gap-1.5">
      {sold && <span className={onPhoto ? `${ON_PHOTO} text-white` : badge(BADGE.red)}>Sold</span>}
      {isSponsorDeal(p) && <span className={chip(BADGE.gold, true)}>Sponsor deal</span>}
      {p.listing_type && <span className={chip(BADGE.gold, true)}>{LISTING_TYPES[p.listing_type]}</span>}
      {p.condition && <span className={chip(BADGE.gray)}>{p.condition === 'new' ? 'New' : 'Used'}</span>}
      {stock && !sold && p.sale_mode === 'buy' && p.stock !== null && p.stock <= 2 && <span className={chip(BADGE.gray)}>Only {p.stock} left</span>}
    </span>
  );
}

// Horses list their key facts; gear and supplements their brand and category.
export const metaLine = (p) => (p.market === 'x' ? horseFacts(p) : [p.brand, p.category?.name, p.region].filter(Boolean).join(' · '));

// Brand (or seller) over the title, as shops label their products.
const makerOf = (p) => p.brand || p.seller_name;

export default function ProductCard({ p, className = '' }) {
  const sold = p.status === 'sold' || (p.sale_mode === 'buy' && !p.in_stock);
  const detail = p.market === 'x' ? horseFacts(p) : p.category?.name;
  return (
    <li className={`relative ${className}`}>
      <Link href={`/eq365/p/${p.slug}`} className="group flex h-full flex-col no-underline">
        <span className="relative block aspect-square overflow-hidden rounded-xl border border-line bg-ink">
          <ProductPhoto p={p} className={`transition-transform duration-300 ease-out motion-safe:group-hover:scale-[1.03] ${sold ? 'opacity-60' : ''}`} />
          <span className="absolute bottom-2 left-2 right-2"><ProductFacts p={p} onPhoto /></span>
        </span>
        <span className="flex flex-1 flex-col gap-0.5 px-0.5 pt-3">
          {makerOf(p) && <span className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">{makerOf(p)}</span>}
          <span className="line-clamp-2 text-[14px] font-medium leading-snug text-white [overflow-wrap:anywhere] group-hover:underline group-hover:decoration-line group-hover:underline-offset-4" title={p.title}>{p.title}</span>
          {detail && <span className="truncate text-[12px] text-muted">{detail}</span>}
          <span className="mt-auto pt-1.5 text-[15px] font-semibold tabular-nums text-white">{priceLabel(p)}</span>
        </span>
      </Link>
      {p.horse?.id && <EqindexRecord horse={p.horse} className="absolute left-2 top-2 z-10" />}
      <SaveButton p={p} className="absolute right-2 top-2 z-10" />
    </li>
  );
}

// Link to the horse's results on EQIndex, laid over the photo (a sibling of
// the card link, since links cannot nest).
export function EqindexRecord({ horse, className = 'absolute left-3 top-3 z-10' }) {
  return (
    <a href={hrefFor(`/horses/${horse.id}`)} aria-label={`EQIndex record for ${horse.name || 'this horse'}`}
      className={`${className} inline-flex h-7 items-center gap-1.5 border border-white/25 bg-black/70 px-2 text-[12px] font-semibold text-white no-underline backdrop-blur transition-[border-color] duration-150 hover:border-white`}>
      <AdminIcon name="trophy" className="h-3.5 w-3.5 text-gold" />
      <span><span className="text-white">EQ</span><span className="text-gold">Index</span> record</span>
    </a>
  );
}

// Hides what would start a second row: 2 on phones, 3 from md, 4 from lg, 5 from xl.
const ONE_ROW = (i) => (i >= 5 ? 'hidden' : i >= 4 ? 'hidden xl:block' : i >= 3 ? 'hidden lg:block' : i >= 2 ? 'hidden md:block' : '');

export function ProductGrid({ items, oneRow = false }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((p, i) => <ProductCard key={p.id} p={p} className={oneRow ? ONE_ROW(i) : ''} />)}
    </ul>
  );
}
