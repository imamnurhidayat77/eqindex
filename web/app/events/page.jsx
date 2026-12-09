'use client';
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { API } from '../../lib/api';
import { CARD, H1, SUB, TABLE, TD, TH } from '../../lib/tokens';
import { FilterBar, Pagination } from '../../components/list-controls';
import { TableEmpty } from '../../components/EmptyState';
import { useSeason } from '../../components/global';
import { fmtRange, sortEventsByDate } from '../../lib/dates';
import { showLinks } from '../../lib/live.mjs';
import ShowActions from '../../components/ShowActions';

const DEF = { q: '', season: '', region: '', arena: '', height: '', minStarts: '1' };

export default function Events() {
  const [f, setF] = useState(DEF);
  const [state, setState] = useState('finished'); // finished | upcoming | all
  const { season: gSeason } = useSeason();
  useEffect(() => { setF((prev) => ({ ...prev, season: gSeason })); }, [gSeason]);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const p = new URLSearchParams({ limit: '100' });
    if (state === 'finished') p.set('finished', '1');
    else if (state === 'upcoming') p.set('upcoming', '1');
    else p.set('include_empty', '1');
    if (f.season) p.set('season', f.season);
    if (f.region) p.set('region', f.region);
    if (f.arena) p.set('arena', f.arena);
    fetch(`${API}/events?${p}`)
      .then((r) => r.json())
      .then((j) => { setRows(j.data || []); setPage(1); })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [f.season, f.region, f.arena, state]);

  const [full, setFull] = useState([]);
  useEffect(() => {
    fetch(`${API}/events?limit=100&has_data=1`).then((r) => r.json()).then((j) => setFull(j.data || [])).catch(() => {});
  }, []);
  // Entry and live state from EQEvents, so a fixture can be entered or
  // followed live from here (Charles 2026-12-09).
  const [eq, setEq] = useState({ entries: [], live: [] });
  useEffect(() => {
    const get = (path) => fetch(`${API}${path}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).then((j) => j.data || []).catch(() => []);
    Promise.all([get('/entries/events'), get('/live')]).then(([entries, live]) => setEq({ entries, live }));
  }, []);
  const pools = useMemo(() => {
    const uniq = (k) => [...new Set(full.map((x) => x[k]).filter(Boolean))].sort();
    return { seasons: uniq('season'), regions: uniq('region'), arenas: uniq('arena_type') };
  }, [full]);

  const filtered = useMemo(() => {
    // Safety net matching the active tab (backend already filters).
    const scoped = state === 'upcoming'
      ? rows.filter((x) => !x.date_start || new Date(x.date_start) > new Date())
      : state === 'all'
        ? rows
        : rows.filter(
          (x) => Number(x.class_count || 0) > 0 || Number(x.round_count || 0) > 0 || Number(x.combo_count || 0) > 0
        );
    const q = f.q.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((x) =>
      (x.name || '').toLowerCase().includes(q) || (x.venue || '').toLowerCase().includes(q));
  }, [rows, f.q, state]);

  useEffect(() => { setPage(1); }, [f.q]);

  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, pages);
  const seasonLabel = (s) => (s || '').includes('-') ? (s || '').replace('-', '/') : (s || '—');
  const ordered = sortEventsByDate(filtered, state === 'upcoming');
  const view = ordered.slice((safePage - 1) * perPage, safePage * perPage);
  const seasonCount = (s) => ordered.filter((y) => y.season === s).length;
  const linksOf = (x) => showLinks(x.id, eq.entries, eq.live);
  // The column shows only when a listed show can be entered or followed live.
  const showEq = view.some((x) => { const l = linksOf(x); return l.entry || l.onLive; });
  const cols = showEq ? 7 : 6;

  return (
    <>
      <h1 className={H1}>Events</h1>
      <p className={SUB}>NZ circuit events, {state === 'upcoming' ? 'soonest first' : 'newest first'}.</p>
      <div className="flex gap-1.5 mb-3">
        {[['finished', 'Finished'], ['upcoming', 'Upcoming'], ['all', 'All']].map(([v, lbl]) => (
          <button key={v} onClick={() => { setState(v); setPage(1); }}
            className={`text-[13px] font-semibold no-underline px-3 py-1.5 rounded-full border ${state === v ? 'bg-goldbg text-gold border-gold/50' : 'text-muted border-line hover:text-white'}`}>{lbl}</button>
        ))}
      </div>
      <FilterBar f={f} set={setF} seasons={pools.seasons} regions={pools.regions} arenas={pools.arenas} showHeight={false} showMinStarts={false} />
      <section className={CARD}>
        <div className="m-cards overflow-x-auto">
        <table className={TABLE}>
          <thead><tr><th className={TH}>Event</th><th className={TH}>Venue</th><th className={TH}>Dates</th><th className={TH}>Season</th><th className={TH}>Classes</th><th className={TH}>Rounds</th>{showEq && <th className={TH}><span className="sr-only">Enter or follow live</span></th>}</tr></thead>
          <tbody>
            {view.map((x, i) => {
              const showHeader = i === 0 || view[i - 1].season !== x.season;
              return (
                <Fragment key={x.id}>
                  {showHeader && (
                    <tr key={`s-${x.season || 'none'}-${i}`}>
                      <td colSpan={cols} className="px-2 pt-3 pb-1.5">
                        <span className="inline-flex items-center gap-2 rounded-full bg-goldbg px-3 py-1 text-[12px] font-semibold text-gold">
                          Season {seasonLabel(x.season)}
                        </span>
                        <span className="ml-2 text-[12px] text-faint">{seasonCount(x.season)} event{seasonCount(x.season) === 1 ? '' : 's'}</span>
                      </td>
                    </tr>
                  )}
                  <tr key={x.id}>
                    <td className={TD}><Link className="text-body no-underline hover:text-white" href={`/events/${x.slug || x.id}`}>{x.name}</Link></td>
                    <td className={TD}>{x.venue}</td>
                    <td className={TD}>{fmtRange(x.date_start, x.date_end)}</td>
                    <td className={TD}><span className="text-gold font-semibold">{seasonLabel(x.season)}</span></td><td className={TD}>{x.class_count}</td><td className={TD}>{x.round_count}</td>
                    {showEq && <td className={TD}><ShowActions eventId={x.id} links={linksOf(x)} /></td>}
                  </tr>
                </Fragment>
              );
            })}
            {!view.length && (
              loading ? (
                <tr><td colSpan={cols} className="px-2 py-4">
                  <span className="flex flex-col gap-2 py-1" aria-hidden="true" aria-label="Loading">
                    {[0, 1, 2].map((i) => <span key={i} className="sk h-3.5 w-full" />)}
                  </span>
                </td></tr>
              ) : (
                <TableEmpty title="No events match these filters" hint="Try widening the season, region or search — or reset the filters." />
              )
            )}
          </tbody>
        </table>
        </div>
        <Pagination page={safePage} pages={pages} setPage={setPage} perPage={perPage} setPerPage={setPerPage} total={filtered.length} />
      </section>
    </>
  );
}
