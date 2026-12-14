// Horse merge profile helpers (POST /admin/horses/merge).
// merge_horse() (migration 168) copies a profile field from the duplicate
// only when the kept horse's value IS NULL. Two gaps this file closes:
//   1. A blank text value ('' or spaces) counts as filled in SQL, so a sire
//      like '' on the kept horse blocked the duplicate's real sire.
//      blankFields() finds those so the route can set them to NULL first.
//   2. When both horses have a different value the kept one wins silently.
//      profileConflicts() lists them so the preview can show the admin.

// Text columns merge_horse may fill (age, year_of_birth, owner_id are not text).
const TEXT_FIELDS = ['breed', 'gender', 'sire', 'dam', 'damsire', 'breeder', 'fei_id', 'color', 'height', 'country', 'image_url'];
// Fields worth showing when the two horses disagree.
const CONFLICT_FIELDS = ['sire', 'dam', 'damsire', 'breeder', 'year_of_birth', 'gender', 'color', 'breed', 'country', 'fei_id'];

const isBlank = (v) => v == null || String(v).trim() === '';
const same = (a, b) => String(a).trim().replace(/\s+/g, ' ').toLowerCase() === String(b).trim().replace(/\s+/g, ' ').toLowerCase();

// Text fields holding only whitespace on this horse row.
function blankFields(row) {
  return TEXT_FIELDS.filter((f) => row?.[f] != null && isBlank(row[f]));
}

// [{field, keep, other}] where both horses have a value and they differ
// (case and spacing ignored). The kept horse's value stays.
function profileConflicts(into, from) {
  return CONFLICT_FIELDS
    .filter((f) => !isBlank(into?.[f]) && !isBlank(from?.[f]) && !same(into[f], from[f]))
    .map((f) => ({ field: f, keep: into[f], other: from[f] }));
}

module.exports = { TEXT_FIELDS, blankFields, profileConflicts };
