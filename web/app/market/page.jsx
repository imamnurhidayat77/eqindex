'use client';
// EQMarket on EQEvents (Charles 2026-12-10): sponsors promote themselves and
// offer season and show deals, another reason to sponsor a show. Built from
// the organisers' show sponsors (API GET /market/sponsors, migration 158):
// nothing is sold here, riders contact the sponsor.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { CARD, H1, SUB } from '../../lib/tokens';
import { fmtDay } from '../../lib/dates';
import { logoSrc } from '../../lib/sponsors.mjs';

const FILTERS = [['', 'All sponsors'], ['season', 'Season deals'], ['show', 'Show deals']];
const SHOWS_MAX = 3;

function SponsorCard({ s }) {
  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-card p-5">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-32 shrink-0 items-center justify-center bg-white p-2">
          {logoSrc(s.logo_url)
            ? <img src={logoSrc(s.logo_url)} alt="" className="h-full w-full object-contain" />
            : <span className="px-1 text-center text-[12px] font-semibold text-black [overflow-wrap:anywhere]">{s.name}</span>}
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-tight text-white [overflow-wrap:anywhere]">{s.name}</h2>
          {s.organiser && <p className="mt-0.5 text-[12px] text-faint">Sponsor of {s.organiser}</p>}
        </div>
      </div>
      {s.about && <p className="text-[14px] leading-relaxed text-body [overflow-wrap:anywhere]">{s.about}</p>}
      {(s.season_deal || s.show_deal) && (
        <dl className="flex flex-col gap-2">
          {s.season_deal && (
            <div className="rounded-lg border border-gold/40 bg-goldbg px-3.5 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gold">Season deal</dt>
              <dd className="mt-0.5 text-[14px] text-white [overflow-wrap:anywhere]">{s.season_deal}</dd>
            </div>
          )}
          {s.show_deal && s.shows.length > 0 && (
            <div className="rounded-lg border border-line px-3.5 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-moss">At their shows</dt>
              <dd className="mt-0.5 text-[14px] text-white [overflow-wrap:anywhere]">{s.show_deal}</dd>
            </div>
          )}
        </dl>
      )}
      {s.shows.length > 0 && (
        <div>
          <p className="text-[12px] text-muted">Coming shows</p>
          <ul className="mt-1 flex flex-col gap-1">
            {s.shows.slice(0, SHOWS_MAX).map((e) => (
              <li key={e.id} className="text-[13px]"><Link href={`/enter/${e.id}/sponsor`} className="text-body underline decoration-line underline-offset-4 hover:text-white">{e.name}</Link> <span className="text-faint">{fmtDay(e.date_start)}</span></li>
            ))}
            {s.shows.length > SHOWS_MAX && <li className="text-[12px] text-faint">and {s.shows.length - SHOWS_MAX} more</li>}
          </ul>
        </div>
      )}
      {(s.contact || s.link_url) && (
        <p className="mt-auto border-t border-rowline pt-3 text-[13px] text-muted [overflow-wrap:anywhere]">
          {s.contact}{s.contact && s.link_url ? ' · ' : ''}
          {s.link_url && <a href={s.link_url} target="_blank" rel="noopener noreferrer sponsored" className="underline decoration-line underline-offset-4 hover:text-white">{s.link_url.replace(/^https?:\/\//, '')}</a>}
        </p>
      )}
    </li>
  );
}

export default function MarketPage() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    fetch(`${API}/market/sponsors`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'EQMarket could not be loaded'); return j.data; })
      .then(setRows).catch((e) => { setErr(e.message); setRows([]); });
  }, []);
  const shown = (rows || []).filter((s) => (filter === 'season' ? s.season_deal : filter === 'show' ? s.show_deal && s.shows.length : true));

  return (
    <>
      <h1 className={H1}>EQMarket</h1>
      <p className={`${SUB} max-w-2xl`}>The businesses that sponsor New Zealand shows, and their deals for riders: some run all season, some at the shows they sponsor. Contact the sponsor to claim a deal.</p>
      <div className="mb-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-md border border-line bg-card2 p-1" role="tablist" aria-label="Deals">
        {FILTERS.map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
            className={`whitespace-nowrap rounded border-0 px-3.5 py-[7px] text-[13px] transition-colors duration-150 ${filter === k ? 'bg-ink font-medium text-white shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      {rows === null ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => <li key={i} className="h-56 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" />)}
        </ul>
      ) : shown.length ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{shown.map((s) => <SponsorCard key={s.id} s={s} />)}</ul>
      ) : !err && (
        <section className={`${CARD} text-center`}>
          <p className="text-[15px] font-semibold text-white">{filter ? 'No deals like that right now.' : 'No sponsor deals yet.'}</p>
          <p className="mt-1 text-sm text-muted">Sponsors show up here when an organiser adds their deal to a coming show.</p>
        </section>
      )}
      <section className="mt-6 grid gap-4 md:grid-cols-2">
        <div className={`${CARD} mb-0`}>
          <h2 className="text-[15px] font-semibold text-white">Looking for riders to sponsor?</h2>
          <p className="mt-1 text-sm text-muted">See riders open to sponsors with their results card, or post an ambassador brief and let riders apply. <Link href="/market/riders" className="text-body underline decoration-line underline-offset-4 hover:text-white">Browse riders</Link> · <Link href="/market/briefs/new" className="text-body underline decoration-line underline-offset-4 hover:text-white">Post a brief</Link></p>
        </div>
        <div className={`${CARD} mb-0`}>
          <h2 className="text-[15px] font-semibold text-white">Rider looking for a sponsor?</h2>
          <p className="mt-1 text-sm text-muted">Open your claimed EQIndex profile to sponsors and apply to ambassador briefs. <Link href="/market/sponsor-profile" className="text-body underline decoration-line underline-offset-4 hover:text-white">Set up my sponsor profile</Link> · <Link href="/market/ambassadors" className="text-body underline decoration-line underline-offset-4 hover:text-white">See briefs</Link></p>
        </div>
      </section>
      <section className={`${CARD} mt-4`}>
        <h2 className="text-[15px] font-semibold text-white">Want your business here?</h2>
        <p className="mt-1 text-sm text-muted">Sponsor a show: every show page has a Sponsor this show form, and the organiser adds your logo, story and deals. <Link href="/enter" className="text-body underline decoration-line underline-offset-4 hover:text-white">Find a show</Link></p>
      </section>
    </>
  );
}
