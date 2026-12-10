'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../lib/api';
import { H1, INP, badge, BADGE } from '../lib/tokens';
import AdminIcon from './AdminIcon';
import { Pagination } from './list-controls';
import { EmptyState } from './EmptyState';
import DateTile from './DateTile';
import { nzDay, fmtDay, fmtRange } from '../lib/dates';
import { tidyName } from '../lib/event-highlights.mjs';
import { showLinks } from '../lib/live.mjs';
import { hrefFor } from '../lib/products';
import ShowActions from './ShowActions';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// NZ calendar day as a local Date (calendar grid math needs a Date).
const parseDay = (s) => {
  const k = nzDay(s);
  if (!k) return null;
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const eventRange = (e) => fmtRange(e.date_start, e.date_end);
const hasData = (e) =>
  Number(e.class_count || 0) > 0 || Number(e.round_count || 0) > 0 || Number(e.combo_count || 0) > 0;
const startOfToday = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };

function statusOf(e, today) {
  const s = parseDay(e.date_start);
  const en = parseDay(e.date_end) || s;
  if (s && en && s <= today && today <= en) return 'live';
  if (s && s > today) return 'upcoming';
  if (hasData(e)) return 'results';
  return 'finished';
}
const STATUS_BADGE = {
  live: BADGE.red,
  upcoming: BADGE.gold,
  results: BADGE.gray,
  finished: BADGE.gray,
};
const STATUS_LABEL = { live: 'Live now', upcoming: 'Upcoming', results: 'Results', finished: 'Finished' };

