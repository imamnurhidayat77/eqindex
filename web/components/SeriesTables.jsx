'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import DataTable from './DataTable';
import { INP, NUM, TD, TH } from '../lib/tokens';
import Fern from './Fern';

// Podium ranks in gold, the rest muted: quieter than a pill on every row.
function RankNo({ n }) {
  return <span className={`tabular-nums ${n <= 3 ? 'font-semibold text-gold' : 'text-muted'}`}>{n}</span>;
}

// Standings scale to any season length: one row per combination, rounds
// expand on demand (a per-round matrix explodes past a handful of events).
export function SeriesStandingsTable({ table }) {
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const rows = (table || [])
    .filter((r) => !s || `${r.rider} ${r.horse}`.toLowerCase().includes(s));
  return (
    <>
      <div className="mb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by rider or horse…"
          className={`${INP} w-[240px]`} />
      </div>
      <div className="m-cards m-rank">
      <table className="w-full border-collapse text-[13px]">
        <thead><tr className="text-left text-[13px] text-muted [&>th]:font-medium">
          <th className="border-b border-line px-3 py-2.5 font-semibold">#</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold">Combination</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold text-right">Total</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold text-right">Counting</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold text-right">Dropped</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold"><span className="sr-only">Detail</span></th>
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const scores = Object.entries(r.events || {}).sort((a, b) => b[1] - a[1]);
            const nDrop = Number(r.dropped) || 0;
            const isOpen = open === `${r.rider}-${r.horse}`;
            return [
              <tr key={`${r.rider}-${r.horse}`} onClick={() => setOpen(isOpen ? null : `${r.rider}-${r.horse}`)}
                className="border-b border-line/50 last:border-0 hover:bg-white/[0.02] cursor-pointer">
                <td className="px-3 py-2.5"><RankNo n={r.rank} /></td>
                <td className="px-3 py-2.5 font-semibold">
                  {r.rd ? <><Link href={`/riders/${r.rd.rider_slug || r.rd.id}`} className="text-white hover:text-gold" onClick={(e) => e.stopPropagation()}>{r.rider}</Link><Fern kind="rider" id={r.rd.id} /></> : r.rider}
                  <span className="text-muted"> × </span>
                  {r.h ? <><Link href={`/horses/${r.h.horse_slug || r.h.id}`} className="text-gold hover:underline" onClick={(e) => e.stopPropagation()}>{r.horse}</Link><Fern kind="horse" id={r.h.id} /></> : <span className="text-muted">{r.horse}</span>}
                </td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.total}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{scores.length - nDrop}/{scores.length}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{nDrop || '–'}</td>
                <td className="px-3 py-2.5 text-right text-muted text-[11px]">{isOpen ? '▴' : '▾'}</td>
              </tr>,
              isOpen && (
                <tr key={`${r.rider}-${r.horse}-rounds`}>
                  <td />
                  <td colSpan={5} className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {scores.map(([lbl, pts], i) => {
                        const dropped = i >= scores.length - nDrop;
                        return (
                          <span key={lbl} title={lbl}
                            className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[12px] tabular-nums ${dropped ? 'border-line text-faint line-through' : 'border-gold/40 text-white'}`}>
                            {pts}<span className="max-w-[220px] truncate font-normal opacity-70">{lbl}</span>
                          </span>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              ),
            ];
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}

export function SeriesMatrixTable({ table, evLabels, hasDropped }) {
  const searchRows = table.map((r) => ({ ...r, _combo: `${r.rider} ${r.horse}` }));
  return (
    <DataTable
      rows={searchRows}
      searchKeys={['_combo']}
      placeholder="Filter by rider or horse…"
      initialPerPage={15}
      colSpan={99}
      tableMinWidth="720px"
      rank
      thead={
        <tr className="text-left text-[13px] text-muted [&>th]:font-medium">
          <th className="border-b border-line px-3 py-2.5 font-semibold">#</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold">Combination</th>
          {evLabels.map((e) => <th key={e} className="border-b border-line px-3 py-2.5 text-right font-semibold">{e}</th>)}
          <th className="border-b border-line px-3 py-2.5 text-right font-semibold">Total</th>
          {hasDropped && <th className="border-b border-line px-3 py-2.5 text-right font-semibold">Dropped</th>}
        </tr>
      }
      renderRow={(r) => (
        <tr key={`${r.rider}-${r.horse}`} className="border-b border-line/50 last:border-0 hover:bg-white/[0.02]">
          <td className="px-3 py-2.5"><RankNo n={r.rank} /></td>
          <td className="px-3 py-2.5 font-semibold">
            {r.rd ? <><Link href={`/riders/${r.rd.rider_slug || r.rd.id}`} className="text-white hover:text-gold">{r.rider}</Link><Fern kind="rider" id={r.rd.id} /></> : r.rider}
            <span className="text-muted"> × </span>
            {r.h ? <><Link href={`/horses/${r.h.horse_slug || r.h.id}`} className="text-gold hover:underline">{r.horse}</Link><Fern kind="horse" id={r.h.id} /></> : <span className="text-muted">{r.horse}</span>}
          </td>
          {evLabels.map((e) => (
            <td key={e} className="px-3 py-2.5 text-right tabular-nums text-muted">{r.events?.[e] ?? '–'}</td>
          ))}
          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.total}</td>
          {hasDropped && <td className="px-3 py-2.5 text-right text-faint">{r.dropped ? `−${r.dropped_pts}` : '–'}</td>}
        </tr>
      )}
    />
  );
}

// One horse's series scores as a watchlist-style card: summary line with
// an explicit show/hide button, expanding to a rounds table — one row per
// class: date, class, event, height, horse, series pts, placing.
function placingBadge(place) {
  const p = Number(place);
  if (p) return <span className="font-semibold text-gold">{p === 1 ? '1st' : p === 2 ? '2nd' : p === 3 ? '3rd' : `${p}th`}</span>;
  return <span className="text-faint">—</span>;
}

// Scoring classes as one flat table (one row per class), fetched once on
// expand. `lookups` lists the rider (and optionally horse) queries to merge:
// one for a rider row, one per rider for a horse row. Dropped scores are
// flagged per standing, mirroring the standings calc. `other` names the
// column that varies inside the row: 'horse' for a rider, 'rider' for a horse.
function RoundsTable({ lookups, dropFor, other, seriesKey }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (rows !== null) return;
    Promise.all(lookups.map((l) => {
      const p = new URLSearchParams();
      if (l.rider_id) p.set('rider_id', l.rider_id);
      else p.set('rider', l.rider || '');
      if (l.horse_id) p.set('horse_id', l.horse_id);
      return fetch(`${API}/series/${encodeURIComponent(seriesKey)}/rounds?${p}`)
        .then((r) => r.json())
        .then((j) => {
          if (!Array.isArray(j?.data?.rows)) throw new Error('Bad response');
          return j.data.rows.map((row) => ({ ...row, rider: l.rider }));
        });
    }))
      .then((lists) => setRows(lists.flat()))
      .catch(() => { setErr('Could not load rounds.'); setRows([]); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groupOf = (r) => (other === 'rider' ? r.rider : r.horse_id || r.horse);
  const groups = {};
  for (const r of rows || []) (groups[groupOf(r)] ||= []).push(r);
  const flagged = [];
  for (const [g, list] of Object.entries(groups)) {
    const ranked = [...list].sort((a, b) => (Number(b.pts) || 0) - (Number(a.pts) || 0));
    const nDrop = dropFor(g) || 0;
    ranked.forEach((r, i) => flagged.push({ ...r, dropped: nDrop > 0 && i >= ranked.length - nDrop }));
  }
  flagged.sort((a, b) => String(a.event || '') < String(b.event || '') ? -1 : 1);
  // Only counting rounds are shown — dropped and scoreless rows are hidden.
  const visible = flagged.filter((r) => !r.dropped && (Number(r.pts) || 0) > 0);

  if (err) return <p className="text-[12px] text-blood py-1">{err}</p>;
  if (rows === null) return <p className="text-[12px] text-faint py-1">Loading…</p>;
  if (!visible.length) return <p className="text-[12px] text-faint py-1">No counting classes.</p>;
  return (
    <div className="m-cards overflow-x-auto">
      <table className="w-full border-collapse text-[13px] min-w-[640px]">
        <thead><tr className="text-left text-[13px] text-muted [&>th]:font-medium">
          <th className="border-b border-line px-2 py-1.5 font-semibold">Class</th>
          <th className="border-b border-line px-2 py-1.5 font-semibold">Event</th>
          <th className="border-b border-line px-2 py-1.5 font-semibold">Height</th>
          <th className="border-b border-line px-2 py-1.5 font-semibold">{other === 'rider' ? 'Rider' : 'Horse'}</th>
          <th className="border-b border-line px-2 py-1.5 font-semibold text-right">Pts</th>
          <th className="border-b border-line px-2 py-1.5 font-semibold text-right">Placing</th>
        </tr></thead>
              <tbody>
                {visible.map((r, i) => (
            <tr key={i}
              className="border-b border-line/50 last:border-0 hover:bg-white/[0.02]">
              <td className="px-2 py-1.5 text-body">{r.class || '—'}</td>
              <td className="px-2 py-1.5 text-body">
                {r.event_id
                  ? <Link href={`/events/${r.event_id}`} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">{r.event}</Link>
                  : (r.event || <span className="text-faint">—</span>)}
              </td>
              <td className="whitespace-nowrap px-2 py-1.5 text-muted">{r.height_cm ? `${(Number(r.height_cm) / 100).toFixed(2)}m` : '—'}</td>
              <td className="whitespace-nowrap px-2 py-1.5 text-white">{r[other] || '—'}</td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-gold">
                {r.pts ?? '–'}
              </td>
              <td className="px-2 py-1.5 text-right">{placingBadge(r.place)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RiderRoundsTable({ rider, horses, seriesKey }) {
  const drops = {};
  for (const h of horses || []) drops[h.h?.id || h.horse] = Number(h.dropped) || 0;
  return <RoundsTable seriesKey={seriesKey} other="horse"
    lookups={[{ rider_id: rider?.id, rider: rider?.name }]} dropFor={(g) => drops[g]} />;
}

function HorseRoundsTable({ horse, riders, seriesKey }) {
  const drops = {};
  for (const r of riders || []) drops[r.rider] = Number(r.dropped) || 0;
  return <RoundsTable seriesKey={seriesKey} other="rider"
    lookups={(riders || []).map((r) => ({ rider_id: r.rd?.id, rider: r.rider, horse_id: horse?.id }))}
    dropFor={(g) => drops[g]} />;
}

// Standings grouped per rider (all horses combined) or, for young horse
// series, per horse (all riders combined). Expands on demand to the
// per-class rounds table, mirroring the watchlist pattern.
function GroupedStandingsTable({ rows: all, by, seriesKey }) {
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const isHorse = by === 'horse';
  const subs = (r) => (isHorse ? r.riders : r.horses) || [];
  const nameOf = (r) => (isHorse ? r.horse : r.rider);
  // Horse-ranked series filter on the horse name only (Imam).
  const rows = (all || [])
    .filter((r) => !s || (isHorse ? r.horse : `${r.rider} ${subs(r).map((x) => x.horse).join(' ')}`).toLowerCase().includes(s));
  return (
    <>
      <div className="mb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={isHorse ? 'Filter by horse…' : 'Filter by rider or horse…'}
          className={`${INP} w-[240px]`} />
      </div>
      <table className="w-full border-collapse text-[13px]">
        <thead><tr className="text-left text-[13px] text-muted [&>th]:font-medium">
          <th className="border-b border-line px-3 py-2.5 font-semibold">#</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold">{isHorse ? 'Horse' : 'Rider'}</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold text-right">{isHorse ? 'Riders' : 'Horses'}</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold text-right">Total</th>
          <th className="border-b border-line px-3 py-2.5 font-semibold"><span className="sr-only">Detail</span></th>
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const rank = all.indexOf(r) + 1; // filtering keeps the real standing
            const key = r.key || nameOf(r);
            const isOpen = open === key;
            return [
              <tr key={key} onClick={() => setOpen(isOpen ? null : key)}
                className="border-b border-line/50 last:border-0 hover:bg-white/[0.02] cursor-pointer">
                <td className="px-3 py-2.5"><RankNo n={rank} /></td>
                <td className="px-3 py-2.5 font-semibold">
                  {isHorse ? (
                    <>
                      {r.h ? <><Link href={`/horses/${r.h.horse_slug || r.h.id}`} className="text-white hover:text-gold" onClick={(e) => e.stopPropagation()}>{r.horse}</Link><Fern kind="horse" id={r.h.id} /></> : r.horse}
                      <span className="block text-[12px] font-normal text-muted">{r.riders.map((x) => x.rider).join(', ')}</span>
                    </>
                  ) : r.rd ? <><Link href={`/riders/${r.rd.rider_slug || r.rd.id}`} className="text-white hover:text-gold" onClick={(e) => e.stopPropagation()}>{r.rider}</Link><Fern kind="rider" id={r.rd.id} /></> : r.rider}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{subs(r).length}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.total}</td>
                <td className="px-3 py-2.5 text-right">
                  <button onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : key); }} aria-expanded={isOpen}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] text-muted hover:bg-card2 hover:text-white cursor-pointer whitespace-nowrap transition-colors">
                    <span className="sr-only sm:not-sr-only">{isOpen ? 'Hide' : 'Breakdown'}</span>
                    <svg viewBox="0 0 16 16" className={`h-3.5 w-3.5 transition-transform duration-150 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
                  </button>
                </td>
              </tr>,
              isOpen && (
                <tr key={`${key}-detail`}>
                  <td />
                  <td colSpan={4} className="px-3 py-2.5">
                    {isHorse
                      ? <HorseRoundsTable horse={{ id: r.h?.id }} riders={r.riders} seriesKey={seriesKey} />
                      : <RiderRoundsTable rider={{ id: r.rd?.id, name: r.rider }} horses={r.horses} seriesKey={seriesKey} />}
                  </td>
                </tr>
              ),
            ];
          })}
        </tbody>
      </table>
    </>
  );
}

export function SeriesRiderTable({ riders, seriesKey }) {
  return <GroupedStandingsTable rows={riders} by="rider" seriesKey={seriesKey} />;
}

// Young horse series rank the horse: points add up across every rider.
export function SeriesHorseTable({ horses, seriesKey }) {
  return <GroupedStandingsTable rows={horses} by="horse" seriesKey={seriesKey} />;
}

export function CategoryTable({ rows }) {
  return (
    <DataTable
      rows={rows}
      searchKeys={['rider']}
      placeholder="Filter by rider…"
      initialPerPage={15}
      colSpan={7}
      rank
      thead={<tr>
        <th className={TH}>Rank</th><th className={TH}>Rider</th>
        <th className={`${TH} ${NUM}`}>Points</th><th className={`${TH} ${NUM}`}>Podiums</th>
        <th className={`${TH} ${NUM}`}>Win Rate</th><th className={`${TH} ${NUM}`}>Rounds</th><th className={`${TH} ${NUM}`}>Wins</th>
      </tr>}
      renderRow={(x) => (
        <tr key={x.rider_id}>
          <td className={x._rank === 1 ? 'text-gold font-semibold' : 'text-muted'}>#{x._rank}</td>
          <td className={TD}><Link href={`/riders/${x.rider_slug || x.rider_id}`} className="text-white font-semibold no-underline hover:text-gold">{x.rider}</Link><Fern kind="rider" id={x.rider_id} /></td>
          <td className={`${TD} ${NUM}`}><b className={x._rank === 1 ? 'text-gold' : ''}>{x.total_points}</b></td>
          <td className={`${TD} ${NUM} text-muted`}>{x.podiums ?? '–'}</td>
          <td className={`${TD} ${NUM} text-muted`}>{x.win_rate == null ? '–' : `${Number(x.win_rate).toFixed(1)}%`}</td>
          <td className={`${TD} ${NUM} text-muted`}>{x.starts}</td>
          <td className={`${TD} ${NUM} text-muted`}>{x.wins}</td>
        </tr>
      )}
    />
  );
}
