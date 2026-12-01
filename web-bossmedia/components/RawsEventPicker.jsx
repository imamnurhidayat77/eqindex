'use client';
// Raws step 1: pick an event. Started events only, newest first, grouped by
// month, with search and a "with Raws" filter.
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { fmtRange } from '../lib/format';
import { filterRawsEvents, groupByMonth, pageOf, rawsCountLabel, startedEvents } from '../lib/raws-events.mjs';
import s from './RawsEventPicker.module.css';

const DAY = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', timeZone: 'UTC' });
const MON = new Intl.DateTimeFormat('en-NZ', { month: 'short', timeZone: 'UTC' });
const PER_PAGE = 12;

export default function RawsEventPicker({ events }) {
  const [query, setQuery] = useState('');
  const [onlyWithRaws, setOnlyWithRaws] = useState(false);
  const [page, setPage] = useState(1);
  const listTop = useRef(null);
  const started = useMemo(() => startedEvents(events), [events]);
  const withRaws = started.filter((e) => e.raws > 0).length;
  const shown = filterRawsEvents(onlyWithRaws ? started.filter((e) => e.raws > 0) : started, query);
  const { items, pages, current, from, to } = pageOf(shown, page, PER_PAGE);
  const groups = groupByMonth(items);
  const goTo = (n) => {
    setPage(n);
    listTop.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <section aria-labelledby="raws-pick" ref={listTop} className={s.section}>
      <div className={s.bar}>
        <h2 id="raws-pick" className={s.title}>Pick an event</h2>
        <div className={s.controls}>
          <div className={s.toggle} role="group" aria-label="Show events">
            <button type="button" aria-pressed={!onlyWithRaws} onClick={() => { setOnlyWithRaws(false); setPage(1); }}>
              All events <span>{started.length}</span>
            </button>
            <button type="button" aria-pressed={onlyWithRaws} onClick={() => { setOnlyWithRaws(true); setPage(1); }}>
              With Raws <span>{withRaws}</span>
            </button>
          </div>
          <label className={s.search}>
            <span className="sr-only">Search events</span>
            <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              placeholder="Search event, venue or region" autoComplete="off" />
          </label>
        </div>
      </div>

      {groups.length ? groups.map((g) => (
        <div key={g.key} className={s.month}>
          <h3 className={s.monthLabel}>{g.label}</h3>
          <ol className={s.grid}>
            {g.events.map((e) => (
              <li key={e.id} className={s.item}>
                <Link href={`/raws?event_id=${e.id}`} className={s.card}>
                  <span className={s.date} aria-hidden="true">
                    <strong>{DAY.format(new Date(e.date_start))}</strong>
                    <small>{MON.format(new Date(e.date_start))}</small>
                  </span>
                  <span className={s.main}>
                    <strong>{e.name}</strong>
                    <small>{[fmtRange(e.date_start, e.date_end), e.venue || e.region].filter((v) => v && v !== '—').join(' · ')}</small>
                  </span>
                  <span className={e.raws > 0 ? `${s.count} ${s.has}` : s.count}>{rawsCountLabel(e.raws)}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )) : null}
      {pages > 1 && (
        <nav className={s.pager} aria-label="Event pages">
          <span className={s.range}>{from}–{to} of {shown.length}</span>
          <div className={s.pages}>
            <button type="button" onClick={() => goTo(current - 1)} disabled={current === 1} aria-label="Previous page">←</button>
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" onClick={() => goTo(n)} aria-current={n === current ? 'page' : undefined}>{n}</button>
            ))}
            <button type="button" onClick={() => goTo(current + 1)} disabled={current === pages} aria-label="Next page">→</button>
          </div>
        </nav>
      )}
      {!groups.length && (
        <p className={s.empty}>
          {query.trim() ? `No event matches “${query.trim()}”.`
            : onlyWithRaws ? 'No event has Raws yet. Pick any event and be the first to share.' : 'No events yet.'}
        </p>
      )}
    </section>
  );
}
