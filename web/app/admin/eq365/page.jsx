'use client';
// EQ365 overview: rider listings waiting for approval, live listings, new
// enquiries.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, H1, H2, SUB, BTN, BTN_PRIMARY } from '../../../lib/admin-tokens';
import { useAdminApi } from '../../../components/useAdminApi';
import { StatCard } from '../../../components/StatCard';
import { StatGrid } from '../../../components/Skeletons';
import { hrefFor } from '../../../lib/products';

export default function Eq365Overview() {
  const call = useAdminApi();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { call('/admin/eq365/overview').then(setD).catch((e) => setErr(e.message)); }, []);

  return (
    <>
      <h1 className={H1}>EQ365</h1>
      <p className={SUB}>Second-hand tack riders post themselves. You approve each new listing, buyers message the seller and EQ365 takes no payment.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {!d ? <StatGrid n={3} /> : (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard label="Waiting for approval" value={d.products.waiting} highlight={d.products.waiting > 0} />
          <StatCard label="Live listings" value={d.products.live} sub={`${d.products.sold_30d} sold in 30 days`} />
          <StatCard label="New enquiries" value={d.enquiries.new} />
        </div>
      )}
      <section className={CARD}>
        <h2 className={H2}>Quick links</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/admin/eq365/listings" className={`${BTN_PRIMARY} no-underline`}>Review rider listings</Link>
          <Link href="/admin/eq365/enquiries?status=new" className={`${BTN} no-underline`}>New enquiries</Link>
          <a href={hrefFor('/eq365')} className={`${BTN} no-underline`} target="_blank" rel="noreferrer">Open EQ365 ↗</a>
        </div>
      </section>
    </>
  );
}
