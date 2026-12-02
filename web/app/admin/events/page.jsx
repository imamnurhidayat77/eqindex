'use client';
import Link from 'next/link';
import ManageTable from '../../../components/AdminTable';
import { fmtDay } from '../../../lib/dates';

// Shown statuses come from the API (dates + results). Only Cancelled is stored by hand.
const EVENT_STATUSES = ['Upcoming', 'Live', 'Awaiting results', 'Completed', 'Cancelled'];

// Seasons present in the loaded events, newest first ('2026-2027' sorts as text).
const seasonOptions = (rows) => [...new Set(rows.map((r) => r.season).filter(Boolean))]
  .sort().reverse().map((x) => ({ value: x, label: x }));

// Completed shows with results first (newest on top), then live, awaiting
// results (newest on top), upcoming (soonest on top), cancelled.
const STATUS_ORDER = ['Completed', 'Live', 'Awaiting results', 'Upcoming', 'Cancelled'];
const day = (r) => String(r.date_start || '').slice(0, 10);
function byStatusThenDate(a, b) {
  const rank = (r) => { const i = STATUS_ORDER.indexOf(r.status); return i < 0 ? STATUS_ORDER.length : i; };
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  return a.status === 'Upcoming' ? day(a).localeCompare(day(b)) : day(b).localeCompare(day(a));
}

export default function ManageEvents() {
  return (
    <ManageTable
      title="Events" singular="event" sub="Edit details or delete with full cascade (classes + rounds). Deletion is audited."
      base="events" profile={(r) => { const id = r.slug || r.id; return id ? `/events/${id}` : null; }}
      sort={byStatusThenDate}
      filters={[
        { k: 'season', label: 'Season', options: seasonOptions, match: (r, v) => r.season === v },
        { k: 'status', label: 'Status', options: EVENT_STATUSES.map((x) => ({ value: x, label: x })), match: (r, v) => r.status === v },
        { k: 'tier', label: 'Tier', options: ['Grand Prix', 'Premier', 'No Series'].map((x) => ({ value: x, label: x })), match: (r, v) => r.tier === v },
        { k: 'active', label: 'Active', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], match: (r, v) => (v === 'on') === (r.is_active !== false) },
      ]}
      columns={[
        { k: 'is_active', label: 'Active', bool: true }, { k: 'name', label: 'Event' }, { k: 'venue', label: 'Venue' },
        { k: 'date_start', label: 'Starts', render: (r) => <span className="whitespace-nowrap">{fmtDay(r.date_start)}</span> },
        { k: 'tier', label: 'Tier' }, { k: 'status', label: 'Status' },
        { k: 'round_count', label: 'Rounds', num: true },
        { k: 'id', label: 'Results', render: (r) => (
          <Link href={`/admin/events/${r.id}/results`} className="whitespace-nowrap text-[13px] text-muted no-underline hover:text-white hover:underline underline-offset-2">Edit results</Link>
        ) },
      ]}
      fields={[
        { k: 'is_active', label: 'Active', hint: 'On means open for results and visible on the site.', bool: true },
        { k: 'name', label: 'Name' }, { k: 'venue', label: 'Venue' },
        { k: 'region', label: 'Region' }, { k: 'date_start', label: 'Start date', type: 'date' },
        { k: 'date_end', label: 'End date', type: 'date' }, { k: 'arena_type', label: 'Arena type' },
        { k: 'event_kind', label: 'Kind', hint: 'Sets series multipliers. Recompute scoring after changing it.', options: ['regular', 'national_championship', 'series_final', 'islands', 'hoy', 'national_young_horse'] },
        { k: 'tier', label: 'Tier', options: ['Grand Prix', 'Premier', 'No Series'] },
        { k: 'event_type', label: 'Type', options: ['Show', 'Championship', 'League', 'Training'] },
        { k: 'status', label: 'Status', hint: 'Follows the dates and results by itself. Only Cancelled is kept as set.', options: EVENT_STATUSES },
        { k: 'image_url', label: 'Image URL', wide: true },
        { k: 'description', label: 'Description', type: 'textarea' },
      ]}
    />
  );
}
