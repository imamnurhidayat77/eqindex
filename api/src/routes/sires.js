// Admin > Missing stallions: horses with no sire, the sire names to pick
// from, AI hints and the sheet import. horses.sire is free text; the
// horses_canonical_sire trigger (migration 114) turns aliases and other
// spellings into the one canonical name on every write.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { bustCache } = require('../middleware/cache');
const { UUID_RE } = require('../lib/breeders');
const { cleanSireName, sireKey, sireCanon, planSireImport, NAME_MAX } = require('../lib/sires');
const { suggestSiresWithAi, AI_MAX_HORSES } = require('../lib/sireSuggest');
const { aiScanConfigured } = require('../lib/duplicateScan');

// "New" is a horse added in the last NEW_HORSE_DAYS (the sidebar badge counts
// the same set), as in Missing breeders.
const NEW_HORSE_DAYS = 30;
const MISSING_MAX = 5000;
const IMPORT_MAX = 10000; // rows per sheet import (the full horses export is ~1,900)
const NO_SIRE = 'sire_key(h.sire) IS NULL';
const IS_NEW = `h.created_at > NOW() - INTERVAL '${NEW_HORSE_DAYS} days'`;

const bustSires = () => { bustCache('/stallions'); bustCache('/horses'); };

async function countNewWithoutSire(db = pool) {
  return (await db.query(`SELECT COUNT(*)::INT AS n FROM horses h WHERE ${NO_SIRE} AND ${IS_NEW}`)).rows[0].n;
}

// Sire spellings in use, most horses first.
async function sireSpellings(db = pool) {
  return (await db.query(`SELECT h.sire, COUNT(*)::INT AS n FROM horses h WHERE NOT (${NO_SIRE})
      GROUP BY h.sire ORDER BY COUNT(*) DESC, lower(h.sire)`)).rows;
}

module.exports = function mountSireRoutes(app) {
  // The names the per-row picker offers: canonical spellings with horse counts.
  app.get('/admin/stallions/names', needRole('ADMIN'), asyncH(async (req, res) => {
    res.json({ data: (await sireSpellings()).map((s) => ({ name: s.sire, horses: s.n })) });
  }));

  app.get('/admin/stallions/missing', needRole('ADMIN'), asyncH(async (req, res) => {
    const onlyNew = req.query.scope !== 'all';
    const { rows } = await pool.query(
      `SELECT h.id, h.name, h.slug, h.created_at, h.year_of_birth, h.dam, h.breeder,
              COALESCE(s.starts, 0)::INT AS starts, last.event AS last_event, last.rider AS last_rider
         FROM horses h
         LEFT JOIN (SELECT horse_id, COUNT(*) AS starts FROM round_results GROUP BY horse_id) s ON s.horse_id = h.id
         LEFT JOIN LATERAL (
           SELECT e.name AS event, r.name AS rider FROM round_results rr
             JOIN events e ON e.id = rr.event_id JOIN riders r ON r.id = rr.rider_id
            WHERE rr.horse_id = h.id ORDER BY e.date_start DESC LIMIT 1) last ON TRUE
        WHERE ${NO_SIRE}${onlyNew ? ` AND ${IS_NEW}` : ''}
        ORDER BY h.created_at DESC, lower(h.name) LIMIT ${MISSING_MAX}`);
    res.json({ data: rows.map((r) => ({ ...r, suggestion: null })), meta: { new_days: NEW_HORSE_DAYS } });
  }));

  // Ask AI for the sire of the horses picked. Suggestions only.
  app.post('/admin/stallions/missing/ai', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!aiScanConfigured()) return res.status(503).json({ error: 'AI suggestions are not set up yet: the API service has no AI key.' });
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'Pick at least one horse.' });
    if (ids.length > AI_MAX_HORSES) return res.status(400).json({ error: `Ask about at most ${AI_MAX_HORSES} horses at a time.` });
    if (!ids.every((id) => UUID_RE.test(String(id)))) return res.status(400).json({ error: 'A horse id is not valid.' });
    const horses = (await pool.query(
      `SELECT h.id, h.name, h.year_of_birth, h.dam, h.breeder, h.country FROM horses h
        WHERE h.id = ANY($1::uuid[]) AND ${NO_SIRE}`, [ids])).rows;
    const sires = (await sireSpellings()).map((s) => s.sire);
    try {
      const out = await suggestSiresWithAi(horses, sires);
      audit(req, 'sire.ai_suggest', 'horse', null, { asked: horses.length, suggested: out.length });
      res.json({ data: out });
    } catch (e) {
      console.error('ai sire suggest failed:', e.message);
      res.status(502).json({ error: 'The AI did not answer. Try again in a minute.' });
    }
  }));

  // Sheet import (Missing stallions > Import sheet): the same horses export
  // as the breeder import, Sire column. Preview says what would change;
  // apply only touches a horse whose sire is still the previewed old value.
  // Undo is the same call with old and new swapped.
  app.post('/admin/stallions/import/preview', needRole('ADMIN'), asyncH(async (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'The sheet has no rows.' });
    if (rows.length > IMPORT_MAX) return res.status(400).json({ error: `The sheet has more than ${IMPORT_MAX} rows.` });
    const horses = (await pool.query('SELECT id, name, sire FROM horses')).rows;
    const spellings = await sireSpellings();
    const aliases = (await pool.query('SELECT alias, canonical_name FROM sire_aliases')).rows;
    const knownKeys = new Set(spellings.map((s) => sireKey(s.sire)));
    const { out, problems } = planSireImport(rows, new Map(horses.map((h) => [h.id.toLowerCase(), h])), sireCanon(aliases, spellings), knownKeys);
    res.json({ data: { changes: out, problems, sheet_rows: rows.length, with_sire: rows.filter((r) => sireKey(r?.sire)).length } });
  }));

  app.post('/admin/stallions/import', needRole('ADMIN'), asyncH(async (req, res) => {
    const changes = req.body?.changes;
    if (!Array.isArray(changes) || !changes.length) return res.status(400).json({ error: 'Nothing to import.' });
    if (changes.length > IMPORT_MAX) return res.status(400).json({ error: `More than ${IMPORT_MAX} changes.` });
    for (const c of changes) {
      if (!c || !UUID_RE.test(String(c.id))) return res.status(400).json({ error: 'A change has a bad horse id.' });
      if (cleanSireName(c.new_sire).length > NAME_MAX) return res.status(400).json({ error: 'A sire name is too long.' });
    }
    const c0 = await pool.connect();
    const applied = [];
    try {
      await c0.query('BEGIN');
      for (const c of changes) {
        // Compare by sire_key so the trigger's canonical spelling still counts as "unchanged".
        const r = await c0.query(
          'UPDATE horses SET sire = $2 WHERE id = $1 AND sire_key(sire) IS NOT DISTINCT FROM sire_key($3) RETURNING id, sire',
          [c.id, cleanSireName(c.new_sire) || null, cleanSireName(c.old_sire)]);
        if (r.rowCount) applied.push({ id: c.id, old_sire: cleanSireName(c.old_sire), new_sire: r.rows[0].sire || '' });
      }
      await c0.query('COMMIT');
    } catch (e) {
      await c0.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c0.release();
    }
    const undo = req.body?.undo === true;
    audit(req, undo ? 'sire.import.undo' : 'sire.import', 'horse', null,
      { requested: changes.length, updated: applied.length, horses: applied.slice(0, 50).map((a) => a.id) });
    if (applied.length) bustSires();
    res.json({ data: { updated: applied.length, skipped: changes.length - applied.length, applied } });
  }));
};
module.exports.countNewWithoutSire = countNewWithoutSire;
