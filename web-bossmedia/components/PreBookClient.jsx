'use client';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import DateField from './DateField';
import StepProgress from './StepProgress';
import { API } from '../lib/api';
import { addToCart } from '../lib/cart';
import { checkoutBase, fmtDateRange, nzd, stripeCheckoutUrl } from '../lib/figma-data';
import { Icon, SiteFooter, SiteHeader } from './figma';
import { useToast } from './Toaster';
import accent from './PayAccent.module.css';
import css from './PreBook.module.css';
import { useAuthed } from '../lib/use-authed';
import { safeError } from '../lib/errors';

// reel_products.coverage is 'ring' | 'full' (migration 060).
const STEPS = ['01 Event', '02 Coverage & details', '03 Review'];
// Mirrors the server caps in api prepareReelOrder, which truncate silently.
const MAX_LEN = { name: 120, className: 160, backNumber: 40, phone: 40, musicTitle: 160 };
const COVERAGE_LABEL = { ring: 'In the ring', full: 'Warm-up, ring and behind the scenes' };
const coverageText = (p) => [COVERAGE_LABEL[p.coverage], p.includes_raw ? 'Raw footage included' : null].filter(Boolean).join(' · ');

const MUSIC = [
  ['choose_for_me', 'Choose for me', 'Our editor selects a licensed track that fits.'],
  ['title', 'I have a track in mind', 'Share your preferred track in the notes.'],
  ['none', 'No music', 'Delivered silent for your own soundtrack.'],
];

