// A rider's results card on the Sponsor Exchange, built by the API from
// EQIndex results and EQEvents entries (nothing here is typed by the rider).
import Link from 'next/link';
import TalentFern from '../TalentFern';
import { talentLevel } from '../../lib/talent';
import { fmtDay } from '../../lib/dates';
import { hrefFor } from '../../lib/products';
import { ordinal } from '../../lib/sponsor-exchange.mjs';

function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-[0.06em] text-faint">{label}</dt>
      <dd className="mt-0.5 text-[17px] font-semibold tabular-nums text-white">{value}{note && <span className="block text-[11px] font-normal text-faint">{note}</span>}</dd>
    </div>
  );
}

// compact: the four figures only (directory and applicant rows).
export default function PerformanceCard({ card, compact = false }) {
  if (!card) return null;
  const fern = talentLevel(card.talent_fern);
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-4 gap-x-3 gap-y-3" aria-label="EQIndex results">
        <Figure label="Rating" value={card.rating === null ? '–' : Math.round(card.rating)} note={card.provisional ? 'provisional' : null} />
        <Figure label="Series" value={card.series ? ordinal(card.series.place) : '–'} />
        <Figure label="Clears" value={card.clear_pct === null ? '–' : `${Math.round(card.clear_pct)}%`} />
        <Figure label="Starts" value={card.starts.toLocaleString()} />
      </dl>
      {(card.series || fern) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          {card.series && <span>{ordinal(card.series.place)} in the {card.series.name}{card.season ? ` ${card.season}` : ''} ({card.series.points} pts)</span>}
          {fern && <span className="inline-flex items-center gap-1.5"><TalentFern level={fern} season={{ label: card.season }} size={16} />{fern.squad}</span>}
        </p>
      )}
      {!compact && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-[12px] font-medium text-muted">Horses this year</h3>
            {card.horses.length ? (
              <ul className="mt-1.5 flex flex-col gap-1 text-[14px]">
                {card.horses.map((h) => (
                  <li key={h.id} className="flex justify-between gap-3">
                    <Link href={hrefFor(`/horses/${h.slug || h.id}`)} className="min-w-0 truncate text-body underline decoration-line underline-offset-4 hover:text-white">{h.name}</Link>
                    <span className="shrink-0 tabular-nums text-faint">{h.top_height_cm ? `${h.top_height_cm} cm` : ''} · {h.starts} {h.starts === 1 ? 'start' : 'starts'}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1.5 text-[13px] text-faint">No starts in the last 12 months.</p>}
          </div>
          <div>
            <h3 className="text-[12px] font-medium text-muted">Entered on EQEvents</h3>
            {card.upcoming_shows.length ? (
              <ul className="mt-1.5 flex flex-col gap-1 text-[14px]">
                {card.upcoming_shows.map((e) => (
                  <li key={e.id} className="flex justify-between gap-3">
                    <Link href={`/enter/${e.id}`} className="min-w-0 truncate text-body underline decoration-line underline-offset-4 hover:text-white">{e.name}</Link>
                    <span className="shrink-0 tabular-nums text-faint">{fmtDay(e.date_start)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1.5 text-[13px] text-faint">No coming shows entered yet.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
