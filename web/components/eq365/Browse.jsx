'use client';
// Browse one marketplace (or all): category, condition or listing type,
// search and sort, all kept in the URL so a filtered list can be shared.
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LISTING_TYPES, SORTS, marketOf } from '../../lib/eq365.mjs';
import { BTN, H1, SUB } from '../../lib/tokens';
import Dropdown from '../Dropdown';
import AskExpert from './AskExpert';
import { ProductGrid } from './ProductCard';
import { shopGet } from './shopApi';

const PAGE = 24;

function Chip({ on, onClick, children }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`h-9 whitespace-nowrap rounded-lg border px-3 text-[13px] font-semibold transition-[border-color,background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 ${
        on ? 'border-gold bg-goldbg text-gold' : 'border-line bg-ink text-muted hover:text-white'}`}>
      {children}
    </button>
  );
}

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

  return (
    <div>
      <h1 className={H1}>{m ? <><span className="text-white">EQ</span><span className="text-gold">{m.name.slice(2)}</span></> : f.q ? `Results for “${f.q}”` : 'All of EQ365'}</h1>
      <p className={SUB}>{m ? m.line : 'Gear, supplements and horses from every marketplace.'}</p>

      <div className="mb-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <form role="search" className="min-w-0 flex-1 sm:max-w-[320px]" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() }); }}>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={m ? `Search ${m.name}` : 'Search EQ365'} aria-label="Search"
              className="h-9 w-full rounded-lg border border-line bg-ink px-3 text-[14px] text-body placeholder:text-faint focus:border-muted focus:outline-none" />
          </form>
          <Dropdown ariaLabel="Sort" value={f.sort} options={SORTS.map(([value, label]) => ({ value, label }))}
            onSelect={(o) => set({ sort: o.value === 'new' ? '' : o.value })} />
          {anyFilter && <button type="button" className="h-9 px-2 text-[13px] text-muted hover:text-white" onClick={() => router.replace(pathname, { scroll: false })}>Clear filters</button>}
        </div>
        {(cats.length > 0 || market === 'market' || market === 'x') && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {cats.map((c) => <Chip key={c.slug} on={f.category === c.slug} onClick={() => set({ category: f.category === c.slug ? '' : c.slug })}>{c.name}</Chip>)}
            {market === 'market' && ['new', 'used'].map((c) => (
              <Chip key={c} on={f.condition === c} onClick={() => set({ condition: f.condition === c ? '' : c })}>{c === 'new' ? 'New' : 'Second-hand'}</Chip>
            ))}
            {market === 'x' && Object.entries(LISTING_TYPES).map(([k, label]) => (
              <Chip key={k} on={f.type === k} onClick={() => set({ type: f.type === k ? '' : k })}>{label}</Chip>
            ))}
          </div>
        )}
      </div>

      {err && <p role="alert" className="mb-4 text-[14px] text-blood">{err}</p>}
      {rows === null && (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => <li key={i} className="h-[300px] animate-pulse rounded-2xl border border-line bg-card motion-reduce:animate-none" />)}
        </ul>
      )}
      {rows?.length > 0 && (
        <>
          <p className="mb-3 text-[13px] text-muted tabular-nums">{total} {total === 1 ? 'listing' : 'listings'}</p>
          <ProductGrid items={rows} />
          {rows.length < total && (
            <div className="mt-6 flex justify-center">
              <button type="button" className={`${BTN} h-10 px-5`} disabled={more} onClick={loadMore}>{more ? 'Loading…' : 'Show more'}</button>
            </div>
          )}
        </>
      )}
      {rows?.length === 0 && !err && (
        <section className="rounded-2xl border border-line bg-card p-8 text-center">
          <p className="text-[16px] font-semibold text-white">{anyFilter ? 'Nothing matches those filters.' : 'No listings here yet.'}</p>
          <p className="mt-1 text-[14px] text-muted">{anyFilter ? 'Try fewer filters or another search.' : <>New listings are added every week. <Link href="/eq365" className="text-body underline decoration-line underline-offset-4">Back to the shop</Link></>}</p>
        </section>
      )}
      {market === 'supplements' && <div className="mt-10 max-w-[760px]"><AskExpert /></div>}
    </div>
  );
}
