// Official ESNZ show calendar per season (Charles' xlsx, converted to JSON in
// src/data) and the check that flags EQIndex events which differ from it.
// Pure functions: the Season admin page feeds them the season's events.

const CALENDARS = {
  '2026-2027': require('../data/esnz-calendar-2026-2027.json').shows,
};

const calendarFor = (season) => CALENDARS[season] || null;

// Words that say nothing about which show it is.
const NOISE = new Set(['show', 'the', 'and', 'of', 'a', 'p', 'ap', 'days', 'day', 'sh', 'series', 'association', 'inc']);
const words = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
  .filter((w) => w && !NOISE.has(w) && !/^\d+$/.test(w));
// Names equal once case, spacing and punctuation are ignored.
const sameName = (a, b) => String(a || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '')
  === String(b || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');

function similarity(a, b) {
  const x = new Set(words(a)), y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both += 1;
  return both / (x.size + y.size - both);
}

const DAY_MS = 86400000;
const day = (s) => Date.parse(`${String(s || '').slice(0, 10)}T00:00:00Z`);
// Date ranges that overlap, allowing one day either side (a show listed
// Fri-Sun whose results only cover Sat-Sun).
function datesNear(ev, show) {
  const s1 = day(ev.date_start), e1 = day(ev.date_end || ev.date_start);
  const s2 = day(show.date_start), e2 = day(show.date_end || show.date_start);
  return s1 <= e2 + DAY_MS && s2 <= e1 + DAY_MS;
}
const MIN_SIMILARITY = 0.25;

// events: [{id, name, date_start, date_end, external_event_id, source}]
// Returns { byEvent: Map(id → {show, issues[]}), missing: [show] }.
// issues: 'not_on_calendar' | 'name' | 'dates'
// (The calendar id is EQIndex's own link key, not an ESNZ number: a renamed
// event keeps its old one, so it is never shown as a difference.)
function compareCalendar(shows, events) {
  const byEvent = new Map();
  const taken = new Set();
  // 1. Same ESNZ id: the calendar import set it, so it is the strongest link.
  for (const ev of events) {
    const show = shows.find((s) => s.esnz_id === ev.external_event_id && !taken.has(s.esnz_id));
    if (show) { byEvent.set(ev.id, { show }); taken.add(show.esnz_id); }
  }
  // 2. The rest: dates close and names alike, best pairs first.
  const pairs = [];
  for (const ev of events) {
    if (byEvent.has(ev.id)) continue;
    for (const show of shows) {
      if (taken.has(show.esnz_id) || !datesNear(ev, show)) continue;
      const score = similarity(ev.name, show.name) + (sameName(ev.venue, show.venue) ? 0.1 : 0);
      if (score >= MIN_SIMILARITY) pairs.push({ ev, show, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const { ev, show } of pairs) {
    if (byEvent.has(ev.id) || taken.has(show.esnz_id)) continue;
    byEvent.set(ev.id, { show });
    taken.add(show.esnz_id);
  }
  for (const ev of events) {
    const hit = byEvent.get(ev.id);
    if (!hit) { byEvent.set(ev.id, { show: null, issues: ['not_on_calendar'] }); continue; }
    const { show } = hit;
    const issues = [];
    if (!sameName(ev.name, show.name)) issues.push('name');
    if (String(ev.date_start).slice(0, 10) !== show.date_start
      || String(ev.date_end || ev.date_start).slice(0, 10) !== show.date_end) issues.push('dates');
    hit.issues = issues;
  }
  return { byEvent, missing: shows.filter((s) => !taken.has(s.esnz_id)) };
}

// Pairs of events in one season that look like the same show (dates close,
// names alike): candidates for Merge events. Returns Map(id → other id).
const DUPLICATE_SIMILARITY = 0.5;
function likelyDuplicates(events) {
  const out = new Map();
  events.forEach((a, i) => events.slice(i + 1).forEach((b) => {
    if (out.has(a.id) || out.has(b.id) || !datesNear(a, b)) return;
    if (similarity(a.name, b.name) >= DUPLICATE_SIMILARITY) { out.set(a.id, b.id); out.set(b.id, a.id); }
  }));
  return out;
}

module.exports = { calendarFor, compareCalendar, likelyDuplicates, similarity, sameName };
