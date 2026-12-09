// EQ365 marketplace (Charles 2026-12-09, migration 154). Rules and pricing:
// lib/eq365.js. Public: catalogue, product page, card checkout for gear and
// supplements, enquiries for EQX horses (never paid here). Admin: products,
// photos, categories, orders, enquiries.
// Paid by: the Stripe webhook (routes/media.js calls markEq365Paid).
const multer = require('multer');
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole, needUser } = require('../lib/auth');
const { throttled } = require('../lib/ratelimit');
const { sendMail, emailConfigured } = require('../lib/mailer');
const { adminEmails } = require('../lib/orderNotify');
const { pickEntryBase } = require('../lib/entries');
const { EQ365_URL, WEB_ORIGINS, APP_URL } = require('../config');
const mediaStore = require('../lib/mediaStore');
const E = require('../lib/eq365');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_MAX_BYTES = 12 * 1024 * 1024;
const IMAGE_MAX_PX = 1600;
const PAGE_MAX = 48;
// The home carousel shows at most five slides (banners first).
const BANNERS_MAX = 5;
// Banner photos are wider than product photos.
const BANNER_MAX_PX = 2400;
const SORTS = {
  new: 'p.featured DESC, p.created_at DESC',
  'price-asc': 'p.price_cents ASC NULLS LAST, p.created_at DESC',
  'price-desc': 'p.price_cents DESC NULLS LAST, p.created_at DESC',
};

const refuse = (status, message) => Object.assign(new Error(message), { status });

const stripe = () => {
  if (!process.env.STRIPE_SECRET_KEY) throw refuse(503, 'Card payments are not available yet, try again later');
  return require('stripe')(process.env.STRIPE_SECRET_KEY);
};

// Shop images live in the public bucket (previews/eq365/...), the URL is
// built at read time so a CDN change needs no data change.
function imageUrl(key) {
  try { return mediaStore.publicUrlOrPassthrough(key); } catch { return null; }
}

// What a shopper sees. Seller email stays private: enquiries go through us.
function shopProduct(p) {
  return {
    id: p.id, slug: p.slug, market: p.market, title: p.title, summary: p.summary, description: p.description,
    brand: p.brand, condition: p.condition, sale_mode: p.sale_mode, price_cents: p.price_cents,
    shipping_cents: p.shipping_cents, in_stock: p.stock === null || p.stock > 0, stock: p.stock,
    listing_type: p.listing_type, video_url: p.video_url || null, details: p.details || {}, seller_name: p.seller_name, seller_slug: p.seller_slug || null, region: p.region,
    images: (p.images || []).map(imageUrl).filter(Boolean), featured: p.featured, status: p.status,
    category: p.category_slug ? { slug: p.category_slug, name: p.category_name } : null,
    horse: p.horse_id ? { id: p.horse_id, name: p.horse_name } : null,
    created_at: p.created_at,
  };
}

// What the home carousel needs of a banner.
function shopBanner(b) {
  return {
    id: b.id, title: b.title, body: b.body, button_label: b.button_label, link_url: b.link_url,
    image: b.image_key ? imageUrl(b.image_key) : null, sponsor_name: b.sponsor_name,
  };
}

// A seller's page address comes from their name (sellers have no table of
// their own; the catalogue is admin-run). Same rule in the filter and output.
const SELLER_SLUG_SQL = `TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(p.seller_name), '[^a-z0-9]+', '-', 'g'))`;
const PRODUCT_SQL = `SELECT p.*, c.slug AS category_slug, c.name AS category_name, h.name AS horse_name, ${SELLER_SLUG_SQL} AS seller_slug
  FROM eq365_products p LEFT JOIN eq365_categories c ON c.id = p.category_id LEFT JOIN horses h ON h.id = p.horse_id`;

function siteBase(req) {
  const raw = (req && (req.headers.origin || req.headers.referer)) || '';
  return pickEntryBase(raw, { eventsUrl: EQ365_URL, webOrigins: WEB_ORIGINS, appUrl: APP_URL });
}
const orderLink = (base, o) => `${base}/eq365/orders/${o.ref}?t=${o.token}`;

function orderView(o) {
  return {
    ref: o.ref, status: o.status, buyer_name: o.buyer_name, buyer_email: o.buyer_email, buyer_phone: o.buyer_phone,
    address: o.address, lines: o.lines, subtotal_cents: o.subtotal_cents, shipping_cents: o.shipping_cents,
    total_cents: o.total_cents, tracking: o.tracking, paid_at: o.paid_at, shipped_at: o.shipped_at, created_at: o.created_at,
  };
}

// Best effort: an order or enquiry never fails because email is down.
async function mail(to, subject, lines) {
  if (!to || (Array.isArray(to) && !to.length) || !emailConfigured()) return;
  const text = lines.join('\n\n');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#222">${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
  await sendMail({ to, subject, text, html }).catch((e) => console.error('[eq365.mail]', e.message));
}

const orderSummary = (o) => o.lines.map((l) => `${l.qty} x ${l.title} (${E.nzd(l.unit_cents)})`).join('\n');

