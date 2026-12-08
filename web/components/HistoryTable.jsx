'use client';
import Link from 'next/link';
import { statusBadge } from '../lib/tokens';
import DataTable from './DataTable';
import { fmtDay } from '../lib/dates';
import { ordinal } from '../lib/eq';
import Fern from './Fern';

const fmtDate = fmtDay;
const num = (v, d = 0) => (v === null || v === undefined || v === '' ? d : Number(v));

function placingBadge(place, status) {
  // Classified-but-not-finished (e.g. retired in the JO but officially 2nd):
  // placing first, status code only when unplaced.
  const p = Number(place);
  if (p) {
    // Only a win gets a pill. Other placings are plain figures, so the
    // column reads as data and the wins stand out.
    return p === 1
      ? <span className={statusBadge('1st')}>1st</span>
      : <span className="tabular-nums text-body">{ordinal(p)}</span>;
  }
  if (status && status !== 'finished') {
    const code = { eliminated: 'E', retired: 'R', withdrawn: 'W', disqualified: 'DQ' }[status] || '–';
    return <span className="text-faint">{code}</span>;
  }
  return <span className="text-faint">—</span>;
}

// Shared competition-history datatable for horse + rider profiles.
// mode 'horse' → partner column is Rider; mode 'rider' → partner column is Horse.
export default function HistoryTable({ rows, mode }) {
  const partnerKey = mode === 'horse' ? 'rider' : 'horse';
  const cols = ['Date', 'Event', 'Class', 'Height', mode === 'horse' ? 'Rider' : 'Horse', 'Jump faults', 'Time faults', 'Total faults', 'Placing', 'Points'];
  return (
    <DataTable
      rows={rows}
      searchKeys={['event_name', 'class_name', mode === 'horse' ? 'rider' : 'horse']}
      placeholder="Filter by event, class, or partner…"
      initialPerPage={15}
      colSpan={10}
      tableMinWidth="900px"
      thead={
        <tr className="text-left text-[13px] text-muted [&>th]:font-medium">
          {cols.map((c, i) => (
            <th key={c} className={`border-b border-line px-3 py-2.5 font-medium ${i >= 5 ? 'text-right' : ''}`}>{c}</th>
          ))}
        </tr>
      }
      renderRow={(r) => (
        <tr key={r.id} className="border-b border-line/50 last:border-0 hover:bg-white/[0.02]">
          <td className="whitespace-nowrap px-3 py-2.5 text-muted">{fmtDate(r.class_date)}</td>
          <td className="m-title px-3 py-2.5 font-medium">{r.event_name}</td>
          <td className="px-3 py-2.5 text-body">{r.class_name}</td>
          <td className="whitespace-nowrap px-3 py-2.5 text-muted">{r.height_cm ? `${(num(r.height_cm) / 100).toFixed(2)}m` : '—'}</td>
          <td className="whitespace-nowrap px-3 py-2.5">
            {mode === 'horse'
              ? <><Link href={`/riders/${r.rider_slug || r.rider_id}`} className="text-body hover:text-white">{r[partnerKey]}</Link><Fern kind="rider" id={r.rider_id} /></>
              : <><Link href={`/horses/${r.horse_slug || r.horse_id}`} className="text-body hover:text-white">{r[partnerKey]}</Link><Fern kind="horse" id={r.horse_id} /></>}
          </td>
          {/* A completed first round (time recorded) shows its score even when
              the status is retired/eliminated later — same rule as Model B.
              No round on record: '–'. */}
          {r.status !== 'finished' && (r.time_seconds === null || r.time_seconds === undefined) ? (
            <>
              <td className="px-3 py-2.5 text-right text-faint">–</td>
              <td className="px-3 py-2.5 text-right text-faint">–</td>
              <td className="px-3 py-2.5 text-right text-faint">–</td>
            </>
          ) : (
            <>
              <td className={`px-3 py-2.5 text-right tabular-nums ${num(r.jump_faults) === 0 ? 'text-muted' : 'text-danger'}`}>{r.jump_faults}</td>
              <td className={`px-3 py-2.5 text-right tabular-nums ${num(r.time_faults) === 0 ? 'text-muted' : 'text-danger'}`}>{num(r.time_faults).toFixed(2)}</td>
              <td className={`px-3 py-2.5 text-right font-medium tabular-nums ${num(r.total_faults) === 0 ? 'text-body' : 'text-danger'}`}>{num(r.total_faults).toFixed(2)}</td>
            </>
          )}
          <td className="px-3 py-2.5 text-right">{placingBadge(r.finish_place, r.status)}</td>
          <td className="px-3 py-2.5 text-right font-medium tabular-nums">{r.modelb_score === null || r.modelb_score === undefined ? '–' : Number(r.modelb_score).toFixed(1)}</td>
        </tr>
      )}
    />
  );
}
