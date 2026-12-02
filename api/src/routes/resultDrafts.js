// Results review before publishing (migration 127). Imports land here as
// drafts; admins edit and approve them class by class, then the browser
// publishes approved classes through POST /admin/import (same matching,
// series checks and undo as any import) and reports them back as published.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { suspectNonJumpingKeys } = require('../lib/assist');
const {
  DraftError, UUID_RE, csvToRecords, cleanRecords, cleanTarget, cleanSource,
  nextApprovals, cleanApproved, draftStatus, markPublished, skippedClasses, unskip,
} = require('../lib/resultDrafts');

const LIST_STATUSES = ['open', 'published', 'discarded'];
const LIST_LIMIT = 100;

// List columns: counts only, never the rows themselves.
const LIST_SQL = `
  SELECT d.id, d.event_id, COALESCE(e.name, d.event->>'name') AS event_name,
         COALESCE(e.date_start::TEXT, d.event->>'date_start') AS event_date,
         d.source, d.filename, d.status, d.created_by_name, d.updated_by_name, d.created_at, d.updated_at,
         jsonb_array_length(d.records) AS rows,
         (SELECT COUNT(DISTINCT COALESCE(NULLIF(x->>'class_raw', ''), x->>'class_name', '') || '|' || COALESCE(x->>'class_date', ''))
            FROM jsonb_array_elements(d.records) x)::INT AS classes,
         jsonb_array_length(d.approved) AS approved, jsonb_array_length(d.published) AS published,
         jsonb_array_length(d.skipped) AS skipped
    FROM result_drafts d LEFT JOIN events e ON e.id = d.event_id`;

function sendDraftError(res, e) {
  if (e instanceof DraftError) return res.status(400).json({ error: e.message });
  throw e;
}

