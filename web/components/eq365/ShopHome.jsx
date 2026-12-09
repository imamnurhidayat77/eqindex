'use client';
// EQ365 shop home in Boss Media's shop pattern (Imam 2026-12-09/10): the
// hero is only a banner carousel of featured listings (search is in the
// header), the three
// marketplaces as text panels (Imam: no pictures there), then single rows
// (Featured, show kit, sponsor deals) with no product twice. Only real
// catalogue data.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MARKETS, SHOW_KIT, SPONSOR_DEALS, daysUntil, inDays, isSponsorDeal, takeUnseen } from '../../lib/eq365.mjs';
import { API } from '../../lib/api';
import { hrefFor } from '../../lib/products';
import { ProductGrid } from './ProductCard';
import HeroCarousel from './HeroCarousel';
import { shopGet } from './shopApi';
import css from './shop.module.css';

// Enough for a full row on the widest grid (four columns).
const PER_ROW = 4;
// Extra items fetched so a row stays full after duplicates are dropped.
const SPARE = 4;
// Each show-kit category offers a couple of items in case one is shown above.
const KIT_PICKS = 2;
// Category links per marketplace panel.
const PANEL_CATS = 4;
// Most slides in the hero carousel.
const MAX_SLIDES = 5;

// Only what the shop really does today: Stripe Checkout, NZ delivery fee on
// gear and supplements, an admin-run catalogue (no claim that listings are checked).
const TRUST = ['Secure Stripe checkout', 'NZ delivery', 'Every listing posted by EQ365'];

function GridSk() {
  return (
    <ul className={`${css.grid} ${css.oneRow}`} aria-hidden="true">
      {Array.from({ length: PER_ROW }, (_, i) => <li key={i}><span className={`${css.media} animate-pulse motion-reduce:animate-none`} /></li>)}
    </ul>
  );
}

// Section title with an optional "See all" on the right.
function Head({ id, title, line, more }) {
  return (
    <div className={css.head}>
      <div className={css.headText}>
        <h2 id={id} className={css.h2}>{title}</h2>
        {line && <p className={css.sub}>{line}</p>}
      </div>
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
      // Admin banners (migration 156); none yet is fine.
      shopGet('/banners').catch(() => ({ data: [] })),
      shopGet(`/products?featured=1&limit=${PER_ROW + SPARE}`),
      shopGet(`/products?category=${SPONSOR_DEALS}&limit=${PER_ROW + SPARE}`),
      // Featured first, then newest: the hero products and the empty check.
      ...MARKETS.map((m) => shopGet(`/products?market=${m.key}&limit=${SPARE}`)),
    ]).then(([cats, banners, featured, deals, ...markets]) => setData({ cats: cats.data, banners: banners.data.filter((b) => b.image), featured: featured.data, deals: deals.data, markets }))
      .catch((e) => setErr(e.message));
  }, []);

  // Show season: the next show from EQEvents and a little kit for it. Quiet
  // when there is no upcoming show or nothing in those categories.
  const [season, setSeason] = useState(null);
  useEffect(() => {
    fetch(`${API}/events?upcoming=1&limit=1`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { data: [] }))
      .then(async (j) => {
        const show = j.data?.[0];
        if (!show) return;
        const kit = await Promise.all(SHOW_KIT.map(([m, c]) => shopGet(`/products?market=${m}&category=${c}&limit=${KIT_PICKS}`).then((r) => r.data).catch(() => [])));
        setSeason({ show, kit });
      }).catch(() => {});
  }, []);

  // Rows in page order, each skipping what is already on the page.
  const seen = new Set();
  // Hero slides: admin banners, then featured sponsor deals, then other
  // featured listings, five at most.
  const banners = (data?.banners || []).slice(0, MAX_SLIDES);
  const withPhoto = (p) => p?.images?.length > 0;
  const featuredPhotos = (data?.featured || []).filter(withPhoto);
  const slides = takeUnseen([...featuredPhotos.filter(isSponsorDeal), ...featuredPhotos], seen, MAX_SLIDES - banners.length);
  const featured = takeUnseen(data?.featured, seen, PER_ROW);
  const kit = season ? takeUnseen(season.kit.map((picks) => picks.find((p) => p.status === 'live' && !seen.has(p.id))), seen, PER_ROW) : [];
  const deals = takeUnseen(data?.deals, seen, PER_ROW);
  // When few items are featured, top the row up with the newest listings
  // that no other row shows.
  featured.push(...takeUnseen((data?.markets || []).flatMap((r) => r.data), seen, PER_ROW - featured.length));
  return (
    <div className="flex flex-col gap-16 pt-2">
      <div className={css.hero}>
        {data === null ? <span className={`${css.carousel} animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
          : banners.length + slides.length > 0 && <HeroCarousel banners={banners} listings={slides} />}
        <ul className={css.notes} aria-label="Why buy on EQ365">{TRUST.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>

      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}

      <section aria-labelledby="markets">
        <Head id="markets" title="Shop by marketplace" />
        <ul className={css.markets}>
          {MARKETS.map((m) => {
            const cats = (data?.cats || []).filter((c) => c.market === m.key).slice(0, PANEL_CATS);
            return (
              <li key={m.key} className={css.panelMarket}>
                <strong className={css.tileName}>EQ<span className="text-[#ffc400]">{m.name.slice(2)}</span></strong>
                <p className={css.tileLine}>{m.line}</p>
                {cats.length > 0 && (
                  <ul className={css.catLinks} aria-label={`${m.name} categories`}>
                    {cats.map((c) => <li key={c.slug}><Link href={`${m.path}?category=${c.slug}`} className={css.catLink}>{c.name}</Link></li>)}
                  </ul>
                )}
                <Link href={m.path} className={css.panelMore}>Shop {m.name} <span aria-hidden="true">→</span></Link>
              </li>
            );
          })}
        </ul>
      </section>

      {(data === null || featured.length > 0) && (
        <section aria-labelledby="featured">
          <Head id="featured" title="Featured" more="/eq365/all" />
          {data === null ? <GridSk /> : <ProductGrid items={featured} oneRow />}
        </section>
      )}

      {kit.length > 0 && <ShowSeason show={season.show} items={kit} />}

      {deals.length > 0 && (
        <section aria-labelledby="deals">
          <Head id="deals" title="Sponsor deals" line="Offers from the businesses that back New Zealand show jumping." more={`/eq365/market?category=${SPONSOR_DEALS}`} />
          <ProductGrid items={deals} oneRow />
        </section>
      )}

      {data && !data.featured.length && data.markets.every((r) => !r.data.length) && (
        <section className={css.empty}>
          <p className={css.emptyLine}>The first listings are on their way.</p>
          <p className={css.sub}>Check back soon.</p>
        </section>
      )}
    </div>
  );
}

function ShowSeason({ show, items }) {
  const n = daysUntil(show.date_start);
  return (
    <section aria-labelledby="show-season">
      <Head id="show-season" title="Ready for show day" line={<>
        Next show: <a href={hrefFor(`/enter/${show.id}`)} className="font-semibold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">{show.name}</a>
        {n !== null && n >= 0 ? ` ${inDays(n)}` : ''}{show.venue ? ` at ${show.venue}` : ''}.
      </>} />
      <ProductGrid items={items} oneRow />
    </section>
  );
}
