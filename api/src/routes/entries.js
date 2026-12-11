// Online entries into live classes (migration 138), the first step of the
// show journey demo: a rider picks classes, pays with Stripe Checkout, and
// on payment joins the start list of every class. Entering needs an account
// (the office can still enter riders without one); the order page link
// carries a secret token, so it also opens without logging in.
//
// Paid by: the Stripe webhook (routes/media.js calls markEntryPaid) or the
// "Check payment" button (asks Stripe directly), whichever comes first.
// markEntryPaid is idempotent: only a pending order moves to paid.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needUser } = require('../lib/auth');
const { both, loadAccess, allowed, showById, canShow } = require('../lib/liveAccess');
const { throttled } = require('../lib/ratelimit');
const { UUID_RE, pairKey } = require('../lib/liveScoring');
const {
  entryBase, cleanEntry, cleanCart, linkRecords, assertNoRepeats, optionalRecordId, groupMyHorses, sameSavedEntrant, priceEntry, windowState, refundDue, refundable, cleanRefund, cleanHorseName, cleanRiderName, placesLeft, cleanSettings, cleanExtra, prebookOpenSql, newRef, newToken, tokenMatches, HOLD_MINUTES, cardFeeCents, holdMinutes, scheduleParts,
} = require('../lib/entries');
const { cleanPayment } = require('../lib/organiserShow');
const SP = require('../lib/showSponsors');
const { listOf: showDocumentsOf } = require('./showDocuments');
const T = require('../lib/entryTicket');
const PS = require('../lib/platformSettings');
const { sendEntryConfirmation, sendStartTimes, sendRiderPaid } = require('../lib/entryNotify');
const HP = require('../lib/horse-people');

const STRIPE_MIN_CENTS = 50; // Stripe's smallest NZD charge
const REF_RE = /^EN-[A-Z0-9]{6}$/;
const MAX_SAVED = 100; // riders + horses one account can keep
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
// Request options for a call about an order charged on an organiser's own account.
const onAccount = (account) => (account ? { stripeAccount: account } : undefined);
const expireSession = (o) => (o.stripe_session_id
  ? stripe().checkout.sessions.expire(o.stripe_session_id, {}, onAccount(o.stripe_account)).catch(() => {}) : null);

// Where a card payment for this show goes: the organiser's connected Stripe
// account. Until one is connected, cards are off (an admin can let the
// platform account take them, for demos only). fee_pct = EQIndex's cut: the
// organiser's own fee, else the admin default.
async function cardRoute(db, eventId) {
  const org = (await db.query(
    `SELECT g.stripe_account_id, g.stripe_charges_enabled, g.application_fee_pct::FLOAT AS application_fee_pct
       FROM events e LEFT JOIN organizers g ON g.id = e.organizer_id WHERE e.id = $1`, [eventId])).rows[0];
  const feePct = org?.application_fee_pct ?? Number(await PS.getSetting(db, 'entry_application_fee_pct'));
  if (org?.stripe_account_id && org.stripe_charges_enabled) return { ok: true, account: org.stripe_account_id, feePct };
  if ((await PS.getSetting(db, 'entry_platform_card')) === true) return { ok: true, account: null, feePct: 0 };
  return { ok: false, account: null, feePct };
}

