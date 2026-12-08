'use client';
// Public: classes scored live in EQIndex, yesterday to a week ahead.
// Every class of each show in one list, marked Live / Completed / Coming Soon
// (Charles 2026-12-08), refreshed while the tab is open.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { H1, BTN, badge, BADGE } from '../../lib/tokens';
import { fmtDay } from '../../lib/dates';
import { LIVE_LABELS, POLL_MS, delayText, groupByShow, liveLabelKey } from '../../lib/live.mjs';
import { FollowingPanel } from '../../components/Following';
import { hrefFor } from '../../lib/products';

const REFRESH_MS = POLL_MS * 3;
const LABEL_BADGE = { live: BADGE.green, scheduled: BADGE.gold, official: BADGE.gray };
const FILTERS = [{ key: '', label: 'All' }, { key: 'live', label: LIVE_LABELS.live }, { key: 'scheduled', label: LIVE_LABELS.scheduled }, { key: 'official', label: LIVE_LABELS.official }];

function ClassRow({ r }) {
  const late = r.status !== 'official' && r.starts_at && r.delay_minutes ? delayText(r.delay_minutes) : '';
  return (
    <li>
      <Link href={`/live/${r.id}`} className="group flex items-center gap-4 px-4 py-3.5 no-underline text-body transition-colors duration-150 hover:bg-card2">
        <span className="w-14 shrink-0 text-center">
          <span className="block font-display text-[20px] font-semibold leading-none tabular-nums text-white">{r.starts_at || '—'}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{r.name}</span>
          <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">
            {[r.ring, `${r.starters} ${r.starters === 1 ? 'rider' : 'riders'}`].filter(Boolean).join(' · ')}
          </span>
          {late && <span className="block text-[13px] text-ember">{late}</span>}
          {r.sponsor_name && <span className="block text-[12px] text-faint">presented by {r.sponsor_name}</span>}
        </span>
        <span className={badge(LABEL_BADGE[liveLabelKey(r.status)])}>{r.status === 'live' && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current align-middle" aria-hidden="true" />}{LIVE_LABELS[liveLabelKey(r.status)]}</span>
        <span aria-hidden="true" className="text-muted transition-transform duration-150 group-hover:translate-x-0.5">→</span>
      </Link>
    </li>
  );
}

function ShowSection({ show }) {
  return (
    <section aria-labelledby={`show-${show.id}`}>
      <h2 id={`show-${show.id}`} className="mb-3 font-display text-[22px] font-semibold tracking-tight text-white [overflow-wrap:anywhere]">{show.name}</h2>
      <div className="flex flex-col gap-4">
        {show.days.map((d) => (
          <div key={d.date}>
            <h3 className="mb-1 text-[13px] font-medium text-faint">{fmtDay(d.date)}</h3>
            <ul className="divide-y divide-rowline rounded-2xl border border-line bg-card">
              {d.rows.map((r) => <ClassRow key={r.id} r={r} />)}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function LiveIndex() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let stop = false;
    let timer = null;
    async function load() {
      if (document.visibilityState === 'visible') {
        try {
          const r = await fetch(`${API}/live`, { cache: 'no-store' });
          if (!r.ok) throw new Error(String(r.status));
          const j = await r.json();
          if (!stop) { setRows(j.data || []); setErr(false); }
        } catch { if (!stop) { setErr(true); setRows((x) => x || []); } }
      }
      if (!stop) timer = setTimeout(load, REFRESH_MS);
    }
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  const shown = rows ? rows.filter((r) => !status || liveLabelKey(r.status) === status) : [];
  const shows = groupByShow(shown);
  return (
    <main className="max-w-shell mx-auto flex flex-col gap-8 px-4 md:px-7 py-8">
      <div>
        <h1 className={H1}>Live results</h1>
        <p className="max-w-[60ch] text-[15px] text-muted">Every class of the show, marked Live while underway, Completed when finished and Coming Soon before the start. Placings are provisional until the officials sign a class off. Star a rider or horse to follow them.</p>
      </div>
      <FollowingPanel />
      {err && <p role="alert" className="text-[13px] text-blood">Live results could not be loaded. Retrying…</p>}
      {rows === null && <p className="text-[13px] text-muted">Loading…</p>}
      {rows?.length === 0 && !err && (
        <section className="rounded-2xl border border-line bg-card px-6 py-10 text-center">
          <h2 className="font-display text-[20px] font-semibold text-white">No classes are being scored right now</h2>
          <p className="mx-auto mt-2 max-w-[50ch] text-[14px] text-muted">Classes appear here on show days, from the first rider to the signed-off result. Check back on the day, or see which shows are coming up.</p>
          <Link href={hrefFor('/enter')} className={`${BTN} mt-5 inline-flex h-10 items-center no-underline`}>See shows taking entries</Link>
        </section>
      )}
      {rows?.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter classes by status">
          {FILTERS.map((f) => (
            <button key={f.key || 'all'} type="button" aria-pressed={status === f.key} onClick={() => setStatus(f.key)}
              className={`h-9 cursor-pointer rounded-full border px-3.5 text-[13px] transition-colors duration-150 ${status === f.key ? 'border-gold/60 bg-goldbg text-gold' : 'border-line bg-card text-muted hover:text-white'}`}>
              {f.label}
            </button>
          ))}
        </div>
      )}
      {rows?.length > 0 && shows.length === 0 && <p className="text-[14px] text-muted">No classes are marked {LIVE_LABELS[status]} right now.</p>}
      {shows.map((sh) => <ShowSection key={sh.id} show={sh} />)}
    </main>
  );
}
