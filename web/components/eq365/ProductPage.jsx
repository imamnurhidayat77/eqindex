'use client';
// One EQ365 listing: photos, price, the facts, and either Add to cart
// (gear, supplements) or a message to the seller (horses, items on request).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HORSE_DETAILS, MAX_QTY, marketOf, money, priceLabel, videoEmbed } from '../../lib/eq365.mjs';
import { hrefFor } from '../../lib/products';
import AskExpert from './AskExpert';
import ContactForm from './ContactForm';
import { ProductReviews } from './Reviews';
import SaveButton from './SaveButton';
import AdminIcon from '../AdminIcon';
import { ProductFacts, ProductGrid, ProductPhoto } from './ProductCard';
import { shopGet, shopPost } from './shopApi';
import { useCart } from './useCart';
import css from './shop.module.css';

function Gallery({ p }) {
  const [i, setI] = useState(0);
  const imgs = p.images || [];
  return (
    <div className="flex flex-col gap-3">
      <div className={`${css.media} ${css.wide}`}>
        {imgs.length ? <img src={imgs[i]} alt={p.title} className="h-full w-full object-cover" /> : <ProductPhoto p={p} />}
      </div>
      {imgs.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto">
          {imgs.map((src, n) => (
            <li key={src}>
              <button type="button" onClick={() => setI(n)} aria-label={`Photo ${n + 1}`} aria-pressed={n === i}
                className={css.thumb}>
                <img src={src} alt="" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BuyBox({ p }) {
  const { add } = useCart();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const max = Math.min(MAX_QTY, p.stock ?? MAX_QTY);
  if (!p.in_stock || p.status === 'sold') return <p className="text-[14px] text-muted">Sold out. Check back soon or browse similar items.</p>;
  const step = (d) => setQty((q) => Math.min(max, Math.max(1, q + d)));
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 text-[13px] font-medium text-body">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-moss" />
        {p.stock === null ? 'In stock' : p.stock <= 2 ? `Only ${p.stock} left` : `${p.stock} in stock`}
      </p>
      <div className="flex items-center gap-3">
        <div className={css.qty} role="group" aria-label="Quantity">
          <button type="button" onClick={() => step(-1)} disabled={qty <= 1} aria-label="One less">−</button>
          <span className="w-8 text-center text-[15px] font-bold text-white tabular-nums" aria-live="polite">{qty}</span>
          <button type="button" onClick={() => step(1)} disabled={qty >= max} aria-label="One more">+</button>
        </div>
        <button type="button" className={`${css.btnFull} flex-1`}
          onClick={() => { add(p.id, qty); setAdded(true); }}>{added ? 'Added to cart' : 'Add to cart'} <span aria-hidden="true">{added ? '✓' : '+'}</span></button>
      </div>
      {added && <Link href="/eq365/cart" className={`${css.link} self-start`}>View cart and pay</Link>}
    </div>
  );
}

function Enquiry({ p }) {
  if (p.status === 'sold') return <p className="text-[14px] text-muted">This listing is sold.</p>;
  return (
    <ContactForm heading={`Message ${p.seller_name || 'the seller'}`}
      placeholder={p.market === 'x' ? 'Ask about the horse, a viewing or a vet check' : 'Ask about the item'}
      send={(f) => shopPost(`/products/${p.id}/enquiries`, f)}
      sent={(f) => `${p.seller_name || 'The seller'} will reply to ${f.email}.`} />
  );
}

// What the buyer can count on, only as far as the shop really does it.
function Assurances({ p }) {
  const sold = p.seller_name && (p.seller_slug
    ? <>Sold by <Link href={`/eq365/sellers/${p.seller_slug}`} className="text-body underline decoration-line underline-offset-4 hover:text-white">{p.seller_name}</Link></>
    : <>Sold by {p.seller_name}</>);
  const rows = p.sale_mode === 'buy'
    ? [['lock', 'Secure checkout with Stripe'], ['truck', p.shipping_cents > 0 ? `NZ delivery ${money(p.shipping_cents)}` : 'Free NZ delivery'], sold && ['badge', sold]]
    : [['inbox', 'Your message goes to the seller through EQ365'], ['badge', sold || 'Listed by the EQ365 team']];
  return (
    <ul className="flex flex-col gap-2.5 border-t border-line pt-4 text-[13px] text-muted">
      {rows.filter(Boolean).map(([icon, text], i) => (
        <li key={i} className="flex items-center gap-2.5"><AdminIcon name={icon} className="h-4 w-4 shrink-0 text-[#ffc400]" /><span className="min-w-0">{text}</span></li>
      ))}
    </ul>
  );
}

const RELATED_MAX = 5;

// More from the same category, or the marketplace when the category has
// nothing else; never the item itself.
function Related({ p }) {
  const [rel, setRel] = useState(null);
  useEffect(() => {
    const others = (j) => j.data.filter((x) => x.id !== p.id && x.status === 'live').slice(0, RELATED_MAX);
    const fromMarket = () => shopGet(`/products?market=${p.market}&limit=${RELATED_MAX + 1}`).then((j) => ({ rows: others(j), byCategory: false }));
    (p.category
      ? shopGet(`/products?market=${p.market}&category=${p.category.slug}&limit=${RELATED_MAX + 1}`).then((j) => (others(j).length ? { rows: others(j), byCategory: true } : fromMarket()))
      : fromMarket()).then(setRel).catch(() => setRel(null));
  }, [p.id]);
  if (!rel?.rows.length) return null;
  const m = marketOf(p.market);
  return (
    <section aria-labelledby="related" className="mt-16 border-t border-white/10 pt-12">
      <div className={css.head}>
        <h2 id="related" className={css.h2}>{rel.byCategory ? `More ${p.category.name.toLowerCase()}` : `More from ${m.name}`}</h2>
        <Link href={rel.byCategory ? `${m.path}?category=${p.category.slug}` : m.path} className={css.seeAll}>See all <span aria-hidden="true">→</span></Link>
      </div>
      <ProductGrid items={rel.rows} oneRow />
    </section>
  );
}

export default function ProductPage({ slug }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { shopGet(`/products/${encodeURIComponent(slug)}`).then((j) => setP(j.data)).catch((e) => setErr(e.message)); }, [slug]);

  if (err) {
    return (
      <section className={css.empty}>
        <p className={css.eyebrow}>Not found</p>
        <p className={css.emptyLine}>{err}</p>
        <Link href="/eq365" className={css.btn}>Back to the shop <span aria-hidden="true">↗</span></Link>
      </section>
    );
  }
  if (!p) return <div className="grid gap-8 pt-10 lg:grid-cols-2" aria-hidden="true"><div className={`${css.media} ${css.wide} animate-pulse motion-reduce:animate-none`} /><div className={`${css.panel} h-64 animate-pulse motion-reduce:animate-none`} /></div>;

  const m = marketOf(p.market);
  const facts = HORSE_DETAILS.filter(([k]) => p.details?.[k]);
  return (
    <article>
      <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 pt-2">
        <Link href={m.path} className={css.eyebrowLink}><span aria-hidden="true">←</span>{m.name}</Link>
        {p.category && <><span aria-hidden="true" className={css.eyebrow}>/</span><Link href={`${m.path}?category=${p.category.slug}`} className={css.eyebrowLink}>{p.category.name}</Link></>}
      </nav>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Gallery p={p} />
          {videoEmbed(p.video_url) && (
            <div className="aspect-video overflow-hidden border border-line bg-ink">
              <iframe src={videoEmbed(p.video_url)} title={`Video of ${p.title}`} loading="lazy" className="h-full w-full"
                allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-5 lg:sticky lg:top-[96px] lg:self-start">
          <div className="flex flex-col gap-2">
            {(p.brand || p.seller_name) && <p className={css.eyebrow}>{p.brand || p.seller_name}</p>}
            <ProductFacts p={p} stock={false} />
            <div className="flex items-start justify-between gap-3">
              <h1 className={`${css.h1} min-w-0`}>{p.title}</h1>
              <SaveButton p={p} className="mt-1 shrink-0" />
            </div>
            {p.summary && <p className="text-[15px] text-muted">{p.summary}</p>}
          </div>
          <div className={`${css.panel} flex flex-col gap-4`}>
            <div>
              <p className={css.eyebrow}>{p.sale_mode === 'buy' ? 'Price' : 'Asking'}</p>
              <p className={`${css.total} mt-1`}>{priceLabel(p)}</p>
            </div>
            {p.sale_mode === 'buy' ? <BuyBox p={p} /> : <Enquiry p={p} />}
            <Assurances p={p} />
          </div>
          {(facts.length > 0 || p.brand || p.region || p.category || p.horse) && (
            <section aria-labelledby="details">
              <h2 id="details" className={`${css.eyebrow} mb-1`}>Details</h2>
              <dl className="text-[14px]">
                {[
                  p.brand && ['Brand', p.brand],
                  p.category && ['Category', p.category.name],
                  p.condition && ['Condition', p.condition === 'new' ? 'New' : 'Used'],
                  ...facts.map(([k, label]) => [label, p.details[k]]),
                  p.region && ['Location', p.region],
                ].filter(Boolean).map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-6 border-b border-rowline py-2.5">
                    <dt className="text-muted">{label}</dt><dd className="text-right text-white [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                ))}
                {p.horse && (
                  <div className="flex justify-between gap-6 border-b border-rowline py-2.5">
                    <dt className="text-muted">Competition record</dt>
                    <dd><a href={hrefFor(`/horses/${p.horse.id}`)} className="font-semibold text-body underline decoration-line underline-offset-4 hover:text-white">{p.horse.name} on EQIndex ↗</a></dd>
                  </div>
                )}
              </dl>
            </section>
          )}
          {p.market === 'x' && (
            <p className={`${css.panel} text-[13px] leading-relaxed text-muted`}>
              Buying a horse: see it in person and have your own vet check it before you pay anything. EQ365 passes your message to the seller and is not part of the sale.
            </p>
          )}
        </div>
      </div>
      {p.description && (
        <section aria-labelledby="about" className="mt-10 max-w-[75ch]">
          <h2 id="about" className={`${css.h2} mb-3`}>About this {p.market === 'x' ? 'listing' : 'item'}</h2>
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-body">{p.description}</p>
        </section>
      )}
      <ProductReviews reviews={p.reviews} />
      {p.market === 'supplements' && <div className="mt-10 max-w-[760px]"><AskExpert product={p} /></div>}
      <Related p={p} />
    </article>
  );
}
