// Results review before publishing (migration 127). Pure helpers for the
// draft routes: input checks, class keys and the approval rules. No DB here
// so every rule is unit-tested (result-drafts.test.mjs).
const { parseCsv } = require('./assist');

const SOURCES = ['EQUIPE', 'EVOEVENTS', 'MAIN_EVENTS', 'ORGANISER', 'OTHER'];
const MAX_ROWS = 5000;
const MAX_KEY = 64;
const MAX_TEXT = 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class DraftError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

// One class of a draft: original title + date. Same key the web review
// table groups by (web/lib/importReview.js reviewGroups), so an approval
// made in the browser maps to exactly these rows.
function classKey(r) {
  return `${r.class_raw || r.class_name || ''}|${r.class_date || ''}`;
}

// CSV headers the import accepts under other names, renamed to the names
// the review table edits (it reads class_name, rider_name, horse_name …).
const CSV_ALIASES = {
  class: 'class_name', rider: 'rider_name', horse: 'horse_name',
  place: 'placing', finish_place: 'placing', date: 'class_date',
  jump_faults: 'faults', time_seconds: 'time',
};
function csvToRecords(text) {
  const grid = parseCsv(String(text || '').trim());
  if (grid.length < 2) throw new DraftError('CSV needs a header row and at least one result');
  const head = grid[0].map((h) => {
    const k = String(h).trim().toLowerCase().replace(/\s+/g, '_');
    return CSV_ALIASES[k] || k;
  });
  return grid.slice(1)
    .filter((row) => row.some((v) => String(v).trim() !== ''))
    .map((row) => Object.fromEntries(head.map((k, i) => [k, row[i] ?? '']).filter(([k, v]) => k && v !== '')));
}

const isCell = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
// Trust boundary: records are stored and later sent to the import as is,
// so only flat rows of plain values (plus string lists such as
// `ungrounded`) are accepted, with size caps.
function cleanRecords(records) {
  if (!Array.isArray(records) || !records.length) throw new DraftError('No results to save');
  if (records.length > MAX_ROWS) throw new DraftError(`Too many rows (max ${MAX_ROWS} per draft)`);
  return records.map((r, i) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw new DraftError(`Row ${i + 1} is not a result row`);
    const out = {};
    for (const [k, v] of Object.entries(r)) {
      if (k.length > MAX_KEY) throw new DraftError(`Row ${i + 1} has a field name that is too long`);
      const ok = isCell(v) || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
      if (!ok) throw new DraftError(`Row ${i + 1}, field ${k}: only plain values are allowed`);
      if (typeof v === 'string' && v.length > MAX_TEXT) throw new DraftError(`Row ${i + 1}, field ${k} is too long`);
      out[k] = v;
    }
    if (!String(out.class_name || '').trim()) throw new DraftError(`Row ${i + 1} has no class name`);
    if (!String(out.rider_name || '').trim() || !String(out.horse_name || '').trim()) {
      throw new DraftError(`Row ${i + 1} needs a rider and a horse`);
    }
    return out;
  });
}

const hasOwnEvent = (r) => String(r.event_name || '').trim() && DATE_RE.test(String(r.date_start || ''));
// Target event: an existing id, a new event the publish will create, or
// none when every row names its own event (multi-show files).
function cleanTarget({ event_id, event }, records = []) {
  if (!event_id && !event && records.length && records.every(hasOwnEvent)) return { event_id: null, event: null };
  if (event_id) {
    if (typeof event_id !== 'string' || !UUID_RE.test(event_id)) throw new DraftError('event_id must be a UUID');
    return { event_id, event: null };
  }
  if (!event || typeof event !== 'object') throw new DraftError('Pick the event these results belong to');
  const name = String(event.name || '').trim();
  const dateStart = String(event.date_start || '');
  if (!name || name.length > 200) throw new DraftError('New event needs a name (max 200 characters)');
  if (!DATE_RE.test(dateStart)) throw new DraftError('New event needs a start date');
  const dateEnd = DATE_RE.test(String(event.date_end || '')) ? event.date_end : dateStart;
  const out = { name, date_start: dateStart, date_end: dateEnd };
  for (const k of ['venue', 'region', 'arena_type']) {
    const v = String(event[k] || '').trim().slice(0, 200);
    if (v) out[k] = v;
  }
  return { event_id: null, event: out };
}

