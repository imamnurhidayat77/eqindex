'use client';
// EQ365 cart and checkout: prices are re-read from the API every time the
// page opens, the buyer fills in NZ delivery details, then pays on Stripe.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { MAX_QTY, cartView, money } from '../../lib/eq365.mjs';
import { INP } from '../../lib/tokens';
import { ProductPhoto } from './ProductCard';
import { shopPost } from './shopApi';
import { useCart } from './useCart';
import css from './shop.module.css';

function Line({ line, onQty }) {
  const p = line.product;
  const max = Math.min(MAX_QTY, p.stock ?? MAX_QTY);
  return (
    <li className="flex gap-4 border-b border-white/10 py-5 last:border-b-0">
      <Link href={`/eq365/p/${p.slug}`} className={`${css.media} h-24 w-24 shrink-0`} aria-hidden="true" tabIndex={-1}>
        <ProductPhoto p={p} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <Link href={`/eq365/p/${p.slug}`} className="text-[15px] font-semibold leading-snug text-white no-underline [overflow-wrap:anywhere] hover:underline">{p.title}</Link>
          <span className="shrink-0 text-[15px] font-semibold text-white tabular-nums">{money(line.total)}</span>
        </div>
        <p className="text-[13px] text-muted">{money(p.price_cents)} each</p>
        <div className="flex items-center gap-3">
          <div className={css.qtySmall} role="group" aria-label={`Quantity of ${p.title}`}>
            <button type="button" onClick={() => onQty(p.id, line.qty - 1)} disabled={line.qty <= 1} aria-label="One less">−</button>
            <span className="w-7 text-center text-[14px] font-bold text-white tabular-nums">{line.qty}</span>
            <button type="button" onClick={() => onQty(p.id, line.qty + 1)} disabled={line.qty >= max} aria-label="One more">+</button>
          </div>
          <button type="button" className="text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white" onClick={() => onQty(p.id, 0)}>Remove</button>
        </div>
      </div>
    </li>
  );
}

function Checkout({ view, cart }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', line1: '', line2: '', city: '', postcode: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function pay(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const d = await shopPost('/orders', {
        name: f.name, email: f.email, phone: f.phone,
        address: { line1: f.line1, line2: f.line2, city: f.city, postcode: f.postcode },
        lines: view.lines.map((l) => ({ product_id: l.product.id, qty: l.qty })),
      });
      window.location.assign(d.url);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  const label = 'flex flex-col gap-1.5 text-[13px] text-muted';
  return (
    <form onSubmit={pay} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <h2 className={`${css.eyebrow} sm:col-span-2`}>Delivery details</h2>
      <label className={label}>Full name<input className={INP} required maxLength={100} autoComplete="name" value={f.name} onChange={set('name')} /></label>
      <label className={label}>Email<input className={INP} type="email" required maxLength={200} autoComplete="email" value={f.email} onChange={set('email')} /></label>
      <label className={`${label} sm:col-span-2`}><span>Phone <span className="text-faint">(optional, for the courier)</span></span><input className={INP} type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} /></label>
      <label className={`${label} sm:col-span-2`}>Street address<input className={INP} required maxLength={120} autoComplete="address-line1" value={f.line1} onChange={set('line1')} /></label>
      <label className={`${label} sm:col-span-2`}><span>Apartment, unit, RD <span className="text-faint">(optional)</span></span><input className={INP} maxLength={120} autoComplete="address-line2" value={f.line2} onChange={set('line2')} /></label>
      <label className={label}>Town or city<input className={INP} required maxLength={60} autoComplete="address-level2" value={f.city} onChange={set('city')} /></label>
      <label className={label}>Postcode<input className={INP} required inputMode="numeric" pattern="\d{4}" maxLength={4} autoComplete="postal-code" value={f.postcode} onChange={set('postcode')} /></label>
      <p className="text-[13px] text-muted sm:col-span-2">New Zealand delivery only. You pay on the next page with Stripe, card details never touch EQ365.</p>
      {err && <p role="alert" className="text-[13px] text-blood sm:col-span-2">{err}</p>}
      <button type="submit" className={`${css.btnFull} sm:col-span-2`} disabled={busy || !cart.length}>
        {busy ? 'Opening secure payment…' : `Pay ${money(view.total)}`} <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}

export default function CartPage() {
  const { cart, change } = useCart();
  const [products, setProducts] = useState(null);
  const [err, setErr] = useState('');
  const ids = cart.map((l) => l.id).join(',');

  useEffect(() => {
    if (!ids) { setProducts([]); return; }
    let live = true;
    shopPost('/cart', { ids: ids.split(',') }).then((d) => { if (live) setProducts(d); }).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [ids]);

  const view = useMemo(() => cartView(cart, products || []), [cart, products]);

  const n = view.lines.reduce((sum, l) => sum + l.qty, 0);
  const head = (
    <header className={css.pageHead}>
      <div className="grid gap-3">
        <p className={css.eyebrow}>Your selection</p>
        <h1 className={css.display}>Cart.</h1>
      </div>
      {products !== null && <span className={css.pageCount}>{n} {n === 1 ? 'item' : 'items'}</span>}
    </header>
  );
  if (err) return <div className="pt-6">{head}<p role="alert" className="text-[14px] text-blood">{err}</p></div>;
  if (products === null) {
    return <div className="pt-6">{head}<div className="grid gap-6 lg:grid-cols-[1fr_420px]" aria-hidden="true"><div className={`${css.panel} h-64 animate-pulse motion-reduce:animate-none`} /><div className={`${css.panel} h-96 animate-pulse motion-reduce:animate-none`} /></div></div>;
  }

  return (
    <div className="pt-6">
      {head}
      {view.gone.length > 0 && (
        <p role="status" className={`${css.panel} mb-4 text-[14px] text-muted`}>
          {view.gone.join(', ')} {view.gone.length === 1 ? 'is' : 'are'} no longer for sale and {view.gone.length === 1 ? 'was' : 'were'} left out.
        </p>
      )}
      {!view.lines.length ? (
        <section className={css.empty}>
          <p className={css.eyebrow}>Your cart is empty</p>
          <p className={css.emptyLine}>Everything for the horse, all year.</p>
          <p className={css.sub}>Gear and supplements go in the cart. Horses on EQX are bought by messaging the seller.</p>
          <div className={css.actions}>
            <Link href="/eq365/market" className={css.btn}>Shop gear <span aria-hidden="true">↗</span></Link>
            <Link href="/eq365/x" className={css.link}>Find a horse</Link>
          </div>
        </section>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_420px]">
          <section className={`${css.panel} py-0`}>
            <ul>{view.lines.map((l) => <Line key={l.product.id} line={l} onQty={change} />)}</ul>
            <dl className="border-t border-white/10 py-4 text-[14px]">
              <div className="flex justify-between py-1"><dt className="text-muted">Subtotal</dt><dd className="tabular-nums text-body">{money(view.subtotal)}</dd></div>
              <div className="flex justify-between py-1"><dt className="text-muted">NZ delivery</dt><dd className="tabular-nums text-body">{view.shipping ? money(view.shipping) : 'Free'}</dd></div>
              <div className="flex items-baseline justify-between pt-3"><dt className="text-[16px] font-bold text-white">Total</dt><dd className={css.total}>{money(view.total)}</dd></div>
            </dl>
          </section>
          <section className={css.panel}>
            <Checkout view={view} cart={cart} />
          </section>
        </div>
      )}
    </div>
  );
}
