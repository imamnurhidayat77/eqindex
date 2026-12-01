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
