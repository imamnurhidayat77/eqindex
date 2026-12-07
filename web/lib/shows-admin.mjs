// Admin views of organiser shows (Admin > Live shows, EQEvents admin Overview).
// A show row comes from GET /admin/live/shows.

export const SHOW_FILTERS = {
  all: () => true,
  live: (s) => s.live_classes > 0,
  upcoming: (s, today) => s.date_end >= today && s.state === 'published',
  draft: (s) => s.state === 'draft',
  past: (s, today) => s.date_end < today || s.state === 'closed',
};

export const showsIn = (shows, filter, today) => (shows || []).filter((s) => SHOW_FILTERS[filter](s, today));

// Headline numbers and the next shows to keep an eye on (running first, then by date).
export function showsSummary(shows, today, limit = 6) {
  const live = showsIn(shows, 'live', today);
  const upcoming = showsIn(shows, 'upcoming', today);
  const next = [...new Set([...live, ...upcoming])]
    .sort((a, b) => (b.live_classes > 0) - (a.live_classes > 0) || String(a.date_start).localeCompare(String(b.date_start)));
  return {
    live: live.length,
    upcoming: upcoming.length,
    drafts: showsIn(shows, 'draft', today).length,
    paidEntries: upcoming.reduce((t, s) => t + (Number(s.paid_entries) || 0), 0),
    next: next.slice(0, limit),
  };
}
