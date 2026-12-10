'use client';
// Home: the next shows, so riders see what is coming and can enter in one
// tap. Merges the fixture list with online-entry status (/entries/events)
// and today's live classes (/live). Public, no login needed.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { H1, badge, BADGE } from '../lib/tokens';
import { fmtRange } from '../lib/dates';
import { liveOrEntry, mergeShows, nzDateTime, opensLater } from '../lib/live.mjs';
import { closesIn } from '../lib/events-home.mjs';
import DateTile from './DateTile';
import { EQEVENTS, PRODUCT_NAMES, hrefFor } from '../lib/products';

const HOME_SHOWS = 6;

export const getData = (path) => fetch(`${API}${path}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { data: [] })).then((j) => j.data || []).catch(() => []);

const PRESS = 'inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-semibold no-underline transition-[filter,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100';

// EQEvents Shows page (Imam 2026-12-11): a live card keeps its Enter button
// when entries are still open, next to a Live results button.
function LiveFooter({ s }) {
  const enter = s.entry && !opensLater(s);
  return (
    <span className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] text-moss">Classes underway</span>
      <span className="flex gap-2">
        <Link href={hrefFor('/live')} className={`${PRESS} border border-line text-moss hover:border-moss/60 hover:text-moss`}>Live results</Link>
        {enter && <Link href={hrefFor(`/enter/${s.id}`)} className={`${PRESS} bg-gold text-ink hover:text-ink hover:brightness-110`}>Enter</Link>}
      </span>
    </span>
  );
}

export function EntryLine({ s, liveResults = false }) {
  if (s.live && liveResults) return <LiveFooter s={s} />;
  if (s.live) return <Link href={hrefFor('/live')} className="text-[13px] font-semibold text-moss no-underline hover:text-white">Follow live scoring →</Link>;
  if (!s.entry) return <span className="text-[13px] text-faint">Online entry not open</span>;
  const soon = opensLater(s);
  return (
    <span className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] text-muted">
        {soon ? `Entries open ${nzDateTime(s.entry.opens_at)}` : s.entry.closes_at ? `${closesIn(s.entry.closes_at) || 'Closes'} · ${nzDateTime(s.entry.closes_at)}` : 'Entries open'}
      </span>
      <Link href={hrefFor(`/enter/${s.id}`)} className={`${PRESS} bg-gold text-ink hover:text-ink hover:brightness-110`}>
        {soon ? 'See classes' : 'Enter'}
      </Link>
    </span>
  );
}

export function ShowCards({ shows, headingClass = H1, title = 'Enter a show', subtitle = `Shows taking online entries on ${PRODUCT_NAMES[EQEVENTS]}.`, allLink = true, liveResults = false }) {
  return (
    <section aria-labelledby="coming-up">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="coming-up" className={headingClass}>{title}</h2>
          <p className="text-[14px] text-muted">{subtitle}</p>
        </div>
        {allLink && <Link href={hrefFor('/enter')} className="text-[13px] text-muted no-underline hover:text-white">All shows taking entries <span aria-hidden="true">→</span></Link>}
      </div>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shows.map((s) => (
          <li key={s.id} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-card p-5">
            <div className="flex gap-4">
              <DateTile start={s.date_start} accent />
              <div className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[13px] tabular-nums text-muted">{fmtRange(s.date_start, s.date_end)}</span>
                  {s.live ? <span className={badge(BADGE.green)}>Live now</span> : s.entry && !opensLater(s) ? <span className={badge(BADGE.gold)}>Entries open</span> : null}
                </span>
                <span className="mt-1 block text-[16px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{s.name}</span>
                {(s.venue || s.region) && <span className="block truncate text-[13px] text-muted">{[s.venue, s.region].filter(Boolean).join(' · ')}</span>}
                {s.entry?.open_classes > 0 && (
                  <span className="mt-1 block text-[13px] text-muted">
                    {s.entry.open_classes} classes · <Link href={hrefFor(`/enter/${s.id}/schedule`)} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">Schedule</Link>
                  </span>
                )}
              </div>
            </div>
            <div className="mt-auto border-t border-rowline pt-4"><EntryLine s={s} liveResults={liveResults} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function UpcomingShows() {
  const [shows, setShows] = useState(null);
  useEffect(() => {
    Promise.all([getData('/events?upcoming=1&limit=12'), getData('/entries/events'), getData('/live')])
      // Imam 2026-12-07: Home lists only shows riders can enter here (or
      // that are live now), not every fixture.
      .then(([fixtures, entryShows, live]) => setShows(
        liveOrEntry(mergeShows(fixtures, entryShows, live, Infinity)).slice(0, HOME_SHOWS)));
  }, []);
  if (!shows?.length) return null;
  return <ShowCards shows={shows} />;
}