function Badges({ e, today }) {
  const st = statusOf(e, today);
  return (
    <span className={badge(STATUS_BADGE[st])}>
      {st === 'live' && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current align-middle" aria-hidden="true" />}
      {STATUS_LABEL[st]}
    </span>
  );
}

const hrefOf = (e) => `/events/${e.slug || e.id}`;
// Shows taking entries or running live on EQEvents open there, not on EQIndex.
const eqHref = (e, links) => hrefFor(links.live ? `/live/${links.live.id}` : links.entry ? `/enter/${e.id}` : '/live');
const isOnEq = (links) => !!(links && (links.entry || links.onLive));
const eqLabel = (links) => (links.live ? 'Running live now' : links.entry ? 'Taking entries' : 'Results on EQEvents');
const statLine = (e) =>
  [e.class_count ? `${e.class_count} classes` : null, e.round_count ? `${e.round_count} rounds` : null]
    .filter(Boolean).join(' · ');

function EventCard({ e, today, links }) {
  const st = statusOf(e, today);
  const eq = isOnEq(links);
  return (
    <article className="group relative isolate flex h-full gap-4 rounded-2xl border border-line bg-card p-5 transition-[border-color,background-color] duration-150 hover:border-muted/40 hover:bg-card2/40">
      <DateTile start={e.date_start} accent={st === 'live'} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-6 items-center justify-between gap-2">
          <span className="text-[13px] tabular-nums text-muted">{eventRange(e)}</span>
          {(st === 'live' || (eq && st === 'upcoming')) && <Badges e={e} today={today} />}
        </div>
        {/* The title link stretches over the whole card (after:inset-0). */}
        <Link href={eq ? eqHref(e, links) : hrefOf(e)} className="mt-1 block text-[16px] font-semibold leading-[1.3] tracking-tight text-white no-underline line-clamp-2 transition-colors group-hover:underline underline-offset-4 decoration-1 after:absolute after:inset-0 after:rounded-2xl after:content-['']">
          {tidyName(e.name)}
        </Link>
        <div className="mt-1 truncate text-[13px] text-muted">{[e.venue || 'Venue TBC', e.region].filter(Boolean).join(' · ')}</div>
        <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-[13px]">
          <span className="tabular-nums text-body">{eq ? eqLabel(links) : statLine(e) || 'No results yet'}</span>
          {eq
            ? <span className="relative z-10"><ShowActions eventId={e.id} links={links} /></span>
            : <span aria-hidden="true" className="text-muted transition-[color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:translate-x-0.5 group-hover:text-white motion-reduce:transition-none">→</span>}
        </div>
      </div>
    </article>
  );
}

function EventRow({ e, today, links }) {
  const eq = isOnEq(links);
  return (
    <article className="group flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-2 py-3.5 last:border-0 transition-colors hover:bg-white/[0.02]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Link href={eq ? eqHref(e, links) : hrefOf(e)} className="font-semibold text-[14px] text-white no-underline hover:underline underline-offset-4">{tidyName(e.name)}</Link>
          <Badges e={e} today={today} />
        </div>
        <div className="mt-1 text-[13px] text-muted">
          {eventRange(e)}{e.venue ? ` · ${e.venue}` : ''}{e.region ? `, ${e.region}` : ''}
          {statLine(e) ? ` · ${statLine(e)}` : ''}
        </div>
      </div>
      {eq && <ShowActions eventId={e.id} links={links} />}
      {!eq && <Link href={hrefOf(e)} aria-label={`${e.name} — view details`} className="shrink-0 text-[13px] font-medium text-body no-underline hover:text-white">View details <span aria-hidden="true" className="inline-block transition-transform group-hover:translate-x-1">→</span></Link>}
    </article>
  );
}

function monthCells(y, m) {
  // Weeks start Monday. Returns 6x7 grid of Dates (leading/trailing dimmed).
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(y, m, 1 - lead);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

export default function EventViews() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [mode, setMode] = useState('cards'); // cards | list | calendar
  const [eqData, setEqData] = useState({ entries: [], live: [] });
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(9);
  const [ym, setYm] = useState(() => { const t = new Date(); return { y: t.getFullYear(), m: t.getMonth() }; });
  const [sel, setSel] = useState(null); // selected day ISO (calendar)
  const today = useMemo(startOfToday, []);

  useEffect(() => {
    fetch(`${API}/events?limit=200&include_empty=1`)
      .then((r) => r.json())
      .then((j) => setRows(j.data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, []);

  // Entry and live state from EQEvents (Charles 2026-12-09, Imam 2026-12-10).
  useEffect(() => {
    const get = (path) => fetch(`${API}${path}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).then((j) => j.data || []).catch(() => []);
    Promise.all([get('/entries/events'), get('/live')]).then(([entries, live]) => setEqData({ entries, live }));
  }, []);
  const linksOf = (e) => showLinks(e.id, eqData.entries, eqData.live);

  // Shows taking entries or live on EQEvents sit above Results, soonest first (Imam 2026-12-10).
  const eqShows = useMemo(() => rows
    .filter((x) => isOnEq(showLinks(x.id, eqData.entries, eqData.live)))
    .sort((a, b) => String(a.date_start || '').localeCompare(String(b.date_start || ''))), [rows, eqData]);

  const filtered = useMemo(() => {
    // Results: events with published results that are not already shown on top.
    const onTop = new Set(eqShows.map((x) => x.id));
    const scoped = rows.filter((x) => hasData(x) && !onTop.has(x.id));
    const s = q.trim().toLowerCase();
    const hit = s ? scoped.filter((x) =>
      (x.name || '').toLowerCase().includes(s) ||
      (x.venue || '').toLowerCase().includes(s) ||
      (x.region || '').toLowerCase().includes(s)) : scoped;
    return [...hit].sort((a, b) => String(b.date_start || '').localeCompare(String(a.date_start || '')));
  }, [rows, q, eqShows]);

  // Calendar index: day ISO -> events (multi-day spans counted each day, capped).
  const byDay = useMemo(() => {
    const map = {};
    for (const e of filtered) {
      const s = parseDay(e.date_start);
      if (!s) continue;
      const en = parseDay(e.date_end) || s;
      const days = Math.min(366, Math.max(0, Math.round((en - s) / 864e5)));
      for (let i = 0; i <= days; i++) {
        const d = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i);
        const k = dayKey(d);
        (map[k] ||= []).push(e);
      }
    }
    return map;
  }, [filtered]);

  const cells = useMemo(() => monthCells(ym.y, ym.m), [ym]);
  const autoDay = useMemo(() => {
    const inMonth = cells.filter((d) => d.getMonth() === ym.m);
    const tIso = dayKey(today);
    if (inMonth.some((d) => dayKey(d) === tIso) && byDay[tIso]?.length) return tIso;
    const first = inMonth.map(dayKey).find((k) => byDay[k]?.length);
    return first || null;
  }, [cells, ym.m, byDay, today]);
  const activeDay = sel && byDay[sel] && parseDay(sel)?.getMonth?.() !== undefined
    && cells.some((d) => dayKey(d) === sel) ? sel : autoDay;
  const dayEvents = activeDay ? (byDay[activeDay] || []) : [];

  const resetPage = () => setPage(1);
  const switchMode = (m) => { setMode(m); setPage(1); setPerPage(m === 'cards' ? 9 : 10); };

  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, pages);
  const view = filtered.slice((safePage - 1) * perPage, safePage * perPage);

  const segBtn = (active) =>
    `flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold no-underline border-0 cursor-pointer transition-colors ${
      active ? 'bg-card2 text-white' : 'bg-transparent text-muted hover:text-white'}`;

  return (
    <>
      {eqShows.length > 0 && (
        <section className="mb-10" aria-labelledby="eq-shows">
          <h2 id="eq-shows" className={H1}>On EQEvents</h2>
          <p className="mb-4 text-[14px] text-muted">Shows taking entries or running live. Enter and follow them on EQEvents.</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {eqShows.map((e) => (
              <div key={e.id} className="flex min-w-0 flex-col">
                <EventCard e={e} today={today} links={linksOf(e)} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div>
        <h2 className={H1}>Results</h2>
        <p className="text-[14px] text-muted">NZ shows with published results, newest first.</p>
      </div>

      <div className="mt-4 mb-4 flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => { setQ(e.target.value); resetPage(); }}
          placeholder="Search events, venues, regions…"
          aria-label="Search events"
          className={`${INP} h-10 min-w-[220px] flex-1 sm:max-w-[420px]`} />
        <div className="ml-auto flex overflow-hidden rounded-lg border border-line bg-card" role="tablist" aria-label="View mode">
          {[['cards', 'grid', 'Cards'], ['list', 'list', 'List'], ['calendar', 'calendar', 'Calendar']].map(([v, icon, lbl]) => (
            <button key={v} role="tab" aria-selected={mode === v} onClick={() => switchMode(v)} className={segBtn(mode === v)}>
              <AdminIcon name={icon} className="w-4 h-4" />{lbl}
            </button>
          ))}
        </div>
      </div>

      {mode === 'calendar' ? (
        <section className="rounded-xl border border-line bg-card px-5 py-5 mb-6">
          <div className="mb-4 flex items-center justify-between">
            <button onClick={() => { setYm(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 })); setSel(null); }}
              aria-label="Previous month"
              className="h-9 w-9 rounded-md border border-line bg-card2 text-body hover:text-white hover:border-muted transition-colors">←</button>
            <div className="font-display text-[18px] font-semibold">{MONTHS[ym.m]} {ym.y}</div>
            <button onClick={() => { setYm(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 })); setSel(null); }}
              aria-label="Next month"
              className="h-9 w-9 rounded-md border border-line bg-card2 text-body hover:text-white hover:border-muted transition-colors">→</button>
          </div>
          <div className="grid grid-cols-7 overflow-hidden rounded-md border border-line">
            {WDAYS.map((w) => (
              <div key={w} className="border-b border-line bg-card2 px-2 py-2 text-center text-[11px] font-semibold tracking-wide text-muted">{w}</div>
            ))}
            {cells.map((d) => {
              const k = dayKey(d);
              const n = (byDay[k] || []).length;
              const inMonth = d.getMonth() === ym.m;
              const isToday = k === dayKey(today);
              const isSel = k === activeDay;
              return (
                <button key={k} onClick={() => setSel(k)} disabled={!inMonth && !n}
                  className={`min-h-[64px] border-b border-r border-line/60 px-2 py-1.5 text-left align-top transition-colors last:border-r-0
                    ${inMonth ? 'bg-ink hover:bg-card2' : 'bg-card text-faint'}
                    ${isSel ? 'outline outline-2 outline-gold -outline-offset-2 bg-goldbg/10' : ''}`}>
                  <span className={`text-[13px] tabular-nums ${isToday ? 'font-semibold text-gold' : inMonth ? 'text-body' : 'text-faint'}`}>{d.getDate()}</span>
                  {n > 0 && (
                    <span className="mt-1 block w-fit rounded-full bg-gold px-1.5 py-px text-[11px] font-semibold tabular-nums text-black">{n}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-5 border-t border-line pt-3">
            <div className="mb-2 text-[14px] font-semibold text-white">
              {activeDay ? `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][parseDay(activeDay).getDay()]} ${fmtDay(activeDay)}` : 'Select a day'}
            </div>
            {dayEvents.length ? dayEvents.map((e) => <EventRow key={e.id} e={e} today={today} links={linksOf(e)} />) : (
              <EmptyState title={loading ? 'Loading events…' : 'No events this day'} hint="Pick a highlighted date to see its events." />
            )}
          </div>
        </section>
      ) : (
        <section className={mode === 'cards' ? 'mb-6' : 'rounded-xl border border-line bg-card px-5 py-5 mb-6'}>
          {loading ? (
            <div className="flex flex-col gap-2 py-2" aria-label="Loading">
              {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="sk h-14 w-full" />)}
            </div>
          ) : view.length ? (
            mode === 'cards' ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {view.map((e, i) => (
                  <div key={e.id} className="rise flex min-w-0 flex-col" style={{ animationDelay: `${Math.min(i * 40, 240)}ms` }}>
                    <EventCard e={e} today={today} links={linksOf(e)} />
                  </div>
                ))}
              </div>
            ) : (
              <div>{view.map((e) => <EventRow key={e.id} e={e} today={today} links={linksOf(e)} />)}</div>
            )
          ) : (
            <EmptyState title="No events match your search" hint="Try a different event, venue or region — or clear the search." />
          )}
          <Pagination page={safePage} pages={pages} setPage={setPage} perPage={perPage} setPerPage={setPerPage}
            total={filtered.length} perPageOptions={mode === 'cards' ? [9, 18, 36] : [10, 25, 50]} />
        </section>
      )}
    </>
  );
}
