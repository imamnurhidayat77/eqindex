'use client';
// Home: the next shows, so riders see what is coming and can enter in one
// tap. Merges the fixture list with online-entry status (/entries/events)
// and today's live classes (/live). Public, no login needed.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { H2, badge, BADGE } from '../lib/tokens';
import { fmtRange } from '../lib/dates';
import { mergeShows, nzDateTime, opensLater } from '../lib/live.mjs';

const getData = (path) => fetch(`${API}${path}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { data: [] })).then((j) => j.data || []).catch(() => []);

function EntryLine({ s }) {
  if (s.live) return <Link href="/live" className="text-[13px] font-semibold text-moss no-underline hover:text-white">Follow live scoring →</Link>;
  if (!s.entry) return <span className="text-[13px] text-faint">Online entry not open</span>;
  const soon = opensLater(s);
  return (
    <span className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] text-muted">
        {soon ? `Entries open ${nzDateTime(s.entry.opens_at)}` : s.entry.closes_at ? `Closes ${nzDateTime(s.entry.closes_at)}` : 'Entries open'}
      </span>
      <Link href={`/enter/${s.id}`} className="rounded-md bg-gold px-3 py-1.5 text-[13px] font-semibold text-black no-underline transition-transform duration-150 ease-out active:scale-[0.97]">
        {soon ? 'See classes' : 'Enter'}
      </Link>
    </span>
  );
}

export default function UpcomingShows() {
  const [shows, setShows] = useState(null);
  useEffect(() => {
    Promise.all([getData('/events?upcoming=1&limit=12'), getData('/entries/events'), getData('/live')])
      .then(([fixtures, entryShows, live]) => setShows(mergeShows(fixtures, entryShows, live)));
  }, []);
  if (!shows?.length) return null;
  return (
    <section aria-labelledby="coming-up" className="mb-8">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="coming-up" className={H2}>Coming up</h2>
        <Link href="/enter" className="text-[13px] text-muted no-underline hover:text-white">All shows taking entries →</Link>
      </div>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shows.map((s) => (
          <li key={s.id} className="flex min-w-0 flex-col rounded-xl border border-line bg-card p-4">
            <span className="flex items-center justify-between gap-2">
              <span className="text-[13px] tabular-nums text-muted">{fmtRange(s.date_start, s.date_end)}</span>
              {s.live ? <span className={badge(BADGE.green)}>Live now</span> : s.entry && !opensLater(s) ? <span className={badge(BADGE.gold)}>Entries open</span> : null}
            </span>
            <span className="mt-1.5 font-semibold leading-snug text-white [overflow-wrap:anywhere]">{s.name}</span>
            {(s.venue || s.region) && <span className="truncate text-[13px] text-muted">{[s.venue, s.region].filter(Boolean).join(' · ')}</span>}
            <span className="mt-auto block pt-3"><EntryLine s={s} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
