// Live scoring pilot (migration 138). Admin side: set up a class and its
// start list, score riders ring-side, sign the class off. Public side: the
// live page polls GET /live/classes/:id. Rules are in lib/liveScoring.js.
//
// Sign-off returns the class as import records; the console then saves them
// with POST /admin/import (update_existing) so placing, points, series and
// undo work exactly as for any other import, and reports back to /published.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { both, isOrganizerRoute, allowed, abilities, canShow } = require('../lib/liveAccess');
const { cleanRecords } = require('../lib/resultDrafts');
const { normName, loadSeriesKeys } = require('../lib/assist');
const { suggestSeriesKey } = require('../lib/seriesKeys');
const { equipeMeetingSections, equipeStartList } = require('../lib/equipe');
const L = require('../lib/liveScoring');
const SP = require('../lib/showSponsors');
const { throttled } = require('../lib/ratelimit');

const notFound = () => Object.assign(new Error('Live class not found'), { status: 404 });
const refuse = (status, message) => Object.assign(new Error(message), { status });
const LOCKED = 'This class is signed off. Reopen it (with a reason) to change anything.';
const EQUIPE_ID_RE = /^\d{1,10}$/;
// Public list: classes from yesterday up to a week ahead, NZ time.
const PUBLIC_DAYS_BACK = 1;
const PUBLIC_DAYS_AHEAD = 7;

const actorOf = (req) => `${req.authUser.name} <${req.authUser.id}>`.slice(0, 200);

// Second check inside a handler (the route guard already resolved the show).
function must(req, action) {
  if (!allowed(req.liveAccess, req.liveShow, action)) {
    throw refuse(403, action === 'score' ? 'Only a scorer on this show can do that' : 'Only the show organiser can change this');
  }
}
// The role a sign-off or reopen was done in, for the audit trail.
function roleUsed(req) {
  const a = req.liveAccess;
  if (a.admin) return 'admin';
  if (a.team.get(req.liveShow.id)?.has('verifier')) return 'verifier';
  return 'organiser (combined roles)';
}
// What a scorer may change while a class runs: who is on course, the delay, and the pace.
const RUNNING_FIELDS = new Set(['current_entry_id', 'delay_minutes', 'interval_seconds']);

function checkId(id) {
  if (!L.UUID_RE.test(String(id))) throw notFound();
}

// An organiser's signed-off class waits in Results review as a draft whose
// file name ends with this tag, so the console can show where it stands.
const draftTag = (id) => `[live ${id}]`;
const draftName = (cls) => `Live scoring: ${String(cls.name).slice(0, 120)} ${draftTag(cls.id)}`;
async function reviewDraft(db, id) {
  const { rows } = await db.query(
    `SELECT id, status FROM result_drafts WHERE filename LIKE '%' || $1 ORDER BY created_at DESC LIMIT 1`, [draftTag(id)]);
  return rows[0] || null;
}

// Everything about one class: rows, current scores, history, placings.
// Series for a class: a known key, 'none', or (blank) the guess from its name.
async function resolveSeries(key, className) {
  const known = await loadSeriesKeys();
  if (key === L.NOT_SERIES) return key;
  if (key) {
    if (known && !known.has(key)) throw refuse(400, 'Unknown series');
    return key;
  }
  const guess = suggestSeriesKey(className);
  return guess && (!known || known.has(guess)) ? guess : null;
}

async function loadClass(db, id, { lock = false } = {}) {
  checkId(id);
  const cls = (await db.query(
    `SELECT lc.*, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at,
            e.name AS event_name, e.slug AS event_slug, e.is_active AS event_active, sp.name AS sponsor_name
       FROM live_classes lc JOIN events e ON e.id = lc.event_id LEFT JOIN show_sponsors sp ON sp.id = lc.sponsor_id
      WHERE lc.id = $1 ${lock ? 'FOR UPDATE OF lc' : ''}`, [id])).rows[0];
  if (!cls) throw notFound();
  const entries = (await db.query(
    'SELECT id, start_order, rider_name, horse_name, scratched, hc FROM live_entries WHERE live_class_id = $1 ORDER BY start_order', [id])).rows;
  const history = (await db.query(
    `SELECT s.id, s.entry_id, s.round, s.faults::FLOAT AS faults, s.time_faults::FLOAT AS time_faults,
            s.time_seconds::FLOAT AS time_seconds, s.status, s.reason, s.actor, s.created_at
       FROM live_scores s JOIN live_entries e ON e.id = s.entry_id
      WHERE e.live_class_id = $1 ORDER BY s.created_at`, [id])).rows;
  const current = L.currentScores(history);
  const ranked = L.rankEntries(cls.format, entries, current);
  const times = L.estimatedTimes(cls, entries);
  const lastScore = history.length ? history[history.length - 1].created_at : null;
  const lastUpdate = [cls.updated_at, lastScore].filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0];
  return { cls, entries, history, ranked, times, lastUpdate };
}

