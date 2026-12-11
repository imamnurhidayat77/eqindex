'use client';
// Sponsor Exchange: riders open to sponsors (API GET /api/sponsor-exchange/riders),
// filterable by level, region, rating and what they offer. Filters live in the URL.
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { API } from '../../../lib/api';
import { CARD, H1, INP, SUB, BTN } from '../../../lib/tokens';
import PerformanceCard from '../../../components/market/PerformanceCard';
import { LEVELS, LEVEL_LABEL, OFFERS, OFFER_LABEL, SEEKING_LABEL, toQuery } from '../../../lib/sponsor-exchange.mjs';

const FIELD = 'flex min-w-0 flex-col gap-1 text-[12px] text-muted';

function RiderCard({ p }) {
  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-card p-5">
      <div className="min-w-0">
        <h2 className="text-[17px] font-semibold leading-tight [overflow-wrap:anywhere]">
          <Link href={`/market/riders/${p.id}`} className="text-white no-underline hover:underline">{p.rider_name}</Link>
        </h2>
        <p className="mt-0.5 text-[12px] text-faint">{[LEVEL_LABEL[p.target_level], p.region, p.is_junior ? 'Under 18' : null].filter(Boolean).join(' · ')}</p>
      </div>
      <PerformanceCard card={p.card} compact />
      <p className="line-clamp-3 text-[14px] leading-relaxed text-body [overflow-wrap:anywhere]">{p.pitch}</p>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-rowline pt-3">
        {p.offers.map((o) => <span key={o} className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted">{OFFER_LABEL[o]}</span>)}
        <span className="ml-auto text-[12px] text-faint">Looking for {SEEKING_LABEL[p.seeking]?.toLowerCase()}</span>
      </div>
    </li>
  );
}

function Riders() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const f = { level: sp.get('level') || '', region: sp.get('region') || '', min_rating: sp.get('min_rating') || '', offer: sp.get('offer') || '' };
  const [region, setRegion] = useState(f.region);
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const query = toQuery(f);
  useEffect(() => {
    setRows(null); setErr('');
    fetch(`${API}/api/sponsor-exchange/riders?${query}`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Riders could not be loaded'); return j; })
      .then((j) => { setRows(j.data); setMore(j.more); })
      .catch((e) => { setErr(e.message); setRows([]); });
  }, [query]);
  const set = (k, v) => router.replace(`${pathname}?${toQuery({ ...f, [k]: v })}`, { scroll: false });
  // Region filters as the user stops typing, not on every key.
  useEffect(() => {
    if (region === f.region) return undefined;
    const t = setTimeout(() => set('region', region.trim()), 350);
    return () => clearTimeout(t);
  }, [region]);
  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <h1 className={H1}>Riders open to sponsors</h1>
      <p className={`${SUB} max-w-2xl`}>Every rider here claimed their EQIndex profile and asked to be found. Their results card comes from show results, not from them. Message a rider from their page once our team has approved your ambassador brief.</p>
      <form role="search" onSubmit={(e) => e.preventDefault()} className="mb-5 grid grid-cols-2 gap-3 rounded-xl border border-line bg-card p-4 md:grid-cols-4">
        <label className={FIELD}>Level
          <select className={INP} value={f.level} onChange={(e) => set('level', e.target.value)}>
            <option value="">Any level</option>
            {LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className={FIELD}>Region
          <input className={INP} value={region} onChange={(e) => setRegion(e.target.value)} placeholder="e.g. Waikato" />
        </label>
        <label className={FIELD}>Minimum rating
          <input className={INP} type="number" inputMode="numeric" min="0" step="10" value={f.min_rating} onChange={(e) => set('min_rating', e.target.value)} placeholder="Any" />
        </label>
        <label className={FIELD}>Offers
          <select className={INP} value={f.offer} onChange={(e) => set('offer', e.target.value)}>
            <option value="">Anything</option>
            {OFFERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </form>
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      {rows === null ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => <li key={i} className="h-72 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" />)}
        </ul>
      ) : rows.length ? (
        <>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map((p) => <RiderCard key={p.id} p={p} />)}</ul>
          {more && <p className="mt-4 text-center text-[13px] text-muted">Showing the top {rows.length}. Narrow the filters to see others.</p>}
        </>
      ) : !err && (
        <section className={`${CARD} text-center`}>
          <p className="text-[15px] font-semibold text-white">{filtered ? 'No riders match those filters.' : 'No riders open to sponsors yet.'}</p>
          <p className="mt-1 text-sm text-muted">{filtered ? 'Try another level or region.' : 'Riders switch it on from their sponsor profile.'}</p>
          {filtered && <button type="button" className={`${BTN} mt-4`} onClick={() => { setRegion(''); router.replace(pathname, { scroll: false }); }}>Clear filters</button>}
        </section>
      )}
    </>
  );
}

export default function MarketRiders() {
  return <Suspense><Riders /></Suspense>;
}
