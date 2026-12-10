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
export const STATUS_LABEL = { finished: 'Finished', eliminated: 'Eliminated', retired: 'Retired', withdrawn: 'Withdrawn', voided: 'Removed' };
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
// Take the item at `from` out and put it back at `to` (drag and drop).
export function moveTo(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

// Like moveTo, but rows where isFixed(row) never change place: only the other rows trade
// places among themselves. A move to a fixed row's place is ignored.
export function moveAmong(list, from, to, isFixed) {
  if (isFixed(list[from]) || isFixed(list[to])) return list;
  const slots = list.map((r, i) => i).filter((i) => !isFixed(list[i]));
  const moved = moveTo(slots.map((i) => list[i]), slots.indexOf(from), slots.indexOf(to));
  const out = [...list];
  slots.forEach((i, k) => { out[i] = moved[k]; });
  return out;
}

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

// "13:00" + 5 -> "13:05". Wraps past midnight. Bad input -> ''.
export const shiftTime = (hhmm, minutes) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return '';
  const t = (((Number(m[1]) * 60 + Number(m[2]) + (Number(minutes) || 0)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

// Short label for a delay: 0 -> "On time", 5 -> "+5 min", -10 -> "−10 min".
export const delayShort = (m) => {
  const d = Number(m) || 0;
  return d ? `${d > 0 ? '+' : '−'}${Math.abs(d)} min` : 'On time';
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

// Schedule prize line like Equipe's: "$1,000, 750, 550" (1st place first).
const dollars = (cents) => (cents / 100).toLocaleString('en-NZ', { minimumFractionDigits: cents % 100 ? 2 : 0 });
export const prizeLine = (prizes) => (prizes?.length ? `$${prizes.map(dollars).join(', ')}` : '');

// "8:30am": the time the first class of an arena starts on the schedule.
export function arenaStart(rows) {
  const first = rows.map((c) => c.starts_at).filter(Boolean).sort()[0];
  if (!first) return '';
  const [h, m] = first.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}

// Fee of one class on the entry form: the HC fee when riding HC (blank = the
// normal fee), plus the late entry fee after entries close. The API prices
// the entry again, this is only what the rider sees.
export const classFee = (c, { hc = false, lateFee = 0 } = {}) =>
  (hc && c.hc_fee_cents != null ? c.hc_fee_cents : c.entry_fee_cents) + lateFee;

// The entry form total: classes, extras (required ones always), office fee once.
export function entryTotal({ classes, picked, hc, extras, pickedExtras, settings, late }) {
  const lateFee = late ? settings?.late_fee_cents || 0 : 0;
  const chosen = classes.filter((c) => picked.has(c.id));
  if (!chosen.length) return { classes: 0, late: 0, extras: 0, office: 0, total: 0 };
  const cls = chosen.reduce((sum, c) => sum + classFee(c, { hc: hc.has(c.id) }), 0);
  const ext = extras.filter((x) => x.required || pickedExtras.has(x.id)).reduce((sum, x) => sum + x.price_cents, 0);
  const office = settings?.office_fee_cents || 0;
  const lateTotal = lateFee * chosen.length;
  return { classes: cls, late: lateTotal, extras: ext, office, total: cls + lateTotal + ext + office };
}

// Card fee added when a rider pays by card (same rule as the API's cardFeeCents).
export const cardFee = (total, settings) => (total > 0
  ? Math.ceil((total * Number(settings?.card_fee_pct || 0)) / 100) + Number(settings?.card_fee_fixed_cents || 0) : 0);

// The scratch and refund policy as short sentences for riders.
// What a rider gets back for scratching a class fee now, under the policy
// (same rule as the API's refundDue).
export function refundEstimate(feeCents, policy, at = Date.now()) {
  const closes = policy?.closes_at ? new Date(policy.closes_at).getTime() : null;
  const pct = closes === null || at < closes ? (policy?.before_pct ?? 100) : (policy?.after_pct ?? 0);
  return Math.round(((feeCents || 0) * pct) / 100);
}

export function refundLines(policy, officeFeeCents = 0) {
  if (!policy) return [];
  const say = (pct, when) => (pct >= 100 ? `Full refund of class fees if you scratch ${when}.`
    : pct <= 0 ? `No refund if you scratch ${when}.` : `${pct}% of class fees back if you scratch ${when}.`);
  const out = [say(policy.before_pct ?? 100, 'before entries close')];
  if (policy.closes_at) out.push(say(policy.after_pct ?? 0, 'after entries close'));
  if (officeFeeCents > 0) out.push('The office fee is not refunded.');
  if (policy.note) out.push(policy.note);
  return out;
}

// Home "Coming up": live shows first, then soonest; entry status and live state joined by event id.
export function mergeShows(fixtures, entryShows, liveClasses, count = 6) {
  const byId = new Map();
  const add = (e, extra) => byId.set(e.id, { ...byId.get(e.id), ...e, ...extra });
  for (const e of fixtures) add(e, {});
  for (const e of entryShows) add(e, { entry: { opens_at: e.opens_at, closes_at: e.closes_at, open_classes: e.open_classes } });
  for (const c of liveClasses) {
    if (c.status !== 'live') continue;
    if (byId.has(c.event_id)) add(byId.get(c.event_id), { live: true });
    else add({ id: c.event_id, name: c.event_name, date_start: c.class_date }, { live: true });
  }
  return [...byId.values()]
    .sort((a, b) => (b.live === true) - (a.live === true) || String(a.date_start || '').localeCompare(String(b.date_start || '')))
    .slice(0, count);
}

// One fixture's links to EQEvents (Charles 2026-12-09): online entry when
// the show takes entries there, its class live now, and whether it has any
// classes on the live page at all. Inputs are /entries/events and /live rows.
export function showLinks(eventId, entryShows = [], liveRows = []) {
  const e = entryShows.find((x) => x.id === eventId);
  const classes = liveRows.filter((r) => r.event_id === eventId);
  const now = classes.find((r) => r.status === 'live');
  return {
    entry: e ? { opens_at: e.opens_at, closes_at: e.closes_at, open_classes: e.open_classes } : null,
    live: now ? { id: now.id, name: now.name } : null,
    onLive: classes.length > 0,
  };
}

// Shows worth a card: live now or taking online entries (EQEvents home and
// the EQIndex home). mergeShows already puts live shows first.
export const liveOrEntry = (shows) => shows.filter((s) => s.entry || s.live);

// Entry window not open yet.
export const opensLater = (s, now = Date.now()) => !!s.entry?.opens_at && new Date(s.entry.opens_at).getTime() > now;


// Live index (Charles 2026-12-08): every class of a show in one list, each marked
// Live (underway), Completed (finished) or Coming Soon (before the start).
export const LIVE_LABELS = { live: 'Live', official: 'Completed', scheduled: 'Coming Soon' };
export const liveLabelKey = (status) => (status === 'live' || status === 'official' ? status : 'scheduled');

// Shows with their classes by day, in the order the API sends them (day, then
// first-rider time). A show with a class live now comes first.
export function groupByShow(rows) {
  const shows = [];
  for (const r of rows) {
    let show = shows.find((s) => s.id === r.event_id);
    if (!show) { show = { id: r.event_id, name: r.event_name, days: [], live: 0 }; shows.push(show); }
    let day = show.days[show.days.length - 1];
    if (!day || day.date !== r.class_date) { day = { date: r.class_date, rows: [] }; show.days.push(day); }
    day.rows.push(r);
    if (r.status === 'live') show.live += 1;
  }
  return shows.sort((a, b) => (b.live > 0) - (a.live > 0));
}

// "Find a rider": keeps rows whose rider or horse name contains every typed word.
export function matchesRider(row, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${row.rider_name || ''} ${row.horse_name || ''}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

// The ring a class runs in, as spectators read it (Charles 2026-12-10: two
// classes can run at once, so every live class names its ring). Matches the
// organiser programme: no ring = Main arena, a bare number = "Ring 2".
export const MAIN_ARENA = 'Main arena';
export function ringLabel(ring) {
  const r = String(ring || '').trim();
  if (!r) return MAIN_ARENA;
  return /^\d+$/.test(r) ? `Ring ${r}` : r;
}
