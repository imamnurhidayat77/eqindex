// Season admin page: every event of one season with its results state,
// drafts, results source and the ESNZ calendar check, plus the two fixes
// that page offers: pull an event's results back into review, and merge a
// duplicate event into the real one.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { bustCache, bustPublic } = require('../middleware/cache');
const { EVENT_STATUS_SQL } = require('../lib/eventStatus');
const { calendarFor, compareCalendar, likelyDuplicates } = require('../lib/esnzCalendar');
const { undoBatch, UndoError } = require('../lib/importBatch');
const { UUID_RE } = require('../lib/resultDrafts');
const { mergeFields, reopenedDraft, MERGE_PARTS } = require('../lib/eventFix');

const SEASON_RE = /^\d{4}-\d{4}$/;
const NO_RESULTS_STATUS = 'No results expected';

class FixError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Runs fn inside a transaction; dry_run (the default) rolls back, so the
// preview is exactly what Confirm will do.
async function inTransaction(req, res, fn) {
  const dryRun = req.body?.dry_run !== false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client, dryRun);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    if (!dryRun) { bustCache('/events'); bustPublic(); }
    res.json({ data: { dry_run: dryRun, ...out } });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof FixError || e instanceof UndoError) return res.status(e.status).json({ error: e.message });
    throw e;
  } finally {
    client.release();
  }
}

// Every column that points at events, read from the catalog so tables added
// later are covered.
async function eventRefs(client) {
  const { rows } = await client.query(
    `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = 'public.events'::regclass ORDER BY 1, 2`);
  return rows;
}

