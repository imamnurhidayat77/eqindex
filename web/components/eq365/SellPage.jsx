'use client';
// Sell your tack (Charles 2026-12-10: EQ365 is second-hand tack riders post
// themselves). Signed-in riders post a listing, add photos, and later change
// it, mark it sold or withdraw it. An admin approves each new listing before
// it shows; buyers message the seller, EQ365 takes no payment.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { toCents, toDollars, priceLabel } from '../../lib/eq365.mjs';
import { eqxCall } from '../../lib/eqx-api';
import { useAuth } from '../auth';
import { shopGet } from './shopApi';
import css from './shop.module.css';

const MAX_PHOTOS = 8;
const STATUS = { draft: 'Waiting for approval', live: 'Live', sold: 'Sold' };
const STEPS = [
  ['Post it', 'Title, price, where it is and a few honest lines. Add up to eight photos.'],
  ['We check it', 'The EQ365 team approves each listing, usually within a day. You get an email when it is live.'],
  ['Buyers message you', 'Messages reach you by email. You agree the sale and payment with the buyer directly.'],
];

function ListingForm({ cats, user, listing, onSaved, onCancel }) {
  const [f, setF] = useState({
    title: listing?.title || '', category_id: listing?.category_id || '', brand: listing?.brand || '', price: toDollars(listing?.price_cents),
    region: listing?.region || '', seller_name: listing?.seller_name || user?.name || '', description: listing?.description || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const price = toCents(f.price);
    if (price === null || Number.isNaN(price)) { setErr('Add a price, like 450'); return; }
    setBusy(true); setErr('');
    const body = { title: f.title, category_id: f.category_id || null, brand: f.brand, price_cents: price, region: f.region, seller_name: f.seller_name, description: f.description };
    try {
      onSaved(await eqxCall(listing ? `/api/my-listings/${listing.id}` : '/api/my-listings', { method: listing ? 'PUT' : 'POST', body }));
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label className={`${css.field} sm:col-span-2`}>What are you selling?
        <input className={css.input} required maxLength={120} value={f.title} onChange={set('title')} placeholder='Prestige X-Jump 17" saddle' /></label>
      <label className={css.field}>Category
        <select className={css.input} value={f.category_id} onChange={set('category_id')}>
          <option value="">Other</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
      <label className={css.field}><span>Brand <span className={css.opt}>(optional)</span></span>
        <input className={css.input} maxLength={80} value={f.brand} onChange={set('brand')} /></label>
      <label className={css.field}>Price (NZ$)
        <input className={css.input} required inputMode="decimal" maxLength={12} value={f.price} onChange={set('price')} placeholder="450" /></label>
      <label className={css.field}>Where it is
        <input className={css.input} required maxLength={60} value={f.region} onChange={set('region')} placeholder="Waikato" /></label>
      <label className={`${css.field} sm:col-span-2`}>Your name, shown to buyers
        <input className={css.input} required maxLength={100} autoComplete="name" value={f.seller_name} onChange={set('seller_name')} /></label>
      <label className={`${css.field} sm:col-span-2`}>Description
        <textarea className={css.input} rows={5} required maxLength={4000} value={f.description} onChange={set('description')}
          placeholder="Size, age, condition, any wear or repairs, what is included" /></label>
      {err && <p role="alert" className="text-[13px] text-blood sm:col-span-2">{err}</p>}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button type="submit" className={css.btn} disabled={busy}>{busy ? 'Saving…' : listing ? 'Save changes' : 'Post for approval'} <span aria-hidden="true">→</span></button>
        {onCancel && <button type="button" className={css.link} onClick={onCancel} disabled={busy}>Cancel</button>}
      </div>
    </form>
  );
}

function Photos({ listing, onChange }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function add(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true); setErr('');
    try {
      const fd = new FormData();
      fd.set('image', file);
      const res = await fetch(`${API}/api/my-listings/${listing.id}/images`, { method: 'POST', credentials: 'include', body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'That photo did not upload, try again');
      onChange(j.data);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  async function remove(key) {
    if (busy) return;
    setBusy(true); setErr('');
    try { onChange(await eqxCall(`/api/my-listings/${listing.id}/images`, { method: 'PUT', body: { keys: listing.image_keys.filter((k) => k !== key) } })); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {listing.images.map((src, i) => (
          <li key={src} className="relative h-20 w-20 overflow-hidden border border-line">
            <img src={src} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" onClick={() => remove(listing.image_keys[i])} disabled={busy} aria-label={`Remove photo ${i + 1}`}
              className="absolute right-1 top-1 h-6 w-6 bg-black/75 text-[13px] leading-6 text-white">×</button>
          </li>
        ))}
        {listing.images.length < MAX_PHOTOS && (
          <li>
            <label className={`flex h-20 w-20 cursor-pointer flex-col items-center justify-center border border-dashed border-white/25 text-[12px] text-muted transition-colors duration-150 hover:text-white ${busy ? 'opacity-60' : ''}`}>
              {busy ? 'Uploading…' : '+ Photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={add} disabled={busy} />
            </label>
          </li>
        )}
      </ul>
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
    </div>
  );
}

function MyListing({ l, cats, user, onChange, onGone }) {
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function close(status) {
    if (busy) return;
    setBusy(status); setErr('');
    try {
      await eqxCall(`/api/my-listings/${l.id}/close`, { method: 'POST', body: { status } });
      if (status === 'archived') onGone(l.id); else onChange({ ...l, status });
    } catch (e) { setErr(e.message); }
    setBusy('');
  }
  return (
    <li className={`${css.panel} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={css.eyebrow}>{STATUS[l.status] || l.status}</p>
          <p className="mt-1 text-[17px] font-bold text-white [overflow-wrap:anywhere]">
            {l.status === 'live' ? <Link href={`/eq365/p/${l.slug}`} className="text-white underline-offset-4 hover:underline">{l.title}</Link> : l.title}
          </p>
          <p className="text-[14px] text-muted">{[priceLabel(l), l.category?.name, l.region].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      {edit
        ? <ListingForm cats={cats} user={user} listing={l} onSaved={(row) => { onChange(row); setEdit(false); }} onCancel={() => setEdit(false)} />
        : l.status !== 'sold' && <Photos listing={l} onChange={(ph) => onChange({ ...l, ...ph })} />}
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
      {!edit && l.status !== 'sold' && (
        <div className="flex flex-wrap gap-4">
          <button type="button" className={css.link} onClick={() => setEdit(true)}>Change</button>
          {l.status === 'live' && <button type="button" className={css.link} disabled={!!busy} onClick={() => close('sold')}>{busy === 'sold' ? 'Saving…' : 'Mark as sold'}</button>}
          <button type="button" className={css.link} disabled={!!busy} onClick={() => close('archived')}>{busy === 'archived' ? 'Withdrawing…' : 'Withdraw'}</button>
        </div>
      )}
    </li>
  );
}

export default function SellPage() {
  const { user, loading } = useAuth();
  const [cats, setCats] = useState([]);
  const [mine, setMine] = useState(null);
  const [posting, setPosting] = useState(false);
  useEffect(() => {
    shopGet('/categories').then((j) => setCats(j.data.filter((c) => c.market === 'market'))).catch(() => {});
  }, []);
  useEffect(() => {
    if (!user) return;
    eqxCall('/api/my-listings').then((rows) => setMine(rows.filter((r) => r.market === 'market'))).catch(() => setMine([]));
  }, [user?.id]);

  return (
    <div className="grid grid-cols-1 gap-12 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div>
        <header className={css.hero}>
          <p className={css.eyebrow}>Sell your tack</p>
          <h1 className={css.h1}>Tack you no longer use, to a rider <em>who will</em>.</h1>
          <p className={css.sub}>Post it free. Buyers message you directly and you agree the sale between you.</p>
        </header>
        <ol className="mt-10 border-t border-white/10">
          {STEPS.map(([title, line], i) => (
            <li key={title} className="grid grid-cols-[44px_minmax(0,1fr)] gap-4 border-b border-white/10 py-6">
              <span className="pt-0.5 text-[13px] font-extrabold tabular-nums text-[#ffc400]">{String(i + 1).padStart(2, '0')}</span>
              <span className="grid gap-1.5">
                <span className="text-[17px] font-bold tracking-[-0.01em] text-white">{title}</span>
                <span className="text-[14px] leading-relaxed text-[#aaa]">{line}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col gap-8">
        {loading ? <div className={`${css.panel} h-64 animate-pulse motion-reduce:animate-none`} aria-hidden="true" /> : !user ? (
          <section className={`${css.panel} flex flex-col gap-4 md:p-8`}>
            <h2 className={css.h2}>Log in to post a listing</h2>
            <p className="text-[14px] text-muted">One EQ account works on EQIndex, EQEvents and EQ365.</p>
            <div className="flex flex-wrap gap-3">
              <Link href="/login?next=/eq365/sell" className={css.btn}>Log in <span aria-hidden="true">→</span></Link>
              <Link href="/register?next=/eq365/sell" className={css.link}>Create an account</Link>
            </div>
          </section>
        ) : (
          <>
            <section aria-labelledby="post-h" className={`${css.panel} md:p-8`}>
              <h2 id="post-h" className={`${css.h2} mb-5`}>Post a listing</h2>
              {posting
                ? <p role="status" className="text-[14px] text-body">Posted. Add photos below; it goes live once the EQ365 team approves it. <button type="button" className={css.link} onClick={() => setPosting(false)}>Post another</button></p>
                : <ListingForm cats={cats} user={user} onSaved={(row) => { setMine((m) => [row, ...(m || [])]); setPosting(true); }} />}
            </section>
            <section aria-labelledby="mine-h">
              <h2 id="mine-h" className={`${css.h2} mb-4`}>Your listings</h2>
              {mine === null ? <div className={`${css.panel} h-24 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
                : !mine.length ? <p className="text-[14px] text-muted">Nothing yet. What you post shows here.</p>
                : <ul className="flex flex-col gap-4">{mine.map((l) => (
                    <MyListing key={l.id} l={l} cats={cats} user={user}
                      onChange={(row) => setMine((m) => m.map((x) => (x.id === row.id ? { ...x, ...row } : x)))}
                      onGone={(id) => setMine((m) => m.filter((x) => x.id !== id))} />
                  ))}</ul>}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
