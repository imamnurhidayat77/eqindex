'use client';
// Buyer's EQ365 order page. Opened from the Stripe return (?paid=1) or the
// order email. On a paid return it asks the API to confirm with Stripe, so the
// page is right even when the webhook is late, and the cart is emptied.
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { money } from '../../lib/eq365.mjs';
import { BTN, badge, BADGE } from '../../lib/tokens';
import { shopGet, shopPost } from './shopApi';
import { useCart } from './useCart';
import { ReviewLine } from './Reviews';

const STATUS = {
  pending: ['Waiting for payment', BADGE.gray, 'This order is not paid yet. If you closed the payment page, go back to your cart to try again.'],
  paid: ['Paid', BADGE.green, 'Thanks, we have your payment. We will email you when it ships.'],
  shipped: ['Shipped', BADGE.gold, 'Your order is on its way.'],
  cancelled: ['Cancelled', BADGE.red, 'This order was cancelled. Email us if that is a surprise.'],
};

export default function OrderPage({ orderRef }) {
  const q = useSearchParams();
  const t = q.get('t') || '';
  const paidReturn = q.get('paid') === '1';
  const { clear } = useCart();
  const [o, setO] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    const load = paidReturn
      ? shopPost(`/orders/${encodeURIComponent(orderRef)}/confirm`, { t })
      : shopGet(`/orders/${encodeURIComponent(orderRef)}?t=${encodeURIComponent(t)}`).then((j) => j.data);
    load.then((d) => {
      if (!live) return;
      setO(d);
      if (paidReturn && d.status !== 'pending') clear();
    }).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [orderRef, t, paidReturn, clear]);

  if (err) {
    return (
      <section className="rounded-2xl border border-line bg-card p-8 text-center">
        <p className="text-[16px] font-semibold text-white">{err}</p>
        <p className="mt-1 text-[14px] text-muted">Use the link in your order email to open this page.</p>
        <Link href="/eq365" className={`${BTN} mt-4 inline-flex no-underline`}>Back to the shop</Link>
      </section>
    );
  }
  if (!o) return <div className="h-96 animate-pulse rounded-2xl bg-card motion-reduce:animate-none" aria-label="Loading your order" />;

  const [label, color, line] = STATUS[o.status] || STATUS.pending;
  const a = o.address || {};
  const reviewable = (o.status === 'paid' || o.status === 'shipped') && !!o.reviews;
  return (
    <article className="mx-auto max-w-[760px]">
      <p className="mb-2 text-[13px] text-muted">Order {o.ref}</p>
      <h1 className="mb-3 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.04em] text-white md:text-[40px]">
        {o.status === 'pending' ? 'Almost there.' : `Thanks, ${o.buyer_name.split(' ')[0]}.`}
      </h1>
      <p className="mb-6 flex flex-wrap items-center gap-2 text-[15px] text-body"><span className={badge(color)}>{label}</span>{line}</p>
      {o.tracking && <p className="mb-6 rounded-xl border border-line bg-ink px-4 py-3 text-[14px] text-body">Tracking: <span className="font-semibold text-white [overflow-wrap:anywhere]">{o.tracking}</span></p>}
      <section className="mb-6 rounded-2xl border border-line bg-card px-5">
        <ul>
          {o.lines.map((l) => (
            <li key={l.product_id} className="flex flex-col gap-2 border-b border-line py-3 text-[14px]">
              <span className="flex justify-between gap-4">
                <span className="text-body [overflow-wrap:anywhere]">{l.qty} × {l.title}</span>
                <span className="shrink-0 tabular-nums text-white">{money(l.unit_cents * l.qty)}</span>
              </span>
              {reviewable && <ReviewLine orderRef={o.ref} token={t} line={l} state={o.reviews?.[l.product_id]} onDone={(reviews) => setO({ ...o, reviews })} />}
            </li>
          ))}
        </ul>
        <dl className="py-3 text-[14px]">
          <div className="flex justify-between py-1"><dt className="text-muted">Subtotal</dt><dd className="tabular-nums">{money(o.subtotal_cents)}</dd></div>
          <div className="flex justify-between py-1"><dt className="text-muted">NZ delivery</dt><dd className="tabular-nums">{o.shipping_cents ? money(o.shipping_cents) : 'Free'}</dd></div>
          <div className="flex justify-between pt-2 text-[16px] font-semibold text-white"><dt>Total</dt><dd className="tabular-nums">{money(o.total_cents)}</dd></div>
        </dl>
      </section>
      <section className="rounded-2xl border border-line bg-card p-5 text-[14px]">
        <h2 className="mb-2 text-[13px] text-muted">Delivering to</h2>
        <p className="text-body [overflow-wrap:anywhere]">{o.buyer_name}<br />{a.line1}{a.line2 ? <><br />{a.line2}</> : null}<br />{a.city} {a.postcode}</p>
        <p className="mt-2 text-muted [overflow-wrap:anywhere]">{o.buyer_email}{o.buyer_phone ? ` · ${o.buyer_phone}` : ''}</p>
      </section>
      <div className="mt-6 flex flex-wrap gap-3">
        {o.status === 'pending' && <Link href="/eq365/cart" className={`${BTN} no-underline`}>Back to cart</Link>}
        <Link href="/eq365" className={`${BTN} no-underline`}>Keep shopping</Link>
      </div>
    </article>
  );
}
