'use client';
// Raws step 1: pick an event. Client-side search over the public list.
import Link from 'next/link';
import { useState } from 'react';
import { fmtRange } from '../lib/format';
import { filterRawsEvents, rawsCountLabel } from '../lib/raws-events.mjs';
import s from './RawsEventPicker.module.css';

export default function RawsEventPicker({ events }) {
  const [query, setQuery] = useState('');
  const shown = filterRawsEvents(events, query);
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
      {shown.length ? (
        <ol className={s.list}>
          {shown.map((e) => (
            <li key={e.id} className={s.item}>
              <Link href={`/raws?event_id=${e.id}`} className={s.row}>
                <span className={s.main}>
                  <strong>{e.name}</strong>
                  <small>{[fmtRange(e.date_start, e.date_end), e.venue, e.region].filter((v) => v && v !== '—').join(' · ')}</small>
                </span>
                <span className={e.raws > 0 ? s.count : `${s.count} ${s.none}`}>{rawsCountLabel(e.raws)}</span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className={s.empty}>{events.length ? `No event matches “${query.trim()}”.` : 'No events yet.'}</p>
      )}
    </section>
  );
}
