// Show and class sponsors (migration 143), like Equipe's sponsor logos: the
// organiser keeps one logo library and reuses it show after show, picks the
// show's sponsors with a level, and a sponsor per class (routes/liveScoring.js).
// Public logo bytes come from GET /show-sponsors/:id/logo.
const multer = require('multer');
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { both, UUID_RE } = require('../lib/liveAccess');
const P = require('../lib/showSponsors');
const B = require('../lib/brands');
const { EMAIL_RE } = require('../lib/auth');
const { throttled } = require('../lib/ratelimit');
const { pickEntryBase } = require('../lib/entries');
const { WEB_ORIGINS, APP_URL } = require('../config');
const { mail } = require('./eq365');

const INVITES_PER_DAY = 20;
const DAY_MS = 86400000;
const BRAND_FIELDS = ['name', 'link_url', 'about'];

const refuse = (status, message) => Object.assign(new Error(message), { status });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: P.MAX_LOGO_BYTES, files: 1 } });
const readLogo = (req, res) => new Promise((ok, no) => upload.single('logo')(req, res, (e) => {
  if (e?.code === 'LIMIT_FILE_SIZE') return no(refuse(400, 'Logo is too big, keep it under 500 KB'));
  return e ? no(e) : ok();
}));

// Library rows with their brand: who runs it, and whether this organiser
// may still change its name, website, about line or logo.
const LIBRARY_SQL = `SELECT s.id, s.name, s.link_url, s.deal_text, s.contact, s.about, s.season_deal, s.logo IS NOT NULL AS has_logo, s.logo_updated_at,
         b.id AS brand_id, b.name AS brand_name, b.kind AS brand_kind, b.user_id AS brand_user_id,
         (SELECT COUNT(*)::INT FROM show_sponsors o WHERE o.sponsor_id = b.id AND o.active
             AND o.organizer_id IS DISTINCT FROM s.organizer_id) AS brand_others,
         (SELECT i.email FROM brand_invites i WHERE i.sponsor_id = b.id AND i.status = 'pending') AS brand_invite
    FROM show_sponsors s LEFT JOIN sponsors b ON b.id = s.sponsor_id`;

async function library(eventId) {
  const { rows } = await pool.query(`${LIBRARY_SQL} WHERE ${P.LIBRARY_WHERE} ORDER BY lower(s.name)`, [eventId]);
  return rows.map((s) => {
    const brand = s.brand_id ? { id: s.brand_id, name: s.brand_name, kind: s.brand_kind, user_id: s.brand_user_id } : null;
    return { id: s.id, name: s.name, link_url: s.link_url, deal_text: s.deal_text, contact: s.contact,
      about: s.about, season_deal: s.season_deal, logo_url: P.logoUrl(s),
      brand: brand && { id: brand.id, claimed: !!brand.user_id || brand.kind === 'official', invite_sent_to: s.brand_invite || null,
        locked: B.organiserEditError(brand, s.brand_others) } };
  });
}

async function libraryRow(eventId, rowId) {
  return (await pool.query(`${LIBRARY_SQL} WHERE s.id = $2 AND ${P.LIBRARY_WHERE}`, [eventId, rowId])).rows[0];
}

async function ownSponsor(eventId, sponsorId) {
  if (!UUID_RE.test(String(sponsorId)) || !(await P.inLibrary(pool, eventId, sponsorId))) throw refuse(404, 'Sponsor not found');
}

