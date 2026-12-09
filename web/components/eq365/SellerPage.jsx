'use client';
// Everything one seller has listed on EQ365, live first, sold after.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BTN, H1, SUB } from '../../lib/tokens';
import { ProductGrid } from './ProductCard';
import { shopGet } from './shopApi';

const SELLER_PAGE_MAX = 48;

export default function SellerPage({ slug }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    shopGet(`/products?seller=${encodeURIComponent(slug)}&limit=${SELLER_PAGE_MAX}`).then((j) => setRows(j.data)).catch((e) => setErr(e.message));
  }, [slug]);

  if (err) return <p role="alert" className="text-[14px] text-blood">{err}</p>;
  if (!rows) return <div className="h-[300px] animate-pulse rounded-2xl border border-line bg-card motion-reduce:animate-none" aria-label="Loading seller" />;
  if (!rows.length) {
    return (
      <section className="rounded-2xl border border-line bg-card p-8 text-center">
        <p className="text-[16px] font-semibold text-white">This seller has nothing listed right now.</p>
        <Link href="/eq365" className={`${BTN} mt-4 inline-flex no-underline`}>Browse the shop</Link>
      </section>
    );
  }
  const name = rows[0].seller_name;
  const regions = [...new Set(rows.map((p) => p.region).filter(Boolean))];
  const live = rows.filter((p) => p.status === 'live').length;
  return (
    <div>
      <p className="mb-2 text-[13px] font-medium text-gold">Seller</p>
      <h1 className={`${H1} text-white [overflow-wrap:anywhere]`}>{name}</h1>
      <p className={SUB}>{live} {live === 1 ? 'listing' : 'listings'} for sale{regions.length ? ` · ${regions.join(', ')}` : ''}</p>
      <ProductGrid items={rows} />
    </div>
  );
}
