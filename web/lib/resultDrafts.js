// Results review (Admin → Results review): where results came from and
// which rows the review table may still touch. Pure, unit-tested.
import { classKey } from './importReview.js';
import { fmtRange } from './dates.js';

// Mirrors SOURCES in api/src/lib/resultDrafts.js.
export const SOURCE_OPTIONS = [
  { value: 'EQUIPE', label: 'Equipe' },
  { value: 'EVOEVENTS', label: 'EvoEvents' },
  { value: 'MAIN_EVENTS', label: 'Main Events' },
  { value: 'ORGANISER', label: 'Organiser file' },
  { value: 'OTHER', label: 'Other' },
];
export const sourceLabel = (v) => SOURCE_OPTIONS.find((o) => o.value === v)?.label || 'Other';

// Pre-pick the source from what the assistant read ('' = let the admin pick).
// The Main Events bookmarklet names its CSV main-events-<event>.csv.
export function guessSource(detectedType, filename) {
  const t = String(detectedType || '');
  if (/^main-events-/i.test(String(filename || ''))) return 'MAIN_EVENTS';
  if (t === 'equipe') return 'EQUIPE';
  if (t.startsWith('evoevents')) return 'EVOEVENTS';
  return '';
}

// Published classes are live and read-only, so the review table only gets
// the other rows. `at[i]` maps a table row back to its index in `records`.
export function unpublishedRows(records, published) {
  const done = new Set(published || []);
  const rows = [], at = [];
  (records || []).forEach((r, i) => {
    if (!done.has(classKey(r))) { rows.push(r); at.push(i); }
  });
  return { rows, at };
}

// Rows of the approved classes, in file order, ready for the import.
export function approvedRows(records, approved) {
  const ok = new Set(approved || []);
  return (records || []).filter((r) => ok.has(classKey(r)));
}

// "Check for problems" runs every row through a dry-run import, which takes a
// while on a big draft. The result is kept in this browser per draft, tied to
// a fingerprint of the rows it checked, so a reload shows it again. Any edit
// to a row or class changes the fingerprint and the saved check is dropped.
// Approving classes does not touch rows, so it keeps the check. Saved checks
// expire after CHECK_TTL_MS because the live data they were checked against
// (existing results, names) can change.
export const CHECK_TTL_MS = 12 * 60 * 60 * 1000;
const checkKey = (draftId) => `eqindex:draft-check:${draftId}`;

export function checkFingerprint(rows, target) {
  const s = JSON.stringify([rows, target || {}]);
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = (Math.imul(h2, 33) + c) | 0;
  }
  return `${s.length}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
}

export function saveCheck(storage, draftId, fingerprint, preview, now = Date.now()) {
  try { storage?.setItem(checkKey(draftId), JSON.stringify({ fp: fingerprint, at: now, preview })); } catch { /* full or blocked: just not kept */ }
}

export function loadCheck(storage, draftId, fingerprint, now = Date.now()) {
  try {
    const raw = storage?.getItem(checkKey(draftId));
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved.fp !== fingerprint || !(now - saved.at < CHECK_TTL_MS) || !saved.preview) {
      storage.removeItem(checkKey(draftId));
      return null;
    }
    return { ...saved.preview, checkedAt: saved.at };
  } catch { return null; }
}

export function clearCheck(storage, draftId) {
  try { storage?.removeItem(checkKey(draftId)); } catch { /* ignore */ }
}

// A draft tied to one event publishes every row to that event. Rows that
// still carry their own event columns (a CSV with an event_name but no
// date_start, say) would make the import look the event up again by name and
// fail with "row event needs date_start", so those columns are left out.
const ROW_EVENT_FIELDS = ['event_name', 'event', 'date_start', 'event_date', 'date_end'];
export function rowsForTarget(rows, target) {
  if (!target?.event_id) return rows;
  return rows.map((r) => {
    if (!ROW_EVENT_FIELDS.some((k) => k in r)) return r;
    const out = { ...r };
    for (const k of ROW_EVENT_FIELDS) delete out[k];
    return out;
  });
}

// Approved rows that failed the last check: the import skips them, so they
// must not be counted as going live.
export function failedApproved(preview, rows, approvedKeys, keyOf) {
  if (!preview || preview.stale) return 0;
  const approved = new Set(approvedKeys);
  return (preview.rows || []).filter((r) => !r.ok && rows[r.line - 1] && approved.has(keyOf(rows[r.line - 1]))).length;
}

// Target-event choices for an import: events that already started, newest
// first (the show being imported is almost always one of the last few),
// then upcoming ones, soonest first. Labels carry the full date range.
export function eventChoices(events, today) {
  const day = (e) => String(e.date_start || '').slice(0, 10);
  const past = events.filter((e) => day(e) && day(e) <= today).sort((a, b) => day(b).localeCompare(day(a)));
  const later = events.filter((e) => !day(e) || day(e) > today).sort((a, b) => day(a).localeCompare(day(b)));
  return [...past, ...later].map((e) => ({ value: e.id, label: `${e.name} · ${fmtRange(e.date_start, e.date_end)}` }));
}

// What is missing or wrong in the "New event" form, or '' when it can be sent.
export function newEventProblem({ name, date_start: start, date_end: end }) {
  if (!String(name || '').trim()) return 'New event needs a name.';
  if (!start) return 'New event needs a start date.';
  if (end && end < start) return 'The end date is before the start date.';
  return '';
}
