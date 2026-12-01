import { STUDIO_TZ, isoDayNZ } from './studio-format.mjs';

// Raws event picker helpers: search by name, venue or region, and the
// count label on each row.
export function filterRawsEvents(events, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return events;
  return events.filter((e) => {
    const hay = [e.name, e.venue, e.region].filter(Boolean).join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// "With Raws only" filter: events that have at least one published Raw.
export const eventsWithRaws = (events) => events.filter((e) => e.raws > 0);

export const rawsCountLabel = (n) => (n > 0 ? `${n} Raw${n === 1 ? '' : 's'}` : 'No Raws yet');

export const rawsUploadHref = (eventId) => `/raws/upload?event=${encodeURIComponent(eventId)}`;

const MONTH_LABEL = { timeZone: STUDIO_TZ, month: 'long', year: 'numeric' };
const nzPart = (d, part) => new Date(d).toLocaleDateString('en-NZ', { timeZone: STUDIO_TZ, [part]: part === 'day' ? 'numeric' : 'short' });

// Only events that have started by today (NZ). Future events stay hidden until
// their first day, even if the API grace window lets them through.
export function startedRawsEvents(events, now = new Date()) {
  const today = isoDayNZ(now);
  return events.filter((e) => e.date_start && isoDayNZ(e.date_start) <= today);
}

// True while today (NZ) falls inside the event's dates.
export function isRawsEventLive(event, now = new Date()) {
  const today = isoDayNZ(now);
  return isoDayNZ(event.date_start) <= today && today <= isoDayNZ(event.date_end || event.date_start);
}

// Month sections in list order: [{ key, label, events }].
export function groupRawsEventsByMonth(events) {
  const groups = [];
  for (const e of events) {
    const key = isoDayNZ(e.date_start).slice(0, 7);
    let group = groups[groups.length - 1];
    if (group?.key !== key) {
      group = { key, label: new Date(e.date_start).toLocaleDateString('en-NZ', MONTH_LABEL), events: [] };
      groups.push(group);
    }
    group.events.push(e);
  }
  return groups;
}

// Calendar block on each row: { days: '28–29', month: 'Nov' } or, across
// months, { days: '30–2', month: 'Nov – Dec' }.
export function rawsDateBlock(event) {
  const start = event.date_start;
  const end = event.date_end || start;
  const [d1, d2] = [nzPart(start, 'day'), nzPart(end, 'day')];
  const [m1, m2] = [nzPart(start, 'month'), nzPart(end, 'month')];
  const sameDay = isoDayNZ(start) === isoDayNZ(end);
  return { days: sameDay ? d1 : `${d1}–${d2}`, month: m1 === m2 ? m1 : `${m1} – ${m2}` };
}
