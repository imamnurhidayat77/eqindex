'use client';
// One EQ365 listing: photos, price, the facts, and either Add to cart
// (gear, supplements) or a message to the seller (horses, items on request).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HORSE_DETAILS, MAX_QTY, marketOf, money, priceLabel } from '../../lib/eq365.mjs';
import { hrefFor } from '../../lib/products';
import { BTN, BTN_PRIMARY, INP } from '../../lib/tokens';
import { ProductFacts, ProductPhoto } from './ProductCard';
import { shopGet, shopPost } from './shopApi';
import { useCart } from './useCart';

function Gallery({ p }) {
  const [i, setI] = useState(0);
  const imgs = p.images || [];
  return (
    <div className="flex flex-col gap-3">
      <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-line bg-ink">
        {imgs.length ? <img src={imgs[i]} alt={p.title} className="h-full w-full object-cover" /> : <ProductPhoto p={p} />}
      </div>
      {imgs.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto">
          {imgs.map((src, n) => (
            <li key={src}>
              <button type="button" onClick={() => setI(n)} aria-label={`Photo ${n + 1}`} aria-pressed={n === i}
                className={`block h-16 w-20 overflow-hidden rounded-lg border transition-[border-color] duration-150 ${n === i ? 'border-gold' : 'border-line hover:border-faint'}`}>
                <img src={src} alt="" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BuyBox({ p }) {
  const { add } = useCart();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const max = Math.min(MAX_QTY, p.stock ?? MAX_QTY);
  if (!p.in_stock || p.status === 'sold') return <p className="rounded-xl border border-line bg-ink px-4 py-3 text-[14px] text-muted">Sold out. Check back soon or browse similar items.</p>;
  const step = (d) => setQty((q) => Math.min(max, Math.max(1, q + d)));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex h-11 items-center rounded-lg border border-line bg-ink" role="group" aria-label="Quantity">
          <button type="button" className="h-full w-10 text-[18px] text-muted hover:text-white disabled:opacity-40" onClick={() => step(-1)} disabled={qty <= 1} aria-label="One less">−</button>
          <span className="w-8 text-center text-[15px] font-semibold text-white tabular-nums" aria-live="polite">{qty}</span>
          <button type="button" className="h-full w-10 text-[18px] text-muted hover:text-white disabled:opacity-40" onClick={() => step(1)} disabled={qty >= max} aria-label="One more">+</button>
        </div>
        <button type="button" className={`${BTN_PRIMARY} h-11 flex-1 px-6 text-[14px] sm:flex-none`}
          onClick={() => { add(p.id, qty); setAdded(true); }}>{added ? 'Added to cart ✓' : 'Add to cart'}</button>
      </div>
      {added && <Link href="/eq365/cart" className="text-[14px] font-semibold text-body underline decoration-line underline-offset-4 hover:text-white">View cart and pay</Link>}
      <p className="text-[13px] text-muted">{p.shipping_cents > 0 ? `NZ delivery ${money(p.shipping_cents)}` : 'Free NZ delivery'}{p.stock !== null ? ` · ${p.stock} in stock` : ''}</p>
    </div>
  );
}

function Enquiry({ p }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (p.status === 'sold') return <p className="rounded-xl border border-line bg-ink px-4 py-3 text-[14px] text-muted">This listing is sold.</p>;
  if (sent) {
    return (
      <div role="status" className="rounded-xl border border-gold/30 bg-ink/70 p-5">
        <p className="text-[16px] font-semibold text-white">Message sent.</p>
        <p className="mt-1 text-[14px] text-muted">{p.seller_name || 'The seller'} will reply to {f.email}.</p>
      </div>
    );
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try { await shopPost(`/products/${p.id}/enquiries`, f); setSent(true); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  const label = 'flex flex-col gap-1.5 text-[13px] text-muted';
  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <p className="text-[15px] font-semibold text-white sm:col-span-2">Message {p.seller_name || 'the seller'}</p>
      <label className={label}>Name<input className={INP} required maxLength={100} autoComplete="name" value={f.name} onChange={set('name')} /></label>
      <label className={label}>Email<input className={INP} type="email" required maxLength={200} autoComplete="email" value={f.email} onChange={set('email')} /></label>
      <label className={`${label} sm:col-span-2`}><span>Phone <span className="text-faint">(optional)</span></span><input className={INP} type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} /></label>
      <label className={`${label} sm:col-span-2`}>Message
        <textarea className={INP} rows={4} required maxLength={2000} value={f.message} onChange={set('message')}
          placeholder={p.market === 'x' ? 'Ask about the horse, a viewing or a vet check' : 'Ask about the item'} /></label>
      {err && <p role="alert" className="text-[13px] text-blood sm:col-span-2">{err}</p>}
      <button type="submit" className={`${BTN_PRIMARY} h-11 px-6 text-[14px] sm:col-span-2 sm:justify-self-start`} disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
    </form>
  );
}

export default function ProductPage({ slug }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { shopGet(`/products/${encodeURIComponent(slug)}`).then((j) => setP(j.data)).catch((e) => setErr(e.message)); }, [slug]);

  if (err) {
    return (
      <section className="rounded-2xl border border-line bg-card p-8 text-center">
        <p className="text-[16px] font-semibold text-white">{err}</p>
        <Link href="/eq365" className={`${BTN} mt-4 inline-flex no-underline`}>Back to the shop</Link>
      </section>
    );
  }
  if (!p) return <div className="grid gap-8 lg:grid-cols-2" aria-hidden="true"><div className="aspect-[4/3] animate-pulse rounded-2xl bg-card motion-reduce:animate-none" /><div className="h-64 animate-pulse rounded-2xl bg-card motion-reduce:animate-none" /></div>;

  const m = marketOf(p.market);
  const facts = HORSE_DETAILS.filter(([k]) => p.details?.[k]);
  return (
    <article>
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap gap-1.5 text-[13px] text-muted">
        <Link href={m.path} className="text-muted no-underline hover:text-white">{m.name}</Link>
        {p.category && <><span aria-hidden="true">/</span><Link href={`${m.path}?category=${p.category.slug}`} className="text-muted no-underline hover:text-white">{p.category.name}</Link></>}
      </nav>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Gallery p={p} />
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <ProductFacts p={p} />
            <h1 className="font-display text-[28px] font-semibold leading-tight tracking-tight text-white md:text-[34px] [overflow-wrap:anywhere]">{p.title}</h1>
            {p.summary && <p className="text-[15px] text-muted">{p.summary}</p>}
            <p className="font-display text-[28px] font-semibold tracking-tight text-white">{priceLabel(p)}</p>
          </div>
          <div className="rounded-2xl border border-line bg-card p-5">
            {p.sale_mode === 'buy' ? <BuyBox p={p} /> : <Enquiry p={p} />}
          </div>
          {(facts.length > 0 || p.brand || p.seller_name || p.region || p.horse) && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl border border-line bg-card p-5 text-[14px]">
              {p.brand && <div><dt className="text-[12px] text-muted">Brand</dt><dd className="text-white">{p.brand}</dd></div>}
              {facts.map(([k, label]) => <div key={k}><dt className="text-[12px] text-muted">{label}</dt><dd className="text-white [overflow-wrap:anywhere]">{p.details[k]}</dd></div>)}
              {p.seller_name && <div><dt className="text-[12px] text-muted">Seller</dt><dd className="text-white">{p.seller_name}</dd></div>}
              {p.region && <div><dt className="text-[12px] text-muted">Location</dt><dd className="text-white">{p.region}</dd></div>}
              {p.horse && (
                <div className="col-span-2 border-t border-rowline pt-3">
                  <dt className="text-[12px] text-muted">Competition record</dt>
                  <dd><a href={hrefFor(`/horses/${p.horse.id}`)} className="font-semibold text-body underline decoration-line underline-offset-4 hover:text-white">{p.horse.name} on EQIndex ↗</a></dd>
                </div>
              )}
            </dl>
          )}
          {p.market === 'x' && (
            <p className="rounded-xl border border-line bg-ink px-4 py-3 text-[13px] leading-relaxed text-muted">
              Buying a horse: see it in person and have your own vet check it before you pay anything. EQ365 passes your message to the seller and is not part of the sale.
            </p>
          )}
        </div>
      </div>
      {p.description && (
        <section aria-labelledby="about" className="mt-10 max-w-[75ch]">
          <h2 id="about" className="mb-3 font-display text-[20px] font-semibold tracking-tight text-white">About this {p.market === 'x' ? 'listing' : 'item'}</h2>
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-body">{p.description}</p>
        </section>
      )}
    </article>
  );
}
