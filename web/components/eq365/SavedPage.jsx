'use client';
// The signed-in user's saved listings. Unsaving here removes the card.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BTN, BTN_PRIMARY, H1, SUB } from '../../lib/tokens';
import { useAuth } from '../auth';
import { ProductGrid } from './ProductCard';
import { savedFetch, useSaved } from './useSaved';

export default function SavedPage() {
  const { user, loading } = useAuth();
  const { saved } = useSaved();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!user) return;
    savedFetch('/saved').then(setRows).catch((e) => setErr(e.message));
  }, [user?.id]);

  if (!loading && !user) {
    return (
      <section className="mx-auto max-w-[560px] rounded-2xl border border-line bg-card p-8 text-center">
        <h1 className="font-display text-[24px] font-semibold tracking-tight text-white">Your saved listings</h1>
        <p className="mt-2 text-[14px] text-muted">Log in to save horses and gear and find them here later.</p>
        <Link href="/login?next=/eq365/saved" className={`${BTN_PRIMARY} mt-5 inline-flex h-11 items-center px-6 no-underline hover:text-black`}>Log in</Link>
      </section>
    );
  }
  const list = rows?.filter((p) => saved.has(p.id));
  return (
    <div>
      <h1 className={H1}>Saved</h1>
      <p className={SUB}>Listings you saved with the heart.</p>
      {err && <p role="alert" className="mb-4 text-[14px] text-blood">{err}</p>}
      {!list ? <div className="h-[300px] animate-pulse rounded-2xl border border-line bg-card motion-reduce:animate-none" aria-hidden="true" />
        : list.length ? <ProductGrid items={list} /> : (
          <section className="rounded-2xl border border-line bg-card p-8 text-center">
            <p className="text-[16px] font-semibold text-white">Nothing saved yet.</p>
            <p className="mt-1 text-[14px] text-muted">Tap the heart on any listing to keep it here.</p>
            <Link href="/eq365" className={`${BTN} mt-4 inline-flex no-underline`}>Browse the shop</Link>
          </section>
        )}
    </div>
  );
}
