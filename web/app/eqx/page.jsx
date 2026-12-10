'use client';
// EQX (Charles 2026-12-10): every horse its owner marked for sale, lease or
// syndication on EQIndex, with its competition record. Buyers message the
// owner; EQIndex is not part of the sale.
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { EQX, currentProduct, hrefFor } from '../../lib/products';
import { CARD, H1, SUB, BTN, BTN_PRIMARY } from '../../lib/tokens';
import { EQX_STATUS, EQX_TYPES, eqxFacts, eqxPrice } from '../../lib/eqx.mjs';
import { API } from '../../lib/api';
import { useAuth } from '../../components/auth';
import { EqxIcon } from '../../components/EqxTag';
import EqxContact from '../../components/EqxContact';

const PAGE = 24;
const OWN_SITE = currentProduct() === EQX;
const TABS = [{ key: '', label: 'All' }, ...EQX_TYPES];
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(Number(v))}%`);

function Record({ l }) {
  const stats = [['Starts', l.starts ?? 0], ['Clears', l.clears ?? 0], ['Clear rate', pct(l.clear_pct)], ['Wins', l.wins ?? 0]];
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

function HorseCard({ l, signedIn }) {
  const [contact, setContact] = useState(false);
  const s = EQX_STATUS[l.listing_type];
  const href = hrefFor(`/horses/${l.horse_slug || l.horse_id}`);
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-card p-5 transition-colors duration-150 hover:border-white/25">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ color: s?.color, background: s ? `${s.color}1f` : undefined }}>{s && <EqxIcon status={s} size={13} />}{s?.label}</p>
          <h2 className="mt-2.5 font-display text-[20px] font-semibold leading-tight tracking-[-0.02em] text-white [overflow-wrap:anywhere]">
            {signedIn ? <Link href={href} className="text-white no-underline hover:underline">{l.horse_name}</Link> : l.horse_name}
          </h2>
          {eqxFacts(l) && <p className="mt-1 text-[13px] text-muted">{eqxFacts(l)}</p>}
        </div>
        <p className={`m-0 shrink-0 text-right tabular-nums ${l.price_cents ? 'text-[18px] font-semibold text-white' : 'pt-1 text-[13px] text-muted'}`}>{eqxPrice(l)}</p>
      </div>
      <Record l={l} />
      {l.description && <p className="line-clamp-3 whitespace-pre-line text-[14px] leading-relaxed text-body">{l.description}</p>}
      <p className="text-[12px] text-faint">Listed by {l.seller_name}</p>
      <div className="mt-auto">
        {contact ? <EqxContact listing={l} horseName={l.horse_name} /> : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} onClick={() => setContact(true)}>Message the owner</button>
            <Link href={href} className={`${BTN} no-underline`}>{signedIn ? 'Full record' : 'Log in for the full record'}</Link>
          </div>
        )}
      </div>
    </li>
  );
}

function EqxList() {
  const { user } = useAuth();
  const router = useRouter();
  // ?type= comes from the EQX tag next to a horse's name.
  const fromUrl = useSearchParams().get('type');
  const type = EQX_STATUS[fromUrl] ? fromUrl : '';
  // The EQX site lists its horses on its home page, other sites on /eqx.
  const base = usePathname() === '/' ? '/' : '/eqx';
  const setType = (k) => router.replace(k ? `${base}?type=${k}` : base, { scroll: false });
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');

  const load = async (offset) => {
    const q = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (type) q.set('type', type);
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
  }, [type]);
  async function loadMore() {
    setMore(true);
    try { const j = await load(rows.length); setRows((r) => [...r, ...j.data]); setTotal(j.total); } catch (e) { setErr(e.message); }
    setMore(false);
  }

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="min-w-0 max-w-[62ch]">
          <h1 className={H1}>{OWN_SITE ? 'Horses for sale, lease and syndication' : 'EQX'}</h1>
          <p className={`${SUB} mb-0`}>{OWN_SITE ? 'New Zealand show jumpers' : 'Horses for sale, lease or syndication'}, each with its real EQIndex competition record. Talk to the owner directly: EQX is not part of the sale.</p>
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <Link href={hrefFor('/horses')} className={`${BTN_PRIMARY} no-underline`}>List your horse</Link>
          <p className="m-0 text-[12px] text-faint">Claim your horse on its EQIndex profile, then list it.</p>
        </div>
      </header>
      <div className="mb-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-md border border-line bg-card2 p-1" role="tablist" aria-label="EQX status">
        {TABS.map((t) => (
          <button key={t.key || 'all'} role="tab" aria-selected={type === t.key} onClick={() => setType(t.key)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border-0 px-3.5 py-[7px] text-[13px] transition-colors duration-150 ${type === t.key ? 'bg-ink font-medium text-white shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>
            {t.color && <EqxIcon status={t} size={13} />}{t.label}
          </button>
        ))}
      </div>
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      {rows === null ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => <li key={i} className="h-64 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" />)}
        </ul>
      ) : rows.length ? (
        <>
          <p className="mb-3 text-[13px] text-muted" aria-live="polite">{total} {total === 1 ? 'horse' : 'horses'}</p>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((l) => <HorseCard key={l.id} l={l} signedIn={!!user} />)}
          </ul>
          {rows.length < total && (
            <div className="mt-6 flex justify-center">
              <button type="button" className={BTN} disabled={more} onClick={loadMore}>{more ? 'Loading…' : 'Show more'}</button>
            </div>
          )}
        </>
      ) : !err && (
        <section className={`${CARD} text-center`}>
          <p className="text-[15px] font-semibold text-white">{type ? `No horses ${EQX_STATUS[type].label.toLowerCase()} right now.` : 'No horses on EQX yet.'}</p>
          <p className="mt-1 text-sm text-muted">Owners list a horse from its EQIndex profile.</p>
          <Link href={hrefFor('/horses')} className={`${BTN} mt-4 inline-flex no-underline`}>Find your horse</Link>
        </section>
      )}
    </>
  );
}

export default function EqxPage() {
  return <Suspense fallback={null}><EqxList /></Suspense>;
}
