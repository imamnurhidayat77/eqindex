// Web Push (migration 172): browser subscriptions and sending to users.
// Used by PIX6 for "class locks soon" and "results are in". Never throws to
// the caller: a push that fails must not fail the scoring call behind it.
const webpush = require('web-push');
const pool = require('../db');
const { VAPID } = require('../config');

// The API POSTs to the endpoint, so only real browser push services are
// accepted (no requests to hosts a user makes up).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
const B64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;
const MAX_ENDPOINT = 1000;
const MAX_P256DH = 200;
const MAX_AUTH = 100;
// Push services answer 404/410 when the browser dropped the subscription.
const GONE = new Set([404, 410]);

class PushError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

// The one call that leaves the machine (tests swap it for a stub).
const transport = { send: (sub, payload, options) => webpush.sendNotification(sub, payload, options) };

const enabled = () => !!(VAPID.publicKey && VAPID.privateKey && VAPID.subject);
let configured = false;
function setup() {
  if (!configured) { webpush.setVapidDetails(VAPID.subject, VAPID.publicKey, VAPID.privateKey); configured = true; }
}

// PushSubscription.toJSON() -> { endpoint, p256dh, auth }.
function cleanSubscription(body) {
  const b = body && typeof body === 'object' ? body : {};
  const endpoint = String(b.endpoint || '');
  let url;
  try { url = new URL(endpoint); } catch { throw new PushError('This browser gave an invalid push address'); }
  if (endpoint.length > MAX_ENDPOINT || url.protocol !== 'https:' || url.port || !PUSH_HOSTS.some((re) => re.test(url.hostname))) {
    throw new PushError('This browser\'s push service is not supported');
  }
  const p256dh = String(b.keys?.p256dh || '');
  const auth = String(b.keys?.auth || '');
  if (!B64URL_RE.test(p256dh) || p256dh.length > MAX_P256DH || !B64URL_RE.test(auth) || auth.length > MAX_AUTH) {
    throw new PushError('This browser gave invalid push keys');
  }
  return { endpoint, p256dh, auth };
}

// Send one message per user: messageFor(userId) -> { title, body, url, tag } | null.
async function sendToUsers(userIds, messageFor, { ttlSeconds }) {
  if (!enabled() || !userIds.length) return { sent: 0 };
  setup();
  const { rows } = await pool.query(
    'SELECT id, user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY($1)', [userIds]);
  let sent = 0;
  await Promise.all(rows.map(async (s) => {
    const msg = messageFor(s.user_id);
    if (!msg) return;
    try {
      await transport.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(msg), { TTL: ttlSeconds, urgency: 'high' });
      sent += 1;
      await pool.query('UPDATE push_subscriptions SET last_sent_at = NOW() WHERE id = $1', [s.id]);
    } catch (e) {
      if (GONE.has(e.statusCode)) await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]).catch(() => {});
      else console.error('[push] send failed:', e.statusCode || e.message);
    }
  }));
  return { sent };
}

module.exports = { transport, enabled, cleanSubscription, sendToUsers, PushError, publicKey: () => VAPID.publicKey };