// checkout.session.completed for an EQ365 order. Idempotent: only a pending
// order whose amount matches moves to paid, and stock drops once.
async function markEq365Paid(req, session) {
  const ref = String(session.metadata?.eq365_order_ref || '').toUpperCase();
  if (!E.REF_RE.test(ref) || session.payment_status !== 'paid') return false;
  const client = await pool.connect();
  let o;
  try {
    await client.query('BEGIN');
    o = (await client.query('SELECT * FROM eq365_orders WHERE ref = $1 FOR UPDATE', [ref])).rows[0];
    const reject = async (reason) => { await client.query('ROLLBACK'); audit(req, 'stripe.webhook.rejected', 'eq365_order', o?.id || null, { ref, reason, session: session.id }); return false; };
    if (!o || o.status !== 'pending') { await client.query('ROLLBACK'); return false; }
    if (session.amount_total !== o.total_cents) return reject('amount_mismatch');
    if (o.stripe_session_id && session.id !== o.stripe_session_id) return reject('session_mismatch');
    await client.query(
      `UPDATE eq365_orders SET status = 'paid', paid_at = NOW(), updated_at = NOW(), stripe_session_id = $2, stripe_payment_intent = $3 WHERE id = $1`,
      [o.id, session.id, session.payment_intent || null]);
    // Stock never goes below zero: an oversold item shows up in admin as 0.
    for (const l of o.lines) {
      await client.query(
        `UPDATE eq365_products SET stock = GREATEST(0, stock - $2), updated_at = NOW(),
           status = CASE WHEN stock IS NOT NULL AND stock - $2 <= 0 THEN 'sold' ELSE status END
         WHERE id = $1 AND stock IS NOT NULL`, [l.product_id, l.qty]);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  audit(req, 'eq365.order.paid', 'eq365_order', o.id, { ref, total_cents: o.total_cents, session: session.id });
  const base = siteBase(null);
  await mail(o.buyer_email, `EQ365 order ${ref} is paid`, [
    `Hi ${o.buyer_name},`, `Thanks for your order. We have your payment of ${E.nzd(o.total_cents)}.`, orderSummary(o),
    `We will email you when it ships. Your order: ${orderLink(base, o)}`]);
  await mail(await adminEmails(), `EQ365 order ${ref} paid (${E.nzd(o.total_cents)})`, [
    `${o.buyer_name} (${o.buyer_email}) paid ${E.nzd(o.total_cents)}.`, orderSummary(o), `Ship it from Admin > EQ365 > Orders.`]);
  return true;
}

// Until migration 155 is applied the shop keeps working, just without reviews.
function noTableYet(e) {
  if (e.code === '42P01') return { rows: [] };
  throw e;
}

// What the buyer already reviewed on an order: { product_id: status }.
async function orderReviews(orderId) {
  const { rows } = await pool.query('SELECT product_id, status FROM eq365_reviews WHERE order_id = $1', [orderId]).catch(noTableYet);
  return Object.fromEntries(rows.map((r) => [r.product_id, r.status]));
}

module.exports = function mountEq365Routes(app) {
  // ---- Public catalogue ----
  // Home banners (migration 156): live ones inside their date window. Empty
  // until the migration runs, so the carousel falls back to listings.
  app.get('/api/eq365/banners', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT * FROM eq365_banners
       WHERE active AND image_key IS NOT NULL AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())
       ORDER BY sort_order, created_at DESC LIMIT ${BANNERS_MAX}`).catch(noTableYet);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ data: rows.map(shopBanner) });
  }));

  app.get('/api/eq365/categories', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT c.id, c.market, c.slug, c.name,
         (SELECT COUNT(*)::INT FROM eq365_products p WHERE p.category_id = c.id AND p.status = 'live') AS live
       FROM eq365_categories c WHERE c.active ORDER BY c.market, c.sort, c.name`);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ data: rows });
  }));

  // ?market= &category= &q= &condition= &type= &sort=new|price-asc|price-desc &featured=1 &limit= &offset=
  app.get('/api/eq365/products', asyncH(async (req, res) => {
    const q = req.query;
    const where = [`p.status IN ('live', 'sold')`];
    const params = [];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    if (E.MARKETS.includes(q.market)) add('p.market = ?', q.market);
    if (q.category) add('c.slug = ?', String(q.category).slice(0, 60));
    if (['new', 'used'].includes(q.condition)) add('p.condition = ?', q.condition);
    if (E.LISTING_TYPES.includes(q.type)) add('p.listing_type = ?', q.type);
    if (q.featured === '1') where.push('p.featured');
    if (q.seller) add(`${SELLER_SLUG_SQL} = ?`, String(q.seller).toLowerCase().slice(0, 100));
    if (q.q) add(`(p.title ILIKE ? OR p.brand ILIKE $${params.length + 1} OR p.summary ILIKE $${params.length + 1})`, `%${String(q.q).trim().slice(0, 80).replace(/[%_\\]/g, '\\$&')}%`);
    const limit = Math.min(PAGE_MAX, Math.max(1, Number(q.limit) || 24));
    const offset = Math.max(0, Number(q.offset) || 0);
    const sql = `${PRODUCT_SQL} WHERE ${where.join(' AND ')}`;
    const [rows, total] = await Promise.all([
      pool.query(`${sql} ORDER BY (p.status = 'sold'), ${SORTS[q.sort] || SORTS.new} LIMIT ${limit} OFFSET ${offset}`, params),
      pool.query(`SELECT COUNT(*)::INT AS n FROM eq365_products p LEFT JOIN eq365_categories c ON c.id = p.category_id WHERE ${where.join(' AND ')}`, params),
    ]);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({ data: rows.rows.map(shopProduct), total: total.rows[0].n });
  }));

  app.get('/api/eq365/products/:slug', asyncH(async (req, res) => {
    const p = (await pool.query(`${PRODUCT_SQL} WHERE p.slug = $1 AND p.status IN ('live', 'sold')`, [String(req.params.slug).slice(0, 90)])).rows[0];
    if (!p) return res.status(404).json({ error: 'This item is not listed any more' });
    const { rows: reviews } = await pool.query(
      `SELECT id, author, rating, body, created_at FROM eq365_reviews WHERE product_id = $1 AND status = 'approved' ORDER BY created_at DESC LIMIT 50`, [p.id])
      .catch(noTableYet);
    res.json({ data: { ...shopProduct(p), reviews } });
  }));

  // Cart refresh: current price and stock for the ids in a cart.
  app.post('/api/eq365/cart', asyncH(async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter((id) => UUID_RE.test(id)).slice(0, 20);
    if (!ids.length) return res.json({ data: [] });
    const { rows } = await pool.query(`${PRODUCT_SQL} WHERE p.id = ANY($1::UUID[])`, [ids]);
    res.json({ data: rows.map(shopProduct) });
  }));

  // ---- Checkout (gear and supplements) ----
  app.post('/api/eq365/orders', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'eq365-order', 10)) return res.status(429).json({ error: 'Too many tries, please wait a few minutes' });
    let order, priced;
    try {
      order = E.cleanOrder(req.body);
      const ids = order.lines.map((l) => l.product_id);
      const { rows } = await pool.query('SELECT id, title, status, sale_mode, price_cents, shipping_cents, stock FROM eq365_products WHERE id = ANY($1::UUID[])', [ids]);
      priced = E.priceOrder(order.lines, rows);
    } catch (e) {
      if (e instanceof E.Eq365InputError) return res.status(400).json({ error: e.message });
      throw e;
    }
    const pay = stripe();
    const ref = E.newRef();
    const token = E.newToken();
    const ins = (await pool.query(
      `INSERT INTO eq365_orders (ref, token, buyer_user_id, buyer_name, buyer_email, buyer_phone, address, lines, subtotal_cents, shipping_cents, total_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [ref, token, req.authUser?.id || null, order.buyer_name, order.buyer_email, order.buyer_phone,
        JSON.stringify(order.address), JSON.stringify(priced.lines), priced.subtotal_cents, priced.shipping_cents, priced.total_cents])).rows[0];
    const back = orderLink(siteBase(req), ins);
    const lineItems = priced.lines.map((l) => ({
      price_data: { currency: 'nzd', product_data: { name: l.title.slice(0, 120) }, unit_amount: l.unit_cents }, quantity: l.qty,
    }));
    if (priced.shipping_cents > 0) {
      lineItems.push({ price_data: { currency: 'nzd', product_data: { name: 'Delivery (NZ)' }, unit_amount: priced.shipping_cents }, quantity: 1 });
    }
    const session = await pay.checkout.sessions.create({
      mode: 'payment',
      customer_email: order.buyer_email,
      line_items: lineItems,
      success_url: `${back}&paid=1`,
      cancel_url: back,
      metadata: { eq365_order_ref: ref },
      payment_intent_data: { metadata: { eq365_order_ref: ref } },
    }, { idempotencyKey: `eq365-${ins.id}` });
    await pool.query('UPDATE eq365_orders SET stripe_session_id = $2 WHERE id = $1', [ins.id, session.id]);
    audit(req, 'eq365.order.create', 'eq365_order', ins.id, { ref, total_cents: priced.total_cents });
    res.status(201).json({ data: { ref, url: session.url } });
  }));

  // Buyer's order page: ref + the token from the email or the checkout return.
  app.get('/api/eq365/orders/:ref', asyncH(async (req, res) => {
    const ref = String(req.params.ref || '').toUpperCase();
    const o = E.REF_RE.test(ref) ? (await pool.query('SELECT * FROM eq365_orders WHERE ref = $1', [ref])).rows[0] : null;
    if (!o || !E.tokenMatches(req.query.t, o.token)) return res.status(404).json({ error: 'Order not found' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: { ...orderView(o), reviews: await orderReviews(o.id) } });
  }));

  // Review one item of a paid order (token from the order email).
  app.post('/api/eq365/orders/:ref/reviews', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'eq365-review', 20)) return res.status(429).json({ error: 'Too many tries, please wait a few minutes' });
    const ref = String(req.params.ref || '').toUpperCase();
    const o = E.REF_RE.test(ref) ? (await pool.query('SELECT * FROM eq365_orders WHERE ref = $1', [ref])).rows[0] : null;
    if (!o || !E.tokenMatches(req.body?.t, o.token)) return res.status(404).json({ error: 'Order not found' });
    let r;
    try { r = E.cleanReview(req.body, o); } catch (e) {
      if (e instanceof E.Eq365InputError) return res.status(400).json({ error: e.message });
      throw e;
    }
    const ins = (await pool.query(
      `INSERT INTO eq365_reviews (order_id, product_id, author, rating, body) SELECT $1, id, $3, $4, $5 FROM eq365_products WHERE id = $2
       ON CONFLICT (order_id, product_id) DO NOTHING RETURNING id`, [o.id, r.product_id, r.author, r.rating, r.body])).rows[0];
    if (!ins) return res.status(409).json({ error: 'You already reviewed this item' });
    audit(req, 'eq365.review.create', 'eq365_review', ins.id, { ref, product_id: r.product_id, rating: r.rating });
    res.status(201).json({ data: await orderReviews(o.id) });
  }));

  // Back from Stripe before the webhook arrived: ask Stripe directly.
  app.post('/api/eq365/orders/:ref/confirm', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'eq365-confirm', 30)) return res.status(429).json({ error: 'Too many tries, please wait a few minutes' });
    const ref = String(req.params.ref || '').toUpperCase();
    const o = E.REF_RE.test(ref) ? (await pool.query('SELECT * FROM eq365_orders WHERE ref = $1', [ref])).rows[0] : null;
    if (!o || !E.tokenMatches(req.body?.t, o.token)) return res.status(404).json({ error: 'Order not found' });
    if (o.status === 'pending' && o.stripe_session_id) {
      const session = await stripe().checkout.sessions.retrieve(o.stripe_session_id);
      await markEq365Paid(req, session);
    }
    const now = (await pool.query('SELECT * FROM eq365_orders WHERE id = $1', [o.id])).rows[0];
    res.json({ data: { ...orderView(now), reviews: await orderReviews(o.id) } });
  }));

  // ---- Enquiries: the buyer messages the seller (every listing) ----
  app.post('/api/eq365/products/:id/enquiries', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'eq365-enquiry', 10)) return res.status(429).json({ error: 'Too many messages, please wait a few minutes' });
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'This item is not listed any more' });
    const p = (await pool.query(`SELECT id, market, title, seller_name, seller_email FROM eq365_products WHERE id = $1 AND status = 'live'`, [req.params.id])).rows[0];
    if (!p) return res.status(404).json({ error: 'This item is not listed any more' });
    let e;
    try { e = E.cleanEnquiry(req.body); } catch (err) {
      if (err instanceof E.Eq365InputError) return res.status(400).json({ error: err.message });
      throw err;
    }
    const ins = (await pool.query(
      'INSERT INTO eq365_enquiries (product_id, name, email, phone, message) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [p.id, e.name, e.email, e.phone, e.message])).rows[0];
    const site = p.market === 'x' ? 'EQX' : 'EQ365';
    const lines = [`New enquiry about "${p.title}" on ${site}.`, `From: ${e.name} <${e.email}>${e.phone ? `, ${e.phone}` : ''}`, e.message,
      'Reply straight to the buyer by email.'];
    await mail(p.seller_email || await adminEmails(), `${site} enquiry: ${p.title}`, lines);
    res.status(201).json({ data: { id: ins.id } });
  }));

  // ---- Saved listings (signed-in users; scope always from the session) ----
  app.get('/api/eq365/saved', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const { rows } = await pool.query(
      `${PRODUCT_SQL} JOIN eq365_saves s ON s.product_id = p.id AND s.user_id = $1
       WHERE p.status IN ('live', 'sold') ORDER BY s.created_at DESC LIMIT 200`, [uid]);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows.map(shopProduct) });
  }));

  app.put('/api/eq365/saved/:id', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'This item is not listed any more' });
    const ins = await pool.query(
      `INSERT INTO eq365_saves (user_id, product_id) SELECT $1, id FROM eq365_products WHERE id = $2 AND status IN ('live', 'sold')
       ON CONFLICT DO NOTHING`, [uid, req.params.id]);
    if (!ins.rowCount && !(await pool.query('SELECT 1 FROM eq365_saves WHERE user_id = $1 AND product_id = $2', [uid, req.params.id])).rowCount) {
      return res.status(404).json({ error: 'This item is not listed any more' });
    }
    res.json({ data: { saved: true } });
  }));

  app.delete('/api/eq365/saved/:id', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (UUID_RE.test(req.params.id)) await pool.query('DELETE FROM eq365_saves WHERE user_id = $1 AND product_id = $2', [uid, req.params.id]);
    res.json({ data: { saved: false } });
  }));

  // ---- Admin ----
  const admin = needRole('ADMIN');
  const adminJson = (res) => res.setHeader('Cache-Control', 'private, no-store');

  app.get('/admin/eq365/overview', admin, asyncH(async (req, res) => {
    const one = async (sql) => (await pool.query(sql)).rows[0];
    const [products, enquiries] = await Promise.all([
      one(`SELECT COUNT(*) FILTER (WHERE status = 'live')::INT AS live,
             COUNT(*) FILTER (WHERE status = 'draft' AND submitted_by IS NOT NULL)::INT AS waiting,
             COUNT(*) FILTER (WHERE status = 'sold' AND updated_at > NOW() - INTERVAL '30 days')::INT AS sold_30d
           FROM eq365_products WHERE market = 'market'`),
      one(`SELECT COUNT(*) FILTER (WHERE status = 'new')::INT AS new FROM eq365_enquiries`),
    ]);
    adminJson(res);
    res.json({ data: { products, enquiries } });
  }));

  app.get('/admin/eq365/products', admin, asyncH(async (req, res) => {
    const { rows } = await pool.query(`${PRODUCT_SQL} ORDER BY p.updated_at DESC LIMIT 1000`);
    adminJson(res);
    res.json({ data: rows.map((p) => ({ ...shopProduct(p), category_id: p.category_id, seller_email: p.seller_email, image_keys: p.images, updated_at: p.updated_at })) });
  }));

  app.get('/admin/eq365/products/:id', admin, asyncH(async (req, res) => {
    const p = UUID_RE.test(req.params.id) ? (await pool.query(`${PRODUCT_SQL} WHERE p.id = $1`, [req.params.id])).rows[0] : null;
    if (!p) return res.status(404).json({ error: 'Product not found' });
    adminJson(res);
    res.json({ data: { ...shopProduct(p), category_id: p.category_id, horse_id: p.horse_id, seller_email: p.seller_email, image_keys: p.images } });
  }));

  async function saveProduct(req, res, id) {
    let p;
    try { p = E.cleanProduct(req.body); } catch (e) {
      if (e instanceof E.Eq365InputError) return res.status(400).json({ error: e.message });
      throw e;
    }
    if (p.category_id) {
      const c = UUID_RE.test(p.category_id) && (await pool.query('SELECT market FROM eq365_categories WHERE id = $1', [p.category_id])).rows[0];
      if (!c || c.market !== p.market) return res.status(400).json({ error: 'Pick a category from the same marketplace' });
    }
    if (p.horse_id && !(UUID_RE.test(p.horse_id) && (await pool.query('SELECT 1 FROM horses WHERE id = $1', [p.horse_id])).rowCount)) {
      return res.status(400).json({ error: 'That EQIndex horse was not found' });
    }
    const cols = ['slug', 'market', 'category_id', 'title', 'summary', 'description', 'brand', 'condition', 'sale_mode', 'price_cents',
      'shipping_cents', 'stock', 'listing_type', 'video_url', 'horse_id', 'details', 'seller_name', 'seller_email', 'region', 'featured', 'status'];
    const vals = cols.map((c) => (c === 'details' ? JSON.stringify(p.details) : p[c]));
    try {
      const row = id
        ? (await pool.query(`UPDATE eq365_products SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING id`, [id, ...vals])).rows[0]
        : (await pool.query(`INSERT INTO eq365_products (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, vals)).rows[0];
      if (!row) return res.status(404).json({ error: 'Product not found' });
      audit(req, id ? 'eq365.product.edit' : 'eq365.product.create', 'eq365_product', row.id, { title: p.title, status: p.status, price_cents: p.price_cents });
      const out = (await pool.query(`${PRODUCT_SQL} WHERE p.id = $1`, [row.id])).rows[0];
      res.status(id ? 200 : 201).json({ data: { ...shopProduct(out), category_id: out.category_id, seller_email: out.seller_email, image_keys: out.images } });
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'Another product already uses that web address, change the title or slug' });
      throw e;
    }
  }

  app.post('/admin/eq365/products', admin, asyncH((req, res) => saveProduct(req, res, null)));
  app.put('/admin/eq365/products/:id', admin, asyncH((req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Product not found' });
    return saveProduct(req, res, req.params.id);
  }));

  // Photos: re-encoded (no camera metadata, max 1600px) into the public bucket.
  // Shared by the admin editor and members' own listings (findListing scopes it).
  const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: IMAGE_MAX_BYTES, files: 1 } });
  async function addPhoto(req, res, p) {
    if (p.images.length >= E.MAX_IMAGES) return res.status(400).json({ error: `At most ${E.MAX_IMAGES} photos per listing` });
    const f = req.file;
    if (!f?.buffer?.length) return res.status(400).json({ error: 'Choose a JPEG, PNG or WebP photo up to 12 MB' });
    const { fileTypeFromBuffer } = await import('file-type');
    const real = (await fileTypeFromBuffer(f.buffer).catch(() => null))?.mime || '';
    if (!IMAGE_MIMES.includes(real)) return res.status(400).json({ error: 'That file is not a JPEG, PNG or WebP photo' });
    let out;
    try {
      out = await require('sharp')(f.buffer).rotate().resize({ width: IMAGE_MAX_PX, height: IMAGE_MAX_PX, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 84, mozjpeg: true }).toBuffer();
    } catch { return res.status(400).json({ error: 'That photo could not be read' }); }
    const key = mediaStore.keyFor('previews', `eq365-${p.id}`, require('node:crypto').randomUUID(), 'jpg');
    try { await mediaStore.putBuffer(key, out, 'image/jpeg'); } catch {
      return res.status(502).json({ error: 'Photo storage is unavailable, try again shortly' });
    }
    const row = (await pool.query(
      `UPDATE eq365_products SET images = array_append(images, $2), updated_at = NOW() WHERE id = $1 AND cardinality(images) < $3 RETURNING images`,
      [p.id, key, E.MAX_IMAGES])).rows[0];
    if (!row) { await mediaStore.deleteKeys([key]); return res.status(400).json({ error: `At most ${E.MAX_IMAGES} photos per listing` }); }
    audit(req, 'eq365.product.photo', 'eq365_product', p.id, { key });
    res.status(201).json({ data: { image_keys: row.images, images: row.images.map(imageUrl) } });
  }

  // Reorder or remove photos: send the keys to keep, first one is the cover.
  async function keepPhotos(req, res, p) {
    const keep = (Array.isArray(req.body?.keys) ? req.body.keys : []).map(String).filter((k) => p.images.includes(k));
    const keepSet = new Set(keep);
    const gone = p.images.filter((k) => !keepSet.has(k));
    await pool.query('UPDATE eq365_products SET images = $2, updated_at = NOW() WHERE id = $1', [p.id, [...keepSet]]);
    if (gone.length) await mediaStore.deleteKeys(gone).catch(() => {});
    audit(req, 'eq365.product.photos', 'eq365_product', p.id, { kept: keepSet.size, removed: gone.length });
    res.json({ data: { image_keys: [...keepSet], images: [...keepSet].map(imageUrl) } });
  }

  const adminListing = async (req, res) => {
    const p = UUID_RE.test(req.params.id) ? (await pool.query('SELECT id, images FROM eq365_products WHERE id = $1', [req.params.id])).rows[0] : null;
    if (!p) res.status(404).json({ error: 'Product not found' });
    return p;
  };
  app.post('/admin/eq365/products/:id/images', admin, imageUpload.single('image'), asyncH(async (req, res) => {
    const p = await adminListing(req, res);
    if (p) await addPhoto(req, res, p);
  }));
  app.put('/admin/eq365/products/:id/images', admin, asyncH(async (req, res) => {
    const p = await adminListing(req, res);
    if (p) await keepPhotos(req, res, p);
  }));

  app.get('/admin/eq365/categories', admin, asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT c.*, (SELECT COUNT(*)::INT FROM eq365_products p WHERE p.category_id = c.id) AS products
       FROM eq365_categories c ORDER BY c.market, c.sort, c.name`);
    adminJson(res);
    res.json({ data: rows });
  }));

  async function saveCategory(req, res, id) {
    let c;
    try { c = E.cleanCategory(req.body); } catch (e) {
      if (e instanceof E.Eq365InputError) return res.status(400).json({ error: e.message });
      throw e;
    }
    try {
      const row = id
        ? (await pool.query('UPDATE eq365_categories SET market = $2, slug = $3, name = $4, sort = $5, active = $6 WHERE id = $1 RETURNING *', [id, c.market, c.slug, c.name, c.sort, c.active])).rows[0]
        : (await pool.query('INSERT INTO eq365_categories (market, slug, name, sort, active) VALUES ($1,$2,$3,$4,$5) RETURNING *', [c.market, c.slug, c.name, c.sort, c.active])).rows[0];
      if (!row) return res.status(404).json({ error: 'Category not found' });
      audit(req, id ? 'eq365.category.edit' : 'eq365.category.create', 'eq365_category', row.id, c);
      res.status(id ? 200 : 201).json({ data: row });
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'That marketplace already has a category with this name' });
      throw e;
    }
  }
  app.post('/admin/eq365/categories', admin, asyncH((req, res) => saveCategory(req, res, null)));
  app.put('/admin/eq365/categories/:id', admin, asyncH((req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Category not found' });
    return saveCategory(req, res, req.params.id);
  }));

  // ---- Home banners (migration 156) ----
  const adminBanner = (b) => ({ ...b, image: b.image_key ? imageUrl(b.image_key) : null });
  app.get('/admin/eq365/banners', admin, asyncH(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM eq365_banners ORDER BY sort_order, created_at DESC').catch(noTableYet);
    adminJson(res);
    res.json({ data: rows.map(adminBanner) });
  }));

  async function saveBanner(req, res, id) {
    let b;
    try { b = E.cleanBanner(req.body); } catch (e) {
      if (e instanceof E.Eq365InputError) return res.status(400).json({ error: e.message });
      throw e;
    }
    const cols = ['title', 'body', 'button_label', 'link_url', 'sponsor_name', 'starts_at', 'ends_at', 'sort_order', 'active'];
    const vals = cols.map((c) => b[c]);
    const row = id
      ? (await pool.query(`UPDATE eq365_banners SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`, [id, ...vals])).rows[0]
      : (await pool.query(`INSERT INTO eq365_banners (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, vals)).rows[0];
    if (!row) return res.status(404).json({ error: 'Banner not found' });
    audit(req, id ? 'eq365.banner.edit' : 'eq365.banner.create', 'eq365_banner', row.id, { title: b.title, active: b.active, sponsor: b.sponsor_name });
    res.status(id ? 200 : 201).json({ data: adminBanner(row) });
  }
  app.post('/admin/eq365/banners', admin, asyncH((req, res) => saveBanner(req, res, null)));
  app.put('/admin/eq365/banners/:id', admin, asyncH((req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Banner not found' });
    return saveBanner(req, res, req.params.id);
  }));
  app.delete('/admin/eq365/banners/:id', admin, asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Banner not found' });
    const row = (await pool.query('DELETE FROM eq365_banners WHERE id = $1 RETURNING id, title, image_key', [req.params.id])).rows[0];
    if (!row) return res.status(404).json({ error: 'Banner not found' });
    if (row.image_key) await mediaStore.deleteKeys([row.image_key]).catch(() => {});
    audit(req, 'eq365.banner.delete', 'eq365_banner', row.id, { title: row.title });
    res.json({ data: { id: row.id } });
  }));

  // Banner photo: checked by its real bytes, re-encoded (no camera metadata),
  // filed under a server-made key in the public bucket. Replaces the old one.
  app.post('/admin/eq365/banners/:id/image', admin, imageUpload.single('image'), asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Banner not found' });
    const b = (await pool.query('SELECT id, image_key FROM eq365_banners WHERE id = $1', [req.params.id])).rows[0];
    if (!b) return res.status(404).json({ error: 'Banner not found' });
    const f = req.file;
    if (!f?.buffer?.length) return res.status(400).json({ error: 'Choose a JPEG, PNG or WebP image up to 12 MB' });
    const { fileTypeFromBuffer } = await import('file-type');
    const real = (await fileTypeFromBuffer(f.buffer).catch(() => null))?.mime || '';
    if (!IMAGE_MIMES.includes(real)) return res.status(400).json({ error: 'That file is not a JPEG, PNG or WebP image' });
    let out;
    try {
      out = await require('sharp')(f.buffer).rotate().resize({ width: BANNER_MAX_PX, height: BANNER_MAX_PX, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 84, mozjpeg: true }).toBuffer();
    } catch { return res.status(400).json({ error: 'That image could not be read' }); }
    const key = mediaStore.keyFor('previews', `eq365-banner-${b.id}`, require('node:crypto').randomUUID(), 'jpg');
    try { await mediaStore.putBuffer(key, out, 'image/jpeg'); } catch {
      return res.status(502).json({ error: 'Image storage is unavailable, try again shortly' });
    }
    const row = (await pool.query('UPDATE eq365_banners SET image_key = $2, updated_at = NOW() WHERE id = $1 RETURNING *', [b.id, key])).rows[0];
    if (b.image_key) await mediaStore.deleteKeys([b.image_key]).catch(() => {});
    audit(req, 'eq365.banner.image', 'eq365_banner', b.id, { key });
    res.status(201).json({ data: adminBanner(row) });
  }));

  app.get('/admin/eq365/orders', admin, asyncH(async (req, res) => {
    const status = E.ORDER_STATUSES.includes(req.query.status) ? req.query.status : null;
    const { rows } = await pool.query(
      `SELECT * FROM eq365_orders WHERE $1::TEXT IS NULL OR status = $1 ORDER BY created_at DESC LIMIT 500`, [status]);
    adminJson(res);
    res.json({ data: rows.map((o) => ({ ...orderView(o), admin_note: o.admin_note })) });
  }));

  // Ship (with tracking) or cancel. Shipping emails the buyer. A paid order
  // cancelled here is refunded in the Stripe dashboard.
  app.post('/admin/eq365/orders/:ref/status', admin, asyncH(async (req, res) => {
    const ref = String(req.params.ref || '').toUpperCase();
    const o = E.REF_RE.test(ref) ? (await pool.query('SELECT * FROM eq365_orders WHERE ref = $1', [ref])).rows[0] : null;
    if (!o) return res.status(404).json({ error: 'Order not found' });
    const to = String(req.body?.status || '');
    if (!E.nextOrderStatus(o.status, to)) return res.status(409).json({ error: `A ${o.status} order cannot be marked ${to}` });
    const tracking = String(req.body?.tracking || '').trim().slice(0, 200) || null;
    const note = String(req.body?.note || '').trim().slice(0, 500) || null;
    const row = (await pool.query(
      `UPDATE eq365_orders SET status = $2, tracking = COALESCE($3, tracking), admin_note = COALESCE($4, admin_note),
         shipped_at = CASE WHEN $2 = 'shipped' THEN NOW() ELSE shipped_at END, updated_at = NOW()
       WHERE id = $1 AND status = $5 RETURNING *`, [o.id, to, tracking, note, o.status])).rows[0];
    if (!row) return res.status(409).json({ error: 'The order changed, reload and try again' });
    audit(req, `eq365.order.${to}`, 'eq365_order', o.id, { ref, tracking, note });
    if (to === 'shipped') {
      await mail(o.buyer_email, `EQ365 order ${ref} is on its way`, [
        `Hi ${o.buyer_name},`, 'Your order has shipped.', tracking ? `Tracking: ${tracking}` : '', `Your order: ${orderLink(siteBase(req), o)}`].filter(Boolean));
    }
    res.json({ data: { ...orderView(row), admin_note: row.admin_note } });
  }));

  app.get('/admin/eq365/enquiries', admin, asyncH(async (req, res) => {
    const status = E.ENQUIRY_STATUSES.includes(req.query.status) ? req.query.status : null;
    const kind = E.ENQUIRY_KINDS.includes(req.query.kind) ? req.query.kind : null;
    const { rows } = await pool.query(
      `SELECT e.*, p.title AS product_title, p.slug AS product_slug, p.market, p.seller_name
       FROM eq365_enquiries e LEFT JOIN eq365_products p ON p.id = e.product_id
       WHERE ($1::TEXT IS NULL OR e.status = $1) AND ($2::TEXT IS NULL OR e.kind = $2)
       ORDER BY e.created_at DESC LIMIT 500`, [status, kind]);
    adminJson(res);
    res.json({ data: rows });
  }));

  app.get('/admin/eq365/reviews', admin, asyncH(async (req, res) => {
    const status = E.REVIEW_STATUSES.includes(req.query.status) ? req.query.status : null;
    const { rows } = await pool.query(
      `SELECT r.*, p.title AS product_title, p.slug AS product_slug, o.ref AS order_ref, o.buyer_email
       FROM eq365_reviews r JOIN eq365_products p ON p.id = r.product_id JOIN eq365_orders o ON o.id = r.order_id
       WHERE $1::TEXT IS NULL OR r.status = $1 ORDER BY r.created_at DESC LIMIT 500`, [status]);
    adminJson(res);
    res.json({ data: rows });
  }));

  app.post('/admin/eq365/reviews/:id/status', admin, asyncH(async (req, res) => {
    const to = String(req.body?.status || '');
    if (!UUID_RE.test(req.params.id) || !E.REVIEW_STATUSES.includes(to)) return res.status(400).json({ error: 'Unknown review or status' });
    const row = (await pool.query(
      `UPDATE eq365_reviews SET status = $2, decided_at = CASE WHEN $2 = 'pending' THEN NULL ELSE NOW() END WHERE id = $1 RETURNING *`,
      [req.params.id, to])).rows[0];
    if (!row) return res.status(404).json({ error: 'Review not found' });
    audit(req, 'eq365.review.status', 'eq365_review', row.id, { status: to });
    res.json({ data: row });
  }));

  app.post('/admin/eq365/enquiries/:id/status', admin, asyncH(async (req, res) => {
    const to = String(req.body?.status || '');
    if (!UUID_RE.test(req.params.id) || !E.ENQUIRY_STATUSES.includes(to)) return res.status(400).json({ error: 'Unknown enquiry or status' });
    const row = (await pool.query('UPDATE eq365_enquiries SET status = $2 WHERE id = $1 RETURNING *', [req.params.id, to])).rows[0];
    if (!row) return res.status(404).json({ error: 'Enquiry not found' });
    audit(req, 'eq365.enquiry.status', 'eq365_enquiry', row.id, { status: to });
    res.json({ data: row });
  }));
  // ---- Member listings (migration 157) ----
  // EQX: a member marks an EQIndex horse for sale, lease or syndication.
  // EQ365: a member posts second-hand tack. Both wait for an admin unless
  // posted by an admin (or, on EQX, the horse's verified owner). Scope is
  // always the session user, never an id from the request.
  const memberView = (p) => ({
    ...shopProduct(p), image_keys: p.images, horse_slug: p.horse_slug || null, category_id: p.category_id,
  });
  const MEMBER_SQL = `SELECT p.*, c.slug AS category_slug, c.name AS category_name, h.name AS horse_name, h.slug AS horse_slug, ${SELLER_SLUG_SQL} AS seller_slug
    FROM eq365_products p LEFT JOIN eq365_categories c ON c.id = p.category_id LEFT JOIN horses h ON h.id = p.horse_id`;
  const inputError = (res, e) => {
    if (e instanceof E.Eq365InputError) { res.status(400).json({ error: e.message }); return true; }
    throw e;
  };
  // Site base for links in emails: the site the request came from.
  const originBase = (req) => pickEntryBase((req.headers.origin || req.headers.referer) || '', { webOrigins: WEB_ORIGINS, appUrl: APP_URL });
  const listingLink = (base, p) => (p.market === 'x' ? `${base}/horses/${p.horse_slug || p.horse_id}` : `${base}/eq365/p/${p.slug}`);

  const CLAIM_LABEL = { owner: 'owner', co_owner: 'co-owner', agent: 'agent (selling for the owner)' };

  async function tellAdminsNew(req, p) {
    if (p.status !== 'draft') return;
    const site = p.market === 'x' ? 'EQX' : 'EQ365';
    await mail(await adminEmails(), `${site} listing waiting for review: ${p.title}`, [
      `${p.seller_name} posted "${p.title}" on ${site}. It stays hidden until an admin approves it.`,
      `Review it in Admin > ${p.market === 'x' ? 'EQX listings' : 'EQ365 > Listings'}.`]);
  }

  // Public: which horses have a live EQX status, for the icon next to names.
  app.get('/api/eqx/marks', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT horse_id, listing_type FROM eq365_products WHERE market = 'x' AND status = 'live' AND horse_id IS NOT NULL`);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ data: Object.fromEntries(rows.map((r) => [r.horse_id, r.listing_type])) });
  }));

  // Public: the EQX page, every live horse with its EQIndex record. ?type= &limit= &offset=
  app.get('/api/eqx/listings', asyncH(async (req, res) => {
    const type = E.EQX_TYPES.includes(req.query.type) ? req.query.type : null;
    const limit = Math.min(PAGE_MAX, Math.max(1, Number(req.query.limit) || 24));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const where = `p.market = 'x' AND p.status = 'live' AND ($1::TEXT IS NULL OR p.listing_type = $1)`;
    const [rows, total] = await Promise.all([
      pool.query(
        `SELECT p.id, p.listing_type, p.price_cents, p.region, p.description, p.seller_name, p.created_at,
           h.id AS horse_id, h.name AS horse_name, h.slug AS horse_slug, h.age, h.gender, h.sire, h.dam,
           s.starts, s.clears, s.clear_pct, s.wins, s.last_start
         FROM eq365_products p JOIN horses h ON h.id = p.horse_id
         LEFT JOIN LATERAL (SELECT * FROM horse_stats WHERE horse_id = h.id) s ON TRUE
         WHERE ${where} ORDER BY p.created_at DESC LIMIT ${limit} OFFSET ${offset}`, [type]),
      pool.query(`SELECT COUNT(*)::INT AS n FROM eq365_products p JOIN horses h ON h.id = p.horse_id WHERE ${where}`, [type]),
    ]);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({ data: rows.rows, total: total.rows[0].n });
  }));

  // One horse: its live listing (public), and for a signed-in member their
  // own open listing, whether they own the horse and their claim on it.
  app.get('/api/eqx/horses/:horseId', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.horseId)) return res.status(404).json({ error: 'Horse not found' });
    const horse = (await pool.query('SELECT id, owner_id FROM horses WHERE id = $1', [req.params.horseId])).rows[0];
    if (!horse) return res.status(404).json({ error: 'Horse not found' });
    const { rows } = await pool.query(
      `${MEMBER_SQL} WHERE p.market = 'x' AND p.horse_id = $1 AND p.status IN ('draft', 'live')`, [horse.id]);
    const open = rows[0] || null;
    const uid = req.authUser?.id || null;
    const isAdmin = req.authUser?.role === 'ADMIN';
    const owner = !!uid && horse.owner_id === uid;
    const mine = open && uid && (open.submitted_by === uid || isAdmin);
    const claim = uid && !owner ? (await pool.query(
      'SELECT status, relation, created_at FROM horse_claims WHERE horse_id = $1 AND user_id = $2', [horse.id, uid])
      .catch(() => ({ rows: [] }))).rows[0] || null : null;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: {
      listing: open?.status === 'live' ? shopProduct(open) : null,
      mine: mine ? memberView(open) : null,
      owner,
      // Someone else verified as owner: no claim button for the rest.
      owned: !!horse.owner_id,
      claim,
      // Only the verified owner (or an admin) lists, and someone else's open
      // listing blocks a second one.
      can_list: (owner || isAdmin) && (!open || !!mine),
    } });
  }));

  // Claim a horse (migration 159): the member says how they are linked to it,
  // an admin checks it once. Approving makes them the horse's owner.
  app.post('/api/eqx/horses/:horseId/claim', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (await throttled(pool, `${uid}`, 'horse-claim', 10)) return res.status(429).json({ error: 'Too many claims, please wait a few minutes' });
    if (!UUID_RE.test(req.params.horseId)) return res.status(404).json({ error: 'Horse not found' });
    let v;
    try { v = E.cleanHorseClaim(req.body); } catch (e) { if (inputError(res, e)) return; }
    const horse = (await pool.query('SELECT id, name, owner_id FROM horses WHERE id = $1', [req.params.horseId])).rows[0];
    if (!horse) return res.status(404).json({ error: 'Horse not found' });
    if (horse.owner_id === uid) return res.status(409).json({ error: 'You are already this horse\'s owner' });
    const row = (await pool.query(
      `INSERT INTO horse_claims (horse_id, user_id, relation, esnz_number, note) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (horse_id, user_id) DO UPDATE SET relation = EXCLUDED.relation, esnz_number = EXCLUDED.esnz_number,
         note = EXCLUDED.note, status = 'pending', created_at = NOW(), decided_at = NULL
       RETURNING status, relation, created_at`, [horse.id, uid, v.relation, v.esnz_number, v.note])).rows[0];
    audit(req, 'horse.claim', 'horse', horse.id, { relation: v.relation });
    const who = (await pool.query('SELECT name FROM users WHERE id = $1', [uid])).rows[0]?.name || 'A member';
    await mail(await adminEmails(), `Horse claim waiting for review: ${horse.name}`, [
      `${who} says they are the ${CLAIM_LABEL[v.relation]} of ${horse.name}${v.esnz_number ? ` (ESNZ ${v.esnz_number})` : ''}.`,
      'Check it in Admin > Queues > Horse claims. Approving lets them list the horse on EQX.']);
    res.status(201).json({ data: row });
  }));

  // List a horse on EQX, or change your own listing's status, price or text.
  app.post('/api/eqx/horses/:horseId', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (await throttled(pool, `${uid}`, 'member-listing', 20)) return res.status(429).json({ error: 'Too many changes, please wait a few minutes' });
    if (!UUID_RE.test(req.params.horseId)) return res.status(404).json({ error: 'Horse not found' });
    let v;
    try { v = E.cleanHorseListing(req.body); } catch (e) { if (inputError(res, e)) return; }
    const horse = (await pool.query('SELECT id, name, slug, owner_id FROM horses WHERE id = $1', [req.params.horseId])).rows[0];
    if (!horse) return res.status(404).json({ error: 'Horse not found' });
    const isAdmin = req.authUser.role === 'ADMIN';
    if (!isAdmin && horse.owner_id !== uid) return res.status(403).json({ error: 'Claim this horse first: only its verified owner can list it on EQX' });
    const open = (await pool.query(
      `SELECT id, submitted_by FROM eq365_products WHERE market = 'x' AND horse_id = $1 AND status IN ('draft', 'live')`, [horse.id])).rows[0];
    if (open && open.submitted_by !== uid && !isAdmin) return res.status(409).json({ error: 'This horse is already on EQX' });
    let id;
    try {
      if (open) {
        id = open.id;
        await pool.query(
          `UPDATE eq365_products SET listing_type = $2, price_cents = $3, description = $4, region = $5, seller_name = $6, updated_at = NOW() WHERE id = $1`,
          [id, v.listing_type, v.price_cents, v.description, v.region, v.seller_name]);
      } else {
        const email = (await pool.query('SELECT email FROM users WHERE id = $1', [uid])).rows[0]?.email || null;
        const status = E.memberStartStatus({ isAdmin, isHorseOwner: horse.owner_id === uid });
        id = (await pool.query(
          `INSERT INTO eq365_products (slug, market, title, sale_mode, listing_type, price_cents, description, region, seller_name, seller_email, horse_id, status, submitted_by)
           VALUES ($1, 'x', $2, 'enquire', $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [E.memberSlug(horse.name), horse.name.slice(0, 120), v.listing_type, v.price_cents, v.description, v.region, v.seller_name, email, horse.id, status, uid])).rows[0].id;
      }
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'This horse is already on EQX' });
      throw e;
    }
    const row = (await pool.query(`${MEMBER_SQL} WHERE p.id = $1`, [id])).rows[0];
    audit(req, open ? 'eqx.listing.edit' : 'eqx.listing.create', 'eq365_product', id, { horse_id: horse.id, listing_type: v.listing_type, status: row.status });
    if (!open) await tellAdminsNew(req, row);
    res.status(open ? 200 : 201).json({ data: memberView(row) });
  }));

  // A member's own listing, or 404 (also for someone else's).
  async function ownListing(req, res) {
    const uid = needUser(req, res); if (!uid) return null;
    const p = UUID_RE.test(req.params.id)
      ? (await pool.query(`${MEMBER_SQL} WHERE p.id = $1 AND p.submitted_by = $2`, [req.params.id, uid])).rows[0] : null;
    if (!p) res.status(404).json({ error: 'Listing not found' });
    return p;
  }

  app.get('/api/my-listings', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const { rows } = await pool.query(
      `${MEMBER_SQL} WHERE p.submitted_by = $1 AND p.status <> 'archived' ORDER BY p.created_at DESC LIMIT 100`, [uid]);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows.map(memberView) });
  }));

  // Post second-hand tack on EQ365.
  async function cleanTackFor(res, body) {
    let v;
    try { v = E.cleanTackListing(body); } catch (e) { if (inputError(res, e)) return null; }
    if (v.category_id) {
      const c = UUID_RE.test(v.category_id) && (await pool.query(`SELECT 1 FROM eq365_categories WHERE id = $1 AND market = 'market' AND active`, [v.category_id])).rowCount;
      if (!c) { res.status(400).json({ error: 'Pick one of the listed categories' }); return null; }
    }
    return v;
  }
  app.post('/api/my-listings', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (await throttled(pool, `${uid}`, 'member-listing', 20)) return res.status(429).json({ error: 'Too many changes, please wait a few minutes' });
    const v = await cleanTackFor(res, req.body); if (!v) return;
    const email = (await pool.query('SELECT email FROM users WHERE id = $1', [uid])).rows[0]?.email || null;
    const status = E.memberStartStatus({ isAdmin: req.authUser.role === 'ADMIN' });
    const id = (await pool.query(
      `INSERT INTO eq365_products (slug, market, category_id, title, brand, description, condition, sale_mode, price_cents, region, seller_name, seller_email, status, submitted_by)
       VALUES ($1, 'market', $2, $3, $4, $5, 'used', 'enquire', $6, $7, $8, $9, $10, $11) RETURNING id`,
      [E.memberSlug(v.title), v.category_id, v.title, v.brand, v.description, v.price_cents, v.region, v.seller_name, email, status, uid])).rows[0].id;
    const row = (await pool.query(`${MEMBER_SQL} WHERE p.id = $1`, [id])).rows[0];
    audit(req, 'eq365.listing.create', 'eq365_product', id, { title: v.title, status });
    await tellAdminsNew(req, row);
    res.status(201).json({ data: memberView(row) });
  }));

  app.put('/api/my-listings/:id', asyncH(async (req, res) => {
    const p = await ownListing(req, res); if (!p) return;
    if (p.market !== 'market') return res.status(400).json({ error: 'Change a horse listing from its EQIndex page' });
    const v = await cleanTackFor(res, req.body); if (!v) return;
    await pool.query(
      `UPDATE eq365_products SET category_id = $2, title = $3, brand = $4, description = $5, price_cents = $6, region = $7, seller_name = $8, updated_at = NOW() WHERE id = $1`,
      [p.id, v.category_id, v.title, v.brand, v.description, v.price_cents, v.region, v.seller_name]);
    audit(req, 'eq365.listing.edit', 'eq365_product', p.id, { title: v.title });
    res.json({ data: memberView((await pool.query(`${MEMBER_SQL} WHERE p.id = $1`, [p.id])).rows[0]) });
  }));

  // Take your own listing down: sold, or withdrawn (archived).
  app.post('/api/my-listings/:id/close', asyncH(async (req, res) => {
    const p = await ownListing(req, res); if (!p) return;
    const to = String(req.body?.status || '');
    if (!E.MEMBER_CLOSE.includes(to)) return res.status(400).json({ error: 'Choose sold or withdraw' });
    await pool.query('UPDATE eq365_products SET status = $2, updated_at = NOW() WHERE id = $1', [p.id, to]);
    audit(req, 'eq365.listing.close', 'eq365_product', p.id, { status: to });
    res.json({ data: { ok: true, status: to } });
  }));

  // Signed in before the upload is even read.
  const signedIn = (req, res, next) => (req.authUser ? next() : res.status(401).json({ error: 'login required' }));
  app.post('/api/my-listings/:id/images', signedIn, imageUpload.single('image'), asyncH(async (req, res) => {
    const p = await ownListing(req, res);
    if (p) await addPhoto(req, res, p);
  }));
  app.put('/api/my-listings/:id/images', asyncH(async (req, res) => {
    const p = await ownListing(req, res);
    if (p) await keepPhotos(req, res, p);
  }));

  // Admin review queue: member listings by marketplace and status.
  app.get('/admin/member-listings', admin, asyncH(async (req, res) => {
    const market = E.MARKETS.includes(req.query.market) ? req.query.market : null;
    const status = E.STATUSES.includes(req.query.status) ? req.query.status : null;
    const { rows } = await pool.query(
      `${MEMBER_SQL} WHERE p.submitted_by IS NOT NULL AND ($1::TEXT IS NULL OR p.market = $1) AND ($2::TEXT IS NULL OR p.status = $2)
       ORDER BY (p.status = 'draft') DESC, p.created_at DESC LIMIT 500`, [market, status]);
    adminJson(res);
    res.json({ data: rows.map((p) => ({ ...memberView(p), seller_email: p.seller_email })) });
  }));

  // Approve (live) or turn down (archived) a member listing; the member hears by email.
  app.post('/admin/member-listings/:id/decision', admin, asyncH(async (req, res) => {
    const to = String(req.body?.status || '');
    if (!UUID_RE.test(req.params.id) || !['live', 'archived'].includes(to)) return res.status(400).json({ error: 'Unknown listing or decision' });
    const row = (await pool.query(
      `UPDATE eq365_products SET status = $2, updated_at = NOW() WHERE id = $1 AND submitted_by IS NOT NULL RETURNING id`, [req.params.id, to])).rows[0];
    if (!row) return res.status(404).json({ error: 'Listing not found' });
    const p = (await pool.query(`${MEMBER_SQL} WHERE p.id = $1`, [row.id])).rows[0];
    audit(req, 'eq365.listing.decision', 'eq365_product', p.id, { status: to, market: p.market });
    const site = p.market === 'x' ? 'EQX' : 'EQ365';
    await mail(p.seller_email, to === 'live' ? `Your ${site} listing is live` : `Your ${site} listing was not approved`, to === 'live'
      ? [`Hi ${p.seller_name},`, `"${p.title}" is now live on ${site}. Buyers message you by email.`, listingLink(originBase(req), p)]
      : [`Hi ${p.seller_name},`, `"${p.title}" was not approved for ${site}. Reply to this email if you think that is a mistake.`]);
    res.json({ data: memberView(p) });
  }));

  // Admin: horse claims (migration 159), pending first.
  app.get('/admin/horse-claims', admin, asyncH(async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const { rows } = await pool.query(
      `SELECT c.id, c.relation, c.esnz_number, c.note, c.status, c.created_at, c.decided_at,
         h.id AS horse_id, h.name AS horse_name, h.slug AS horse_slug,
         u.name AS claimant, u.email AS claimant_email, o.name AS current_owner
       FROM horse_claims c JOIN horses h ON h.id = c.horse_id JOIN users u ON u.id = c.user_id
       LEFT JOIN users o ON o.id = h.owner_id
       WHERE c.status = $1 ORDER BY c.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 300`, [status]);
    adminJson(res);
    res.json({ data: rows });
  }));

  // Approve (the claimant becomes the horse's owner) or turn down a claim.
  app.post('/admin/horse-claims/:id', admin, asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Claim not found' });
    const approve = req.body?.approve === true;
    const client = await pool.connect();
    let c;
    try {
      await client.query('BEGIN');
      c = (await client.query(
        `UPDATE horse_claims SET status = $2, decided_at = NOW() WHERE id = $1 AND status = 'pending'
         RETURNING id, horse_id, user_id, relation`, [req.params.id, approve ? 'approved' : 'rejected'])).rows[0];
      if (c && approve) await client.query('UPDATE horses SET owner_id = $2 WHERE id = $1', [c.horse_id, c.user_id]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    if (!c) return res.status(404).json({ error: 'Claim not found or already decided' });
    audit(req, approve ? 'horse.claim.approve' : 'horse.claim.reject', 'horse', c.horse_id, { user: c.user_id });
    const info = (await pool.query(
      'SELECT h.name, h.slug, u.name AS who, u.email FROM horses h, users u WHERE h.id = $1 AND u.id = $2', [c.horse_id, c.user_id])).rows[0];
    if (info) {
      await mail(info.email, approve ? `You are now listed as ${info.name}'s owner` : `Your claim on ${info.name} was not approved`, approve
        ? [`Hi ${info.who},`, `Your claim on ${info.name} is approved. You can now list the horse on EQX from its profile.`, `${originBase(req)}/horses/${info.slug || c.horse_id}`]
        : [`Hi ${info.who},`, `We could not confirm your claim on ${info.name}. Reply to this email with anything that shows you own or sell the horse, like its ESNZ registration.`]);
    }
    res.json({ ok: true, approved: approve });
  }));
};

module.exports.markEq365Paid = markEq365Paid;
