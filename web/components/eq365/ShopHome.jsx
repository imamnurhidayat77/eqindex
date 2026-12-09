'use client';
// EQ365 shop home (Charles 2026-12-09): the three marketplaces, featured
// items, then the newest items in each marketplace. Only real catalogue
// data: an empty marketplace says so instead of showing filler.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MARKETS, SHOW_KIT, SPONSOR_DEALS, daysUntil, heroPick, inDays, priceLabel } from '../../lib/eq365.mjs';
import { API } from '../../lib/api';
import { hrefFor } from '../../lib/products';
import { BTN_PRIMARY } from '../../lib/tokens';
import AdminIcon from '../AdminIcon';
import { EqindexRecord, ProductGrid, ProductPhoto, metaLine } from './ProductCard';
import { shopGet } from './shopApi';

const H2C = 'font-display text-[22px] font-semibold tracking-tight text-white';
const PER_ROW = 4;

// Only what the shop really does today: Stripe Checkout, NZ addresses with a
// delivery fee, an admin-run catalogue, horse listings linkable to EQIndex.
const TRUST = [
  ['lock', 'Secure checkout with Stripe'],
  ['truck', 'NZ delivery on gear and supplements'],
  ['badge', 'Every listing posted by the EQ365 team'],
  ['trophy', 'EQIndex results on linked horses'],
];

function GridSk() {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
      {Array.from({ length: PER_ROW }, (_, i) => <li key={i} className="h-[300px] animate-pulse rounded-2xl border border-line bg-card motion-reduce:animate-none" />)}
    </ul>
  );
}

