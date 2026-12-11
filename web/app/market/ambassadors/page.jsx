'use client';
// Sponsor Exchange: open ambassador briefs from brands (API GET
// /api/sponsor-exchange/briefs). Riders filter by their level and apply.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, H1, SUB } from '../../../lib/tokens';
import { fmtDay } from '../../../lib/dates';
import { LEVELS } from '../../../lib/sponsor-exchange.mjs';
import { BrandMark, briefGives, briefWho } from '../../../components/market/BriefSummary';

function BriefCard({ b }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-card p-5">
      <div className="flex items-center gap-4">
        <BrandMark b={b} size="sm" />
        <p className="min-w-0 text-[13px] text-muted [overflow-wrap:anywhere]">{b.brand_name}</p>
      </div>
      <h2 className="text-[17px] font-semibold leading-tight [overflow-wrap:anywhere]">
        <Link href={`/market/ambassadors/${b.id}`} className="text-white no-underline hover:underline">{b.title}</Link>
      </h2>
      <p className="text-[13px] text-muted">{briefWho(b)}</p>
      <p className="rounded-lg border border-gold/40 bg-goldbg px-3.5 py-2 text-[14px] text-white [overflow-wrap:anywhere]">{briefGives(b)}</p>
      <p className="mt-auto border-t border-rowline pt-3 text-[12px] text-faint">Apply by <span className="tabular-nums text-muted">{fmtDay(b.apply_by)}</span></p>
    </li>
  );
}

export default function MarketAmbassadors() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [level, setLevel] = useState('');
  useEffect(() => {
    fetch(`${API}/api/sponsor-exchange/briefs`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Briefs could not be loaded'); return j.data; })
      .then(setRows).catch((e) => { setErr(e.message); setRows([]); });
  }, []);
  // Filtering is instant on the loaded list (a season has few briefs).
  const shown = (rows || []).filter((b) => !level || b.levels.includes(level));

  return (
    <>
      <h1 className={H1}>Ambassador briefs</h1>
      <p className={`${SUB} max-w-2xl`}>Brands looking for riders to represent them. Apply with your sponsor profile: the brand sees your results card and messages you by email. Deals, gear and payments are agreed between you and the brand.</p>
      <div className="mb-4 flex max-w-full gap-1 overflow-x-auto rounded-md border border-line bg-card2 p-1 md:w-fit" role="group" aria-label="Level">
        {[['', 'All levels'], ...LEVELS].map(([k, label]) => (
          <button key={k || 'all'} type="button" aria-pressed={level === k} onClick={() => setLevel(k)}
            className={`whitespace-nowrap rounded border-0 px-3.5 py-[7px] text-[13px] transition-colors duration-150 ${level === k ? 'bg-ink font-medium text-white shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      {rows === null ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => <li key={i} className="h-60 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" />)}
        </ul>
      ) : shown.length ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{shown.map((b) => <BriefCard key={b.id} b={b} />)}</ul>
      ) : !err && (
        <section className={`${CARD} text-center`}>
          <p className="text-[15px] font-semibold text-white">{level ? 'No briefs for that level right now.' : 'No open briefs right now.'}</p>
          <p className="mt-1 text-sm text-muted">Brands post briefs during the season. <Link href="/market/briefs/new" className="text-body underline decoration-line underline-offset-4 hover:text-white">Post one for your brand</Link></p>
        </section>
      )}
    </>
  );
}
