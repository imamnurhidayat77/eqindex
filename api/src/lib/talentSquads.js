// ESNZ talent squads (migration 136). Charles' fern colours per squad level,
// highest level first: a rider in two squads shows the higher fern.
const TALENT_LEVELS = ['squad', 'futures', 'potential', 'development', 'identification'];
const NAME_MAX = 120;
const SEASON_RE = /^\d{4}-\d{4}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// Admin create/edit body -> { values } or { error }. On edit only sent fields
// come back; season and level are checked against the allowlists.
function talentInput(body, { create = false } = {}) {
  const b = body || {};
  const values = {};
  if (create || b.season !== undefined) {
    if (!SEASON_RE.test(String(b.season || ''))) return { error: 'season must look like 2026-2027' };
    values.season = String(b.season);
  }
  if (create || b.level !== undefined) {
    if (!TALENT_LEVELS.includes(b.level)) return { error: 'unknown squad level' };
    values.level = b.level;
  }
  if (create || b.rider_name !== undefined) {
    const n = cleanName(b.rider_name);
    if (!n) return { error: 'rider name is required' };
    if (n.length > NAME_MAX) return { error: `rider name is longer than ${NAME_MAX} characters` };
    values.rider_name = n;
  }
  if (b.horse_name !== undefined) {
    const n = cleanName(b.horse_name);
    if (n.length > NAME_MAX) return { error: `horse name is longer than ${NAME_MAX} characters` };
    values.horse_name = n || null;
  }
  return { values };
}

// [{kind, id, level}] -> { riders: {id: level}, horses: {id: level} },
// keeping the highest level when someone is in more than one squad.
function bestLevels(rows) {
  const out = { riders: {}, horses: {} };
  for (const r of rows) {
    const map = r.kind === 'horse' ? out.horses : out.riders;
    const cur = map[r.id];
    if (!cur || TALENT_LEVELS.indexOf(r.level) < TALENT_LEVELS.indexOf(cur)) map[r.id] = r.level;
  }
  return out;
}

// Riders/horses whose name or alias equals the squad name (case and spaces
// ignored). $1 is the name. Used inside LATERAL joins.
const MATCH_SQL = {
  rider: `SELECT r.id FROM riders r WHERE lower(btrim(r.name)) = lower(btrim(%s))
          UNION SELECT a.rider_id FROM rider_aliases a WHERE lower(btrim(a.alias)) = lower(btrim(%s))`,
  horse: `SELECT h.id FROM horses h WHERE lower(btrim(h.name)) = lower(btrim(%s))
          UNION SELECT a.horse_id FROM horse_aliases a WHERE lower(btrim(a.alias)) = lower(btrim(%s))`,
};
const matchSql = (kind, col) => MATCH_SQL[kind].replace(/%s/g, col);

module.exports = { TALENT_LEVELS, UUID_RE, talentInput, bestLevels, matchSql };
