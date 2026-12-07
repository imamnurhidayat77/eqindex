// Show and class sponsors on the web: levels and logo addresses (API migration 143).
export const TIERS = [['naming', 'Naming sponsor'], ['major', 'Major sponsor'], ['supporter', 'Supporter']];
export const TIER_LABEL = Object.fromEntries(TIERS);

// Logo URLs from the API are paths; the browser reaches the API through /api.
export const logoSrc = (url) => (url ? `/api${url}` : null);

// The show's sponsor list after a change, kept in level order (naming first).
export function orderSponsors(list) {
  const rank = { naming: 0, major: 1, supporter: 2 };
  return list.map((x, i) => ({ ...x, i })).sort((a, b) => (rank[a.tier] ?? 2) - (rank[b.tier] ?? 2) || a.i - b.i).map(({ i, ...x }) => x);
}

