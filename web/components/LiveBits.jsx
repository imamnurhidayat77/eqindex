// Live scoring pilot: small pieces shared by the admin console and the
// public live page.
import { badge, BADGE } from '../lib/tokens';
import { faultsText, timeText } from '../lib/live.mjs';

const STATUS_BADGE = {
  scheduled: ['Scheduled', BADGE.gray],
  live: ['Live provisional', BADGE.red],
  official: ['Official', BADGE.green],
};

export function StatusBadge({ status, published = true }) {
  const [label, color] = STATUS_BADGE[status] || STATUS_BADGE.scheduled;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={badge(color)}>{label}</span>
      {status === 'official' && !published && <span className={badge(BADGE.red)}>Not in results yet</span>}
    </span>
  );
}

// One round's score: faults and time, or the status letter.
export function Score({ s, dim = false, stack = false }) {
  if (!s) return <span className="text-faint">—</span>;
  if (s.status === 'voided') return <span className="text-faint">Removed</span>;
  const t = timeText(s);
  if (stack) {
    return (
      <span className={`block tabular-nums whitespace-nowrap ${dim ? 'text-muted' : ''}`}>
        <b className="block font-semibold">{faultsText(s)}</b>{t && <span className="block text-[12px] text-muted">{t}s</span>}
      </span>
    );
  }
  return (
    <span className={`tabular-nums whitespace-nowrap ${dim ? 'text-muted' : ''}`}>
      <b className="font-semibold">{faultsText(s)}</b>{t && <span className="text-muted"> · {t}s</span>}
    </span>
  );
}

// Placings table: place, rider over horse, one score column per round
// (faults over time, so it fits a phone). Used live and official.
// nameExtra(row): optional node after the rider's name (the public page's follow star).
export function PlacingsTable({ rows, format, secondLabel, compact = false, nameExtra = null }) {
  const two = format !== 'none';
  const shown = rows.filter((r) => r.state === 'placed' || r.state === 'not_placed');
  if (!shown.length) return <p className="py-6 text-center text-[13px] text-muted">No scores yet.</p>;
  const cell = `px-1.5 sm:px-2 ${compact ? 'py-2' : 'py-2.5'} border-b border-rowline align-top`;
  const head = 'px-1.5 sm:px-2 py-2.5 border-b border-line font-medium';
  return (
    <div className="overflow-x-auto relative">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-[13px] text-muted">
            <th scope="col" className={`${head} w-10`}><span className="sm:hidden">#</span><span className="hidden sm:inline">Place</span></th>
            <th scope="col" className={head}>Rider · Horse</th>
            <th scope="col" className={`${head} text-right whitespace-nowrap`}>{two ? (format === 'two_phase' ? 'Ph I' : 'R1') : 'Faults'}</th>
            {two && <th scope="col" className={`${head} text-right whitespace-nowrap`}><abbr title={secondLabel} className="no-underline">{format === 'two_phase' ? 'Ph II' : 'JO'}</abbr></th>}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.entry_id}>
              <td className={`${cell} tabular-nums font-semibold ${r.place === 1 ? 'text-gold' : ''}`}>{r.hc ? 'HC' : r.place ?? '—'}</td>
              <td className={`${cell} `}>
                <span className="block font-semibold [overflow-wrap:anywhere]">{r.rider_name}{nameExtra?.(r)}</span>
                <span className="block text-muted [overflow-wrap:anywhere]">{r.horse_name}</span>
                {r.amended && <span className="block text-[11px] text-ember">corrected</span>}
              </td>
              <td className={`${cell} text-right`}><Score s={r.r1} stack /></td>
              {two && (
                <td className={`${cell} text-right`}>
                  {r.r2 ? <Score s={r.r2} stack /> : r.second_round_due ? <span className="text-[12px] text-muted">To come</span> : <span className="text-faint">—</span>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
