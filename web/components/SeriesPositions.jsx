'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import Modal from './Modal';
import {
  markCounted, ordinal, pointsWhy, roundsCounted,
} from '../lib/profile-season.mjs';
import { shortDate } from '../lib/season-timeline.mjs';

const CHEVRON = <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>;

// The profile's places in this season's series, one row per standing.
// Each row opens the breakdown: every series round, the rule behind its
// points, and which rounds count towards the total.
export default function SeriesPositions({ positions, season, seasonLabel, esnz }) {
  const [open, setOpen] = useState(null);
  if (!positions?.length) return null;
  return (
    <>
      <div className="overflow-hidden rounded-lg border border-line bg-card">
        <div className="hidden grid-cols-[minmax(0,1fr)_120px_100px_150px] gap-4 border-b border-line px-4 py-2.5 text-[12px] font-medium text-muted sm:grid">
          <span>Series</span><span className="text-right">Position</span><span className="text-right">Points</span><span />
        </div>
        <ul className="divide-y divide-line/60">
          {positions.map((p) => (
            <li key={`${p.seriesKey}-${p.id}`}>
              <button type="button" onClick={() => setOpen(p)}
                className="group grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors duration-150 ease-out hover:bg-white/[0.03] focus-visible:bg-white/[0.04] focus-visible:outline-none sm:grid-cols-[minmax(0,1fr)_120px_100px_150px]">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium text-white">{p.seriesName}</span>
                  <span className="block truncate text-[12px] text-faint">
                    {p.own ? (p.by === 'horse' ? 'Ranked by horse' : 'Ranked by rider') : `${p.by === 'horse' ? 'With' : 'Ridden by'} ${p.name}`}
                  </span>
                </span>
                <span className="text-right tabular-nums">
                  <span className={`text-[17px] font-semibold ${p.rank <= 3 ? 'text-gold' : 'text-white'}`}>{ordinal(p.rank)}</span>
                  <span className="ml-1 text-[12px] text-faint">of {p.of}</span>
                </span>
                <span className="text-[13px] tabular-nums text-muted sm:text-right"><b className="text-[15px] font-semibold text-white">{p.total}</b> pts</span>
                <span className="inline-flex items-center justify-end gap-1 text-[13px] text-muted transition-colors duration-150 group-hover:text-white">
                  Points breakdown {CHEVRON}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {open && <SeriesBreakdown position={open} season={season} seasonLabel={seasonLabel} esnz={esnz} onClose={() => setOpen(null)} />}
    </>
  );
}

function SeriesBreakdown({ position: p, season, seasonLabel, esnz, onClose }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const cfg = esnz?.series?.[p.seriesKey] || {};

  useEffect(() => {
    const q = new URLSearchParams({ [`${p.by}_id`]: p.id });
    if (season) q.set('season', season);
    fetch(`${API}/series/${encodeURIComponent(p.seriesKey)}/rounds?${q}`)
      .then((r) => r.json())
      .then((j) => {
        if (!Array.isArray(j?.data?.rows)) throw new Error('Bad response');
        setRows(j.data.rows);
      })
      .catch(() => { setErr('Could not load the rounds. Try again in a moment.'); setRows([]); });
  }, [p.by, p.id, p.seriesKey, season]);

  // Rounds count per combination (rider × horse); the World Cup league
  // counts the rider's best rounds across all horses.
  const partner = p.by === 'horse' ? 'rider' : 'horse';
  const drops = Object.fromEntries(p.drops.map((d) => [d.id, d.dropped]));
  const marked = markCounted(rows || [],
    (r) => (cfg.byRider ? 'all' : r[`${partner}_id`]),
    (b) => (b === 'all' ? p.drops.reduce((t, d) => t + d.dropped, 0) : drops[b]));
  const counted = marked.filter((r) => r.counted).reduce((t, r) => t + (Number(r.pts) || 0), 0);
  const best = roundsCounted(p.seriesKey, esnz, p.held || 0);
  const several = new Set(marked.map((r) => r[`${partner}_id`])).size > 1;

  return (
    <Modal wide onClose={onClose} title={`${p.seriesName} · ${seasonLabel}`}
      sub={p.own ? `${p.by === 'horse' ? 'Horse' : 'Rider'} standing for ${p.name}.` : `Standing for ${p.name}, the ${p.by} this series ranks.`}>
      <dl className="mb-5 grid grid-cols-3 divide-x divide-line rounded-lg border border-line">
        <Figure label="Position" value={<><span className={p.rank <= 3 ? 'text-gold' : ''}>{ordinal(p.rank)}</span><span className="ml-1 text-[12px] font-normal text-faint">of {p.of}</span></>} />
        <Figure label="Points" value={p.total} />
        <Figure label="Rounds counted" value={rows === null ? '–' : <>{marked.filter((r) => r.counted).length}<span className="ml-1 text-[12px] font-normal text-faint">of {marked.length}</span></>} />
      </dl>
      <h3 className="mb-1 text-[13px] font-semibold text-white">Series rounds</h3>
      {err && <p className="py-2 text-[13px] text-blood">{err}</p>}
      {rows === null && <p className="py-6 text-center text-[13px] text-faint">Loading rounds…</p>}
      {rows !== null && !err && !marked.length && <p className="py-6 text-center text-[13px] text-faint">No series rounds this season.</p>}
      {!!marked.length && (
        <ul className="divide-y divide-line/50 sm:hidden">
          {marked.map((r, i) => (
            <li key={i} className={`flex items-start justify-between gap-3 py-2.5 text-[13px] ${r.counted ? '' : 'text-faint'}`}>
              <div className="min-w-0">
                <div className={r.counted ? 'text-body' : ''}>{r.class}</div>
                <div className="text-[12px] text-faint">{shortDate(r.class_date)} · {r.event}{r.tier ? ` · ${r.tier}` : ''}{several ? ` · ${r[partner]}` : ''}</div>
                <div className="mt-0.5 text-[12px]">{pointsWhy(r, p.seriesKey, esnz)}{(Number(r.pts) || 0) > 0 && !r.counted ? `. Dropped: not in the best ${best}` : ''}</div>
              </div>
              <span className={`shrink-0 font-semibold tabular-nums ${r.counted ? 'text-gold' : 'line-through decoration-faint/60'}`}>{Number(r.pts) || 0}</span>
            </li>
          ))}
          <li className="flex justify-between pt-3 text-[13px]"><span className="text-muted">Counted total</span><b className="tabular-nums text-white">{counted}</b></li>
        </ul>
      )}
      {!!marked.length && (
        <div className="-mx-6 hidden overflow-x-auto px-6 sm:block">
          <table className="w-full min-w-[620px] border-collapse text-[13px]">
            <thead><tr className="text-left text-muted [&>th]:border-b [&>th]:border-line [&>th]:px-2 [&>th]:py-2 [&>th]:font-medium">
              <th>Date</th><th>Show and class</th>{several && <th className="capitalize">{partner}</th>}
              <th className="text-right">Place</th><th>How</th><th className="text-right">Pts</th>
            </tr></thead>
            <tbody>
              {marked.map((r, i) => (
                <tr key={i} className={`border-b border-line/50 align-top last:border-0 ${r.counted ? '' : 'text-faint'}`}>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{shortDate(r.class_date)}</td>
                  <td className="px-2 py-2">
                    <span className={r.counted ? 'text-body' : ''}>{r.class}</span>
                    <span className="block text-[12px] text-faint">
                      {r.event_id ? <Link href={`/events/${r.event_id}`} className="hover:text-white">{r.event}</Link> : r.event}
                      {r.tier ? ` · ${r.tier}` : ''}
                    </span>
                  </td>
                  {several && <td className="whitespace-nowrap px-2 py-2">{r[partner]}</td>}
                  <td className="px-2 py-2 text-right tabular-nums">{r.place ?? '–'}</td>
                  <td className="px-2 py-2 text-[12px]">
                    {pointsWhy(r, p.seriesKey, esnz)}
                    {(Number(r.pts) || 0) > 0 && !r.counted && <span className="block text-faint">Dropped: not in the best {best}</span>}
                  </td>
                  <td className={`px-2 py-2 text-right font-semibold tabular-nums ${r.counted ? 'text-gold' : 'line-through decoration-faint/60'}`}>{Number(r.pts) || 0}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <td colSpan={several ? 5 : 4} className="px-2 pt-3 text-right text-[13px] text-muted">Counted total</td>
              <td className="px-2 pt-3 text-right text-[15px] font-semibold tabular-nums text-white">{counted}</td>
            </tr></tfoot>
          </table>
        </div>
      )}
    </Modal>
  );
}

function Figure({ label, value }) {
  return (
    <div className="px-4 py-3">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="mt-1 text-[18px] font-semibold tabular-nums text-white">{value}</dd>
    </div>
  );
}
