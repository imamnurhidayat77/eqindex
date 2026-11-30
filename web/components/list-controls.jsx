'use client';

import { HEIGHT_BANDS, heightParams } from '../lib/heights';
import { keyOptions, FALLBACK_CATS } from '../lib/categories';
import { INP } from '../lib/tokens';
import Dropdown from './Dropdown';
import { Count } from './TableBits';

export { HEIGHT_BANDS, heightParams };

// Legacy export kept for any stray importer; new code passes `categories`
// (master rows) into FilterBar instead.
export const SERIES_CATS = FALLBACK_CATS.map((c) => c.key);

export function FilterBar({ f, set, seasons, regions, arenas, categories = null, showHeight = true, showMinStarts = true, showCategory = false }) {
  const upd = (k) => (e) => set({ ...f, [k]: e.target.value });
  const pick = (k) => (o) => set({ ...f, [k]: o.value });
  const clear = () => set({ q: '', season: '', region: '', arena: '', height: '', minStarts: '1', category: '' });
  const active = [f.q, f.season, f.region, f.arena, f.height, f.category].some(Boolean) || f.minStarts !== '1';
  return (
    <div className="mb-4 flex flex-wrap items-end gap-2.5 rounded-lg border border-line bg-card p-4">
      <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
        Search
        <input value={f.q} onChange={upd('q')} placeholder="Name…"
          className={`${INP} w-[170px] normal-case`} />
      </label>
      <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
        Season
        <Dropdown ariaLabel="Season" value={f.season} placeholder="All seasons"
          options={[{ value: '', label: 'All seasons' },
            ...seasons.map((s) => ({ value: s, label: s.replace('-', '/') }))]}
          onSelect={pick('season')} />
      </label>
      <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
        Region
        <Dropdown ariaLabel="Region" value={f.region} placeholder="All regions"
          options={[{ value: '', label: 'All regions' }, ...regions.map((r) => ({ value: r, label: r }))]}
          onSelect={pick('region')} />
      </label>
      <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
        Arena
        <Dropdown ariaLabel="Arena" value={f.arena} placeholder="All arenas"
          options={[{ value: '', label: 'All arenas' }, ...arenas.map((a) => ({ value: a, label: a }))]}
          onSelect={pick('arena')} />
      </label>
      {showHeight && (
        <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
          Height
          <Dropdown ariaLabel="Height" value={f.height}
            options={HEIGHT_BANDS.map((h) => ({ value: h.v, label: h.label }))}
            onSelect={pick('height')} />
        </label>
      )}
      {showCategory && (
        <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
          Category
          <Dropdown ariaLabel="Category" value={f.category || ''} placeholder="All categories"
            options={[{ value: '', label: 'All categories' }, ...keyOptions(categories)]}
            onSelect={pick('category')} />
        </label>
      )}
      {showMinStarts && (
        <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-faint">
          Min starts
          <Dropdown ariaLabel="Min starts" value={f.minStarts}
            options={['1', '3', '5', '10'].map((n) => ({ value: n, label: `${n}+` }))}
            onSelect={pick('minStarts')} />
        </label>
      )}
      {active && (
        <button onClick={clear} className="rounded px-2 py-2 text-[13px] text-sky hover:underline">
          Reset
        </button>
      )}
    </div>
  );
}

export function Pagination({ page, pages, setPage, perPage, setPerPage, total, perPageOptions = [10, 25, 50], variant }) {
  if (!total) return null;
  const nums = [];
  const lo = Math.max(1, Math.min(page - 2, pages - 4));
  const hi = Math.min(pages, lo + 4);
  for (let i = lo; i <= hi; i++) nums.push(i);
  // variant="input": admin console, 36px controls that match its inputs.
  const btn = variant === 'input'
    ? (active) => `h-9 min-w-[36px] rounded-md border px-2.5 text-[13px] font-medium transition-colors ${
      active ? 'border-muted/60 bg-white/[0.06] text-white' : 'border-line bg-ink text-muted hover:text-white'
    }`
    : (active) => `min-w-[32px] rounded border px-2 py-1.5 text-[13px] font-semibold ${
      active ? 'border-gold/60 bg-goldbg text-gold' : 'border-line bg-card2 text-muted hover:text-white'
    }`;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div className="text-[13px] text-muted">
        <Count n={total} one="result" /> · Page {page} of {pages}
      </div>
      <nav aria-label="Pagination" className="flex flex-wrap items-center gap-1.5">
        <Dropdown ariaLabel="Rows per page" value={String(perPage)} variant={variant === 'input' ? 'input' : undefined}
          options={perPageOptions.map((n) => ({ value: String(n), label: `${n} / page` }))}
          onSelect={(o) => { setPerPage(Number(o.value)); setPage(1); }} />
        <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page" className={btn(false) + ' disabled:opacity-40'}>‹</button>
        {nums.map((n) => (
          <button key={n} onClick={() => setPage(n)} aria-current={n === page ? 'page' : undefined}
            className={`${btn(n === page)} ${Math.abs(n - page) > 1 ? 'hidden sm:inline-block' : ''}`}>{n}</button>
        ))}
        <button disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page" className={btn(false) + ' disabled:opacity-40'}>›</button>
      </nav>
    </div>
  );
}
