'use client';
// EQEvents admin home: the shows organisers run and what waits on an admin.
// Same data as Admin > Live shows and Admin > Organisers, no API of its own.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY, H1, LINK } from '../../lib/admin-tokens';
import { fmtRange } from '../../lib/dates';
import { showsSummary } from '../../lib/shows-admin.mjs';
import { useAdminApi } from '../useAdminApi';
import { StateTag } from '../organizer/bits';
import AdminIcon from '../AdminIcon';

const KPIS = [
  ['Running now', 'live'],
  ['Upcoming', 'upcoming'],
  ['Drafts', 'drafts'],
  ['Paid entries, coming shows', 'paidEntries'],
];

const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export default function ShowsAdminOverview() {
  const call = useAdminApi();
  const [shows, setShows] = useState(null);
  const [requests, setRequests] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    call('/admin/live/shows').then(setShows).catch((e) => { setErr(e.message); setShows([]); });
    Promise.all([call('/admin/corrections?status=open'), call('/admin/corrections?status=in_review')])
      .then(([open, review]) => setRequests([...open, ...review].filter((r) => r.entity_type === 'organizer').length))
      .catch(() => setRequests(0));
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const sum = showsSummary(shows, today);
  return (
    <>
      <header className="mb-6">
        <h1 className={H1}>Overview</h1>
        <p className="text-muted text-sm">
          {requests === null ? 'Loading…'
            : requests ? `${plural(requests, 'organiser request is', 'organiser requests are')} waiting for a decision.`
              : 'No organiser requests are waiting.'}
        </p>
      </header>
      {err && <p role="alert" className="mb-4 text-[13px] text-blood">{err}</p>}

      <div className="grid grid-cols-2 md:grid-cols-4 rounded-xl border border-line bg-card mb-6 overflow-hidden">
        {KPIS.map(([label, key], i) => (
          <Link key={key} href="/admin/live"
            className={`group min-w-0 px-5 py-5 md:px-6 no-underline border-line hover:bg-white/[0.03] transition-colors duration-150 ease-out ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t md:border-t-0' : ''} ${i === 2 ? 'md:border-l' : ''}`}>
            <div className="text-[13px] font-medium text-muted group-hover:text-body transition-colors duration-150 ease-out">{label}</div>
            <div className="text-[clamp(20px,6vw,26px)] font-semibold tracking-tight text-white mt-2 tabular-nums">{shows === null ? '…' : sum[key].toLocaleString()}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <section className={`${CARD} !mb-0 min-w-0`}>
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h2 className="text-[15px] font-semibold">Running now and next</h2>
            <Link href="/admin/live" className={`${LINK} text-[12px]`}>All shows →</Link>
          </div>
          {shows === null ? <p className={EMPTY}>Loading…</p> : sum.next.length ? (
            <ul>
              {sum.next.map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-2.5 border-b border-rowline last:border-0 text-[13px]">
                  <span className="min-w-0 flex-1">
                    <Link href={`/organizer/shows/${s.id}`} className="font-semibold text-white no-underline hover:underline [overflow-wrap:anywhere]">{s.name}</Link>
                    <span className="block text-[12px] text-faint">{fmtRange(s.date_start, s.date_end)}{s.organizer_name ? ` · ${s.organizer_name}` : ''}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-muted tabular-nums">{plural(Number(s.paid_entries) || 0, 'entry', 'entries')}</span>
                  <StateTag state={s.state} live={s.live_classes > 0} />
                </li>
              ))}
            </ul>
          ) : <p className={EMPTY}>No shows are running or coming up.</p>}
        </section>

        <section className={`${CARD} !mb-0 !px-0 !py-0 overflow-hidden order-first lg:order-none`}>
          <h2 className="text-[15px] font-semibold px-5 md:px-6 pt-5 md:pt-6 pb-3">To do</h2>
          <Link href="/admin/organizers"
            className="group flex items-center gap-3 px-5 md:px-6 py-3 border-t border-rowline no-underline hover:bg-white/[0.03] transition-colors duration-150 ease-out">
            <span className={`w-8 h-8 rounded-md inline-flex items-center justify-center shrink-0 bg-card2 ${requests ? 'text-body' : 'text-faint'}`}>
              <AdminIcon name="badge" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-[13px] font-semibold ${requests ? 'text-white' : 'text-muted'}`}>Organiser requests</span>
              <span className="block text-[12px] text-faint truncate">People asking to run shows</span>
            </span>
            {requests
              ? <span className="shrink-0 text-[15px] font-semibold text-white tabular-nums">{requests.toLocaleString()}</span>
              : <span className="shrink-0 text-[12px] text-faint">{requests === null ? '…' : 'Clear'}</span>}
          </Link>
        </section>
      </div>
    </>
  );
}
