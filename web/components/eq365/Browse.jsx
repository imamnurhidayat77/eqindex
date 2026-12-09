'use client';
// Browse one marketplace (or all) in Boss Media's storefront pattern: a
// compact header, one row of pill filters, then count, search and sort.
// Every filter is kept in the URL so a filtered list can be shared.
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LISTING_TYPES, SORTS, marketOf } from '../../lib/eq365.mjs';
import AskExpert from './AskExpert';
import { ProductGrid } from './ProductCard';
import { shopGet } from './shopApi';
import css from './shop.module.css';

const PAGE = 24;

export default function Browse({ market }) {
  const m = marketOf(market);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const f = useMemo(() => ({
    q: params.get('q') || '', category: params.get('category') || '', condition: params.get('condition') || '',
    type: params.get('type') || '', sort: params.get('sort') || 'new',
  }), [params]);
  const [cats, setCats] = useState([]);
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState(f.q);
  const seq = useRef(0);

  useEffect(() => { setQ(f.q); }, [f.q]);
  useEffect(() => {
    if (!m) return;
    shopGet('/categories').then((j) => setCats(j.data.filter((c) => c.market === market && c.live > 0))).catch(() => {});
  }, [market]);

  const query = (offset) => {
    const s = new URLSearchParams({ limit: String(PAGE), offset: String(offset), sort: f.sort });
    if (m) s.set('market', market);
    for (const k of ['q', 'category', 'condition', 'type']) if (f[k]) s.set(k, f[k]);
    return `/products?${s}`;
  };

  useEffect(() => {
    const my = ++seq.current;
    setRows(null); setErr('');
    shopGet(query(0)).then((j) => { if (seq.current === my) { setRows(j.data); setTotal(j.total); } })
      .catch((e) => { if (seq.current === my) { setErr(e.message); setRows([]); } });
  }, [market, f]);

  async function loadMore() {
    setMore(true);
    try { const j = await shopGet(query(rows.length)); setRows((r) => [...r, ...j.data]); setTotal(j.total); } catch (e) { setErr(e.message); }
    setMore(false);
  }

  const set = (patch) => {
    const s = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) s.set(k, v); else s.delete(k); }
    router.replace(`${pathname}${s.toString() ? `?${s}` : ''}`, { scroll: false });
  };
  const anyFilter = f.q || f.category || f.condition || f.type;

  // One pill row: categories, then condition (gear) or listing type (horses).
  const pills = [
    ...cats.map((c) => ({ key: `c-${c.slug}`, label: c.name, on: f.category === c.slug, pick: () => set({ category: f.category === c.slug ? '' : c.slug }) })),
    ...(market === 'market' ? [['new', 'New'], ['used', 'Second-hand']].map(([k, label]) => ({ key: `n-${k}`, label, on: f.condition === k, pick: () => set({ condition: f.condition === k ? '' : k }) })) : []),
    ...(market === 'x' && !cats.length ? Object.entries(LISTING_TYPES).map(([k, label]) => ({ key: `t-${k}`, label, on: f.type === k, pick: () => set({ type: f.type === k ? '' : k }) })) : []),
  ];

  return (
    <div className="pt-2">
      <header className={css.hero}>
        <p className={css.eyebrow}>EQ365{m ? ` · ${m.name}` : ''}</p>
        <h1 className={css.h1}>{m ? <>EQ<em>{m.name.slice(2)}</em></> : f.q ? `Results for “${f.q}”` : 'All of EQ365'}</h1>
        <p className={css.sub}>{m ? m.line : 'Gear, supplements and horses from every marketplace.'}</p>
      </header>

      <div className={css.toolbar}>
        <div className={css.pills} role="group" aria-label="Filter">
          <button type="button" className={css.pill} aria-pressed={!anyFilter} onClick={() => router.replace(pathname, { scroll: false })}>All</button>
          {pills.map((x) => <button key={x.key} type="button" className={css.pill} aria-pressed={x.on} onClick={x.pick}>{x.label}</button>)}
        </div>
        <div className={css.tools}>
          {rows?.length > 0 && <span className={css.count} aria-live="polite">{total} {total === 1 ? 'product' : 'products'}</span>}
          <form role="search" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() }); }}>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={m ? `Search ${m.name}` : 'Search EQ365'} aria-label="Search" className={css.search} />
          </form>
          <label className="flex items-center gap-2">
            <span>Sort</span>
            <select className={css.select} value={f.sort} onChange={(e) => set({ sort: e.target.value === 'new' ? '' : e.target.value })}>
              {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="mt-7">
      {err && <p role="alert" className="mb-4 text-[14px] text-blood">{err}</p>}
      {rows === null && (
        <ul className={css.grid} aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => <li key={i}><span className={`${css.media} animate-pulse motion-reduce:animate-none`} /></li>)}
        </ul>
      )}
      {rows?.length > 0 && (
        <>
          <ProductGrid items={rows} />
          {rows.length < total && (
            <div className="mt-10 flex justify-center">
              <button type="button" className={css.btn} disabled={more} onClick={loadMore}>{more ? 'Loading…' : 'Show more'} <span aria-hidden="true">↓</span></button>
            </div>
          )}
        </>
      )}
      {rows?.length === 0 && !err && (
        <section className={css.empty}>
          <p className={css.eyebrow}>{anyFilter ? 'No matches' : 'Nothing here yet'}</p>
          <p className={css.emptyLine}>{anyFilter ? 'Nothing matches those filters.' : 'New listings are on their way.'}</p>
          {anyFilter
            ? <button type="button" className={css.btn} onClick={() => router.replace(pathname, { scroll: false })}>Clear filters <span aria-hidden="true">↺</span></button>
            : <Link href="/eq365" className={css.btn}>Back to the shop <span aria-hidden="true">↗</span></Link>}
        </section>
      )}
      {market === 'supplements' && <div className="mt-14 max-w-[760px]"><AskExpert /></div>}
      </div>
    </div>
  );
}
