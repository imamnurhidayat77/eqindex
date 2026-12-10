'use client';
// EQEvents home = the Shows page (Charles 2026-12-10: "just the shows to be
// entered"; Imam 2026-12-11: live shows too, listed first). How it works,
// organisers and questions moved to /about.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { H1, SUB } from '../lib/tokens';
import { liveOrEntry, mergeShows } from '../lib/live.mjs';
import { EQEVENTS, PRODUCT_NAMES } from '../lib/products';
import { ShowCards, getData } from './UpcomingShows';

export default function EventsHome() {
  const [data, setData] = useState(null);
  useEffect(() => {
    Promise.all([getData('/events?upcoming=1&limit=60'), getData('/entries/events'), getData('/live')])
      .then(([fixtures, entryShows, live]) => setData({ fixtures, entryShows, live }));
  }, []);

  const shows = useMemo(() => (data ? liveOrEntry(mergeShows(data.fixtures, data.entryShows, data.live, Infinity)) : null), [data]);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="sr-only">EQEvents: shows live now and taking entries</h1>
      {shows === null && <p className="text-[13px] text-muted" aria-busy="true">Loading shows…</p>}
      {shows?.length === 0 && (
        <section className="rounded-2xl border border-line bg-card px-6 py-10 text-center">
          <p className={`${H1} text-white`}>No shows are live or taking entries right now</p>
          <p className={SUB}>New shows appear here as soon as the organiser opens entries.</p>
          <Link href="/live" className="text-[14px] text-body underline decoration-line underline-offset-4 hover:decoration-muted">Follow live classes</Link>
        </section>
      )}
      {shows?.length > 0 && <ShowCards shows={shows} title="Shows" subtitle={`Live now and taking online entries on ${PRODUCT_NAMES[EQEVENTS]}.`} allLink={false} liveResults />}
    </div>
  );
}