// Entry classes with their places left. `where` picks the classes ($1);
// `exclude` leaves orders (ids) out of the count (it is paying for its own place).
// taken = starters + unpaid entries younger than the hold.
async function classesWithPlaces(db, where, param, { exclude = [], lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT id, event_id, name, class_no, class_date::TEXT AS class_date, to_char(starts_at, 'HH24:MI') AS starts_at, ring, height_cm,
            entry_fee_cents, entries_open, status, max_entries, hc_allowed, hc_fee_cents, format, prize_cents, article, note,
            (SELECT sp.name FROM show_sponsors sp WHERE sp.id = lc.sponsor_id) AS sponsor_name,
            (SELECT COUNT(*)::INT FROM live_entries le WHERE le.live_class_id = lc.id AND NOT le.scratched) AS entered,
            (SELECT COUNT(*)::INT FROM entry_order_classes oc JOIN entry_orders o ON o.id = oc.order_id
              WHERE oc.live_class_id = lc.id AND o.status = 'pending' AND o.id <> ALL($2::UUID[])
                AND o.created_at > NOW() - make_interval(mins => CASE WHEN o.payment_method = 'bank'
                      THEN COALESCE((SELECT bank_hold_days FROM entry_settings es WHERE es.event_id = o.event_id), 3) * 1440 ELSE $3 END)) AS holding
       FROM live_classes lc
      WHERE ${where}
      ORDER BY class_date, class_no NULLS LAST, starts_at NULLS LAST, name ${lock ? 'FOR UPDATE' : ''}`,
    [param, exclude, HOLD_MINUTES]);
  return rows.map((c) => ({ ...c, places_left: placesLeft(c.max_entries, c.entered + c.holding) }));
}
const showClasses = (eventId) => classesWithPlaces(pool, 'event_id = $1 AND entry_fee_cents IS NOT NULL', eventId);

// The show's entry settings and the extras on offer.
async function showSetup(db, eventId, { all = false } = {}) {
  const settings = (await db.query(
    `SELECT opens_at, closes_at, info, contact_email, change_fee_cents, office_fee_cents, late_entries, late_fee_cents,
            refund_before_pct, refund_after_pct, refund_note, gst_number,
            pay_card, pay_bank, card_fee_pct::FLOAT AS card_fee_pct, card_fee_fixed_cents, bank_hold_days, bank_account_name, bank_account_number, bank_note
       FROM entry_settings WHERE event_id = $1`, [eventId])).rows[0] || null;
  // Riders get the bank details with their order, not with the show.
  if (settings && !all) { delete settings.bank_account_name; delete settings.bank_account_number; delete settings.bank_note; }
  const extras = (await db.query(
    `SELECT id, event_id, name, note, price_cents, required, max_height_cm, active FROM entry_extras
      WHERE event_id = $1 ${all ? '' : 'AND active'} ORDER BY sort, created_at`, [eventId])).rows;
  const card = await cardRoute(db, eventId);
  const pay = { card: settings?.pay_card !== false && card.ok, bank: !!settings?.pay_bank };
  return { settings, extras, pay };
}

// 'open' or 'late' (late fee applies), else refused.
function assertWindowOpen(settings) {
  const state = windowState(settings);
  if (state === 'soon') throw refuse(409, 'Entries for this show are not open yet');
  if (state === 'closed') throw refuse(409, 'Entries for this show are closed');
  return state;
}

async function orderByRef(db, ref, { lock = false } = {}) {
  if (!REF_RE.test(String(ref))) return null;
  const o = (await db.query(`SELECT * FROM entry_orders WHERE ref = $1 ${lock ? 'FOR UPDATE' : ''}`, [ref])).rows[0];
  if (!o) return null;
  o.classes = (await db.query(
    `SELECT oc.live_class_id AS id, oc.fee_cents, oc.hc, oc.late, oc.refund_due_cents, lc.name, lc.class_date::TEXT AS class_date, to_char(lc.starts_at, 'HH24:MI') AS starts_at,
            lc.status AS class_status, COALESCE(le.scratched, FALSE) AS scratched
       FROM entry_order_classes oc JOIN live_classes lc ON lc.id = oc.live_class_id
       LEFT JOIN live_entries le ON le.entry_order_id = oc.order_id AND le.live_class_id = oc.live_class_id
      WHERE oc.order_id = $1 ORDER BY lc.class_date, lc.starts_at NULLS LAST, lc.name`, [o.id])).rows;
  o.extras = (await db.query('SELECT extra_id AS id, name, price_cents FROM entry_order_extras WHERE order_id = $1 ORDER BY name', [o.id])).rows;
  return o;
}

// The orders of the cart an order belongs to, lead first (just itself when it came alone).
async function cartOf(db, o, { lock = false } = {}) {
  if (!o.group_ref) return [o];
  const refs = (await db.query('SELECT ref FROM entry_orders WHERE group_ref = $1 ORDER BY (ref = group_ref) DESC, id', [o.group_ref])).rows;
  const out = [];
  for (const r of refs) out.push(r.ref === o.ref && !lock ? o : await orderByRef(db, r.ref, { lock }));
  return out;
}
// The horse and rider records picked on a form (by id), for linkRecords.
async function recordsFor(db, items) {
  const ids = (k) => [...new Set(items.map((v) => v[k]).filter(Boolean))];
  const load = async (table, list) => (list.length
    ? (await db.query(`SELECT id, name, visibility FROM ${table} WHERE id = ANY($1::UUID[])`, [list])).rows : []);
  return { horses: await load('horses', ids('horse_id')), riders: await load('riders', ids('rider_id')) };
}
async function linked(db, items) {
  try { return linkRecords(items, await recordsFor(db, items)); } catch (e) { throw refuse(400, e.message); }
}

// The order that carries the payment of a cart: its lead.
const leadOf = async (db, o) => (o.group_ref && o.group_ref !== o.ref ? orderByRef(db, o.group_ref) : o);
const sumTotal = (orders) => orders.reduce((n, x) => n + x.total_cents, 0);

const publicOrder = (o, eventName, settings, organizerName = null, pay = null, cart = [o]) => ({
  // Every rider/horse of the cart, the total the lead order still has to pay.
  cart: cart.length > 1 ? cart.map((x) => ({ ref: x.ref, rider_name: x.rider_name, horse_name: x.horse_name, status: x.status, total_cents: x.total_cents, classes: x.classes })) : null,
  lead_ref: o.group_ref || o.ref,
  cart_card_fee_cents: cart[0]?.card_fee_cents || 0, // the lead carries the card fee of the whole cart
  to_pay_cents: sumTotal(cart.filter((x) => x.status === 'pending')),
  ref: o.ref, status: o.status, event_id: o.event_id, event_name: eventName, rider_name: o.rider_name, horse_name: o.horse_name,
  email: o.email, total_cents: o.total_cents, paid_at: o.paid_at, classes: o.classes, extras: o.extras,
  office_fee_cents: o.office_fee_cents || 0, refunded_cents: o.refunded_cents || 0, card_fee_cents: o.card_fee_cents || 0,
  method: o.payment_method || null, rider_paid_at: o.rider_paid_at || null,
  // How to pay when the order waits for a bank transfer (or can still switch to card).
  bank: o.payment_method === 'bank' && o.status === 'pending' ? {
    account_name: settings?.bank_account_name || null, account_number: settings?.bank_account_number || null, note: settings?.bank_note || null,
    pay_by: new Date(new Date(o.created_at).getTime() + holdMinutes('bank', settings) * 60000).toISOString(),
  } : null,
  can_pay_card: !!pay?.card, card_fee_if_card_cents: cardFeeCents(sumTotal(cart.filter((x) => x.status === 'pending')), settings),
  contact_email: settings?.contact_email || null, change_fee_cents: settings?.change_fee_cents ?? null,
  refund: refundPolicy(settings),
  // Tax invoice details (NZ prices include GST).
  invoice: {
    supplier: organizerName || eventName || null, gst_number: settings?.gst_number || null,
    method: o.payment_method || null,
    gst_cents: require('../lib/showOffice').gstIncluded((o.total_cents || 0) - (o.refunded_cents || 0)),
  },
});

// What the rider sees about scratching: % back before and after entries close.
const refundPolicy = (settings) => ({
  closes_at: settings?.closes_at || null,
  before_pct: settings?.refund_before_pct ?? 100, after_pct: settings?.refund_after_pct ?? 0, note: settings?.refund_note || null,
});

// Pending -> paid, then the rider joins the end of each class's start list.
// session: a completed Checkout session (webhook or retrieve), or null for a
// free entry. Returns true when this call made the order paid.
async function markEntryPaid(req, ref, session, method = 'free') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const first = await orderByRef(client, ref);
    const lead = first && await leadOf(client, first);
    // A cart is paid through its lead; only its still-pending orders are settled.
    const cart = lead ? (await cartOf(client, lead, { lock: true })).filter((x) => x.status === 'pending') : [];
    const o = cart.find((x) => x.ref === lead?.ref);
    if (!o) { await client.query('ROLLBACK'); return false; }
    if (session) {
      const reject = (reason) => audit(req, 'stripe.webhook.rejected', 'entry_order', o.id, { reason, session: session.id });
      if (session.payment_status !== 'paid') { await client.query('ROLLBACK'); return false; }
      if (session.amount_total !== sumTotal(cart) + (o.card_fee_cents || 0)) { await client.query('ROLLBACK'); await reject('amount_mismatch'); return false; }
      // On an organiser's account only the session we created for this order counts (any connected account can make look-alike sessions).
      if (o.stripe_account && session.id !== o.stripe_session_id) { await client.query('ROLLBACK'); await reject('session_mismatch'); return false; }
      if (session.metadata?.entry_order_ref !== o.ref) { await client.query('ROLLBACK'); await reject('ref_mismatch'); return false; }
    }
    for (const order of cart) await settleOrder(client, order, session, method);
    await client.query('COMMIT');
    const ev = (await pool.query('SELECT name FROM events WHERE id = $1', [o.event_id])).rows[0];
    for (const order of cart) {
      await audit(req, 'entry.paid', 'entry_order', order.id, { ref: order.ref, total_cents: order.total_cents, session: session?.id || null, method: session ? 'stripe' : method, cart: cart.length });
      await sendEntryConfirmation({ ...order, status: 'paid' }, ev?.name || 'your show');
    }
    return true;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// One pending order becomes paid and its rider joins the end of each class's start list.
async function settleOrder(client, o, session, method) {
  await client.query(
    `UPDATE entry_orders SET status = 'paid', paid_at = NOW(), stripe_session_id = COALESCE($2, stripe_session_id),
            stripe_payment_intent = $3, payment_method = $4 WHERE id = $1`,
    [o.id, session?.id || null, session?.payment_intent || null, session ? 'stripe' : method]);
  for (const c of o.classes) {
    // Serialise start-order numbering per class with the class row lock.
    await client.query('SELECT 1 FROM live_classes WHERE id = $1 FOR UPDATE', [c.id]);
    // Paid twice for the same pair (two open orders): one start is enough.
    const names = (await client.query('SELECT rider_name, horse_name FROM live_entries WHERE live_class_id = $1', [c.id])).rows;
    if (names.some((r) => pairKey(r.rider_name, r.horse_name) === pairKey(o.rider_name, o.horse_name))) continue;
    await client.query(
      `INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name, entry_order_id, hc, horse_id, rider_id)
       SELECT $1, COALESCE(MAX(start_order), 0) + 1, $2, $3, $4, $5, $6, $7 FROM live_entries WHERE live_class_id = $1`,
      [c.id, o.rider_name, o.horse_name, o.id, !!c.hc, o.horse_id || null, o.rider_id || null]);
    await client.query('UPDATE live_classes SET updated_at = NOW() WHERE id = $1', [c.id]);
  }
}

// A new Checkout session for a pending order (first try, or after the rider
// went back from Stripe). Stores the session so "Check payment" can find it.
async function checkoutUrl(lead, req) {
  // A cart pays once: every pending order of it is on the one session.
  const orders = (await cartOf(pool, lead)).filter((x) => x.status === 'pending');
  const feeCents = lead.stripe_account ? PS.applicationFeeCents(sumTotal(orders), (await cardRoute(pool, lead.event_id)).feePct) : 0;
  const back = `${entryBase(req)}/enter/order/${lead.ref}?t=${lead.token}`;
  // Close the previous session first, so one entry can never be paid twice.
  await expireSession(lead);
  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    customer_email: lead.email,
    line_items: [
      ...orders.flatMap((o) => [
        ...o.classes.map((c) => ({
          name: `${c.name}${c.hc ? ' (HC)' : ''}${c.late ? ' (late entry)' : ''}: ${o.rider_name} / ${o.horse_name}`, cents: c.fee_cents,
        })),
        ...o.extras.map((x) => ({ name: `${x.name}: ${o.horse_name}`, cents: x.price_cents })),
        { name: `Office fee: ${o.horse_name}`, cents: o.office_fee_cents || 0 },
      ]),
      { name: 'Card fee', cents: lead.card_fee_cents || 0 },
    ].filter((l) => l.cents > 0).map((l) => ({
      price_data: { currency: 'nzd', product_data: { name: l.name.slice(0, 120) }, unit_amount: l.cents },
      quantity: 1,
    })),
    // Same as the place hold, so an expired hold can no longer be paid.
    expires_at: Math.floor(Date.now() / 1000) + HOLD_MINUTES * 60,
    success_url: `${back}&paid=1`,
    cancel_url: back,
    metadata: { entry_order_ref: lead.ref },
    payment_intent_data: {
      metadata: { entry_order_ref: lead.ref },
      // The organiser's own account takes the money; EQIndex only keeps the application fee.
      ...(feeCents > 0 ? { application_fee_amount: feeCents } : {}),
    },
  }, onAccount(lead.stripe_account));
  await pool.query('UPDATE entry_orders SET stripe_session_id = $2 WHERE id = $1', [lead.id, session.id]);
  return session.url;
}

// EQMedia pre-books (reel_orders) of this show paid with the entry's email for
// one of its horses (the page pairs them with the rider). Linked by match, not by id: EQMedia's own pre-book stays
// untouched, and a booking made on EQMedia first still shows here.
async function mediaBookings(db, eventId, email, cart) {
  const horses = [...new Set(cart.map((x) => x.horse_name.trim().toLowerCase()))];
  const { rows } = await db.query(
    `SELECT ro.rider_name, ro.horse_name, ro.status, rp.name AS product_name FROM reel_orders ro JOIN reel_products rp ON rp.id = ro.product_id
      WHERE ro.event_id = $1 AND lower(ro.buyer_email) = lower($2) AND lower(trim(ro.horse_name)) = ANY($3::TEXT[])
        AND ro.status NOT IN ('awaiting_payment', 'cancelled')
      ORDER BY ro.created_at`, [eventId, email, horses]);
  return rows;
}

async function viewable(req) {
  const o = await orderByRef(pool, String(req.params.ref || '').toUpperCase());
  if (!o) return null;
  // The link's token, or the account the entry was made under.
  const mine = !!req.authUser && o.user_id === req.authUser.id;
  return mine || tokenMatches(req.query.t, o.token) ? o : null;
}

// The priced class lines of an order (fee paid, HC, late).
async function insertClassLines(client, orderId, lines) {
  for (const l of lines) {
    await client.query('INSERT INTO entry_order_classes (order_id, live_class_id, fee_cents, hc, late) VALUES ($1,$2,$3,$4,$5)',
      [orderId, l.id, l.fee_cents, l.hc, l.late]);
  }
}

// A logged-in rider's riders and horses are kept for the next entry, with
// their EQIndex link. A name saved before without a link gets it now.
async function saveEntrants(db, userId, entries) {
  for (const kind of ['rider', 'horse']) {
    const byName = new Map();
    for (const v of entries) {
      const n = v[`${kind}_name`];
      if (!byName.get(n)) byName.set(n, v[`${kind}_id`] || null);
    }
    for (const [n, id] of byName) {
      await db.query(
        `INSERT INTO saved_entrants (user_id, kind, name, ${kind}_id) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, kind, lower(name)) DO UPDATE SET ${kind}_id = COALESCE(saved_entrants.${kind}_id, EXCLUDED.${kind}_id)`,
        [userId, kind, n, id]);
    }
  }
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

// The order in the path, refused unless it belongs to the show in the path.
async function showOrder(db, req) {
  const o = await orderByRef(db, String(req.params.ref || '').toUpperCase());
  if (!o || o.event_id !== req.params.id) throw refuse(404, 'Entry not found');
  return o;
}

async function assertNotEntered(db, v) {
  const already = (await db.query(
    `SELECT lc.name, le.rider_name, le.horse_name FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id
      WHERE le.live_class_id = ANY($1::UUID[])`, [v.class_ids])).rows
    .find((r) => pairKey(r.rider_name, r.horse_name) === pairKey(v.rider_name, v.horse_name));
  if (already) throw refuse(409, `${v.rider_name} on ${v.horse_name} is already entered in ${already.name}`);
}

async function canPreview(req, eventId) {
  if (!req.authUser) return false;
  const ev = await showById(pool, eventId);
  return allowed(await loadAccess(pool, req.authUser), ev, 'view');
}

// Live notices of a show, newest first (entry page, live page, console).
async function showNotices(db, eventId) {
  const { rows } = await db.query(
    `SELECT id, message, urgent, created_at FROM show_notices WHERE event_id = $1 AND removed_at IS NULL
      ORDER BY urgent DESC, created_at DESC LIMIT 20`, [eventId]);
  return rows;
}

// Scratch (or un-scratch) one class of a paid entry, and store the credit
// due under the show's refund policy. byRider: only before the class starts.
async function scratchLine(o, classId, scratched, { byRider = false } = {}) {
  const { rows } = await pool.query(
    `UPDATE live_entries le SET scratched = $3 FROM live_classes lc
      WHERE le.entry_order_id = $1 AND le.live_class_id = $2 AND lc.id = le.live_class_id
        AND lc.status ${byRider ? "= 'scheduled'" : "<> 'official'"}
      RETURNING le.id`, [o.id, UUID_RE.test(classId) ? classId : null, scratched]);
  if (!rows.length) {
    throw refuse(409, byRider ? 'This class has started or finished. Talk to the show office.' : 'This rider is not on that start list (unpaid, or the class is signed off)');
  }
  await pool.query('UPDATE live_classes SET updated_at = NOW() WHERE id = $1', [classId]);
  const line = o.classes.find((c) => c.id === classId);
  const due = scratched && line ? refundDue(line.fee_cents, (await showSetup(pool, o.event_id)).settings) : null;
  await pool.query('UPDATE entry_order_classes SET refund_due_cents = $3 WHERE order_id = $1 AND live_class_id = $2', [o.id, classId, due]);
  return due;
}

// A saved rider or horse from the account page: a typed name, or a picked
// EQIndex record (its own name is stored). Returns { n, id }.
async function savedName(kind, body) {
  let v;
  try {
    const id = optionalRecordId(body?.[`${kind}_id`], kind);
    const n = id ? '' : kind === 'horse' ? cleanHorseName(body?.name) : cleanRiderName(body?.name);
    v = { [`${kind}_id`]: id, [`${kind}_name`]: n };
  } catch (e) { throw refuse(400, e.message); }
  const [out] = await linked(pool, [v]);
  return { n: out[`${kind}_name`], id: out[`${kind}_id`] };
}

function mountEntryRoutes(app) {
  // Entry page: the show and its classes with a fee.
  app.get('/entries/events/:id', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Show not found');
    const ev = (await pool.query(
      `SELECT e.id, e.name, e.venue, e.region, e.description, e.date_start::TEXT AS date_start, e.date_end::TEXT AS date_end,
              e.is_active, ${prebookOpenSql('e')} AS prebook_open, s.contact_name, s.contact_phone, s.published_at, s.closed_at
         FROM events e LEFT JOIN show_state s ON s.event_id = e.id WHERE e.id = $1`, [req.params.id])).rows[0];
    // A draft (or hidden) show: only its organiser, team or an admin may preview it.
    const preview = ev && ev.is_active === false;
    if (!ev || (preview && !(await canPreview(req, ev.id)))) throw refuse(404, 'Show not found');
    delete ev.is_active;
    // EQMedia takes pre-books for this show (Studio > Admin > Events): the order page offers it after entering.
    const mediaPrebook = ev.prebook_open === true;
    delete ev.prebook_open;
    const { settings, extras, pay } = await showSetup(pool, ev.id);
    const window = windowState(settings);
    const taking = window === 'open' || window === 'late';
    const classes = (await showClasses(ev.id)).map(({ event_id, status, holding, max_entries, ...c }) => ({
      ...c, ...scheduleParts(c), open: taking && c.entries_open && status === 'scheduled' && c.places_left !== 0,
    }));
    res.set('Cache-Control', 'no-store');
    res.json({
      data: {
        event: ev, classes, window, settings, pay, preview, media_prebook: mediaPrebook, notices: await showNotices(pool, ev.id), sponsors: await SP.showSponsorsOf(pool, ev.id),
        documents: (await showDocumentsOf(pool, ev.id)).map(({ filename, ...d }) => d),
        extras: extras.map(({ event_id, active, ...x }) => x),
      },
    });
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
      ? `SELECT id, name, region AS meta FROM riders WHERE name ILIKE $1 AND COALESCE(visibility, 'public') <> 'anonymous'
          ORDER BY (lower(name) LIKE lower($2) || '%') DESC, name LIMIT ${LOOKUP_ROWS}`
      : `SELECT id, name, NULLIF(concat_ws(' · ', year_of_birth::TEXT, CASE WHEN sire IS NOT NULL THEN 'by ' || sire END), '') AS meta
           FROM horses WHERE name ILIKE $1 AND COALESCE(visibility, 'public') <> 'anonymous'
          ORDER BY (lower(name) LIKE lower($2) || '%') DESC, name LIMIT ${LOOKUP_ROWS}`;
    const { rows } = await pool.query(sql, [like, q]);
    res.json({ data: rows });
  }));

  // Shows with at least one class open for entry (the /enter index).
  app.get('/entries/events', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT e.id, e.name, e.venue, e.date_start::TEXT AS date_start, e.date_end::TEXT AS date_end, COUNT(lc.id)::INT AS open_classes,
              s.opens_at, s.closes_at, s.late_entries
         FROM events e JOIN live_classes lc ON lc.event_id = e.id LEFT JOIN entry_settings s ON s.event_id = e.id
        WHERE e.is_active IS NOT FALSE AND lc.entries_open AND lc.entry_fee_cents IS NOT NULL AND lc.status = 'scheduled'
          AND (s.closes_at IS NULL OR s.closes_at > NOW() OR s.late_entries)
        GROUP BY e.id, s.event_id ORDER BY e.date_start`);
    res.set('Cache-Control', 'no-store');
    res.json({ data: rows });
  }));

  // ---- A rider's own account: saved riders and horses, and all their entries.
  app.get('/me/entrants', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const { rows } = await pool.query('SELECT id, kind, name, horse_id, rider_id FROM saved_entrants WHERE user_id = $1 ORDER BY lower(name)', [uid]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: { riders: rows.filter((r) => r.kind === 'rider'), horses: rows.filter((r) => r.kind === 'horse') } });
  }));

  app.post('/me/entrants', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const kind = req.body?.kind === 'horse' ? 'horse' : 'rider';
    const { n, id } = await savedName(kind, req.body);
    if ((await pool.query('SELECT COUNT(*)::INT AS n FROM saved_entrants WHERE user_id = $1', [uid])).rows[0].n >= MAX_SAVED) throw refuse(409, 'You have saved the most names allowed. Remove one first.');
    const { rows } = await pool.query(
      `INSERT INTO saved_entrants (user_id, kind, name, ${kind}_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING
       RETURNING id, kind, name, horse_id, rider_id`, [uid, kind, n, id]);
    if (rows.length) return res.status(201).json({ data: rows[0] });
    // Picked a record already saved by its name: that row takes the link (when it has none or the same).
    const same = id && (await pool.query(
      `UPDATE saved_entrants SET ${kind}_id = $4 WHERE user_id = $1 AND kind = $2 AND lower(name) = lower($3)
          AND (${kind}_id IS NULL OR ${kind}_id = $4) RETURNING id, kind, name, horse_id, rider_id`, [uid, kind, n, id])).rows[0];
    if (!same) throw refuse(409, `${n} is already saved`);
    res.json({ data: same });
  }));

  app.patch('/me/entrants/:id', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Not found');
    const row = (await pool.query('SELECT kind FROM saved_entrants WHERE id = $1 AND user_id = $2', [req.params.id, uid])).rows[0];
    if (!row) throw refuse(404, 'Not found');
    // A new typed name drops the link; a picked record sets it (and its name).
    const { n, id } = await savedName(row.kind, req.body);
    // "Find on EQIndex" picked a record already saved under its name: keep
    // that row (with the link), drop this text-only one.
    const other = (await pool.query(
      `SELECT id, ${row.kind}_id AS link FROM saved_entrants WHERE user_id = $1 AND kind = $2 AND lower(name) = lower($3) AND id <> $4`,
      [uid, row.kind, n, req.params.id])).rows[0];
    if (other && sameSavedEntrant(other.link, id)) {
      await inTx(async (client) => {
        await client.query(`UPDATE saved_entrants SET ${row.kind}_id = $2 WHERE id = $1`, [other.id, id]);
        await client.query('DELETE FROM saved_entrants WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
      });
      return res.json({ data: { id: other.id, kind: row.kind, name: n, horse_id: row.kind === 'horse' ? id : null, rider_id: row.kind === 'rider' ? id : null, merged_from: req.params.id } });
    }
    const { rowCount } = await pool.query(
      `UPDATE saved_entrants SET name = $3, ${row.kind}_id = $5 WHERE id = $1 AND user_id = $2
         AND NOT EXISTS (SELECT 1 FROM saved_entrants o WHERE o.user_id = $2 AND o.kind = $4 AND lower(o.name) = lower($3) AND o.id <> $1)`,
      [req.params.id, uid, n, row.kind, id]);
    if (!rowCount) throw refuse(409, `${n} is already saved`);
    res.json({ data: { id: req.params.id, kind: row.kind, name: n, horse_id: row.kind === 'horse' ? id : null, rider_id: row.kind === 'rider' ? id : null } });
  }));

  app.delete('/me/entrants/:id', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Not found');
    const { rowCount } = await pool.query('DELETE FROM saved_entrants WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    if (!rowCount) throw refuse(404, 'Not found');
    res.json({ data: { ok: true } });
  }));

  // Every entry made while logged in, newest show first. The token lets the page open the order.
  app.get('/me/entries', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const { rows } = await pool.query(
      `SELECT o.ref, o.token, o.group_ref, o.event_id, e.name AS event_name, e.date_start::TEXT AS date_start, o.rider_name, o.horse_name,
              o.status, o.payment_method, o.total_cents, o.created_at,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('name', lc.name, 'class_date', lc.class_date::TEXT, 'starts_at', to_char(lc.starts_at, 'HH24:MI'),
                         'scratched', COALESCE(le.scratched, FALSE)) ORDER BY lc.class_date, lc.starts_at NULLS LAST, lc.name)
                 FROM entry_order_classes oc JOIN live_classes lc ON lc.id = oc.live_class_id
                 LEFT JOIN live_entries le ON le.entry_order_id = o.id AND le.live_class_id = lc.id
                WHERE oc.order_id = o.id), '[]') AS classes
         FROM entry_orders o JOIN events e ON e.id = o.event_id
        WHERE o.user_id = $1 ORDER BY e.date_start DESC, o.created_at DESC LIMIT 200`, [uid]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  // "My horses" (the Garage) on the account page: horses this user entered
  // or saved (linked to EQIndex), horses they are linked to (owner,
  // co-owner, agent: migration 168) or are offered by transfer, and names
  // not linked yet. Each linked horse says how the user is linked, their
  // claim status, any open transfer, and whether it has a live EQX listing;
  // the primary owner also gets the horse's other people.
  app.get('/me/horses', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    await HP.expireTransfers(pool);
    const [entries, saved] = await Promise.all([
      pool.query('SELECT horse_id, horse_name, created_at AS entered_at FROM entry_orders WHERE user_id = $1 AND status <> \'cancelled\' ORDER BY created_at DESC LIMIT 500', [uid]),
      pool.query("SELECT id, horse_id, name FROM saved_entrants WHERE user_id = $1 AND kind = 'horse'", [uid]),
    ]);
    const ids = [...new Set([...entries.rows, ...saved.rows].map((r) => r.horse_id).filter(Boolean))];
    const horses = await pool.query(
      `SELECT h.id, h.name, h.slug, h.owner_id, hp.relation, COALESCE(hp.is_primary, FALSE) AS is_primary,
              COALESCE(hp.can_manage_listing, FALSE) AS can_manage_listing,
              (SELECT c.status FROM horse_claims c WHERE c.horse_id = h.id AND c.user_id = $2) AS claim_status,
              EXISTS (SELECT 1 FROM eq365_products p WHERE p.horse_id = h.id AND p.market = 'x' AND p.status = 'live') AS listed,
              (SELECT jsonb_build_object('id', t.id, 'incoming', t.to_user = $2, 'keep_as_co_owner', t.keep_as_co_owner, 'created_at', t.created_at,
                      'expires_at', t.created_at + make_interval(days => $3), 'from_name', f.name, 'to_name', r.name, 'to_email', r.email)
                 FROM horse_transfers t JOIN users f ON f.id = t.from_user JOIN users r ON r.id = t.to_user
                WHERE t.horse_id = h.id AND t.status = 'pending' AND (t.from_user = $2 OR t.to_user = $2)) AS transfer
         FROM horses h LEFT JOIN horse_people hp ON hp.horse_id = h.id AND hp.user_id = $2
        WHERE h.owner_id = $2 OR hp.user_id IS NOT NULL
           OR h.id IN (SELECT horse_id FROM horse_transfers WHERE to_user = $2 AND status = 'pending')
           OR (h.id = ANY($1::UUID[]) AND COALESCE(h.visibility, 'public') <> 'anonymous')`, [ids, uid, HP.TRANSFER_DAYS]);
    // The primary owner sees everyone else linked to their horses.
    const mine = horses.rows.filter((h) => h.is_primary).map((h) => h.id);
    const people = mine.length ? (await pool.query(
      `SELECT hp.horse_id, hp.user_id, hp.relation, hp.can_manage_listing, u.name, u.email
         FROM horse_people hp JOIN users u ON u.id = hp.user_id
        WHERE hp.horse_id = ANY($1::UUID[]) AND NOT hp.is_primary ORDER BY hp.created_at`, [mine])).rows : [];
    const conflicts = await HP.conflictedHorses(pool, horses.rows.map((h) => h.id));
    const rows = horses.rows.map((h) => ({ ...h, conflict: conflicts.has(h.id),
      people: h.is_primary ? people.filter((p) => String(p.horse_id) === String(h.id)).map(({ horse_id: _h, ...p }) => p) : null }));
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: groupMyHorses(uid, { entries: entries.rows, saved: saved.rows, horses: rows }) });
  }));

  // Create the order(s), then send the rider to Stripe (or mark a free entry paid).
  // One order per rider/horse; a cart of several shares one payment, carried by its lead (the first).
  // Online entries need an account (Imam 2026-12-11: no guest entries), so the
  // horses and riders entered are known to EQIndex. The show office still
  // enters riders without one (office-entries below).
  app.post('/entries', asyncH(async (req, res) => {
    const userId = needUser(req, res); if (!userId) return;
    if (await throttled(pool, req.ip || 'x', 'entry-create', 20)) throw refuse(429, 'Too many tries, wait a few minutes');
    let entries;
    try { entries = cleanCart(req.body); } catch (e) { throw refuse(400, e.message); }
    entries = await linked(pool, entries);
    // A picked record's own name may now match another line of the cart.
    try { assertNoRepeats(entries); } catch (e) { throw refuse(400, e.message); }
    const v0 = entries[0];
    const { settings, extras, pay } = await showSetup(pool, v0.event_id);
    const late = assertWindowOpen(settings) === 'late';
    const howFor = (v) => ({ extras, chosen: v.extra_ids, hc: v.hc_class_ids, late, settings });
    // Priced here for the early checks, again under the class locks below.
    const totals = [];
    for (const v of entries) {
      const classes = await classesWithPlaces(pool, 'id = ANY($1::UUID[])', v.class_ids);
      totals.push(priceEntry(v.event_id, v.class_ids, classes, howFor(v)).total);
      await assertNotEntered(pool, v);
    }
    const total = totals.reduce((n, t) => n + t, 0);
    const bank = total > 0 && v0.pay === 'bank';
    if (bank && !pay.bank) throw refuse(400, 'This show does not take bank transfers');
    if (total > 0 && !bank && !pay.card) throw refuse(400, 'Card payment is not available for this show, use a bank transfer or contact the organiser');
    if (total > 0 && !bank && total < STRIPE_MIN_CENTS) throw refuse(400, 'This entry is too small to pay online, contact the organiser');
    // Before saving anything: no Stripe key means no card entries.
    if (total > 0 && !bank) stripe();
    const account = total > 0 && !bank ? (await cardRoute(pool, v0.event_id)).account : null;
    const cardFee = total > 0 && !bank ? cardFeeCents(total, settings) : 0;
    const token = newToken();
    const refs = entries.map(newRef);
    const groupRef = entries.length > 1 ? refs[0] : null;
    const orderIds = await inTx(async (client) => {
      const ids = [];
      for (const [i, v] of entries.entries()) {
        // Lock the classes so two riders cannot take the last place together.
        const locked = await classesWithPlaces(client, 'id = ANY($1::UUID[])', v.class_ids, { lock: true });
        const priced = priceEntry(v.event_id, v.class_ids, locked, howFor(v));
        if (priced.total !== totals[i]) throw refuse(409, 'The entry changed while you were sending it. Check it and try again.');
        const id = (await client.query(
          `INSERT INTO entry_orders (ref, token, event_id, rider_name, horse_name, email, phone, total_cents, office_fee_cents, payment_method, card_fee_cents, stripe_account, user_id, group_ref, horse_id, rider_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [refs[i], token, v.event_id, v.rider_name, v.horse_name, v.email, v.phone, priced.total, priced.office_fee_cents, bank ? 'bank' : null,
            i === 0 ? cardFee : 0, account, userId, groupRef, v.horse_id, v.rider_id])).rows[0].id;
        await insertClassLines(client, id, priced.classes);
        for (const x of priced.extras) {
          await client.query('INSERT INTO entry_order_extras (order_id, extra_id, name, price_cents) VALUES ($1,$2,$3,$4)', [id, x.id, x.name, x.price_cents]);
        }
        ids.push(id);
      }
      await saveEntrants(client, userId, entries);
      return ids;
    });
    await audit(req, 'entry.create', 'entry_order', orderIds[0], { ref: refs[0], riders: entries.length, total_cents: total, late, pay: bank ? 'bank' : 'card', card_fee_cents: cardFee, account: true });
    const back = `${entryBase(req)}/enter/order/${refs[0]}?t=${token}`;
    if (total === 0) {
      await markEntryPaid(req, refs[0], null);
      return res.status(201).json({ data: { ref: refs[0], token, url: back } });
    }
    // Bank transfer: the order page shows where to pay. Card: on to Stripe.
    if (bank) return res.status(201).json({ data: { ref: refs[0], token, url: back } });
    const lead = await orderByRef(pool, refs[0]);
    res.status(201).json({ data: { ref: refs[0], token, url: await checkoutUrl(lead, req) } });
  }));

  app.get('/entries/orders/:ref', asyncH(async (req, res) => {
    const o = await viewable(req);
    if (!o) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    const ev = (await pool.query(
      `SELECT e.name, ${prebookOpenSql('e')} AS prebook_open, g.name AS organizer_name FROM events e LEFT JOIN organizers g ON g.id = e.organizer_id WHERE e.id = $1`, [o.event_id])).rows[0];
    const { settings, pay } = await showSetup(pool, o.event_id, { all: true });
    res.set('Cache-Control', 'private, no-store');
    const ticket = o.status === 'paid' ? await T.loadTicket(pool, o) : null;
    const cart = await cartOf(pool, o);
    const media = { prebook_open: ev?.prebook_open === true, bookings: await mediaBookings(pool, o.event_id, o.email, cart) };
    res.json({ data: { ...publicOrder(o, ev?.name, settings, ev?.organizer_name, pay, cart), ticket, media } });
  }));

  app.post('/entries/orders/:ref/pay', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-create', 20)) throw refuse(429, 'Too many tries, wait a few minutes');
    const first = await viewable(req);
    if (!first) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    // A cart is paid once, through its lead order.
    const o = await leadOf(pool, first);
    const cart = (await cartOf(pool, o)).filter((x) => x.status === 'pending');
    if (o.status !== 'pending') throw refuse(409, 'This entry is already paid');
    // A late payment: the show may have closed or the places gone since.
    // An entry priced before closing cannot be paid after it without the late fee.
    if (assertWindowOpen((await showSetup(pool, o.event_id)).settings) === 'late' && !cart.some((x) => x.classes.some((c) => c.late))) {
      throw refuse(409, 'Entries closed before this entry was paid. Make a new entry (the late entry fee applies).');
    }
    const classIds = [...new Set(cart.flatMap((x) => x.classes.map((c) => c.id)))];
    const now = await classesWithPlaces(pool, 'id = ANY($1::UUID[])', classIds, { exclude: cart.map((x) => x.id) });
    const full = now.find((c) => c.status !== 'scheduled' || (c.places_left !== null && c.places_left < cart.filter((x) => x.classes.some((l) => l.id === c.id)).length));
    if (full) throw refuse(409, `${full.name} is ${full.status === 'scheduled' ? 'full' : 'closed'} now. Make a new entry for the other classes.`);
    // A bank order can still switch to card: it takes the card fee and the show's card account.
    if (o.payment_method === 'bank') {
      const { settings, pay } = await showSetup(pool, o.event_id);
      if (!pay.card) throw refuse(409, 'Card payment is not available for this show');
      const total = sumTotal(cart);
      if (total < STRIPE_MIN_CENTS) throw refuse(400, 'This entry is too small to pay online, contact the organiser');
      const account = (await cardRoute(pool, o.event_id)).account;
      o.card_fee_cents = cardFeeCents(total, settings);
      o.stripe_account = account;
      o.payment_method = null;
      // The lead carries the card fee; every order of the cart restarts its place hold.
      await pool.query(
        `UPDATE entry_orders SET payment_method = NULL, stripe_account = $2, created_at = NOW(), card_fee_cents = CASE WHEN id = $1 THEN $3 ELSE 0 END
          WHERE id = $1 OR (group_ref = $4 AND status = 'pending')`, [o.id, account, o.card_fee_cents, o.group_ref || o.ref]);
    }
    res.json({ data: { url: await checkoutUrl(o, req) } });
  }));

  // Fallback when the webhook is slow or missing: ask Stripe directly.
  app.post('/entries/orders/:ref/check', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-check', 30)) throw refuse(429, 'Too many tries, wait a few minutes');
    const first = await viewable(req);
    if (!first) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    const o = await leadOf(pool, first);
    if (o.status === 'pending' && o.stripe_session_id) {
      const session = await stripe().checkout.sessions.retrieve(o.stripe_session_id, {}, onAccount(o.stripe_account));
      await markEntryPaid(req, o.ref, session);
    }
    const now = await orderByRef(pool, first.ref);
    res.json({ data: { status: now.status } });
  }));

  // Rider, bank transfer: "I've paid". Only a signal for the office, which
  // still checks its account and marks the entry paid. Emails the office once.
  app.post('/entries/orders/:ref/rider-paid', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-change', 30)) throw refuse(429, 'Too many tries, wait a few minutes');
    const first = await viewable(req);
    if (!first) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    const o = await leadOf(pool, first);
    if (o.status !== 'pending' || o.payment_method !== 'bank') throw refuse(409, 'Only an entry waiting for a bank transfer can be marked as sent');
    const { rows } = await pool.query(
      `UPDATE entry_orders SET rider_paid_at = NOW()
        WHERE (id = $1 OR (group_ref = $2 AND status = 'pending')) AND rider_paid_at IS NULL RETURNING id`, [o.id, o.group_ref || o.ref]);
    if (rows.length) {
      await audit(req, 'entry.rider_paid', 'entry_order', o.id, { ref: o.ref });
      const ev = (await pool.query('SELECT name FROM events WHERE id = $1', [o.event_id])).rows[0];
      const { settings } = await showSetup(pool, o.event_id);
      const cart = (await cartOf(pool, o)).filter((x) => x.status === 'pending');
      await sendRiderPaid(o, ev?.name || 'your show', sumTotal(cart), settings?.contact_email);
    }
    res.json({ data: { ok: true } });
  }));

  // Rider, from the order page link: withdraw from one class before it starts.
  app.post('/entries/orders/:ref/withdraw', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-change', 30)) throw refuse(429, 'Too many tries, wait a few minutes');
    const o = await viewable(req);
    if (!o) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    if (o.status !== 'paid') throw refuse(409, 'Only a paid entry can be withdrawn. An unpaid one just expires.');
    const classId = String(req.body?.class_id || '');
    const due = await scratchLine(o, classId, true, { byRider: true });
    await audit(req, 'entry.withdraw.rider', 'entry_order', o.id, { ref: o.ref, class_id: classId, refund_due_cents: due });
    res.json({ data: { ok: true, refund_due_cents: due } });
  }));

  // Rider: change horse for every class not started yet. Free changes only:
  // when the show charges a change fee, the office makes the change.
  app.post('/entries/orders/:ref/horse', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x', 'entry-change', 30)) throw refuse(429, 'Too many tries, wait a few minutes');
    const o = await viewable(req);
    if (!o) throw refuse(404, 'Entry not found. Use the link from your confirmation.');
    if (o.status !== 'paid') throw refuse(409, 'Pay the entry first, or make a new one with the other horse');
    let pick;
    try {
      const id = optionalRecordId(req.body?.horse_id, 'horse');
      pick = { horse_id: id, horse_name: id ? '' : cleanHorseName(req.body?.horse_name) }; // a picked record brings its own name
    } catch (e) { throw refuse(400, e.message); }
    const [{ horse_name: horse, horse_id: horseId }] = await linked(pool, [pick]);
    const { settings } = await showSetup(pool, o.event_id);
    if (settings?.change_fee_cents) throw refuse(409, `This show charges NZ$${(settings.change_fee_cents / 100).toFixed(2)} for a change. Ask the show office.`);
    const moved = await inTx(async (client) => {
      const { rows } = await client.query(
        `SELECT le.id, le.live_class_id, lc.name FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id
          WHERE le.entry_order_id = $1 AND lc.status = 'scheduled' AND NOT EXISTS (SELECT 1 FROM live_scores ls WHERE ls.entry_id = le.id)
          FOR UPDATE OF le`, [o.id]);
      if (!rows.length) throw refuse(409, 'Every class of this entry has started. Talk to the show office.');
      for (const r of rows) {
        const clash = (await client.query('SELECT rider_name, horse_name FROM live_entries WHERE live_class_id = $1 AND id <> $2', [r.live_class_id, r.id])).rows
          .some((x) => pairKey(x.rider_name, x.horse_name) === pairKey(o.rider_name, horse));
        if (clash) throw refuse(409, `${o.rider_name} on ${horse} is already entered in ${r.name}`);
        await client.query('UPDATE live_entries SET horse_name = $2, horse_id = $3 WHERE id = $1', [r.id, horse, horseId]);
        await client.query('UPDATE live_classes SET updated_at = NOW() WHERE id = $1', [r.live_class_id]);
      }
      await client.query('UPDATE entry_orders SET horse_name = $2, horse_id = $3 WHERE id = $1', [o.id, horse, horseId]);
      return rows.length;
    });
    await audit(req, 'entry.horse.rider', 'entry_order', o.id, { ref: o.ref, from: o.horse_name, to: horse, horse_id: horseId, classes: moved });
    res.json({ data: { ok: true, classes: moved } });
  }));

  // Console: the show's entry window, info and extras (admin or its organiser).
  both(app, 'get', '/events/:id/setup', 'event', asyncH(async (req, res) => {
    res.json({ data: await showSetup(pool, req.params.id, { all: true }) });
  }), 'view');

  both(app, 'put', '/events/:id/setup', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Show not found');
    const v = cleanSettings(req.body);
    const ev = await pool.query('SELECT 1 FROM events WHERE id = $1', [req.params.id]);
    if (!ev.rows.length) throw refuse(404, 'Show not found');
    const cols = Object.keys(v);
    await pool.query(
      `INSERT INTO entry_settings (event_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')})
       ON CONFLICT (event_id) DO UPDATE SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW()`,
      [req.params.id, ...cols.map((c) => v[c])]);
    await audit(req, 'entry.settings', 'event', req.params.id, v);
    res.json({ data: { ok: true } });
  }));

  both(app, 'post', '/events/:id/extras', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Show not found');
    const v = cleanExtra(req.body);
    const { rows } = await pool.query(
      `INSERT INTO entry_extras (event_id, name, note, price_cents, required, sort)
       SELECT $1,$2,$3,$4,$5, COALESCE(MAX(sort), 0) + 1 FROM entry_extras WHERE event_id = $1 RETURNING id`,
      [req.params.id, v.name, v.note, v.price_cents, v.required]);
    await audit(req, 'entry.extra.create', 'event', req.params.id, { extra_id: rows[0].id, ...v });
    res.status(201).json({ data: { id: rows[0].id } });
  }));

  // Removing keeps the row (paid entries point at it) but stops offering it.
  both(app, 'delete', '/events/:id/extras/:extraId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id) || !UUID_RE.test(req.params.extraId)) throw refuse(404, 'Extra not found');
    const { rowCount } = await pool.query('UPDATE entry_extras SET active = FALSE WHERE id = $1 AND event_id = $2 AND active', [req.params.extraId, req.params.id]);
    if (!rowCount) throw refuse(404, 'Extra not found');
    await audit(req, 'entry.extra.remove', 'event', req.params.id, { extra_id: req.params.extraId });
    res.json({ data: { ok: true } });
  }));

  // Console: entries of a show, newest first. Each class says whether the
  // rider is on its start list (paid), scratched, or has a score already.
  both(app, 'get', '/events/:id/entries', 'event', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT o.ref, o.status, o.source, o.payment_method, o.note, o.rider_name, o.horse_name, o.email, o.phone, o.total_cents, o.office_fee_cents,
              o.paid_at, o.created_at, o.refunded_cents, o.confirmed_at, o.times_sent_at, o.rider_paid_at,
              (o.status = 'pending' AND o.created_at < NOW() - make_interval(mins => CASE WHEN o.payment_method = 'bank'
                 THEN COALESCE((SELECT bank_hold_days FROM entry_settings es WHERE es.event_id = o.event_id), 3) * 1440 ELSE $2 END)) AS hold_expired,
              o.card_fee_cents,
              COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'id', lc.id, 'name', lc.name, 'class_no', lc.class_no, 'class_date', lc.class_date, 'fee_cents', oc.fee_cents,
                  'hc', oc.hc, 'late', oc.late, 'refund_due_cents', oc.refund_due_cents,
                  'start_order', le.start_order, 'scratched', le.scratched,
                  'scored', EXISTS (SELECT 1 FROM live_scores ls WHERE ls.entry_id = le.id)) ORDER BY lc.class_date, lc.class_no NULLS LAST, lc.name)
                 FROM entry_order_classes oc JOIN live_classes lc ON lc.id = oc.live_class_id
                 LEFT JOIN live_entries le ON le.entry_order_id = o.id AND le.live_class_id = lc.id
                WHERE oc.order_id = o.id), '[]') AS classes,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('name', x.name, 'price_cents', x.price_cents) ORDER BY x.name)
                 FROM entry_order_extras x WHERE x.order_id = o.id), '[]') AS extras
         FROM entry_orders o
        WHERE o.event_id = $1 ORDER BY o.created_at DESC LIMIT 1000`, [req.params.id, HOLD_MINUTES]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }), 'entries');

  // Show office: an entry taken by hand (late, on the day, phone). Goes on
  // the start lists at once when paid (cash, bank, free), else waits unpaid.
  both(app, 'post', '/events/:id/office-entries', 'event', asyncH(async (req, res) => {
    // A rider or horse picked from the lookup keeps its EQIndex link, as online.
    const [v] = await linked(pool, [cleanEntry({ ...req.body, event_id: req.params.id }, { office: true })]);
    const method = cleanPayment(req.body?.payment);
    const note = String(req.body?.note || '').trim().slice(0, 300) || null;
    const { settings, extras } = await showSetup(pool, v.event_id);
    const ref = newRef(), token = newToken();
    const orderId = await inTx(async (client) => {
      const locked = await classesWithPlaces(client, 'id = ANY($1::UUID[])', v.class_ids, { lock: true });
      const priced = priceEntry(v.event_id, v.class_ids, locked, { extras, chosen: v.extra_ids, hc: v.hc_class_ids, settings, office: true });
      await assertNotEntered(client, v);
      const id = (await client.query(
        `INSERT INTO entry_orders (ref, token, event_id, rider_name, horse_name, email, phone, total_cents, source, note, office_fee_cents, horse_id, rider_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'office',$9,$10,$11,$12) RETURNING id`,
        [ref, token, v.event_id, v.rider_name, v.horse_name, v.email, v.phone, priced.total, note, priced.office_fee_cents, v.horse_id, v.rider_id])).rows[0].id;
      await insertClassLines(client, id, priced.classes);
      for (const x of priced.extras) {
        await client.query('INSERT INTO entry_order_extras (order_id, extra_id, name, price_cents) VALUES ($1,$2,$3,$4)', [id, x.id, x.name, x.price_cents]);
      }
      return id;
    });
    await audit(req, 'entry.office', 'entry_order', orderId, { ref, classes: v.class_ids.length, payment: method });
    if (method !== 'unpaid') await markEntryPaid(req, ref, null, method);
    res.status(201).json({ data: { ref } });
  }), 'entries');

  // Unpaid entry paid at the office (cash or bank transfer), or waived.
  both(app, 'post', '/events/:id/orders/:ref/paid', 'event', asyncH(async (req, res) => {
    const method = cleanPayment(req.body?.method);
    if (method === 'unpaid') throw refuse(400, 'Pick how it was paid');
    const o = await showOrder(pool, req);
    if (o.status !== 'pending') throw refuse(409, o.status === 'paid' ? 'This entry is already paid' : 'This entry is cancelled');
    await expireSession(o);
    await markEntryPaid(req, o.ref, null, method);
    res.json({ data: { ok: true } });
  }), 'entries');

  // Cancel an unpaid entry (frees its held places). Paid entries are scratched instead.
  both(app, 'post', '/events/:id/orders/:ref/cancel', 'event', asyncH(async (req, res) => {
    const o = await showOrder(pool, req);
    if (o.status !== 'pending') throw refuse(409, 'Only an unpaid entry can be cancelled. Scratch a paid one from its classes.');
    // A cart pays once: its session is closed so the rider pays the rest again, and cancelling the lead cancels the cart.
    await expireSession(await leadOf(pool, o));
    await pool.query(`UPDATE entry_orders SET status = 'cancelled' WHERE status = 'pending' AND (id = $1 OR ($2::TEXT = $3 AND group_ref = $3))`, [o.id, o.ref, o.group_ref]);
    await audit(req, 'entry.cancel', 'entry_order', o.id, { ref: o.ref });
    res.json({ data: { ok: true } });
  }), 'entries');

  // Send money back: by Stripe for a card payment, else recorded as paid back
  // by hand (cash, bank). Default amount = the credit scratches made due.
  both(app, 'post', '/events/:id/orders/:ref/refund', 'event', asyncH(async (req, res) => {
    const o = await showOrder(pool, req);
    if (o.status !== 'paid') throw refuse(409, 'Only a paid entry can be refunded');
    let v;
    try { v = cleanRefund(req.body, o); } catch (e) { throw refuse(400, e.message); }
    const card = o.payment_method === 'stripe' && o.stripe_payment_intent;
    const actor = `${req.authUser.name} <${req.authUser.id}>`.slice(0, 200);
    // Reserve the amount first so two clicks cannot refund twice.
    const reserved = await pool.query(
      'UPDATE entry_orders SET refunded_cents = refunded_cents + $2 WHERE id = $1 AND refunded_cents + $2 <= total_cents RETURNING refunded_cents',
      [o.id, v.amount]);
    if (!reserved.rowCount) throw refuse(409, 'That is more than is left of what the rider paid');
    let refundId = null;
    if (card) {
      try {
        const r = await stripe().refunds.create(
          { payment_intent: o.stripe_payment_intent, amount: v.amount, metadata: { entry_order_ref: o.ref } },
          { idempotencyKey: `entry-refund-${o.id}-${reserved.rows[0].refunded_cents}`, ...onAccount(o.stripe_account) });
        refundId = r.id;
      } catch (e) {
        await pool.query('UPDATE entry_orders SET refunded_cents = refunded_cents - $2 WHERE id = $1', [o.id, v.amount]);
        throw refuse(502, `Stripe did not take the refund: ${e.message || 'unknown error'}`);
      }
    }
    await pool.query('INSERT INTO entry_refunds (order_id, amount_cents, method, stripe_refund_id, note, actor) VALUES ($1,$2,$3,$4,$5,$6)',
      [o.id, v.amount, card ? 'stripe' : 'manual', refundId, v.note, actor]);
    await audit(req, 'entry.refund', 'entry_order', o.id, { ref: o.ref, amount_cents: v.amount, method: card ? 'stripe' : 'manual', stripe_refund_id: refundId });
    res.json({ data: { ok: true, method: card ? 'stripe' : 'manual', refunded_cents: reserved.rows[0].refunded_cents } });
  }), 'entries');

  // Email every rider their start times (estimated, from the start lists now).
  both(app, 'post', '/events/:id/email-times', 'event', asyncH(async (req, res) => {
    if (await throttled(pool, `times:${req.params.id}`, 'entry-times', 5)) throw refuse(429, 'Start times were sent a few times already, wait a few minutes');
    const ev = (await pool.query('SELECT name FROM events WHERE id = $1', [req.params.id])).rows[0];
    const out = await sendStartTimes(req.params.id, ev?.name || 'your show');
    await audit(req, 'entry.times.email', 'event', req.params.id, out);
    res.json({ data: out });
  }), 'entries');

  // Scratch (or un-scratch) a paid rider from one class of the entry.
  both(app, 'post', '/events/:id/orders/:ref/scratch', 'event', asyncH(async (req, res) => {
    const classId = String(req.body?.class_id || '');
    const scratched = req.body?.scratched !== false;
    const o = await showOrder(pool, req);
    // The credit due under the show's refund policy (money moves with Refund).
    const due = await scratchLine(o, classId, scratched);
    await audit(req, scratched ? 'entry.scratch' : 'entry.unscratch', 'entry_order', o.id, { ref: o.ref, class_id: classId, refund_due_cents: due });
    res.json({ data: { ok: true, refund_due_cents: due } });
  }), 'entries');

  // Move an entry from one class to another of the same show (rider asked
  // to change). Keeps the fee paid; the start list place goes to the end.
  both(app, 'post', '/events/:id/orders/:ref/move', 'event', asyncH(async (req, res) => {
    const from = String(req.body?.from_class_id || ''), to = String(req.body?.to_class_id || '');
    if (!UUID_RE.test(from) || !UUID_RE.test(to) || from === to) throw refuse(400, 'Pick the class to move to');
    const o = await showOrder(pool, req);
    if (o.status === 'cancelled') throw refuse(409, 'This entry is cancelled');
    await inTx(async (client) => {
      const [target] = await classesWithPlaces(client, 'id = $1', to, { lock: true });
      if (!target || target.event_id !== o.event_id) throw refuse(400, 'That class is not part of this show');
      if (target.status === 'official') throw refuse(409, `${target.name} is signed off`);
      if (o.classes.some((c) => c.id === to)) throw refuse(409, `This entry is already in ${target.name}`);
      // HC carries over only where the new class takes HC entries.
      const moved = await client.query(
        'UPDATE entry_order_classes SET live_class_id = $3, hc = hc AND $4 WHERE order_id = $1 AND live_class_id = $2 RETURNING hc',
        [o.id, from, to, !!target.hc_allowed]);
      if (!moved.rowCount) throw refuse(400, 'This entry is not in that class');
      const le = (await client.query('SELECT id FROM live_entries WHERE entry_order_id = $1 AND live_class_id = $2', [o.id, from])).rows[0];
      if (le) {
        const scored = await client.query('SELECT 1 FROM live_scores WHERE entry_id = $1 LIMIT 1', [le.id]);
        if (scored.rows.length) throw refuse(409, 'This rider already has a score in that class, scratch instead');
        await client.query('DELETE FROM live_entries WHERE id = $1', [le.id]);
        await client.query(
          `INSERT INTO live_entries (live_class_id, start_order, rider_name, horse_name, entry_order_id, hc, horse_id, rider_id)
           SELECT $1, COALESCE(MAX(start_order), 0) + 1, $2, $3, $4, $5, $6, $7 FROM live_entries WHERE live_class_id = $1`,
          [to, o.rider_name, o.horse_name, o.id, moved.rows[0].hc, o.horse_id || null, o.rider_id || null]);
        await client.query('UPDATE live_classes SET updated_at = NOW() WHERE id = ANY($1::UUID[])', [[from, to]]);
      }
    });
    await audit(req, 'entry.move', 'entry_order', o.id, { ref: o.ref, from, to });
    res.json({ data: { ok: true } });
  }), 'entries');

  // Show day: staff scan the ticket QR (the order ref) and check the rider
  // in, then hand over each paid extra once. Only people who manage entries
  // of that show see it; any other ref answers the same 404 as a missing one.
  async function staffTicket(req) {
    const o = await orderByRef(pool, String(req.params.ref || '').toUpperCase());
    if (!o || !(await canShow(req, o.event_id, 'entries'))) throw refuse(404, 'No entry with that number in your shows');
    return o;
  }
  async function ticketView(o) {
    const ev = (await pool.query('SELECT name FROM events WHERE id = $1', [o.event_id])).rows[0];
    return {
      ref: o.ref, status: o.status, event_id: o.event_id, event_name: ev?.name || null, rider_name: o.rider_name, horse_name: o.horse_name,
      total_cents: o.total_cents, method: o.payment_method || null, ...(await T.loadTicket(pool, o)),
    };
  }
  both(app, 'get', '/checkin/:ref', null, asyncH(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: await ticketView(await staffTicket(req)) });
  }));
  both(app, 'post', '/checkin/:ref', null, asyncH(async (req, res) => {
    const o = await staffTicket(req);
    if (o.status !== 'paid') throw refuse(409, o.status === 'pending' ? 'This entry is not paid yet' : 'This entry is cancelled');
    const item = T.cleanItem(req.body?.item, o.extras);
    const done = await pool.query(
      'INSERT INTO entry_checkins (order_id, item, checked_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING item', [o.id, item, req.authUser.id]);
    if (!done.rowCount) {
      const was = (await pool.query('SELECT checked_at FROM entry_checkins WHERE order_id = $1 AND item = $2', [o.id, item])).rows[0];
      const name = item === T.ARRIVAL ? 'This rider' : o.extras.find((x) => x.id === item)?.name || 'This item';
      throw refuse(409, T.usedMessage(name, was?.checked_at || new Date()));
    }
    await audit(req, 'entry.checkin', 'entry_order', o.id, { ref: o.ref, item });
    res.json({ data: await ticketView(o) });
  }));
  // Undo a check-in tapped by mistake.
  both(app, 'delete', '/checkin/:ref/:item', null, asyncH(async (req, res) => {
    const o = await staffTicket(req);
    const item = T.cleanItem(req.params.item, o.extras);
    const gone = await pool.query('DELETE FROM entry_checkins WHERE order_id = $1 AND item = $2', [o.id, item]);
    if (gone.rowCount) await audit(req, 'entry.checkin.undo', 'entry_order', o.id, { ref: o.ref, item });
    res.json({ data: await ticketView(o) });
  }));
}

module.exports = mountEntryRoutes;
module.exports.markEntryPaid = markEntryPaid;
module.exports.showNotices = showNotices;
module.exports.canPreview = canPreview;