module.exports = function mountResultDraftRoutes(app) {
  app.get('/admin/result-drafts', needRole('ADMIN'), asyncH(async (req, res) => {
    const status = LIST_STATUSES.includes(req.query.status) ? req.query.status : 'open';
    const { rows } = await pool.query(
      `${LIST_SQL} WHERE d.status = $1 ORDER BY d.created_at DESC LIMIT $2`, [status, LIST_LIMIT]);
    res.json({ data: rows });
  }));

  app.post('/admin/result-drafts', needRole('ADMIN'), asyncH(async (req, res) => {
    const b = req.body || {};
    let records, target;
    try {
      records = cleanRecords(typeof b.csv === 'string' ? csvToRecords(b.csv) : b.records);
      target = cleanTarget(b, records);
    } catch (e) { return sendDraftError(res, e); }
    if (target.event_id) {
      const ev = await pool.query('SELECT 1 FROM events WHERE id = $1', [target.event_id]);
      if (!ev.rows.length) return res.status(400).json({ error: 'That event no longer exists' });
    }
    const filename = b.filename ? String(b.filename).slice(0, 200) : null;
    // Main Events classes that look like the show hunter ring start as
    // Don't publish; the reviewer can undo that per class.
    const skipped = suspectNonJumpingKeys(records);
    const { rows } = await pool.query(
      `INSERT INTO result_drafts (event_id, event, source, filename, records, skipped, created_by, created_by_name, updated_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id`,
      [target.event_id, target.event ? JSON.stringify(target.event) : null, cleanSource(b.source), filename,
        JSON.stringify(records), JSON.stringify(skipped), req.authUser?.id || null, req.authUser?.name || null]);
    audit(req, 'result_draft.create', 'result_draft', rows[0].id, { rows: records.length, source: cleanSource(b.source), skipped: skipped.length });
    res.status(201).json({ data: { id: rows[0].id, rows: records.length, skipped: skipped.length } });
  }));

  // Classes marked Don't publish in drafts of one event (open or done drafts),
  // listed on the event's Edit results page so a reviewer can change their mind.
  app.get('/admin/events/:id/skipped-classes', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Event not found' });
    const { rows } = await pool.query(
      `SELECT d.id, d.status, d.source, d.filename, d.created_at, d.records, d.skipped
         FROM result_drafts d
        WHERE d.status IN ('open', 'published') AND jsonb_array_length(d.skipped) > 0
          AND (d.event_id = $1 OR (d.event_id IS NULL AND d.batch_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM round_results rr WHERE rr.import_batch_id = d.batch_id AND rr.event_id = $1)))
        ORDER BY d.created_at DESC`, [req.params.id]);
    const data = [];
    for (const d of rows) {
      for (const c of skippedClasses(d.records, d.skipped)) {
        data.push({ ...c, draft_id: d.id, draft_status: d.status, source: d.source, filename: d.filename, created_at: d.created_at });
      }
    }
    res.json({ data });
  }));

  // Put Don't publish classes back into review. Reopens a done draft.
  app.post('/admin/result-drafts/:id/unskip', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Draft not found' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = (await client.query('SELECT * FROM result_drafts WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!cur) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Draft not found' }); }
      if (cur.status === 'discarded') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This draft was discarded' }); }
      let next;
      try { next = unskip(cur.skipped, (req.body || {}).keys); }
      catch (e) { await client.query('ROLLBACK'); return sendDraftError(res, e); }
      const { rows } = await client.query(
        `UPDATE result_drafts SET skipped = $2, status = $3, version = version + 1, updated_by_name = $4, updated_at = NOW()
          WHERE id = $1 RETURNING id, version, skipped, status`,
        [cur.id, JSON.stringify(next.skipped), next.status, req.authUser?.name || null]);
      await client.query('COMMIT');
      audit(req, 'result_draft.unskip', 'result_draft', cur.id, { classes: cur.skipped.filter((k) => !next.skipped.includes(k)) });
      res.json({ data: rows[0] });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }));

  app.get('/admin/result-drafts/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Draft not found' });
    const { rows } = await pool.query(
      `SELECT d.*, e.name AS event_name, e.date_start::TEXT AS event_date, e.slug AS event_slug,
              COALESCE(d.event_id, (SELECT rr.event_id FROM round_results rr
                WHERE d.batch_id IS NOT NULL AND rr.import_batch_id = d.batch_id LIMIT 1)) AS live_event_id
         FROM result_drafts d LEFT JOIN events e ON e.id = d.event_id WHERE d.id = $1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Draft not found' });
    res.json({ data: rows[0] });
  }));

  // Save edits and/or approvals. `version` must match the stored one, so two
  // reviewers never overwrite each other's work silently.
  app.put('/admin/result-drafts/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Draft not found' });
    const b = req.body || {};
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = (await client.query('SELECT * FROM result_drafts WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!cur) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Draft not found' }); }
      if (cur.status !== 'open') { await client.query('ROLLBACK'); return res.status(409).json({ error: `This draft is already ${cur.status}` }); }
      if (Number(b.version) !== cur.version) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Someone else changed this draft. Reload to see their changes.' });
      }
      let records = cur.records, approved, skipped;
      try {
        if (b.records !== undefined) {
          records = cleanRecords(b.records);
          approved = nextApprovals(cur.records, records, b.approved ?? cur.approved, cur.published);
        } else {
          approved = cleanApproved(records, b.approved ?? cur.approved, cur.published);
        }
        skipped = cleanApproved(records, b.skipped ?? cur.skipped, cur.published);
        approved = approved.filter((k) => !skipped.includes(k));
      } catch (e) { await client.query('ROLLBACK'); return sendDraftError(res, e); }
      const { rows } = await client.query(
        `UPDATE result_drafts SET records = COALESCE($2::jsonb, records), approved = $3, skipped = $4, status = $5, version = version + 1,
                updated_by_name = $6, updated_at = NOW()
          WHERE id = $1 RETURNING version, approved, skipped, status`,
        // An approve click sends no records: skip rewriting the big JSONB.
        [cur.id, b.records !== undefined ? JSON.stringify(records) : null, JSON.stringify(approved), JSON.stringify(skipped),
          draftStatus(records, cur.published, skipped), req.authUser?.name || null]);
      await client.query('COMMIT');
      const newly = approved.filter((k) => !cur.approved.includes(k));
      if (newly.length) audit(req, 'result_draft.approve', 'result_draft', cur.id, { classes: newly });
      const newlySkipped = skipped.filter((k) => !cur.skipped.includes(k));
      if (newlySkipped.length) audit(req, 'result_draft.skip', 'result_draft', cur.id, { classes: newlySkipped });
      if (b.records !== undefined) audit(req, 'result_draft.edit', 'result_draft', cur.id, { rows: records.length });
      res.json({ data: rows[0] });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }));

  // Called by the browser after POST /admin/import committed these classes.
  app.post('/admin/result-drafts/:id/published', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Draft not found' });
    const b = req.body || {};
    if (b.batch_id != null && !UUID_RE.test(String(b.batch_id))) return res.status(400).json({ error: 'batch_id must be a UUID' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = (await client.query('SELECT * FROM result_drafts WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!cur || cur.status !== 'open') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This draft is not open' }); }
      let next;
      try { next = markPublished(cur.records, cur.approved, cur.published, b.keys, cur.skipped); }
      catch (e) { await client.query('ROLLBACK'); return sendDraftError(res, e); }
      const { rows } = await client.query(
        `UPDATE result_drafts SET approved = $2, published = $3, status = $4, batch_id = COALESCE($5, batch_id),
                version = version + 1, updated_by_name = $6, updated_at = NOW()
          WHERE id = $1 RETURNING version, approved, published, status`,
        [cur.id, JSON.stringify(next.approved), JSON.stringify(next.published), next.status, b.batch_id || null, req.authUser?.name || null]);
      await client.query('COMMIT');
      audit(req, 'result_draft.publish', 'result_draft', cur.id, { classes: next.published.length - cur.published.length, batch: b.batch_id || null });
      res.json({ data: rows[0] });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }));

  // Throw a draft away. Classes already published stay live (undo those
  // under Admin > Import > Undoable imports).
  app.post('/admin/result-drafts/:id/discard', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Draft not found' });
    const { rows } = await pool.query(
      `UPDATE result_drafts SET status = 'discarded', version = version + 1, updated_by_name = $2, updated_at = NOW()
        WHERE id = $1 AND status = 'open' RETURNING id`, [req.params.id, req.authUser?.name || null]);
    if (!rows.length) return res.status(409).json({ error: 'This draft is not open' });
    audit(req, 'result_draft.discard', 'result_draft', req.params.id, {});
    res.json({ data: { id: rows[0].id } });
  }));
};
