'use client';
// EQ365 reviews: the star input on the buyer's order page, the review form
// per order line, and the approved reviews on a product page.
import { useState } from 'react';
import { BTN_PRIMARY, INP } from '../../lib/tokens';
import { shopPost } from './shopApi';

const STAR = 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z';

export function Stars({ value, size = 'h-4 w-4' }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} viewBox="0 0 24 24" className={`${size} ${n <= Math.round(value) ? 'fill-gold text-gold' : 'fill-transparent text-faint'}`} stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d={STAR} /></svg>
      ))}
    </span>
  );
}

function StarInput({ value, onChange }) {
  return (
    <span role="radiogroup" aria-label="Rating" className="inline-flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} onClick={() => onChange(n)}
          className="inline-flex h-9 w-9 items-center justify-center text-faint transition-colors duration-150 hover:text-gold focus-visible:text-gold">
          <svg viewBox="0 0 24 24" className={`h-6 w-6 ${n <= value ? 'fill-gold text-gold' : 'fill-transparent'}`} stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d={STAR} /></svg>
        </button>
      ))}
    </span>
  );
}

const REVIEW_STATE = { pending: 'Thanks for your review. It shows on the item once we have checked it.', approved: 'Your review is live on the item.', rejected: 'Thanks for your review.' };

// One order line: a short form, or where its review stands.
export function ReviewLine({ orderRef, token, line, state, onDone }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (state) return <p className="text-[13px] text-muted">{REVIEW_STATE[state]}</p>;
  if (!open) return <button type="button" className="self-start text-[13px] font-semibold text-body underline decoration-line underline-offset-4 hover:text-white" onClick={() => setOpen(true)}>Review this item</button>;
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!rating) { setErr('Pick a rating from 1 to 5 stars'); return; }
    setBusy(true); setErr('');
    try { onDone(await shopPost(`/orders/${encodeURIComponent(orderRef)}/reviews`, { t: token, product_id: line.product_id, rating, body })); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border border-line bg-ink p-4">
      <StarInput value={rating} onChange={setRating} />
      <label className="flex flex-col gap-1.5 text-[13px] text-muted">Your review
        <textarea className={INP} rows={3} required maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="How does it fit, work or last?" />
      </label>
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
      <p className="text-[12px] text-faint">Shown with your first name after we check it.</p>
      <button type="submit" className={`${BTN_PRIMARY} h-10 self-start px-5 text-[14px]`} disabled={busy}>{busy ? 'Sending…' : 'Post review'}</button>
    </form>
  );
}

// Approved reviews on a product page; nothing at all when there are none.
export function ProductReviews({ reviews }) {
  if (!reviews?.length) return null;
  const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
  return (
    <section aria-labelledby="reviews" className="mt-10 max-w-[75ch]">
      <h2 id="reviews" className="mb-1 font-display text-[20px] font-semibold tracking-tight text-white">Reviews</h2>
      <p className="mb-4 flex items-center gap-2 text-[14px] text-muted"><Stars value={avg} /> {avg.toFixed(1)} from {reviews.length} {reviews.length === 1 ? 'buyer' : 'buyers'}</p>
      <ul className="flex flex-col gap-3">
        {reviews.map((r) => (
          <li key={r.id} className="border border-line bg-card p-4">
            <p className="flex flex-wrap items-center gap-2"><Stars value={r.rating} /><span className="text-[13px] font-semibold text-white">{r.author}</span><span className="text-[12px] text-faint">Verified buyer</span></p>
            <p className="mt-2 whitespace-pre-line text-[14px] text-body [overflow-wrap:anywhere]">{r.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
