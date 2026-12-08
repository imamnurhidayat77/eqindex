// Organiser console, one workspace per show (migration 140, ESNZ spec 6.1):
// create or clone a show, basics (autosaved field by field), the build
// checklist, publish, team (scorer / verifier / entry secretary), notices,
// finance summary and close. Classes, start lists and scoring stay in
// routes/liveScoring.js; entries in routes/entries.js. Mounted on
// /organizer/live/* and /admin/live/* (lib/liveAccess both()).
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { bustCache } = require('../middleware/cache');
const { both, organizerGate, ORGANIZER_BASE, abilities, canShow, UUID_RE } = require('../lib/liveAccess');
const S = require('../lib/organiserShow');
const SP = require('../lib/showSponsors');
const O = require('../lib/showOffice');
const L = require('../lib/liveScoring');
const { showNotices } = require('./entries');
const { entryBase } = require('../lib/entries');

const refuse = (status, message) => Object.assign(new Error(message), { status });
const actorOf = (req) => `${req.authUser.name} <${req.authUser.id}>`.slice(0, 200);
const MAX_SHOWS = 200;
const ROLE_LABEL = { scorer: 'Scorer', verifier: 'Verifier', entries: 'Entry secretary' };

const slugOf = (name, day) => `${String(name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)}-${day}`;

async function inTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Show + state + entry settings in one row.
async function loadShow(db, id) {
  const { rows } = await db.query(
    `SELECT e.id, e.name, e.venue, e.region, e.description, e.date_start::TEXT AS date_start, e.date_end::TEXT AS date_end,
            e.is_active, e.organizer_id, o.name AS organizer_name,
            s.event_id IS NOT NULL AS has_state, s.cloned_from, s.published_at, s.published_by, s.closed_at, s.closed_by, s.close_note,
            COALESCE(s.combined_roles, true) AS combined_roles, s.contact_name, s.contact_phone,
            es.opens_at, es.closes_at, es.contact_email, es.info, es.office_fee_cents, es.late_entries, es.late_fee_cents
       FROM events e LEFT JOIN organizers o ON o.id = e.organizer_id
       LEFT JOIN show_state s ON s.event_id = e.id LEFT JOIN entry_settings es ON es.event_id = e.id
      WHERE e.id = $1`, [id]);
  const show = rows[0];
  if (!show) throw refuse(404, 'Show not found');
  // A show from before the console: treat as published.
  if (!show.has_state) show.published_at = show.published_at || 'before-console';
  return show;
}

async function showClasses(db, id) {
  const { rows } = await db.query(
    `SELECT lc.id, lc.name, lc.class_no, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at, lc.ring,
            lc.height_cm, lc.format, lc.series_key, lc.status, lc.entries_open, lc.entry_fee_cents, lc.max_entries, lc.hc_allowed, lc.hc_fee_cents, lc.sponsor_id, lc.sponsor_price_cents, lc.prize_cents, lc.article, lc.note, lc.interval_seconds, lc.delay_minutes,
            (SELECT sp.name FROM show_sponsors sp WHERE sp.id = lc.sponsor_id) AS sponsor_name,
            lc.current_entry_id, lc.signed_off_at, lc.published_at,
            (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND NOT le.scratched) AS starters,
            (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND le.scratched) AS scratched,
            (SELECT COUNT(DISTINCT x.entry_id)::INT FROM (
               SELECT DISTINCT ON (ls.entry_id, ls.round) ls.entry_id, ls.status
                 FROM live_scores ls JOIN live_entries le ON le.id = ls.entry_id WHERE le.live_class_id = lc.id
                ORDER BY ls.entry_id, ls.round, ls.created_at DESC, ls.id DESC) x
              WHERE x.status <> 'voided') AS scored, -- a removed score no longer counts
            (SELECT rd.status FROM result_drafts rd WHERE rd.filename LIKE '%[live ' || lc.id || ']' ORDER BY rd.created_at DESC LIMIT 1) AS review_status
       FROM live_classes lc WHERE lc.event_id = $1
      ORDER BY lc.class_date, lc.ring NULLS FIRST, lc.starts_at NULLS LAST, lc.class_no NULLS LAST, lc.name`, [id]);
  return rows;
}

