// Pick Six (Charles 2026-12-10, migration 160). Rules in lib/pickSix.js.
//
// Players (logged in): GET /pick-six (game days), GET /pick-six/season (season
// leaderboard + past days), GET /pick-six/days/:eventId/:date
// (classes, start lists, own picks, leaderboard), PUT /pick-six/classes/:id/entry.
// Organiser (both consoles): GET /shows/:id/pick-six, PUT /shows/:id/pick-six/days/:date,
// POST /pick-six/classes/:id/lock, POST /pick-six/classes/:id/cancel.
//
// Locking draws the lineups once, inside one transaction holding the class
// row: a second lock signal, a retry or a refresh finds locked_at set and
// changes nothing. Picks are hidden from other players until their class locks.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { both } = require('../lib/liveAccess');
const { throttled } = require('../lib/ratelimit');
const { UUID_RE } = require('../lib/liveScoring');
const P = require('../lib/pickSix');
const { loadClass } = require('./liveScoring');
const { activeRules } = require('./scoring');
const { normName } = require('../lib/assist');
const { DEFAULTS } = require('../scoring/defaults');
const push = require('../lib/push');
const PX = require('../lib/pix6Push');

const refuse = (status, message) => Object.assign(new Error(message), { status });
const actorOf = (req) => `${req.authUser.name} <${req.authUser.id}>`.slice(0, 200);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Game days listed for players: yesterday to a week ahead, NZ time (same window as /live).
const DAYS_BACK = 1;
const DAYS_AHEAD = 7;
const SAVES_PER_10_MIN = 120;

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

const GAME_SQL = `SELECT pc.live_class_id AS id, pc.event_id, pc.game_date::TEXT AS game_date, pc.locked_at, pc.lock_source,
         pc.cancelled_at, lc.name, lc.class_no, lc.ring, to_char(lc.starts_at, 'HH24:MI') AS starts_at, lc.status,
         lc.current_entry_id, lc.height_cm, (SELECT sp.name FROM show_sponsors sp WHERE sp.id = lc.sponsor_id) AS sponsor_name
    FROM pick_six_classes pc JOIN live_classes lc ON lc.id = pc.live_class_id`;

async function dayGames(db, eventId, date) {
  return (await db.query(`${GAME_SQL} WHERE pc.event_id = $1 AND pc.game_date = $2
    ORDER BY lc.starts_at NULLS LAST, lc.class_no NULLS LAST, lc.name`, [eventId, date])).rows;
}

// Lock one featured class: snapshot the active start list, resolve every
// submitted entry (replacements + Dark Horse) and save it. Idempotent.
async function lockClass(id, source, actor = null) {
  return inTx(async (client) => {
    const game = (await client.query('SELECT * FROM pick_six_classes WHERE live_class_id = $1 FOR UPDATE', [id])).rows[0];
    if (!game) throw refuse(404, 'This class is not in PIX6');
    if (game.locked_at || game.cancelled_at) return { locked: false };
    const all = (await client.query(
      'SELECT id, horse_name, rider_name, scratched, hc FROM live_entries WHERE live_class_id = $1 ORDER BY start_order', [id])).rows;
    const snapshot = P.eligible(all).map(({ id: eid, horse_name, rider_name }) => ({ id: eid, horse_name, rider_name }));
    const names = Object.fromEntries(all.map((e) => [e.id, e.horse_name]));
    const entries = (await client.query(
      'SELECT id, picks, white_knight FROM pick_six_entries WHERE live_class_id = $1 AND submitted_at IS NOT NULL AND final IS NULL FOR UPDATE', [id])).rows;
    for (const en of entries) {
      const final = P.resolveLineup({ picks: en.picks, white_knight: en.white_knight, names }, snapshot);
      await client.query('UPDATE pick_six_entries SET final = $2 WHERE id = $1', [en.id, JSON.stringify(final)]);
    }
    await client.query(
      'UPDATE pick_six_classes SET locked_at = NOW(), lock_source = $2, locked_by = $3, snapshot = $4 WHERE live_class_id = $1',
      [id, source, actor, JSON.stringify(snapshot)]);
    return { locked: true, lineups: entries.length };
  });
}

// Hook for the scoring console: lock when the class has just started.
async function lockIfStarted(liveClassId) {
  const g = (await pool.query(`${GAME_SQL} WHERE pc.live_class_id = $1`, [liveClassId])).rows[0];
  if (g && P.shouldLock(g, g)) await lockClass(liveClassId, 'start');
}

