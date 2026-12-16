// Web Push subscriptions (migration 172). GET /push/key (public key, null =
// push off), POST /push/subscriptions (save this browser for the logged-in
// user), DELETE /push/subscriptions (this browser stops getting alerts).
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { throttled } = require('../lib/ratelimit');
const push = require('../lib/push');

const refuse = (status, message) => Object.assign(new Error(message), { status });
const CHANGES_PER_10_MIN = 30;

module.exports = function mountPushRoutes(app) {
  app.get('/push/key', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ data: { public_key: push.enabled() ? push.publicKey() : null } });
  });

  app.post('/push/subscriptions', asyncH(async (req, res) => {
    if (!req.authUser) throw refuse(401, 'Log in to turn on alerts');
    if (!push.enabled()) throw refuse(503, 'Alerts are not available yet');
    if (await throttled(pool, req.authUser.id, 'push-sub', CHANGES_PER_10_MIN)) throw refuse(429, 'Too many tries, wait a few minutes');
    const s = push.cleanSubscription(req.body);
    // One browser, one owner: a shared device moves to whoever turned alerts on last.
    await pool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [req.authUser.id, s.endpoint, s.p256dh, s.auth]);
    res.status(201).json({ data: { on: true } });
  }));

  app.delete('/push/subscriptions', asyncH(async (req, res) => {
    if (!req.authUser) throw refuse(401, 'Log in to change alerts');
    const endpoint = String(req.body?.endpoint || '').slice(0, 1000);
    await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, req.authUser.id]);
    res.json({ data: { on: false } });
  }));
};
