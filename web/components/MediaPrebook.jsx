'use client';
// Entry order page: book EQMedia photo/video coverage for the horse(s) of a
// paid entry. Own checkout (EQMedia is paid, not the organiser), prefilled
// from the entry, back to this page after paying. See lib/media-prebook.mjs.
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { BTN_PRIMARY, CARD, H2 } from '../lib/tokens';
import { money } from '../lib/live.mjs';
import { MEDIA_NAME } from '../lib/bossmedia';
import { bookedFor, prebookBody, prebookHorses } from '../lib/media-prebook.mjs';

const STATUS = { pending: 'Booked', in_production: 'Being edited', ready: 'Ready', delivered: 'Delivered' };

export default function MediaPrebook({ o, token, justBooked }) {
  const [products, setProducts] = useState(null);
  const horses = prebookHorses(o);
  const [horseName, setHorseName] = useState(horses[0]?.horse_name || '');
  const [productId, setProductId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!o.media?.prebook_open) { setProducts([]); return; } // closed: bookings only
    fetch(`${API}/api/reel-products?event_id=${encodeURIComponent(o.event_id)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list = (j.data || []).filter((p) => p.price_cents > 0);
        setProducts(list);
        setProductId((id) => id || list[0]?.id || '');
      })
      .catch(() => setProducts([]));
  }, [o.event_id, o.media?.prebook_open]);

  const bookings = o.media?.bookings || [];
  if (!products || (!products.length && !bookings.length)) return null;
  const horse = horses.find((h) => h.horse_name === horseName) || horses[0];
  const product = products.find((p) => p.id === productId);
  const already = bookedFor(bookings, horse.horse_name);

  async function book() {
    setBusy(true); setErr('');
    try {
      const r = await fetch(`${API}/api/reel-orders`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(prebookBody({ o, horse, product, token, origin: window.location.origin })),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ? `${j.error.charAt(0).toUpperCase()}${j.error.slice(1)}` : 'That did not work, try again');
      if (j.data?.checkout_url) { window.location.assign(j.data.checkout_url); return; }
      window.location.reload(); // already paid earlier: the page shows it as booked
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <section className={CARD} aria-labelledby="media-title">
      <h2 id="media-title" className={H2}>{MEDIA_NAME} photos and video</h2>
      <p className="text-[14px] text-muted">Have your rounds filmed at this show. {MEDIA_NAME} sends the finished reel to the email on this entry.</p>
      {bookings.length > 0 && (
        <ul className="mt-3 divide-y divide-rowline rounded-lg border border-moss/40 bg-greenbg px-3">
          {bookings.map((b, i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-2 text-[14px]">
              <span className="min-w-0 [overflow-wrap:anywhere]">{b.product_name} <span className="text-muted">for</span> {b.horse_name}</span>
              <span className="shrink-0 whitespace-nowrap text-[13px] font-medium text-moss">{STATUS[b.status] || 'Booked'}</span>
            </li>
          ))}
        </ul>
      )}
      {justBooked && !bookings.length && (
        <p role="status" className="mt-3 text-[13px] text-muted">Confirming your {MEDIA_NAME} booking. It shows here within a minute, and {MEDIA_NAME} emails you a receipt.</p>
      )}
      {products.length > 0 && (
        <>
          {horses.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Horse">
              {horses.map((h) => (
                <label key={h.horse_name} className={`flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-[14px] [overflow-wrap:anywhere] ${h.horse_name === horse.horse_name ? 'border-white' : 'border-line'}`}>
                  <input type="radio" name="media-horse" className="accent-white" checked={h.horse_name === horse.horse_name} onChange={() => setHorseName(h.horse_name)} />
                  {h.horse_name}
                </label>
              ))}
            </div>
          )}
          <div className="mt-4 grid gap-2" role="radiogroup" aria-label={`${MEDIA_NAME} package`}>
            {products.map((p) => (
              <label key={p.id} className={`flex cursor-pointer items-start gap-3 rounded border p-3 text-[14px] ${p.id === productId ? 'border-white' : 'border-line'}`}>
                <input type="radio" name="media-product" className="mt-1 shrink-0 accent-white" checked={p.id === productId} onChange={() => setProductId(p.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3"><b className="text-body [overflow-wrap:anywhere]">{p.name}</b><span className="shrink-0 tabular-nums">{money(p.price_cents)}</span></span>
                  {p.description && <span className="block text-muted [overflow-wrap:anywhere]">{p.description}</span>}
                </span>
              </label>
            ))}
          </div>
          {err && <p role="alert" className="mt-3 text-[14px] text-blood">{err}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" className={`${BTN_PRIMARY} h-11 px-5`} onClick={book} disabled={busy || !product}>
              {busy ? 'Opening checkout…' : `Book for ${horse.horse_name.length > 24 ? 'this horse' : horse.horse_name}${product ? ` · ${money(product.price_cents)}` : ''}`}
            </button>
            <span className="text-[13px] text-muted">
              {already.length ? `${horse.horse_name} already has a booking. This adds another.` : `Paid to ${MEDIA_NAME} on its own, separate from your entry.`}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
