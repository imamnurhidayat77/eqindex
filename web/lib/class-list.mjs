// Helpers for the class results list on the event page: order, filters,
// search and tied placings. Pure functions so they can be tested in node.

// Series badge replaces the generic type badge wherever a series exists:
// "Open" tells nothing, "Young Rider" tells everything.
const SERIES_SHORT = {
  'pro-am-series': 'Pro Am', 'five-yo-series': '5YO', 'six-yo-series': '6YO',
  'seven-yo-series': '7YO', 'pony-grand-prix-series': 'Pony GP',
  'amateur-rider-series': 'Amateur',
};
export const seriesLabel = (key) => SERIES_SHORT[key]
  || String(key || '').replace(/-series$/, '').split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

export const heightLabel = (cm) => (cm ? `${(Number(cm) / 100).toFixed(2)}m` : null);

// Age or rider category of a class: the series badge, or the class type when
// it says more than "Standard".
export function categoryOf(g) {
  if (g.series_key) return seriesLabel(g.series_key);
  if (g.class_type && g.class_type !== 'Standard') return g.class_type;
  return null;
}

// One quiet meta line for a closed class: "1.20m · Jump-off · 6YO".
export const classMeta = (g) => [heightLabel(g.height_cm), g.format, categoryOf(g)].filter(Boolean).join(' · ');

// Class number order (2, 10, 10A, 11). Classes without a number keep their
// original order after the numbered ones.
export function sortClasses(groups) {
  const num = (g) => {
    const m = String(g.class_number ?? '').match(/^\s*(\d+)\s*(.*)$/);
    return m ? [Number(m[1]), m[2]] : null;
  };
  return groups.map((g, i) => ({ g, i, n: num(g) })).sort((a, b) => {
    if (a.n && b.n) return a.n[0] - b.n[0] || a.n[1].localeCompare(b.n[1]) || a.i - b.i;
    if (a.n) return -1;
    if (b.n) return 1;
    return a.i - b.i;
  }).map((x) => x.g);
}

// Distinct values for a filter, in a sensible order.
export function filterOptions(groups) {
  const uniq = (xs) => [...new Set(xs.filter(Boolean))];
  return {
    heights: uniq(groups.map((g) => Number(g.height_cm) || null)).sort((a, b) => a - b),
    formats: uniq(groups.map((g) => g.format)).sort(),
    categories: uniq(groups.map(categoryOf)).sort(),
  };
}

const norm = (s) => String(s || '').toLowerCase();

// Rounds in a class whose rider or horse matches the search.
export const riderHorseMatches = (g, q) => (q
  ? g.rounds.filter((r) => `${norm(r.rider)} ${norm(r.horse)}`.includes(q))
  : []);

// Filters + search. q matches class number/name, rider or horse.
export function filterClasses(groups, { q = '', height = '', format = '', category = '' } = {}) {
  const s = norm(q).trim();
  return groups.filter((g) => {
    if (height && String(Number(g.height_cm) || '') !== String(height)) return false;
    if (format && g.format !== format) return false;
    if (category && categoryOf(g) !== category) return false;
    if (!s) return true;
    if (`${g.class_number || ''} ${norm(g.name)}`.includes(s)) return true;
    return riderHorseMatches(g, s).length > 0;
  });
}

// Placings shared by more than one round ("=2"), so a tie never looks like
// a duplicated row.
export function tiedPlaces(rounds) {
  const count = new Map();
  for (const r of rounds) {
    if (r.finish_place) count.set(r.finish_place, (count.get(r.finish_place) || 0) + 1);
  }
  return new Set([...count].filter(([, c]) => c > 1).map(([p]) => p));
}

// Winners of a class (all of them when 1st is shared).
export const winnersOf = (rounds) => rounds.filter((r) => r.finish_place === 1);

// "5/7 clear": clear rounds out of all rounds jumped in the class.
export const clearSummary = (rounds) => `${rounds.filter((r) => r.clear_round).length}/${rounds.length} clear`;
