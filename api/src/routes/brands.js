// Sponsor brands (migration 169). A brand's own account changes its name,
// website, about line and logo once and every show using it follows; a
// member accepts an organiser's invite to take a brand over; admins link
// organisers' logos to brands and merge duplicates. Organiser console routes
// (picker, invite) live in routes/showSponsors.js.
const multer = require('multer');
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole, needUser } = require('../lib/auth');
const { throttled } = require('../lib/ratelimit');
const { UUID_RE } = require('../lib/liveScoring');
const P = require('../lib/showSponsors');
const B = require('../lib/brands');
const { mail } = require('./eq365');

const CHANGES_PER_10_MIN = 30;
const LIST_LIMIT = 200;
const refuse = (status, message) => Object.assign(new Error(message), { status });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: P.MAX_LOGO_BYTES, files: 1 } });
const readLogo = (req, res) => new Promise((ok, no) => upload.single('logo')(req, res, (e) => {
  if (e?.code === 'LIMIT_FILE_SIZE') return no(refuse(400, 'Logo is too big, keep it under 500 KB'));
  return e ? no(e) : ok();
}));
const send = (res, e) => {
  if (e.status) return res.status(e.status).json({ error: e.message });
  throw e;
};
const expireInvites = (db) => db.query(
  `UPDATE brand_invites SET status = 'expired', decided_at = NOW()
    WHERE status = 'pending' AND created_at < NOW() - make_interval(days => $1)`, [B.INVITE_DAYS]);

const USAGE_SQL = `(SELECT COUNT(*)::INT FROM show_sponsors s WHERE s.sponsor_id = b.id AND s.active) AS logos,
  (SELECT COUNT(DISTINCT es.event_id)::INT FROM event_sponsors es JOIN show_sponsors s ON s.id = es.sponsor_id WHERE s.sponsor_id = b.id) AS shows`;

