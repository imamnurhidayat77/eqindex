// Online entries into live classes (migration 138), the first step of the
// show journey demo: a rider picks classes, pays with Stripe Checkout, and
// on payment joins the start list of every class. No account needed: the
// order page link carries a secret token.
//
// Paid by: the Stripe webhook (routes/media.js calls markEntryPaid) or the
// "Check payment" button (asks Stripe directly), whichever comes first.
// markEntryPaid is idempotent: only a pending order moves to paid.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole } = require('../lib/auth');
const { throttled } = require('../lib/ratelimit');
const { APP_URL } = require('../config');
const { UUID_RE, pairKey } = require('../lib/liveScoring');
const { cleanEntry, priceEntry, newRef, newToken, tokenMatches } = require('../lib/entries');

const STRIPE_MIN_CENTS = 50; // Stripe's smallest NZD charge
const REF_RE = /^EN-[A-Z0-9]{6}$/;
const LOOKUP_MIN = 2;
const LOOKUP_MAX = 60;
const LOOKUP_ROWS = 8;
// Typing fires a search per pause: allow a busy show office on one IP.
const LOOKUP_PER_10_MIN = 600;
const refuse = (status, message) => Object.assign(new Error(message), { status });

const stripe = () => {
  if (!process.env.STRIPE_SECRET_KEY) throw refuse(503, 'Online payment is not available yet, try again later');
  return require('stripe')(process.env.STRIPE_SECRET_KEY);
};

// Classes of a show that riders can see on the entry page.
async function openClasses(eventId) {
  const { rows } = await pool.query(
    `SELECT id, event_id, name, class_date::TEXT AS class_date, to_char(starts_at, 'HH24:MI') AS starts_at, ring, height_cm,
            entry_fee_cents, entries_open, status,
            (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND NOT le.scratched) AS entered
       FROM live_classes lc
      WHERE event_id = $1 AND entry_fee_cents IS NOT NULL
      ORDER BY class_date, starts_at NULLS LAST, name`, [eventId]);
  return rows;
}

async function orderByRef(db, ref, { lock = false } = {}) {
  if (!REF_RE.test(String(ref))) return null;
  const o = (await db.query(`SELECT * FROM entry_orders WHERE ref = $1 ${lock ? 'FOR UPDATE' : ''}`, [ref])).rows[0];
  if (!o) return null;
  o.classes = (await db.query(
    `SELECT oc.live_class_id AS id, oc.fee_cents, lc.name, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at
       FROM entry_order_classes oc JOIN live_classes lc ON lc.id = oc.live_class_id
      WHERE oc.order_id = $1 ORDER BY lc.class_date, lc.starts_at NULLS LAST, lc.name`, [o.id])).rows;
  return o;
}

const publicOrder = (o, eventName) => ({
  ref: o.ref, status: o.status, event_id: o.event_id, event_name: eventName, rider_name: o.rider_name, horse_name: o.horse_name,
  email: o.email, total_cents: o.total_cents, paid_at: o.paid_at, classes: o.classes,
});

// Pending -> paid, then the rider joins the end of each class's start list.
// session: a completed Checkout session (webhook or retrieve), or null for a
// free entry. Returns true when this call made the order paid.
async function markEntryPaid(req, ref, session) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const o = await orderByRef(client, ref, { lock: true });
    if (!o || o.status !== 'pending') { await client.query('ROLLBACK'); return false; }
    if (session) {
      const reject = (reason) => audit(req, 'stripe.webhook.rejected', 'entry_order', o.id, { reason, session: session.id });
      if (session.payment_status !== 'paid') { await client.query('ROLLBACK'); return false; }
      if (session.amount_total !== o.total_cents) { await client.query('ROLLBACK'); await reject('amount_mismatch'); return false; }
      if (session.metadata?.entry_order_ref !== o.ref) { await client.query('ROLLBACK'); await reject('ref_mismatch'); return false; }
    }
    await client.query(
      `UPDATE entry_orders SET status = 'paid', paid_at = NOW(), stripe_session_id = $2, stripe_payment_intent = $3 WHERE id = $1`,
      [o.id, session?.id || null, session?.payment_intent || null]);
    for (const c of o.classes) {
      // Serialise start-order numbering per class with the class row lock.
      await client.query('SELECT 1 FROM live_classes WHERE id = $1 FOR UPDATE', [c.id]);
      // Paid twice for the same pair (two open orders): one start is enough.
      const names = (await client.query('SELECT rider_name, horse_name FROM live_entries WHERE live_class_id = $1', [c.id])).rows;
      if (names.some((r) => pairKey(r.rider_name, r.horse_name) === pairKey(o.rider_name, o.horse_name))) continue;
      await client.query(
        `INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name, entry_order_id)
         SELECT $1, COALESCE(MAX(start_order), 0) + 1, $2, $3, $4 FROM live_entries WHERE live_class_id = $1`,
        [c.id, o.rider_name, o.horse_name, o.id]);
      await client.query('UPDATE live_classes SET updated_at = NOW() WHERE id = $1', [c.id]);
    }
    await client.query('COMMIT');
    await audit(req, 'entry.paid', 'entry_order', o.id, { ref: o.ref, total_cents: o.total_cents, session: session?.id || null });
    return true;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// A new Checkout session for a pending order (first try, or after the rider
