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

export const rawsCountLabel = (n) => (n > 0 ? `${n} Raw${n === 1 ? '' : 's'}` : 'No Raws yet');

export const rawsUploadHref = (eventId) => `/raws/upload?event=${encodeURIComponent(eventId)}`;
