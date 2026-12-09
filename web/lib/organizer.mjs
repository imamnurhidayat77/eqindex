// Organiser console helpers (show workspace): programme grouping, entry
// filters, CSV export. Rules (checklist, permissions) live in the API
// (api/src/lib/organiserShow.js, lib/liveAccess.js); this file only shapes data.

// Lifecycle tabs, in the order of ESNZ spec 6.1.
export const SHOW_TABS = [
  ['overview', 'Overview'], ['build', 'Build'], ['entries', 'Entries'], ['communications', 'Communications'], ['sponsors', 'Sponsors'], ['volunteers', 'Volunteers'],
  ['run', 'Run event'], ['picksix', 'Pick Six'], ['results', 'Results'], ['finance', 'Finance'], ['close', 'Close'],
];
export const STATE_LABEL = { draft: 'Draft', published: 'Published', hidden: 'Hidden by EQEvents', closed: 'Closed' };
export const ROLE_LABEL = { scorer: 'Scorer', verifier: 'Verifier', entries: 'Entry secretary' };
export const METHOD_LABEL = { stripe: 'Card (online)', cash: 'Cash', bank: 'Bank transfer', free: 'Free' };

// Classes -> [{ day, rings: [{ ring, classes }] }] in schedule order.
export function programme(classes) {
  const days = new Map();
  for (const c of classes || []) {
    if (!days.has(c.class_date)) days.set(c.class_date, new Map());
    const rings = days.get(c.class_date);
    const ring = c.ring || 'Main arena';
    if (!rings.has(ring)) rings.set(ring, []);
    rings.get(ring).push(c);
  }
  const byTime = (a, b) => String(a.starts_at || '99').localeCompare(String(b.starts_at || '99')) || (a.class_no ?? 999) - (b.class_no ?? 999);
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, rings]) => ({
    day, rings: [...rings].sort(([a], [b]) => a.localeCompare(b)).map(([ring, list]) => ({ ring, classes: [...list].sort(byTime) })),
  }));
}

// Entry list filter: all | paid | unpaid | office | cancelled, plus a search on names, email and ref.
export function filterEntries(orders, filter = 'all', q = '') {
  const t = String(q).trim().toLowerCase();
  return (orders || []).filter((o) => {
    if (filter === 'paid' && o.status !== 'paid') return false;
    if (filter === 'unpaid' && o.status !== 'pending') return false;
    if (filter === 'cancelled' && o.status !== 'cancelled') return false;
    if (filter === 'office' && o.source !== 'office') return false;
    if (!t) return true;
    return [o.rider_name, o.horse_name, o.email, o.ref].some((v) => String(v || '').toLowerCase().includes(t));
  });
}

