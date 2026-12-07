'use client';
// Public: shows taking online entries.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { CARD, H1, SUB } from '../../lib/tokens';
import { fmtRange } from '../../lib/dates';
import { nzDateTime } from '../../lib/live.mjs';

export default function EnterIndex() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch(`${API}/entries/events`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setRows(j.data || [])).catch(() => { setErr(true); setRows([]); });
  }, []);
  return (
    <main className="max-w-shell mx-auto px-4 md:px-7 py-8">
      <h1 className={H1}>Enter a show</h1>
      <p className={SUB}>Pick a show, choose your classes and pay online. Your entry goes straight onto the start list.</p>
      {err && <p role="alert" className="mb-4 text-[13px] text-blood">Shows could not be loaded. Try again in a moment.</p>}
      {rows === null && <p className="text-[13px] text-muted">Loading…</p>}
      {rows?.length === 0 && !err && <section className={CARD}><p className="text-[14px] text-muted">No shows are taking online entries right now.</p></section>}
      {rows?.length > 0 && (
        <section className={CARD}>
          <ul className="divide-y divide-rowline">
            {rows.map((e) => (
              <li key={e.id}>
                <Link href={`/enter/${e.id}`} className="flex items-center justify-between gap-3 py-3 no-underline text-body hover:text-white">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{e.name}</span>
                    <span className="block text-[13px] text-muted">{fmtRange(e.date_start, e.date_end)}{e.venue ? ` · ${e.venue}` : ''} · {e.open_classes} classes open{e.opens_at && new Date(e.opens_at) > new Date() ? ` · entries open ${nzDateTime(e.opens_at)}` : e.closes_at ? ` · closes ${nzDateTime(e.closes_at)}` : ''}</span>
                  </span>
                  <span aria-hidden="true" className="text-muted">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
