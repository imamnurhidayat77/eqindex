'use client';
// EQ365 home in Boss Media's shop pattern: a banner carousel (admin banners
// and featured listings), the tack categories as a text panel, then single
// rows (Featured, show kit) with no listing twice. EQ365 is second-hand tack
// riders post themselves (Charles 2026-12-10). Only real data.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MARKETS, SHOW_KIT, daysUntil, inDays, takeUnseen } from '../../lib/eq365.mjs';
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
// Most slides in the hero carousel.
const MAX_SLIDES = 5;

// Only what EQ365 really does: riders post, an admin approves each listing,
// buyers message the seller and pay them directly.
const TRUST = ['Free to post', 'Every listing checked by EQ365', 'Message the seller directly'];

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
      // Featured first, then newest: the hero products and the empty check.
      ...MARKETS.map((m) => shopGet(`/products?market=${m.key}&limit=${SPARE}`)),
    ]).then(([cats, banners, featured, ...markets]) => setData({ cats: cats.data, banners: banners.data.filter((b) => b.image), featured: featured.data, markets }))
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
  // Hero slides: admin banners, then featured listings, five at most.
  const banners = (data?.banners || []).slice(0, MAX_SLIDES);
  const withPhoto = (p) => p?.images?.length > 0;
  const featuredPhotos = (data?.featured || []).filter(withPhoto);
  const slides = takeUnseen(featuredPhotos, seen, MAX_SLIDES - banners.length);
  const featured = takeUnseen(data?.featured, seen, PER_ROW);
  const kit = season ? takeUnseen(season.kit.map((picks) => picks.find((p) => p.status === 'live' && !seen.has(p.id))), seen, PER_ROW) : [];
  // When few items are featured, top the row up with the newest listings
  // that no other row shows.
  featured.push(...takeUnseen((data?.markets || []).flatMap((r) => r.data), seen, PER_ROW - featured.length));
  const cats = (data?.cats || []).filter((c) => c.market === 'market');
  const hasSlides = banners.length + slides.length > 0;
  const nothingYet = data && !data.featured.length && data.markets.every((r) => !r.data.length);
  return (
    <div className="flex flex-col gap-20 pt-2">
      <section aria-labelledby="eq365-hero" className={hasSlides ? css.introSplit : css.intro}>
        <div className={css.introText}>
          <p className={css.eyebrow}>EQ365 · Second-hand tack</p>
          <h1 id="eq365-hero" className={css.introTitle}>Good tack deserves <em>a second ride.</em></h1>
          <p className={css.sub}>Saddles, bridles, rugs and rider wear from riders around New Zealand. Every listing is checked by the EQ365 team before it goes live.</p>
          <form action={MARKETS[0].path} method="get" role="search" className={css.introSearch}>
            <input type="search" name="q" placeholder="Search saddles, bridles, rugs" aria-label="Search tack" className={css.introInput} />
            <button type="submit" className={css.btn}>Search</button>
          </form>
          <ul className={css.checks} aria-label="How EQ365 works">
            {TRUST.map((t) => <li key={t}><Check />{t}</li>)}
          </ul>
        </div>
        {data === null ? <span className={`${css.carousel} animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
          : hasSlides ? <HeroCarousel banners={banners} listings={slides} /> : <Steps />}
      </section>

      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}

      {cats.length > 0 && (
        <section aria-labelledby="markets">
          <Head id="markets" title="Shop by category" more={MARKETS[0].path} />
          <ul className={css.catGrid}>
            {cats.map((c) => (
              <li key={c.slug}>
                <Link href={`${MARKETS[0].path}?category=${c.slug}`} className={css.catTile}>
                  <span className={css.catName}>{c.name}</span>
                  <span className={css.catGo} aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(data === null || featured.length > 0) && (
        <section aria-labelledby="featured">
          <Head id="featured" title={data?.featured?.length ? 'Featured' : 'Just listed'} more="/eq365/all" />
          {data === null ? <GridSk /> : <ProductGrid items={featured} oneRow />}
        </section>
      )}

      {kit.length > 0 && <ShowSeason show={season.show} items={kit} />}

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

// Shown in place of the carousel until the admin adds banners.
const STEPS = [
  ['Find it', 'Browse tack from riders, sorted by category and region.'],
  ['Message the seller', 'Ask questions, arrange to see it. Your message goes straight to them.'],
  ['Pay them directly', 'Agree the price and payment with the seller once you have seen the item.'],
];
function Steps() {
  return (
    <ol className={css.steps} aria-label="Buying on EQ365">
      {STEPS.map(([t, line], i) => (
        <li key={t} className={css.step}>
          <span className={css.stepNo}>{String(i + 1).padStart(2, '0')}</span>
          <div className="grid gap-1">
            <p className={css.stepTitle}>{t}</p>
            <p className={css.stepLine}>{line}</p>
          </div>
        </li>
      ))}
    </ol>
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
