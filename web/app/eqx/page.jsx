'use client';
// EQX (Charles 2026-12-10, Imam 2026-12-11): horses for sale, lease or
// syndication, listed by their owners on EQX itself (/eqx/list). EQIndex
// horses show their competition record, others say "not on EQIndex yet".
// Buyers message the owner; EQX takes no part in the deal.
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { EQX, currentProduct } from '../../lib/products';
import { CARD, H1, BTN, BTN_GHOST, BTN_PRIMARY } from '../../lib/tokens';
import { EQX_AGES, EQX_PRICES, EQX_SORTS, EQX_STATUS, EQX_TYPES, NZ_REGIONS, eqxFacts, eqxFilters, eqxPrice, eqxQuery, eqxShares } from '../../lib/eqx.mjs';
import { API } from '../../lib/api';
import { useAuth } from '../../components/auth';
import Dropdown from '../../components/Dropdown';
import { AgentBadge, EqxIcon } from '../../components/EqxTag';
import EqxContact from '../../components/EqxContact';

const PAGE = 24;
const OWN_SITE = currentProduct() === EQX;
const TABS = [{ key: '', label: 'All' }, ...EQX_TYPES];
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(Number(v))}%`);
const TYPE_LINES = {
  sale: 'Buy the horse outright. Agree price, vetting and transport with the owner.',
  lease: 'Ride and compete the horse for an agreed time and fee. The owner keeps it.',
  syndicate: 'Buy a share of a horse with other owners and follow its career together.',
};
const HOW = [
  ['List it', 'Pick your horse from EQIndex or EQEvents, or add it by hand. Price, region, photos.'],
  ['Buyers find it', 'Riders filter by type, price, age and region, and see the real show record.'],
  ['Talk directly', 'Messages reach you by email, your address stays hidden. EQX takes no cut.'],
];

function Record({ l }) {
  if (!l.on_eqindex) {
    return <p className="rounded-md border border-dashed border-line px-3 py-2.5 text-[12px] text-muted">Not on EQIndex yet, so no show record. Details are from the owner.</p>;
  }
  const r = l.record || {};
  const stats = [['Starts', r.starts ?? 0], ['Clears', r.clears ?? 0], ['Clear rate', pct(r.clear_pct)], ['Wins', r.wins ?? 0]];
  return (
    <dl className="grid grid-cols-4 gap-2 border-y border-rowline py-3">
      {stats.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] text-muted">{k}</dt>
          <dd className="text-[15px] font-semibold tabular-nums text-white">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function HorseCard({ l }) {
  const [contact, setContact] = useState(false);
  const s = EQX_STATUS[l.listing_type];
  const href = `/eqx/horse/${l.slug}`;
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-[border-color] duration-150 hover:border-white/25">
      {l.image && (
        <Link href={href} tabIndex={-1} aria-hidden="true" className="block">
          <img src={l.image} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
        </Link>
      )}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ color: s?.color, background: s ? `${s.color}1f` : undefined }}>{s && <EqxIcon status={s} size={13} />}{s?.label}</p>
            <h2 className="mt-2.5 font-display text-[20px] font-semibold leading-tight tracking-[-0.02em] text-white [overflow-wrap:anywhere]">
              <Link href={href} className="text-white no-underline hover:underline">{l.horse_name}</Link>
            </h2>
            {eqxFacts(l) && <p className="mt-1 text-[13px] text-muted">{eqxFacts(l)}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p className={`m-0 tabular-nums ${l.price_cents ? 'text-[18px] font-semibold text-white' : 'pt-1 text-[13px] text-muted'}`}>{eqxPrice(l)}</p>
            {eqxShares(l) && <p className="m-0 text-[12px] text-muted">{eqxShares(l)}</p>}
          </div>
        </div>
        <Record l={l} />
        {l.description && <p className="line-clamp-3 whitespace-pre-line text-[14px] leading-relaxed text-body">{l.description}</p>}
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-faint"><span className="[overflow-wrap:anywhere]">Listed by {l.seller_name}</span>{l.listed_via_agent && <AgentBadge />}</p>
        <div className="mt-auto">
          {contact ? <EqxContact listing={l} horseName={l.horse_name} /> : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BTN_PRIMARY} onClick={() => setContact(true)}>Message the owner</button>
              <Link href={href} className={`${BTN} no-underline`}>View horse</Link>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

// Nothing listed yet: what EQX is for and how listing works.
function EmptyEqx() {
  return (
    <section className="rounded-xl border border-line bg-card px-5 py-10 md:px-10">
      <div className="mx-auto flex max-w-[620px] flex-col items-center text-center">
        <div aria-hidden="true" className="mb-5 flex items-center">
          {EQX_TYPES.map((t, i) => (
            <span key={t.key} className={`flex h-12 w-12 items-center justify-center rounded-full border-2 border-card bg-ink ${i ? '-ml-2.5' : ''}`}
              style={{ boxShadow: `inset 0 0 0 1px ${t.color}55` }}>
              <EqxIcon status={t} size={20} />
            </span>
          ))}
        </div>
        <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-white">No horses on EQX yet</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">Be the first to list. It is free, takes a few minutes, and buyers message you directly.</p>
        <Link href="/eqx/list" className={`${BTN_PRIMARY} mt-5 inline-flex px-5 py-2.5 text-[14px] no-underline`}>List your horse</Link>
      </div>
      <ul className="mx-auto mt-10 grid max-w-[920px] gap-3 md:grid-cols-3">
        {EQX_TYPES.map((t) => (
          <li key={t.key} className="rounded-lg border border-line bg-ink p-4">
            <p className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: t.color }}><EqxIcon status={t} size={15} />{t.label}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{TYPE_LINES[t.key]}</p>
          </li>
        ))}
      </ul>
      <ol className="mx-auto mt-8 grid max-w-[920px] gap-4 border-t border-line pt-8 md:grid-cols-3">
        {HOW.map(([title, line], i) => (
          <li key={title} className="grid grid-cols-[32px_minmax(0,1fr)] gap-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold text-[13px] font-semibold tabular-nums text-black">{i + 1}</span>
            <span>
              <span className="block text-[14px] font-semibold text-white">{title}</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-muted">{line}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function FilterSelect({ label, value, options, onSelect }) {
  return (
    <Dropdown size="sm" ariaLabel={label} placeholder={label} value={value || null}
      options={[{ value: '', label: `Any ${label.toLowerCase()}` }, ...options]} onSelect={(o) => onSelect(o.value)} />
  );
}

function EqxList() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // Filters live in the URL (?type= also comes from the EQX tag next to a name).
  const f = eqxFilters((k) => params.get(k));
  const key = eqxQuery(f);
  const filtered = Object.keys(f).some((k) => k !== 'sort');
  // The EQX site lists its horses on its home page, other sites on /eqx.
  const base = usePathname() === '/' ? '/' : '/eqx';
  const setFilter = (k, v) => {
    const q = eqxQuery({ ...f, [k]: v || undefined });
    router.replace(q ? `${base}?${q}` : base, { scroll: false });
  };
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');

  const load = async (offset) => {
    const q = new URLSearchParams(key);
    q.set('limit', String(PAGE)); q.set('offset', String(offset));
    const res = await fetch(`${API}/api/eqx/listings?${q}`, { cache: 'no-store' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'EQX could not be loaded, try again in a moment');
    return j;
  };
  useEffect(() => {
    let live = true;
    setRows(null); setErr('');
    load(0).then((j) => { if (live) { setRows(j.data); setTotal(j.total); } }).catch((e) => { if (live) { setErr(e.message); setRows([]); } });
    return () => { live = false; };
  }, [key]);
  async function loadMore() {
    setMore(true);
    try { const j = await load(rows.length); setRows((r) => [...r, ...j.data]); setTotal(j.total); } catch (e) { setErr(e.message); }
    setMore(false);
  }
  const nothingYet = rows && !rows.length && !filtered && !err;

  return (
    <>
      <header className="mb-7 flex flex-wrap items-end justify-between gap-x-10 gap-y-5 border-b border-line pb-7">
        <div className="min-w-0 max-w-[820px]">
          <h1 className={H1}>{OWN_SITE ? 'Horses for sale, lease and syndication' : 'EQX'}</h1>
          <p className="m-0 text-[15px] leading-relaxed text-muted">
            {OWN_SITE ? '' : 'Horses for sale, lease and syndication. '}New Zealand show jumpers listed by their owners, with their real EQIndex show record. Message the owner directly: free, and EQX takes no cut.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user && <Link href="/eqx/mine" className={`${BTN} no-underline`}>My listings</Link>}
          <Link href="/eqx/list" className={`${BTN_PRIMARY} px-5 py-2.5 text-[14px] no-underline`}>List your horse</Link>
        </div>
      </header>
      {!nothingYet && (
        <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-3">
          <div className="flex max-w-full gap-1 overflow-x-auto rounded-md border border-line bg-card2 p-1" role="tablist" aria-label="Listing type">
            {TABS.map((t) => {
              const on = (f.type || '') === t.key;
              return (
                <button key={t.key || 'all'} role="tab" aria-selected={on} onClick={() => setFilter('type', t.key)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border-0 px-3.5 py-[7px] text-[13px] transition-[color,background-color] duration-150 ${on ? 'bg-ink font-medium text-white shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>
                  {t.color && <EqxIcon status={t} size={13} />}{t.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect label="Price" value={f.price} options={EQX_PRICES.map((x) => ({ value: x.key, label: x.label }))} onSelect={(v) => setFilter('price', v)} />
            <FilterSelect label="Region" value={f.region} options={NZ_REGIONS.map((r) => ({ value: r, label: r }))} onSelect={(v) => setFilter('region', v)} />
            <FilterSelect label="Age" value={f.age} options={EQX_AGES.map((x) => ({ value: x.key, label: x.label }))} onSelect={(v) => setFilter('age', v)} />
            <Dropdown size="sm" ariaLabel="Sort" value={f.sort || 'new'} options={EQX_SORTS.map((x) => ({ value: x.key, label: x.label }))}
              onSelect={(o) => setFilter('sort', o.value === 'new' ? '' : o.value)} />
            {filtered && <button type="button" className={BTN_GHOST} onClick={() => router.replace(base, { scroll: false })}>Clear filters</button>}
          </div>
        </div>
      )}
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      {rows === null ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => <li key={i} className="h-72 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" />)}
        </ul>
      ) : rows.length ? (
        <>
          <p className="mb-3 text-[13px] text-muted" aria-live="polite">{total} {total === 1 ? 'horse' : 'horses'}</p>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((l) => <HorseCard key={l.id} l={l} />)}
          </ul>
          {rows.length < total && (
            <div className="mt-6 flex justify-center">
              <button type="button" className={BTN} disabled={more} onClick={loadMore}>{more ? 'Loading…' : 'Show more'}</button>
            </div>
          )}
        </>
      ) : nothingYet ? <EmptyEqx /> : !err && (
        <section className={`${CARD} text-center`}>
          <p className="text-[15px] font-semibold text-white">No horses match these filters</p>
          <p className="mt-1 text-sm text-muted">Try a wider price range or another region.</p>
          <button type="button" className={`${BTN} mt-4`} onClick={() => router.replace(base, { scroll: false })}>Clear filters</button>
        </section>
      )}
    </>
  );
}

export default function EqxPage() {
  return <Suspense fallback={null}><EqxList /></Suspense>;
}
