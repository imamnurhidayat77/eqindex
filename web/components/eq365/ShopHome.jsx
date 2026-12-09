'use client';
// EQ365 shop home in Boss Media's shop pattern (Imam 2026-12-09): a two
// column hero (text, catalogue photo) so products start on the first screen, the three marketplaces as
// photo tiles, then single rows (Featured, show kit, sponsor deals) with no
// product twice. Only real catalogue data.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MARKETS, SHOW_KIT, SPONSOR_DEALS, daysUntil, inDays, takeUnseen } from '../../lib/eq365.mjs';
import { API } from '../../lib/api';
import { hrefFor } from '../../lib/products';
import { ProductGrid, ProductPhoto } from './ProductCard';
import { shopGet } from './shopApi';
import css from './shop.module.css';

// Enough for a full row on the widest grid (four columns).
const PER_ROW = 4;
// Extra items fetched so a row stays full after duplicates are dropped.
const SPARE = 4;
// Each show-kit category offers a couple of items in case one is shown above.
const KIT_PICKS = 2;
// Where the hero photo comes from, in order: EQX, EQMarket, EQSupplements.
const HERO_MARKETS = [2, 0, 1];

// Only what the shop really does today: Stripe Checkout, NZ addresses with a
// delivery fee, an admin-run catalogue, horse listings linkable to EQIndex.
const TRUST = ['Secure checkout with Stripe', 'NZ delivery on gear and supplements', 'Every listing posted by the EQ365 team', 'EQIndex results on linked horses'];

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
      shopGet(`/products?featured=1&limit=${PER_ROW + SPARE}`),
      shopGet(`/products?category=${SPONSOR_DEALS}&limit=${PER_ROW + SPARE}`),
      ...MARKETS.map((m) => shopGet(`/products?market=${m.key}&limit=${SPARE}`)),
    ]).then(([cats, featured, deals, ...markets]) => setData({ cats: cats.data, featured: featured.data, deals: deals.data, markets }))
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
  const featured = takeUnseen(data?.featured, seen, PER_ROW);
  const kit = season ? takeUnseen(season.kit.map((picks) => picks.find((p) => p.status === 'live' && !seen.has(p.id))), seen, PER_ROW) : [];
  const deals = takeUnseen(data?.deals, seen, PER_ROW);
  // A marketplace tile's photo: its newest live item with a photo.
  const photosOf = (i) => (data?.markets[i]?.data || []).filter((p) => p.status === 'live' && p.images?.length);
  const coverOf = (i) => photosOf(i)[0] || null;
  // Hero photo: a second photo (horses first) so it never repeats a tile;
  // a tile's photo only when no market has two.
  const heroPhoto = HERO_MARKETS.map((i) => photosOf(i)[1]).find(Boolean) || HERO_MARKETS.map(coverOf).find(Boolean) || null;
  return (
    <div className="flex flex-col gap-16 pt-2">
      <header className={css.hero}>
        <div className={css.heroText}>
          <p className={css.eyebrow}>EQ365 marketplace</p>
          <h1 className={css.h1}>Everything for the horse, <em>all year</em>.</h1>
          <p className={css.sub}>Gear, supplements and horses in one place, from the people behind EQIndex, EQEvents and EQMedia.</p>
          <div className={css.actions}>
            <Link href="/eq365/market" className={css.btn}>Shop gear <span aria-hidden="true">↗</span></Link>
            <Link href="/eq365/x" className={css.link}>Find a horse</Link>
          </div>
          <ul className={css.notes} aria-label="Why buy on EQ365">{TRUST.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <span className={css.heroMedia}>
          {data === null ? <span className="block h-full w-full animate-pulse motion-reduce:animate-none" />
            : heroPhoto && <ProductPhoto p={heroPhoto} />}
        </span>
      </header>

      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}

      <section aria-labelledby="markets">
        <Head id="markets" title="Shop by marketplace" />
        <ul className={css.markets}>
          {MARKETS.map((m, i) => {
            const cats = (data?.cats || []).filter((c) => c.market === m.key).slice(0, 4);
            return (
              <li key={m.key}>
                <Link href={m.path} className={css.card}>
                  <span className={`${css.media} ${css.wide}`}>
                    {data === null ? <span className="block h-full w-full animate-pulse motion-reduce:animate-none" /> : <ProductPhoto p={coverOf(i) || { market: m.key }} className={css.img} />}
                    <span className={css.tileText}>
                      <strong className={css.tileName}>EQ<span className="text-[#ffc400]">{m.name.slice(2)}</span></strong>
                      <span className={css.tileLine}>{m.line}</span>
                    </span>
                  </span>
                  {cats.length > 0 && <span className={`${css.meta} px-0.5`}>{cats.map((c) => c.name).join(' · ')}</span>}
                </Link>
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