// Lock every class of the day that has started; reload when any did.
async function syncDay(eventId, date) {
  let games = await dayGames(pool, eventId, date);
  const due = games.filter((g) => P.shouldLock(g, g));
  if (due.length) {
    for (const g of due) await lockClass(g.id, 'start');
    games = await dayGames(pool, eventId, date);
  }
  return games;
}

// Official place per entry id for a signed-off class.
async function officialPlaces(id) {
  const { ranked } = await loadClass(pool, id);
  return new Map(ranked.filter((r) => r.place).map((r) => [r.entry.id, r.place]));
}

// ---------- push (migration 172) ----------
// "Locks soon": featured classes of an open game day whose estimated start
// (start time + ring delay, NZ) is within SOON_MINUTES. The UPDATE claims
// each class once, so two API instances never both send.
async function remindLocksSoon() {
  if (!push.enabled()) return;
  const due = (await pool.query(
    `WITH open_days AS (SELECT event_id, game_date FROM pick_six_classes GROUP BY 1, 2 HAVING COUNT(*) = $2)
     UPDATE pick_six_classes pc SET soon_pushed_at = NOW()
       FROM live_classes lc, events e, open_days d
      WHERE lc.id = pc.live_class_id AND e.id = pc.event_id AND e.is_active IS NOT FALSE
        AND d.event_id = pc.event_id AND d.game_date = pc.game_date
        AND pc.soon_pushed_at IS NULL AND pc.locked_at IS NULL AND pc.cancelled_at IS NULL
        AND lc.status = 'scheduled' AND lc.current_entry_id IS NULL AND lc.starts_at IS NOT NULL
        AND ((lc.class_date + lc.starts_at + make_interval(mins => lc.delay_minutes)) AT TIME ZONE 'Pacific/Auckland')
            BETWEEN NOW() AND NOW() + make_interval(mins => $1)
     RETURNING pc.live_class_id AS id, pc.event_id, pc.game_date::TEXT AS game_date, lc.name,
       NOT EXISTS (SELECT 1 FROM pick_six_classes o WHERE o.event_id = pc.event_id AND o.game_date = pc.game_date
                     AND o.live_class_id <> pc.live_class_id AND (o.soon_pushed_at IS NOT NULL OR o.locked_at IS NOT NULL)) AS first_of_day`,
    [PX.SOON_MINUTES, P.CLASSES_PER_DAY])).rows;
  for (const g of due) {
    const dayPlayers = (await pool.query(
      `SELECT DISTINCT pe.user_id FROM pick_six_entries pe JOIN pick_six_classes pc ON pc.live_class_id = pe.live_class_id
        WHERE pc.event_id = $1 AND pc.game_date = $2`, [g.event_id, g.game_date])).rows.map((r) => r.user_id);
    const subscribers = g.first_of_day
      ? (await pool.query('SELECT DISTINCT user_id FROM push_subscriptions')).rows.map((r) => r.user_id) : dayPlayers;
    const withTeam = new Set((await pool.query(
      'SELECT user_id FROM pick_six_entries WHERE live_class_id = $1 AND submitted_at IS NOT NULL', [g.id])).rows.map((r) => r.user_id));
    await push.sendToUsers(PX.soonRecipients({ firstOfDay: g.first_of_day, subscribers, dayPlayers }),
      (u) => PX.soonMessage(g, withTeam.has(u)), { ttlSeconds: PX.SOON_TTL_SECONDS });
  }
}

// Express middleware: looks for classes that lock soon at most once a minute
// per instance, on any request (scoring, /live polls, game pages), so no cron
// is needed. Never waits for it and never fails the request.
function pix6Reminders({ every = 60 * 1000 } = {}) {
  let last = 0;
  return (req, res, next) => {
    if (Date.now() - last >= every) {
      last = Date.now();
      remindLocksSoon().catch((e) => console.error('[pix6] locks-soon push failed:', e.message));
    }
    next();
  };
}

