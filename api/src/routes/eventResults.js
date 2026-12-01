// Edit results of an event that is already live (Admin → Events → Edit
// results): fix a round (place, faults, time, status, rider, horse) or
// delete it. Hiding a whole class uses PATCH /admin/classes/:id
// { is_active: false } (routes/admin.js). Points recalc: the round_results
// triggers rescore on UPDATE; a delete recalculates its class here.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { bustPublic } = require('../middleware/cache');
const { normName } = require('../lib/assist');
const { UUID_RE } = require('../lib/resultDrafts');
const { cleanRoundPatch, totalFaults } = require('../lib/roundEdit');

const MAX_NAME = 200;

// Existing horse/rider by normalised name, else a new row (same rule as the import).
async function personId(client, table, name) {
  const clean = String(name).trim().slice(0, MAX_NAME);
  const nn = normName(clean);
  const ex = await client.query(`SELECT id FROM ${table} WHERE normalized_name = $1`, [nn]);
  if (ex.rows.length) return { id: ex.rows[0].id, created: false };
  const ins = await client.query(`INSERT INTO ${table} (name, normalized_name) VALUES ($1, $2) RETURNING id`, [clean, nn]);
  return { id: ins.rows[0].id, created: true };
}

module.exports = function mountEventResultRoutes(app) {
  app.get('/admin/events/:id/results', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Event not found' });
    const ev = await pool.query('SELECT id, name, slug, date_start, date_end, is_active FROM events WHERE id = $1', [req.params.id]);
    if (!ev.rows.length) return res.status(404).json({ error: 'Event not found' });
    const classes = await pool.query(
      `SELECT id, name, raw_name, class_date::TEXT AS class_date, height_cm, is_active, series_key FROM classes WHERE event_id = $1
        ORDER BY class_date NULLS LAST, class_number NULLS LAST, name`, [req.params.id]);
    const rounds = await pool.query(
      `SELECT rr.id, rr.class_id, rr.finish_place, rr.jump_faults, rr.time_faults, rr.time_seconds, rr.status, rr.points,
              rr.round2_faults, rr.round2_time_seconds, rr.jumpoff_faults, rr.jumpoff_time_seconds,
              r.name AS rider, h.name AS horse
         FROM round_results rr JOIN riders r ON r.id = rr.rider_id JOIN horses h ON h.id = rr.horse_id
        WHERE rr.event_id = $1
        ORDER BY rr.class_id, rr.finish_place NULLS LAST, r.name`, [req.params.id]);
    res.json({ data: { event: ev.rows[0], classes: classes.rows, rounds: rounds.rows } });
  }));

  app.patch('/admin/rounds/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Result not found' });
    let patch;
    try { patch = cleanRoundPatch(req.body); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = (await client.query('SELECT * FROM round_results WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!cur) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Result not found' }); }
      const set = { ...patch.fields };
      if (patch.rider) set.rider_id = (await personId(client, 'riders', patch.rider)).id;
      if (patch.horse) set.horse_id = (await personId(client, 'horses', patch.horse)).id;
      const riderId = set.rider_id || cur.rider_id;
      const horseId = set.horse_id || cur.horse_id;
      if (set.rider_id || set.horse_id) {
        const dup = await client.query(
          'SELECT 1 FROM round_results WHERE class_id = $1 AND horse_id = $2 AND rider_id = $3 AND id <> $4',
          [cur.class_id, horseId, riderId, cur.id]);
        if (dup.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'That rider and horse already have a result in this class' }); }
      }
      const status = set.status || cur.status;
      set.total_faults = totalFaults({ ...cur, ...set });
      set.clear_round = status === 'finished' && set.total_faults === 0;
      const cols = Object.keys(set);
      const { rows } = await client.query(
        `UPDATE round_results SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1
         RETURNING id, class_id, finish_place, jump_faults, time_faults, time_seconds, status, points,
                   round2_faults, round2_time_seconds, jumpoff_faults, jumpoff_time_seconds`,
        [cur.id, ...cols.map((c) => set[c])]);
      await client.query('COMMIT');
      audit(req, 'result.update', 'result', cur.id, {
        before: Object.fromEntries(cols.map((c) => [c, cur[c]])), after: set,
      });
      bustPublic();
      res.json({ data: { ...rows[0], rider: patch.rider ?? undefined, horse: patch.horse ?? undefined } });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }));

  // Deleting a round cannot be undone in the app; the full row is kept in the audit log.
  app.delete('/admin/rounds/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Result not found' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('DELETE FROM round_results WHERE id = $1 RETURNING *', [req.params.id]);
      if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Result not found' }); }
      await client.query('SELECT esnz_recalc_class($1)', [rows[0].class_id]);
      await client.query('COMMIT');
      audit(req, 'result.delete', 'result', rows[0].id, { row: rows[0] });
      bustPublic();
      res.json({ data: { id: rows[0].id } });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }));
};
