// Turn selected duplicate groups into merge pairs for /admin/<kind>/merge.
// A group is [{id, name, ...}] plus the id the admin chose to keep; every
// other record merges into it.

export const groupKey = (items) => items.map((x) => x.id).sort().join('|');

export function pairsFor(items, keepId) {
  const into = items.find((x) => x.id === keepId) || items[0];
  return items.filter((x) => x.id !== into.id).map((from) => ({ from, into }));
}

// groups: [{items, keepId}]. A record merges away at most once (first group
// wins). A pair whose duplicate is another pair's keeper runs after it, so
// A→B then B→C leaves everything on C.
export function planMerges(groups) {
  const seen = new Set();
  const pairs = [];
  for (const g of groups) {
    for (const p of pairsFor(g.items, g.keepId)) {
      if (seen.has(p.from.id) || p.from.id === p.into.id) continue;
      seen.add(p.from.id);
      pairs.push(p);
    }
  }
  const keepers = new Set(pairs.map((p) => p.into.id));
  return [...pairs.filter((p) => !keepers.has(p.from.id)), ...pairs.filter((p) => keepers.has(p.from.id))];
}

// Preview text for profile fields of one merge result: what the duplicate
// fills on the kept record, and where both disagree (the kept value stays).
const FIELD_LABELS = { year_of_birth: 'born', fei_id: 'FEI id', image_url: 'photo', owner_id: 'owner', damsire: 'dam sire' };
const HIDDEN_VALUES = new Set(['image_url', 'owner_id']);
const label = (f) => FIELD_LABELS[f] || f.replace(/_/g, ' ');

export function profileNotes(result) {
  const filled = Object.entries(result?.filled || {})
    .map(([f, v]) => (HIDDEN_VALUES.has(f) ? label(f) : `${label(f)} ${v}`));
  const conflicts = (result?.conflicts || [])
    .map((c) => `${label(c.field)}: keeps ${c.keep}, drops ${c.other}`);
  return { filled, conflicts };
}
