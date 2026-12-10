// Integration: Pick Six end to end against a real Postgres with every
// migration applied (Charles' four "Ready when" stages). Skips unless
// PICK_SIX_TEST_DB is set, so it never touches prod by accident:
//   PICK_SIX_TEST_DB=postgres://eq:eq@localhost/eqtest node --test pick-six.db.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const DB = process.env.PICK_SIX_TEST_DB;
const require = createRequire(import.meta.url);
if (DB) process.env.DATABASE_URL = DB;
const skip = !DB && 'set PICK_SIX_TEST_DB to run';

let pool, server, base;
const tokens = {};
// Today in NZ, so the day also shows in the player list (yesterday to a week ahead).
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());
const ids = {};

async function user(key, name, role = 'PUBLIC') {
  const u = (await pool.query(`INSERT INTO users (name, email, role) VALUES ($1, $2, $3) RETURNING id`,
    [name, `${key}-${crypto.randomUUID()}@example.com`, role])).rows[0];
  const token = crypto.randomBytes(16).toString('hex');
  await pool.query('INSERT INTO sessions (user_id, token_hash) VALUES ($1, $2)', [u.id, crypto.createHash('sha256').update(token).digest('hex')]);
  tokens[key] = token;
  return u.id;
}

async function call(who, method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method, headers: { 'content-type': 'application/json', ...(who ? { cookie: `eq_session=${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

before(async () => {
  if (skip) return;
  pool = require('./src/db.js');
  const { createApp } = require('./src/app.js');
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const orgUser = await user('org', 'Olive Organiser', 'ORGANIZER');
  const org = (await pool.query('INSERT INTO organizers (name, user_id) VALUES ($1, $2) RETURNING id', ['Test Org', orgUser])).rows[0].id;
  ids.event = (await pool.query(
    `INSERT INTO events (name, date_start, date_end, venue, season, organizer_id) VALUES ('Pick Six Test Show', $1, $1, 'Test Park', (SELECT key FROM seasons ORDER BY 1 DESC LIMIT 1), $2) RETURNING id`,
    [DAY, org])).rows[0].id;
  ids.classes = [];
  for (let c = 1; c <= 7; c++) {
    const id = (await pool.query(
      `INSERT INTO live_classes (event_id, name, class_date, starts_at, class_no) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [ids.event, `Class ${c}`, DAY, `${String(8 + c).padStart(2, '0')}:00`, c])).rows[0].id;
    ids.classes.push(id);
    // 10 horses, riders R1..R5 with two each.
    for (let h = 1; h <= 10; h++) {
      await pool.query('INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name) VALUES ($1, $2, $3, $4)',
        [id, h, `Rider ${Math.ceil(h / 2)}`, `C${c} Horse ${h}`]);
    }
  }
  await user('p1', 'Pat Player');
  await user('p2', 'Quinn Player');
});

after(async () => {
  if (skip) return;
  server.close();
  await pool.end();
});

const entriesOf = async (classId) => (await pool.query(
  'SELECT id, horse_name, rider_name FROM live_entries WHERE live_class_id = $1 ORDER BY start_order', [classId])).rows;

