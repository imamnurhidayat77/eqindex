'use client';
import { useEffect, useMemo, useState } from 'react';
import { Pagination } from './list-controls';
import { TableEmpty } from './EmptyState';
import { INP } from '../lib/tokens';

// Generic client-side datatable: text filter + pagination around any table.
// Props:
//   rows: array of row objects
//   searchKeys: keys searched by the text box (default: all string/number values)
//   placeholder: search box placeholder
//   initialPerPage, perPageOptions
//   loading, emptyText
//   thead: <tr>…</tr> header row
//   renderRow: (row, i) => <tr>…</tr>  (key must be set by caller)
//   colSpan: colspan for the empty/loading row
//   showSearch (default true), showPagination (default true)
//   rank: first column is a rank number (phone cards show it before the title)
export default function DataTable({
  rows = [],
  searchKeys = null,
  placeholder = 'Filter…',
  initialPerPage = 15,
  perPageOptions = [10, 15, 25, 50],
  loading = false,
  emptyText = 'No rows match these filters.',
  thead = null,
  renderRow = null,
  colSpan = 99,
  showSearch = true,
  showPagination = true,
  tableMinWidth = null,
  rank = false,
}) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(initialPerPage);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => {
      const vals = searchKeys
        ? searchKeys.map((k) => r?.[k])
        : Object.values(r ?? {});
      return vals.some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(s));
    });
  }, [rows, q, searchKeys]);

  useEffect(() => { setPage(1); }, [q, rows]);

  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, pages);
  const view = filtered.slice((safePage - 1) * perPage, safePage * perPage);

  return (
    <>
      {showSearch && (
        <div className="mb-3">
          <input
            value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder}
            className={`${INP} w-full max-w-[320px]`}
          />
        </div>
      )}
      <div className={`m-cards ${rank ? 'm-rank' : ''} overflow-x-auto`}>
        <table className="w-full border-collapse text-sm" style={tableMinWidth ? { minWidth: tableMinWidth } : undefined}>
          {thead && <thead>{thead}</thead>}
          <tbody>
            {view.map((r, i) => renderRow(r, i))}
            {!view.length && (
              loading ? (
                <tr><td colSpan={colSpan} className="px-2 py-4">
                  <span className="flex flex-col gap-2 py-1" aria-hidden="true" aria-label="Loading">
                    {[0, 1, 2].map((i) => <span key={i} className="sk h-3.5 w-full" />)}
                  </span>
                </td></tr>
              ) : (
                <TableEmpty
                  colSpan={colSpan}
                  title={emptyText}
                  hint="Try widening the search or clearing the filter."
                />
              )
            )}
          </tbody>
        </table>
      </div>
      {showPagination && (
        <Pagination
          page={safePage} pages={pages} setPage={setPage}
          perPage={perPage} setPerPage={setPerPage} total={filtered.length}
        />
      )}
    </>
  );
}
