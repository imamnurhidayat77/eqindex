// Results review (Admin → Results review): where results came from and
// which rows the review table may still touch. Pure, unit-tested.
import { classKey } from './importReview.js';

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