module.exports = function mountSeasonRoutes(app) {
  app.get('/admin/season', needRole('ADMIN'), asyncH(async (req, res) => {
    const seasons = (await pool.query(
      'SELECT DISTINCT season FROM events WHERE season IS NOT NULL ORDER BY season DESC')).rows.map((r) => r.season);
    const season = SEASON_RE.test(String(req.query.season || '')) ? String(req.query.season) : seasons[0] || null;
    const { rows: events } = await pool.query(
      `SELECT e.id, e.name, e.slug, e.venue, e.date_start::TEXT AS date_start, e.date_end::TEXT AS date_end,
              e.tier, e.source, e.external_event_id, e.is_active, e.calendar_ok, e.no_results_expected,
              ${EVENT_STATUS_SQL} AS status,
              (SELECT COUNT(*)::INT FROM classes c WHERE c.event_id = e.id) AS classes,
              (SELECT COUNT(*)::INT FROM round_results rr WHERE rr.event_id = e.id) AS results,
              (SELECT json_agg(json_build_object('id', d.id, 'source', d.source) ORDER BY d.created_at DESC)
                 FROM result_drafts d WHERE d.event_id = e.id AND d.status = 'open') AS open_drafts,
              (SELECT d.source FROM result_drafts d WHERE d.event_id = e.id AND d.status <> 'discarded'
                ORDER BY d.created_at DESC LIMIT 1) AS draft_source
         FROM events e
        WHERE e.season = $1 AND e.review_status IS NULL
        ORDER BY e.date_start, e.name`, [season]);
    // Open drafts for a show EQIndex does not have yet (the event is made on publish).
    const { rows: newEventDrafts } = await pool.query(
      `SELECT d.id, d.source, d.event->>'name' AS event_name, d.event->>'date_start' AS event_date, d.created_at
         FROM result_drafts d WHERE d.status = 'open' AND d.event_id IS NULL ORDER BY d.created_at DESC`);
    const shows = calendarFor(season);
    const check = shows ? compareCalendar(shows, events) : null;
    const dupes = likelyDuplicates(events);
    const names = new Map(events.map((e) => [e.id, e.name]));
    res.json({ data: {
      seasons, season, has_calendar: !!shows,
      events: events.map((e) => {
        const hit = check?.byEvent.get(e.id);
        // Keep as is: an admin checked this event, so stop flagging it.
        const dup = e.calendar_ok ? null : dupes.get(e.id);
        return {
          ...e,
          status: e.no_results_expected && e.status === 'Awaiting results' ? NO_RESULTS_STATUS : e.status,
          open_drafts: e.open_drafts || [],
          expected_source: hit?.show?.results_source || null,
          calendar: hit?.show ? { name: hit.show.name, date_start: hit.show.date_start, date_end: hit.show.date_end, esnz_id: hit.show.esnz_id } : null,
          issues: e.calendar_ok ? [] : hit?.issues || [],
          duplicate_of: dup ? { id: dup, name: names.get(dup) } : null,
        };
      }),
      missing: check?.missing || [],
      new_event_drafts: newEventDrafts,
    } });
  }));

  // Take an event's published results off the site and put their classes
  // back into Results review (still approved, ready to publish again).
  app.post('/admin/events/:id/unpublish', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Event not found' });
    const eventId = req.params.id;
    await inTransaction(req, res, async (client, dryRun) => {
      const ev = (await client.query('SELECT id, name FROM events WHERE id = $1 FOR UPDATE', [eventId])).rows[0];
      if (!ev) throw new FixError(404, 'Event not found');
      const batches = (await client.query(
        `SELECT b.id, b.status, b.filename,
                (SELECT COUNT(*)::INT FROM round_results r WHERE r.import_batch_id = b.id AND r.event_id <> $1) AS elsewhere
           FROM import_batches b
          WHERE b.id IN (SELECT DISTINCT import_batch_id FROM round_results WHERE event_id = $1 AND import_batch_id IS NOT NULL)`,
        [eventId])).rows;
      const shared = batches.filter((b) => b.elsewhere > 0);
      if (shared.length) {
        throw new FixError(409, `The import ${shared.map((b) => `"${b.filename || b.id.slice(0, 8)}"`).join(', ')} also holds results of other events. Undo it under CSV import > Undoable imports instead.`);
      }
      const batchIds = batches.map((b) => b.id);
      const drafts = (await client.query(
        `SELECT * FROM result_drafts WHERE status <> 'discarded' AND (event_id = $1 OR batch_id = ANY($2::UUID[]))
          AND jsonb_array_length(published) > 0 FOR UPDATE`, [eventId, batchIds])).rows;
      if (!drafts.length) {
        throw new FixError(409, 'These results were not published through Results review, so there is no draft to return them to. Change them under Edit results, or undo the import under CSV import.');
      }
      const loose = (await client.query(
        'SELECT COUNT(*)::INT AS n FROM round_results WHERE event_id = $1 AND import_batch_id IS NULL', [eventId])).rows[0].n;
      // The drafts point at the event first, so undoing the imports keeps it.
      await client.query('UPDATE result_drafts SET event_id = $1 WHERE id = ANY($2::UUID[])', [eventId, drafts.map((d) => d.id)]);
      let removed = 0;
      for (const b of batches) {
        if (b.status === 'undone') continue;
        removed += (await undoBatch(client, b.id, { actorId: req.authUser?.id })).results_deleted;
      }
      const reopened = [];
      for (const d of drafts) {
        const classIds = [...new Set(d.records.map((r) => r.class_id).filter(Boolean))];
        const alive = new Set((await client.query('SELECT id FROM classes WHERE id = ANY($1::UUID[])', [classIds])).rows.map((r) => String(r.id)));
        const next = reopenedDraft(d, alive);
        await client.query(
          `UPDATE result_drafts SET records = $2, approved = $3, published = '[]'::JSONB, status = 'open', batch_id = NULL,
                  version = version + 1, updated_by_name = $4, updated_at = NOW() WHERE id = $1`,
          [d.id, JSON.stringify(next.records), JSON.stringify(next.approved), req.authUser?.name || null]);
        reopened.push({ id: d.id, classes: next.approved.length });
      }
      const summary = { event: ev.name, results_removed: removed, results_kept: loose, drafts: reopened };
      if (!dryRun) audit(req, 'event.unpublish', 'events', eventId, { ...summary, batches: batchIds });
      return summary;
    });
  }));

  // Fix… on the Season page: take the calendar's name and/or dates (looked up
  // here, never sent by the browser), keep the event as it is, and/or mark a
  // show whose results are never published.
  app.post('/admin/events/:id/season-fix', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Event not found' });
    const b = req.body || {};
    const set = {};
    for (const k of ['calendar_ok', 'no_results_expected']) {
      if (b[k] === undefined) continue;
      if (typeof b[k] !== 'boolean') return res.status(400).json({ error: `${k} must be true or false` });
      set[k] = b[k];
    }
    const ev = (await pool.query(
      'SELECT id, name, season, date_start::TEXT AS date_start, date_end::TEXT AS date_end FROM events WHERE id = $1',
      [req.params.id])).rows[0];
    if (!ev) return res.status(404).json({ error: 'Event not found' });
    if (b.use_name || b.use_dates) {
      const shows = calendarFor(ev.season);
      const season = (await pool.query(
        `SELECT id, name, venue, date_start::TEXT AS date_start, date_end::TEXT AS date_end, external_event_id
           FROM events WHERE season = $1 AND review_status IS NULL`, [ev.season])).rows;
      const show = shows && compareCalendar(shows, season).byEvent.get(ev.id)?.show;
      if (!show) return res.status(409).json({ error: 'This event has no matching show on the ESNZ calendar.' });
      if (b.use_name) set.name = show.name;
      if (b.use_dates) Object.assign(set, { date_start: show.date_start, date_end: show.date_end });
    }
    const cols = Object.keys(set);
    if (!cols.length) return res.status(400).json({ error: 'Nothing to change' });
    const { rows } = await pool.query(
      `UPDATE events SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1
       RETURNING id, name, date_start::TEXT AS date_start, date_end::TEXT AS date_end, calendar_ok, no_results_expected`,
      [ev.id, ...cols.map((c) => set[c])]);
    audit(req, 'event.season_fix', 'events', ev.id, { before: { name: ev.name, date_start: ev.date_start, date_end: ev.date_end }, set });
    bustCache('/events');
    bustPublic();
    res.json({ data: rows[0] });
  }));

  // Fold a duplicate event into the one that stays: everything pointing at
  // `from` moves to `into`, chosen details are copied over, `from` is deleted.
  app.post('/admin/events/merge', needRole('ADMIN'), asyncH(async (req, res) => {
    const b = req.body || {};
    const fromId = String(b.from_id || ''), intoId = String(b.into_id || '');
    if (!UUID_RE.test(fromId) || !UUID_RE.test(intoId) || fromId === intoId) {
      return res.status(400).json({ error: 'Pick two different events' });
    }
    const take = Array.isArray(b.take) ? b.take.filter((p) => MERGE_PARTS.includes(p)) : [];
    await inTransaction(req, res, async (client, dryRun) => {
      const rows = (await client.query('SELECT * FROM events WHERE id = ANY($1::UUID[]) ORDER BY id FOR UPDATE', [[fromId, intoId]])).rows;
      const from = rows.find((r) => r.id === fromId), into = rows.find((r) => r.id === intoId);
      if (!from || !into) throw new FixError(404, 'One of the two events no longer exists');
      const sameClasses = (await client.query(
        `SELECT DISTINCT a.name FROM classes a JOIN classes b ON lower(a.name) = lower(b.name)
                AND a.class_date IS NOT DISTINCT FROM b.class_date
          WHERE a.event_id = $1 AND b.event_id = $2 ORDER BY 1`, [fromId, intoId])).rows.map((r) => r.name);
      const moved = {};
      for (const { tbl, col } of await eventRefs(client)) {
        await client.query('SAVEPOINT move');
        try {
          const { rowCount } = await client.query(`UPDATE ${tbl} SET ${col} = $2 WHERE ${col} = $1`, [fromId, intoId]);
          await client.query('RELEASE SAVEPOINT move');
          if (rowCount) moved[tbl] = (moved[tbl] || 0) + rowCount;
        } catch (e) {
          await client.query('ROLLBACK TO SAVEPOINT move');
          if (e.code === '23505') throw new FixError(409, `Both events have ${tbl.replace(/_/g, ' ')} that can't be combined. Remove one of them first.`);
          throw e;
        }
      }
      // Delete first: the copied ESNZ ids, slug and upload code are unique.
      await client.query('DELETE FROM events WHERE id = $1', [fromId]);
      const set = mergeFields(from, into, take);
      const cols = Object.keys(set);
      let after = into;
      if (cols.length) {
        after = (await client.query(
          `UPDATE events SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
          [intoId, ...cols.map((c) => set[c])])).rows[0];
      }
      const summary = {
        from: { id: from.id, name: from.name }, moved, same_name_classes: sameClasses,
        after: { id: after.id, name: after.name, date_start: after.date_start, date_end: after.date_end, venue: after.venue, external_event_id: after.external_event_id, slug: after.slug },
      };
      // The deleted row goes into the audit log so it can be put back by hand.
      if (!dryRun) audit(req, 'event.merge', 'events', intoId, { from_id: fromId, take, moved, from_row: from });
      return summary;
    });
  }));
};
