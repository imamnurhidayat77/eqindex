// ESNZ talent squads (migration 136): public fern lookup + Admin > Talent squads.
// Rows hold names; riders and horses are matched by name or alias at read
// time, so new imports and merges need no relinking.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { bustCache } = require('../middleware/cache');
const { revalidateWeb } = require('../lib/webRevalidate');
const { TALENT_LEVELS, UUID_RE, talentInput, bestLevels, matchSql } = require('../lib/talentSquads');

const PUBLIC_PATH = '/talent-squads';
const DUPLICATE = 'this person is already in that squad';
const NO_SEASON = 'that season does not exist';
const notAnonymous = (alias) => `COALESCE(${alias}.visibility, 'public') <> 'anonymous'`;

const changed = () => { bustCache(PUBLIC_PATH); revalidateWeb(); };

// Postgres constraint errors -> a message the admin can act on.
function friendly(e) {
  if (e.code === '23505') { e.status = 409; e.message = DUPLICATE; }
  if (e.code === '23503') { e.status = 400; e.message = NO_SEASON; }
  throw e;
}

module.exports = function mountTalentSquadRoutes(app) {
  // Current season only: { season, riders: {id: level}, horses: {id: level} }.
  app.get(PUBLIC_PATH, asyncH(async (req, res) => {
    const season = (await pool.query('SELECT key, label FROM seasons WHERE is_current')).rows[0] || null;
    if (!season) return res.json({ season: null, riders: {}, horses: {} });
    const { rows } = await pool.query(
      `SELECT 'rider' AS kind, r.id, m.level FROM talent_squad_members m
         CROSS JOIN LATERAL (${matchSql('rider', 'm.rider_name')}) x(id)
         JOIN riders r ON r.id = x.id AND ${notAnonymous('r')}
        WHERE m.season = $1
       UNION ALL
       SELECT 'horse', h.id, m.level FROM talent_squad_members m
         CROSS JOIN LATERAL (${matchSql('horse', 'm.horse_name')}) x(id)
         JOIN horses h ON h.id = x.id AND ${notAnonymous('h')}
        WHERE m.season = $1 AND m.horse_name IS NOT NULL`, [season.key]);
    res.json({ season, ...bestLevels(rows) });
  }));

  // Every row of a season, with what each name matches in EQIndex.
  app.get('/admin/talent-squads', needRole('ADMIN'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT m.id, m.season, m.level, m.rider_name, m.horse_name,
          (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'slug', r.slug, 'name', r.name)), '[]')
             FROM (${matchSql('rider', 'm.rider_name')}) x(id) JOIN riders r ON r.id = x.id) AS riders,
          (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.id, 'slug', h.slug, 'name', h.name)), '[]')
             FROM (${matchSql('horse', 'm.horse_name')}) x(id) JOIN horses h ON h.id = x.id) AS horses
         FROM talent_squad_members m
        WHERE m.season = COALESCE(NULLIF($1, ''), (SELECT key FROM seasons WHERE is_current))
        ORDER BY array_position($2::TEXT[], m.level), lower(m.rider_name), lower(COALESCE(m.horse_name, ''))`,
      [String(req.query.season || ''), TALENT_LEVELS]);
    res.json({ data: rows });
  }));

  app.post('/admin/talent-squads', needRole('ADMIN'), asyncH(async (req, res) => {
    const { error, values } = talentInput(req.body, { create: true });
    if (error) return res.status(400).json({ error });
    const { rows } = await pool.query(
      `INSERT INTO talent_squad_members (season, level, rider_name, horse_name)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [values.season, values.level, values.rider_name, values.horse_name ?? null]).catch(friendly);
    audit(req, 'talent_squad.add', 'talent_squad_members', rows[0].id, values);
    changed();
    res.status(201).json({ data: { id: rows[0].id, ...values } });
  }));

  app.patch('/admin/talent-squads/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'bad id' });
    const { error, values } = talentInput(req.body);
    if (error) return res.status(400).json({ error });
    const cols = Object.keys(values);
    if (!cols.length) return res.status(400).json({ error: 'nothing to change' });
    const set = cols.map((c, i) => `${c} = $${i + 2}`).join(', ');
    const { rows } = await pool.query(
      `UPDATE talent_squad_members SET ${set} WHERE id = $1 RETURNING id`,
      [req.params.id, ...cols.map((c) => values[c])]).catch(friendly);
    if (!rows.length) return res.status(404).json({ error: 'not found' });
    audit(req, 'talent_squad.edit', 'talent_squad_members', req.params.id, values);
    changed();
    res.json({ data: { id: req.params.id, ...values } });
  }));

  app.delete('/admin/talent-squads/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'bad id' });
    const { rows } = await pool.query(
      'DELETE FROM talent_squad_members WHERE id = $1 RETURNING season, level, rider_name, horse_name', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'not found' });
    audit(req, 'talent_squad.remove', 'talent_squad_members', req.params.id, rows[0]);
    changed();
    res.json({ ok: true });
  }));
};
