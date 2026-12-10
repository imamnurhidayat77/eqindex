'use client';
// EQ365 home: a slim search row, the tack categories as photo tiles, a
// Featured row, a Just listed grid and the sell band. No hero and no
// "how it works" (Imam 2026-12-10). EQ365 is second-hand tack riders post
// themselves (Charles 2026-12-10). Only real data.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MARKETS, takeUnseen } from '../../lib/eq365.mjs';
import { ProductGrid } from './ProductCard';
import { shopGet } from './shopApi';
import css from './shop.module.css';

const SHOP = MARKETS[0].path;
// Featured is one row of four; Just listed two rows of four.
const FEATURED = 4;
const JUST_LISTED = 8;
// Categories that have a photo in public/eq365/categories/<slug>.jpg.
const CATEGORY_PHOTOS = new Set(['saddles', 'bridles-tack', 'rugs', 'boots-protection', 'rider-wear']);

// Only what EQ365 really does: riders post, an admin approves each listing,
// buyers message the seller and pay them directly.
const TRUST = ['Free to post', 'Every listing checked by EQ365', 'Message the seller directly'];

const listingCount = (n) => (n > 0 ? `${n} listing${n === 1 ? '' : 's'}` : 'New listings soon');

function GridSk({ n }) {
  return (
    <ul className={css.homeGrid} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <li key={i}><span className={`${css.media} animate-pulse motion-reduce:animate-none`} /></li>)}
    </ul>
  );
}

// Section title with an optional "See all" on the right.
function Head({ id, title, more }) {
  return (
    <div className={css.head}>
      <h2 id={id} className={css.h2}>{title}</h2>
      {more && <Link href={more} className={css.seeAll}>See all <span aria-hidden="true">→</span></Link>}
    </div>
  );
}

export default function ShopHome() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      shopGet('/categories'),
      shopGet(`/products?market=market&featured=1&limit=${FEATURED * 2}`),
      // Spare items so the grid stays full after the featured ones are dropped.
      shopGet(`/products?market=market&limit=${JUST_LISTED + FEATURED}`),
    ]).then(([cats, featured, latest]) => setData({ cats: cats.data, featured: featured.data, latest: latest.data }))
      .catch((e) => setErr(e.message));
  }, []);

  // Rows in page order, each skipping what is already on the page.
  const seen = new Set();
  const featured = takeUnseen(data?.featured, seen, FEATURED);
  const latest = takeUnseen(data?.latest, seen, JUST_LISTED);
  const cats = (data?.cats || []).filter((c) => c.market === 'market');
  const nothingYet = data && !featured.length && !latest.length;
  return (
    <div className="flex flex-col gap-16 pt-2 md:gap-20">
      <section aria-labelledby="eq365-search" className={css.searchRow}>
        <p className={css.searchEyebrow}>EQ365</p>
        <h1 id="eq365-search" className={css.searchTitle}>Second-hand tack from riders across New Zealand</h1>
        <p className={css.searchLine}>Saddles, bridles, rugs and rider wear, each listing checked before it goes live.</p>
        <form action={SHOP} method="get" role="search" className={css.introSearch}>
          <input type="search" name="q" placeholder="Search saddles, bridles, rugs" aria-label="Search tack" className={css.introInput} />
          <button type="submit" className={css.searchBtn}>Search</button>
        </form>
        <ul className={css.checks} aria-label="About EQ365">
          {TRUST.map((t) => <li key={t}><Check />{t}</li>)}
        </ul>
      </section>

      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}

      {cats.length > 0 && (
        <section aria-labelledby="categories">
          <Head id="categories" title="Shop by category" more={SHOP} />
          <ul className={css.catGrid}>
            {cats.map((c) => (
              <li key={c.slug}>
                <Link href={`${SHOP}?category=${c.slug}`} className={css.catTile}>
                  {CATEGORY_PHOTOS.has(c.slug) && <img src={`/eq365/categories/${c.slug}.jpg`} alt="" loading="lazy" className={css.catImg} />}
                  <span className={css.catText}>
                    <span className={css.catName}>{c.name}</span>
                    <span className={css.catCount}>{listingCount(c.live)}</span>
                  </span>
                  <span className={css.catGo} aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(data === null || featured.length > 0) && (
        <section aria-labelledby="featured">
          <Head id="featured" title="Featured" more={SHOP} />
          {data === null ? <GridSk n={FEATURED} /> : <ProductGrid items={featured} className={`${css.homeGrid} ${css.featuredRow}`} />}
        </section>
      )}

      {latest.length > 0 && (
        <section aria-labelledby="just-listed">
          <Head id="just-listed" title="Just listed" more={SHOP} />
          <ProductGrid items={latest} className={css.homeGrid} />
        </section>
      )}

      {nothingYet && <p className={css.sub}>The first listings are on their way.</p>}

      <section aria-labelledby="sell" className={css.sellBand}>
        <div className="grid gap-2">
          <h2 id="sell" className={css.h2}>Got tack you no longer use?</h2>
          <p className={css.sub}>Post it free in two minutes. We check it, then buyers message you directly and you agree the sale between you.</p>
        </div>
        <Link href="/eq365/sell" className={css.btn}>Post a listing <span aria-hidden="true">→</span></Link>
      </section>
    </div>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={css.checkIcon}>
      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
