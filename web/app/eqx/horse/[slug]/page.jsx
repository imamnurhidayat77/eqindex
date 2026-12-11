'use client';
// One EQX listing (Imam 2026-12-11): photos, the horse, its EQIndex record
// (or a clear "not on EQIndex yet"), video, and the message form. The owner's
// email stays hidden: messages go through EQX (POST .../enquiries).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { API } from '../../../../lib/api';
import { useAuth } from '../../../../components/auth';
import { AgentBadge, EqxIcon } from '../../../../components/EqxTag';
import EqxContact from '../../../../components/EqxContact';
import { BTN, CARD } from '../../../../lib/tokens';
import { EQX_STATUS, eqxPrice, eqxShares } from '../../../../lib/eqx.mjs';
import { videoEmbed } from '../../../../lib/eq365.mjs';
import { hrefFor } from '../../../../lib/products';

const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(Number(v))}%`);

function Gallery({ images, name }) {
  const [i, setI] = useState(0);
  if (!images.length) {
    return (
      <div className="flex aspect-[16/7] items-center justify-center rounded-xl border border-dashed lg:aspect-[4/3] border-line bg-card text-sm text-faint">
        No photos yet
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <img src={images[i]} alt={`${name}, photo ${i + 1} of ${images.length}`} className="aspect-[4/3] w-full rounded-xl border border-line object-cover" />
      {images.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto">
          {images.map((src, n) => (
            <li key={src} className="shrink-0">
              <button type="button" onClick={() => setI(n)} aria-label={`Show photo ${n + 1}`} aria-pressed={n === i}
                className={`block h-16 w-20 overflow-hidden rounded-md border transition-[border-color,opacity] duration-150 ${n === i ? 'border-white/70' : 'border-line opacity-70 hover:opacity-100'}`}>
                <img src={src} alt="" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Facts({ l }) {
  const rows = [['Age', l.age ? `${l.age} years` : null], ['Sex', l.gender && l.gender !== 'Unknown' ? l.gender : null], ['Breed', l.breed],
    ['Colour', l.colour], ['Height', l.height], ['Sire', l.sire], ['Dam', l.dam], ['Discipline', l.discipline], ['Level', l.level], ['Region', l.region]]
    .filter(([, v]) => v);
  if (!rows.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[12px] text-muted">{k}</dt>
          <dd className="text-[14px] text-white [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Record({ l, signedIn }) {
  if (!l.on_eqindex) {
    return (
      <section className={CARD}>
        <h2 className="text-[15px] font-semibold text-white">Not on EQIndex yet</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">This horse has no competition record on EQIndex. The details above come from the owner and were checked by our team before listing. Ask the owner for results, vetting and papers.</p>
      </section>
    );
  }
  const r = l.record || {};
  const stats = [['Starts', r.starts], ['Clears', r.clears], ['Clear rate', pct(r.clear_pct)], ['Wins', r.wins]];
  return (
    <section className={CARD}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-white">EQIndex record</h2>
        {r.last_start && <p className="text-[12px] text-muted">Last start {new Date(r.last_start).toLocaleDateString('en-NZ', { month: 'short', year: 'numeric' })}</p>}
      </div>
      <dl className="grid grid-cols-4 gap-2">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[11px] text-muted">{k}</dt>
            <dd className="text-[20px] font-semibold tabular-nums text-white">{v ?? 0}</dd>
          </div>
        ))}
      </dl>
      <Link href={hrefFor(`/horses/${l.horse_slug || l.horse_id}`)} className={`${BTN} mt-4 inline-flex no-underline`}>
        {signedIn ? 'Full record on EQIndex' : 'Log in for the full record'}
      </Link>
    </section>
  );
}

export default function EqxListingPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const [l, setL] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    fetch(`${API}/api/eqx/listings/${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (res) => { const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || 'This listing could not be loaded'); return j.data; })
      .then((d) => { if (live) setL(d); }).catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [slug]);

  if (err) {
    return (
      <section className={`${CARD} mx-auto max-w-[560px] text-center`}>
        <p className="text-[15px] font-semibold text-white">{err}</p>
        <Link href="/eqx" className={`${BTN} mt-4 inline-flex no-underline`}>See horses on EQX</Link>
      </section>
    );
  }
  if (!l) return <div className="h-96 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" aria-hidden="true" />;
  const s = EQX_STATUS[l.listing_type];
  const video = videoEmbed(l.video_url);
  const sold = l.status === 'sold';
  return (
    <article className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <p className="text-[13px]"><Link href="/eqx" className="text-muted no-underline hover:text-white">← All horses</Link></p>
        <Gallery images={l.images || []} name={l.horse_name} />
        {video && (
          <div className="aspect-video overflow-hidden rounded-xl border border-line bg-black">
            <iframe src={video} title={`Video of ${l.horse_name}`} loading="lazy" className="h-full w-full"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" />
          </div>
        )}
        {l.description && <p className="hidden whitespace-pre-line text-[15px] leading-relaxed text-body [overflow-wrap:anywhere] lg:block">{l.description}</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-0 lg:pt-9">
        <p className="m-0 inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ color: s?.color, background: s ? `${s.color}1f` : undefined }}>
          {s && <EqxIcon status={s} size={13} />}{sold ? 'Sold' : s?.label}
        </p>
        <h1 className="mt-3 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] text-white [overflow-wrap:anywhere] md:text-[38px]">{l.horse_name}</h1>
        <p className="mt-2 text-[22px] font-semibold tabular-nums text-white">{eqxPrice(l)}</p>
        {l.listed_via_agent && <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted"><AgentBadge />{l.seller_name && <span className="[overflow-wrap:anywhere]">{l.seller_name} sells for the owner</span>}</p>}
        {eqxShares(l) && <p className="text-[14px] text-muted">{eqxShares(l)}</p>}
        <div className="my-6 border-y border-line py-5"><Facts l={l} /></div>
        {/* Phones: the story right after the facts, not above the price. */}
        {l.description && <p className="mb-6 whitespace-pre-line text-[15px] leading-relaxed text-body [overflow-wrap:anywhere] lg:hidden">{l.description}</p>}
        <Record l={l} signedIn={!!user} />
        {!sold && (
          <section className={CARD}>
            <h2 className="mb-1 text-[15px] font-semibold text-white">Message {l.seller_name || 'the owner'}</h2>
            <p className="mb-4 text-[13px] text-muted">Your message goes to the owner by email, and they reply to you directly. EQX takes no part in the deal.</p>
            <EqxContact listing={l} horseName={l.horse_name} />
          </section>
        )}
      </div>
    </article>
  );
}