// "Results are in", once per featured class, after the officials sign it off.
async function pushResults(liveClassId) {
  if (!push.enabled()) return;
  await lockIfStarted(liveClassId);
  const g = (await pool.query(
    `UPDATE pick_six_classes pc SET results_pushed_at = NOW() FROM live_classes lc
      WHERE pc.live_class_id = $1 AND lc.id = pc.live_class_id AND lc.status = 'official'
        AND pc.locked_at IS NOT NULL AND pc.cancelled_at IS NULL AND pc.results_pushed_at IS NULL
     RETURNING pc.live_class_id AS id, pc.event_id, pc.game_date::TEXT AS game_date, lc.name`, [liveClassId])).rows[0];
  if (!g) return;
  const places = await officialPlaces(g.id);
  const lineups = (await pool.query(
    'SELECT user_id, final FROM pick_six_entries WHERE live_class_id = $1 AND final IS NOT NULL', [g.id])).rows;
  const points = new Map(lineups.map((l) => [l.user_id, P.scoreLineup(l.final, places).points]));
  await push.sendToUsers([...points.keys()], (u) => PX.resultsMessage(g, points.get(u)), { ttlSeconds: PX.RESULTS_TTL_SECONDS });
}

// A day's leaderboard from its six featured classes (locked lineups only).
async function scoreDay(games) {
  const locked = (await pool.query(
    `SELECT pe.user_id, pe.live_class_id, pe.final, u.name FROM pick_six_entries pe JOIN users u ON u.id = pe.user_id
      WHERE pe.live_class_id = ANY($1) AND pe.final IS NOT NULL`, [games.map((g) => g.id)])).rows;
  const classes = [];
  for (const g of games) {
    const status = P.playerStatus(g, g);
    classes.push({ id: g.id, status, places: status === P.STATUS.scored ? await officialPlaces(g.id) : null });
  }
  return { classes, board: P.leaderboard(classes, locked.map((r) => ({ ...r, name: P.displayName(r.name) }))) };
}

// Season page: every game day from 1 August (NZ) to today, newest first,
// with its top three, plus the season leaderboard. Public and the same for
// everyone apart from the "me" flag, so it is worked out at most once a minute.
const SEASON_CACHE_MS = 60 * 1000;
const SEASON_BOARD_ROWS = 50;
const PODIUM = 3;
let seasonCache = null;

async function seasonData() {
  if (seasonCache && Date.now() - seasonCache.at < SEASON_CACHE_MS) return seasonCache.data;
  const { rows: [{ today }] } = await pool.query(`SELECT (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE::TEXT AS today`);
  const from = P.seasonStart(today);
  const { rows } = await pool.query(
    `SELECT pc.event_id, pc.game_date::TEXT AS game_date, e.name AS event_name, e.venue
       FROM pick_six_classes pc JOIN events e ON e.id = pc.event_id
      WHERE e.is_active IS NOT FALSE AND pc.game_date BETWEEN $1 AND $2
      GROUP BY pc.event_id, pc.game_date, e.name, e.venue
     HAVING COUNT(*) = ${P.CLASSES_PER_DAY}
      ORDER BY pc.game_date DESC, e.name`, [from, today]);
  const days = [];
  const boards = [];
  for (const d of rows) {
    const { classes, board } = await scoreDay(await dayGames(pool, d.event_id, d.game_date));
    boards.push(board);
    days.push({
      ...d,
      final: P.dayFinal(classes.map((c) => c.status)),
      players: board.length,
      podium: board.filter((r) => r.rank <= PODIUM && r.total > 0).slice(0, PODIUM)
        .map(({ name, total, rank, shared }) => ({ name, total, rank, shared })),
    });
  }
  const data = { season: `${from.slice(0, 4)}-${Number(from.slice(0, 4)) + 1}`, days, board: P.seasonBoard(boards) };
  seasonCache = { at: Date.now(), data };
  return data;
}

// EQIndex record per start-list horse name, for the form line and rings.
// Several horses can share a name: the one with the most results wins.
// Horses that opted out ('anonymous') get no form.
async function formByName(names) {
  const keys = [...new Set(names.map(normName).filter(Boolean))];
  if (!keys.length) return new Map();
  const [{ rows }, rules] = await Promise.all([
    pool.query(
      `SELECT h.id AS horse_id, h.normalized_name, rr.class_id, COALESCE(rr.height_cm, c.height_cm)::INT AS height_cm,
              c.is_world_cup, rr.clear_round, rr.jumpoff_faults, rr.round2_faults
         FROM horses h JOIN round_results rr ON rr.horse_id = h.id JOIN classes c ON c.id = rr.class_id
        WHERE h.normalized_name = ANY($1::TEXT[]) AND COALESCE(h.visibility, 'public') <> 'anonymous' AND c.is_active IS NOT FALSE`, [keys]),
    activeRules(),
  ]);
  const byHorse = new Map();
  for (const r of rows) byHorse.set(r.horse_id, [...(byHorse.get(r.horse_id) || []), r]);
  const best = new Map();
  for (const list of byHorse.values()) {
    const name = list[0].normalized_name;
    if (list.length > (best.get(name)?.length || 0)) best.set(name, list);
  }
  const divisions = rules?.divisions || DEFAULTS.divisions;
  return new Map([...best].map(([name, list]) => [name, P.horseForm(list, divisions)]));
}