export default function ShopHome() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      shopGet('/categories'),
      shopGet(`/products?featured=1&limit=${PER_ROW * 2}`),
      shopGet(`/products?category=${SPONSOR_DEALS}&limit=${PER_ROW}`),
      ...MARKETS.map((m) => shopGet(`/products?market=${m.key}&limit=${PER_ROW}`)),
    ]).then(([cats, featured, deals, ...markets]) => setData({ cats: cats.data, featured: featured.data, deals: deals.data.filter((p) => p.status === 'live'), markets }))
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
        const kit = await Promise.all(SHOW_KIT.map(([m, c]) => shopGet(`/products?market=${m}&category=${c}&limit=1`).then((r) => r.data[0]).catch(() => null)));
        const items = kit.filter((p) => p && p.status === 'live');
        if (items.length) setSeason({ show, items });
      }).catch(() => {});
  }, []);

  const hero = heroPick(data?.featured);
  // A marketplace card shows its newest live item with a photo, if any.
  const coverOf = (i) => (data?.markets[i]?.data || []).find((p) => p.status === 'live' && p.images?.length) || null;
  return (
    <div className="flex flex-col gap-12">
      <section className={`relative grid grid-cols-[minmax(0,1fr)] items-center gap-8 overflow-hidden rounded-2xl border border-line bg-card px-6 py-9 md:px-12 md:py-12 ${data !== null && !hero ? '' : 'lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]'}`}
        style={{ backgroundImage: 'radial-gradient(70% 90% at 90% 0%, rgba(216,181,94,0.13), transparent 70%)' }}>
        <div>
        <p className="mb-3 text-[13px] font-medium text-gold">New Zealand equestrian marketplace</p>
        <h1 className="font-display text-[40px] font-semibold leading-[1.02] [letter-spacing:-0.045em] text-white md:text-[58px]">
          Everything for the horse,<br className="hidden md:block" /> all year.
        </h1>
        <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-muted">Gear, supplements and horses in one place, from the people behind EQIndex, EQEvents and EQMedia.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/eq365/market" className={`${BTN_PRIMARY} inline-flex h-12 items-center px-6 text-[14px] no-underline hover:text-black`}>Shop gear</Link>
          <Link href="/eq365/x" className="inline-flex h-12 items-center rounded-md border border-line bg-card2 px-6 text-[14px] font-semibold text-body no-underline transition-colors duration-150 hover:text-white">Find a horse</Link>
        </div>
        </div>
        {data === null ? <div className="aspect-[4/3] animate-pulse border border-line bg-ink motion-reduce:animate-none" aria-hidden="true" />
          : hero && <HeroItem p={hero} />}
      </section>

      <ul aria-label="Why buy on EQ365" className="-mt-6 grid grid-cols-1 gap-px overflow-hidden border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {TRUST.map(([icon, text]) => (
          <li key={text} className="flex items-center gap-3 bg-ink px-4 py-3.5 text-[13px] font-medium text-body">
            <AdminIcon name={icon} className="h-4 w-4 text-gold" />{text}
          </li>
        ))}
      </ul>

      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}

      <section aria-label="Marketplaces">
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {MARKETS.map((m, i) => {
            const cats = (data?.cats || []).filter((c) => c.market === m.key).slice(0, 5);
            const cover = coverOf(i);
            return (
              <li key={m.key}>
                <Link href={m.path} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-card no-underline transition-[border-color] duration-150 hover:border-faint/60">
                  <span className="block aspect-[16/9] overflow-hidden border-b border-line bg-ink">
                    {cover ? <ProductPhoto p={cover} className="transition-transform duration-200 ease-out motion-safe:group-hover:scale-[1.02]" />
                      : <ProductPhoto p={{ market: m.key }} />}
                  </span>
                  <span className="flex flex-1 flex-col gap-4 p-6">
                  <span>
                    <span className="block font-display text-[22px] font-semibold tracking-tight"><span className="text-white">EQ</span><span className="text-gold">{m.name.slice(2)}</span></span>
                    <span className="mt-1 block text-[14px] text-muted">{m.line}</span>
                  </span>
                  {cats.length > 0 && (
                    <span className="flex flex-wrap gap-1.5 border-t border-rowline pt-4">
                      {cats.map((c) => <span key={c.slug} className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted">{c.name}</span>)}
                    </span>
                  )}
                  <span className="mt-auto text-[13px] font-semibold text-body group-hover:text-white">Browse {m.name} <span aria-hidden="true">→</span></span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {(data === null || data.featured.length > 0) && (
        <section aria-labelledby="featured">
          <h2 id="featured" className={`${H2C} mb-4`}>Featured</h2>
          {data === null ? <GridSk /> : <ProductGrid items={data.featured} />}
        </section>
      )}

      {season && <ShowSeason {...season} />}

      {data?.deals.length > 0 && (
        <section aria-labelledby="deals">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <div>
              <h2 id="deals" className={H2C}>Sponsor deals</h2>
              <p className="mt-1 text-[14px] text-muted">Offers from the businesses that back New Zealand show jumping.</p>
            </div>
            <Link href={`/eq365/market?category=${SPONSOR_DEALS}`} className="shrink-0 text-[13px] text-muted no-underline hover:text-white">See all <span aria-hidden="true">→</span></Link>
          </div>
          <ProductGrid items={data.deals} />
        </section>
      )}

      {MARKETS.map((m, i) => {
        const rows = data?.markets[i]?.data;
        if (data && !rows?.length) return null;
        return (
          <section key={m.key} aria-labelledby={`new-${m.key}`}>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 id={`new-${m.key}`} className={H2C}>New in {m.name}</h2>
              <Link href={m.path} className="text-[13px] text-muted no-underline hover:text-white">See all <span aria-hidden="true">→</span></Link>
            </div>
            {rows ? <ProductGrid items={rows} /> : <GridSk />}
          </section>
        );
      })}

      {data && !data.featured.length && data.markets.every((r) => !r.data.length) && (
        <section className="rounded-2xl border border-line bg-card p-8 text-center">
          <p className="text-[16px] font-semibold text-white">The first listings are on their way.</p>
          <p className="mt-1 text-[14px] text-muted">Check back soon.</p>
        </section>
      )}
    </div>
  );
}

// The hero's catalogue pick: photo, title, facts, price and a way in.
function HeroItem({ p }) {
  return (
    <div className="relative">
      <Link href={`/eq365/p/${p.slug}`} className="group block overflow-hidden border border-line bg-ink no-underline">
        <span className="block aspect-[4/3] overflow-hidden">
          <ProductPhoto p={p} className="transition-transform duration-200 ease-out motion-safe:group-hover:scale-[1.02]" />
        </span>
        <span className="flex items-end justify-between gap-4 border-t border-line p-4">
          <span className="min-w-0">
            <span className="block text-[12px] font-medium text-muted">{p.market === 'x' ? 'Featured horse' : 'Featured'}</span>
            <span className="mt-0.5 block truncate text-[16px] font-semibold text-white">{p.title}</span>
            <span className="mt-0.5 block truncate text-[13px] text-muted">{metaLine(p)}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-display text-[20px] font-semibold tracking-tight text-white">{priceLabel(p)}</span>
            <span className="text-[13px] font-semibold text-body group-hover:text-white">View <span aria-hidden="true">→</span></span>
          </span>
        </span>
      </Link>
      {p.horse?.id && <EqindexRecord horse={p.horse} />}
    </div>
  );
}

function ShowSeason({ show, items }) {
  const n = daysUntil(show.date_start);
  return (
    <section aria-labelledby="show-season">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 id="show-season" className={H2C}>Ready for show day</h2>
          <p className="mt-1 text-[14px] text-muted [overflow-wrap:anywhere]">
            Next show: <Link href={hrefFor(`/enter/${show.id}`)} className="font-semibold text-body underline decoration-line underline-offset-4 hover:text-white hover:decoration-muted">{show.name}</Link>
            {n !== null && n >= 0 ? ` ${inDays(n)}` : ''}{show.venue ? ` at ${show.venue}` : ''}.
          </p>
        </div>
      </div>
      <ProductGrid items={items} />
    </section>
  );
}