module.exports = function mountShowSponsorRoutes(app) {
  // Public: a sponsor's logo. The URL carries ?v=<last change>, so it caches for long.
  app.get('/show-sponsors/:id/logo', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Logo not found');
    const { rows } = await pool.query('SELECT logo, logo_mime FROM show_sponsors WHERE id = $1 AND logo IS NOT NULL', [req.params.id]);
    if (!rows.length) throw refuse(404, 'Logo not found');
    res.set('Content-Type', rows[0].logo_mime);
    res.set('Cache-Control', 'public, max-age=604800, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    res.send(rows[0].logo);
  }));

  // Public: a brand's logo (migration 169), for the brand picker and profile.
  app.get('/brands/:id/logo', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Logo not found');
    const { rows } = await pool.query(`SELECT logo, logo_mime FROM sponsors WHERE id = $1 AND logo IS NOT NULL AND kind <> 'personal'`, [req.params.id]);
    if (!rows.length) throw refuse(404, 'Logo not found');
    res.set('Content-Type', rows[0].logo_mime);
    res.set('Cache-Control', 'public, max-age=604800, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    res.send(rows[0].logo);
  }));

  // Console: brands already on EQIndex, for the sponsor form's picker.
  both(app, 'get', '/shows/:id/brands', 'event', asyncH(async (req, res) => {
    const q = B.brandKey(req.query.q).slice(0, 60);
    res.set('Cache-Control', 'private, no-store');
    if (q.length < 2) return res.json({ data: [] });
    const { rows } = await pool.query(
      `SELECT ${B.BRAND_COLS},
              EXISTS (SELECT 1 FROM show_sponsors s WHERE s.sponsor_id = b.id AND s.active AND ${P.LIBRARY_WHERE.replace(/\$1/g, () => '$3')}) AS in_library
         FROM sponsors b
        WHERE b.kind = ANY($4) AND b.is_active AND b.merged_into IS NULL AND brand_key(b.name) LIKE '%' || $1 || '%' ESCAPE '\\'
        ORDER BY (brand_key(b.name) = $5) DESC, starts_with(brand_key(b.name), $5) DESC, lower(b.name) LIMIT $2`,
      [q.replace(/[\\%_]/g, (c) => `\\${c}`), B.SEARCH_LIMIT, req.params.id, B.BRAND_KINDS, q]);
    res.json({ data: rows.map((b) => ({ ...B.brandView(b), in_library: b.in_library })) });
  }), 'view');

  // Public: EQMarket on EQEvents, sponsors and their season and show deals.
  app.get('/market/sponsors', asyncH(async (req, res) => {
    const { rows } = await pool.query(P.MARKET_SQL);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ data: rows.map(P.marketSponsor) });
  }));

  // Console: the organiser's logo library and this show's sponsors.
  both(app, 'get', '/shows/:id/sponsors', 'event', asyncH(async (req, res) => {
    const { rows } = await pool.query('SELECT sponsor_id, tier FROM event_sponsors WHERE event_id = $1 ORDER BY sort', [req.params.id]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: { library: await library(req.params.id), show: rows } });
  }), 'view');

  // New sponsor in the library (multipart). With brand_id: a brand already
  // on EQIndex, its name, website, about line and logo come with it. Without:
  // a new brand is made from the form (name, link_url, about, logo), unless
  // one with that name exists. Deal fields stay this organiser's own. tier =
  // add to this show too.
  both(app, 'post', '/shows/:id/sponsors', 'event', asyncH(async (req, res) => {
    await readLogo(req, res);
    const brandId = req.body?.brand_id ? String(req.body.brand_id) : null;
    const v = P.cleanSponsor(req.body, { create: !brandId });
    const mime = brandId ? null : await P.checkLogo(req.file);
    const ev = (await pool.query('SELECT organizer_id FROM events WHERE id = $1', [req.params.id])).rows[0];
    const tier = P.TIERS.includes(req.body?.tier) ? req.body.tier : null;
    let brand;
    if (brandId) {
      if (!UUID_RE.test(brandId)) throw refuse(404, 'Brand not found');
      brand = (await pool.query(
        'SELECT id, name FROM sponsors WHERE id = $1 AND kind = ANY($2) AND is_active AND merged_into IS NULL', [brandId, B.BRAND_KINDS])).rows[0];
      if (!brand) throw refuse(404, 'Brand not found');
      const dup = (await pool.query(`SELECT 1 FROM show_sponsors s WHERE s.sponsor_id = $2 AND s.active AND ${P.LIBRARY_WHERE}`, [req.params.id, brandId])).rows[0];
      if (dup) throw refuse(409, `${brand.name} is already in your logos. Add it to the show from there.`);
    } else {
      const same = (await pool.query(
        `SELECT name FROM sponsors WHERE brand_key(name) = $1 AND kind = ANY($2) AND is_active AND merged_into IS NULL LIMIT 1`,
        [B.brandKey(v.name), B.BRAND_KINDS])).rows[0];
      if (same) throw refuse(409, `${same.name} is already on EQIndex. Pick it from the list so its logo comes with it.`);
      brand = (await pool.query(
        `INSERT INTO sponsors (name, website, about, logo, logo_mime, logo_updated_at, kind, is_active, created_by)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $4::BYTEA IS NULL THEN NULL ELSE NOW() END, 'brand', true, $6) RETURNING id, name`,
        [v.name, v.link_url ?? null, v.about ?? null, mime ? req.file.buffer : null, mime, req.authUser.id])).rows[0];
    }
    const id = (await pool.query(
      `INSERT INTO show_sponsors (organizer_id, event_id, name, deal_text, contact, season_deal)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [ev.organizer_id, ev.organizer_id ? null : req.params.id, brand.name.slice(0, 120),
        v.deal_text ?? null, v.contact ?? null, v.season_deal ?? null])).rows[0].id;
    await B.linkRow(pool, id, brand.id);
    if (tier) {
      await pool.query(
        `INSERT INTO event_sponsors (event_id, sponsor_id, tier, sort)
         SELECT $1, $2, $3, COALESCE(MAX(sort), -1) + 1 FROM event_sponsors WHERE event_id = $1`, [req.params.id, id, tier]);
    }
    await audit(req, 'show.sponsor.create', 'event', req.params.id, { sponsor_id: id, brand_id: brand.id, new_brand: !brandId, name: brand.name, tier });
    res.status(201).json({ data: { id, brand_id: brand.id } });
  }));

  // Rename, new website or new logo (multipart). remove_logo=1 drops the logo.
  // On a row linked to a brand these change the brand (and so every show
  // using it), only while this organiser is the brand's only user and the
  // brand has no account of its own. Deal fields are always the row's own.
  both(app, 'patch', '/shows/:id/sponsors/:sponsorId', 'event', asyncH(async (req, res) => {
    await readLogo(req, res);
    await ownSponsor(req.params.id, req.params.sponsorId);
    const v = P.cleanSponsor(req.body);
    const mime = await P.checkLogo(req.file);
    const dropLogo = !mime && req.body?.remove_logo === '1';
    const row = await libraryRow(req.params.id, req.params.sponsorId);
    const brandPart = Object.fromEntries(Object.entries(v).filter(([k]) => BRAND_FIELDS.includes(k)));
    const rowPart = Object.fromEntries(Object.entries(v).filter(([k]) => !BRAND_FIELDS.includes(k)));
    let brandWrite = false;
    if (row.brand_id) {
      brandWrite = Object.entries(brandPart).some(([k, x]) => (x ?? null) !== (row[k] ?? null)) || !!mime || dropLogo;
      const locked = brandWrite && B.organiserEditError({ id: row.brand_id, name: row.brand_name, kind: row.brand_kind, user_id: row.brand_user_id }, row.brand_others);
      if (locked) throw refuse(409, locked);
    }
    const target = row.brand_id ? rowPart : v;
    const sets = Object.keys(target).map((k, i) => `${k} = $${i + 2}`);
    const vals = Object.values(target);
    if (!row.brand_id) {
      if (mime) { sets.push(`logo = $${vals.length + 2}`, `logo_mime = $${vals.length + 3}`, 'logo_updated_at = NOW()'); vals.push(req.file.buffer, mime); }
      else if (dropLogo) sets.push('logo = NULL', 'logo_mime = NULL', 'logo_updated_at = NULL');
    }
    if (!sets.length && !brandWrite) throw refuse(400, 'Nothing to change');
    if (sets.length) await pool.query(`UPDATE show_sponsors SET ${sets.join(', ')} WHERE id = $1`, [req.params.sponsorId, ...vals]);
    if (brandWrite) await B.updateBrand(pool, row.brand_id, { ...brandPart, logo: mime ? { buffer: req.file.buffer, mime } : dropLogo ? null : undefined });
    await audit(req, 'show.sponsor.update', 'event', req.params.id, { sponsor_id: req.params.sponsorId, brand_id: row.brand_id || null, ...v, logo: !!mime });
    res.json({ data: { ok: true } });
  }));

  // Ask the brand to run its own profile: an email to that address, accepted
  // from the account page by a member with that verified email.
  both(app, 'post', '/shows/:id/sponsors/:sponsorId/invite', 'event', asyncH(async (req, res) => {
    await ownSponsor(req.params.id, req.params.sponsorId);
    if (await throttled(pool, `${req.authUser.id}`, 'brand-invite', INVITES_PER_DAY, DAY_MS)) throw refuse(429, 'Too many invites today, try again tomorrow');
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
    if (!EMAIL_RE.test(email)) throw refuse(400, 'Enter the email address of someone at the brand');
    const row = await libraryRow(req.params.id, req.params.sponsorId);
    if (!row.brand_id) throw refuse(409, 'This logo is not linked to a brand yet. Ask an admin to link it.');
    if (row.brand_user_id || row.brand_kind === 'official') throw refuse(409, `${row.brand_name} already runs its own profile`);
    await pool.query(`UPDATE brand_invites SET status = 'cancelled', decided_at = NOW() WHERE sponsor_id = $1 AND status = 'pending'`, [row.brand_id]);
    await pool.query('INSERT INTO brand_invites (sponsor_id, email, invited_by, event_id) VALUES ($1, $2, $3, $4)',
      [row.brand_id, email, req.authUser.id, req.params.id]);
    const ev = (await pool.query('SELECT name FROM events WHERE id = $1', [req.params.id])).rows[0];
    const base = pickEntryBase((req.headers.origin || req.headers.referer) || '', { webOrigins: WEB_ORIGINS, appUrl: APP_URL });
    await mail({ to: email, subject: `Run ${row.brand_name}'s profile on EQIndex`, lines: [
      `${req.authUser.name || 'An organiser'} added ${row.brand_name} as a sponsor of ${ev?.name || 'their show'} and invites you to run the brand's profile.`,
      'Your name, logo and about line then show the same on every show and on EQMarket, and you change them in one place.',
      `Sign in or sign up with this email address (${email}), then accept the invite on your account page within ${B.INVITE_DAYS} days:`,
      `${base}/account`] });
    await audit(req, 'show.sponsor.invite', 'event', req.params.id, { brand_id: row.brand_id });
    res.status(201).json({ data: { ok: true } });
  }));

  // Take a sponsor out of the library. Past shows keep it (it stays on their
  // signed-off results), this show and its classes stop showing it.
  both(app, 'delete', '/shows/:id/sponsors/:sponsorId', 'event', asyncH(async (req, res) => {
    await ownSponsor(req.params.id, req.params.sponsorId);
    await pool.query('UPDATE show_sponsors SET active = FALSE WHERE id = $1', [req.params.sponsorId]);
    await pool.query('DELETE FROM event_sponsors WHERE event_id = $1 AND sponsor_id = $2', [req.params.id, req.params.sponsorId]);
    await pool.query(`UPDATE live_classes SET sponsor_id = NULL WHERE event_id = $1 AND sponsor_id = $2 AND status <> 'official'`, [req.params.id, req.params.sponsorId]);
    await audit(req, 'show.sponsor.remove', 'event', req.params.id, { sponsor_id: req.params.sponsorId });
    res.json({ data: { ok: true } });
  }));

  // The show's sponsors and their levels, in display order (replaces the list).
  both(app, 'put', '/shows/:id/sponsor-list', 'event', asyncH(async (req, res) => {
    const list = P.cleanSponsorList(req.body?.list);
    for (const x of list) await ownSponsor(req.params.id, x.sponsor_id);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM event_sponsors WHERE event_id = $1', [req.params.id]);
      for (const x of list) {
        await client.query('INSERT INTO event_sponsors (event_id, sponsor_id, tier, sort) VALUES ($1,$2,$3,$4)', [req.params.id, x.sponsor_id, x.tier, x.sort]);
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    await audit(req, 'show.sponsor.list', 'event', req.params.id, { sponsors: list.length });
    res.json({ data: { ok: true } });
  }));
};