const PUBLIC_EVENT = 'SELECT id, name, venue, slug FROM events WHERE id = $1 AND is_active IS NOT FALSE';

async function dayView(eventId, date, userId) {
  const event = (await pool.query(PUBLIC_EVENT, [eventId])).rows[0];
  if (!event) return null;
  const games = await syncDay(eventId, date);
  if (games.length !== P.CLASSES_PER_DAY) return null;
  const ids = games.map((g) => g.id);
  const starters = (await pool.query(
    `SELECT id, live_class_id, start_order, horse_name, rider_name, scratched FROM live_entries
      WHERE live_class_id = ANY($1) AND NOT hc ORDER BY start_order`, [ids])).rows;
  const form = await formByName(starters.map((s) => s.horse_name));
  const mine = userId ? (await pool.query(
    'SELECT live_class_id, picks, white_knight, submitted_at, final FROM pick_six_entries WHERE user_id = $1 AND live_class_id = ANY($2)',
    [userId, ids])).rows : [];
  const { classes, board } = await scoreDay(games);
  const myRow = new Map(mine.map((m) => [m.live_class_id, m]));
  const myBoard = board.find((r) => r.user_id === userId);
  return {
    event: { id: event.id, name: event.name, venue: event.venue },
    date,
    final: P.dayFinal(classes.map((c) => c.status)),
    rules: { picks: P.PICKS, max_per_rider: P.MAX_PER_RIDER, points: P.POINTS },
    classes: games.map((g, i) => {
      const m = myRow.get(g.id);
      return {
        id: g.id, name: g.name, class_no: g.class_no, ring: g.ring, starts_at: g.starts_at, height_cm: g.height_cm,
        sponsor_name: g.sponsor_name, status: classes[i].status,
        starters: starters.filter((s) => s.live_class_id === g.id)
          .map(({ live_class_id, ...s }) => ({ ...s, form: form.get(normName(s.horse_name)) || null })),
        mine: m ? {
          picks: m.picks, white_knight: m.white_knight, submitted: !!m.submitted_at,
          final: m.final ? myBoard?.classes[g.id] || null : null,
        } : null,
      };
    }),
    // Others' lineups only exist here once their class has locked.
    leaderboard: board.map(({ user_id, ...r }) => ({ ...r, me: !!userId && user_id === userId })),
    signed_in: !!userId,
  };
}

