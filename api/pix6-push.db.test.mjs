// Integration: PIX6 Web Push against a real Postgres with every migration
// applied (172 included). Push services are stubbed: nothing leaves the
// machine. Skips unless PICK_SIX_TEST_DB is set:
//   PICK_SIX_TEST_DB=postgres://eq:eq@localhost/eqtest node --test pix6-push.db.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const DB = process.env.PICK_SIX_TEST_DB;
const require = createRequire(import.meta.url);
const webpush = require('web-push');
if (DB) {
  process.env.DATABASE_URL = DB;
  const k = webpush.generateVAPIDKeys();
  Object.assign(process.env, { VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey, VAPID_SUBJECT: 'mailto:test@example.com' });
}
const skip = !DB && 'set PICK_SIX_TEST_DB to run';

let pool, server, base, PS;
const tokens = {};
const ids = {};
const sent = [];
const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
// NZ wall clock now, so start times land inside or outside the "locks soon" window.
const nz = (offsetMin) => {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(Date.now() + offsetMin * 60000)).map((x) => [x.type, x.value]));
  return { date: `${t.year}-${t.month}-${t.day}`, time: `${t.hour}:${t.minute}` };
};

async function user(key, name, role = 'PUBLIC') {
  const u = (await pool.query('INSERT INTO users (name, email, role) VALUES ($1, $2, $3) RETURNING id',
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
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}

const sentTo = (who) => sent.filter((s) => s.endpoint.endsWith(`/${who}`)).map((s) => JSON.parse(s.payload));

before(async () => {
  if (skip) return;
  require('./src/lib/push.js').transport.send = async (sub, payload) => {
    if (sub.endpoint.endsWith('/gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload });
  };
  pool = require('./src/db.js');
  PS = require('./src/routes/pickSix.js');
  const { createApp } = require('./src/app.js');
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const orgUser = await user('org', 'Olive Organiser', 'ORGANIZER');
  const org = (await pool.query('INSERT INTO organizers (name, user_id) VALUES ($1, $2) RETURNING id', ['Push Org', orgUser])).rows[0].id;
  const day = nz(0).date;
  ids.day = day;
  ids.event = (await pool.query(
    `INSERT INTO events (name, date_start, date_end, venue, season, organizer_id) VALUES ('Push Test Show', $1, $1, 'Test Park', (SELECT key FROM seasons ORDER BY 1 DESC LIMIT 1), $2) RETURNING id`,
    [day, org])).rows[0].id;
  ids.classes = [];
  // Class 1 starts in 10 min, the rest hours away (late in the day; same date).
  for (let c = 1; c <= 6; c++) {
    const starts = c === 1 ? nz(10).time : '23:5' + c;
    const id = (await pool.query(
      'INSERT INTO live_classes (event_id, name, class_date, starts_at, class_no) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [ids.event, `Push Class ${c}`, day, starts, c])).rows[0].id;
    ids.classes.push(id);
    for (let h = 1; h <= 6; h++) {
      await pool.query('INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name) VALUES ($1, $2, $3, $4)',
        [id, h, `Rider ${h}`, `P${c} Horse ${h}`]);
    }
  }
  assert.equal((await call('org', 'PUT', `/organizer/live/shows/${ids.event}/pick-six/days/${day}`, { class_ids: ids.classes })).status, 200);
  ids.player = await user('player', 'Pat Player');
  ids.fan = await user('fan', 'Fran Fan');
  await user('gone', 'Gus Gone');
});

after(async () => {
  if (skip) return;
  server.close();
  await pool.end();
});

test('subscribe: key is public, login needed, only real push services, one row per browser', { skip }, async () => {
  assert.ok((await call(null, 'GET', '/push/key')).data.public_key);
  const sub = (who) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${who}`, keys: KEYS });
  assert.equal((await call(null, 'POST', '/push/subscriptions', sub('player'))).status, 401);
  assert.equal((await call('player', 'POST', '/push/subscriptions', { endpoint: 'https://evil.example.com/x', keys: KEYS })).status, 400);
  for (const who of ['player', 'fan', 'gone']) assert.equal((await call(who, 'POST', '/push/subscriptions', sub(who))).status, 201);
  assert.equal((await call('player', 'POST', '/push/subscriptions', sub('player'))).status, 201);
  const n = (await pool.query("SELECT COUNT(*)::INT AS n FROM push_subscriptions WHERE endpoint LIKE 'https://fcm.googleapis.com/fcm/send/%'")).rows[0].n;
  assert.equal(n, 3);
  // Someone else cannot switch off my browser.
  await call('fan', 'DELETE', '/push/subscriptions', { endpoint: sub('player').endpoint });
  assert.equal((await pool.query('SELECT COUNT(*)::INT AS n FROM push_subscriptions WHERE user_id = $1', [ids.player])).rows[0].n, 1);
});

test('locks soon: first class reaches every subscriber once, with or without a team', { skip }, async () => {
  const es = (await pool.query('SELECT id FROM live_entries WHERE live_class_id = $1 ORDER BY start_order', [ids.classes[0]])).rows.map((r) => r.id);
  assert.equal((await call('player', 'PUT', `/pick-six/classes/${ids.classes[0]}/entry`, { picks: es.slice(0, 5), white_knight: es[0], submit: true })).status, 200);
  // The gone browser's subscription for the stubbed 410.
  await pool.query("UPDATE push_subscriptions SET endpoint = 'https://fcm.googleapis.com/fcm/send/gone' WHERE user_id = (SELECT id FROM users WHERE name = 'Gus Gone' ORDER BY created_at DESC LIMIT 1)");
  await PS.remindLocksSoon();
  const p = sentTo('player').filter((m) => m.tag === `pix6-soon-${ids.classes[0]}`);
  const f = sentTo('fan').filter((m) => m.tag === `pix6-soon-${ids.classes[0]}`);
  assert.equal(p.length, 1);
  assert.match(p[0].body, /Your team is in/);
  assert.equal(f.length, 1);
  assert.match(f[0].body, /Pick your five/);
  assert.equal(p[0].url, `/picks/${ids.event}/${ids.day}`);
  // A browser the push service dropped is forgotten.
  assert.equal((await pool.query("SELECT COUNT(*)::INT AS n FROM push_subscriptions WHERE endpoint LIKE '%/gone'")).rows[0].n, 0);
  // A second check (other instance, next minute) sends nothing again.
  const before = sent.length;
  await PS.remindLocksSoon();
  assert.equal(sent.filter((s) => s.payload.includes(ids.classes[0])).length, sent.slice(0, before).filter((s) => s.payload.includes(ids.classes[0])).length);
});

test('locks soon: a later class only reaches the day\'s players; started or far-off classes never', { skip }, async () => {
  await pool.query('UPDATE live_classes SET starts_at = $2 WHERE id = $1', [ids.classes[1], nz(5).time]);
  await pool.query("UPDATE live_classes SET starts_at = $2, status = 'live' WHERE id = $1", [ids.classes[2], nz(5).time]);
  await PS.remindLocksSoon();
  assert.equal(sentTo('player').filter((m) => m.tag === `pix6-soon-${ids.classes[1]}`).length, 1);
  assert.equal(sentTo('fan').filter((m) => m.tag === `pix6-soon-${ids.classes[1]}`).length, 0);
  assert.equal(sent.filter((s) => s.payload.includes(ids.classes[2])).length, 0);
  assert.equal(sent.filter((s) => s.payload.includes(ids.classes[3])).length, 0);
});

test('results are in: after sign-off each player hears their points, once', { skip }, async () => {
  const c1 = ids.classes[0];
  const es = (await pool.query('SELECT id FROM live_entries WHERE live_class_id = $1 ORDER BY start_order', [c1])).rows.map((r) => r.id);
  for (const i of es.keys()) {
    const r = await call('org', 'POST', `/organizer/live/classes/${c1}/scores`, { entry_id: es[i], round: 'r1', faults: 0, time_seconds: 60 + i });
    assert.equal(r.status, 201, `${i}: ${r.error}`);
  }
  assert.equal((await call('org', 'POST', `/organizer/live/classes/${c1}/sign-off`)).status, 200);
  const r = sentTo('player').filter((m) => m.tag === `pix6-results-${c1}`);
  assert.equal(r.length, 1);
  const view = await call('player', 'GET', `/pick-six/days/${ids.event}/${ids.day}`);
  const mine = view.data.leaderboard.find((x) => x.me);
  assert.match(r[0].body, new RegExp(`You scored ${mine.total} point`));
  assert.equal(sentTo('fan').filter((m) => m.tag === `pix6-results-${c1}`).length, 0);
  // Reopen + sign off again (a correction) does not push twice.
  assert.equal((await call('org', 'POST', `/organizer/live/classes/${c1}/reopen`, { reason: 'check' })).status, 200);
  assert.equal((await call('org', 'POST', `/organizer/live/classes/${c1}/sign-off`)).status, 200);
  assert.equal(sentTo('player').filter((m) => m.tag === `pix6-results-${c1}`).length, 1);
});

test('turning alerts off removes this browser', { skip }, async () => {
  assert.equal((await call('player', 'DELETE', '/push/subscriptions', { endpoint: 'https://fcm.googleapis.com/fcm/send/player' })).status, 200);
  assert.equal((await pool.query('SELECT COUNT(*)::INT AS n FROM push_subscriptions WHERE user_id = $1', [ids.player])).rows[0].n, 0);
});
