'use client';
// One rider's sponsor profile: pitch, results card, socials and the contact
// form. The message goes through EQ by email (API POST .../contact): the
// rider's address is never shown, an under-18 rider's goes to their parent.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '../../../../components/auth';
import PerformanceCard from '../../../../components/market/PerformanceCard';
import { BTN_PRIMARY, CARD, H1, INP, LINK } from '../../../../lib/tokens';
import { eqxCall } from '../../../../lib/eqx-api';
import { hrefFor } from '../../../../lib/products';
import { LEVEL_LABEL, NETWORK_LABEL, OFFER_LABEL, SEEKING_LABEL, followers } from '../../../../lib/sponsor-exchange.mjs';

const MESSAGE_MAX = 1000;

function ContactForm({ p }) {
  const { user, loading } = useAuth();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState('');
  if (loading) return <div className="h-32 animate-pulse rounded-lg bg-card2 motion-reduce:animate-none" aria-hidden="true" />;
  if (!user) {
    return <p className="text-sm text-muted"><Link href={`/login?next=${encodeURIComponent(`/market/riders/${p.id}`)}`} className={LINK}>Log in</Link> to message {p.rider_name}.</p>;
  }
  if (sent) {
    return (
      <p role="status" className="rounded-lg border border-moss/40 bg-greenbg px-4 py-3 text-sm text-moss">
        Sent. {p.is_junior ? `${p.rider_name}'s parent or guardian` : p.rider_name} gets it by email and replies straight to you. Reference {sent}.
      </p>
    );
  }
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    if (message.trim().length < 10) { setErr('Write a short message (at least 10 characters)'); return; }
    setBusy(true); setErr('');
    try { setSent((await eqxCall(`/api/sponsor-exchange/riders/${p.id}/contact`, { method: 'POST', body: { message } })).ref); }
    catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  return (
    <form onSubmit={send} noValidate className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-[12px] text-muted">Your message
        <textarea className={INP} rows={5} maxLength={MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder={`Who you are, what you offer and what you would like from ${p.rider_name}.`} />
      </label>
      {p.is_junior && <p className="text-[12px] text-muted">{p.rider_name} is under 18: your message goes to their parent or guardian, with the rider copied.</p>}
      {err && (
        <p role="alert" className="text-[13px] text-blood">{err}{/brief first/i.test(err) && <> <Link href="/market/briefs/new" className={LINK}>Post a brief</Link></>}</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
        <span className="text-[12px] text-faint">Replies come to your login email. Brands can message 20 riders a day.</span>
      </div>
    </form>
  );
}

export default function MarketRider() {
  const { id } = useParams();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    eqxCall(`/api/sponsor-exchange/riders/${id}`).then(setP).catch((e) => setErr(e.message));
  }, [id]);

  if (err) {
    return (
      <section className={`${CARD} text-center`}>
        <p className="text-[15px] font-semibold text-white">{err}</p>
        <Link href="/market/riders" className={`${LINK} mt-2 inline-block text-sm`}>See riders open to sponsors</Link>
      </section>
    );
  }
  if (!p) return <div className="h-96 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" aria-hidden="true" />;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0">
        {p.status !== 'live' && (
          <p role="status" className="mb-4 rounded-lg border border-line bg-card2 px-4 py-3 text-sm text-muted">
            {p.status === 'pending' ? 'Only you can see this: our team checks new profiles, usually within a day.' : 'Only you can see this: your profile is switched off.'}
          </p>
        )}
        <h1 className={`${H1} [overflow-wrap:anywhere]`}>{p.rider_name}</h1>
        <p className="mb-5 text-sm text-muted">
          {[LEVEL_LABEL[p.target_level], p.region, p.is_junior ? 'Under 18' : null].filter(Boolean).join(' · ')}
          {' · '}<Link href={hrefFor(`/riders/${p.rider_slug || p.rider_id}`)} className={LINK}>Full EQIndex results</Link>
        </p>
        <section className={CARD}>
          <h2 className="mb-3 text-[15px] font-semibold text-white">Results card</h2>
          <PerformanceCard card={p.card} />
        </section>
        <section className={CARD}>
          <h2 className="mb-2 text-[15px] font-semibold text-white">About</h2>
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-body [overflow-wrap:anywhere]">{p.pitch}</p>
          <dl className="mt-4 grid gap-3 border-t border-rowline pt-4 sm:grid-cols-2">
            <div>
              <dt className="text-[12px] text-muted">Offers sponsors</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">{p.offers.length ? p.offers.map((o) => <span key={o} className="rounded-md border border-line px-2 py-0.5 text-[12px] text-body">{OFFER_LABEL[o]}</span>) : <span className="text-[13px] text-faint">Open to ideas</span>}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted">Looking for</dt>
              <dd className="mt-1 text-[14px] text-body">{SEEKING_LABEL[p.seeking]}</dd>
            </div>
          </dl>
          {p.socials.length > 0 && (
            <div className="mt-4 border-t border-rowline pt-4">
              <h3 className="text-[12px] text-muted">Social media <span className="text-faint">(follower counts are self-reported)</span></h3>
              <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
                {p.socials.map((s) => (
                  <li key={s.network}>
                    <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className={LINK}>{NETWORK_LABEL[s.network]}</a>
                    {s.followers !== null && <span className="ml-1.5 tabular-nums text-faint">{followers(s.followers)} {s.followers === 1 ? 'follower' : 'followers'}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
      <aside className="min-w-0">
        <section className={`${CARD} lg:sticky lg:top-20`}>
          <h2 className="mb-1 text-[15px] font-semibold text-white">Message {p.rider_name}</h2>
          <p className="mb-3 text-[13px] text-muted">For brands with an approved ambassador brief. EQ passes your message on by email and never handles payment or contracts.</p>
          <ContactForm p={p} />
        </section>
      </aside>
    </div>
  );
}