// A class name short enough for a chip: the rules article and the series note
// go ("Open Horse 1.20m, Art. 238.2.1" -> "Open Horse 1.20m"). The full name
// stays in the chip's title and in the CSV.
export function shortClassName(name) {
  const t = String(name || '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/,?\s*Art\.?\s*[\d.]+/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[,\s]+$/, '')
    .trim();
  return t || String(name || '');
}

// Entries still waiting for payment first (the office has to act on them), the
// rest keep their order. Cancelled entries are not waiting for anything.
export function unpaidFirst(orders) {
  return [...(orders || [])].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
}

// How many entries wait for payment and how much money that is.
export function unpaidSummary(orders) {
  const waiting = (orders || []).filter((o) => o.status === 'pending');
  return { count: waiting.length, cents: waiting.reduce((n, o) => n + (o.total_cents || 0), 0) };
}

export function entryCounts(orders) {
  const c = { all: 0, paid: 0, unpaid: 0, office: 0, cancelled: 0 };
  for (const o of orders || []) {
    c.all += 1;
    if (o.status === 'paid') c.paid += 1;
    if (o.status === 'pending') c.unpaid += 1;
    if (o.status === 'cancelled') c.cancelled += 1;
    if (o.source === 'office') c.office += 1;
  }
  return c;
}

// The first unfinished step, for "What's next".
export const nextStep = (steps) => (steps || []).find((s) => !s.done) || null;

// CSV with a header row. Cells starting with = + - @ are prefixed with ' so a
// spreadsheet never runs them as formulas (rider names come from the public).
export function toCsv(columns, rows) {
  const cell = (v) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return [columns.map(([, label]) => cell(label)).join(','), ...rows.map((r) => columns.map(([key]) => cell(typeof key === 'function' ? key(r) : r[key])).join(','))].join('\r\n');
}

// Plain amount for books and dashboards: 0 is NZ$0.00, never "Free".
export const nzd = (cents) => `NZ$${((Number(cents) || 0) / 100).toFixed(2)}`;

export const csvName =(...parts) => `${parts.filter(Boolean).join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.csv`;

// ---------- Ring mode (on the day) ----------
const ringKey = (c) => String(c.ring || '').trim().toLowerCase() || 'main arena';
export const ringName = (c) => String(c.ring || '').trim() || 'Main arena';
const bySchedule = (a, b) => String(a.starts_at || '99:99').localeCompare(String(b.starts_at || '99:99')) || (a.class_no ?? 999) - (b.class_no ?? 999);

// Rings in use on a day, in the order of their first class.
export function ringsOn(classes, day) {
  const seen = new Map();
  for (const c of [...(classes || [])].filter((x) => x.class_date === day).sort(bySchedule)) if (!seen.has(ringKey(c))) seen.set(ringKey(c), ringName(c));
  return [...seen].map(([key, name]) => ({ key, name }));
}

// Scorer list filter: free text over number, name and ring, plus an optional status.
export function filterClasses(classes, query, status) {
  const q = String(query || '').trim().toLowerCase();
  return (classes || []).filter((c) => (!status || c.status === status)
    && (!q || `${c.class_no ?? ''} ${c.name || ''} ${c.ring || ''}`.toLowerCase().includes(q)));
}

// The classes in one ring on one day, in running order.
export const ringClasses = (classes, day, key) => (classes || []).filter((c) => c.class_date === day && ringKey(c) === key).sort(bySchedule);

// The class to score now: the one running, else the next one not official.
export function classNow(list) {
  return list.find((c) => c.status === 'live') || list.find((c) => c.status !== 'official') || null;
}

// Show day to open: today (NZ) when the show runs today, else the first day.
export function dayToOpen(days, today) {
  return days.includes(today) ? today : days.find((d) => d >= today) || days[0];
}

// Real pace of a class from when first-round scores came in: the median gap
// between riders, leaving out breaks over 15 minutes. Null until there are
// at least three gaps to go on.
const BREAK_SECONDS = 900;
export function actualPace(history) {
  const firsts = new Map();
  for (const h of history || []) if (h.round === 'r1' && !firsts.has(h.entry_id)) firsts.set(h.entry_id, Date.parse(h.created_at));
  const t = [...firsts.values()].filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = t.slice(1).map((x, i) => (x - t[i]) / 1000).filter((g) => g > 0 && g <= BREAK_SECONDS).sort((a, b) => a - b);
  if (gaps.length < 3) return null;
  const mid = Math.floor(gaps.length / 2);
  return Math.round(gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2);
}

// "1:45" for 105 seconds.
export const paceText = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// Every day of the show as YYYY-MM-DD (at most 15).
const DAY_MS = 86400000;
export function showDays(start, end) {
  const out = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end || start}T00:00:00Z`) && out.length < 15; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

// Money the office can still send back: credit from scratches, never more
// than was paid, less refunds already made (same rule as the API).
export function refundableOf(o) {
  if (!o || o.status !== 'paid') return 0;
  const refunded = Number(o.refunded_cents) || 0;
  const due = (o.classes || []).reduce((s, c) => s + (c.scratched ? Number(c.refund_due_cents) || 0 : 0), 0) - refunded;
  return Math.max(0, Math.min(due, (Number(o.total_cents) || 0) - refunded));
}

// Prize money typed as "500, 300, 200" (NZ$ per place, 1st first) <-> cents.
// NaN when a value is not an amount.
export function parsePrizes(text) {
  const parts = String(text ?? '').split(/[,\s]+/).map((t) => t.trim().replace(/^\$/, '')).filter(Boolean);
  const out = [];
  for (const t of parts) {
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) return NaN;
    out.push(Math.round(n * 100));
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}
export const prizesText = (cents) => (cents || []).map((c) => String(c / 100)).join(', ');

// GST inside a GST-inclusive NZ amount (15%): 3/23 of it, same as the API.
export const gstOf = (cents) => Math.round((Number(cents) || 0) * 3 / 23);