async function showTeam(db, id) {
  const { rows } = await db.query(
    `SELECT t.id, t.role, t.user_id, u.name, u.email, t.created_at FROM show_team t JOIN users u ON u.id = t.user_id
      WHERE t.event_id = $1 ORDER BY t.role, u.name`, [id]);
  return rows;
}

async function orderCounts(db, id) {
  const { rows } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE status = 'paid')::INT AS paid, COUNT(*) FILTER (WHERE status = 'pending')::INT AS unpaid,
            COUNT(*) FILTER (WHERE status = 'cancelled')::INT AS cancelled,
            COALESCE(SUM(total_cents) FILTER (WHERE status = 'paid'), 0)::INT AS paid_cents,
            COALESCE(SUM(total_cents) FILTER (WHERE status = 'pending'), 0)::INT AS unpaid_cents
       FROM entry_orders WHERE event_id = $1`, [id]);
  return rows[0];
}

async function fullView(req, id) {
  const [show, classes, team, orders, notices] = await Promise.all([
    loadShow(pool, id), showClasses(pool, id), showTeam(pool, id), orderCounts(pool, id), showNotices(pool, id)]);
  const steps = S.checklist({ show, classes, team, pendingOrders: orders.unpaid });
  return {
    show: { ...show, state: S.lifecycle(show.has_state ? show : null, show.is_active) },
    steps, classes, team, orders, notices,
    can: abilities(req.liveAccess, { id, organizer_id: show.organizer_id, combined_roles: show.combined_roles }),
  };
}

// Copy a show's reusable structure (spec 6.1): classes (dates moved with the
// show, entries closed, nothing scored), extras, show info, contact, roles
// policy. Never entries, payments, start lists, results or team.
async function cloneInto(client, fromId, toId, toStart) {
  const from = (await client.query('SELECT date_start::TEXT AS d FROM events WHERE id = $1', [fromId])).rows[0];
  const classes = (await client.query(
    `SELECT name, class_date::TEXT AS class_date, ring, height_cm, format, starts_at, interval_seconds, entry_fee_cents, class_no, max_entries, series_key, hc_allowed, hc_fee_cents, sponsor_id, prize_cents, article, note
       FROM live_classes WHERE event_id = $1`, [fromId])).rows;
  for (const c of classes) {
    await client.query(
      `INSERT INTO live_classes (event_id, name, class_date, ring, height_cm, format, starts_at, interval_seconds, entry_fee_cents, class_no, max_entries, series_key, hc_allowed, hc_fee_cents, sponsor_id, prize_cents, article, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [toId, c.name, S.shiftDate(c.class_date, from.d, toStart), c.ring, c.height_cm, c.format, c.starts_at, c.interval_seconds,
        c.entry_fee_cents, c.class_no, c.max_entries, c.series_key, c.hc_allowed, c.hc_fee_cents, c.sponsor_id, c.prize_cents || [], c.article, c.note]);
  }
  // Same organiser, same sponsor library: the sponsor line-up carries over.
  await client.query(
    `INSERT INTO event_sponsors (event_id, sponsor_id, tier, sort)
     SELECT $2, es.sponsor_id, es.tier, es.sort FROM event_sponsors es JOIN show_sponsors s ON s.id = es.sponsor_id
      WHERE es.event_id = $1 AND s.active AND s.organizer_id IS NOT NULL`, [fromId, toId]);
  // A copy for another organiser cannot use this organiser's logos.
  await client.query(
    `DELETE FROM event_sponsors es WHERE es.event_id = $1
        AND NOT EXISTS (SELECT 1 FROM show_sponsors s WHERE s.id = es.sponsor_id AND ${SP.LIBRARY_WHERE})`, [toId]);
  await client.query(
    `UPDATE live_classes lc SET sponsor_id = NULL WHERE lc.event_id = $1 AND lc.sponsor_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM show_sponsors s WHERE s.id = lc.sponsor_id AND ${SP.LIBRARY_WHERE})`, [toId]);
  await client.query(
    `INSERT INTO entry_extras (event_id, name, note, price_cents, required, max_height_cm, sort)
     SELECT $2, name, note, price_cents, required, max_height_cm, sort FROM entry_extras WHERE event_id = $1 AND active`, [fromId, toId]);
  await client.query(
    `INSERT INTO entry_settings (event_id, info, contact_email, change_fee_cents, office_fee_cents, late_entries, late_fee_cents,
                                 refund_before_pct, refund_after_pct, refund_note, gst_number,
                                 pay_card, pay_bank, card_fee_pct, card_fee_fixed_cents, bank_account_name, bank_account_number, bank_note, bank_hold_days)
     SELECT $2, info, contact_email, change_fee_cents, office_fee_cents, late_entries, late_fee_cents,
            refund_before_pct, refund_after_pct, refund_note, gst_number,
            pay_card, pay_bank, card_fee_pct, card_fee_fixed_cents, bank_account_name, bank_account_number, bank_note, bank_hold_days FROM entry_settings WHERE event_id = $1`, [fromId, toId]);
  await client.query(
    `UPDATE show_state t SET combined_roles = f.combined_roles, contact_name = f.contact_name, contact_phone = f.contact_phone
       FROM show_state f WHERE f.event_id = $1 AND t.event_id = $2`, [fromId, toId]);
  return classes.length;
}

