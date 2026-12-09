'use client';
// Every EQ365 listing with search and filters. Click a row to edit it.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, BTN_PRIMARY, badge, BADGE } from '../../../../lib/admin-tokens';
import { FIELD } from '../../../../components/AdminForm';
import { useAdminApi } from '../../../../components/useAdminApi';
import { AdminCardsSk } from '../../../../components/Skeletons';
import { MARKETS, marketOf, priceLabel } from '../../../../lib/eq365.mjs';

const STATUS_BADGE = { live: BADGE.green, draft: BADGE.gray, sold: BADGE.gold, archived: BADGE.gray };

export default function Eq365Products() {
  const call = useAdminApi();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [market, setMarket] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => { call('/admin/eq365/products').then(setRows).catch((e) => setErr(e.message)); }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows || []).filter((p) => (!market || p.market === market) && (!status || p.status === status)
      && (!t || `${p.title} ${p.brand || ''} ${p.seller_name || ''}`.toLowerCase().includes(t)));
  }, [rows, q, market, status]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className={H1}>All listings</h1><p className={SUB}>Second-hand tack (riders post it, see Rider listings) and EQX horses. Only Live items are public.</p></div>
        <Link href="/admin/eq365/products/new" className={`${BTN_PRIMARY} no-underline`}>Add a listing</Link>
      </div>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        <div className="mb-4 flex flex-wrap gap-3">
          <input className={`${FIELD} w-[min(320px,100%)]`} type="search" placeholder="Search title, brand or seller" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={FIELD} aria-label="Marketplace" value={market} onChange={(e) => setMarket(e.target.value)}>
            <option value="">Tack and EQX</option>
            {MARKETS.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
            <option value="x">EQX horses</option>
          </select>
          <select className={FIELD} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option>
            {['live', 'draft', 'sold', 'archived'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </div>
        {!rows ? <AdminCardsSk n={2} /> : !shown.length ? <p className={EMPTY}>{rows.length ? 'No listings match.' : 'No listings yet.'}</p> : (
          <div className={TABLEWRAP}>
            <table className={TABLE}>
              <thead><tr><th className={TH}>Product</th><th className={TH}>Marketplace</th><th className={TH}>Price</th><th className={TH}>Stock</th><th className={TH}>Status</th></tr></thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id}>
                    <td className={TD}>
                      <Link href={`/admin/eq365/products/${p.id}`} className="flex items-center gap-3 text-white no-underline hover:underline">
                        <span className="h-10 w-12 shrink-0 overflow-hidden rounded-md border border-line bg-ink">{p.images[0] && <img src={p.images[0]} alt="" className="h-full w-full object-cover" />}</span>
                        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{p.title}{p.featured && <span className="ml-2 text-[11px] font-normal text-gold">Featured</span>}</span>
                      </Link>
                    </td>
                    <td className={TD}>{p.market === 'x' ? 'EQX' : marketOf(p.market)?.name}{p.category ? <span className="text-faint"> · {p.category.name}</span> : null}</td>
                    <td className={`${TD} tabular-nums whitespace-nowrap`}>{priceLabel(p)}</td>
                    <td className={`${TD} tabular-nums`}>{p.sale_mode === 'enquire' ? 'Enquiry' : p.stock ?? 'No limit'}</td>
                    <td className={TD}><span className={badge(STATUS_BADGE[p.status])}>{p.status[0].toUpperCase() + p.status.slice(1)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