test('stage 1: organiser sets up six classes, player submits five + White Knight, third horse of a rider rejected', { skip }, async () => {
  const day = `/organizer/live/shows/${ids.event}/pick-six/days/${DAY}`;
  assert.equal((await call('org', 'PUT', day, { class_ids: ids.classes })).status, 400); // seven
  assert.equal((await call('org', 'PUT', day, { class_ids: ids.classes.slice(0, 6) })).status, 200);
  assert.equal((await call('p1', 'PUT', `/organizer/live/shows/${ids.event}/pick-six/days/${DAY}`, { class_ids: [] })).status, 403);
  const setup = await call('org', 'GET', `/organizer/live/shows/${ids.event}/pick-six`);
  assert.equal(setup.data.days[0].featured, 6);

  const c1 = ids.classes[0];
  const es = await entriesOf(c1);
  // Rider 1 rides horses 1 and 2; horse 3 is Rider 2. Use 1, 2 + a third Rider 1 horse? Only two exist, so add one.
  const extra = (await pool.query(`INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name)
    VALUES ($1, 11, 'rider 1', 'C1 Extra') RETURNING id`, [c1])).rows[0].id;
  const bad = await call('p1', 'PUT', `/pick-six/classes/${c1}/entry`, { picks: [es[0].id, es[1].id, extra, es[2].id, es[4].id], white_knight: es[0].id, submit: true });
  assert.equal(bad.status, 400);
  assert.match(bad.error, /more than 2/);
  await pool.query('DELETE FROM live_entries WHERE id = $1', [extra]);

  const draft = await call('p1', 'PUT', `/pick-six/classes/${c1}/entry`, { picks: [es[0].id, es[2].id], submit: false });
  assert.equal(draft.status, 200);
  const good = { picks: [es[0].id, es[2].id, es[4].id, es[6].id, es[8].id], white_knight: es[2].id, submit: true };
  assert.equal((await call('p1', 'PUT', `/pick-six/classes/${c1}/entry`, good)).status, 200);
  assert.equal((await call('p2', 'PUT', `/pick-six/classes/${c1}/entry`, good)).status, 200);
  assert.equal((await call(null, 'PUT', `/pick-six/classes/${c1}/entry`, good)).status, 401);

  const view = await call('p1', 'GET', `/pick-six/days/${ids.event}/${DAY}`);
  assert.equal(view.status, 200);
  assert.equal(view.data.classes.length, 6);
  assert.equal(view.data.classes[0].status, 'open');
  assert.equal(view.data.classes[0].mine.submitted, true);
  // Nobody else's picks are visible before lock.
  assert.equal(view.data.leaderboard.length, 0);
  const list = await call('p1', 'GET', '/pick-six');
  assert.ok(list.data.some((d) => d.event_id === ids.event));
});

test('stage 2: scratched White Knight replaced with double points, lock on start, retry changes nothing', { skip }, async () => {
  const c1 = ids.classes[0];
  const es = await entriesOf(c1);
  // Late scratching of the White Knight (horse 3) before lock.
  await pool.query('UPDATE live_entries SET scratched = true WHERE id = $1', [es[2].id]);
  // First rider scored by the scorer -> class starts -> Pick Six locks.
  const score = await call('org', 'POST', `/organizer/live/classes/${c1}/scores`, { entry_id: es[1].id, round: 'r1', faults: 0, time_seconds: 60 });
  assert.equal(score.status, 201);
  const locked = (await pool.query('SELECT locked_at, lock_source FROM pick_six_classes WHERE live_class_id = $1', [c1])).rows[0];
  assert.ok(locked.locked_at);
  assert.equal(locked.lock_source, 'start');
  const finals = (await pool.query('SELECT user_id, final FROM pick_six_entries WHERE live_class_id = $1 AND final IS NOT NULL ORDER BY user_id', [c1])).rows;
  assert.equal(finals.length, 2);
  for (const f of finals) {
    const wk = f.final.picks.find((p) => p.white_knight);
    assert.notEqual(wk.entry_id, es[2].id);
    assert.equal(wk.replaced.entry_id, es[2].id);
    assert.ok(f.final.dark_horse);
    assert.ok(!f.final.picks.some((p) => p.entry_id === f.final.dark_horse.entry_id));
  }
  // Retrying the lock (manual, refresh, second score) leaves every draw unchanged.
  const lockAgain = await call('org', 'POST', `/organizer/live/pick-six/classes/${c1}/lock`);
  assert.equal(lockAgain.data.locked, false);
  await call('p1', 'GET', `/pick-six/days/${ids.event}/${DAY}`);
  const again = (await pool.query('SELECT user_id, final FROM pick_six_entries WHERE live_class_id = $1 AND final IS NOT NULL ORDER BY user_id', [c1])).rows;
  assert.deepEqual(again, finals);
  // Picks are closed now.
  const late = await call('p1', 'PUT', `/pick-six/classes/${c1}/entry`, { picks: [], submit: false });
  assert.equal(late.status, 409);
  // Manual lock for a class with no start signal.
  const manual = await call('org', 'POST', `/organizer/live/pick-six/classes/${ids.classes[1]}/lock`);
  assert.equal(manual.data.locked, true);
});