module.exports = function mountOrganiserShowRoutes(app) {
  // Who am I on the console: organiser profile, admin, and team jobs.
  app.get(`${ORGANIZER_BASE}/me`, organizerGate(), asyncH(async (req, res) => {
    const a = req.liveAccess;
    const org = a.org ? (await pool.query('SELECT id, name FROM organizers WHERE id = $1', [a.org])).rows[0] : null;
    const { rows: team } = await pool.query(
      `SELECT t.event_id, t.role, e.name AS event_name FROM show_team t JOIN events e ON e.id = t.event_id
        WHERE t.user_id = $1 ORDER BY e.date_start DESC`, [req.authUser.id]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: { admin: a.admin, organizer: org || null, team: team.map((t) => ({ ...t, role_label: ROLE_LABEL[t.role] })) } });
  }));

  // Series a class can count toward (the registry the importer checks against).
  both(app, 'get', '/series', null, asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT series_key AS key, COALESCE(NULLIF(display_name, ''), INITCAP(REPLACE(series_key, '-', ' '))) AS name
         FROM series_info ORDER BY 2`);
    res.set('Cache-Control', 'private, max-age=300');
    res.json({ data: rows });
  }), 'view');

  // The shows this person works on (admin: shows with console activity or recent).
  both(app, 'get', '/shows', null, asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT e.id, e.name, e.venue, e.date_start::TEXT AS date_start, e.date_end::TEXT AS date_end, e.is_active,
              o.name AS organizer_name, s.event_id IS NOT NULL AS has_state, s.published_at, s.closed_at,
              (SELECT COUNT(*)::INT FROM live_classes lc WHERE lc.event_id = e.id) AS classes,
              (SELECT COUNT(*)::INT FROM entry_orders eo WHERE eo.event_id = e.id AND eo.status = 'paid') AS paid_entries,
              (SELECT COUNT(*)::INT FROM live_classes lc WHERE lc.event_id = e.id AND lc.status = 'live') AS live_classes
         FROM events e LEFT JOIN show_state s ON s.event_id = e.id LEFT JOIN organizers o ON o.id = e.organizer_id
        WHERE CASE WHEN $1::UUID IS NULL
                   THEN s.event_id IS NOT NULL OR EXISTS (SELECT 1 FROM live_classes lc WHERE lc.event_id = e.id)
                   ELSE e.organizer_id = $1 OR e.id = ANY($2::UUID[]) END
        ORDER BY e.date_start DESC LIMIT ${MAX_SHOWS}`, [req.liveOrg, req.liveTeam]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: rows.map((r) => ({ ...r, state: S.lifecycle(r.has_state ? r : null, r.is_active), roles: [...(req.liveAccess.team.get(r.id) || [])] })) });
  }), 'view');

  // New show (draft), from scratch or cloned from one of your shows.
  both(app, 'post', '/shows', null, asyncH(async (req, res) => {
    const a = req.liveAccess;
    if (!a.admin && !a.org) throw refuse(403, 'Only an organiser account can create shows');
    const v = S.cleanShow(req.body);
    S.checkDates(v.date_start, v.date_end);
    const cloneFrom = req.body?.clone_from ? String(req.body.clone_from) : null;
    if (cloneFrom && !(await canShow(req, cloneFrom, 'manage'))) throw refuse(400, 'You can only copy one of your own shows');
    const organizerId = a.admin ? (UUID_RE.test(String(req.body?.organizer_id || '')) ? req.body.organizer_id : null) : a.org;
    const dupe = await pool.query('SELECT id FROM events WHERE lower(name) = lower($1) AND date_start = $2 LIMIT 1', [v.name, v.date_start]);
    if (dupe.rows.length) throw refuse(409, 'A show with this name and date already exists');
    const out = await inTx(async (client) => {
      let slug = slugOf(v.name, v.date_start);
      if ((await client.query('SELECT 1 FROM events WHERE slug = $1', [slug])).rows.length) slug += `-${Date.now().toString(36).slice(-4)}`;
      const id = (await client.query(
        `INSERT INTO events (name, venue, region, description, date_start, date_end, season, slug, source, organizer_id, is_active, event_type)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'MANUAL',$9,false,'Show') RETURNING id`,
        [v.name, v.venue, v.region, v.description, v.date_start, v.date_end, S.seasonOf(v.date_start), slug, organizerId])).rows[0].id;
      await client.query(
        'INSERT INTO show_state (event_id, cloned_from, contact_name, contact_phone) VALUES ($1,$2,$3,$4)',
        [id, cloneFrom, v.contact_name ?? null, v.contact_phone ?? null]);
      const copied = cloneFrom ? await cloneInto(client, cloneFrom, id, v.date_start) : 0;
      return { id, copied };
    });
    await audit(req, 'show.create', 'event', out.id, { name: v.name, clone_from: cloneFrom, classes_copied: out.copied });
    res.status(201).json({ data: out });
  }));

  both(app, 'get', '/shows/:id', 'event', asyncH(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: await fullView(req, req.params.id) });
  }), 'view');

  // Basics, one or more fields (the form autosaves each field). Never publishes.
  both(app, 'patch', '/shows/:id', 'event', asyncH(async (req, res) => {
    const v = S.cleanShow(req.body, { partial: true });
    if (!Object.keys(v).length) throw refuse(400, 'Nothing to save');
    const cur = await loadShow(pool, req.params.id);
    if (cur.closed_at) throw refuse(409, 'This show is closed');
    const start = v.date_start || cur.date_start, end = v.date_end || cur.date_end;
    if (v.date_start || v.date_end) S.checkDates(start, end);
    const ev = ['name', 'venue', 'region', 'description', 'date_start', 'date_end'].filter((k) => k in v);
    const st = ['contact_name', 'contact_phone', 'combined_roles'].filter((k) => k in v);
    await inTx(async (client) => {
      if (ev.length) {
        if ('date_start' in v) { ev.push('season'); v.season = S.seasonOf(v.date_start); }
        await client.query(`UPDATE events SET ${ev.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`,
          [req.params.id, ...ev.map((k) => v[k])]);
      }
      await client.query('INSERT INTO show_state (event_id, published_at) VALUES ($1, NOW()) ON CONFLICT (event_id) DO NOTHING', [req.params.id]);
      if (st.length) {
        await client.query(`UPDATE show_state SET ${st.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE event_id = $1`,
          [req.params.id, ...st.map((k) => v[k])]);
      }
    });
    await audit(req, 'show.update', 'event', req.params.id, v);
    bustCache('/events');
    res.json({ data: { ok: true } });
  }));

  // Publish: the build checklist must be clear. Makes the show public.
  both(app, 'post', '/shows/:id/publish', 'event', asyncH(async (req, res) => {
    const view = await fullView(req, req.params.id);
    if (view.show.state === 'closed') throw refuse(409, 'This show is closed');
    const blockers = S.publishBlockers(view.steps);
    if (blockers.length) throw Object.assign(refuse(409, `Not ready to publish: ${blockers.join('. ')}`), { blockers });
    await inTx(async (client) => {
      await client.query('INSERT INTO show_state (event_id) VALUES ($1) ON CONFLICT (event_id) DO NOTHING', [req.params.id]);
      await client.query('UPDATE show_state SET published_at = NOW(), published_by = $2, updated_at = NOW() WHERE event_id = $1', [req.params.id, actorOf(req)]);
      await client.query('UPDATE events SET is_active = true, updated_at = NOW() WHERE id = $1', [req.params.id]);
    });
    await audit(req, 'show.publish', 'event', req.params.id, {});
    bustCache('/events');
    res.json({ data: { ok: true } });
  }));

  // Close: every run class official and no unpaid entries left.
  both(app, 'post', '/shows/:id/close', 'event', asyncH(async (req, res) => {
    const note = String(req.body?.note || '').trim().slice(0, 1000) || null;
    const view = await fullView(req, req.params.id);
    if (view.show.state === 'closed') throw refuse(409, 'This show is already closed');
    if (view.show.state === 'draft') throw refuse(409, 'Publish the show first');
    const blockers = S.closeBlockers(view.steps);
    if (blockers.length) throw Object.assign(refuse(409, `Not ready to close: ${blockers.join('. ')}`), { blockers });
    await pool.query('INSERT INTO show_state (event_id, published_at) VALUES ($1, NOW()) ON CONFLICT (event_id) DO NOTHING', [req.params.id]);
    await pool.query('UPDATE show_state SET closed_at = NOW(), closed_by = $2, close_note = $3, updated_at = NOW() WHERE event_id = $1',
      [req.params.id, actorOf(req), note]);
    await audit(req, 'show.close', 'event', req.params.id, { note });
    res.json({ data: { ok: true } });
  }));

  // ---------- team ----------
  both(app, 'post', '/shows/:id/team', 'event', asyncH(async (req, res) => {
    const v = S.cleanMember(req.body);
    const user = (await pool.query('SELECT id, name FROM users WHERE lower(email) = $1', [v.email])).rows[0];
    if (!user) throw refuse(404, 'No EQIndex account uses that email. Ask them to sign up first (free), then add them.');
    const { rows } = await pool.query(
      `INSERT INTO show_team (event_id, user_id, role, added_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT (event_id, user_id, role) DO NOTHING RETURNING id`, [req.params.id, user.id, v.role, actorOf(req)]);
    if (!rows.length) throw refuse(409, `${user.name} is already ${ROLE_LABEL[v.role].toLowerCase()} on this show`);
    await audit(req, 'show.team.add', 'event', req.params.id, { user_id: user.id, role: v.role });
    res.status(201).json({ data: { id: rows[0].id, name: user.name } });
  }));

  both(app, 'delete', '/shows/:id/team/:memberId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.memberId)) throw refuse(404, 'Not on the team');
    const { rows } = await pool.query('DELETE FROM show_team WHERE id = $1 AND event_id = $2 RETURNING user_id, role', [req.params.memberId, req.params.id]);
    if (!rows.length) throw refuse(404, 'Not on the team');
    await audit(req, 'show.team.remove', 'event', req.params.id, rows[0]);
    res.json({ data: { ok: true } });
  }));

  // ---------- notices (entry page + live page) ----------
  both(app, 'post', '/shows/:id/notices', 'event', asyncH(async (req, res) => {
    const v = S.cleanNotice(req.body);
    const { rows } = await pool.query(
      'INSERT INTO show_notices (event_id, message, urgent, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
      [req.params.id, v.message, v.urgent, actorOf(req)]);
    await pool.query('UPDATE live_classes SET updated_at = NOW() WHERE event_id = $1', [req.params.id]);
    await audit(req, 'show.notice', 'event', req.params.id, { notice_id: rows[0].id, urgent: v.urgent });
    res.status(201).json({ data: { id: rows[0].id } });
  }));

  both(app, 'delete', '/shows/:id/notices/:noticeId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.noticeId)) throw refuse(404, 'Notice not found');
    const { rowCount } = await pool.query(
      'UPDATE show_notices SET removed_at = NOW() WHERE id = $1 AND event_id = $2 AND removed_at IS NULL', [req.params.noticeId, req.params.id]);
    if (!rowCount) throw refuse(404, 'Notice not found');
    await audit(req, 'show.notice.remove', 'event', req.params.id, { notice_id: req.params.noticeId });
    res.json({ data: { ok: true } });
  }));

  // ---------- on the day ----------
  // Running late (or early) in one ring: move the delay of this class and the
  // later classes in the same ring on the same day, so every rider's
  // estimated time moves with it.
  both(app, 'post', '/shows/:id/shift', 'event', asyncH(async (req, res) => {
    const v = S.cleanShift(req.body);
    const moved = await inTx(async (client) => {
      const classes = (await client.query(
        `SELECT id, class_date::TEXT AS class_date, ring, to_char(starts_at, 'HH24:MI') AS starts_at, class_no, status, delay_minutes
           FROM live_classes WHERE event_id = $1 FOR UPDATE`, [req.params.id])).rows;
      const targets = S.shiftTargets(classes, v);
      if (!targets) throw refuse(404, 'That class is not in this show');
      for (const c of targets) {
        await client.query('UPDATE live_classes SET delay_minutes = $2 WHERE id = $1', [c.id, S.clampDelay(Number(c.delay_minutes || 0) + v.minutes)]);
      }
      return targets.map((c) => c.id);
    });
    await audit(req, 'live.ring.shift', 'event', req.params.id, { ...v, classes: moved.length });
    res.json({ data: { classes: moved.length } });
  }), 'score');

  // The day's plan: per class the projected start and end in its ring (from
  // the real pace where riders have gone), and riders whose starts in
  // different classes are too close together (Equipe "time between starts").
  both(app, 'get', '/shows/:id/plan', 'event', asyncH(async (req, res) => {
    const id = req.params.id;
    const [classes, entries, firsts] = await Promise.all([
      showClasses(pool, id),
      pool.query(`SELECT le.id, le.live_class_id, le.rider_name, le.horse_name, le.start_order, le.scratched
                    FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id WHERE lc.event_id = $1`, [id]),
      pool.query(`SELECT le.live_class_id, MIN(ls.created_at) AS at FROM live_scores ls JOIN live_entries le ON le.id = ls.entry_id
                    JOIN live_classes lc ON lc.id = le.live_class_id WHERE lc.event_id = $1 AND ls.round = 'r1' GROUP BY le.id, le.live_class_id`, [id]),
    ]);
    const stamps = new Map();
    for (const r of firsts.rows) {
      if (!stamps.has(r.live_class_id)) stamps.set(r.live_class_id, []);
      stamps.get(r.live_class_id).push(r.at);
    }
    const nz = new Date().toLocaleString('en-CA', { timeZone: 'Pacific/Auckland', hourCycle: 'h23' });
    const [today, clock] = [nz.slice(0, 10), nz.slice(12, 17)];
    const rings = new Map();
    for (const c of classes) {
      const k = `${c.class_date}|${(c.ring || '').trim().toLowerCase()}`;
      if (!rings.has(k)) rings.set(k, []);
      rings.get(k).push({ ...c, pace_seconds: O.realPace(stamps.get(c.id) || []), done: c.scored });
    }
    const plan = {};
    for (const list of rings.values()) {
      const nowMinutes = list[0].class_date === today ? L.toMinutes(clock) : null;
      for (const p of O.ringPlan(list, { nowMinutes })) plan[p.id] = { ...p, pace_seconds: list.find((c) => c.id === p.id).pace_seconds };
    }
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: { plan, clashes: O.riderClashes(classes, entries.rows), gap_minutes: O.DEFAULT_GAP_MIN } });
  }), 'view');

  // ---------- finance ----------
  // Money in by payment method, still owed, per class and per extra.
  // Card payments: the show's organiser connects their own Stripe account, so
  // entry money goes to them and EQIndex never holds it (Stripe Connect, standard account).
  async function organiserOf(id) {
    const o = (await pool.query(
      `SELECT g.id, g.name, g.contact_email, g.stripe_account_id, g.stripe_charges_enabled, g.stripe_payouts_enabled
         FROM events e LEFT JOIN organizers g ON g.id = e.organizer_id WHERE e.id = $1`, [id])).rows[0];
    if (!o?.id) throw refuse(409, 'Link this show to an organiser first (System > Organisers)');
    return o;
  }
  const stripeApi = () => {
    if (!process.env.STRIPE_SECRET_KEY) throw refuse(503, 'Card payments are not available yet');
    return require('stripe')(process.env.STRIPE_SECRET_KEY);
  };
  const paymentsView = (o) => ({
    connected: !!o.stripe_account_id, charges_enabled: !!o.stripe_charges_enabled, payouts_enabled: !!o.stripe_payouts_enabled,
    organizer_name: o.name,
  });

  both(app, 'get', '/shows/:id/payments', 'event', asyncH(async (req, res) => {
    let o = await organiserOf(req.params.id);
    // Refresh from Stripe while the sign-up is unfinished (the organiser just came back from it).
    if (o.stripe_account_id && !o.stripe_charges_enabled && process.env.STRIPE_SECRET_KEY) {
      try {
        const acct = await stripeApi().accounts.retrieve(o.stripe_account_id);
        o = (await pool.query(
          `UPDATE organizers SET stripe_charges_enabled = $2, stripe_payouts_enabled = $3 WHERE id = $1
           RETURNING id, name, contact_email, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled`,
          [o.id, !!acct.charges_enabled, !!acct.payouts_enabled])).rows[0];
      } catch (e) { console.error('[connect] refresh failed:', e.message); }
    }
    res.json({ data: paymentsView(o) });
  }), 'manage');

  // Start (or resume) the Stripe sign-up; returns the Stripe page to open.
  both(app, 'post', '/shows/:id/payments/connect', 'event', asyncH(async (req, res) => {
    const o = await organiserOf(req.params.id);
    const api = stripeApi();
    let account = o.stripe_account_id;
    if (!account) {
      // One account per organiser, even when two requests race.
      const made = await api.accounts.create({
        type: 'standard', country: 'NZ', email: o.contact_email || undefined, business_profile: { name: o.name },
        metadata: { eqindex_organizer_id: o.id },
      }, { idempotencyKey: `organiser-account-${o.id}` });
      account = (await pool.query(
        'UPDATE organizers SET stripe_account_id = COALESCE(stripe_account_id, $2) WHERE id = $1 RETURNING stripe_account_id', [o.id, made.id])).rows[0].stripe_account_id;
      await audit(req, 'organizer.stripe.connect', 'organizer', o.id, { account });
    }
    const back = `${entryBase(req)}/organizer/shows/${req.params.id}?tab=build#money`;
    const link = await api.accountLinks.create({ account, type: 'account_onboarding', refresh_url: back, return_url: back });
    res.json({ data: { url: link.url } });
  }), 'manage');

  both(app, 'get', '/shows/:id/finance', 'event', asyncH(async (req, res) => {
    const id = req.params.id;
    const [methods, classes, extras, orders] = await Promise.all([
      pool.query(`SELECT COALESCE(payment_method, 'stripe') AS method, COUNT(*)::INT AS entries, SUM(total_cents)::INT AS cents
                    FROM entry_orders WHERE event_id = $1 AND status = 'paid' GROUP BY 1 ORDER BY 1`, [id]),
      pool.query(`SELECT lc.id, lc.name, lc.class_no, lc.class_date::TEXT AS class_date,
                         COUNT(o.id) FILTER (WHERE o.status = 'paid')::INT AS paid, COALESCE(SUM(oc.fee_cents) FILTER (WHERE o.status = 'paid'), 0)::INT AS cents,
                         COUNT(o.id) FILTER (WHERE o.status = 'pending')::INT AS unpaid
                    FROM live_classes lc LEFT JOIN entry_order_classes oc ON oc.live_class_id = lc.id LEFT JOIN entry_orders o ON o.id = oc.order_id
                   WHERE lc.event_id = $1 GROUP BY lc.id ORDER BY lc.class_date, lc.class_no NULLS LAST, lc.name`, [id]),
      pool.query(`SELECT x.name, COUNT(*)::INT AS sold, SUM(x.price_cents)::INT AS cents FROM entry_order_extras x JOIN entry_orders o ON o.id = x.order_id
                   WHERE o.event_id = $1 AND o.status = 'paid' GROUP BY x.name ORDER BY x.name`, [id]),
      orderCounts(pool, id),
    ]);
    const [refunds, settings, prized] = await Promise.all([
      pool.query(`SELECT r.method, COUNT(*)::INT AS refunds, SUM(r.amount_cents)::INT AS cents
                    FROM entry_refunds r JOIN entry_orders o ON o.id = r.order_id WHERE o.event_id = $1 GROUP BY 1 ORDER BY 1`, [id]),
      pool.query('SELECT gst_number FROM entry_settings WHERE event_id = $1', [id]),
      pool.query(`SELECT id FROM live_classes WHERE event_id = $1 AND cardinality(prize_cents) > 0
                   ORDER BY class_date, class_no NULLS LAST, name`, [id]),
    ]);
    // Prize money from the current placings (provisional until the class is signed off).
    const { loadClass } = require('./liveScoring');
    const prizes = [];
    for (const { id: classId } of prized.rows) {
      const { cls, ranked } = await loadClass(pool, classId);
      const split = O.prizeSplit(ranked.map((r) => ({ entry_id: r.entry.id, place: r.place })), cls.prize_cents);
      const winners = ranked.filter((r) => split[r.entry.id])
        .map((r) => ({ place: r.place, rider_name: r.entry.rider_name, horse_name: r.entry.horse_name, cents: split[r.entry.id] }));
      prizes.push({ id: cls.id, name: cls.name, class_no: cls.class_no, class_date: cls.class_date, official: cls.status === 'official',
        offered_cents: cls.prize_cents.reduce((t, v) => t + v, 0), winners });
    }
    const refundedCents = refunds.rows.reduce((t, r) => t + r.cents, 0);
    const netCents = orders.paid_cents - refundedCents;
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: {
      methods: methods.rows, classes: classes.rows, extras: extras.rows, orders, refunds: refunds.rows, prizes,
      totals: { refunded_cents: refundedCents, net_cents: netCents, gst_cents: O.gstIncluded(netCents),
        prizes_cents: prizes.reduce((t, c) => t + c.winners.reduce((s, w) => s + w.cents, 0), 0) },
      gst_number: settings.rows[0]?.gst_number || null,
    } });
  }), 'manage');
};
