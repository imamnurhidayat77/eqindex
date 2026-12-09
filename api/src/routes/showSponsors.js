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

const refuse = (status, message) => Object.assign(new Error(message), { status });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: P.MAX_LOGO_BYTES, files: 1 } });
const readLogo = (req, res) => new Promise((ok, no) => upload.single('logo')(req, res, (e) => {
  if (e?.code === 'LIMIT_FILE_SIZE') return no(refuse(400, 'Logo is too big, keep it under 500 KB'));
  return e ? no(e) : ok();
}));

async function library(eventId) {
  const { rows } = await pool.query(
    `SELECT s.id, s.name, s.link_url, s.deal_text, s.contact, s.about, s.season_deal, s.logo IS NOT NULL AS has_logo, s.logo_updated_at FROM show_sponsors s
      WHERE ${P.LIBRARY_WHERE} ORDER BY lower(s.name)`, [eventId]);
  return rows.map((s) => ({ id: s.id, name: s.name, link_url: s.link_url, deal_text: s.deal_text, contact: s.contact,
    about: s.about, season_deal: s.season_deal, logo_url: P.logoUrl(s) }));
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

  // New sponsor in the library (multipart: name, link_url, logo, tier = add to this show too).
  both(app, 'post', '/shows/:id/sponsors', 'event', asyncH(async (req, res) => {
    await readLogo(req, res);
    const v = P.cleanSponsor(req.body, { create: true });
    const mime = await P.checkLogo(req.file);
    const ev = (await pool.query('SELECT organizer_id FROM events WHERE id = $1', [req.params.id])).rows[0];
    const tier = P.TIERS.includes(req.body?.tier) ? req.body.tier : null;
    const id = (await pool.query(
      `INSERT INTO show_sponsors (organizer_id, event_id, name, link_url, logo, logo_mime, logo_updated_at, deal_text, contact, about, season_deal)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $5::BYTEA IS NULL THEN NULL ELSE NOW() END, $7, $8, $9, $10) RETURNING id`,
      [ev.organizer_id, ev.organizer_id ? null : req.params.id, v.name, v.link_url ?? null, mime ? req.file.buffer : null, mime,
        v.deal_text ?? null, v.contact ?? null, v.about ?? null, v.season_deal ?? null])).rows[0].id;
    if (tier) {
      await pool.query(
        `INSERT INTO event_sponsors (event_id, sponsor_id, tier, sort)
         SELECT $1, $2, $3, COALESCE(MAX(sort), -1) + 1 FROM event_sponsors WHERE event_id = $1`, [req.params.id, id, tier]);
    }
    await audit(req, 'show.sponsor.create', 'event', req.params.id, { sponsor_id: id, name: v.name, tier });
    res.status(201).json({ data: { id } });
  }));

  // Rename, new website or new logo (multipart). remove_logo=1 drops the logo.
  both(app, 'patch', '/shows/:id/sponsors/:sponsorId', 'event', asyncH(async (req, res) => {
    await readLogo(req, res);
    await ownSponsor(req.params.id, req.params.sponsorId);
    const v = P.cleanSponsor(req.body);
    const mime = await P.checkLogo(req.file);
    const sets = Object.keys(v).map((k, i) => `${k} = $${i + 2}`);
    const vals = Object.values(v);
    if (mime) { sets.push(`logo = $${vals.length + 2}`, `logo_mime = $${vals.length + 3}`, 'logo_updated_at = NOW()'); vals.push(req.file.buffer, mime); }
    else if (req.body?.remove_logo === '1') sets.push('logo = NULL', 'logo_mime = NULL', 'logo_updated_at = NULL');
    if (!sets.length) throw refuse(400, 'Nothing to change');
    await pool.query(`UPDATE show_sponsors SET ${sets.join(', ')} WHERE id = $1`, [req.params.sponsorId, ...vals]);
    await audit(req, 'show.sponsor.update', 'event', req.params.id, { sponsor_id: req.params.sponsorId, ...v, logo: !!mime });
    res.json({ data: { ok: true } });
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
