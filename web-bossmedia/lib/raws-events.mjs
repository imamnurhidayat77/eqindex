// Raws event picker helpers: hide events that have not started yet (NZ
// date), search by name, venue or region, group by month, count labels.
const NZ_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' });
const MONTH = new Intl.DateTimeFormat('en-NZ', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const nzToday = (now = new Date()) => NZ_DAY.format(now); // YYYY-MM-DD

export function startedEvents(events, today = nzToday()) {
  return events.filter((e) => String(e.date_start || '').slice(0, 10) <= today && e.date_start);
}

export function filterRawsEvents(events, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return events;
  return events.filter((e) => {
    const hay = [e.name, e.venue, e.region].filter(Boolean).join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// Keeps the incoming order (newest first) and groups by start month.
export function groupByMonth(events) {
  const groups = [];
  for (const e of events) {
    const key = String(e.date_start).slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, label: MONTH.format(new Date(`${key}-01T00:00:00Z`)), events: [] };
      groups.push(g);
    }
    g.events.push(e);
  }
  return groups;
}

export const rawsCountLabel = (n) => (n > 0 ? `${n} Raw${n === 1 ? '' : 's'}` : 'No Raws yet');

export const rawsUploadHref = (eventId) => `/raws/upload?event=${encodeURIComponent(eventId)}`;

// One page of a list. Out-of-range pages clamp to the nearest real page.
export function pageOf(list, page, perPage) {
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * perPage;
  const items = list.slice(start, start + perPage);
  return { items, pages, current, from: items.length ? start + 1 : 0, to: start + items.length };
}