export default function PreBookClient({ events, products }) {
  const toast = useToast();
  const { user } = useAuthed();
  const router = useRouter();
  // The chosen event lives in the URL (?event=) so the browser back button
  // returns to the event list and a link can open the form preselected.
  const search = useSearchParams();
  const eventId = search.get('event');
  // EQEvents sends riders here from a paid entry with the pair and classes
  // filled in (?rider=&horse=&class=&date=). Still editable.
  const prefill = (key, max) => String(search.get(key) || '').slice(0, max);
  const prefillDate = /^\d{4}-\d{2}-\d{2}$/.test(search.get('date') || '') ? search.get('date') : '';
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [music, setMusic] = useState('choose_for_me');
  const [added, setAdded] = useState(false);
  const [buying, setBuying] = useState(false);
  const [buyErr, setBuyErr] = useState('');
  const [showcase, setShowcase] = useState(false);
  const formRef = useRef(null);

  // Pre-book is for the future: only upcoming events, soonest first.
  const upcoming = useMemo(() => {
    const t = Date.now();
    return events
      .filter((e) => { const en = e.date_end || e.date_start; return en && new Date(en).getTime() >= t; })
      .sort((a, b) => String(a.date_start || '').localeCompare(String(b.date_start || '')));
  }, [events]);
  const fromCents = products.length ? Math.min(...products.map((p) => p.price_cents)) : 0;

  function pickEvent(id) {
    setAdded(false); setBuyErr('');
    router.push(id ? `/pre-book?event=${encodeURIComponent(id)}` : '/pre-book');
  }

  const event = upcoming.find((e) => String(e.id) === String(eventId)) || null;
  const product = products.find((p) => String(p.id) === String(productId)) || products[0];
  const musicLabel = MUSIC.find(([v]) => v === music)?.[1] || '';

  const summary = useMemo(() => {
    if (!product) return null;
    if (!event) return null;
    const d = event.date_start ? new Date(event.date_start) : null;
    return {
      eventName: event.name,
      eventMeta: `${d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }) : ''} · ${event.venue || ''}`.trim(),
      coverage: product.name,
      delivery: coverageText(product) || product.description || '',
      total: nzd(product.price_cents),
    };
  }, [event, product]);

  function collect(form) {
    const fd = new FormData(form);
    const notes = String(fd.get('notes') || '');
    return {
      product_id: product?.id,
      event_id: event.id,
      horse_name: String(fd.get('horse') || ''),
      class_name: String(fd.get('className') || ''),
      back_number: String(fd.get('backNumber') || ''),
      shooting_date: String(fd.get('date') || ''),
      phone: String(fd.get('phone') || ''),
      // Signed in: receipt goes to the account email. Guests must give one.
      email: user ? undefined : String(fd.get('email') || '').trim() || undefined,
      music_mode: music,
      music_title: music === 'title' ? String(fd.get('musicTitle') || '') : undefined,
      notes: notes || undefined,
      showcase,
    };
  }

  function onSubmit(e) {
    e.preventDefault();
    const form = formRef.current;
    if (!form || !form.reportValidity()) return;
    const payload = collect(form);
    payload.rider_name = String(new FormData(form).get('rider') || '');
    addToCart({
      key: `reel:${product.id}:${event.id}:${Date.now().toString(36)}`,
      kind: 'reel',
      image: null,
      type: 'Pre-book coverage',
      name: product.name,
      detail: `${event.name} · ${payload.rider_name || ''} ${payload.horse_name ? `/ ${payload.horse_name}` : ''}`.trim(),
      priceCents: product.price_cents,
      reelPayload: payload,
    });
    setAdded(true);
    toast('Coverage added to cart', { action: { label: 'View cart', href: '/cart' } });
  }

  // Skip the cart: create the reel order and go straight to Stripe.
  async function buyNow() {
    if (buying) return;
    const form = formRef.current;
    if (!form || !form.reportValidity()) return;
    setBuying(true); setBuyErr('');
    try {
      const payload = collect(form);
      payload.rider_name = String(new FormData(form).get('rider') || '');
      const res = await fetch(`${API}/api/reel-orders`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checkoutBase(), ...payload }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Order failed — try again.');
      window.location.assign(stripeCheckoutUrl(j.data));
    } catch (e) { setBuyErr(e.message); setBuying(false); }
  }

  if (!products.length) {
    return (
      <div className="booking-page">
        <SiteHeader />
        <main className="booking-shell section-gutter">
          <p className="eyebrow">Pre-book</p>
          <h1 style={{ fontSize: 44 }}>Coverage isn’t open yet.</h1>
          <p className="empty-note">Reel products are unavailable right now — check back soon.</p>
          <p style={{ marginTop: 18, display: 'flex', gap: 18, justifyContent: 'center' }}>
            <Link href="/events" style={{ paddingBottom: 5, borderBottom: '1px solid #666', fontSize: 13, color: '#fff' }}>Browse galleries</Link>
            <Link href="/contact" style={{ paddingBottom: 5, borderBottom: '1px solid #666', fontSize: 13, color: '#fff' }}>Contact us</Link>
          </p>
        </main>
        <SiteFooter />
      </div>
    );
  }

  const heading = (
    <div className="booking-heading">
      <div>
        <p className="eyebrow">Dedicated event coverage</p>
        <h1>Pre-book your ride.</h1>
      </div>
      <p>Tell us where and when you’re riding. We’ll be there to capture the moments that matter.</p>
    </div>
  );

  if (!event) {
    return (
      <div className="booking-page">
        <SiteHeader />
        <main className="booking-shell section-gutter">
          {heading}
          <section className={css.picker} aria-labelledby="prebook-events">
            <div className={css.pickerHead}>
              <h2 id="prebook-events">Choose your event</h2>
              <p>Only events opened by Boss Media can be booked.</p>
            </div>
            {upcoming.length ? (
              <ul className={css.grid}>
                {upcoming.map((e) => (
                  <li key={e.id}>
                    <button type="button" className={css.card} onClick={() => pickEvent(e.id)}>
                      <span className={css.date}>{fmtDateRange(e)}</span>
                      <strong className={css.name}>{e.name}</strong>
                      <span className={css.place}>{[e.venue, e.region].filter(Boolean).join(', ') || 'New Zealand'}</span>
                      <span className={css.foot}>
                        <span>From {nzd(fromCents)}</span>
                        <span className={css.cta}>Book coverage <Icon name="arrow" size={15} /></span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className={css.empty}>
                <p>No events are open for pre-book right now.</p>
                <Link href="/contact">Ask us about your event</Link>
              </div>
            )}
          </section>
        </main>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="booking-page">
      <SiteHeader />
      <main className="booking-shell section-gutter">
        <button type="button" className={css.back} onClick={() => pickEvent(null)}>
          <Icon name="arrow" size={15} /> All events
        </button>
        {heading}
        <StepProgress label="Booking progress" steps={STEPS} current={added ? 2 : 1} />
        <div className="booking-layout">
          <form className="booking-form" ref={formRef} onSubmit={onSubmit}>
            <section>
              <div className="booking-section-title">
                <span>01</span>
                <div><h2>Event &amp; coverage</h2><p>Choose the coverage you need.</p></div>
              </div>
              <div className={css.chosen}>
                <div>
                  <span>Event</span>
                  <strong>{event.name}</strong>
                  <small>{[fmtDateRange(event), event.venue].filter(Boolean).join(' · ')}</small>
                </div>
                <button type="button" onClick={() => pickEvent(null)}>Change event</button>
              </div>
              <div className="coverage-options">
                {products.map((p) => (
                  <button type="button" key={p.id}
                    className={String(productId) === String(p.id) ? 'active' : ''}
                    onClick={() => { setProductId(p.id); setAdded(false); }}>
                    <span className="coverage-check" />
                    <strong>{p.name}</strong>
                    <p>{p.description || ''}</p>
                    <small>{coverageText(p)}</small>
                    <b>{nzd(p.price_cents)}</b>
                  </button>
                ))}
              </div>
            </section>
            <section>
              <div className="booking-section-title">
                <span>02</span>
                <div><h2>Rider details</h2><p>Help our photographer find you on the day.</p></div>
              </div>
              <div className="booking-fields">
                <label className="booking-field"><span>Rider name</span><input name="rider" required defaultValue={prefill('rider', MAX_LEN.name)} maxLength={MAX_LEN.name} autoComplete="name" autoCapitalize="words" placeholder="e.g. Amelia Green" /></label>
                <label className="booking-field"><span>Horse</span><input name="horse" required defaultValue={prefill('horse', MAX_LEN.name)} maxLength={MAX_LEN.name} autoComplete="off" autoCapitalize="words" placeholder="e.g. Apollo" /></label>
                <label className="booking-field"><span>Class</span><input name="className" defaultValue={prefill('class', MAX_LEN.className)} maxLength={MAX_LEN.className} placeholder="e.g. 1.30m Grand Prix" /></label>
                <label className="booking-field"><span>Back number</span><input name="backNumber" maxLength={MAX_LEN.backNumber} inputMode="numeric" autoComplete="off" placeholder="e.g. 214" /></label>
                <label className="booking-field"><span>Competition date</span><DateField name="date" key={event.id} defaultValue={prefillDate || (event.date_start || '').slice(0, 10)} /></label>
                <label className="booking-field"><span>Phone</span><input name="phone" required type="tel" maxLength={MAX_LEN.phone} autoComplete="tel" placeholder="+64" /></label>
                {!user && <label className="booking-field"><span>Email for receipt</span><input name="email" required type="email" autoComplete="email" placeholder="you@example.nz" /></label>}
              </div>
            </section>
            <section>
              <div className="booking-section-title">
                <span>03</span>
                <div><h2>Creative preferences</h2><p>Optional details for reel coverage.</p></div>
              </div>
              <fieldset className="music-options">
                <legend>Music direction</legend>
                {MUSIC.map(([value, label, hint]) => (
                  <label key={value}>
                    <input type="radio" name="music" checked={music === value} onChange={() => setMusic(value)} />
                    <span><strong>{label}</strong><small>{hint}</small></span>
                  </label>
                ))}
              </fieldset>
              {music === 'title' && (
                <label className="booking-field full" style={{ marginBottom: 22 }}>
                  <span>Track title</span>
                  <input name="musicTitle" maxLength={MAX_LEN.musicTitle} placeholder="Artist — Title" />
                </label>
              )}
              <label className="booking-field full booking-notes">
                <span>Notes for our team</span>
                <textarea name="notes" placeholder="Tell us about your schedule, arena, or any important moments." />
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 11, marginTop: 20, cursor: 'pointer' }}>
                <input type="checkbox" checked={showcase} onChange={(e) => { setShowcase(e.target.checked); setAdded(false); }} style={{ accentColor: '#fff', marginTop: 3 }} />
                <span><strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Feature my reel in public galleries</strong>
                <small style={{ display: 'block', color: '#777', fontSize: 12 }}>Optional. Unticked = only you can watch it, forever private.</small></span>
              </label>
            </section>
          </form>
          <aside className="booking-summary">
            <p className="eyebrow">Booking summary</p>
            {summary && (
              <>
                <div className="summary-event">
                  <span>Event</span>
                  <strong>{summary.eventName}</strong>
                  <small>{summary.eventMeta}</small>
                </div>
                <div className="summary-service">
                  <span>Coverage</span>
                  <strong>{summary.coverage}</strong>
                  <small>{summary.delivery}</small>
                  {musicLabel && <small>Music: {musicLabel}</small>}
                  <small>{showcase ? 'Public galleries: allowed' : 'Private gallery only'}</small>
                </div>
                <div className="summary-total"><span>Total</span><strong>{summary.total}</strong></div>
              </>
            )}
            <button disabled={buying} onClick={buyNow} className={accent.pay}>
              {buying ? 'Opening secure checkout…' : <>Buy now{summary ? ` · ${summary.total}` : ''}</>}
              <Icon name="arrow" size={18} />
            </button>
            <button type="button" className="summary-ghost-btn" disabled={buying} onClick={() => {
              formRef.current?.requestSubmit();
            }}>
              {added ? 'Booking added ✓' : 'Add booking to cart'}
              <Icon name="cart" size={15} />
            </button>
            {buyErr && <p role="alert" style={{ marginTop: 10, color: '#ff9d9d', fontSize: 12 }}>{buyErr === 'login required' ? <Link href="/login?next=/pre-book" style={{ color: '#fff', borderBottom: '1px solid #555' }}>Sign in to book</Link> : safeError(buyErr)}</p>}
            <p className="summary-note">Full payment secures your coverage. We’ll confirm timing by email before the event.</p>
            {added && (
              <Link href="/cart" className="summary-cart-link">Continue to cart <Icon name="arrow" size={15} /></Link>
            )}
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
