import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import Browse from '../../../components/eq365/Browse';
import { marketOf } from '../../../lib/eq365.mjs';

export async function generateMetadata({ params }) {
  const { market } = await params;
  return { title: market === 'all' ? 'Search' : marketOf(market)?.name || 'EQ365' };
}

// One marketplace (/eq365/market, /supplements, /x) or all of them (/eq365/all).
export default async function MarketPage({ params }) {
  const { market } = await params;
  if (market !== 'all' && !marketOf(market)) notFound();
  return <Suspense fallback={null}><Browse market={market} /></Suspense>;
}
