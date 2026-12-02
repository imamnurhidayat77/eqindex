// Admin > Breeders: the master list behind horses.breeder (migration 130).
// horses.breeder stays plain text, so a rename or delete here also rewrites
// the horses that carry the name, in the same transaction.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { bustCache } = require('../middleware/cache');
const { breederNorm, breederInput, cleanBreederName, planBreederImport, UUID_RE } = require('../lib/breeders');
const { learnAffixes, suggestFromName, suggestWithAi, AI_MAX_HORSES } = require('../lib/breederSuggest');
const { aiScanConfigured } = require('../lib/duplicateScan');

const COLS = 'b.id, b.name, b.country, b.region, b.website, b.notes, b.updated_at';
const HORSES = '(SELECT COUNT(*)::INT FROM horses h WHERE breeder_norm(h.breeder) = b.normalized_name) AS horses';

// Horses without a breeder, for Admin > Missing breeders. "New" is a horse
// added in the last NEW_HORSE_DAYS (the sidebar badge counts the same set).
const NEW_HORSE_DAYS = 30;
const MISSING_MAX = 5000;
const NO_BREEDER = 'breeder_norm(h.breeder) IS NULL';
const IMPORT_MAX = 10000; // rows per sheet import (the full horses export is ~1,900)
const IS_NEW = `h.created_at > NOW() - INTERVAL '${NEW_HORSE_DAYS} days'`;

const bustBreeders = () => { bustCache('/breeders'); bustCache('/horses'); };

