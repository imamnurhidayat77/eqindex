// Live scoring pilot: small display helpers shared by the admin console and
// the public live page. Rules (placings, times) live in the API
// (api/src/lib/liveScoring.js); this file only reads and formats.

export const FORMAT_OPTIONS = [
  { value: 'none', label: 'One round' },
  { value: 'jump_off', label: 'Jump-off (clears jump off)' },
  { value: 'two_phase', label: 'Two-phase (clears go on to Phase II)' },
];
export const SECOND_ROUND = { jump_off: 'Jump-off', two_phase: 'Phase II' };
export const STATUS_SHORT = { eliminated: 'E', retired: 'R', withdrawn: 'W' };
export const STATUS_LABEL = { finished: 'Finished', eliminated: 'Eliminated', retired: 'Retired', withdrawn: 'Withdrawn' };
// Public page refresh. Paused while the tab is hidden.
export const POLL_MS = 5000;

const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const trimNum = (v) => String(Math.round(v * 100) / 100);

// "4", "4 (+1)" with time faults, "E" for a rider who did not finish.
export function faultsText(s) {
  if (!s) return '';
  if (s.status !== 'finished') return STATUS_SHORT[s.status] || '';
  const f = n(s.faults) || 0, tf = n(s.time_faults) || 0;
  return tf ? `${trimNum(f + tf)} (${trimNum(f)}+${trimNum(tf)})` : trimNum(f);
}

export function timeText(s) {
  if (!s || s.status !== 'finished' || n(s.time_seconds) === null) return '';
  return Number(s.time_seconds).toFixed(2);
}

// Pasted start list, one rider per line: "Rider / Horse", "Rider - Horse",
// tab or comma separated (spreadsheet copy). A leading start number is dropped.
// Returns { rows, errors } so the editor can show every bad line at once.
export function parseStartList(text) {
  const rows = [], errors = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    const t = line.trim().replace(/^\d+\s*[.)]?\s+/, '');
    if (!t) return;
    const parts = t.split(/\t|\s+\/\s+|\s+[-–]\s+|\s*,\s*/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) errors.push(`Line ${i + 1}: write "Rider / Horse"`);
    else rows.push({ rider_name: parts[0], horse_name: parts.slice(1).join(' ') });
  });
  return { rows, errors };
}

// Move one row up (-1) or down (+1); returns a new array.
export function move(list, index, by) {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

export const delayText = (m) => {
  const d = Number(m) || 0;
  if (!d) return 'On time';
  const abs = Math.abs(d);
  const txt = abs >= 60 ? `${Math.floor(abs / 60)} h ${abs % 60 ? `${abs % 60} min` : ''}`.trim() : `${abs} min`;
  return d > 0 ? `Running ${txt} late` : `Running ${txt} early`;
};

// 4500 -> "NZ$45.00", 0 -> "Free".
export const money = (cents) => (Number(cents) ? `NZ$${(Number(cents) / 100).toFixed(2)}` : 'Free');

// "45" / "45.50" (dollars typed by the organiser) -> cents, '' -> null.
export function toCents(v) {
  const t = String(v ?? '').trim().replace(/^\$/, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

// "Tue 19 Jan, 5:00 pm" in NZ time, for entry open/close times.
export const nzDateTime = (iso) => new Date(iso).toLocaleString('en-NZ', {
  timeZone: 'Pacific/Auckland', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});

// Places line for a capped class: "Full", "1 place left", "12 places left", '' when uncapped.
export const placesText = (left) => (left == null ? '' : left === 0 ? 'Full' : `${left} ${left === 1 ? 'place' : 'places'} left`);

// Classes of a show as days, each with its arenas in class-number order
// (the rows come sorted by date, then class number).
export function dayArenas(classes) {
  const days = [];
  for (const c of classes) {
    let day = days[days.length - 1];
    if (!day || day.date !== c.class_date) { day = { date: c.class_date, arenas: [] }; days.push(day); }
    const ring = c.ring || '';
    let arena = day.arenas.find((a) => a.ring === ring);
    if (!arena) { arena = { ring, rows: [] }; day.arenas.push(arena); }
    arena.rows.push(c);
  }
  return days;
}

// The lowest height limit among the picked extras (casual start), or null.
export const heightLimit = (extras, picked) => extras
  .filter((x) => (x.required || picked.has(x.id)) && x.max_height_cm != null)
  .reduce((min, x) => (min == null || x.max_height_cm < min ? x.max_height_cm : min), null);

// Home "Coming up": live shows first, then soonest; entry status and live state joined by event id.
export function mergeShows(fixtures, entryShows, liveClasses, count = 6) {
  const byId = new Map();
  const add = (e, extra) => byId.set(e.id, { ...byId.get(e.id), ...e, ...extra });
  for (const e of fixtures) add(e, {});
  for (const e of entryShows) add(e, { entry: { opens_at: e.opens_at, closes_at: e.closes_at } });
  for (const c of liveClasses) {
    if (c.status !== 'live') continue;
    if (byId.has(c.event_id)) add(byId.get(c.event_id), { live: true });
    else add({ id: c.event_id, name: c.event_name, date_start: c.class_date }, { live: true });
  }
  return [...byId.values()]
    .sort((a, b) => (b.live === true) - (a.live === true) || String(a.date_start || '').localeCompare(String(b.date_start || '')))
    .slice(0, count);
}

// Entry window not open yet.
export const opensLater = (s, now = Date.now()) => !!s.entry?.opens_at && new Date(s.entry.opens_at).getTime() > now;

