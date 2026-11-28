// Finds events an organizer's new show may duplicate, so they claim the
// existing one instead of cloning it (Imam, 2026-11-29). Pure ranking here,
// the SQL candidate window lives with the routes.

// Words that say nothing about which show it is.
const STOP_WORDS = new Set([
  'the', 'and', 'of', 'a', 'an', 'at', 'in', 'nz', 'new', 'zealand',
  'show', 'shows', 'horse', 'horses', 'equestrian', 'jumping', 'showjumping', 'show-jumping',
  'event', 'events', 'day', 'days', 'competition', 'series', 'championship', 'championships',
  'inc', 'club', 'association', 'assn', 'ec', 'pc',
]);
const MATCH_DAYS = 3; // a show's dates can be off by a weekend in imports
const MAX_MATCHES = 6;

function nameTokens(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t) && !/^\d{4}$/.test(t));
}

const dayNum = (d) => {
  const s = d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d || '').slice(0, 10);
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) ? Math.round(t / 86400000) : null;
};

// Score one candidate: shared name words count most, a close date helps.
// Returns 0 when it is not worth showing.
function matchScore(name, dateStart, row) {
  const want = new Set(nameTokens(name));
  const have = nameTokens(row.name);
  const shared = have.filter((t) => want.has(t)).length;
  const a = dayNum(dateStart), b = dayNum(row.date_start);
  const gap = a !== null && b !== null ? Math.abs(a - b) : null;
  const close = gap !== null && gap <= MATCH_DAYS;
  if (!shared && !close) return 0;
  if (!shared && close && want.size) {
    // Same weekend but no word in common: only worth showing when the
    // venue or region matches too, which the caller passes in row.near.
    return row.near ? 1 : 0;
  }
  return shared * 10 + (close ? 5 - gap : 0) + (row.near ? 2 : 0);
}

// rows: candidate events from SQL. Best first, at most MAX_MATCHES.
function rankEventMatches(name, dateStart, rows) {
  return (rows || [])
    .map((r) => ({ ...r, score: matchScore(name, dateStart, r) }))
    .filter((r) => r.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, MAX_MATCHES);
}

module.exports = { nameTokens, matchScore, rankEventMatches, MATCH_DAYS, MAX_MATCHES };