module.exports = function mountBrandRoutes(app) {
  const route = (fn) => asyncH(async (req, res) => {
    if (!needUser(req, res)) return;
    try { await fn(req, res); } catch (e) { send(res, e); }
  });

  // The brands this member runs, and invites waiting for their email.
  app.get('/me/brands', route(async (req, res) => {
    await expireInvites(pool);
    const uid = req.authUser.id;
    const me = (await pool.query('SELECT email, email_verified_at FROM users WHERE id = $1', [uid])).rows[0];
    const { rows: brands } = await pool.query(
      `SELECT ${B.BRAND_COLS}, ${USAGE_SQL} FROM sponsors b
        WHERE b.user_id = $1 AND b.kind = ANY($2) AND b.is_active AND b.merged_into IS NULL ORDER BY lower(b.name)`, [uid, B.BRAND_KINDS]);
    const { rows: invites } = await pool.query(
      `SELECT i.id, i.created_at, b.name AS brand, u.name AS invited_by, e.name AS show
         FROM brand_invites i JOIN sponsors b ON b.id = i.sponsor_id
         LEFT JOIN users u ON u.id = i.invited_by LEFT JOIN events e ON e.id = i.event_id
        WHERE i.status = 'pending' AND lower(i.email) = lower($1) AND b.user_id IS NULL ORDER BY i.created_at`, [me.email]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: {
      brands: brands.map((b) => ({ ...B.brandView(b), logos: b.logos, shows: b.shows })),
      invites: invites.map((i) => ({ ...i, expires_at: new Date(new Date(i.created_at).getTime() + B.INVITE_DAYS * 86400000) })),
      email_verified: !!me.email_verified_at,
    } });
  }));

  // The brand's own account changes it (multipart: name, link_url, about, logo, remove_logo=1).
  app.patch('/me/brands/:id', route(async (req, res) => {
    const uid = req.authUser.id;
    if (await throttled(pool, `${uid}`, 'brand-edit', CHANGES_PER_10_MIN)) throw refuse(429, 'Too many changes, please wait a few minutes');
    await readLogo(req, res);
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Brand not found');
    const brand = (await pool.query(
      'SELECT id, name FROM sponsors WHERE id = $1 AND user_id = $2 AND kind = ANY($3) AND is_active AND merged_into IS NULL',
      [req.params.id, uid, B.BRAND_KINDS])).rows[0];
    if (!brand) throw refuse(404, 'Brand not found');
    const v = P.cleanSponsor({ name: req.body?.name, link_url: req.body?.link_url, about: req.body?.about }, { create: true });
    const mime = await P.checkLogo(req.file);
    await B.updateBrand(pool, brand.id, { name: v.name, link_url: v.link_url, about: v.about,
      logo: mime ? { buffer: req.file.buffer, mime } : req.body?.remove_logo === '1' ? null : undefined });
    await audit(req, 'brand.update', 'sponsors', brand.id, { name: v.name, logo: !!mime });
    res.json({ data: { ok: true } });
  }));

  app.post('/me/brand-invites/:id/accept', route(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Invite not found');
    const uid = req.authUser.id;
    const client = await pool.connect();
    let done;
    try {
      await client.query('BEGIN');
      const inv = (await client.query('SELECT * FROM brand_invites WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      const brand = inv && (await client.query('SELECT id, name, user_id FROM sponsors WHERE id = $1 FOR UPDATE', [inv.sponsor_id])).rows[0];
      const me = (await client.query('SELECT email, email_verified_at FROM users WHERE id = $1', [uid])).rows[0];
      const why = B.inviteAcceptError(inv, { email: me.email, verified: !!me.email_verified_at, brandUserId: brand?.user_id });
      if (why) {
        if (inv?.status === 'pending' && B.inviteExpired(inv)) {
          await client.query(`UPDATE brand_invites SET status = 'expired', decided_at = NOW() WHERE id = $1`, [inv.id]);
          await client.query('COMMIT');
        } else await client.query('ROLLBACK');
        throw refuse(inv ? 409 : 404, why);
      }
      await client.query('UPDATE sponsors SET user_id = $2 WHERE id = $1', [brand.id, uid]);
      await client.query(`UPDATE brand_invites SET status = 'accepted', accepted_by = $2, decided_at = NOW() WHERE id = $1`, [inv.id, uid]);
      await client.query('COMMIT');
      done = { inv, brand };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    await audit(req, 'brand.invite.accept', 'sponsors', done.brand.id, { invite_id: done.inv.id });
    const by = done.inv.invited_by && (await pool.query('SELECT email FROM users WHERE id = $1', [done.inv.invited_by])).rows[0];
    if (by) await mail({ to: by.email, subject: `${done.brand.name} now runs its own profile`, lines: [
      `${req.authUser.name || 'Someone at the brand'} accepted your invite. ${done.brand.name}'s name, logo and about line now come from the brand on every show.`] });
    res.json({ data: { ok: true, brand_id: done.brand.id } });
  }));

  app.post('/me/brand-invites/:id/decline', route(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Invite not found');
    const me = (await pool.query('SELECT email FROM users WHERE id = $1', [req.authUser.id])).rows[0];
    const { rowCount } = await pool.query(
      `UPDATE brand_invites SET status = 'cancelled', decided_at = NOW() WHERE id = $1 AND status = 'pending' AND lower(email) = lower($2)`,
      [req.params.id, me.email]);
    if (!rowCount) throw refuse(404, 'Invite not found');
    await audit(req, 'brand.invite.decline', 'brand_invites', req.params.id, {});
    res.json({ data: { ok: true } });
  }));

  // Admin: brands with their use, and organisers' logos not linked to one.
  const admin = needRole('ADMIN');
  const adminRoute = (fn) => [admin, asyncH(async (req, res) => {
    try { await fn(req, res); } catch (e) { send(res, e); }
  })];

  app.get('/admin/brands', ...adminRoute(async (req, res) => {
    const q = B.brandKey(req.query.q).slice(0, 60);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const { rows: brands } = await pool.query(
      `SELECT ${B.BRAND_COLS}, ${USAGE_SQL}, u.email AS account_email,
              (SELECT i.email FROM brand_invites i WHERE i.sponsor_id = b.id AND i.status = 'pending') AS invite_sent_to
         FROM sponsors b LEFT JOIN users u ON u.id = b.user_id
        WHERE b.kind = ANY($1) AND b.is_active AND b.merged_into IS NULL AND brand_key(b.name) LIKE $2 ESCAPE '\\'
        ORDER BY lower(b.name) LIMIT $3`, [B.BRAND_KINDS, like, LIST_LIMIT]);
    const { rows: loose } = await pool.query(
      `SELECT s.id, s.name, s.logo IS NOT NULL AS has_logo, s.logo_updated_at, COALESCE(o.name, e.name) AS owner,
              (SELECT b.id FROM sponsors b WHERE brand_key(b.name) = brand_key(s.name) AND b.kind = ANY($1) AND b.is_active AND b.merged_into IS NULL LIMIT 1) AS same_name_brand
         FROM show_sponsors s LEFT JOIN organizers o ON o.id = s.organizer_id LEFT JOIN events e ON e.id = s.event_id
        WHERE s.active AND s.sponsor_id IS NULL AND brand_key(s.name) LIKE $2 ESCAPE '\\'
        ORDER BY lower(s.name) LIMIT $3`, [B.BRAND_KINDS, like, LIST_LIMIT]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: {
      brands: brands.map((b) => ({ ...B.brandView(b), logos: b.logos, shows: b.shows, account_email: b.account_email || null, invite_sent_to: b.invite_sent_to || null })),
      unlinked: loose.map((s) => ({ id: s.id, name: s.name, owner: s.owner, logo_url: P.logoUrl(s), same_name_brand: s.same_name_brand })),
    } });
  }));

  // Link an organiser's logo to a brand (brand_id), or make a new brand from it (no brand_id).
  app.post('/admin/brands/link', ...adminRoute(async (req, res) => {
    const rowId = String(req.body?.show_sponsor_id || '');
    const brandId = req.body?.brand_id ? String(req.body.brand_id) : null;
    if (!UUID_RE.test(rowId) || (brandId && !UUID_RE.test(brandId))) throw refuse(404, 'Not found');
    const row = (await pool.query('SELECT id, name, link_url, about FROM show_sponsors WHERE id = $1 AND active', [rowId])).rows[0];
    if (!row) throw refuse(404, 'Logo not found');
    let target = brandId;
    if (brandId) {
      const ok = (await pool.query('SELECT 1 FROM sponsors WHERE id = $1 AND kind = ANY($2) AND is_active AND merged_into IS NULL', [brandId, B.BRAND_KINDS])).rows[0];
      if (!ok) throw refuse(404, 'Brand not found');
    } else {
      target = (await pool.query(
        `INSERT INTO sponsors (name, kind, is_active, created_by) VALUES ($1, 'brand', true, $2) RETURNING id`, [row.name, req.authUser.id])).rows[0].id;
    }
    await B.linkRow(pool, row.id, target);
    await audit(req, 'brand.link', 'sponsors', target, { show_sponsor_id: row.id, new_brand: !brandId });
    res.json({ data: { brand_id: target } });
  }));

  app.post('/admin/brands/unlink', ...adminRoute(async (req, res) => {
    const rowId = String(req.body?.show_sponsor_id || '');
    if (!UUID_RE.test(rowId)) throw refuse(404, 'Logo not found');
    const { rows } = await pool.query('UPDATE show_sponsors SET sponsor_id = NULL WHERE id = $1 AND sponsor_id IS NOT NULL RETURNING sponsor_id', [rowId]);
    if (!rows.length) throw refuse(404, 'Logo not found');
    await audit(req, 'brand.unlink', 'show_sponsors', rowId, {});
    res.json({ data: { ok: true } });
  }));

  // Fold a duplicate brand into another: its logos, briefs and account move
  // over, the kept brand fills its gaps from it, the duplicate is switched off.
  app.post('/admin/brands/merge', ...adminRoute(async (req, res) => {
    const fromId = String(req.body?.from || ''); const intoId = String(req.body?.into || '');
    if (!UUID_RE.test(fromId) || !UUID_RE.test(intoId)) throw refuse(404, 'Brand not found');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lock = 'SELECT id, name, kind, user_id FROM sponsors WHERE id = $1 AND is_active AND merged_into IS NULL FOR UPDATE';
      const from = (await client.query(lock, [fromId])).rows[0];
      const into = (await client.query(lock, [intoId])).rows[0];
      const why = B.mergeError(from, into);
      if (why) throw refuse(409, why);
      await client.query('UPDATE show_sponsors SET sponsor_id = $2 WHERE sponsor_id = $1', [from.id, into.id]);
      await client.query('UPDATE ambassador_briefs SET sponsor_id = $2 WHERE sponsor_id = $1', [from.id, into.id]);
      await client.query(`UPDATE brand_invites SET status = 'cancelled', decided_at = NOW() WHERE sponsor_id = $1 AND status = 'pending'`, [from.id]);
      await client.query(
        `UPDATE sponsors i SET website = COALESCE(i.website, f.website), about = COALESCE(i.about, f.about),
                logo = COALESCE(i.logo, f.logo), logo_mime = COALESCE(i.logo_mime, f.logo_mime),
                logo_updated_at = CASE WHEN i.logo IS NULL THEN f.logo_updated_at ELSE i.logo_updated_at END,
                user_id = COALESCE(i.user_id, f.user_id)
           FROM sponsors f WHERE i.id = $2 AND f.id = $1`, [from.id, into.id]);
      await client.query('UPDATE sponsors SET is_active = false, merged_into = $2, user_id = NULL WHERE id = $1', [from.id, into.id]);
      await B.syncBrand(client, into.id);
      await client.query('COMMIT');
      await audit(req, 'brand.merge', 'sponsors', into.id, { from: from.id, from_name: from.name });
      res.json({ data: { ok: true } });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }));
};
