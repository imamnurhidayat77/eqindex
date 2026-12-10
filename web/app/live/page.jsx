'use client';
// Public live page (Charles 2026-12-10): the classes running now first, each
// naming its ring because two rings can run at once, then what is coming up.
// Finished classes sit on their own Results tab. Refreshed while open.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { H1, BTN, badge, BADGE } from '../../lib/tokens';
import { fmtDay } from '../../lib/dates';
import { POLL_MS, delayText, groupByShow, ringLabel } from '../../lib/live.mjs';
import { FollowingPanel } from '../../components/Following';
import { hrefFor } from '../../lib/products';

const REFRESH_MS = POLL_MS * 3;
const TABS = [{ key: 'live', label: 'Live' }, { key: 'results', label: 'Results' }];
const H2C = 'mb-3 font-display text-[18px] font-semibold tracking-tight text-white';

const lateText = (r) => (r.status !== 'official' && r.starts_at && r.delay_minutes ? delayText(r.delay_minutes) : '');

// One class on course now: the ring first and biggest, it is what people look for.
function LiveCard({ r }) {
  const late = lateText(r);
  return (
    <li>
      <Link href={`/live/${r.id}`} className="group flex h-full flex-col gap-2 rounded-2xl border border-line bg-card p-5 no-underline text-body transition-[border-color,transform] duration-150 hover:border-gold/40 active:scale-[0.99] motion-reduce:transition-none">
        <span className="flex items-center justify-between gap-3">
          <span className="font-display text-[22px] font-semibold leading-tight tracking-tight text-gold [overflow-wrap:anywhere]">{ringLabel(r.ring)}</span>
          <span className={badge(BADGE.green)}><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current align-middle" aria-hidden="true" />Live</span>
        </span>
        <span className="text-[17px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{r.name}</span>
        <span className="text-[13px] text-muted [overflow-wrap:anywhere]">
          {[r.event_name, r.starts_at && `started ${r.starts_at}`, `${r.starters} ${r.starters === 1 ? 'rider' : 'riders'}`].filter(Boolean).join(' · ')}
        </span>
        {late && <span className="text-[13px] text-ember">{late}</span>}
        {r.sponsor_name && <span className="text-[12px] text-faint">presented by {r.sponsor_name}</span>}
        <span className="mt-auto pt-1 text-[13px] text-muted group-hover:text-white">Scores and order of go <span aria-hidden="true">→</span></span>
      </Link>
    </li>
  );
}

function ClassRow({ r }) {
  const late = lateText(r);
  return (
    <li>
      <Link href={`/live/${r.id}`} className="group flex items-center gap-4 px-4 py-3.5 no-underline text-body transition-colors duration-150 hover:bg-card2">
        <span className="w-14 shrink-0 text-center">
          <span className="block font-display text-[20px] font-semibold leading-none tabular-nums text-white">{r.starts_at || '—'}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{r.name}</span>
          <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">
            {[ringLabel(r.ring), `${r.starters} ${r.starters === 1 ? 'rider' : 'riders'}`].filter(Boolean).join(' · ')}
          </span>
          {late && <span className="block text-[13px] text-ember">{late}</span>}
          {r.sponsor_name && <span className="block text-[12px] text-faint">presented by {r.sponsor_name}</span>}
        </span>
        {r.status === 'official' && <span className={badge(BADGE.gray)}>Final</span>}
        <span aria-hidden="true" className="text-muted transition-transform duration-150 group-hover:translate-x-0.5">→</span>
      </Link>
    </li>
  );
}

function ShowSection({ show }) {
  return (
    <section aria-labelledby={`show-${show.id}`}>
      <h3 id={`show-${show.id}`} className="mb-2 text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{show.name}</h3>
      <div className="flex flex-col gap-4">
        {show.days.map((d) => (
          <div key={d.date}>
            <h4 className="mb-1 text-[13px] font-medium text-faint">{fmtDay(d.date)}</h4>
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
  const [tab, setTab] = useState('live');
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

  const live = (rows || []).filter((r) => r.status === 'live');
  const comingUp = groupByShow((rows || []).filter((r) => r.status !== 'live' && r.status !== 'official'));
  const finished = (rows || []).filter((r) => r.status === 'official');
  const counts = { live: live.length, results: finished.length };
  return (
    <main className="max-w-shell mx-auto flex flex-col gap-8 px-4 md:px-7 py-8">
      <div>
        <h1 className={H1}>Live</h1>
        <p className="max-w-[60ch] text-[15px] text-muted">Classes on course now, with the ring each one is in. Placings are provisional until the officials sign a class off.</p>
      </div>
      <div role="tablist" aria-label="Live or results" className="flex gap-6 border-b border-line">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} aria-controls={`panel-${t.key}`} onClick={() => setTab(t.key)}
            className={`-mb-px cursor-pointer border-b-2 pb-2.5 text-[15px] font-semibold transition-colors duration-150 ${tab === t.key ? 'border-gold text-white' : 'border-transparent text-muted hover:text-white'}`}>
            {t.label}{rows && <span className="ml-1.5 text-[13px] font-normal tabular-nums text-muted">{counts[t.key]}</span>}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="text-[13px] text-blood">Live results could not be loaded. Retrying…</p>}
      {rows === null && <p className="text-[13px] text-muted" aria-busy="true">Loading…</p>}

      {rows && tab === 'live' && (
        <div role="tabpanel" id="panel-live" aria-labelledby="tab-live" className="flex flex-col gap-10">
          {live.length > 0 ? (
            <section aria-label="On course now">
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {live.map((r) => <LiveCard key={r.id} r={r} />)}
              </ul>
            </section>
          ) : (
            <section className="rounded-2xl border border-line bg-card px-6 py-10 text-center">
              <h2 className="font-display text-[20px] font-semibold text-white">Nothing is on course right now</h2>
              <p className="mx-auto mt-2 max-w-[50ch] text-[14px] text-muted">Classes show here from the first rider until the last. {comingUp.length ? 'See what is coming up below.' : 'Check back on the day.'}</p>
              {!comingUp.length && <Link href={hrefFor('/')} className={`${BTN} mt-5 inline-flex h-10 items-center no-underline`}>See shows to enter</Link>}
            </section>
          )}
          {comingUp.length > 0 && (
            <section aria-labelledby="coming-up">
              <h2 id="coming-up" className={H2C}>Coming up</h2>
              <div className="flex flex-col gap-6">{comingUp.map((sh) => <ShowSection key={sh.id} show={sh} />)}</div>
            </section>
          )}
          <FollowingPanel />
        </div>
      )}

      {rows && tab === 'results' && (
        <div role="tabpanel" id="panel-results" aria-labelledby="tab-results" className="flex flex-col gap-6">
          {finished.length === 0
            ? <p className="text-[14px] text-muted">No class has finished yet. Results show here once a class is signed off.</p>
            : groupByShow(finished).map((sh) => <ShowSection key={sh.id} show={sh} />)}
          <p className="text-[13px] text-muted">Older results and season rankings are on <a href={hrefFor('/events')} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">EQIndex</a>.</p>
        </div>
      )}
    </main>
  );
}
