'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../lib/api';
import { CARD, H1, H2, INP, NUM, SUB, TABLE, TABLEWRAP, TD, TH } from '../../lib/tokens';
import { Pagination } from '../../components/list-controls';
import { TableEmpty } from '../../components/EmptyState';
import Fern from '../../components/Fern';
import Avatar from '../../components/Avatar';
import { DEFAULT_DIVS } from '../../lib/divisions.mjs';

const divColor = (d) => (d.key === 'gold' ? '#D8B55E' : null) || d.color || DEFAULT_DIVS.find((x) => x.key === d.key)?.color || '#6E7681';

const WORLD_CUP_KEY = 'world_cup';
const PREVIEW_COUNT = 3;

// Jump range label, e.g. Bronze (1.20–1.30m).
const divRange = (d) => {
  const lo = d.min === null || d.min === undefined ? null : Number(d.min);
  const hi = d.max === null || d.max === undefined ? null : Number(d.max);
  if (lo === null && hi === null) return '';
  if (lo === null) return `up to ${(hi / 100).toFixed(2)}m`;
  if (hi === null) return `${(lo / 100).toFixed(2)}m+`;
  return `${(lo / 100).toFixed(2)}–${(hi / 100).toFixed(2)}m`;
};

export default function Standings() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [loading, setLoading] = useState(true);

  // Table stays hidden until a division box is opened (like the series index).
  const [open, setOpen] = useState(null);
  const div = open ?? '';
  const [divs, setDivs] = useState([]);
  const [metric, setMetric] = useState('avg');

  useEffect(() => {
    fetch(`${API}/scoring/active`).then((r) => r.json()).then((j) => {
      const d = j?.data?.params?.divisions;
      // World Cup rounds are counted inside Gold by the API, so no WC card.
      setDivs((Array.isArray(d) && d.length ? d : [
        { key: 'development', label: 'Development' }, { key: 'copper', label: 'Copper' },
        { key: 'bronze', label: 'Bronze' }, { key: 'silver', label: 'Silver' },
        { key: 'gold', label: 'Gold' },
      ]).filter((x) => x.key !== WORLD_CUP_KEY).reverse());
    }).catch(() => {});
  }, []);

  // Top 3 per division on the index cards, so the page shows who leads
  // before anyone clicks.
  const [leaders, setLeaders] = useState({});
  useEffect(() => {
    if (!divs.length) return;
    let live = true;
    Promise.all(divs.map((d) => {
      const p = new URLSearchParams({ limit: String(PREVIEW_COUNT), min_rounds: '3', metric: 'avg', division: d.key });
      return fetch(`${API}/rankings/modelb/combinations?${p}`).then((r) => r.json())
        .then((j) => [d.key, j.data || []]).catch(() => [d.key, []]);
    })).then((pairs) => { if (live) setLeaders(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [divs]);

  useEffect(() => {
    if (open === null) return;
    setLoading(true);
    const p = new URLSearchParams({ limit: '500', min_rounds: '3', metric });
    if (div) p.set('division', div);
    fetch(`${API}/rankings/modelb/combinations?${p}`)
      .then((r) => r.json())
      .then((j) => { setRows(j.data || []); setPage(1); })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [open, div, metric]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((x) =>
      (x.horse || '').toLowerCase().includes(s) || (x.rider || '').toLowerCase().includes(s));
  }, [rows, q]);

  useEffect(() => { setPage(1); }, [q]);

  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, pages);
  const view = filtered.slice((safePage - 1) * perPage, safePage * perPage);

  const openDiv = open !== null ? divs.find((d) => d.key === open) : null;
  return (
    <>
      {open !== null && (
        <div className="mb-1 text-[12px] text-faint">
          <button onClick={() => setOpen(null)} className="text-muted hover:text-white bg-none border-0 p-0 text-[12px] cursor-pointer">Standings</button>
          <span className="mx-1.5">/</span>
          <span className="text-gold">{openDiv?.label || 'Division'}</span>
        </div>
      )}
      {open === null ? (
        <div className="mb-6 pt-8">
          <p className="eyebrow">Standings</p>
          <h1 className="mt-4 font-display text-[38px] font-medium leading-[0.98] text-white [letter-spacing:-0.055em] md:text-[64px]">Division leaders.</h1>
        </div>
      ) : (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <h1 className={H1}>{openDiv?.label || 'Division'}</h1>
        </div>
      )}
      <p className={SUB}>{open === null ? 'Top rider and horse combinations per division, ranked by average round score (minimum 3 rounds together). Open a division for the full list.' : metric === 'clear' ? 'Rider clear rate on each horse — min 3 rounds, rounds column shows sample size.' : 'Average round score per combination — min 3 rounds, rounds column shows sample size.'}</p>
      {open !== null && (
        <div className="flex gap-1 bg-card2 border border-line rounded p-1 overflow-x-auto w-fit mb-4">
          {[['avg', 'Average'], ['clear', 'Clear %']].map(([k, lbl]) => (
            <button key={k} onClick={() => { setMetric(k); setPage(1); }}
              className={`px-3.5 py-[7px] rounded-md text-[13px] whitespace-nowrap cursor-pointer border-0 ${metric === k ? 'bg-ink text-white font-medium shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>
              {lbl}
            </button>
          ))}
        </div>
      )}
      {open === null && (
      <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 mb-6">
        {!divs.length && Array.from({ length: 5 }, (_, i) => (
          <div key={i} aria-hidden="true" className="h-[208px] rounded-2xl border border-line bg-card animate-pulse motion-reduce:animate-none" />
        ))}
        {divs.map((d) => {
          const top = leaders[d.key];
          const lead = top?.[0];
          const c = divColor(d);
          return (
            <button key={d.key} onClick={() => { setOpen(d.key); setPage(1); }}
              className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-card text-left transition-[border-color] duration-150 hover:border-muted/40">
              <div className="flex w-full items-center justify-between gap-3 px-5 pt-5">
                <span className="flex items-center gap-2 font-display text-[17px] text-white">
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{d.label}
                </span>
                <span className="text-[13px] tabular-nums text-muted">{divRange(d)}</span>
              </div>
              {!top && <div aria-hidden="true" className="mx-5 my-4 h-[132px] rounded-xl sk" />}
              {top && !top.length && <p className="px-5 py-6 text-[13px] text-muted">No combinations with 3 rounds yet.</p>}
              {lead && (
                <div className="mx-5 mt-4 flex min-w-0 items-start gap-4 rounded-xl border border-line bg-card2 p-4">
                  <span className="hidden sm:contents"><Avatar name={lead.rider} size="lg" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-muted">Leader</div>
                    <div className="font-display text-[19px] leading-tight text-white [overflow-wrap:anywhere]">{lead.rider}</div>
                    <div className="mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-muted">
                      <Avatar name={lead.horse} kind="horse" size="xs" /><span className="truncate">{lead.horse}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-display text-[26px] leading-none tabular-nums text-gold">{Number(lead.avg_round).toFixed(1)}</div>
                    <div className="mt-1 text-[12px] text-faint">avg · {lead.rounds} rounds</div>
                  </div>
                </div>
              )}
              {top && top.length > 1 && (
                <ol className="flex w-full flex-col px-5 pt-2">
                  {top.slice(1).map((x, i) => (
                    <li key={`${x.horse_id}-${x.rider_id}`} className="flex items-center gap-3 border-t border-rowline py-2.5 first:border-0">
                      <span className="w-4 shrink-0 text-[13px] tabular-nums text-muted">{i + 2}</span>
                      <Avatar name={x.rider} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-[13px]"><span className="font-semibold text-white">{x.rider}</span><span className="text-muted"> · {x.horse}</span></span>
                      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-white">{Number(x.avg_round).toFixed(1)}</span>
                    </li>
                  ))}
                </ol>
              )}
              <span className="mt-auto px-5 pb-5 pt-3 text-[13px] text-muted transition-colors group-hover:text-white">View all combinations <span aria-hidden="true">→</span></span>
            </button>
          );
        })}
      </div>
      </>
      )}
      {open !== null && (
      <div className="mb-4 flex flex-wrap items-end gap-2.5 rounded-lg border border-line bg-card p-4">
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Horse or rider…"
            className={`${INP} w-[220px]`} /></label>
      </div>
      )}
      {open !== null && (
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr><th className={TH}>Rank</th><th className={TH}>Combination</th>
            <th className={`${TH} ${NUM}`}>{metric === 'clear' ? 'Clear %' : 'Avg'}</th><th className={`${TH} ${NUM}`}>Rounds</th>
            <th className={`${TH} ${NUM}`}>Best</th></tr></thead>
          <tbody>
            {view.map((x, i) => {
              const rank = (safePage - 1) * perPage + i + 1;
              return (
                <tr key={`${x.horse_id}-${x.rider_id}`}>
                  <td className={rank === 1 && safePage === 1 ? 'rank1' : ''}>#{rank}</td>
                  <td className={TD}>
                    <Link href={`/riders/${x.rider_slug || x.rider_id}`} className="text-white font-semibold">{x.rider}</Link><Fern kind="rider" id={x.rider_id} />
                    <span className="text-faint"> on </span>
                    <Link href={`/horses/${x.horse_slug || x.horse_id}`} className="text-white font-semibold">{x.horse}</Link><Fern kind="horse" id={x.horse_id} />
                  </td>
                  <td className={`${TD} ${NUM}`}><b className={rank === 1 && safePage === 1 ? 'text-gold' : ''}>{metric === 'clear' ? (x.clear_pct === null || x.clear_pct === undefined ? '–' : `${Number(x.clear_pct).toFixed(0)}%`) : Number(x.avg_round).toFixed(1)}</b></td>
                  <td className={`${TD} ${NUM} text-muted`}>{x.rounds}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{Number(x.best_round).toFixed(1)}</td>
                </tr>
              );
            })}
            {!view.length && (
              loading ? (
                <tr><td colSpan={5} className="px-2 py-4">
                  <span className="flex flex-col gap-2 py-1" aria-hidden="true" aria-label="Loading">
                    {[0, 1, 2].map((i) => <span key={i} className="sk h-3.5 w-full" />)}
                  </span>
                </td></tr>
              ) : (
                <TableEmpty title="No combinations match" hint="Try a different search." />
              )
            )}
          </tbody>
        </table>
        </div>
        <Pagination page={safePage} pages={pages} setPage={setPage} perPage={perPage} setPerPage={setPerPage} total={filtered.length} />
      </section>
      )}
    </>
  );
}
