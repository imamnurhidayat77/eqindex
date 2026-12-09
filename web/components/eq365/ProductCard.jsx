// One product tile: photo (or a quiet placeholder), title, price, and the
// facts a shopper scans for (condition, stock, listing type, region).
import Link from 'next/link';
import { LISTING_TYPES, horseFacts, isSponsorDeal, marketOf, priceLabel } from '../../lib/eq365.mjs';
import { hrefFor } from '../../lib/products';
import { badge, BADGE } from '../../lib/tokens';
import AdminIcon from '../AdminIcon';
import SaveButton from './SaveButton';
import css from './shop.module.css';

export function ProductPhoto({ p, className = '' }) {
  const src = p.images?.[0];
  if (src) return <img src={src} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  return (
    <span className={`flex h-full w-full items-center justify-center bg-[radial-gradient(80%_80%_at_70%_20%,rgba(216,181,94,0.10),transparent_70%)] text-faint ${className}`}>
      <AdminIcon name={marketOf(p.market)?.icon || 'tag'} className="h-10 w-10 opacity-60" />
    </span>
  );
}

// Status chips. On a photo they are Boss Media's dark pills (yellow text);
// elsewhere the site's badges.
export function ProductFacts({ p, onPhoto = false, stock = true }) {
  const sold = p.status === 'sold' || (p.sale_mode === 'buy' && !p.in_stock);
  const chip = (color, accent = false) => (onPhoto ? (accent ? css.badge : css.badgeQuiet) : badge(color));
  const chips = [
    sold && <span key="sold" className={onPhoto ? css.badgeQuiet : badge(BADGE.red)}>Sold</span>,
    isSponsorDeal(p) && <span key="deal" className={chip(BADGE.gold, true)}>Sponsor deal</span>,
    p.listing_type && <span key="type" className={chip(BADGE.gold, true)}>{LISTING_TYPES[p.listing_type]}</span>,
    p.condition && <span key="cond" className={chip(BADGE.gray)}>{p.condition === 'new' ? 'New' : 'Used'}</span>,
    stock && !sold && p.sale_mode === 'buy' && p.stock !== null && p.stock <= 2 && <span key="stock" className={chip(BADGE.gray)}>Only {p.stock} left</span>,
  ].filter(Boolean);
  if (!chips.length) return null;
  return <span className={onPhoto ? css.badges : 'flex flex-wrap gap-1.5'}>{chips}</span>;
}

// Horses list their key facts; gear and supplements their brand and category.
export const metaLine = (p) => (p.market === 'x' ? horseFacts(p) : [p.brand, p.category?.name, p.region].filter(Boolean).join(' · '));

// Brand (or seller) over the title, as shops label their products.
const makerOf = (p) => p.brand || p.seller_name;

// One tile, as Boss Media's merch grid: rounded photo, then name, one line of
// facts and the price, no box around it.
export default function ProductCard({ p }) {
  const sold = p.status === 'sold' || (p.sale_mode === 'buy' && !p.in_stock);
  const detail = p.market === 'x' ? horseFacts(p) : p.category?.name;
  return (
    <li className={css.item}>
      <Link href={`/eq365/p/${p.slug}`} className={`${css.card} ${sold ? css.sold : ''}`} aria-label={`${p.title}, ${priceLabel(p)}`}>
        <span className={css.media}>
          <ProductFacts p={p} onPhoto />
          <ProductPhoto p={p} className={css.img} />
        </span>
        <span className={css.body}>
          {makerOf(p) && <span className={css.maker}>{makerOf(p)}</span>}
          <strong className={css.name} title={p.title}>{p.title}</strong>
          {detail && <span className={css.meta}>{detail}</span>}
          <span className={css.price}>{priceLabel(p)}</span>
        </span>
      </Link>
      <span className={css.overlay}>
        {p.horse?.id && <EqindexRecord horse={p.horse} className="absolute bottom-3 left-3 z-10" />}
        <SaveButton p={p} className="absolute right-3 top-3 z-10" />
      </span>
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

export function ProductGrid({ items, oneRow = false }) {
  return (
    <ul className={`${css.grid} ${oneRow ? css.oneRow : ''}`}>
      {items.map((p) => <ProductCard key={p.id} p={p} />)}
    </ul>
  );
}