// went back from Stripe). Stores the session so "Check payment" can find it.
async function checkoutUrl(o) {
  const back = `${APP_URL}/enter/order/${o.ref}?t=${o.token}`;
  // Close the previous session first, so one entry can never be paid twice.
  if (o.stripe_session_id) await stripe().checkout.sessions.expire(o.stripe_session_id).catch(() => {});
  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    customer_email: o.email,
    line_items: o.classes.filter((c) => c.fee_cents > 0).map((c) => ({
      price_data: { currency: 'nzd', product_data: { name: `${c.name}: ${o.rider_name} / ${o.horse_name}`.slice(0, 120) }, unit_amount: c.fee_cents },
      quantity: 1,
    })),
    success_url: `${back}&paid=1`,
    cancel_url: back,
    metadata: { entry_order_ref: o.ref },
    payment_intent_data: { metadata: { entry_order_ref: o.ref } },
  });
  await pool.query('UPDATE entry_orders SET stripe_session_id = $2 WHERE id = $1', [o.id, session.id]);
  return session.url;
}

async function viewable(req) {
  const o = await orderByRef(pool, String(req.params.ref || '').toUpperCase());
  if (!o || !tokenMatches(req.query.t, o.token)) return null;
  return o;
}

function mountEntryRoutes(app) {
  // Entry page: the show and its classes with a fee.
  app.get('/entries/events/:id', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Show not found');
    const ev = (await pool.query(
      'SELECT id, name, venue, date_start::TEXT AS date_start, date_end::TEXT AS date_end FROM events WHERE id = $1 AND is_active IS NOT FALSE', [req.params.id])).rows[0];
    if (!ev) throw refuse(404, 'Show not found');
    const classes = (await openClasses(ev.id)).map(({ event_id, status, ...c }) => ({ ...c, open: c.entries_open && status === 'scheduled' }));
    res.set('Cache-Control', 'no-store');
    res.json({ data: { event: ev, classes } });
  }));

  // Name suggestions on the entry form, so riders pick the name EQIndex
  // already has (their results then join one profile). Names only, opted-out
  // (anonymous) riders and horses never show. A name not found is typed in.
  app.get('/entries/lookup', asyncH(async (req, res) => {
    const type = req.query.type;
    const q = String(req.query.q || '').trim();
    res.set('Cache-Control', 'no-store');
    if (!['rider', 'horse'].includes(type) || q.length < LOOKUP_MIN || q.length > LOOKUP_MAX) return res.json({ data: [] });
    if (await throttled(pool, req.ip || 'x', 'entry-lookup', LOOKUP_PER_10_MIN)) throw refuse(429, 'Too many searches, wait a few minutes');
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const sql = type === 'rider'
      ? `SELECT name, region AS meta FROM riders WHERE name ILIKE $1 AND COALESCE(visibility, 'public') <> 'anonymous'
          ORDER BY (lower(name) LIKE lower($2) || '%') DESC, name LIMIT ${LOOKUP_ROWS}`
      : `SELECT name, NULLIF(concat_ws(' · ', year_of_birth::TEXT, CASE WHEN sire IS NOT NULL THEN 'by ' || sire END), '') AS meta
           FROM horses WHERE name ILIKE $1 AND COALESCE(visibility, 'public') <> 'anonymous'
          ORDER BY (lower(name) LIKE lower($2) || '%') DESC, name LIMIT ${LOOKUP_ROWS}`;
    const { rows } = await pool.query(sql, [like, q]);
    res.json({ data: rows });
  }));

  // Shows with at least one class open for entry (the /enter index).
  app.get('/entries/events', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT e.id, e.name, e.venue, e.date_start::TEXT AS date_start, e.date_end::TEXT AS date_end, COUNT(lc.id)::INT AS open_classes
         FROM events e JOIN live_classes lc ON lc.event_id = e.id
        WHERE e.is_active IS NOT FALSE AND lc.entries_open AND lc.entry_fee_cents IS NOT NULL AND lc.status = 'scheduled'
        GROUP BY e.id ORDER BY e.date_start`);
    res.set('Cache-Control', 'no-store');
    res.json({ data: rows });
  }));

  // Create the order, then send the rider to Stripe (or mark a free entry paid).
  app.post('/entries', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-create', 20)) throw refuse(429, 'Too many tries, wait a few minutes');
    const v = cleanEntry(req.body);
    const classes = (await pool.query(
      'SELECT id, event_id, name, entry_fee_cents, entries_open, status FROM live_classes WHERE id = ANY($1::UUID[])', [v.class_ids])).rows;
    const total = priceEntry(v.event_id, v.class_ids, classes);
    const already = (await pool.query(
      `SELECT lc.name, le.rider_name, le.horse_name FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id
        WHERE le.live_class_id = ANY($1::UUID[])`, [v.class_ids])).rows
      .find((r) => pairKey(r.rider_name, r.horse_name) === pairKey(v.rider_name, v.horse_name));
    if (already) throw refuse(409, `${v.rider_name} on ${v.horse_name} is already entered in ${already.name}`);
    if (total > 0 && total < STRIPE_MIN_CENTS) throw refuse(400, 'This entry is too small to pay online, contact the organiser');
    // Before saving anything: no Stripe key means no paid entries.
    if (total > 0) stripe();
    const ref = newRef(), token = newToken();
    const client = await pool.connect();
    let orderId;
    try {
      await client.query('BEGIN');
      orderId = (await client.query(
        `INSERT INTO entry_orders (ref, token, event_id, rider_name, horse_name, email, phone, total_cents)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [ref, token, v.event_id, v.rider_name, v.horse_name, v.email, v.phone, total])).rows[0].id;
      for (const c of classes) {
        await client.query('INSERT INTO entry_order_classes (order_id, live_class_id, fee_cents) VALUES ($1,$2,$3)', [orderId, c.id, c.entry_fee_cents]);
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    await audit(req, 'entry.create', 'entry_order', orderId, { ref, total_cents: total, classes: classes.length });
    const back = `${APP_URL}/enter/order/${ref}?t=${token}`;
    if (total === 0) {
      await markEntryPaid(req, ref, null);
      return res.status(201).json({ data: { ref, token, url: back } });
    }
    const order = await orderByRef(pool, ref);
    res.status(201).json({ data: { ref, token, url: await checkoutUrl(order) } });
  }));

  app.get('/entries/orders/:ref', asyncH(async (req, res) => {
    const o = await viewable(req);
    if (!o) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    const ev = (await pool.query('SELECT name FROM events WHERE id = $1', [o.event_id])).rows[0];
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: publicOrder(o, ev?.name) });
  }));

  app.post('/entries/orders/:ref/pay', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-create', 20)) throw refuse(429, 'Too many tries, wait a few minutes');
    const o = await viewable(req);
    if (!o) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    if (o.status !== 'pending') throw refuse(409, 'This entry is already paid');
    res.json({ data: { url: await checkoutUrl(o) } });
  }));

  // Fallback when the webhook is slow or missing: ask Stripe directly.
  app.post('/entries/orders/:ref/check', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-check', 30)) throw refuse(429, 'Too many tries, wait a few minutes');
    const o = await viewable(req);
    if (!o) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    if (o.status === 'pending' && o.stripe_session_id) {
      const session = await stripe().checkout.sessions.retrieve(o.stripe_session_id);
      await markEntryPaid(req, o.ref, session);
    }
    const now = await orderByRef(pool, o.ref);
    res.json({ data: { status: now.status } });
  }));

  // Admin: entries of a show, newest first.
  app.get('/admin/live/events/:id/entries', needRole('ADMIN'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Show not found');
    const { rows } = await pool.query(
      `SELECT o.ref, o.status, o.rider_name, o.horse_name, o.email, o.phone, o.total_cents, o.paid_at, o.created_at,
              COALESCE(jsonb_agg(jsonb_build_object('id', lc.id, 'name', lc.name) ORDER BY lc.class_date, lc.name) FILTER (WHERE lc.id IS NOT NULL), '[]') AS classes
         FROM entry_orders o
         LEFT JOIN entry_order_classes oc ON oc.order_id = o.id
         LEFT JOIN live_classes lc ON lc.id = oc.live_class_id
        WHERE o.event_id = $1 GROUP BY o.id ORDER BY o.created_at DESC LIMIT 500`, [req.params.id]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));
}

module.exports = mountEntryRoutes;
module.exports.markEntryPaid = markEntryPaid;
