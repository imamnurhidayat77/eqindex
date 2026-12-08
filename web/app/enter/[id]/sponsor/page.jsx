'use client';
// A show's sponsor page: who sponsors it and their deals for riders, classes
// still looking for a sponsor, and a form for a business to make an offer.
// The offer lands in the organiser console (Build > Sponsor enquiries).
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Dropdown from '../../../../components/Dropdown';
import { API } from '../../../../lib/api';
import { BTN, BTN_PRIMARY, CARD, H1, H2, INP } from '../../../../lib/tokens';
import { fmtDay, fmtRange } from '../../../../lib/dates';
import { money } from '../../../../lib/live.mjs';
import { TIER_LABEL, logoSrc } from '../../../../lib/sponsors.mjs';
import { postForm } from '../../../../lib/get-involved.mjs';

const LABEL = 'flex flex-col gap-1.5 text-[13px] text-muted';
const EMPTY = { business: '', name: '', email: '', phone: '', live_class_id: '', offer: '', message: '' };

export default function SponsorShow() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`${API}/entries/events/${id}/get-involved`, { cache: 'no-store', credentials: 'include' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
      .then(setData).catch((e) => setErr(e.message));
  }, [id]);
  const [form, setForm] = useState(EMPTY);
  const formRef = useRef(null);

  if (err) return <section className={CARD}><p className="text-[14px] text-muted">{err}. <Link className="underline" href="/enter">See all shows</Link></p></section>;
  if (!data) return <p className="text-[13px] text-muted">Loading…</p>;
  const { event, sponsors, classes } = data;

  function pickClass(c) {
    setForm((f) => ({ ...f, live_class_id: c.id, offer: f.offer || String(c.price_cents / 100) }));
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="pb-4">
      <Link href={`/enter/${id}`} className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← {event.name}</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>Sponsor {event.name}</h1>
      <p className="mb-6 max-w-2xl text-[14px] text-muted">
        {fmtRange(event.date_start, event.date_end)}{event.venue ? ` · ${event.venue}` : ''}. Put your business in front of riders, owners and spectators.
        Your logo goes on the entry page, the live results, the arena scoreboard and the official results.
      </p>
      {data.preview && <p role="status" className="mb-4 border border-ember/60 px-3 py-2 text-[13px] text-ember">Preview: this show is not published yet.</p>}

      {sponsors.length > 0 && (
        <section className={CARD} aria-labelledby="sponsors-h">
          <h2 id="sponsors-h" className={`${H2} mb-3`}>Sponsors and their deals</h2>
          <ul className="divide-y divide-rowline">
            {sponsors.map((s) => (
              <li key={s.name} className="flex flex-wrap items-start gap-4 py-4 first:pt-1">
                <span className="flex h-14 w-36 shrink-0 items-center justify-center bg-white p-2">
                  {logoSrc(s.logo_url)
                    ? <img src={logoSrc(s.logo_url)} alt="" className="h-full w-full object-contain" />
                    : <span className="px-1 text-center text-[12px] font-semibold text-black [overflow-wrap:anywhere]">{s.name}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{s.name}</span>
                  <span className="block text-[12px] text-faint">{TIER_LABEL[s.tier]}</span>
                  {s.deal_text && <span className="mt-2 block text-[14px] text-body [overflow-wrap:anywhere]"><span className="text-moss">Show deal: </span>{s.deal_text}</span>}
                  {(s.contact || s.link_url) && (
                    <span className="mt-1 block text-[13px] text-muted [overflow-wrap:anywhere]">
                      {s.contact}{s.contact && s.link_url ? ' · ' : ''}
                      {s.link_url && <a href={s.link_url} target="_blank" rel="noopener noreferrer sponsored" className="underline decoration-line underline-offset-4 hover:text-white">{s.link_url.replace(/^https?:\/\//, '')}</a>}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {classes.length > 0 && (
        <section className={CARD} aria-labelledby="classes-h">
          <h2 id="classes-h" className={`${H2} mb-1`}>Classes looking for a sponsor</h2>
          <p className="mb-3 text-[13px] text-muted">The class is shown as “presented by” your business everywhere it appears. The price is the organiser's asking price, you can offer more or less.</p>
          <ul className="divide-y divide-rowline">
            {classes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-white [overflow-wrap:anywhere]">{c.class_no ? <span className="mr-2 tabular-nums text-faint">{c.class_no}</span> : null}{c.name}</span>
                  <span className="block text-[12px] text-muted">{[fmtDay(c.class_date), c.ring, c.height_cm && `${c.height_cm}cm`].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="shrink-0 tabular-nums text-[14px] text-body">{money(c.price_cents)}</span>
                <button type="button" className={`${BTN} shrink-0`} onClick={() => pickClass(c)}>Make an offer</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div ref={formRef} className="scroll-mt-24">
        <EnquiryForm showId={id} classes={classes} form={form} setForm={setForm} />
      </div>
    </div>
  );
}

function EnquiryForm({ showId, classes, form, setForm }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function send(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await postForm(`${API}/entries/events/${showId}/sponsor-enquiry`, { ...form, live_class_id: form.live_class_id || null });
      setSent(true); setForm(EMPTY);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }

  if (sent) {
    return (
      <section className={CARD} role="status">
        <h2 className={`${H2} mb-1`}>Thanks, your offer is with the organiser</h2>
        <p className="text-[14px] text-muted">They will contact you to agree the details.</p>
        <button type="button" className={`${BTN} mt-4`} onClick={() => setSent(false)}>Send another</button>
      </section>
    );
  }
  return (
    <section className={CARD} aria-labelledby="offer-h">
      <h2 id="offer-h" className={`${H2} mb-1`}>Become a sponsor</h2>
      <p className="mb-4 text-[13px] text-muted">Tell the organiser what you would like to sponsor. Nothing is charged here.</p>
      <form onSubmit={send} className="grid gap-4 md:grid-cols-2">
        <label className={LABEL}>Business name
          <input className={INP} required maxLength={120} value={form.business} onChange={set('business')} autoComplete="organization" /></label>
        <label className={LABEL}>Your name
          <input className={INP} required maxLength={120} value={form.name} onChange={set('name')} autoComplete="name" /></label>
        <label className={LABEL}>Email
          <input className={INP} type="email" required maxLength={200} value={form.email} onChange={set('email')} autoComplete="email" /></label>
        <label className={LABEL}><span>Phone <span className="text-faint">(optional)</span></span>
          <input className={INP} type="tel" maxLength={40} value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
        <div className={LABEL}>
          <span id="sponsor-what">What to sponsor</span>
          <Dropdown block ariaLabel="What to sponsor" value={form.live_class_id}
            options={[{ value: '', label: 'The whole show' }, ...classes.map((c) => ({ value: c.id, label: `${c.name} (${money(c.price_cents)})` }))]}
            onSelect={(o) => setForm((f) => ({ ...f, live_class_id: o.value }))} />
        </div>
        <label className={LABEL}><span>Your offer (NZ$) <span className="text-faint">(optional)</span></span>
          <input className={INP} inputMode="decimal" maxLength={12} value={form.offer} onChange={set('offer')} placeholder="250" /></label>
        <label className={`${LABEL} md:col-span-2`}><span>Message <span className="text-faint">(optional)</span></span>
          <textarea className={INP} rows={4} maxLength={1000} value={form.message} onChange={set('message')}
            placeholder="A deal you would like to offer riders, products for prizes, a stand at the show…" /></label>
        <div className="md:col-span-2">
          {err && <p role="alert" className="mb-3 text-[13px] text-blood">{err}</p>}
          <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Sending…' : 'Send offer'}</button>
        </div>
      </form>
    </section>
  );
}