// Riders still to go, in start order, starting after the current rider.
function upNext(entries, ranked, currentId, n) {
  const toGo = new Set(ranked.filter((r) => r.state === 'to_go').map((r) => r.entry.id));
  const order = entries.filter((e) => toGo.has(e.id));
  const cur = entries.find((e) => e.id === currentId);
  const after = cur ? order.filter((e) => e.start_order > cur.start_order) : order;
  return after.filter((e) => e.id !== currentId).slice(0, n);
}

const scoreOut = (s) => (s ? { faults: s.faults, time_faults: s.time_faults, time_seconds: s.time_seconds, status: s.status } : null);

// Public shape: names carry normalized_* so the privacy mask can hide
// opted-out riders and horses (middleware/privacy-mask.js).
function publicRow(r, times, amended) {
  const e = r.entry;
  return {
    entry_id: e.id, start_order: e.start_order, rider_name: e.rider_name, horse_name: e.horse_name,
    normalized_rider: normName(e.rider_name), normalized_horse: normName(e.horse_name),
    est_time: times[e.id] || null, state: r.state, place: r.place, hc: !!e.hc, r1: scoreOut(r.r1), r2: scoreOut(r.r2),
    second_round_due: r.second_round_due, amended: amended.has(e.id),
  };
}

function publicView(data) {
  const { cls, entries, history, ranked, times, lastUpdate } = data;
  const counts = new Map();
  for (const s of history) counts.set(`${s.entry_id}|${s.round}`, (counts.get(`${s.entry_id}|${s.round}`) || 0) + 1);
  const amended = new Set([...counts].filter(([, n]) => n > 1).map(([k]) => k.split('|')[0]));
  const rows = ranked.map((r) => publicRow(r, times, amended));
  const byId = new Map(rows.map((r) => [r.entry_id, r]));
  const current = cls.status !== 'official' && cls.current_entry_id ? byId.get(cls.current_entry_id) || null : null;
  return {
    class: {
      id: cls.id, name: cls.name, ring: cls.ring, class_date: cls.class_date, height_cm: cls.height_cm, format: cls.format,
      status: cls.status, starts_at: cls.starts_at, delay_minutes: cls.delay_minutes, signed_off_at: cls.signed_off_at, class_no: cls.class_no,
    },
    event: { id: cls.event_id, name: cls.event_name, slug: cls.event_slug },
    current,
    on_deck: cls.status === 'official' ? [] : upNext(entries, ranked, current?.entry_id, 3).map((e) => byId.get(e.id)),
    rows,
    last_update: lastUpdate,
  };
}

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

async function equipe(fn) {
  try { return await fn(); }
  catch { throw refuse(502, 'Could not reach Equipe. Check the meeting number, or type the start list in.'); }
}

const MAX_FOLLOW = 20;
const NAME_MIN = 2;
const NAME_MAX = 60;
const NAME_ROWS = 8;
const NAME_PER_10_MIN = 600;
const SPEAKER_NEXT = 4;

// A Pick Six class locks the moment it starts (first rider on course or
// scored). Never fails the scoring call: the game page locks it on its next load.
async function lockPickSix(id) {
  try { await require('./pickSix').lockIfStarted(id); }
  catch (e) { console.error('[pick-six] lock on start failed:', e.message); }
}

// PIX6 "results are in" push after sign-off. Never fails the sign-off.
async function pushPix6Results(id) {
  try { await require('./pickSix').pushResults(id); }
  catch (e) { console.error('[pix6] results push failed:', e.message); }
}

// Entries with a score that still stands (a removed score does not count).
const standing = (history) => new Set(Object.entries(L.currentScores(history)).filter(([, slot]) => Object.keys(slot).length).map(([id]) => id));

