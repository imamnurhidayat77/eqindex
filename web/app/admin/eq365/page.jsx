'use client';
// EQ365 shop overview: what needs doing today (orders to ship, new
// enquiries, stock running out) and the last 30 days of sales.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, H1, H2, SUB, BTN, BTN_PRIMARY } from '../../../lib/admin-tokens';
import { useAdminApi } from '../../../components/useAdminApi';
import { StatCard } from '../../../components/StatCard';
import { StatGrid } from '../../../components/Skeletons';
import { money } from '../../../lib/eq365.mjs';
import { hrefFor } from '../../../lib/products';

export default function Eq365Overview() {
  const call = useAdminApi();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { call('/admin/eq365/overview').then(setD).catch((e) => setErr(e.message)); }, []);

  return (
    <>
      <h1 className={H1}>EQ365 shop</h1>
      <p className={SUB}>EQMarket, EQSupplements and EQX. Gear and supplements are paid by card at checkout, horses on EQX are sold by message to the seller.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {!d ? <StatGrid n={4} /> : (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Orders to ship" value={d.orders.to_ship} highlight={d.orders.to_ship > 0} />
          <StatCard label="New enquiries" value={d.enquiries.new} highlight={d.enquiries.new > 0} />
          <StatCard label="Live products" value={d.products.live} sub={`${d.products.draft} draft`} />
          <StatCard label="Sales, last 30 days" value={money(d.orders.sales_30d) || '$0'} sub={`${d.orders.orders_30d} orders`} />
        </div>
      )}
      {d && (d.products.sold_out > 0 || d.products.low_stock > 0) && (
        <section className={CARD}>
          <h2 className={H2}>Stock</h2>
          <p className="text-sm text-muted">{d.products.sold_out} live products are sold out and {d.products.low_stock} have 1 or 2 left.</p>
        </section>
      )}
      <section className={CARD}>
        <h2 className={H2}>Quick links</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/admin/eq365/products/new" className={`${BTN_PRIMARY} no-underline`}>Add a product</Link>
          <Link href="/admin/eq365/orders?status=paid" className={`${BTN} no-underline`}>Orders to ship</Link>
          <Link href="/admin/eq365/enquiries?status=new" className={`${BTN} no-underline`}>New enquiries</Link>
          <a href={hrefFor('/eq365')} className={`${BTN} no-underline`} target="_blank" rel="noreferrer">Open the shop ↗</a>
        </div>
      </section>
    </>
  );
}
