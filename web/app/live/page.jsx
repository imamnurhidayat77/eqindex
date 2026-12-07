'use client';
// Public: classes scored live in EQIndex, yesterday to a week ahead.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { CARD, H1, SUB } from '../../lib/tokens';
import { fmtDay } from '../../lib/dates';
import { delayText } from '../../lib/live.mjs';
import { StatusBadge } from '../../components/LiveBits';
import { FollowingPanel } from '../../components/Following';

export default function LiveIndex() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch(`${API}/live`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setRows(j.data || [])).catch(() => { setErr(true); setRows([]); });
  }, []);
  const days = [];
  for (const r of rows || []) {
    const last = days[days.length - 1];
    if (last && last.date === r.class_date) last.rows.push(r);
    else days.push({ date: r.class_date, rows: [r] });
  }
  return (
    <main className="max-w-shell mx-auto px-4 md:px-7 py-8">
      <h1 className={H1}>Live results</h1>
      <p className={SUB}>Classes scored ring-side. Placings are provisional until the class is signed off.</p>
      <FollowingPanel />
      {err && <p role="alert" className="mb-4 text-[13px] text-blood">Live results could not be loaded. Try again in a moment.</p>}
      {rows === null && <p className="text-[13px] text-muted">Loading…</p>}
      {rows?.length === 0 && !err && <section className={CARD}><p className="text-[14px] text-muted">No live classes right now.</p></section>}
      {days.map((d) => (
        <section key={d.date} className={CARD}>
          <h2 className="font-display text-[16px] font-semibold tracking-tight mb-2">{fmtDay(d.date)}</h2>
          <ul className="divide-y divide-rowline">
            {d.rows.map((r) => (
              <li key={r.id}>
                <Link href={`/live/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 no-underline text-body hover:text-white">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{r.name}</span>
                    {r.sponsor_name && <span className="block text-[12px] text-muted">presented by {r.sponsor_name}</span>}
                    <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">
                      {r.event_name}{r.ring ? ` · ${r.ring}` : ''}{r.starts_at ? ` · ${r.starts_at}` : ''} · {r.starters} riders
                      {r.status !== 'official' && r.starts_at && r.delay_minutes ? ` · ${delayText(r.delay_minutes).toLowerCase()}` : ''}
                    </span>
                  </span>
                  <StatusBadge status={r.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
