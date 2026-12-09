'use client';
// EQ365 shop home (Charles 2026-12-09): the three marketplaces, featured
// items, then the newest items in each marketplace. Only real catalogue
// data: an empty marketplace says so instead of showing filler.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MARKETS } from '../../lib/eq365.mjs';
import { BTN_PRIMARY } from '../../lib/tokens';
import AdminIcon from '../AdminIcon';
import { ProductGrid } from './ProductCard';
import { shopGet } from './shopApi';

const H2C = 'font-display text-[22px] font-semibold tracking-tight text-white';
const PER_ROW = 4;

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
      ...MARKETS.map((m) => shopGet(`/products?market=${m.key}&limit=${PER_ROW}`)),
    ]).then(([cats, featured, ...markets]) => setData({ cats: cats.data, featured: featured.data, markets }))
      .catch((e) => setErr(e.message));
  }, []);

  const count = (key) => data?.markets[MARKETS.findIndex((m) => m.key === key)]?.total ?? null;
  return (
    <div className="flex flex-col gap-12">
      <section className="relative overflow-hidden rounded-2xl border border-line bg-card px-6 py-9 md:px-12 md:py-12"
        style={{ backgroundImage: 'radial-gradient(70% 90% at 90% 0%, rgba(216,181,94,0.13), transparent 70%)' }}>
        <p className="mb-3 text-[13px] font-medium text-gold">New Zealand equestrian marketplace</p>
        <h1 className="font-display text-[40px] font-semibold leading-[1.02] [letter-spacing:-0.045em] text-white md:text-[58px]">
          Everything for the horse,<br className="hidden md:block" /> all year.
        </h1>
        <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-muted">Gear, supplements and horses in one place, from the people behind EQIndex, EQEvents and EQMedia.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/eq365/market" className={`${BTN_PRIMARY} inline-flex h-12 items-center px-6 text-[14px] no-underline hover:text-black`}>Shop gear</Link>
          <Link href="/eq365/x" className="inline-flex h-12 items-center rounded-md border border-line bg-card2 px-6 text-[14px] font-semibold text-body no-underline transition-colors duration-150 hover:text-white">Find a horse</Link>
        </div>
      </section>

      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}

      <section aria-label="Marketplaces">
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {MARKETS.map((m) => {
            const cats = (data?.cats || []).filter((c) => c.market === m.key).slice(0, 5);
            const n = count(m.key);
            return (
              <li key={m.key}>
                <Link href={m.path} className="group flex h-full flex-col gap-4 rounded-2xl border border-line bg-card p-6 no-underline transition-[border-color] duration-150 hover:border-faint/60">
                  <span className="flex items-center justify-between gap-3">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-ink text-gold">
                      <AdminIcon name={m.icon} className="h-5 w-5" />
                    </span>
                    <span className="text-[13px] text-muted tabular-nums">{n === null ? '' : `${n} ${n === 1 ? 'listing' : 'listings'}`}</span>
                  </span>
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