module.exports = function mountPickSixRoutes(app) {
  // ---------- players ----------
  app.get('/pick-six', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT pc.event_id, pc.game_date::TEXT AS game_date, e.name AS event_name, e.venue,
              MIN(to_char(lc.starts_at, 'HH24:MI')) AS first_start,
              COUNT(*) FILTER (WHERE pc.locked_at IS NULL AND pc.cancelled_at IS NULL AND lc.status = 'scheduled' AND lc.current_entry_id IS NULL)::INT AS open_classes,
              COUNT(pe.id)::INT AS my_entries
         FROM pick_six_classes pc JOIN events e ON e.id = pc.event_id JOIN live_classes lc ON lc.id = pc.live_class_id
         LEFT JOIN pick_six_entries pe ON pe.live_class_id = pc.live_class_id AND pe.user_id = $3 AND pe.submitted_at IS NOT NULL
        WHERE e.is_active IS NOT FALSE
          AND pc.game_date BETWEEN (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE - $1::INT
                               AND (NOW() AT TIME ZONE 'Pacific/Auckland')::DATE + $2::INT
        GROUP BY pc.event_id, pc.game_date, e.name, e.venue
       HAVING COUNT(*) = ${P.CLASSES_PER_DAY}
        ORDER BY pc.game_date, e.name`, [DAYS_BACK, DAYS_AHEAD, req.authUser?.id || null]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  app.get('/pick-six/season', asyncH(async (req, res) => {
    const { season, days, board } = await seasonData();
    const uid = req.authUser?.id || null;
    const strip = ({ user_id, ...r }) => ({ ...r, me: !!uid && user_id === uid });
    const top = board.slice(0, SEASON_BOARD_ROWS).map(strip);
    const mine = uid ? board.slice(SEASON_BOARD_ROWS).find((r) => r.user_id === uid) : null;
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: { season, days, leaderboard: mine ? [...top, strip(mine)] : top, players: board.length } });
  }));

  app.get('/pick-six/days/:eventId/:date', asyncH(async (req, res) => {
    const { eventId, date } = req.params;
    if (!UUID_RE.test(eventId) || !DATE_RE.test(date)) throw refuse(404, 'Game day not found');
    const view = await dayView(eventId, date, req.authUser?.id || null);
    if (!view) throw refuse(404, 'Game day not found');
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: view });
  }));

  // Save a draft or submit. Editable until the class locks.
  app.put('/pick-six/classes/:id/entry', asyncH(async (req, res) => {
    if (!req.authUser) throw refuse(401, 'Log in to play PIX6');
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'This class is not in PIX6');
    if (await throttled(pool, req.authUser.id, 'pick-six-save', SAVES_PER_10_MIN)) throw refuse(429, 'Too many saves, wait a few minutes');
    let entry;
    try { entry = P.cleanEntry(req.body); } catch (e) { throw refuse(e.status || 400, e.message); }
    let started = false;
    const out = await inTx(async (client) => {
      const g = (await client.query(`${GAME_SQL} JOIN events e ON e.id = pc.event_id
        WHERE pc.live_class_id = $1 AND e.is_active IS NOT FALSE FOR UPDATE OF pc`, [req.params.id])).rows[0];
      if (!g) throw refuse(404, 'This class is not in PIX6');
      const { rows: [{ n }] } = await client.query(
        'SELECT COUNT(*)::INT AS n FROM pick_six_classes WHERE event_id = $1 AND game_date = $2', [g.event_id, g.game_date]);
      if (n !== P.CLASSES_PER_DAY) throw refuse(409, 'This game day is not open yet');
      if (g.cancelled_at) throw refuse(409, 'This class was cancelled for PIX6');
      if (g.locked_at || P.hasStarted(g)) { started = !g.locked_at; throw refuse(409, 'This class has started, so picks are locked'); }
      const entries = (await client.query(
        'SELECT id, horse_name, rider_name, scratched, hc FROM live_entries WHERE live_class_id = $1', [g.id])).rows;
      const problems = P.checkLineup(entry, entries);
      if (problems.length) throw Object.assign(refuse(400, problems[0]), { problems });
      await client.query(
        `INSERT INTO pick_six_entries (live_class_id, user_id, picks, white_knight, submitted_at)
         VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN NOW() END)
         ON CONFLICT (live_class_id, user_id) DO UPDATE SET picks = EXCLUDED.picks, white_knight = EXCLUDED.white_knight,
           submitted_at = EXCLUDED.submitted_at, updated_at = NOW()`,
        [g.id, req.authUser.id, entry.picks, entry.white_knight, entry.submit]);
      return { submitted: entry.submit };
    }).catch(async (e) => {
      // The class started but nothing locked it yet: lock it now, then answer.
      if (started) await lockIfStarted(req.params.id).catch(() => {});
      throw e;
    });
    res.json({ data: out });
  }));

  // ---------- organiser ----------
  // Every show day with its classes, which are featured, and how many play.
  both(app, 'get', '/shows/:id/pick-six', 'event', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT lc.id, lc.name, lc.class_no, lc.ring, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at,
              lc.status, lc.current_entry_id, pc.live_class_id IS NOT NULL AS featured, pc.locked_at, pc.lock_source, pc.cancelled_at,
              (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND NOT le.scratched AND NOT le.hc) AS starters,
              (SELECT COUNT(*)::INT FROM pick_six_entries pe WHERE pe.live_class_id = lc.id AND pe.submitted_at IS NOT NULL) AS players,
              (SELECT COUNT(*)::INT FROM pick_six_entries pe WHERE pe.live_class_id = lc.id AND pe.submitted_at IS NULL) AS drafts
         FROM live_classes lc LEFT JOIN pick_six_classes pc ON pc.live_class_id = lc.id
        WHERE lc.event_id = $1
        ORDER BY lc.class_date, lc.starts_at NULLS LAST, lc.class_no NULLS LAST, lc.name`, [req.params.id]);
    // Classes that started before anyone loaded the page lock now.
    const due = rows.filter((r) => r.featured && P.shouldLock(r, r));
    for (const r of due) await lockClass(r.id, 'start');
    const fresh = due.length ? (await pool.query(
      'SELECT live_class_id, locked_at, lock_source FROM pick_six_classes WHERE live_class_id = ANY($1)', [due.map((r) => r.id)])).rows : [];
    for (const f of fresh) Object.assign(rows.find((r) => r.id === f.live_class_id), f);
    const days = new Map();
    for (const r of rows) {
      const { current_entry_id, ...c } = r;
      c.game_status = c.featured ? P.playerStatus(c, c) : null;
      if (!days.has(c.class_date)) days.set(c.class_date, []);
      days.get(c.class_date).push(c);
    }
    res.set('Cache-Control', 'private, no-store');
    res.json({
      data: {
        classes_per_day: P.CLASSES_PER_DAY,
        days: [...days].map(([date, classes]) => ({
          date, classes,
          featured: classes.filter((c) => c.featured).length,
          final: P.dayFinal(classes.filter((c) => c.featured).map((c) => c.game_status)),
        })),
      },
    });
  }), 'manage');

  // Choose the featured classes of one day. A class that has locked stays.
  both(app, 'put', '/shows/:id/pick-six/days/:date', 'event', asyncH(async (req, res) => {
    const date = String(req.params.date);
    if (!DATE_RE.test(date)) throw refuse(400, 'Date must be YYYY-MM-DD');
    let ids;
    try { ids = P.cleanSelection(req.body); } catch (e) { throw refuse(e.status || 400, e.message); }
    const out = await inTx(async (client) => {
      // One selection at a time per show.
      await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [req.params.id]);
      const valid = (await client.query(
        'SELECT id FROM live_classes WHERE event_id = $1 AND class_date = $2 AND id = ANY($3)', [req.params.id, date, ids])).rows;
      if (valid.length !== ids.length) throw refuse(400, 'Pick classes from this show day');
      const current = (await client.query(
        'SELECT live_class_id, locked_at FROM pick_six_classes WHERE event_id = $1 AND game_date = $2', [req.params.id, date])).rows;
      const keep = new Set(ids);
      const stuck = current.filter((c) => c.locked_at && !keep.has(c.live_class_id));
      if (stuck.length) throw refuse(409, 'A class that has locked stays in PIX6. Cancel it instead.');
      const drop = current.filter((c) => !keep.has(c.live_class_id)).map((c) => c.live_class_id);
      if (drop.length) await client.query('DELETE FROM pick_six_classes WHERE live_class_id = ANY($1)', [drop]);
      for (const id of ids) {
        await client.query(
          `INSERT INTO pick_six_classes (live_class_id, event_id, game_date) VALUES ($1, $2, $3) ON CONFLICT (live_class_id) DO NOTHING`,
          [id, req.params.id, date]);
      }
      return { featured: ids.length, removed: drop.length };
    });
    await audit(req, 'picksix.select', 'event', req.params.id, { date, class_ids: ids });
    res.json({ data: out });
  }), 'manage');

  // Manual lock, for when the start signal never comes (no live scoring).
  both(app, 'post', '/pick-six/classes/:id/lock', 'class', asyncH(async (req, res) => {
    const out = await lockClass(req.params.id, 'manual', actorOf(req));
    if (out.locked) await audit(req, 'picksix.lock', 'live_class', req.params.id, { lineups: out.lineups });
    res.json({ data: out });
  }), 'manage');

  // Cancel (everyone scores 0 in it) or restore a featured class.
  both(app, 'post', '/pick-six/classes/:id/cancel', 'class', asyncH(async (req, res) => {
    const cancelled = req.body?.cancelled !== false;
    const { rowCount } = await pool.query(
      `UPDATE pick_six_classes SET cancelled_at = ${cancelled ? 'COALESCE(cancelled_at, NOW())' : 'NULL'} WHERE live_class_id = $1`, [req.params.id]);
    if (!rowCount) throw refuse(404, 'This class is not in PIX6');
    await audit(req, cancelled ? 'picksix.cancel' : 'picksix.restore', 'live_class', req.params.id, {});
    res.json({ data: { cancelled } });
  }), 'manage');
};
module.exports.lockIfStarted = lockIfStarted;
module.exports.lockClass = lockClass;
module.exports.pix6Reminders = pix6Reminders;
module.exports.pushResults = pushResults;
module.exports.remindLocksSoon = remindLocksSoon;
