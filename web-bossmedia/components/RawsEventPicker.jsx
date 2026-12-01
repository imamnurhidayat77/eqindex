'use client';
// Raws step 1: pick an event. Client-side search over the public list,
// grouped by month; events that have not started yet stay hidden.
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from './figma';
import {
  filterRawsEvents, groupRawsEventsByMonth, isRawsEventLive, rawsCountLabel, rawsDateBlock, startedRawsEvents,
} from '../lib/raws-events.mjs';
import s from './RawsEventPicker.module.css';

export default function RawsEventPicker({ events }) {
  const [query, setQuery] = useState('');
  const started = startedRawsEvents(events);
  const groups = groupRawsEventsByMonth(filterRawsEvents(started, query));
  return (
    <section aria-labelledby="raws-pick">
      <div className={s.bar}>
        <h2 id="raws-pick" className={s.title}>Pick an event</h2>
        <label className={s.search}>
          <span className="sr-only">Search events</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by event, venue or region" autoComplete="off" />
        </label>
      </div>
      {groups.length ? groups.map((g) => (
        <section key={g.key} className={s.month} aria-labelledby={`raws-${g.key}`}>
          <h3 id={`raws-${g.key}`} className={s.monthLabel}>{g.label}</h3>
          <ol className={s.list}>
            {g.events.map((e) => <EventRow key={e.id} event={e} />)}
          </ol>
        </section>
      )) : (
        <p className={s.empty}>{started.length ? `No event matches “${query.trim()}”.` : 'No events yet.'}</p>
      )}
    </section>
  );
}

function EventRow({ event }) {
  const { days, month } = rawsDateBlock(event);
  const place = [event.venue, event.region].filter((v) => v && v !== '—').join(' · ');
  const live = isRawsEventLive(event);
  return (
    <li className={s.item}>
      <Link href={`/raws?event_id=${event.id}`} className={s.row}>
        <span className={s.date} aria-hidden="true">
          <strong>{days}</strong>
          <small>{month}</small>
        </span>
        <span className={s.main}>
          <strong>{event.name}</strong>
          <small>
            <span className="sr-only">{`${days} ${month}. `}</span>
            {live && <span className={s.live}>Today</span>}
            {place}
          </small>
        </span>
        <span className={event.raws > 0 ? s.count : `${s.count} ${s.none}`}>{rawsCountLabel(event.raws)}</span>
        <span className={s.arrow} aria-hidden="true"><Icon name="arrow" size={16} /></span>
      </Link>
    </li>
  );
}
