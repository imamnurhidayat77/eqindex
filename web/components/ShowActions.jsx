// A fixture's way into EQEvents (Charles 2026-12-09): "Enter" when the show
// takes online entries there, and its live results (served on both sites).
// `links` comes from showLinks() in lib/live.mjs. No hooks, so server pages
// and client lists both use it.
import Link from 'next/link';
import { hrefFor } from '../lib/products';
import { nzDateTime, opensLater } from '../lib/live.mjs';

const ENTER = 'inline-flex h-9 items-center rounded-lg bg-gold px-4 text-[13px] font-semibold text-ink no-underline transition-[filter,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:text-ink hover:brightness-110 active:scale-[0.97] motion-reduce:active:scale-100';
const LIVE = 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-[13px] font-semibold text-moss no-underline transition-[border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-moss/60 hover:text-moss active:scale-[0.97] motion-reduce:active:scale-100';

export default function ShowActions({ eventId, links, detail = false }) {
  if (!links) return null;
  const { entry, live, onLive } = links;
  const later = entry && opensLater({ entry });
  if (!entry && !onLive) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {onLive && (
        <Link href={hrefFor(live ? `/live/${live.id}` : '/live')} className={LIVE}>
          {live && <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
          {live ? (detail ? `Live now: ${live.name}` : 'Live now') : 'Live results'}
        </Link>
      )}
      {entry && (
        <Link href={hrefFor(`/enter/${eventId}`)} className={ENTER}>{later ? 'See classes' : detail ? 'Enter this show' : 'Enter'}</Link>
      )}
      {entry && detail && (
        <span className="text-[13px] text-muted">
          {later ? `Entries open ${nzDateTime(entry.opens_at)}` : entry.closes_at ? `Entries close ${nzDateTime(entry.closes_at)}` : 'Entries open'} · on EQEvents
        </span>
      )}
    </span>
  );
}