test('stage 3: official result scores, correction re-scores without double counting, cancelled class scores 0', { skip }, async () => {
  const c1 = ids.classes[0];
  const es = await entriesOf(c1);
  // Score the rest: horse 5 wins (clear, fastest), horse 1 second... order by time.
  const times = { 0: 61, 3: 59, 4: 55, 5: 70, 6: 62, 7: 80, 8: 63, 9: 90 };
  for (const [i, t] of Object.entries(times)) {
    const r = await call('org', 'POST', `/organizer/live/classes/${c1}/scores`, { entry_id: es[i].id, round: 'r1', faults: 0, time_seconds: t });
    assert.equal(r.status, 201, r.error);
  }
  const signed = await call('org', 'POST', `/organizer/live/classes/${c1}/sign-off`);
  assert.equal(signed.status, 200, signed.error);
  const v1 = await call('p1', 'GET', `/pick-six/days/${ids.event}/${DAY}`);
  assert.equal(v1.data.classes[0].status, 'scored');
  const me = v1.data.leaderboard.find((r) => r.me);
  assert.ok(me);
  const expected = (lb) => Object.values(lb.classes).reduce((s, c) => s + c.points, 0);
  assert.equal(me.total, expected(me));
  const first = me.total;
  // Processing the same result twice: same score.
  const v1b = await call('p1', 'GET', `/pick-six/days/${ids.event}/${DAY}`);
  assert.equal(v1b.data.leaderboard.find((r) => r.me).total, first);

  // Officials correct a placing: reopen, amend horse 5 to 8 faults, sign off again.
  assert.equal((await call('org', 'POST', `/organizer/live/classes/${c1}/reopen`, { reason: 'wrong faults' })).status, 200);
  await call('org', 'POST', `/organizer/live/classes/${c1}/scores`, { entry_id: es[4].id, round: 'r1', faults: 8, time_seconds: 55, reason: 'fence 6 down' });
  assert.equal((await call('org', 'POST', `/organizer/live/classes/${c1}/sign-off`)).status, 200);
  const v2 = await call('p1', 'GET', `/pick-six/days/${ids.event}/${DAY}`);
  const me2 = v2.data.leaderboard.find((r) => r.me);
  assert.equal(me2.total, expected(me2));
  assert.notEqual(me2.total, first);

  // Cancel class 2: zero for everyone, day final once every class is scored or cancelled.
  assert.equal((await call('org', 'POST', `/organizer/live/pick-six/classes/${ids.classes[1]}/cancel`, { cancelled: true })).status, 200);
  for (const id of ids.classes.slice(2, 6)) await call('org', 'POST', `/organizer/live/pick-six/classes/${id}/cancel`, { cancelled: true });
  const v3 = await call(null, 'GET', `/pick-six/days/${ids.event}/${DAY}`);
  assert.equal(v3.data.classes[1].status, 'cancelled');
  assert.equal(v3.data.final, true);
  // Both players had identical picks: their lineups are visible now, ranks shared only on a full tie.
  assert.equal(v3.data.leaderboard.length, 2);
  assert.ok(v3.data.leaderboard.every((r) => r.name.endsWith('P.')));
});

test('season: the day shows with its podium, the season board sums it and marks me', { skip }, async () => {
  const day = (await call('p1', 'GET', `/pick-six/days/${ids.event}/${DAY}`)).data;
  const s = await call('p1', 'GET', '/pick-six/season');
  assert.equal(s.status, 200);
  const row = s.data.days.find((d) => d.event_id === ids.event && d.game_date === DAY);
  assert.ok(row);
  assert.equal(row.final, true);
  assert.equal(row.players, day.leaderboard.length);
  assert.equal(row.podium[0]?.total ?? 0, day.leaderboard[0].total > 0 ? day.leaderboard[0].total : 0);
  assert.equal(s.data.leaderboard.filter((r) => r.me).length, 1);
  assert.ok(s.data.leaderboard.every((r) => !('user_id' in r)));
  assert.equal((await call(null, 'GET', '/pick-six/season')).data.leaderboard.some((r) => r.me), false);
});