const cleanSource = (s) => (SOURCES.includes(s) ? s : 'OTHER');

// Rows of each class, serialised, to see which classes an edit changed.
// Keys are sorted: Postgres JSONB returns them in its own order.
const rowText = (r) => JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]));
function classSnapshots(records) {
  const out = new Map();
  for (const r of records) {
    const k = classKey(r);
    out.set(k, `${out.get(k) || ''}${rowText(r)}\n`);
  }
  return out;
}

// Saving an edit: an approval stays only while its class is unchanged
// (an approval means "these exact rows are right"). Published classes are
// live already, so their rows may not change at all.
function nextApprovals(oldRecords, newRecords, wanted, published) {
  const before = classSnapshots(oldRecords);
  const after = classSnapshots(newRecords);
  for (const k of published) {
    if (before.get(k) !== after.get(k)) throw new DraftError('A published class cannot be edited here. Edit it under Admin > Classes.');
  }
  const pub = new Set(published);
  return [...new Set(wanted || [])].filter((k) => typeof k === 'string' && after.has(k) && !pub.has(k)
    && before.get(k) === after.get(k));
}

// Approving / skipping without editing: only real, unpublished classes.
// `exclude` keeps a class out of the list (approved and skipped never overlap).
function cleanApproved(records, wanted, published, exclude = []) {
  const keys = new Set(records.map(classKey));
  const out = new Set([...published, ...exclude]);
  return [...new Set(wanted || [])].filter((k) => typeof k === 'string' && keys.has(k) && !out.has(k));
}

// Done once every class is either live or skipped, and at least one is live.
function draftStatus(records, published, skipped) {
  const settled = new Set([...published, ...skipped]);
  const all = new Set(records.map(classKey));
  return published.length && [...all].every((k) => settled.has(k)) ? 'published' : 'open';
}

// Marking classes published after the import ran. Only approved classes;
// the draft is done once every class is published.
function markPublished(records, approved, published, keys, skipped = []) {
  const ok = new Set(approved);
  const add = [...new Set(keys || [])].filter((k) => ok.has(k));
  if (!add.length) throw new DraftError('Nothing approved to mark as published');
  const nextPublished = [...new Set([...published, ...add])];
  const nextApproved = approved.filter((k) => !add.includes(k));
  return { approved: nextApproved, published: nextPublished, status: draftStatus(records, nextPublished, skipped) };
}

// Classes a reviewer marked Don't publish, one entry per class with its
// name, date and row count, so the event's Edit results page can list them.
function skippedClasses(records, skipped) {
  const want = new Set(skipped || []);
  const out = new Map();
  for (const r of records || []) {
    const key = classKey(r);
    if (!want.has(key)) continue;
    const c = out.get(key) || { key, class_name: r.class_name, class_date: r.class_date || null, rows: 0 };
    c.rows += 1;
    out.set(key, c);
  }
  return [...out.values()];
}

// Taking classes back out of Don't publish. The draft opens again if it was
// done, since those classes still have to be approved and published.
function unskip(skipped, keys) {
  if (!Array.isArray(keys) || !keys.length) throw new DraftError('Pick at least one class');
  const take = new Set(keys.map(String));
  const nextSkipped = (skipped || []).filter((k) => !take.has(k));
  if (nextSkipped.length === (skipped || []).length) throw new DraftError('Those classes are not marked Don\'t publish');
  return { skipped: nextSkipped, status: 'open' };
}

module.exports = {
  SOURCES, MAX_ROWS, DraftError, UUID_RE,
  classKey, csvToRecords, cleanRecords, cleanTarget, cleanSource, nextApprovals, cleanApproved, draftStatus, markPublished,
  skippedClasses, unskip,
};
