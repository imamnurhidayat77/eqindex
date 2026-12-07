// Event page highlights: who won what, readable series names, per-height
// numbers and the colour for a name's initials avatar.

// ESNZ calendar series codes (db/migrations/030_esnz_calendar.sql).
const SERIES_FLAGS = {
  WC: 'World Cup', PL: 'Premier League', HGP: 'Horse Grand Prix', PGP: 'Pony Grand Prix',
  YR: 'Young Rider', T: 'Tertiary Rider', J: 'Junior Rider', AR: 'Amateur Rider', PA: 'Pro Am',
  '7YO': '7 year old', '6YO': '6 year old', '5YO': '5 year old',
};
export const seriesFlagLabel = (code) => SERIES_FLAGS[code] || code;

const MAIN_CLASS_RE = /grand prix|\bgp\b|world cup|championship/i;
const height = (g) => Number(g.height_cm) || 0;

// Classes that have a winner, each with its podium (places 1-3).
export function classWinners(groups) {
  return (groups || []).flatMap((g) => {
    const podium = (g.rounds || [])
      .filter((r) => r.finish_place >= 1 && r.finish_place <= 3)
      .sort((a, b) => a.finish_place - b.finish_place);
    return podium[0]?.finish_place === 1 ? [{ group: g, podium }] : [];
  });
}

// The show's headline class: the highest class, a Grand Prix / World Cup /
// championship beating a plain class of the same height, then the bigger field.
export function featuredClass(winners) {
  const score = (w) => [height(w.group), MAIN_CLASS_RE.test(w.group.name || '') ? 1 : 0, (w.group.rounds || []).length];
  return [...(winners || [])].sort((a, b) => {
    const x = score(a); const y = score(b);
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  })[0] || null;
}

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

// Stable hue per name, so a rider keeps the same colour on every page.
export function nameHue(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}
