'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../lib/api';
import { CARD, H1, NUM, SUB, TABLE, TABLEWRAP, TD, TH } from '../../lib/tokens';
import { Pagination } from '../../components/list-controls';
import { TableEmpty } from '../../components/EmptyState';
import Fern from '../../components/Fern';

export default function Stallions() {
  const [sort, setSort] = useState('total');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      const p = new URLSearchParams({ limit: '200', sort });
      if (q.trim()) p.set('q', q.trim());
      fetch(`${API}/stallions?${p}`)
        .then((r) => r.json())
        .then((j) => { setRows(j.data || []); setPage(1); })
        .catch(() => setRows([]))
        .finally(() => setLoading(false));
    }, q ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, q]);

  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const safePage = Math.min(page, pages);
  const view = useMemo(() => rows.slice((safePage - 1) * perPage, safePage * perPage), [rows, safePage, perPage]);
  const pct = (v) => (v === null || v === undefined ? '–' : `${Number(v).toFixed(1)}%`);

  return (
    <>
      <h1 className={H1}>Stallions</h1>
      <p className={SUB}>Sire rankings by offspring performance — internal EQIndex per-round scoring (clear 10 + double 5 + placing 5–1, cap 20). Minimum 2 competing offspring to rank.</p>
      <div className="flex flex-wrap items-end gap-2.5 mb-3">
        <div className="flex gap-1 bg-card2 border border-line rounded-md p-1 overflow-x-auto w-fit">
          {[['total', 'Total points'], ['avg', 'Average / offspring']].map(([k, lbl]) => (
            <button key={k} onClick={() => { setSort(k); setPage(1); }}
              className={`px-3.5 py-[7px] rounded text-[13px] whitespace-nowrap cursor-pointer border-0 transition-colors ${sort === k ? 'bg-ink text-white font-medium shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>
              {lbl}
            </button>
          ))}
        </div>
        {loading && !!rows.length && <span className="spinner" aria-label="Refreshing" />}
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Stallion…"
            className="rounded-md border border-line bg-ink px-2.5 py-2 text-[13px] text-body placeholder:text-faint focus:border-gold/60 focus:outline-none" style={{ width: 200 }} /></label>
        <span className="ml-auto text-[12px] text-faint">Hover a column header for its definition</span>
      </div>
      <section className={CARD}>
        <div className={`m-cards m-rank ${TABLEWRAP} transition-opacity duration-150 ${loading && rows.length ? 'opacity-50' : ''}`} aria-busy={loading && rows.length > 0}>
        <table className={TABLE}>
          <thead><tr>
            <th className={TH}>#</th><th className={TH}>Stallion</th>
            <th className={`${TH} ${NUM}`}>Offspring</th>
            <th className={`${TH} ${NUM}`}>Total</th>
            <th className={`${TH} ${NUM}`}>Avg</th>
            <th className={`${TH} ${NUM}`}>Clear %</th>
            <th className={`${TH} ${NUM}`} title="Clear % under 1.20m">Clear &lt;1.20m</th>
            <th className={`${TH} ${NUM}`} title="Clear % 1.20–1.30m">Clear 1.20–1.30</th>
            <th className={`${TH} ${NUM}`} title="Clear % 1.30m and above">Clear 1.30m+</th>
            <th className={`${TH} ${NUM}`} title="% of offspring jumping 1.30m or higher">Offspring at 1.30m+</th>
            <th className={TH}>Best</th>
          </tr></thead>
          <tbody>
            {view.map((x, i) => {
              const rank = (safePage - 1) * perPage + i + 1;
              return (
                <tr key={x.stallion}>
                  <td className={rank === 1 && safePage === 1 ? 'text-gold font-semibold' : 'text-muted'}>#{rank}</td>
                  <td className={TD}><Link href={`/stallions/${encodeURIComponent(x.stallion)}`} className="text-white font-semibold">{x.stallion}</Link></td>
                  <td className={`${TD} ${NUM} text-muted`}>{x.offspring}</td>
                  <td className={`${TD} ${NUM}`}><b className={rank === 1 && safePage === 1 ? 'text-gold' : ''}>{x.total_points}</b></td>
                  <td className={`${TD} ${NUM} text-muted`}>{x.avg_per_offspring}</td>
                  <td className={`${TD} ${NUM} text-moss`}>{pct(x.clear_pct)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{pct(x.clear_u120)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{pct(x.clear_120)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{pct(x.clear_a130)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{pct(x.pct_reaching_130)}</td>
                  <td className={TD}>{x.best_place ? <span>#{x.best_place} {x.best_horse_id ? <><Link href={`/horses/${x.best_horse_id}`} className="text-muted text-[12px] hover:text-gold">{x.best_horse}</Link><Fern kind="horse" id={x.best_horse_id} /></> : <span className="text-muted text-[12px]">{x.best_horse}</span>}</span> : <span className="text-faint">—</span>}</td>
                </tr>
              );
            })}
            {!view.length && (
              loading && !rows.length ? (
                <tr><td colSpan={11} className="px-2 py-4">
                  <span className="flex flex-col gap-2 py-1" aria-hidden="true" aria-label="Loading">
                    {[0, 1, 2].map((k) => <span key={k} className="sk h-3.5 w-full" />)}
                  </span>
                </td></tr>
              ) : (
                <TableEmpty title="No stallions found" hint="Sires appear once offspring with recorded rounds exist (min 2 competing offspring)." />
              )
            )}
          </tbody>
        </table>
        </div>
        <Pagination page={safePage} pages={pages} setPage={setPage} perPage={perPage} setPerPage={setPerPage} total={rows.length} />
      </section>
    </>
  );
}
