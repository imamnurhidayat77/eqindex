// Event page helpers: readable series names, per-height numbers and
// initials for the avatar tiles.

// ESNZ calendar series codes (db/migrations/030_esnz_calendar.sql).
const SERIES_FLAGS = {
  WC: 'World Cup', PL: 'Premier League', HGP: 'Horse Grand Prix', PGP: 'Pony Grand Prix',
  YR: 'Young Rider', T: 'Tertiary Rider', J: 'Junior Rider', AR: 'Amateur Rider', PA: 'Pro Am',
  '7YO': '7 year old', '6YO': '6 year old', '5YO': '5 year old',
};
export const seriesFlagLabel = (code) => SERIES_FLAGS[code] || code;

// Rounds and clear rate per jump height (to the 5cm the class is set at).
export function heightStats(rounds) {
  const by = new Map();
  for (const r of rounds || []) {
    const h = Number(r.height_cm);
    if (!h) continue;
    const b = by.get(h) || { height_cm: h, rounds: 0, clears: 0 };
    b.rounds++;
    if (r.clear_round) b.clears++;
    by.set(h, b);
  }
  return [...by.values()].sort((a, b) => a.height_cm - b.height_cm)
    .map((b) => ({ ...b, clear_pct: b.rounds ? (100 * b.clears) / b.rounds : 0 }));
}

// Up to two letters: first and last word, skipping suffixes and brand codes
// like "NZPH" or "GNZ" at the end of horse names.
const SKIP = /^(jr|sr|ii|iii|iv|[A-Z]{2,5})$/;
export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const kept = words.length > 1 ? words.filter((w, i) => i === 0 || !SKIP.test(w.replace(/\W/g, ''))) : words;
  const first = kept[0] || '';
  const last = kept.length > 1 ? kept[kept.length - 1] : '';
  const letter = (w) => (w.match(/\p{L}|\p{N}/u) || [''])[0].toUpperCase();
  return (letter(first) + letter(last)) || '?';
}

// Shouting names ("Taupo WC - WORLD CUP ROUND 2") read as Title Case.
// Only all-caps words of 4+ letters (plus a few common short words) change,
// so codes like WC, GP, NZ, A&P stay as typed.
const SHORT_WORDS = new Set(['CUP', 'THE', 'AND', 'OF', 'DAY', 'ONE', 'TWO', 'SIX', 'TEN', 'NEW', 'BAY', 'TOP', 'END']);
export function tidyName(name) {
  return String(name || '').replace(/\p{Lu}[\p{Lu}'’]*/gu, (w) =>
    (w.length >= 4 || SHORT_WORDS.has(w)) && /\p{Lu}{2}/u.test(w) ? w[0] + w.slice(1).toLowerCase() : w);
}