async function inTx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query(out && out.error ? 'ROLLBACK' : 'COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

async function nameTaken(db, name, exceptId) {
  const { rows } = await db.query(
    'SELECT name FROM breeders WHERE normalized_name = $1 AND id IS DISTINCT FROM $2', [breederNorm(name), exceptId || null]);
  return rows[0]?.name || null;
}

async function countNewWithoutBreeder(db = pool) {
  return (await db.query(`SELECT COUNT(*)::INT AS n FROM horses h WHERE ${NO_BREEDER} AND ${IS_NEW}`)).rows[0].n;
}

module.exports = function mountBreederRoutes(app) {
  app.get('/admin/breeders', needRole('ADMIN'), asyncH(async (req, res) => {
    const { rows } = await pool.query(`SELECT ${COLS}, ${HORSES} FROM breeders b ORDER BY lower(b.name)`);
    res.json({ data: rows });
  }));

  app.get('/admin/breeders/missing', needRole('ADMIN'), asyncH(async (req, res) => {
    const onlyNew = req.query.scope !== 'all';
    const { rows } = await pool.query(
      `SELECT h.id, h.name, h.slug, h.created_at, h.year_of_birth, h.sire, h.dam,
              COALESCE(s.starts, 0)::INT AS starts, last.event AS last_event, last.rider AS last_rider
         FROM horses h
         LEFT JOIN (SELECT horse_id, COUNT(*) AS starts FROM round_results GROUP BY horse_id) s ON s.horse_id = h.id
         LEFT JOIN LATERAL (
           SELECT e.name AS event, r.name AS rider FROM round_results rr
             JOIN events e ON e.id = rr.event_id JOIN riders r ON r.id = rr.rider_id
            WHERE rr.horse_id = h.id ORDER BY e.date_start DESC LIMIT 1) last ON TRUE
        WHERE ${NO_BREEDER}${onlyNew ? ` AND ${IS_NEW}` : ''}
        ORDER BY h.created_at DESC, lower(h.name) LIMIT ${MISSING_MAX}`);
    const known = (await pool.query(`SELECT h.name, h.breeder FROM horses h WHERE NOT (${NO_BREEDER})`)).rows;
    const learned = learnAffixes(known);
    for (const r of rows) r.suggestion = suggestFromName(r.name, learned);
    res.json({ data: rows, meta: { new_days: NEW_HORSE_DAYS } });
  }));

  // Ask AI for a breeder for horses the name pattern could not match.
  // Suggestions only: the admin still saves each horse.
  app.post('/admin/breeders/missing/ai', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!aiScanConfigured()) return res.status(503).json({ error: 'AI suggestions are not set up yet: the API service has no AI key.' });
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'Pick at least one horse.' });
    if (ids.length > AI_MAX_HORSES) return res.status(400).json({ error: `Ask about at most ${AI_MAX_HORSES} horses at a time.` });
    if (!ids.every((id) => UUID_RE.test(String(id)))) return res.status(400).json({ error: 'A horse id is not valid.' });
    const horses = (await pool.query(`SELECT h.id, h.name FROM horses h WHERE h.id = ANY($1::uuid[]) AND ${NO_BREEDER}`, [ids])).rows;
    const breeders = (await pool.query(`SELECT b.name FROM breeders b
        LEFT JOIN horses h ON breeder_norm(h.breeder) = b.normalized_name
       GROUP BY b.id ORDER BY COUNT(h.id) DESC, lower(b.name)`)).rows.map((r) => r.name);
    try {
      const out = await suggestWithAi(horses, breeders);
      audit(req, 'breeder.ai_suggest', 'breeder', null, { asked: horses.length, suggested: out.length });
      res.json({ data: out });
    } catch (e) {
      console.error('ai breeder suggest failed:', e.message);
      res.status(502).json({ error: 'The AI did not answer. Try again in a minute.' });
    }
  }));

  // Breeder sheet import (Admin > Missing breeders > Import sheet). The browser
  // reads Charles' filled-in export; preview says what would change, apply
  // writes the reviewed changes. Apply only touches a horse whose breeder is
  // still the previewed old value, so edits made meanwhile are never lost.
  // Undo is the same call with old and new swapped.
  app.post('/admin/breeders/import/preview', needRole('ADMIN'), asyncH(async (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'The sheet has no rows.' });
    if (rows.length > IMPORT_MAX) return res.status(400).json({ error: `The sheet has more than ${IMPORT_MAX} rows.` });
    const horses = (await pool.query('SELECT id, name, breeder FROM horses')).rows;
    const masterNorms = new Set((await pool.query('SELECT normalized_name FROM breeders')).rows.map((r) => r.normalized_name));
    const { out, problems } = planBreederImport(rows, new Map(horses.map((h) => [h.id.toLowerCase(), h])), masterNorms);
    res.json({ data: { changes: out, problems, sheet_rows: rows.length, with_breeder: rows.filter((r) => cleanBreederName(r?.breeder)).length } });
  }));

  app.post('/admin/breeders/import', needRole('ADMIN'), asyncH(async (req, res) => {
    const changes = req.body?.changes;
    if (!Array.isArray(changes) || !changes.length) return res.status(400).json({ error: 'Nothing to import.' });
    if (changes.length > IMPORT_MAX) return res.status(400).json({ error: `More than ${IMPORT_MAX} changes.` });
    for (const c of changes) {
      if (!c || !UUID_RE.test(String(c.id))) return res.status(400).json({ error: 'A change has a bad horse id.' });
      if (cleanBreederName(c.new_breeder).length > 200) return res.status(400).json({ error: 'A breeder name is too long.' });
    }
    const out = await inTx(async (db) => {
      const applied = [];
      for (const c of changes) {
        // Compare normalised so the trigger's master spelling still counts as "unchanged".
        const r = await db.query(
          'UPDATE horses SET breeder = $2 WHERE id = $1 AND breeder_norm(breeder) IS NOT DISTINCT FROM $3 RETURNING id, breeder',
          [c.id, cleanBreederName(c.new_breeder) || null, breederNorm(c.old_breeder)]);
        if (r.rowCount) applied.push({ id: c.id, old_breeder: cleanBreederName(c.old_breeder), new_breeder: r.rows[0].breeder || '' });
      }
      return { applied };
    });
    const undo = req.body?.undo === true;
    audit(req, undo ? 'breeder.import.undo' : 'breeder.import', 'breeder', null,
      { requested: changes.length, updated: out.applied.length, horses: out.applied.slice(0, 50).map((a) => a.id) });
    if (out.applied.length) bustBreeders();
    res.json({ data: { updated: out.applied.length, skipped: changes.length - out.applied.length, applied: out.applied } });
  }));

  app.post('/admin/breeders', needRole('ADMIN'), asyncH(async (req, res) => {
    const { error, values } = breederInput(req.body, { create: true });
    if (error) return res.status(400).json({ error });
    const taken = await nameTaken(pool, values.name);
    if (taken) return res.status(409).json({ error: `“${taken}” is already in the list.` });
    const { rows } = await pool.query(
      `INSERT INTO breeders (name, normalized_name, country, region, website, notes)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [values.name, breederNorm(values.name), values.country ?? null, values.region ?? null, values.website ?? null, values.notes ?? null]);
    audit(req, 'breeder.create', 'breeder', rows[0].id, { name: values.name });
    res.status(201).json({ data: { id: rows[0].id } });
  }));

  app.patch('/admin/breeders/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'breeder not found' });
    const { error, values } = breederInput(req.body);
    if (error) return res.status(400).json({ error });
    if (!Object.keys(values).length) return res.status(400).json({ error: 'nothing to update' });
    const out = await inTx(async (db) => {
      const cur = (await db.query('SELECT name, normalized_name FROM breeders WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!cur) return { status: 404, error: 'breeder not found' };
      if (values.name) {
        const taken = await nameTaken(db, values.name, req.params.id);
        if (taken) return { status: 409, error: `“${taken}” is already in the list. Delete this one and move its horses there instead.` };
      }
      const sets = [], vals = [];
      for (const [k, v] of Object.entries(values)) { vals.push(v); sets.push(`${k} = $${vals.length}`); }
      if (values.name) { vals.push(breederNorm(values.name)); sets.push(`normalized_name = $${vals.length}`); }
      vals.push(req.params.id);
      await db.query(`UPDATE breeders SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
      let horses = 0;
      if (values.name && values.name !== cur.name) {
        // The horses trigger snaps the new text to the renamed master row.
        horses = (await db.query('UPDATE horses SET breeder = $1 WHERE breeder_norm(breeder) = $2',
          [values.name, cur.normalized_name])).rowCount;
      }
      return { from: cur.name, horses };
    });
    if (out.error) return res.status(out.status).json({ error: out.error });
    audit(req, 'breeder.edit', 'breeder', req.params.id, { ...values, from: values.name ? out.from : undefined, horses: out.horses || undefined });
    if (out.horses) bustBreeders();
    res.json({ data: { horses: out.horses } });
  }));

  // Delete. A breeder still on horses needs a choice: ?move_to=<breeder id>
  // moves those horses to another breeder, ?clear=1 leaves them blank.
  app.delete('/admin/breeders/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'breeder not found' });
    const moveTo = req.query.move_to ? String(req.query.move_to) : null;
    if (moveTo && (!UUID_RE.test(moveTo) || moveTo === req.params.id)) return res.status(400).json({ error: 'Pick another breeder to move the horses to.' });
    const out = await inTx(async (db) => {
      const cur = (await db.query('SELECT name, normalized_name FROM breeders WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!cur) return { status: 404, error: 'breeder not found' };
      let target = null;
      if (moveTo) {
        target = (await db.query('SELECT name FROM breeders WHERE id = $1', [moveTo])).rows[0];
        if (!target) return { status: 400, error: 'The breeder to move the horses to no longer exists.' };
      }
      const used = (await db.query('SELECT COUNT(*)::INT AS n FROM horses WHERE breeder_norm(breeder) = $1', [cur.normalized_name])).rows[0].n;
      if (used && !target && req.query.clear !== '1') {
        return { status: 409, error: `${used} horse${used === 1 ? '' : 's'} still use this breeder. Move them to another breeder or clear them.`, horses: used };
      }
      if (used) {
        await db.query('UPDATE horses SET breeder = $1 WHERE breeder_norm(breeder) = $2', [target ? target.name : null, cur.normalized_name]);
      }
      await db.query('DELETE FROM breeders WHERE id = $1', [req.params.id]);
      return { name: cur.name, horses: used, moved_to: target?.name || null };
    });
    if (out.error) return res.status(out.status).json({ error: out.error, horses: out.horses });
    audit(req, 'breeder.delete', 'breeder', req.params.id, out);
    if (out.horses) bustBreeders();
    res.json({ data: out });
  }));
};
module.exports.countNewWithoutBreeder = countNewWithoutBreeder;
