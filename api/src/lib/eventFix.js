// Pure parts of the Season page fixes (routes/season.js): which event
// columns a merge copies, and how a published draft goes back to review.

// What the admin can choose to take from the event that goes away.
const MERGE_PART_COLUMNS = {
  name: ['name'],
  dates: ['date_start', 'date_end', 'season'],
  venue: ['venue', 'venue_id', 'venue_country', 'region'],
  // The calendar link: ESNZ ids, tier, series flags and the public URL.
  esnz: ['source', 'external_show_id', 'external_event_id', 'tier', 'series_flags', 'slug'],
};
const MERGE_PARTS = Object.keys(MERGE_PART_COLUMNS);
// Copied only when the kept event has nothing there.
const FILL_COLUMNS = ['tier', 'region', 'venue_id', 'arena_type', 'description', 'image_url', 'organizer_id', 'upload_code'];
const empty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

// Columns to set on `into`: {column: value}. Only values that change.
function mergeFields(from, into, take) {
  const out = {};
  for (const part of take) for (const c of MERGE_PART_COLUMNS[part] || []) out[c] = from[c];
  for (const c of FILL_COLUMNS) if (!(c in out) && empty(into[c]) && !empty(from[c])) out[c] = from[c];
  for (const c of Object.keys(out)) {
    if (JSON.stringify(out[c]) === JSON.stringify(into[c])) delete out[c];
  }
  return out;
}

// A published draft back in review: its published classes are approved
// again (not the ones marked Don't publish), and rows that pointed at a class
// the undo removed lose that link so publishing makes the class again.
// aliveClassIds: Set of class ids that still exist.
function reopenedDraft(draft, aliveClassIds) {
  const skipped = new Set(draft.skipped || []);
  const approved = [...new Set([...(draft.approved || []), ...(draft.published || [])])].filter((k) => !skipped.has(k));
  const records = (draft.records || []).map((r) => {
    if (!r.class_id || aliveClassIds.has(String(r.class_id))) return r;
    const { class_id: _gone, ...rest } = r;
    return rest;
  });
  return { approved, records };
}

module.exports = { MERGE_PARTS, MERGE_PART_COLUMNS, mergeFields, reopenedDraft };
