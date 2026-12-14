// Built-in class-name → series_key suggestions.
//
// Grounded in prod classes that already carry keys (e.g. 'Treadlite Premium
// Arenas Young Rider Series …' → young-rider-series). Conservative by design:
// ambiguous names (Main-Events, HOYQ, equitation, futurity, regional series
// with no vocab key) return null — those surface as "verify" instead.
// Mirror: ingest/series_keys.py — keep the two in sync.
const RULES = [
  // FEI Jumping World Cup NZ League qualifiers/final (own scoring, migration 128).
  // First: WC classes are often also called a Grand Prix.
  [/world\s*cup/, 'world-cup-series'],
  // "Grand Prox" and "Grad Prix" are typos seen live (SCNO, Southern Canterbury 2026).
  [/pony\s*gran?d\s*pr[io]x/, 'pony-grand-prix-series'],
  [/\bgran?d\s*pr[io]x\b/, 'grand-prix-series'],
  [/young\s*rider/, 'young-rider-series'],
  [/junior\s*rider/, 'junior-rider-series'],
  // "Pro Am", "Pro-Am", "Pro Amateur", "Pro-Amateur" (2026-27 class names)
  [/\bpro[-\s]?am(?:ateur)?\b/, 'pro-am-series'],
  // Amateur Rider series only: "Junior/Amateur", "Junior - Amateur" (EquiLise
  // South Island series) and "Global Amateur Tour" are other series.
  [/(?<!junior\s*[-/]?\s*)amateur(?!\s*tour)/, 'amateur-rider-series'],
  [/\btertiary\b/, 'tertiary-series'],
  [/premier\s*league/, 'premier-league-series'],
];

// "Young Horse Series", "Breeding", and the breeders' series ("NZPH 7 Year Old Breeders Series")
// Also Equipe's plain "6 year old horses 1.20m" (no "young horse" in the title).
// "6 Yr Old" (NZ Warmblood Assn class, SCNO 2026) counts as an age too.
const YOUNG_HORSE = /young\s*horse|breed(?:ing|ers?)|\b[567][-\s]*(?:y\.?o\.?|y(?:ea)?rs?\.?[-\s]*old)[-\s]*horses?\b/;
const YOUNG_AGE = /\b([567])[-\s]*(?:y\.?o\.?|y(?:ea)?rs?\.?[-\s]*old)\b/;
const YOUNG_SERIES = { 5: 'five-yo-series', 6: 'six-yo-series', 7: 'seven-yo-series' };

// Mentions a series-like concept but with no confident mapping — needs a
// human verdict (set a key or confirm non-series), never silent.
// The organiser says the class is not a series leg, whatever series words the
// name has: "Young Rider 1.35m - Article 238.2.2 (Non ESNZ Series)" (Equipe,
// Takapoto WC Round 1 2026).
const NOT_SERIES = /\bnon[-\s]*(?:esnz[-\s]*)?series\b|\bnot\s+(?:an?\s+)?(?:esnz\s+)?series\b|\bno\s+series\b/i;

const LIKE = /series|grand\s*pr[io]x|mini\s*prix|pro[-\s]?am|young\s*rider|junior\s*rider|amateur|tertiary|premier\s*league|young\s*horse|breed(?:ing|ers?)|futurity|equitation|hoyq|top of the south|main-event/i;

function suggestSeriesKey(className) {
  const n = String(className || '').toLowerCase();
  if (!n || NOT_SERIES.test(n)) return null;
  // Show-hunter national series (HOYQ / equitation / "National Series") share
  // words like "amateur"/"junior" but belong to a different sport — never map.
  if (/hoyq|equitation|hunter|\bnational\s*series\b/.test(n)) return null;
  for (const [re, key] of RULES) {
    if (re.test(n)) return key;
  }
  if (YOUNG_HORSE.test(n) && !/futurity/.test(n)) {
    const m = n.match(YOUNG_AGE);
    if (m) return YOUNG_SERIES[m[1]];
  }
  return null;
}

function seriesLike(className) {
  const n = String(className || '');
  return LIKE.test(n) && !NOT_SERIES.test(n);
}

// Fill empty series_key from the class name. Returns {tagged, verify} where
// verify lists distinct class names that look series-like but matched nothing.
function autoTagRecords(records) {
  let tagged = 0;
  const verifySet = new Map();
  for (const r of records || []) {
    if (r.series_key) continue;
    // Match on the original title (cleaned names lose sponsor words some
    // series rely on), report the cleaned name the class is saved under.
    const title = r.class_raw || r.class_name;
    const s = suggestSeriesKey(title);
    if (s) {
      r.series_key = s;
      r.series_suggested = true;
      tagged++;
    } else if (seriesLike(title)) {
      const name = String(r.class_name || 'Unnamed class');
      verifySet.set(name, (verifySet.get(name) || 0) + 1);
    }
  }
  return { tagged, verify: [...verifySet.entries()].map(([name, n]) => ({ name, rows: n })) };
}

// Young horse series key by age (five/six/seven-yo-series), or null.
function youngHorseSeries(className) {
  const n = String(className || '').toLowerCase();
  if (!YOUNG_HORSE.test(n) || /futurity/.test(n) || NOT_SERIES.test(n)) return null;
  const m = n.match(YOUNG_AGE);
  return m ? YOUNG_SERIES[m[1]] : null;
}

// ESNZ calendar flag (events.series_flags, from the show dates card) that
// each series key needs. Keys not listed (custom series) are not checked.
const SERIES_FLAG = {
  'world-cup-series': 'WC',
  'premier-league-series': 'PL',
  'grand-prix-series': 'HGP',
  'pony-grand-prix-series': 'PGP',
  'young-rider-series': 'YR',
  'junior-rider-series': 'J',
  'amateur-rider-series': 'AR',
  'pro-am-series': 'PA',
  'tertiary-series': 'T',
  'five-yo-series': '5YO',
  'six-yo-series': '6YO',
  'seven-yo-series': '7YO',
};

// False when the show's calendar flags are known and do not include this
// series (ESNZ: only shows on the dates card with that flag hold a leg).
// No flags (show not on the calendar) = no check.
function showRunsSeries(seriesKey, showFlags) {
  const flag = SERIES_FLAG[seriesKey];
  if (!flag || !Array.isArray(showFlags) || !showFlags.length) return true;
  return showFlags.includes(flag);
}

module.exports = { suggestSeriesKey, seriesLike, autoTagRecords, youngHorseSeries, showRunsSeries };