module.exports = function mountLiveScoringRoutes(app) {
  // ---------- public ----------
  app.get('/live', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT lc.id, lc.name, lc.ring, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at,
              lc.delay_minutes, lc.status, e.id AS event_id, e.name AS event_name,
              (SELECT sp.name FROM show_sponsors sp WHERE sp.id = lc.sponsor_id) AS sponsor_name,
              (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND NOT le.scratched) AS starters
         FROM live_classes lc JOIN events e ON e.id = lc.event_id
        WHERE e.is_active IS NOT FALSE
          AND lc.class_date BETWEEN (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE - $1::INT
                                AND (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE + $2::INT
        ORDER BY lc.class_date, lc.starts_at NULLS LAST, lc.name`, [PUBLIC_DAYS_BACK, PUBLIC_DAYS_AHEAD]);
    res.set('Cache-Control', 'no-store');
    res.json({ data: rows });
  }));

  // Riders and horses someone follows (kept in their browser): their starts
  // in live classes over the same days as /live, with time, state and place.
  app.get('/live/follow', asyncH(async (req, res) => {
    const list = (v) => [].concat(v || []).map((x) => L.riderKey(String(x).slice(0, 120))).filter(Boolean);
    const riders = list(req.query.r), horses = list(req.query.h);
    if (!riders.length && !horses.length) return res.json({ data: [] });
    if (riders.length + horses.length > MAX_FOLLOW) throw refuse(400, `Follow at most ${MAX_FOLLOW} riders and horses`);
    const { rows: hits } = await pool.query(
      `SELECT DISTINCT le.live_class_id FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id JOIN events e ON e.id = lc.event_id
        WHERE e.is_active IS NOT FALSE
          AND lc.class_date BETWEEN (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE - $1::INT AND (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE + $2::INT
          AND (lower(regexp_replace(trim(le.rider_name), '\\s+', ' ', 'g')) = ANY($3::TEXT[]) OR lower(regexp_replace(trim(le.horse_name), '\\s+', ' ', 'g')) = ANY($4::TEXT[]))
        LIMIT 60`, [PUBLIC_DAYS_BACK, PUBLIC_DAYS_AHEAD, riders, horses]);
    const out = [];
    for (const { live_class_id: id } of hits) {
      const v = publicView(await loadClass(pool, id));
      const onDeck = new Set(v.on_deck.map((r) => r?.entry_id));
      for (const r of v.rows) {
        if (!riders.includes(L.riderKey(r.rider_name)) && !horses.includes(L.riderKey(r.horse_name))) continue;
        out.push({
          ...r, class_id: v.class.id, class_name: v.class.name, ring: v.class.ring, class_date: v.class.class_date, class_status: v.class.status,
          event_name: v.event.name, on_course: v.current?.entry_id === r.entry_id, on_deck: onDeck.has(r.entry_id),
        });
      }
    }
    out.sort((a, b) => `${a.class_date}${a.est_time || '99'}`.localeCompare(`${b.class_date}${b.est_time || '99'}`));
    res.set('Cache-Control', 'no-store');
    res.json({ data: out });
  }));

  // Name suggestions for the Following box: riders or horses in a start list
  // shown on /live (same days). Names only, the same names /live already shows.
  // The box adds EQIndex names from /entries/lookup under these.
  app.get('/live/names', asyncH(async (req, res) => {
    const type = req.query.type;
    const q = String(req.query.q || '').trim();
    res.set('Cache-Control', 'no-store');
    if (!['rider', 'horse'].includes(type) || q.length < NAME_MIN || q.length > NAME_MAX) return res.json({ data: [] });
    if (await throttled(pool, req.ip || 'x', 'live-names', NAME_PER_10_MIN)) throw refuse(429, 'Too many searches, wait a few minutes');
    const col = type === 'rider' ? 'le.rider_name' : 'le.horse_name';
    const { rows } = await pool.query(
      `SELECT MIN(trim(${col})) AS name FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id JOIN events e ON e.id = lc.event_id
        WHERE e.is_active IS NOT FALSE AND NOT le.scratched AND ${col} ILIKE $3
          AND lc.class_date BETWEEN (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE - $1::INT AND (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE + $2::INT
        GROUP BY lower(regexp_replace(trim(${col}), '\\s+', ' ', 'g'))
        ORDER BY (lower(MIN(trim(${col}))) LIKE lower($4) || '%') DESC, MIN(trim(${col})) LIMIT ${NAME_ROWS}`,
      [PUBLIC_DAYS_BACK, PUBLIC_DAYS_AHEAD, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, q]);
    res.json({ data: rows });
  }));

  app.get('/live/classes/:id', asyncH(async (req, res) => {
    const data = await loadClass(pool, req.params.id);
    if (data.cls.event_active === false) throw notFound(); // draft show
    const { rows: notices } = await pool.query(
      `SELECT id, message, urgent, created_at FROM show_notices WHERE event_id = $1 AND removed_at IS NULL
        ORDER BY urgent DESC, created_at DESC LIMIT 5`, [data.cls.event_id]);
    res.set('Cache-Control', 'no-store');
    res.json({ data: { ...publicView(data), notices, sponsor: await SP.classSponsorOf(pool, data.cls.sponsor_id) } });
  }));

  // ---------- admin: classes ----------
  both(app, 'get', '/classes', null, asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT lc.id, lc.name, lc.ring, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at,
              lc.status, lc.format, lc.published_at, lc.class_no, e.id AS event_id, e.name AS event_name,
              (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND NOT le.scratched) AS starters
         FROM live_classes lc JOIN events e ON e.id = lc.event_id
        WHERE ($1::UUID IS NULL OR e.organizer_id = $1 OR e.id = ANY($2::UUID[]))
          AND ($3::UUID IS NULL OR e.id = $3)
        ORDER BY lc.class_date DESC, lc.starts_at NULLS LAST, lc.name LIMIT 300`,
      [req.liveOrg, req.liveTeam, L.UUID_RE.test(String(req.query.event_id || '')) ? req.query.event_id : null]);
    res.json({ data: rows });
  }), 'view');

  both(app, 'post', '/classes', null, asyncH(async (req, res) => {
    const v = L.cleanClass(req.body, { create: true });
    if (!(await canShow(req, v.event_id, 'manage'))) throw refuse(400, 'That event does not exist');
    if (v.sponsor_id && !(await SP.inLibrary(pool, v.event_id, v.sponsor_id))) throw refuse(400, 'That sponsor is not in this show\'s sponsor list');
    v.series_key = await resolveSeries(v.series_key, v.name);
    const cols = Object.keys(v);
    const { rows } = await pool.query(
      `INSERT INTO live_classes (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      cols.map((c) => v[c]));
    await audit(req, 'live.class.create', 'live_class', rows[0].id, v);
    res.status(201).json({ data: { id: rows[0].id } });
  }));

  both(app, 'get', '/classes/:id', 'class', asyncH(async (req, res) => {
    const data = await loadClass(pool, req.params.id);
    const { cls, history, ranked } = data;
    res.json({
      data: {
        ...publicView(data),
        setup: {
          interval_seconds: cls.interval_seconds, current_entry_id: cls.current_entry_id, signed_off_by: cls.signed_off_by,
          published_at: cls.published_at, external_section_id: cls.external_section_id,
          entry_fee_cents: cls.entry_fee_cents, entries_open: cls.entries_open, max_entries: cls.max_entries,
          series_key: cls.series_key, hc_allowed: cls.hc_allowed, hc_fee_cents: cls.hc_fee_cents, sponsor_id: cls.sponsor_id,
          sponsor_name: cls.sponsor_name, prize_cents: cls.prize_cents || [],
        },
        history,
        blockers: cls.status === 'official' ? [] : L.signOffBlockers(cls.format, ranked),
        review: await reviewDraft(pool, cls.id),
        can: abilities(req.liveAccess, req.liveShow),
      },
    });
  }), 'view');

  // Speaker / commentator view: who is on course and next, with what
  // EQIndex knows about each horse and rider (breeding, rating, rank).
  // Console only; riders and horses who opted out ('anonymous') get no facts.
  both(app, 'get', '/classes/:id/speaker', 'class', asyncH(async (req, res) => {
    const v = publicView(await loadClass(pool, req.params.id));
    const toGo = v.rows.filter((r) => r.state === 'to_go').sort((a, b) => a.start_order - b.start_order);
    const cur = v.current;
    const pick = [cur, ...toGo.filter((r) => r.entry_id !== cur?.entry_id).slice(0, SPEAKER_NEXT)].filter(Boolean);
    const horses = [...new Set(pick.map((r) => r.normalized_horse))], riders = [...new Set(pick.map((r) => r.normalized_rider))];
    const [h, rd] = await Promise.all([
      pool.query(
        `SELECT DISTINCT ON (h.normalized_name) h.normalized_name, h.name, h.sire, h.dam, h.damsire, h.breeder, h.year_of_birth, h.color, h.gender,
                hr.rating, hr.starts, hr.wins, hr.clear_pct, rk.rank
           FROM horses h LEFT JOIN horse_eqindex_rating hr ON hr.horse_id = h.id LEFT JOIN modelb_rank_horse rk ON rk.horse_id = h.id AND rk.eligible
          WHERE h.normalized_name = ANY($1::TEXT[]) AND COALESCE(h.visibility, 'public') <> 'anonymous'
          ORDER BY h.normalized_name, hr.starts DESC NULLS LAST`, [horses]),
      pool.query(
        `SELECT DISTINCT ON (r.normalized_name) r.normalized_name, r.region, rr.rating, rr.starts, rr.wins, rr.clear_pct, rk.rank
           FROM riders r LEFT JOIN rider_eqindex_rating rr ON rr.rider_id = r.id LEFT JOIN modelb_rank_rider rk ON rk.rider_id = r.id AND rk.eligible
          WHERE r.normalized_name = ANY($1::TEXT[]) AND COALESCE(r.visibility, 'public') <> 'anonymous'
          ORDER BY r.normalized_name, rr.starts DESC NULLS LAST`, [riders]),
    ]);
    const hBy = new Map(h.rows.map((x) => [x.normalized_name, x])), rBy = new Map(rd.rows.map((x) => [x.normalized_name, x]));
    const leader = v.rows.find((r) => r.place === 1) || null;
    res.set('Cache-Control', 'private, no-store');
    res.json({
      data: {
        class: v.class, event: v.event, leader, left: toGo.length,
        riders: pick.map((r) => ({ ...r, on_course: r.entry_id === cur?.entry_id, horse: hBy.get(r.normalized_horse) || null, rider: rBy.get(r.normalized_rider) || null })),
      },
    });
  }), 'view');

  both(app, 'patch', '/classes/:id', 'class', asyncH(async (req, res) => {
    const v = L.cleanClass(req.body);
    must(req, Object.keys(v).every((k) => RUNNING_FIELDS.has(k)) ? 'score' : 'manage');
    await inTx(async (client) => {
      const { cls, entries } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, LOCKED);
      if (v.format && v.format !== cls.format) {
        const r2 = await client.query(
          `SELECT 1 FROM live_scores s JOIN live_entries e ON e.id = s.entry_id WHERE e.live_class_id = $1 AND s.round = 'r2' LIMIT 1`, [cls.id]);
        if (r2.rows.length) throw refuse(409, 'Second-round scores exist, so the format can no longer change');
      }
      if (v.current_entry_id && !entries.some((e) => e.id === v.current_entry_id)) throw refuse(400, 'That rider is not in this class');
      if ('series_key' in v) v.series_key = await resolveSeries(v.series_key, v.name || cls.name);
      if (v.sponsor_id && !(await SP.inLibrary(client, cls.event_id, v.sponsor_id))) throw refuse(400, 'That sponsor is not in this show\'s sponsor list');
      const cols = Object.keys(v);
      await client.query(`UPDATE live_classes SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [cls.id, ...cols.map((c) => v[c])]);
    });
    // Moving the current rider happens every round: keep it out of the audit log.
    if (Object.keys(v).some((k) => k !== 'current_entry_id')) await audit(req, 'live.class.update', 'live_class', req.params.id, v);
    if (v.current_entry_id) await lockPickSix(req.params.id);
    res.json({ data: { ok: true } });
  }), 'view');

  // Delay that makes the given rider's estimated time "now" (NZ time).
  both(app, 'post', '/classes/:id/sync-delay', 'class', asyncH(async (req, res) => {
    const entryId = String(req.body?.entry_id || '');
    const delay = await inTx(async (client) => {
      const { cls, entries } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, LOCKED);
      const now = (await client.query(`SELECT to_char(NOW() AT TIME ZONE 'Pacific/Auckland', 'HH24:MI') AS t`)).rows[0].t;
      const d = L.delayToMatch(cls, entries, entryId, L.toMinutes(now));
      if (d === null) throw refuse(400, 'Set the class start time first, and pick a rider who is still in the start list');
      if (Math.abs(d) > 600) throw refuse(400, 'That would be more than 10 hours of delay, check the class start time');
      await client.query('UPDATE live_classes SET delay_minutes = $2 WHERE id = $1', [cls.id, d]);
      return d;
    });
    await audit(req, 'live.class.delay', 'live_class', req.params.id, { delay_minutes: delay, entry_id: entryId });
    res.json({ data: { delay_minutes: delay } });
  }), 'score');

  both(app, 'delete', '/classes/:id', 'class', asyncH(async (req, res) => {
    await inTx(async (client) => {
      const { cls, history } = await loadClass(client, req.params.id, { lock: true });
      if (history.length) throw refuse(409, 'This class has scores, so it cannot be deleted');
      await client.query('DELETE FROM live_classes WHERE id = $1', [cls.id]);
    });
    await audit(req, 'live.class.delete', 'live_class', req.params.id, {});
    res.json({ data: { ok: true } });
  }));

  // ---------- admin: start list ----------
  // Replace the start list. Order of the array = start order. Rows keep
  // their id; a rider with scores can be scratched or renamed, not removed.
  both(app, 'put', '/classes/:id/entries', 'class', asyncH(async (req, res) => {
    const list = L.cleanStartList(req.body);
    const sectionId = req.body?.external_section_id;
    if (sectionId !== undefined && sectionId !== null && !EQUIPE_ID_RE.test(String(sectionId))) throw refuse(400, 'Unknown Equipe class');
    await inTx(async (client) => {
      const { cls, entries, history } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, LOCKED);
      const known = new Set(entries.map((e) => e.id));
      for (const e of list) if (e.id && !known.has(e.id)) throw refuse(400, 'The start list changed while you were editing. Reload and try again.');
      const keep = new Set(list.filter((e) => e.id).map((e) => e.id));
      const scored = standing(history);
      const removed = entries.filter((e) => !keep.has(e.id));
      const blocked = removed.filter((e) => scored.has(e.id));
      if (blocked.length) throw refuse(409, `${blocked.map((e) => e.rider_name).join(', ')} already ${blocked.length === 1 ? 'has' : 'have'} a score. Scratch instead of removing.`);
      if (removed.length) await client.query('DELETE FROM live_entries WHERE id = ANY($1::UUID[])', [removed.map((e) => e.id)]);
      for (const [i, e] of list.entries()) {
        if (e.id) {
          // A renamed rider or horse is someone else: drop its EQIndex link (migration 164).
          await client.query(`UPDATE live_entries SET start_order = $2, rider_name = $3, horse_name = $4, scratched = $5,
              rider_id = CASE WHEN rider_name = $3 THEN rider_id END, horse_id = CASE WHEN horse_name = $4 THEN horse_id END WHERE id = $1`,
            [e.id, i + 1, e.rider_name, e.horse_name, e.scratched]);
        } else {
          await client.query('INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name, scratched) VALUES ($1,$2,$3,$4,$5)',
            [cls.id, i + 1, e.rider_name, e.horse_name, e.scratched]);
        }
      }
      if (removed.some((e) => e.id === cls.current_entry_id)) await client.query('UPDATE live_classes SET current_entry_id = NULL WHERE id = $1', [cls.id]);
      if (sectionId !== undefined) await client.query('UPDATE live_classes SET external_section_id = $2 WHERE id = $1', [cls.id, sectionId]);
      // Bump updated_at so the public page refreshes.
      await client.query('UPDATE live_classes SET updated_at = NOW() WHERE id = $1', [cls.id]);
    });
    await audit(req, 'live.startlist', 'live_class', req.params.id, { riders: list.length, scratched: list.filter((e) => e.scratched).length });
    res.json({ data: { ok: true } });
  }));

  // Scorer: move or scratch riders who have not gone yet (ring changes on the day).
  // Adding, removing and renaming riders stay with the organiser (PUT above).
  both(app, 'put', '/classes/:id/order', 'class', asyncH(async (req, res) => {
    await inTx(async (client) => {
      const { cls, entries, history } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, LOCKED);
      const fixed = standing(history);
      if (cls.current_entry_id) fixed.add(cls.current_entry_id);
      let order;
      try { order = L.checkReorder(entries, fixed, req.body); } catch (e) { throw refuse(e.status || 400, e.message); }
      for (const [i, e] of order.entries()) {
        await client.query('UPDATE live_entries SET start_order = $2, scratched = $3 WHERE id = $1', [e.id, i + 1, e.scratched]);
      }
      await client.query('UPDATE live_classes SET updated_at = NOW() WHERE id = $1', [cls.id]);
    });
    await audit(req, 'live.startlist.order', 'live_class', req.params.id, { by: 'order' });
    res.json({ data: { ok: true } });
  }), 'score');

  both(app, 'get', '/equipe/meetings/:id', null, asyncH(async (req, res) => {
    if (!EQUIPE_ID_RE.test(req.params.id)) throw refuse(400, 'An Equipe meeting number is digits only (from online.equipe.com/shows/NUMBER)');
    res.json({ data: await equipe(() => equipeMeetingSections(req.params.id)) });
  }), 'view');

  both(app, 'get', '/equipe/sections/:id', null, asyncH(async (req, res) => {
    if (!EQUIPE_ID_RE.test(req.params.id)) throw refuse(400, 'Unknown Equipe class');
    res.json({ data: await equipe(() => equipeStartList(req.params.id)) });
  }), 'view');

  // Random start order (the draw). Only before anyone is scored.
  both(app, 'post', '/classes/:id/draw', 'class', asyncH(async (req, res) => {
    let drawn = null;
    await inTx(async (client) => {
      const { cls, entries, history } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, LOCKED);
      if (standing(history).size) throw refuse(409, 'Scoring has started, so the start order can no longer be drawn');
      const { order, spacing } = L.spacedDraw(entries);
      drawn = spacing;
      for (const [i, id] of order.entries()) await client.query('UPDATE live_entries SET start_order = $2 WHERE id = $1', [id, i + 1]);
      await client.query('UPDATE live_classes SET updated_at = NOW(), current_entry_id = NULL WHERE id = $1', [cls.id]);
    });
    await audit(req, 'live.draw', 'live_class', req.params.id, { spacing: drawn });
    res.json({ data: { ok: true, spacing: drawn } });
  }));

  // ---------- admin: scoring ----------
  both(app, 'post', '/classes/:id/scores', 'class', asyncH(async (req, res) => {
    const score = L.cleanScore(req.body);
    const out = await inTx(async (client) => {
      if (score.client_key) {
        const dup = await client.query('SELECT id FROM live_scores WHERE client_key = $1', [score.client_key]);
        if (dup.rows.length) return { id: dup.rows[0].id, repeated: true };
      }
      const { cls, entries, history, ranked } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, LOCKED);
      const entry = entries.find((e) => e.id === score.entry_id);
      if (!entry) throw refuse(400, 'That rider is not in this class');
      if (entry.scratched) throw refuse(409, `${entry.rider_name} is scratched. Put them back in the start list first.`);
      if (score.round === 'r2') {
        if (cls.format === 'none') throw refuse(400, 'This class has one round only');
        const r1 = history.filter((s) => s.entry_id === entry.id && s.round === 'r1').pop();
        if (!r1 || r1.status !== 'finished' || Number(r1.faults || 0) + Number(r1.time_faults || 0) !== 0) {
          throw refuse(409, `${entry.rider_name} was not clear in the first round`);
        }
      }
      const standing = L.currentScores(history)[entry.id] || {};
      const amending = !!standing[score.round];
      if (score.status === L.VOIDED) {
        if (!amending) throw refuse(409, 'There is no score to remove');
        if (score.round === 'r1' && standing.r2) throw refuse(409, 'Remove the second round score first');
      }
      if (amending && !score.reason) throw refuse(400, 'This rider already has a score for this round. Give a reason for the change.');
      const { rows } = await client.query(
        `INSERT INTO live_scores (entry_id, round, faults, time_faults, time_seconds, status, reason, actor, client_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [entry.id, score.round, score.faults, score.time_faults, score.time_seconds, score.status, amending ? score.reason : null, actorOf(req), score.client_key]);
      // First score opens the class; scoring the current rider moves on to the next one to go.
      let next = cls.current_entry_id;
      if (score.round === 'r1' && !amending && score.status !== L.VOIDED && (!next || next === entry.id)) {
        const stillToGo = ranked.filter((r) => r.state === 'to_go' && r.entry.id !== entry.id);
        next = (upNext(entries, stillToGo, entry.id, 1)[0] || upNext(entries, stillToGo, null, 1)[0])?.id || null;
      }
      // Removing the last score takes the class back to scheduled, so riders can enter it online again.
      const stillScored = score.status !== L.VOIDED || Object.values(L.currentScores([...history, { entry_id: entry.id, round: score.round, status: L.VOIDED, created_at: new Date() }]))
        .some((slot) => Object.keys(slot).length);
      await client.query(`UPDATE live_classes SET status = $3, current_entry_id = $2 WHERE id = $1`, [cls.id, stillScored ? next : null, stillScored ? 'live' : 'scheduled']);
      return { id: rows[0].id, amended: amending };
    });
    if (out.amended) await audit(req, 'live.score.amend', 'live_class', req.params.id, { score_id: out.id, reason: score.reason });
    await lockPickSix(req.params.id);
    res.status(out.repeated ? 200 : 201).json({ data: out });
  }), 'score');

  // ---------- admin: verify ----------
  both(app, 'post', '/classes/:id/sign-off', 'class', asyncH(async (req, res) => {
    const out = await inTx(async (client) => {
      const { cls, ranked } = await loadClass(client, req.params.id, { lock: true });
      if (cls.status === 'official') throw refuse(409, 'This class is already signed off');
      const blockers = L.signOffBlockers(cls.format, ranked);
      if (blockers.length) throw Object.assign(refuse(409, `Not ready to sign off: ${blockers.join('. ')}`), { blockers });
      await client.query(
        `UPDATE live_classes SET status = 'official', signed_off_by = $2, signed_off_at = NOW(), current_entry_id = NULL,
                published_at = NULL, published_batch_id = NULL WHERE id = $1`, [cls.id, actorOf(req)]);
      const records = L.officialRecords(cls, ranked);
      // An organiser's sign-off goes to Results review; an admin publishes it from there.
      if (isOrganizerRoute(req)) {
        const draft = await client.query(
          `INSERT INTO result_drafts (event_id, source, filename, records, created_by, created_by_name, updated_by_name)
           VALUES ($1, 'ORGANISER', $2, $3, $4, $5, $5) RETURNING id`,
          [cls.event_id, draftName(cls), JSON.stringify(cleanRecords(records)), req.authUser.id, req.authUser.name]);
        return { event_id: cls.event_id, review_draft_id: draft.rows[0].id, rows: records.length };
      }
      return { event_id: cls.event_id, records };
    });
    await audit(req, 'live.signoff', 'live_class', req.params.id, { rows: out.rows ?? out.records.length, review_draft_id: out.review_draft_id, role: roleUsed(req) });
    await pushPix6Results(req.params.id);
    res.json({ data: out });
  }), 'verify');

  // Records of a signed-off class, for a publish that stopped part-way.
  app.get('/admin/live/classes/:id/records', needRole('ADMIN'), asyncH(async (req, res) => {
    const { cls, ranked } = await loadClass(pool, req.params.id);
    if (cls.status !== 'official') throw refuse(409, 'Sign the class off first');
    res.json({ data: { event_id: cls.event_id, records: L.officialRecords(cls, ranked) } });
  }));

  app.post('/admin/live/classes/:id/published', needRole('ADMIN'), asyncH(async (req, res) => {
    const batchId = req.body?.batch_id;
    if (batchId !== undefined && batchId !== null && !L.UUID_RE.test(String(batchId))) throw refuse(400, 'batch_id must be a UUID');
    checkId(req.params.id);
    const { rowCount } = await pool.query(
      `UPDATE live_classes SET published_at = NOW(), published_batch_id = $2 WHERE id = $1 AND status = 'official'`, [req.params.id, batchId || null]);
    if (!rowCount) throw refuse(409, 'Sign the class off first');
    await audit(req, 'live.published', 'live_class', req.params.id, { batch_id: batchId || null });
    res.json({ data: { ok: true } });
  }));

  both(app, 'post', '/classes/:id/reopen', 'class', asyncH(async (req, res) => {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 3) throw refuse(400, 'Give a reason for reopening the class');
    if (reason.length > 300) throw refuse(400, 'Reason is too long (max 300 characters)');
    checkId(req.params.id);
    const { rowCount } = await pool.query(
      `UPDATE live_classes SET status = 'live', signed_off_by = NULL, signed_off_at = NULL WHERE id = $1 AND status = 'official'`, [req.params.id]);
    if (!rowCount) throw refuse(409, 'Only a signed-off class can be reopened');
    // Results not yet published from review are out of date now: drop them.
    await pool.query(`UPDATE result_drafts SET status = 'discarded' WHERE status = 'open' AND filename LIKE '%' || $1`, [draftTag(req.params.id)]);
    await audit(req, 'live.reopen', 'live_class', req.params.id, { reason, role: roleUsed(req) });
    res.json({ data: { ok: true } });
  }), 'verify');
};
module.exports.loadClass = loadClass;
