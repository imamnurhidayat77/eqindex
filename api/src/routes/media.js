const express = require('express');
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { EMAIL_RE, needRole } = require('../lib/auth');
const { canActAs, hasRole } = require('../lib/roles');
const { throttled } = require('../lib/ratelimit');
const { audit } = require('../lib/audit');
const { recordPurchaseSplit, markPurchasesPaid, reserveBalance, releaseHold, expireHolds, cappedSponsorDiscount, SPONSOR_BUDGET_LIVE_SQL, notOwnSponsorSql, PHOTO_BUDGET_LEFT_SQL, reserveSponsorDiscounts, reversePurchase, getRates, recordStripeFee, STRIPE_FEE_SQL, STRIPE_FEE_ESTIMATED_SQL, photographerNetCents } = require('../lib/wallet');
const { resolveId } = require('../lib/resolve');
const { sendMail } = require('../lib/mailer');
const { notifyPurchases, notifyReelUpdated } = require('../lib/orderNotify');
const { notifyVolunteer } = require('../lib/volunteerNotify');
const { VOLUNTEERS_SQL, groupVolunteers } = require('../lib/showHelp');
const { alertAdminsToReview } = require('../lib/organizerNotify');
const { rankEventMatches, nameTokens, MATCH_DAYS } = require('../lib/eventMatch');
const { reelMediaError } = require('../lib/reelOrders');
const { APP_URL } = require('../config');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const mediaStore = require('../lib/mediaStore');
const { BAKE_REV, HIDE_NAMES } = require('../lib/logoBake');
const { cursorTsSql, readCursor, keysetCond, keysetPage, likeTerm } = require('../lib/http');

const stripe = () => {
  if (!process.env.STRIPE_SECRET_KEY) {
    const err = new Error('checkout unavailable — payments not configured yet');
    err.status = 503;
    throw err;
  }
  return require('stripe')(process.env.STRIPE_SECRET_KEY);
};

// Photo platform P1: upload + renditions + assisted tagging + review queue.
// See docs/PHOTO_PLATFORM_PLAN.md §4–§5.

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 20 },
});

const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const REEL_MIMES = ['video/mp4', 'video/quicktime', 'video/webm'];

// Server-side gallery search: horse, rider, event, other people in frame
// (and class where the query joins classes as c). Returns null for no term.
function mediaSearchCond(raw, params, withClass = false) {
  const term = likeTerm(raw);
  if (!term) return null;
  params.push(term);
  const n = `$${params.length}`;
  return `(h.name ILIKE ${n} OR r.name ILIKE ${n} OR e.name ILIKE ${n} OR m.other_people ILIKE ${n}${withClass ? ` OR c.name ILIKE ${n}` : ''})`;
}

// Shared by paged media lists: 400 on a malformed cursor, else the WHERE
// fragment (or nothing on page 1).
function pushCursor(req, res, conds, params) {
  const cursor = readCursor(req.query.cursor);
  if (cursor === false) { res.status(400).json({ error: 'bad cursor' }); return false; }
  if (cursor) conds.push(keysetCond('m.created_at', 'm.id', cursor, params));
  return true;
}

const escXml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Brand tile for community moments (free, never for sale): every public
// upload carries Boss Media branding, so sponsor reposts stay attributable.
const COMMUNITY_BRAND = '© Boss Media';
// A draft approved for publish is hidden from the review queue while it is
// branded. Reel branding can wait ~10 min for transcoding, so a queue mark
// older than this means the job died (e.g. restart) and the row comes back.
const BRAND_STALE_INTERVAL = '45 minutes';
const NOT_BRANDING_SQL =
  `(m.brand_queued_at IS NULL OR m.brand_queued_at < NOW() - INTERVAL '${BRAND_STALE_INTERVAL}')`;
const BRAND_ERROR_MAX = 300;
const BRANDED_RETRY_AFTER_S = 300;
const COMMUNITY_SOURCES = ['email', 'admin', 'web'];
const SPONSOR_REPOST_TIER = 'sponsor-repost';
const SPONSOR_REPOST_ROLES = ['SPONSOR', 'ADMIN'];

// Sponsor repost is the community-only licence and only sponsor accounts
// pay for it. Returns a user-facing reason to refuse, or null.
function sponsorRepostRefusal(tierId, row, authUser) {
  if (tierId !== SPONSOR_REPOST_TIER) return null;
  if (!COMMUNITY_SOURCES.includes(row.source)) return 'The sponsor repost licence applies to Raws only.';
  if (!authUser || !SPONSOR_REPOST_ROLES.some((r) => hasRole(authUser, r))) {
    return 'The sponsor repost licence is for sponsor accounts only.';
  }
  return null;
}

// A studio photo or reel can never default to the community-only licence.
function licenseDefaultRefusal(tierId, source) {
  if (tierId !== SPONSOR_REPOST_TIER || COMMUNITY_SOURCES.includes(source)) return null;
  return 'The sponsor repost licence can only be the default for Raws.';
}

// The public tier list hides the community-only sponsor repost licence so no
// studio buy box can offer it; community moment pages ask with ?for=community.
function publicTierFilter(forQuery) {
  return forQuery === 'community' ? '' : ` AND id <> '${SPONSOR_REPOST_TIER}'`;
}

// Brand each approved draft, then publish only the ones that branded. A
// brand that throws or returns false never publishes: unbranded community
// content must not go public.
async function brandThenPublish(rows, { brand, publish, fail }) {
  const published = [];
  for (const m of rows) {
    let error = null;
    try {
      if (!(await brand(m))) error = 'branding skipped: original or preview missing';
    } catch (e) {
      error = e?.message || 'branding failed';
    }
    if (error) { await fail(m, error); continue; }
    const row = await publish(m);
    if (row) published.push(row);
  }
  return published;
}
function watermarkSvg(w, h, text) {
  // Proof-gallery standard: diagonal repeat tiles, clearly readable but
  // transparent enough to evaluate the shot — theft-deterrent, not a
  // second subject. Baked into pixels at upload — not strippable.
  // PHOTOS ONLY — reels use watermarkSvgLight.
  const size = Math.max(24, Math.round(Math.min(w, h) / 18));
  return Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">` +
    `<defs><pattern id="wm" width="700" height="240" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">` +
    `<text x="12" y="100" font-family="sans-serif" font-size="${size}" font-weight="bold" fill="white" fill-opacity="0.16">${escXml(text)}</text>` +
    `</pattern></defs><rect width="${w}" height="${h}" fill="url(#wm)"/></svg>`
  );
}

const finalizeReel = require('../lib/reelFinalize');
const { brandCommunityReel } = require('../lib/reelFinalize');
const { ensureBrandedFile, prewarmBrandedFile } = require('../lib/communityBrand');

// QR upload code for venue posters: short, dialable, always carries digits
// (TAKAPO26) so it routes on both the email and web doors.
function buildUploadCodeBase(name, dateStr) {
  const letters = String(name || '').toUpperCase().replace(/[^A-Z]/g, '') || 'SHOW';
  // pg returns DATE columns as Date objects, forms send 'YYYY-MM-DD' —
  // both stringify to something with the year at a known spot.
  const iso = dateStr instanceof Date && !Number.isNaN(dateStr.getTime())
    ? dateStr.toISOString()
    : String(dateStr || '');
  const year = /^\d{4}/.test(iso) ? iso.slice(2, 4) : '';
  return `${letters.slice(0, 5)}${year}`.slice(0, 12);
}

async function mintUploadCode(poolQ, event) {
  const base = buildUploadCodeBase(event.name, event.date_start);
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base}${i}`.slice(0, 12);
    if (!/^(?=.*[0-9])[A-Z0-9]{4,12}$/.test(candidate)) continue;
    const taken = await poolQ.query(
      'SELECT 1 FROM events WHERE UPPER(upload_code) = $1 AND id <> $2', [candidate, event.id]);
    if (!taken.rows.length) return candidate;
  }
  return `${base}${Math.random().toString(36).slice(2, 5).toUpperCase()}`.replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

async function activePhotographer(poolQ, id) {
  if (id) {
    const r = await poolQ.query('SELECT * FROM photographers WHERE id = $1 AND is_active', [id]);
    if (r.rows.length) return r.rows[0];
    const err = new Error('photographer not found or inactive');
    err.status = 404;
    throw err;
  }
  const r = await poolQ.query('SELECT * FROM photographers WHERE is_active ORDER BY created_at LIMIT 1');
  if (!r.rows.length) {
    const err = new Error('no active photographer (seed one first)');
    err.status = 409;
    throw err;
  }
  return r.rows[0];
}

// Ownership guard: a client-supplied photographer_id for SOMEONE ELSE is
// rejected. ADMIN keeps the legacy behavior (explicit id, else first
// active); anyone else is bound to their own linked profile.
async function ownPhotographer(poolQ, authUser, requestedId) {
  if (!authUser) return activePhotographer(poolQ, requestedId || null);
  if (authUser.role === 'ADMIN') {
    if (requestedId) return activePhotographer(poolQ, requestedId);
    // An admin who also shoots (Boss Media) acts as their own linked profile,
    // never "the oldest active photographer", which may be someone else.
    const mine = await poolQ.query(
      'SELECT * FROM photographers WHERE user_id = $1 AND is_active ORDER BY created_at LIMIT 1', [authUser.id]);
    return mine.rows[0] || activePhotographer(poolQ, null);
  }
  const own = await poolQ.query(
    'SELECT * FROM photographers WHERE user_id = $1 AND is_active', [authUser.id]);
  if (!own.rows.length) {
    const err = new Error('no photographer profile — ask an admin to link your account');
    err.status = 403; throw err;
  }
  if (requestedId && String(requestedId) !== String(own.rows[0].id)) {
    const err = new Error('cannot act as another photographer');
    err.status = 403; throw err;
  }
  return own.rows[0];
}

// Row-level ownership for reads/mutations: non-ADMIN photographers only
// touch their own rows (ADMIN → null = unscoped). Missing profile is 403.
// True when authUser may change this pricing row: ADMIN always, a
// photographer only their own. Missing rows read as "not yours".
const PRICING_TABLES = ['packages', 'credit_packs'];
async function ownsPricingRow(table, id, authUser) {
  if (!PRICING_TABLES.includes(table)) throw new Error('unknown pricing table');
  const own = await ownPhotographerId(pool, authUser);
  if (!own) return true;
  const { rows } = await pool.query(`SELECT photographer_id FROM ${table} WHERE id = $1`, [id]);
  return !!rows.length && rows[0].photographer_id === own;
}

async function ownPhotographerId(poolQ, authUser) {
  if (!authUser || authUser.role === 'ADMIN') return null;
  const { rows } = await poolQ.query(
    'SELECT id FROM photographers WHERE user_id = $1 AND is_active', [authUser.id]);
  if (!rows.length) {
    const err = new Error('no photographer profile — ask an admin to link your account');
    err.status = 403; throw err;
  }
  return rows[0].id;
}

module.exports = function mountMediaRoutes(app) {
  // ---- Upload batch (photos get 3 renditions; reels store original only) ----
  app.post('/admin/media/upload', needRole('PHOTOGRAPHER'), upload.array('files', 20), asyncH(async (req, res) => {
    const photographer = await ownPhotographer(pool, req.authUser, req.body?.photographer_id);
    const eventId = req.body?.event_id || null;
    if (eventId) {
      const ev = await pool.query('SELECT id FROM events WHERE id = $1', [eventId]);
      if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
    }
    if (!req.files?.length) return res.status(400).json({ error: 'need files[] (multipart, ≤15MB each, ≤20)' });
    const { fileTypeFromBuffer } = await import('file-type');
    const out = [];
    for (const f of req.files) {
      const isPhoto = PHOTO_MIMES.includes(f.mimetype);
      const isReel = REEL_MIMES.includes(f.mimetype);
      if (!isPhoto && !isReel) {
        out.push({ file: f.originalname, ok: false, error: `unsupported type ${f.mimetype}` });
        continue;
      }
      // Never trust the client MIME/extension: sniff the real magic bytes.
      const detected = await fileTypeFromBuffer(f.buffer).catch(() => null);
      const real = detected?.mime || '';
      if (isPhoto && !real.startsWith('image/')) {
        out.push({ file: f.originalname, ok: false, error: 'file is not a real image' });
        continue;
      }
      if (isReel && !real.startsWith('video/')) {
        out.push({ file: f.originalname, ok: false, error: 'file is not a real video' });
        continue;
      }
      const kind = isPhoto ? 'photo' : 'reel';
      // Extension allowlist (filename can carry ../%2f): prefer the sniffed
      // type, fall back to the claimed name, always alphanumerics.
      const ext = ((detected?.ext || f.originalname.split('.').pop() || (isPhoto ? 'jpg' : 'mp4'))
        .toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 8) || (isPhoto ? 'jpg' : 'mp4'));
      const { rows } = await pool.query(
        `INSERT INTO media (photographer_id, event_id, kind, status) VALUES ($1, $2, $3, 'draft') RETURNING id`,
        [photographer.id, eventId, kind]
      );
      const id = rows[0].id;
      try {
        const origKey = mediaStore.keyFor('originals', eventId, id, ext, photographer.name);
        // Store under the sniffed MIME, never the client-claimed one.
        await mediaStore.putBuffer(origKey, f.buffer, detected.mime);
        const patch = { storage_key: origKey };
        if (isPhoto) {
          const meta = await sharp(f.buffer).metadata();
          // Display sizes are deliberately NOT HD: the 1024px preview is
          // enough to judge sharpness/expression (what sells), not to print.
          // Originals never go public — only via paid signed URLs.
          const pvW = 1024;
          const pvH = Math.round(pvW * (meta.height || 1000) / (meta.width || 1600));
          const wm = watermarkSvg(pvW, pvH, `© ${photographer.name}`);
          const thumb = await sharp(f.buffer).rotate().resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
          const preview = await sharp(f.buffer).rotate().resize({ width: pvW, withoutEnlargement: true })
            .composite([{ input: wm, blend: 'over' }]).jpeg({ quality: 68 }).toBuffer();
          patch.thumb_key = mediaStore.keyFor('thumbs', eventId, id, 'jpg', photographer.name);
          patch.preview_key = mediaStore.keyFor('previews', eventId, id, 'jpg', photographer.name);
          await mediaStore.putBuffer(patch.thumb_key, thumb, 'image/jpeg');
          await mediaStore.putBuffer(patch.preview_key, preview, 'image/jpeg');
          patch.width = meta.width || null;
          patch.height = meta.height || null;
        }
        const cols = Object.keys(patch);
        await pool.query(
          `UPDATE media SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [id, ...cols.map((c) => patch[c])]
        );
        audit(req, 'media.upload', 'media', id, { file: f.originalname, kind, event_id: eventId });
        out.push({ file: f.originalname, ok: true, id, kind });
      } catch (e) {
        await pool.query(`UPDATE media SET status = 'archived' WHERE id = $1`, [id]);
        out.push({ file: f.originalname, ok: false, error: e.message });
      }
    }
    res.status(201).json({ data: out });
  }));

  // ---- Direct video upload (P2B): browser -> R2 -> finalize ----
  // Photos keep the multipart path above. Videos bypass the API/proxy
  // entirely (Vercel proxy ~30s limit can't carry 50–200MB): the browser
  // PUTs bytes straight to R2, then calls finalize, which streams the object
  // back through ffmpeg (never fully buffered) and renders poster + teaser.
  // DEPLOY: R2 bucket needs a CORS rule allowing PUT from the web origin.
  const REEL_MAX_BYTES = 200 * 1024 * 1024;

  app.post('/admin/media/upload-url', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const b = req.body || {};
    const mimetype = String(b.mimetype || '');
    if (!REEL_MIMES.includes(mimetype)) {
      return res.status(400).json({ error: 'upload-url is for video only (mp4/mov/webm)' });
    }
    const size = Number(b.size_bytes);
    if (!Number.isFinite(size) || size <= 0 || size > REEL_MAX_BYTES) {
      return res.status(400).json({ error: 'size_bytes must be 1–200MB' });
    }
    const photographer = await ownPhotographer(pool, req.authUser, b.photographer_id);
    let eventId = null;
    if (b.event_id) {
      const ev = await pool.query('SELECT id FROM events WHERE id = $1', [String(b.event_id)]);
      if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
      eventId = String(b.event_id);
    }
    // Extension allowlist (same as the multipart path): filenames can
    // carry ../%2f — never let them shape the storage key.
    const ext = ((String(b.filename || 'video.mp4').split('.').pop() || 'mp4')
      .toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 8)) || 'mp4';
    const { rows } = await pool.query(
      `INSERT INTO media (photographer_id, event_id, kind, status) VALUES ($1, $2, 'reel', 'draft') RETURNING id`,
      [photographer.id, eventId]
    );
    const id = rows[0].id;
    const origKey = mediaStore.keyFor('originals', eventId, id, ext, photographer.name);
    await pool.query('UPDATE media SET storage_key = $2 WHERE id = $1', [id, origKey]);
    const uploadUrl = await mediaStore.presignedPutUrl(origKey, mimetype);
    audit(req, 'media.upload-url', 'media', id, { mimetype, size_bytes: size });
    res.status(201).json({ data: { media_id: id, upload_url: uploadUrl, max_bytes: REEL_MAX_BYTES } });
  }));

  // NOTE: static sub-paths must be registered BEFORE '/admin/media/:id',
  // otherwise Express matches ":id" first ("stats" is not a UUID).
  // Library counts for the studio overview; sales numbers live in /admin/sales/summary.
  app.get('/admin/media/stats', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const own = await ownPhotographerId(pool, req.authUser);
    const { rows } = await pool.query(
      `SELECT COUNT(*)::INT AS assets,
          COUNT(*) FILTER (WHERE status = 'published')::INT AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::INT AS drafts,
          -- same rule as GET /admin/media?untagged=1 so the overview link matches the list
          COUNT(*) FILTER (WHERE horse_id IS NULL OR rider_id IS NULL)::INT AS untagged
        FROM media
        WHERE COALESCE(source, 'studio') = 'studio' ${own ? 'AND photographer_id = $1' : ''}`,
      own ? [own] : []
    );
    res.json({ data: rows[0] });
  }));

  // Single admin media row (finalize polling target).
  app.get('/admin/media/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT m.*, c.name AS class_name FROM media m LEFT JOIN classes c ON c.id = m.class_id WHERE m.id = $1`,
      [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'media not found' });
    const r = rows[0];
    const ownGet = await ownPhotographerId(pool, req.authUser);
    if (ownGet && r.photographer_id !== ownGet) return res.status(404).json({ error: 'media not found' });
    try {
      if (r.preview_key) r.preview_url = mediaStore.publicUrlOrPassthrough(r.preview_key);
      if (r.thumb_key) r.thumb_url = mediaStore.publicUrlOrPassthrough(r.thumb_key);
    } catch { /* R2 public base unconfigured */ }
    res.json({ data: r });
  }));

  // Render poster + watermarked teaser for an uploaded reel. Returns 202
  // immediately and works in the background (transcodes take minutes — far
  // beyond any proxy timeout); the upload page polls GET /admin/media/:id
  // until thumb_key appears. Safe to retry: skips when already done.
  app.post('/admin/media/:id/finalize', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM media WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'media not found' });
    const ownFin = await ownPhotographerId(pool, req.authUser);
    if (ownFin && rows[0].photographer_id !== ownFin) return res.status(404).json({ error: 'media not found' });
    const m = rows[0];
    if (m.kind !== 'reel') return res.status(400).json({ error: 'finalize is for reels only' });
    if (m.thumb_key && m.preview_key) return res.status(200).json({ data: { media_id: m.id, done: true } });
    if (!m.storage_key) return res.status(409).json({ error: 'no uploaded original yet (PUT to the upload URL first)' });
    const head = await mediaStore.headKey(m.storage_key).catch(() => null);
    if (!head) return res.status(409).json({ error: 'original not found in storage yet' });
    if (head.size > REEL_MAX_BYTES) return res.status(413).json({ error: 'file exceeds 200MB' });
    setImmediate(() => finalizeReel(m.id).catch((e) => console.error('[finalize] failed:', e.message)));
    res.status(202).json({ data: { media_id: m.id, processing: true } });
  }));

  // Re-render previews with current branding (baked previews can't restyle
  // themselves — this re-renders from stored originals). Studio photos get
  // their © photographer tile; community photos/reels get © Boss Media.
  // This is also the archive rebrand for pre-brand community rows.
  // Returns 202 and works in the background. Safe to retry: overwrites the
  // same preview_key, never touches originals.
  app.post('/admin/media/rewatermark', needRole('ADMIN'), asyncH(async (req, res) => {
    const { event_id } = req.body || {};
    const params = [];
    let scope = '';
    if (event_id) {
      params.push(String(event_id));
      scope = ` AND m.event_id = $${params.length}`;
    }
    const { rows } = await pool.query(
        `SELECT m.id FROM media m
        WHERE m.kind IN ('photo', 'reel') AND m.status = 'published'
          AND m.source IN ('studio', 'email', 'admin', 'web') AND m.storage_key IS NOT NULL${scope}
        ORDER BY m.created_at`,
      params
    );
    const ids = rows.map((r) => r.id);
    setImmediate(() => rewatermarkBatch(ids, event_id || null).catch(
      (e) => console.error('[rewatermark] failed:', e.message)));
    res.status(202).json({ data: { queued: ids.length, event_id: event_id || null } });
  }));

  // Brand one published community photo: re-render its preview from the
  // stored original with the Boss Media tile, overwriting the same
  // preview_key. Studio rows keep their photographer tile — refused here.
  // Used at approve time (background) and for the pre-brand archive.
  async function brandCommunityPhoto(id) {
    const { rows } = await pool.query(
      `SELECT m.* FROM media m WHERE m.id = $1`, [id]);
    const m = rows[0];
    if (!m || m.kind !== 'photo' || !m.storage_key || !m.preview_key) return false;
    if (!['email', 'admin', 'web'].includes(m.source)) return false;
    const s = await mediaStore.getStream(m.storage_key);
    const chunks = [];
    for await (const c of s.stream) chunks.push(c);
    const buf = Buffer.concat(chunks);
    const meta = await sharp(buf).metadata();
    const pvW = 1024;
    const pvH = Math.round(pvW * (meta.height || 1000) / (meta.width || 1600));
    const wm = watermarkSvg(pvW, pvH, COMMUNITY_BRAND);
    const preview = await sharp(buf).rotate().resize({ width: pvW, withoutEnlargement: true })
      .composite([{ input: wm, blend: 'over' }]).jpeg({ quality: 68 }).toBuffer();
    await mediaStore.putBuffer(m.preview_key, preview, 'image/jpeg');
    return true;
  }

  async function rewatermarkBatch(ids, eventId) {
    let ok = 0, skipped = 0, failed = 0;
    for (const id of ids) {
      try {
        const { rows } = await pool.query(
          `SELECT m.*, p.name AS photographer_name FROM media m
            LEFT JOIN photographers p ON p.id = m.photographer_id WHERE m.id = $1`,
          [id]);
        const m = rows[0];
        if (!m || m.status !== 'published' || !m.storage_key || !m.preview_key) {
          skipped++; continue;
        }
        const isCommunity = ['email', 'admin', 'web'].includes(m.source);
        if (m.kind === 'reel') {
          // Studio reels were tiled at finalize; only community reels rebrand.
          if (!isCommunity) { skipped++; continue; }
          if (await brandCommunityReel(id)) ok++; else skipped++;
          continue;
        }
        if (m.kind !== 'photo') { skipped++; continue; }
        if (isCommunity) {
          if (await brandCommunityPhoto(id)) ok++; else skipped++;
          continue;
        }
        const s = await mediaStore.getStream(m.storage_key);
        const chunks = [];
        for await (const c of s.stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        const meta = await sharp(buf).metadata();
        const pvW = 1024;
        const pvH = Math.round(pvW * (meta.height || 1000) / (meta.width || 1600));
        const wm = watermarkSvg(pvW, pvH, `© ${m.photographer_name || 'EQINDEX'}`);
        const preview = await sharp(buf).rotate().resize({ width: pvW, withoutEnlargement: true })
          .composite([{ input: wm, blend: 'over' }]).jpeg({ quality: 68 }).toBuffer();
        await mediaStore.putBuffer(m.preview_key, preview, 'image/jpeg');
        ok++;
      } catch (e) {
        failed++;
        console.error('[rewatermark] photo failed:', id, e.message);
      }
    }
    audit({ authUser: { name: 'job', id: 'rewatermark' }, body: {}, query: {} },
      'media.rewatermark', 'event', eventId || 'all', { ok, skipped, failed });
    console.error(`[rewatermark] done: ok=${ok} skipped=${skipped} failed=${failed}`);
  }

  // ---- Review queue ----
  app.get('/admin/media', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const conds = [], params = [];
    const push = (sql, v) => { params.push(v); conds.push(sql.replace('?', `$${params.length}`)); };
    const ownList = await ownPhotographerId(pool, req.authUser);
    if (ownList) push('m.photographer_id = ?', ownList);
    if (req.query.status) push('m.status = ?', String(req.query.status));
    if (req.query.event_id) push('m.event_id = ?', String(req.query.event_id));
    if (req.query.horse_id) {
      const hid = await resolveId('horses', req.query.horse_id, res);
      if (!hid) return;
      push('m.horse_id = ?', hid);
    }
    if (req.query.rider_id) {
      const rid = await resolveId('riders', req.query.rider_id, res);
      if (!rid) return;
      push('m.rider_id = ?', rid);
    }
    if (req.query.kind) push('m.kind = ?', String(req.query.kind));
    // source=email,admin for the moments history tabs (validated allowlist).
    if (req.query.source) {
      const srcs = String(req.query.source).split(',').map((s) => s.trim())
        .filter((s) => ['studio', 'email', 'web', 'admin'].includes(s));
      if (srcs.length) { params.push(srcs); conds.push(`m.source = ANY($${params.length})`); }
    }
    if (req.query.untagged === '1') conds.push('(m.horse_id IS NULL OR m.rider_id IS NULL)');
    const search = mediaSearchCond(req.query.q, params, true);
    if (search) conds.push(search);
    // Total for the filtered set, first page only (later pages keep it).
    const countWhere = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const countParams = params.slice();
    if (!pushCursor(req, res, conds, params)) return;
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    params.push(limit + 1);
    const total = req.query.cursor ? undefined : (await pool.query(
      `SELECT COUNT(*)::INT AS n FROM media m LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        LEFT JOIN classes c ON c.id = m.class_id ${countWhere}`, countParams)).rows[0].n;
    const { rows: fetched } = await pool.query(
      `SELECT m.*, e.name AS event_name, h.name AS horse, r.name AS rider, c.name AS class_name,
          ${cursorTsSql('m.created_at')}
        FROM media m LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        LEFT JOIN classes c ON c.id = m.class_id
        ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''}
        ORDER BY m.created_at DESC, m.id DESC LIMIT $${params.length}`,
      params
    );
    const { data: rows, next_cursor } = keysetPage(fetched, limit);
    for (const r of rows) {
      try {
        if (r.preview_key) r.preview_url = mediaStore.publicUrlOrPassthrough(r.preview_key);
        if (r.thumb_key) r.thumb_url = mediaStore.publicUrlOrPassthrough(r.thumb_key);
      } catch { /* R2 public base unconfigured — URLs resolve after setup */ }
    }
    res.json({ data: rows, next_cursor, total });
  }));

  app.patch('/admin/media/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const b = req.body || {};
    const ownPat = await ownPhotographerId(pool, req.authUser);
    if (ownPat) {
      const owner = await pool.query('SELECT photographer_id FROM media WHERE id = $1', [req.params.id]);
      if (!owner.rows.length || owner.rows[0].photographer_id !== ownPat) {
        return res.status(404).json({ error: 'media not found' });
      }
    }
    const sets = [], vals = [];
    let brandFirst = false;
    // $1 is the media id (params are [id, ...vals]), so columns start at $2.
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length + 1}`); };
    if (b.event_id !== undefined) {
      if (b.event_id) {
        const ev = await pool.query('SELECT id FROM events WHERE id = $1', [b.event_id]);
        if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
      }
      set('event_id', b.event_id || null);
    }
    if (b.class_id !== undefined) set('class_id', b.class_id || null);
    if (b.horse_id !== undefined) {
      set('horse_id', b.horse_id ? await resolveId('horses', b.horse_id, res) : null);
      if (b.horse_id && !vals[vals.length - 1]) return;
    }
    if (b.rider_id !== undefined) {
      set('rider_id', b.rider_id ? await resolveId('riders', b.rider_id, res) : null);
      if (b.rider_id && !vals[vals.length - 1]) return;
    }
    // Free-text tag for people who are neither horse nor rider
    // (judges, volunteers, crew). Display + search only.
    if (b.other_people !== undefined) {
      set('other_people', String(b.other_people || '').trim().slice(0, 200) || null);
    }
    // Per-photo price overrides are retired (migration 059, tier-only
    // pricing) — silently ignore legacy clients still sending the field.
    if (b.license_default === SPONSOR_REPOST_TIER) {
      const src = await pool.query('SELECT source FROM media WHERE id = $1', [req.params.id]);
      const refusal = licenseDefaultRefusal(b.license_default, src.rows[0]?.source);
      if (refusal) return res.status(400).json({ error: refusal });
    }
    if (b.license_default !== undefined) set('license_default', b.license_default || null);
    if (b.moment !== undefined) {
      if (b.moment !== null && !['win', 'clear', 'debut', 'pb'].includes(b.moment)) {
        return res.status(400).json({ error: 'moment must be win|clear|debut|pb' });
      }
      set('moment', b.moment);
    }
    if (b.status !== undefined) {
      if (!['draft', 'published', 'archived'].includes(b.status)) {
        return res.status(400).json({ error: 'status must be draft|published|archived' });
      }
      if (b.status === 'published') {
        const cur = await pool.query('SELECT event_id, source, status FROM media WHERE id = $1', [req.params.id]);
        const evId = b.event_id !== undefined ? (b.event_id || null) : cur.rows[0]?.event_id;
        if (!evId) return res.status(409).json({ error: 'publish needs an event (publish-gate)' });
        // Community rows never go live straight from here: they queue for
        // branding and publishAfterBrand makes them live once branded.
        brandFirst = COMMUNITY_SOURCES.includes(cur.rows[0]?.source) && cur.rows[0]?.status !== 'published';
      }
      if (brandFirst) {
        set('status', 'draft');
        set('brand_queued_at', new Date());
        set('brand_error', null);
      } else {
        set('status', b.status);
      }
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    const { rows } = await pool.query(
      `UPDATE media SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [req.params.id, ...vals]);
    if (!rows.length) return res.status(404).json({ error: 'media not found' });
    audit(req, 'media.edit', 'media', req.params.id, { fields: sets.map((s) => s.split(' = ')[0]) });
    const final = rows[0];
    if (brandFirst) {
      setImmediate(() => publishAfterBrand([final], [final.source_ref]).catch(
        (e) => console.error('[moments.publish] failed:', e.message)));
    }
    // Publish side-effects (P1b): auto-packages absorb newly published photos
    // (Sportograf-style post-purchase matching), buyers + watchers get one
    // digested in-app notification each (never one row per photo).
    if (final.status === 'published') {
      try {
        await refreshAutoPackages(pool, final);
        if (b.status === 'published') {
          await notifyPublish(pool, final);
        }
      } catch (e) { console.error('[media.publish-hook] non-fatal:', e.message); }
    }
    res.json({ data: rows[0] });
  }));

  // ---- Community moments review queue (P3; ADMIN only) ----
  // Intakes awaiting human review with their draft photos. Admin publishes
  // (tags optional — untagged publishes notify nobody, see notifyPublish)
  // or rejects with a reason that is emailed to the sender.
  app.get('/admin/moments', needRole('ADMIN'), asyncH(async (req, res) => {
    const { rows: intakes } = await pool.query(
      `SELECT i.*, e.name AS event_name,
              COALESCE(s.verified_at IS NOT NULL, FALSE) AS sender_verified
         FROM upload_intakes i
         LEFT JOIN events e ON e.id = i.event_id
         LEFT JOIN upload_senders s ON s.email = i.sender_email
        WHERE i.status IN ('in_review', 'awaiting_verify')
           OR (i.status = 'done' AND EXISTS (
                 SELECT 1 FROM media m
                  WHERE m.source IN ('email', 'web') AND m.source_ref = i.provider_msg_id
                    AND m.status = 'draft' AND ${NOT_BRANDING_SQL}))
        ORDER BY i.created_at DESC LIMIT 100`
    );
    for (const it of intakes) {
      const { rows: photos } = await pool.query(
        `SELECT m.id, m.status, m.kind, m.width, m.height, m.created_at,
                m.horse_id, m.rider_id, m.class_id,
                h.name AS horse, r.name AS rider, c.name AS class_name,
                m.thumb_key, m.preview_key, m.brand_error
           FROM media m
           LEFT JOIN horses h ON h.id = m.horse_id
           LEFT JOIN riders r ON r.id = m.rider_id
           LEFT JOIN classes c ON c.id = m.class_id
           WHERE m.source IN ('email', 'web') AND m.source_ref = $1 AND m.status = 'draft'
             AND ${NOT_BRANDING_SQL}
          ORDER BY m.created_at`,
        [it.provider_msg_id]
      );
      withUrls(photos);
      for (const p of photos) { delete p.thumb_key; delete p.preview_key; }
      // QR web uploads share the intake table — the ref prefix says which door.
      it.origin = String(it.provider_msg_id || '').startsWith('web:') ? 'web' : 'email';
      it.photos = photos;
    }
    // Admin manual uploads have no intake row — group them by batch
    // (source_ref) into the same card shape so one queue serves both doors.
    const { rows: manual } = await pool.query(
      `SELECT m.id, m.status, m.kind, m.width, m.height, m.created_at,
              m.horse_id, m.rider_id, m.class_id, m.source_ref, m.event_id,
              h.name AS horse, r.name AS rider, c.name AS class_name,
              m.thumb_key, m.preview_key, m.brand_error,
              e.name AS event_name, u.name AS uploader_name, u.email AS uploader_email
         FROM media m
         LEFT JOIN horses h ON h.id = m.horse_id
         LEFT JOIN riders r ON r.id = m.rider_id
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN events e ON e.id = m.event_id
         LEFT JOIN users u ON u.id = m.uploader_user_id
        WHERE m.source = 'admin' AND m.status = 'draft' AND ${NOT_BRANDING_SQL}
        ORDER BY m.created_at DESC`
    );
    const batches = new Map();
    withUrls(manual);
    for (const p of manual) {
      delete p.thumb_key; delete p.preview_key;
      if (!batches.has(p.source_ref)) {
        batches.set(p.source_ref, {
          id: `manual:${p.source_ref}`, origin: 'admin',
          sender_email: p.uploader_name || p.uploader_email || 'admin upload',
          sender_verified: true, status: 'in_review', event_id: p.event_id,
          event_name: p.event_name, claimed_rider_name: null, claimed_horse_name: null,
          created_at: p.created_at, photos: [],
        });
      }
      batches.get(p.source_ref).photos.push(p);
    }
    res.json({ data: [...batches.values(), ...intakes] });
  }));

  // Pilot metrics: intake funnel at a glance (received → verified →
  // reviewed). No PII beyond counts.
  app.get('/admin/moments/stats', needRole('ADMIN'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT status, COUNT(*)::INT AS n FROM upload_intakes GROUP BY status`
    );
    const { rows: week } = await pool.query(
      `SELECT COUNT(*)::INT AS received_week,
              COUNT(*) FILTER (WHERE status = 'done')::INT AS done_week
         FROM upload_intakes WHERE created_at > NOW() - INTERVAL '7 days'`
    );
    const { rows: media } = await pool.query(
      `SELECT source, status, COUNT(*)::INT AS n FROM media
        WHERE source IN ('email', 'admin', 'web') GROUP BY source, status`
    );
    const { rows: senders } = await pool.query(
      `SELECT COUNT(*)::INT AS senders, COUNT(*) FILTER (WHERE verified_at IS NOT NULL)::INT AS verified
         FROM upload_senders`
    );
    res.json({ data: { intakes: rows, week: week[0], media: media, senders: senders[0] } });
  }));

  app.post('/admin/moments/decide', needRole('ADMIN'), asyncH(async (req, res) => {
    const { media_ids, action, reason, horse_id, rider_id, class_id } = req.body || {};
    if (!Array.isArray(media_ids) || !media_ids.length || media_ids.length > 50) {
      return res.status(400).json({ error: 'need media_ids[1..50]' });
    }
    if (action !== 'publish' && action !== 'reject') {
      return res.status(400).json({ error: 'action must be publish|reject' });
    }
    // Bulk applies one tag set — per-photo tweaks go through TagModal instead.
    let horse = null, rider = null, cls = null;
    if (action === 'publish') {
      if (horse_id) { horse = await resolveId('horses', horse_id, res); if (!horse) return; }
      if (rider_id) { rider = await resolveId('riders', rider_id, res); if (!rider) return; }
      if (class_id) {
        const c = await pool.query('SELECT id FROM classes WHERE id = $1', [class_id]);
        if (!c.rows.length) return res.status(404).json({ error: 'class not found' });
        cls = class_id;
      }
    }
    const cleanReason = String(reason || '').trim().slice(0, 500);
    if (action === 'reject' && !cleanReason) {
      return res.status(400).json({ error: 'need a reason — it is emailed to the sender' });
    }
    // Guard triple-lock: community source (any door: email, admin, web) +
    // still draft + never priced, so a bug here can never publish (or sell)
    // the wrong photo.
    // Admin rows have no intake — LEFT JOIN keeps them reviewable.
    const { rows } = await pool.query(
      `SELECT m.*, i.sender_email, m.source_ref AS provider_msg_id, e.name AS event_name
         FROM media m LEFT JOIN upload_intakes i ON i.provider_msg_id = m.source_ref
         LEFT JOIN events e ON e.id = m.event_id
        WHERE m.id = ANY($1) AND m.source IN ('email', 'admin', 'web') AND m.status = 'draft' AND m.price_cents IS NULL
          AND ${NOT_BRANDING_SQL}`,
      [media_ids]
    );
    if (rows.length !== media_ids.length) {
      const found = new Set(rows.map((r) => r.id));
      return res.status(409).json({
        error: 'some photos are not reviewable community drafts',
        missing: media_ids.filter((id) => !found.has(id)),
      });
    }
    const decided = [];
    for (const m of rows) {
      if (action === 'publish') {
        // Approve = tag + queue for branding. The row stays a draft until
        // publishAfterBrand has put Boss Media on it, so nothing goes
        // public unbranded.
        await pool.query(
          `UPDATE media SET horse_id = COALESCE($2, horse_id), rider_id = COALESCE($3, rider_id),
             class_id = COALESCE($4, class_id), brand_queued_at = NOW(), brand_error = NULL
             WHERE id = $1`,
          [m.id, horse, rider, cls]
        );
      } else {
        await pool.query(`UPDATE media SET status = 'archived' WHERE id = $1`, [m.id]);
      }
      decided.push(m.id);
      audit(req, `moments.${action}`, 'media', m.id, { reason: cleanReason || undefined });
    }
    const refs = [...new Set(rows.map((r) => r.provider_msg_id))];
    if (action === 'reject') await closeFinishedIntakes(refs, cleanReason);
    for (const ref of refs) {
      if (action === 'reject') {
        const r0 = rows.find((r) => r.provider_msg_id === ref);
        // Admin-uploaded batches have no sender to email — the admin is
        // looking right at them.
        if (!r0.sender_email) continue;
        const n = rows.filter((r) => r.provider_msg_id === ref).length;
        try {
          const t = require('../lib/emailTemplates').momentsReject({
            eventName: r0.event_name, count: n, reason: cleanReason,
          });
          await sendMail({ to: r0.sender_email, subject: t.subject, text: t.text });
        } catch (e) { console.error('[moments.reject] reply failed:', e.message); }
      }
    }
    if (action === 'publish') {
      // Backgrounded: reels can take minutes to brand, and a slow mail
      // provider must never hold the admin response.
      setImmediate(() => publishAfterBrand(rows, refs).catch(
        (e) => console.error('[moments.publish] failed:', e.message)));
    }
    res.json({ data: { [action === 'publish' ? 'published' : 'rejected']: decided } });
  }));

  // Intakes whose drafts are all decided are done (reject reason kept).
  async function closeFinishedIntakes(refs, reason) {
    for (const ref of refs) {
      const left = await pool.query(
        `SELECT COUNT(*)::INT AS n FROM media
          WHERE source IN ('email', 'web') AND source_ref = $1 AND status = 'draft'`, [ref]);
      if (left.rows[0].n === 0) {
        await pool.query(
          `UPDATE upload_intakes SET status = 'done', error = $2 WHERE provider_msg_id = $1`,
          [ref, reason || null]);
      }
    }
  }

  function brandCommunityMedia(m) {
    if (m.kind === 'photo') return brandCommunityPhoto(m.id);
    if (m.kind === 'reel') return brandCommunityReel(m.id);
    return false;
  }

  // Approved drafts: brand, then publish only what branded. Failures go back
  // to the review queue with brand_error so the admin can retry.
  async function publishAfterBrand(rows, refs) {
    const published = await brandThenPublish(rows, {
      brand: brandCommunityMedia,
      publish: async (m) => {
        const { rows: up } = await pool.query(
          `UPDATE media SET status = 'published', price_cents = NULL, brand_queued_at = NULL
            WHERE id = $1 AND status = 'draft' RETURNING *`, [m.id]);
        if (!up.length) return null;
        prewarmBrandedFile(up[0]);
        // Watchers fire only on tagged photos (notifyPublish no-ops untagged).
        try { await notifyPublish(pool, up[0]); }
        catch (e) { console.error('[moments.publish-hook] non-fatal:', e.message); }
        return up[0];
      },
      fail: async (m, error) => {
        console.error('[moments.brand] failed, kept as draft:', m.id, error);
        await pool.query(
          `UPDATE media SET brand_queued_at = NULL, brand_error = $2 WHERE id = $1`,
          [m.id, String(error).slice(0, BRAND_ERROR_MAX)]);
      },
    });
    await closeFinishedIntakes(refs, null);
    // One batched email per follower for the whole decision.
    if (published.length) await emailMomentFollowers(published);
  }

  // Email followers of the published event/horse/rider: one mail each with a
  // link to the new moments. Best-effort (a failed mail run still leaves the
  // in-app notifications from notifyPublish intact), capped, opt-in aware.
  async function emailMomentFollowers(publishedRows) {
    if (!APP_URL) return;
    const eventIds = [...new Set(publishedRows.map((r) => r.event_id).filter(Boolean))];
    const horseIds = [...new Set(publishedRows.map((r) => r.horse_id).filter(Boolean))];
    const riderIds = [...new Set(publishedRows.map((r) => r.rider_id).filter(Boolean))];
    if (!eventIds.length && !horseIds.length && !riderIds.length) return; // untagged: nobody to tell
    const { rows: followers } = await pool.query(
      `SELECT DISTINCT u.email, u.name,
              MAX(CASE WHEN w.entity_type = 'event' THEN e.name END) AS event_name
         FROM watchlist_items w
         JOIN users u ON u.id = w.user_id
         LEFT JOIN alert_prefs ap ON ap.user_id = w.user_id
         LEFT JOIN events e ON e.id = w.entity_id AND w.entity_type = 'event'
        WHERE u.email IS NOT NULL AND COALESCE(ap.new_photos, TRUE)
          AND ((w.entity_type = 'event' AND w.entity_id = ANY($1::UUID[]))
            OR (w.entity_type = 'horse' AND w.entity_id = ANY($2::UUID[]))
            OR (w.entity_type = 'rider' AND w.entity_id = ANY($3::UUID[])))
        LIMIT 500`,
      [eventIds, horseIds, riderIds]
    );
    for (const f of followers) {
      const qp = new URLSearchParams();
      if (eventIds[0]) qp.set('event_id', eventIds[0]);
      try {
        const t = require('../lib/emailTemplates').momentsLive({
          name: f.name, eventName: f.event_name,
          link: `${APP_URL}/raws?${qp}`, forEvent: !!f.event_name,
        });
        await sendMail({ to: f.email, subject: t.subject, text: t.text });
      } catch (e) { console.error('[moments.follow-mail] one failed:', e.message); }
    }
  }

  // Presigned video URL for community moments (ADMIN): same server-friendly
  // split as studio reels — ≤200MB PUTs go straight to R2 and never through
  // the API/proxy, then POST /admin/media/:id/finalize renders poster +
  // teaser (ADMIN bypasses the ownership check there). Photos keep the
  // multipart path below; videos must come through here (multipart rejects
  // them) so one giant upload can't OOM the API.
  app.post('/admin/moments/upload-url', needRole('ADMIN'), asyncH(async (req, res) => {
    const b = req.body || {};
    const mimetype = String(b.mimetype || '');
    if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(mimetype)) {
      return res.status(400).json({ error: 'upload-url is for video only (mp4/mov/webm)' });
    }
    const size = Number(b.size_bytes);
    if (!Number.isFinite(size) || size <= 0 || size > 200 * 1024 * 1024) {
      return res.status(400).json({ error: 'size_bytes must be 1–200MB' });
    }
    const eventId = String(b.event_id || '');
    const ev = await pool.query('SELECT id FROM events WHERE id = $1', [eventId]);
    if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
    const { rows: community } = await pool.query(
      `SELECT * FROM photographers WHERE name = 'Community' AND is_active LIMIT 1`);
    if (!community.length) throw new Error('community photographer missing — run migration 100');
    const ext = ((String(b.filename || 'video.mp4').split('.').pop() || 'mp4')
      .toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 8)) || 'mp4';
    const { rows } = await pool.query(
      `INSERT INTO media (photographer_id, event_id, kind, status, source, source_ref, uploader_user_id)
       VALUES ($1, $2, 'reel', 'draft', 'admin', $3, $4) RETURNING id`,
      [community[0].id, eventId, `manual:${Date.now().toString(36)}`, req.authUser?.id || null]
    );
    const id = rows[0].id;
    const origKey = mediaStore.keyFor('originals', eventId, id, ext, community[0].name);
    await pool.query('UPDATE media SET storage_key = $2 WHERE id = $1', [id, origKey]);
    const uploadUrl = await mediaStore.presignedPutUrl(origKey, mimetype);
    audit(req, 'moments.upload-url', 'media', id, { mimetype, size_bytes: size, event_id: eventId });
    res.status(201).json({ data: { media_id: id, upload_url: uploadUrl, max_bytes: 200 * 1024 * 1024 } });
  }));

  // Admin manual upload for community moments (P-waiting: the no-email
  // fallback — venue staff with files on hand). Deliberately NOT the studio
  // upload path: photographer is always Community, price is always NULL,
  // status always starts draft, and files land in the SAME review queue as
  // email moments (self-approve from there — same bar, no shortcut).
  // Photos only here: video must use upload-url above (multipart would
  // buffer it all in API memory).
  const momentsUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 20 },
  });
  app.post('/admin/moments/upload', needRole('ADMIN'), momentsUpload.array('files', 20), asyncH(async (req, res) => {
    const eventId = req.body?.event_id || null;
    if (!eventId) return res.status(400).json({ error: 'need event_id' });
    const ev = await pool.query('SELECT id, name FROM events WHERE id = $1', [eventId]);
    if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
    if (!req.files?.length) return res.status(400).json({ error: 'need files[] (photos, ≤15MB each, ≤20)' });
    const { rows: community } = await pool.query(
      `SELECT * FROM photographers WHERE name = 'Community' AND is_active LIMIT 1`);
    if (!community.length) throw new Error('community photographer missing — run migration 100');
    const photographer = community[0];
    const { fileTypeFromBuffer } = await import('file-type');
    const out = [];
    for (const f of req.files) {
      const detected = await fileTypeFromBuffer(f.buffer).catch(() => null);
      const real = (detected?.mime || f.mimetype || '').toLowerCase();
      if (!real.startsWith('image/')) {
        out.push({ file: f.originalname, ok: false, error: 'photos only — video goes through the reel flow' });
        continue;
      }
      const ext = ((detected?.ext || String(f.originalname || '').split('.').pop() || 'jpg')
        .toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 8) || 'jpg');
      if (['heic', 'heif'].includes(ext)) {
        out.push({ file: f.originalname, ok: false, error: 'HEIC not readable — resend as JPEG or PNG' });
        continue;
      }
      const { rows } = await pool.query(
        `INSERT INTO media (photographer_id, event_id, kind, status, source, source_ref, uploader_user_id)
         VALUES ($1, $2, 'photo', 'draft', 'admin', $3, $4) RETURNING id`,
        [photographer.id, eventId, `manual:${Date.now().toString(36)}`, req.authUser?.id || null]
      );
      const id = rows[0].id;
      try {
        // Clean preview for community moments (free, never for sale) — no
        // proof watermark tile; originals were always stored clean.
        const origKey = mediaStore.keyFor('originals', eventId, id, ext, photographer.name);
        await mediaStore.putBuffer(origKey, f.buffer, detected.mime);
        const meta = await sharp(f.buffer).metadata();
        const thumb = await sharp(f.buffer).rotate().resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
        const preview = await sharp(f.buffer).rotate().resize({ width: 1024, withoutEnlargement: true })
          .jpeg({ quality: 72 }).toBuffer();
        const thumbKey = mediaStore.keyFor('thumbs', eventId, id, 'jpg', photographer.name);
        const previewKey = mediaStore.keyFor('previews', eventId, id, 'jpg', photographer.name);
        await mediaStore.putBuffer(thumbKey, thumb, 'image/jpeg');
        await mediaStore.putBuffer(previewKey, preview, 'image/jpeg');
        await pool.query(
          `UPDATE media SET storage_key = $2, thumb_key = $3, preview_key = $4, width = $5, height = $6 WHERE id = $1`,
          [id, origKey, thumbKey, previewKey, meta.width || null, meta.height || null]
        );
        audit(req, 'moments.upload', 'media', id, { file: f.originalname, event_id: eventId });
        out.push({ file: f.originalname, ok: true, id });
      } catch (e) {
        await pool.query(`UPDATE media SET status = 'archived' WHERE id = $1`, [id]);
        out.push({ file: f.originalname, ok: false, error: e.message });
      }
    }
    res.status(201).json({ data: out });
  }));

  // Insert a published photo into every matching auto package
  // (same event × same horse and/or same rider, plus whole-event packages
  // with no subject). Idempotent.
  async function refreshAutoPackages(poolQ, media) {
    if (!media.event_id) return [];
    // Community moments never join paid packages (P3 source gate).
    if (media.source && media.source !== 'studio') return [];
    const { rows } = await poolQ.query(
      `SELECT id FROM packages
        WHERE status = 'published' AND auto = true AND event_id = $1
          AND ((horse_id IS NOT NULL AND horse_id = $2)
            OR (rider_id IS NOT NULL AND rider_id = $3)
            OR (horse_id IS NULL AND rider_id IS NULL))`,
      [media.event_id, media.horse_id, media.rider_id]
    );
    for (const p of rows) {
      await poolQ.query(
        'INSERT INTO package_items (package_id, media_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [p.id, media.id]
      );
    }
    return rows.map((r) => r.id);
  }

  // One digested notification per user per ref (upsert): bulk publishing 500
  // photos still yields a single unread row ("N new photos…").
  async function upsertNotif(poolQ, userId, kind, refKey, title, body, link) {
    await poolQ.query(
      `INSERT INTO notifications (user_id, kind, title, body, link, ref_key, count)
        VALUES ($1, $2, $3, $4, $5, $6, 1)
        ON CONFLICT (user_id, kind, ref_key) DO UPDATE SET
          count = notifications.count + 1,
          body = $4 || ' (' || (notifications.count + 1) || ' new)',
          updated_at = NOW(), read_at = NULL`,
      [userId, kind, title, body, link, refKey]
    );
  }

  async function notifyPublish(poolQ, media) {
    // 0. Event followers: everything published at their event (photos AND
    // moments, tagged or not). One collapsing row per event — never one
    // row per photo, no matter how big the batch.
    if (media.event_id) {
      const isMoment = media.source && media.source !== 'studio';
      const ev = await poolQ.query(
        `SELECT DISTINCT w.user_id AS uid FROM watchlist_items w
           LEFT JOIN alert_prefs ap ON ap.user_id = w.user_id
          WHERE COALESCE(ap.new_photos, TRUE)
            AND w.entity_type = 'event' AND w.entity_id = $1`,
        [media.event_id]
      );
      const evLink = isMoment
        ? `/raws?event_id=${media.event_id}`
        : `/photos?event=${media.event_id}`;
      for (const w of ev.rows) {
        await upsertNotif(poolQ, w.uid, 'photos-live', `photos:${media.event_id}:event`,
          isMoment ? 'New Raws at your event' : 'New photos at your event',
          isMoment ? 'Fresh Raws from spectators just published' : 'Fresh photos just published', evLink);
      }
    }
    // 1. Buyers of affected auto packages ("your bundle grew").
    const pkgs = await poolQ.query(
      `SELECT pk.id, pk.title FROM packages pk
        JOIN package_items pi ON pi.package_id = pk.id AND pi.media_id = $1
        WHERE pk.auto = true AND pk.status = 'published'`,
      [media.id]
    );
    for (const pk of pkgs.rows) {
      const buyers = await poolQ.query(
        `SELECT DISTINCT buyer_user_id AS uid FROM purchases
          WHERE status = 'paid' AND package_id = $1 AND buyer_user_id IS NOT NULL`,
        [pk.id]
      );
      for (const b of buyers.rows) {
        await upsertNotif(poolQ, b.uid, 'package-topup', `package:${pk.id}`,
          'New photo in your package', `"${pk.title}" grew by a photo`,
          '/photos/library');
      }
    }
    // 2. Watchers of the horse/rider ("photos are live"), honoring opt-in.
    if (!media.horse_id && !media.rider_id) return;
    const watchers = await poolQ.query(
      `SELECT DISTINCT w.user_id AS uid FROM watchlist_items w
        LEFT JOIN alert_prefs ap ON ap.user_id = w.user_id
        WHERE COALESCE(ap.new_photos, TRUE)
          AND ((w.entity_type = 'horse' AND w.entity_id = $1)
            OR (w.entity_type = 'rider' AND w.entity_id = $2)
            OR (w.entity_type = 'combination'
              AND (($1::UUID IS NOT NULL AND w.horse_id = $1) OR ($2::UUID IS NOT NULL AND w.rider_id = $2))))`,
      [media.horse_id, media.rider_id]
    );
    // Community moments link to their own detail page with their own copy —
    // watchers must never mistake a free moment for a photo for sale.
    const isMoment = media.source && media.source !== 'studio';
    const qp = new URLSearchParams();
    if (media.event_id) qp.set('event', media.event_id);
    if (media.horse_id) qp.set('horse', media.horse_id);
    else if (media.rider_id) qp.set('rider', media.rider_id);
    const link = isMoment ? `/raws/${media.id}` : `/photos?${qp}`;
    const subject = media.horse_id || media.rider_id;
    for (const w of watchers.rows) {
      await upsertNotif(poolQ, w.uid, 'photos-live', `photos:${media.event_id}:${subject}`,
        isMoment ? 'New Raws' : 'New photos of your stable',
        isMoment ? 'Fresh Raws from spectators just published' : 'Fresh photos just published', link);
    }
  }

  // ---- Public catalog (published only; previews/thumbs are CDN-public) ----
  // Classes of one event for the studio tag picker (photographers tag
  // photos; admins pass needRole too). Optional tag — photos work without it.
  app.get('/api/event-classes', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    if (!UUID_RE.test(String(req.query.event_id || ''))) return res.status(400).json({ error: 'need ?event_id=' });
    const { rows } = await pool.query(
      'SELECT id, name, class_date, height_cm FROM classes WHERE event_id = $1 ORDER BY class_date NULLS LAST, name',
      [req.query.event_id]);
    res.json({ data: rows });
  }));

  // License tiers with prices (public by design — buyers pick one, Sportfot-style).
  // Hidden tiers (admin Pricing) are excluded — buyers can't pick or pay them.
  app.get('/api/license-tiers', asyncH(async (req, res) => {
    const kind = String(req.query.kind || '');
    const params = [];
    let kindFilter = '';
    if (['photo', 'reel'].includes(kind)) {
      params.push(kind);
      kindFilter = ` AND (applies_to = 'both' OR applies_to = $${params.length})`;
    }
    // ?media_id= returns the prices of that photo's photographer (own price, else platform default).
    const mediaId = /^[0-9a-f-]{36}$/i.test(String(req.query.media_id || '')) ? String(req.query.media_id) : null;
    let ppJoin = '';
    if (mediaId) {
      params.push(mediaId);
      ppJoin = ` LEFT JOIN photographer_prices pp ON pp.tier_id = license_tiers.id
        AND pp.photographer_id = (SELECT photographer_id FROM media WHERE id = $${params.length})`;
    }
    const { rows } = await pool.query(
      `SELECT id, label, ${mediaId ? 'COALESCE(pp.price_cents, license_tiers.price_cents)' : 'price_cents'} AS price_cents,
          max_resolution, printable, applies_to FROM license_tiers${ppJoin}
        WHERE NOT COALESCE(is_hidden, FALSE)${kindFilter}${publicTierFilter(String(req.query.for || ''))}
        ORDER BY 3 NULLS LAST, id`,
      params);
    res.json({ data: rows });
  }));

  app.get('/photos', asyncH(async (req, res) => {
    // Shop catalog is studio photos only — community moments live on
    // dedicated moments surfaces (P4), never in the buy flow.
    const conds = [`m.status = 'published'`, `m.source = 'studio'`, ORDER_PRIVATE_SQL], params = [];
    const push = (sql, v) => { params.push(v); conds.push(sql.replace('?', `$${params.length}`)); };
    // Photo opt-out (migration 066): hidden subjects vanish from public
    // browsing but stay reachable via direct link, purchase, and the owner's
    // own watchlist (?mine=1 enforces followership in SQL below).
    const HIDDEN_SQL = `NOT (COALESCE(h.photo_hidden, FALSE) OR COALESCE(r.photo_hidden, FALSE))`;
    if (req.query.mine === '1' && req.authUser) {
      params.push(req.authUser.id);
      const n = params.length;
      conds.push(`(${HIDDEN_SQL} OR EXISTS (SELECT 1 FROM watchlist_items w
        WHERE w.user_id = $${n}
          AND ((w.entity_type = 'horse' AND w.entity_id = m.horse_id)
            OR (w.entity_type = 'rider' AND w.entity_id = m.rider_id)
            OR (w.entity_type = 'combination' AND w.horse_id = m.horse_id AND w.rider_id = m.rider_id))))`);
    } else {
      conds.push(HIDDEN_SQL);
    }
    if (req.query.event_id) {
      const evid = await resolveId('events', req.query.event_id, res);
      if (!evid) return;
      push('m.event_id = ?', evid);
    }
    if (req.query.horse_id) {
      const hid = await resolveId('horses', req.query.horse_id, res);
      if (!hid) return;
      push('m.horse_id = ?', hid);
    }
    if (req.query.rider_id) {
      const rid = await resolveId('riders', req.query.rider_id, res);
      if (!rid) return;
      push('m.rider_id = ?', rid);
    }
    if (req.query.kind) push('m.kind = ?', String(req.query.kind));
    // Batch fetch for libraries (favourites, receipts): ?ids=a,b,c — UUIDs
    // only, capped, published-only like everything else on this route.
    if (req.query.ids) {
      const ids = String(req.query.ids).split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s)).slice(0, 50);
      if (!ids.length) return res.json({ data: [] });
      params.push(ids);
      conds.push(`m.id = ANY($${params.length}::UUID[])`);
    }
    if (req.query.moment) push('m.moment = ?', String(req.query.moment).slice(0, 100));
    const search = mediaSearchCond(req.query.q, params);
    if (search) conds.push(search);
    // ?cursor= is keyset (galleries, "Load more"); ?offset= stays for old callers.
    if (!pushCursor(req, res, conds, params)) return;
    const limit = Math.min(parseInt(req.query.limit, 10) || 48, 200);
    const offset = req.query.cursor ? 0 : Math.max(parseInt(req.query.offset, 10) || 0, 0);
    params.push(limit + 1, offset);
    const { rows: fetched } = await pool.query(
      `SELECT m.id, m.kind, m.event_id, m.class_id, m.horse_id, m.rider_id,
          m.thumb_key, m.preview_key, m.width, m.height, m.taken_at,
          COALESCE(pp.price_cents, t.price_cents) AS price_cents, m.license_default, m.moment, m.created_at,
          m.other_people,
          e.name AS event_name, h.name AS horse, r.name AS rider,
          p.name AS photographer, ${cursorTsSql('m.created_at')}
        FROM media m LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        JOIN photographers p ON p.id = m.photographer_id
        LEFT JOIN license_tiers t ON t.id = COALESCE(m.license_default, CASE WHEN m.kind = 'reel' THEN 'reel' ELSE 'web' END)
          LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
        WHERE ${conds.join(' AND ')}
        ORDER BY m.created_at DESC, m.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const { data: rows, next_cursor } = keysetPage(fetched, limit);
    withUrls(rows);
    res.json({ data: rows, next_cursor });
  }));

  // Filter options + tab counts for one event's gallery, so the page can
  // offer every rider/horse/moment without loading every photo. Riders and
  // horses come as {id, name} for the /photos rider_id/horse_id filters.
  app.get('/photos/facets', asyncH(async (req, res) => {
    const evid = await resolveId('events', req.query.event_id, res);
    if (!evid) return;
    const { rows } = await pool.query(
      `SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object('id', r.id, 'name', r.name)) FILTER (WHERE r.id IS NOT NULL), '[]') AS riders,
          COALESCE(jsonb_agg(DISTINCT jsonb_build_object('id', h.id, 'name', h.name)) FILTER (WHERE h.id IS NOT NULL), '[]') AS horses,
          COALESCE(array_agg(DISTINCT m.moment) FILTER (WHERE m.moment IS NOT NULL), '{}') AS moments,
          COUNT(*) FILTER (WHERE m.kind <> 'reel')::INT AS photos,
          COUNT(*) FILTER (WHERE m.kind = 'reel')::INT AS reels
        FROM media m LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        WHERE m.event_id = $1 AND m.status = 'published' AND m.source = 'studio' AND ${ORDER_PRIVATE_SQL}
          AND NOT (COALESCE(h.photo_hidden, FALSE) OR COALESCE(r.photo_hidden, FALSE))`,
      [evid]);
    res.json({ data: rows[0] });
  }));

  // NOTE: static sub-paths must be registered BEFORE '/photos/:id',
  // otherwise Express matches ":id" first ("packages" is not a UUID).
  // Neighbors for prev/next browsing on the photo page: position within
  // the event's published photos (oldest first, stable by id).
  app.get('/photos/:id/neighbors', asyncH(async (req, res) => {
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const m = await pool.query(
      `SELECT event_id FROM media WHERE id = $1 AND status = 'published'`, [req.params.id]);
    if (!m.rows.length || !m.rows[0].event_id) {
      return res.json({ data: { prev: null, next: null, index: 0, total: 1 } });
    }
    const { rows } = await pool.query(
      `SELECT id FROM media WHERE event_id = $1 AND status = 'published' AND source = 'studio' ORDER BY created_at, id`,
      [m.rows[0].event_id]);
    const i = rows.findIndex((r) => r.id === req.params.id);
    if (i < 0) return res.json({ data: { prev: null, next: null, index: 0, total: rows.length } });
    res.json({
      data: {
        prev: (rows[i - 1] || {}).id || null,
        next: (rows[i + 1] || {}).id || null,
        index: i,
        total: rows.length,
      },
    });
  }));

  // Public: events that have published photos (gallery event cards).
  // Newest event first, only events with photos. ?kind=photo|reel optional.
  app.get('/photos/events', asyncH(async (req, res) => {
    const kind = String(req.query.kind || '');
    const params = [];
    let kindFilter = '';
    if (kind) {
      if (!['photo', 'reel'].includes(kind)) return res.status(400).json({ error: 'bad kind' });
      params.push(kind);
      kindFilter = `AND m.kind = $${params.length}`;
    }
    const coverWhere = `m2.event_id = e.id AND m2.status = 'published' AND m2.source = 'studio'${kind ? ` AND m2.kind = $${params.length}` : ''}`;
    const { rows } = await pool.query(
      `SELECT e.id AS event_id, e.name AS event_name, e.slug AS event_slug, e.date_start,
          COUNT(*)::INT AS photos,
          SUM(CASE WHEN m.kind = 'reel' THEN 1 ELSE 0 END)::INT AS reels,
          (SELECT m2.thumb_key FROM media m2 WHERE ${coverWhere} ORDER BY m2.created_at DESC LIMIT 1) AS thumb_key,
          (SELECT m2.preview_key FROM media m2 WHERE ${coverWhere} ORDER BY m2.created_at DESC LIMIT 1) AS preview_key,
          MAX(m.created_at) AS latest
        FROM media m JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id
        LEFT JOIN riders r ON r.id = m.rider_id
        WHERE m.status = 'published' AND m.source = 'studio' ${kindFilter}
          AND NOT (COALESCE(h.photo_hidden, FALSE) OR COALESCE(r.photo_hidden, FALSE))
        GROUP BY e.id, e.name, e.slug, e.date_start
        ORDER BY e.date_start DESC NULLS LAST, latest DESC`,
      params
    );
    withUrls(rows);
    res.json({ data: rows });
  }));
  // ---- Managed packages: always available, no manual creation ----
  // Whole-event price is set once in admin (admin_settings
  // 'event_package_price_cents', global); empty/unset falls back to the auto
  // rule over current media. Subject scope (event x horse/rider) always uses
  // the auto rule — manual rows with custom prices take precedence and are
  // returned as real rows, never synthesized or overwritten. Managed rows
  // (auto=true) materialize on demand at checkout; reads stay write-free
  // (virtual rows).
  async function packageSnapshot(poolQ, { event_id, horse_id = null, rider_id = null }) {
    const ev = await poolQ.query('SELECT id, name FROM events WHERE id = $1', [event_id]);
    if (!ev.rows.length) return null;
    const conds = [`m.status = 'published'`, `m.source = 'studio'`, 'm.event_id = $1'];
    const params = [event_id];
    if (horse_id) { params.push(horse_id); conds.push(`m.horse_id = $${params.length}`); }
    if (rider_id) { params.push(rider_id); conds.push(`m.rider_id = $${params.length}`); }
    const { rows } = await poolQ.query(
      `SELECT COUNT(*)::INT AS items,
          COUNT(*) FILTER (WHERE m.kind = 'reel')::INT AS reels,
          COALESCE(SUM(COALESCE(pp.price_cents, t.price_cents, 0)), 0)::INT AS sum,
          COALESCE(MAX(COALESCE(pp.price_cents, t.price_cents)), 0)::INT AS single_max
        FROM media m LEFT JOIN license_tiers t ON t.id = COALESCE(m.license_default, CASE WHEN m.kind = 'reel' THEN 'reel' ELSE 'web' END)
          LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
        WHERE ${conds.join(' AND ')}`,
      params
    );
    const s = rows[0] || { items: 0, reels: 0, sum: 0, single_max: 0 };
    let who = null;
    if (horse_id) {
      const h = await poolQ.query('SELECT name FROM horses WHERE id = $1', [horse_id]);
      who = h.rows[0]?.name || 'horse';
    } else if (rider_id) {
      const r = await poolQ.query('SELECT name FROM riders WHERE id = $1', [rider_id]);
      who = r.rows[0]?.name || 'rider';
    }
    if (!s.items) return { event: ev.rows[0], who, items: 0, reels: 0, price: 0 };
    let price;
    if (!horse_id && !rider_id) {
      let fixed = 0;
      try {
        const set = await poolQ.query(
          `SELECT value FROM admin_settings WHERE key = 'event_package_price_cents'`);
        fixed = parseInt(String(set.rows[0]?.value || '').trim(), 10);
        if (!Number.isInteger(fixed) || fixed < 0) fixed = 0;
      } catch { fixed = 0; }
      price = fixed > 0 ? fixed
        : Math.max(Math.floor(0.6 * Number(s.sum)), Number(s.single_max));
    } else {
      price = Math.max(Math.floor(0.6 * Number(s.sum)), Number(s.single_max));
    }
    return { event: ev.rows[0], who, items: s.items, reels: s.reels, price };
  }
  const packageTitle = (snap) => snap.who
    ? `All ${snap.items} photos of ${snap.who} at ${snap.event.name}`
    : `All ${snap.items} photos at ${snap.event.name}`;

  // Public: packages for a photo's event × subject (upsell block), or for the
  // whole event when called with only ?event_id=. Real rows first, otherwise
  // a virtual row synthesized from the live snapshot — so a package card
  // shows on every photo whose scope has photos, with zero admin setup.
  app.get('/photos/packages', asyncH(async (req, res) => {
    const { event_id, horse_id, rider_id } = req.query;
    if (!event_id || (!!horse_id && !!rider_id)) {
      return res.status(400).json({ error: 'need {event_id} + zero or one of {horse_id, rider_id}' });
    }
    const conds = [`pk.status = 'published'`, 'pk.event_id = $1'];
    const params = [event_id];
    if (horse_id) { params.push(horse_id); conds.push(`pk.horse_id = $${params.length}`); }
    else if (rider_id) { params.push(rider_id); conds.push(`pk.rider_id = $${params.length}`); }
    else { conds.push('pk.horse_id IS NULL AND pk.rider_id IS NULL'); }
    const { rows } = await pool.query(
      `SELECT pk.*, (SELECT COUNT(*)::INT FROM package_items WHERE package_id = pk.id) AS items,
          (SELECT COUNT(*)::INT FROM package_items pi JOIN media m ON m.id = pi.media_id
            WHERE pi.package_id = pk.id AND m.kind = 'reel') AS reels
        FROM packages pk WHERE ${conds.join(' AND ')} ORDER BY pk.price_cents LIMIT 10`,
      params
    );
    if (rows.length) return res.json({ data: rows });
    const snap = await packageSnapshot(pool, {
      event_id, horse_id: horse_id || null, rider_id: rider_id || null,
    });
    if (snap && snap.items > 0) {
      const tag = horse_id ? `rider:0:horse:${horse_id}` : rider_id ? `rider:${rider_id}:horse:0` : 'event';
      return res.json({ data: [{
        id: `virtual:${event_id}:${tag}`, virtual: true, event_id,
        horse_id: horse_id || null, rider_id: rider_id || null,
        title: packageTitle(snap),
        price_cents: snap.price, items: snap.items, reels: snap.reels,
        early_price_cents: null, early_until: null,
        auto: true, status: 'published',
      }] });
    }
    res.json({ data: rows });
  }));

  // ---- Community moments, public surfaces (P4) ----
  // Same visibility rules as the shop (published, opt-out aware) but the
  // shop never sees these rows and moments never see the shop: separated
  // by source at every query, both directions.
  app.get('/api/moments', asyncH(async (req, res) => {
    const conds = [`m.status = 'published'`, `m.source IN ('email', 'admin', 'web')`, ORDER_PRIVATE_SQL], params = [];
    const push = (sql, v) => { params.push(v); conds.push(sql.replace('?', `$${params.length}`)); };
    const HIDDEN_SQL = `NOT (COALESCE(h.photo_hidden, FALSE) OR COALESCE(r.photo_hidden, FALSE))`;
    conds.push(HIDDEN_SQL);
    if (req.query.event_id) push('m.event_id = ?', String(req.query.event_id));
    if (req.query.horse_id) {
      const hid = await resolveId('horses', req.query.horse_id, res);
      if (!hid) return;
      push('m.horse_id = ?', hid);
    }
    if (req.query.rider_id) {
      const rid = await resolveId('riders', req.query.rider_id, res);
      if (!rid) return;
      push('m.rider_id = ?', rid);
    }
    if (req.query.kind) push('m.kind = ?', String(req.query.kind));
    if (!pushCursor(req, res, conds, params)) return;
    const limit = Math.min(parseInt(req.query.limit, 10) || 48, 100);
    const offset = req.query.cursor ? 0 : Math.max(0, parseInt(req.query.offset, 10) || 0);
    params.push(limit + 1, offset);
    const { rows: fetched } = await pool.query(
      `SELECT m.id, m.kind, m.event_id, m.horse_id, m.rider_id, m.class_id,
              m.width, m.height, m.created_at, m.thumb_key, m.preview_key, ${cursorTsSql('m.created_at')},
              e.name AS event_name, c.name AS class_name,
              h.name AS horse, r.name AS rider
         FROM media m LEFT JOIN events e ON e.id = m.event_id
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        WHERE ${conds.join(' AND ')}
        ORDER BY m.created_at DESC, m.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const { data: rows, next_cursor } = keysetPage(fetched, limit);
    withUrls(rows);
    for (const r of rows) { delete r.thumb_key; delete r.preview_key; }
    res.json({ data: rows, next_cursor });
  }));

  app.get('/api/moments/:id', asyncH(async (req, res) => {
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const { rows } = await pool.query(
      `SELECT m.id, m.kind, m.event_id, m.horse_id, m.rider_id, m.class_id,
              m.width, m.height, m.created_at, m.thumb_key, m.preview_key,
              e.name AS event_name, e.slug AS event_slug, c.name AS class_name,
              h.name AS horse, r.name AS rider
         FROM media m LEFT JOIN events e ON e.id = m.event_id
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        WHERE m.id = $1 AND m.status = 'published' AND m.source IN ('email', 'admin', 'web')
          AND NOT (COALESCE(h.photo_hidden, FALSE) OR COALESCE(r.photo_hidden, FALSE))`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Raw not found' });
    withUrls(rows);
    delete rows[0].thumb_key; delete rows[0].preview_key;
    res.json({ data: rows[0] });
  }));

  app.get('/photos/:id', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT m.*, e.name AS event_name, e.date_start AS event_date,
          c.name AS class_name, h.name AS horse, r.name AS rider,
          p.name AS photographer, t.label AS tier_label
        FROM media m LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN license_tiers t ON t.id = COALESCE(m.license_default, CASE WHEN m.kind = 'reel' THEN 'reel' ELSE 'web' END)
          LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
        LEFT JOIN classes c ON c.id = m.class_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        JOIN photographers p ON p.id = m.photographer_id
        WHERE m.id = $1 AND m.status = 'published' AND m.source = 'studio'`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'photo not found' });
    withUrls(rows);
    const storageKey = rows[0].storage_key;
    delete rows[0].storage_key; // R2 layout is internal (list route already omits it)
    // Private order reels: invisible to everyone except the buyer (who gets
    // signed teaser URLs instead of the public CDN ones).
    try {
      const buyerUid = await privateOrderBuyer(pool, req.params.id);
      if (buyerUid && (!req.authUser || req.authUser.id !== buyerUid)) {
        return res.status(404).json({ error: 'photo not found' });
      }
      if (buyerUid && req.authUser) {
        const r0 = rows[0];
        try {
          if (r0.preview_key) r0.preview_url = await mediaStore.signedDownloadUrl(r0.preview_key);
          if (r0.thumb_key) r0.thumb_url = await mediaStore.signedDownloadUrl(r0.thumb_key);
        } catch { /* fall back to public URLs */ }
      }
    } catch { /* privacy gate optional — never break the detail page */ }
    // Ownership flag for the logged-in buyer (anonymous → owned:false).
    // Mirrors the download entitlement: direct purchase OR via a package
    // OR unlocked with photo credits.
    // owned_versions lists each paid version of THIS photo (plain + every
    // sponsor design) so the buy page can show per-version state and keep
    // selling versions not owned yet. Logo files use the public URLs.
    const data = rows[0];
    data.owned = false;
    data.owned_versions = [];
    if (req.authUser) {
      try {
        const ent = await pool.query(
          `SELECT id, license_tier FROM purchases
            WHERE status = 'paid' AND buyer_user_id = $2
              AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))
            LIMIT 1`,
          [req.params.id, req.authUser.id]
        );
        if (ent.rows.length) {
          data.owned = true;
          data.owned_tier = ent.rows[0].license_tier;
          data.owned_purchase_id = ent.rows[0].id;
        } else {
          const cred = await pool.query(
            `SELECT 1 WHERE ${creditOwnedSql('$2', '$1')} LIMIT 1`,
            [req.params.id, req.authUser.id]
          );
          if (cred.rows.length) {
            data.owned = true;
            data.owned_tier = 'credit';
          } else {
            const reel = await pool.query(
              `SELECT 1 FROM reel_orders ro JOIN purchases p3 ON p3.id = ro.purchase_id
                WHERE p3.status = 'paid' AND p3.buyer_user_id = $2 AND ro.media_id = $1
                  AND ro.status IN ('ready', 'delivered') LIMIT 1`,
              [req.params.id, req.authUser.id]
            );
            if (reel.rows.length) {
              data.owned = true;
              data.owned_tier = 'reel';
            }
          }
        }
        const vers = await pool.query(
          `SELECT p.id, p.license_tier, p.created_at, p.logo_variant, p.logo_theme,
              COALESCE(p.logo_template, 'corner') AS logo_template, p.logo_variant_key,
              p.design_class, p.design_subject, p.design_result
            FROM purchases p
            WHERE p.status = 'paid' AND p.buyer_user_id = $2 AND p.media_id = $1
            ORDER BY p.created_at`,
          [req.params.id, req.authUser.id]
        );
        for (const v of vers.rows) {
          const lg = await pool.query(
            `SELECT l.sponsor_logo_id AS id, s.label, l.position, sp.kind FROM purchase_sponsor_logos l
             JOIN sponsor_logos s ON s.id = l.sponsor_logo_id
             JOIN sponsors sp ON sp.id = s.sponsor_id
             WHERE l.purchase_id = $1 ORDER BY l.position`, [v.id]);
          // The owner sees the exact file the download serves (same baked
          // variant as the library), never a live re-render that can drift.
          let designedUrl = null;
          if (lg.rows.length) {
            try {
              const designed = await ensureDesignedVariant({
                purchaseId: v.id, mediaId: req.params.id, storageKey,
                logoVariant: v.logo_variant, logoTemplate: v.logo_template,
                logoTheme: v.logo_theme, logoVariantKey: v.logo_variant_key,
                designTags: v.design_class || v.design_subject || v.design_result
                  ? { class_name: v.design_class, subject: v.design_subject, result: v.design_result } : null,
              });
              if (designed?.key && designed.key !== storageKey) designedUrl = await mediaStore.signedDownloadUrl(designed.key);
            } catch { /* fall back to the live preview */ }
          }
          data.owned_versions.push({
            designed_url: designedUrl,
            purchase_id: v.id, license_tier: v.license_tier, created_at: v.created_at,
            logo_variant: v.logo_variant, logo_theme: v.logo_theme, logo_template: v.logo_template,
            design_class: v.design_class || null, design_subject: v.design_subject || null,
            design_result: v.design_result || null,
            logos: lg.rows.map((g) => ({ id: g.id, label: g.label, position: g.position, rider: g.kind === 'personal' })),
          });
        }
        const pkg = ent.rows.length ? await pool.query(
          `SELECT 1 FROM purchases WHERE id = $1 AND package_id IS NOT NULL`, [ent.rows[0].id]
        ).then((r) => r.rows.length > 0).catch(() => false) : false;
        data.owned_via_package = pkg;
        if (!data.owned) {
          // Hint for the BuyBox: credits available in this photo's scope?
          const bal = await pool.query(
            `SELECT COALESCE(SUM(cb.slots_total - (SELECT COUNT(*) FROM credit_redemptions WHERE bundle_id = cb.id)), 0)::INT AS slots_left
              FROM credit_bundles cb LEFT JOIN purchases pu ON pu.id = cb.purchase_id
              WHERE cb.status = 'active' AND cb.buyer_user_id = $1
                AND (pu.status = 'paid' OR cb.purchase_id IS NULL)
                AND cb.event_id = $2
                AND ((cb.rider_id IS NOT NULL AND cb.rider_id = $3)
                  OR (cb.horse_id IS NOT NULL AND cb.horse_id = $4))`,
            [req.authUser.id, rows[0].event_id, rows[0].rider_id, rows[0].horse_id]
          );
          if (Number(bal.rows[0]?.slots_left) > 0) {
            data.credit = { slots_left: Number(bal.rows[0].slots_left) };
          }
        }
      } catch { /* ownership optional — never break the detail page */ }
    }
    const rel = await pool.query(
      `SELECT m.id, m.thumb_key, m.kind, m.moment,
          COALESCE(pp.price_cents, t.price_cents) AS price_cents, h.name AS horse, r.name AS rider
        FROM media m
        LEFT JOIN horses h ON h.id = m.horse_id
        LEFT JOIN riders r ON r.id = m.rider_id
        LEFT JOIN license_tiers t ON t.id = COALESCE(m.license_default, CASE WHEN m.kind = 'reel' THEN 'reel' ELSE 'web' END)
          LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
        WHERE m.status = 'published' AND ${ORDER_PRIVATE_SQL}
          AND NOT (COALESCE(h.photo_hidden, FALSE) OR COALESCE(r.photo_hidden, FALSE))
          AND m.id <> $1
          AND (m.event_id = $2 OR m.horse_id = $3 OR m.rider_id = $4)
        ORDER BY m.created_at DESC LIMIT 8`,
      [req.params.id, rows[0].event_id, rows[0].horse_id, rows[0].rider_id]
    );
    withUrls(rel.rows);
    res.json({ data: rows[0], related: rel.rows });
  }));

  function withUrls(rows) {
    for (const r of rows) {
      try {
        if (r.preview_key) r.preview_url = mediaStore.publicUrlOrPassthrough(r.preview_key);
        if (r.thumb_key) r.thumb_url = mediaStore.publicUrlOrPassthrough(r.thumb_key);
      } catch { /* R2 public base unconfigured */ }
    }
  }

  // ---- Commerce: Stripe Checkout + webhook + downloads (plan §7) ----
  const APP_URL = (process.env.APP_URL || '').replace(/\/$/, '');

  // Multi-storefront return URLs. Checkout callers (EQIndex, Boss Media,
  // …) may override where Stripe sends the buyer back via:
  //   return_base:  full origin, must exactly match APP_URL or an entry
  //                 of WEB_ORIGIN (prevents open-redirect abuse)
  //   success_path: path on that origin (default /photos/success);
  //                 the purchase id is appended as ?purchase=<uuid>
  //   cancel_path:  path on that origin (default /photos)
  // Paths only — never full URLs — so a compromised key can't smuggle
  // buyers off-site.
  const ALLOWED_BASES = () => {
    const fromEnv = String(process.env.WEB_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const u of [APP_URL, ...fromEnv]) {
      const t = String(u).trim();
      if (/^\*\.[A-Za-z0-9.-]+$/.test(t)) { out.push(t.toLowerCase()); continue; }
      try { out.push(new URL(t).origin); } catch { /* ignore junk */ }
    }
    return [...new Set(out)];
  };
  function returnBase(body) {
    const raw = String(body?.return_base || '').trim();
    if (!raw) return APP_URL;
    let origin;
    try { origin = new URL(raw).origin; }
    catch { const e = new Error('bad return_base'); e.status = 400; throw e; }
    const allowed = ALLOWED_BASES();
    const ok = allowed.includes(origin) || allowed.some((a) => {
      if (!a.startsWith('*.')) return false;
      try {
        const h = new URL(origin).hostname.toLowerCase();
        return h === a.slice(2) || h.endsWith(a.slice(1));
      } catch { return false; }
    });
    if (!ok) {
      const e = new Error('return_base not allowed for this shop');
      e.status = 400; throw e;
    }
    return origin;
  }
  function returnPath(v, dflt) {
    const s = String(v ?? dflt);
    if (!/^\/[^\s\\]*$/.test(s) || s.startsWith('//')) {
      const e = new Error('bad return path'); e.status = 400; throw e;
    }
    return s;
  }
  function stripeReturnUrls(body, purchaseId) {
    const base = returnBase(body);
    const successPath = returnPath(body?.success_path, '/photos/success');
    const cancelPath = returnPath(body?.cancel_path, '/photos');
    const sep = successPath.includes('?') ? '&' : '?';
    return {
      success_url: `${base}${successPath}${sep}purchase=${purchaseId}`,
      cancel_url: `${base}${cancelPath}`,
    };
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const TIER_RE = /^[a-z0-9_-]{1,32}$/i;
  const normEmail = (v) => String(v || '').trim().toLowerCase().slice(0, 254);

  // Guest checkout: buyers without an account check out with just an email.
  // Returns { id, email, guest }. No session is created; the paid webhook
  // emails password-less buyers a claim link (password reset) so they can
  // access downloads. Wallet balance is never spent as guest (card only) —
  // spending account money requires a login.
  // CSRF-exempt by design: no session cookie is minted here, so csrfGuard
  // (cookie-gated) skips these requests — a foreign Origin creating a
  // pending guest checkout is expected, not an attack (proven by test:
  // 'guest checkout is intentionally cross-origin capable').
  async function checkoutBuyer(req, email) {
    if (req.authUser) return { id: req.authUser.id, email: req.authUser.email, guest: false };
    const clean = normEmail(email);
    if (!EMAIL_RE.test(clean)) {
      const err = new Error('need a valid {email}');
      err.status = 400;
      throw err;
    }
    const found = await pool.query(
      'SELECT id, email, password_hash, email_verified_at FROM users WHERE lower(email) = lower($1)', [clean]);
    if (found.rows.length) {
      const u = found.rows[0];
      // Anyone can register any address: a guest purchase only joins a
      // password account whose owner proved the inbox. Otherwise the buyer
      // signs in (or resets the password, which proves the inbox).
      if (u.password_hash && !u.email_verified_at) {
        const err = new Error('this email already has an account — sign in to buy');
        err.status = 409;
        throw err;
      }
      return { id: u.id, email: u.email, guest: !u.password_hash };
    }
    const name = clean.split('@')[0].replace(/[^a-zA-Z0-9 _.-]/g, '').trim().slice(0, 100) || 'Guest buyer';
    try {
      const created = await pool.query(
        `INSERT INTO users (name, email, role) VALUES ($1, $2, 'PUBLIC') RETURNING id, email`,
        [name, clean]);
      return { id: created.rows[0].id, email: created.rows[0].email, guest: true };
    } catch (e) {
      // Lost a concurrent-create race — the other row is ours to use.
      if (e.code !== '23505') throw e;
      const again = await pool.query(
        'SELECT id, email, password_hash FROM users WHERE lower(email) = lower($1)', [clean]);
      if (!again.rows.length) throw e;
      return { id: again.rows[0].id, email: again.rows[0].email, guest: !again.rows[0].password_hash };
    }
  }

  // Guest claim email: password-less buyers get a one-time access link
  // (password reset) so they can reach their downloads. Idempotent per
  // buyer — skipped when they already have a password or a live link.
  // Every paid checkout tells the buyer and the admins (lib/orderNotify).
  async function markPaidAndNotify(ids, opts) {
    const rows = await markPurchasesPaid(pool, ids, opts);
    if (rows.length) await notifyPurchases(rows.map((r) => r.id), 'paid');
    return rows;
  }

  // Real card fee of the charge behind a paid checkout, shared across the
  // purchases it paid for (wallet.recordStripeFee). Best-effort: the payment
  // already succeeded, and a row without a fee falls back to the estimate.
  async function recordCheckoutFee(paymentIntent, ids) {
    if (!paymentIntent || !ids?.length) return;
    try {
      const pi = await stripe().paymentIntents.retrieve(String(paymentIntent), { expand: ['latest_charge.balance_transaction'] });
      const bt = pi?.latest_charge?.balance_transaction;
      if (!bt || typeof bt !== 'object' || typeof bt.fee !== 'number') return;
      if (String(bt.currency || '').toLowerCase() !== 'nzd') {
        console.error('[webhook] stripe fee not in NZD, left on estimate', { pi: String(paymentIntent), currency: bt.currency });
        return;
      }
      await recordStripeFee(pool, ids, bt.fee);
    } catch (e) { console.error('[webhook] stripe fee not recorded:', e.message); }
  }

  // Failures never break the webhook (payment already succeeded).
  async function sendGuestClaimEmails(purchaseIds) {
    try {
      const buyers = await pool.query(
        `SELECT DISTINCT u.id, u.name, u.email FROM users u
          JOIN purchases p ON p.buyer_user_id = u.id
          WHERE p.id = ANY($1::UUID[]) AND u.password_hash IS NULL`,
        [purchaseIds]);
      for (const u of buyers.rows) {
        const live = await pool.query(
          `SELECT 1 FROM password_resets WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()`,
          [u.id]);
        if (live.rows.length) continue;
        const raw = crypto.randomBytes(32).toString('hex');
        const sha = crypto.createHash('sha256').update(raw).digest('hex');
        await pool.query(
          `INSERT INTO password_resets (user_id, token_hash, expires_at)
            VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
          [u.id, sha]);
        const base = (APP_URL || '').replace(/\/$/, '');
        if (!base) { console.error('[claim] APP_URL unset — guest claim link unsent'); continue; }
        const link = `${base}/reset?token=${raw}`;
        const t = require('../lib/emailTemplates').purchaseClaim({ name: u.name, link });
        await sendMail({ to: u.email, subject: t.subject, text: t.text, html: t.html });
      }
    } catch (e) {
      console.error('[claim] guest claim email failed:', e.message);
    }
  }

  // Same-key concurrency: the purchases_idempotency_key unique index cannot
  // dedupe NULL media/package pairs (Postgres NULLs never conflict), so
  // parallel same-key checkouts must be serialized in the app. Call right
  // after BEGIN: takes a transaction-scoped advisory lock for (buyer, key)
  // and re-checks for the row the winner committed while we waited.
  // Returns the winner's row when we lost, else null.
  async function lockIdempotency(client, buyerId, key) {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`checkout:${buyerId}:${key}`]);
    const { rows } = await client.query(
      `SELECT id, status FROM purchases WHERE idempotency_key = $1 AND buyer_user_id = $2 LIMIT 1`,
      [String(key), buyerId]);
    return rows[0] || null;
  }

  // POST /api/checkout {media_id|package_id|whole_event+event_id[+horse_id|rider_id], license_tier?, email?, idempotency_key?, sponsor_logo_ids?[]}
  // Purchases bind to the buyer account (buyer_user_id); guests check out
  // with just an email and get a password-less account (see checkoutBuyer).
  // whole_event: buys the managed package for a whole event or one
  // event x subject, materializing its row on demand (no manual creation).
  // sponsor_logo_ids: up to 8 active sponsor logos baked into the download
  // (Option 1). Rows shrink by count; overlay variants hold one badge per
  // corner up to 4, then collapse the rest into a single row badge.
  // Single photos only — packages keep the plain files.
  const LOGO_POSITIONS = ['bottom-left', 'bottom-right', 'top-right', 'top-left'];
  async function resolveLogoIds(raw, buyerId) {
    if (raw === undefined || raw === null) return [];
    const ids = (Array.isArray(raw) ? raw : [raw]).map(String).filter((s) => UUID_RE.test(s)).slice(0, 8);
    if (!ids.length) {
      const err = new Error('sponsor_logo_ids must be 1–8 logo UUIDs');
      err.status = 400; throw err;
    }
    const found = await pool.query(
      `SELECT l.id, s.user_id AS owner_id, s.kind FROM sponsor_logos l JOIN sponsors s ON s.id = l.sponsor_id
       WHERE l.id = ANY($1::UUID[]) AND l.is_active AND s.is_active`, [ids]);
    if (found.rows.length !== ids.length) {
      const err = new Error('unknown or inactive sponsor logo');
      err.status = 400; throw err;
    }
    // Buyer-nominated logos (personal sponsor rows, user_id set) work only
    // for the buyer who uploaded them — no cross-buyer logo use. Shared
    // sponsor rows (user_id NULL) stay usable by everyone.
    const foreign = found.rows.find((r) => r.kind === 'personal' && String(r.owner_id || '') !== String(buyerId || ''));
    if (foreign) {
      const err = new Error('logo not available to you');
      err.status = 403; throw err;
    }
    return ids;
  }
  // Optional per-logo corners from the buyer ({logoId: position});
  // falls back to fixed order. Positions outside the allowlist are ignored.
  function resolveLogoPositions(raw, logoIds) {
    const out = {};
    const map = raw && typeof raw === 'object' ? raw : {};
    for (let i = 0; i < logoIds.length; i++) {
      const want = String(map[logoIds[i]] || '').toLowerCase().replace(/[^a-z-]/g, '');
      out[logoIds[i]] = LOGO_POSITIONS.includes(want) ? want : LOGO_POSITIONS[i % LOGO_POSITIONS.length];
    }
    return out;
  }
  // Runs on the caller's transaction client: the purchase row is not
  // committed yet, so another pool connection would fail its foreign key.
  async function linkPurchaseLogos(db, purchaseId, logoIds, positions) {
    for (let i = 0; i < logoIds.length; i++) {
      await db.query(
        `INSERT INTO purchase_sponsor_logos (purchase_id, sponsor_logo_id, position)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [purchaseId, logoIds[i], (positions && positions[logoIds[i]]) || LOGO_POSITIONS[i % LOGO_POSITIONS.length]]
      );
    }
  }
  // Version fingerprint for the per-version uniqueness (migration 094,
  // extended by 096 with buyer tag overrides): '' = plain, else
  // template|theme|variant|sorted-logo-ids|class|subject. Computes the same
  // value the backfill wrote, so the index and the guards agree.
  function logoSig(logoTemplate, logoTheme, logoVariant, logoIds, designTags) {
    if (!logoIds?.length) return '';
    return [logoTemplate || 'corner', logoTheme || 'light', logoVariant || '',
      ...logoIds.map(String).sort(),
      designTags?.class_name || '', designTags?.subject || '', designTags?.result || ''].join('|');
  }
  // Buyer tag overrides, design-scoped (096: class/subject, 097: result
  // text): shown in THIS buyer's sponsor design only. Canonical media row
  // untouched. Returns null when nothing overridden; 400 on wrong shape.
  function resolveDesignTags(raw) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      const err = new Error('design_tags must be {class_name?, subject?, result?}');
      err.status = 400; throw err;
    }
    const clean = (v, max) => {
      if (v === undefined || v === null) return null;
      if (typeof v !== 'string') {
        const err = new Error('design_tags must be {class_name?, subject?, result?}');
        err.status = 400; throw err;
      }
      const t = v.trim().slice(0, max);
      return t || null;
    };
    const out = { class_name: clean(raw.class_name, 100), subject: clean(raw.subject, 200), result: clean(raw.result, 40) };
    return (out.class_name || out.subject || out.result) ? out : null;
  }
  app.post('/api/checkout', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'checkout')) return res.status(429).json({ error: 'too many requests, try again later' });
    const { media_id, package_id, event_id, whole_event, license_tier, email, idempotency_key, sponsor_logo_ids } = req.body || {};
    if (!!media_id === !!package_id && !whole_event) {
      return res.status(400).json({ error: 'need exactly one of {media_id, package_id} or {whole_event + event_id}' });
    }
    if (media_id && !UUID_RE.test(String(media_id))) return res.status(400).json({ error: 'bad media_id' });
    if (package_id && !UUID_RE.test(String(package_id))) return res.status(400).json({ error: 'bad package_id' });
    if (whole_event && (!event_id || !UUID_RE.test(String(event_id)))) return res.status(400).json({ error: 'need {event_id}' });
    const wHorse = whole_event && req.body.horse_id ? String(req.body.horse_id) : null;
    const wRider = whole_event && req.body.rider_id ? String(req.body.rider_id) : null;
    if (wHorse && !UUID_RE.test(wHorse)) return res.status(400).json({ error: 'bad horse_id' });
    if (wRider && !UUID_RE.test(wRider)) return res.status(400).json({ error: 'bad rider_id' });
    if (wHorse && wRider) return res.status(400).json({ error: 'need zero or one of {horse_id, rider_id}' });
    if (license_tier !== undefined && license_tier !== null && !TIER_RE.test(String(license_tier))) {
      return res.status(400).json({ error: 'bad license_tier' });
    }
    if (idempotency_key !== undefined && idempotency_key !== null && !/^[A-Za-z0-9_-]{8,128}$/.test(String(idempotency_key))) {
      return res.status(400).json({ error: 'bad idempotency_key' });
    }
    const buyer = await checkoutBuyer(req, email);
    const buyerEmail = normEmail(email || buyer.email);
    if (!EMAIL_RE.test(buyerEmail)) {
      return res.status(400).json({ error: 'need a valid {email}' });
    }
    let title, amount, tierId = license_tier || null, mediaId = null, packageId = null, mediaEventId = null;
  if (media_id) {
      const m = await pool.query(
        `SELECT m.*, COALESCE(pp.price_cents, t.price_cents) AS tier_price, t.label AS tier_label,
            t.applies_to AS tier_applies
           FROM media m LEFT JOIN license_tiers t ON t.id = $2
           LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
          WHERE m.id = $1 AND m.status = 'published'
            AND (m.source = 'studio'
              OR ($2 = 'sponsor-repost' AND m.source IN ('email', 'admin', 'web') AND m.price_cents IS NULL))`,
        [media_id, tierId]
      );
      if (!m.rows.length) return res.status(404).json({ error: 'photo not found or not for sale' });
      const repostRefusal = sponsorRepostRefusal(tierId, m.rows[0], req.authUser);
      if (repostRefusal) return res.status(403).json({ error: repostRefusal });
      // Private order reels can't be bought by anyone but their buyer.
      try {
        const buyerUid = await privateOrderBuyer(pool, String(media_id));
        if (buyerUid && buyerUid !== buyer.id) {
          return res.status(404).json({ error: 'photo not found or not for sale' });
        }
      } catch { /* gate optional */ }
      const row = m.rows[0];
      if (tierId && !row.tier_label) return res.status(400).json({ error: 'unknown license tier' });
      if (tierId) {
        // Hidden tiers can't be bought (admin hid them from the buy box).
        const vis = await pool.query(
          'SELECT COALESCE(is_hidden, FALSE) AS hidden FROM license_tiers WHERE id = $1', [tierId]);
        if (vis.rows.length && vis.rows[0].hidden) {
          return res.status(400).json({ error: 'license tier is not available' });
        }
        // Photo-only tiers can't price reels and vice versa.
        if (row.tier_applies && row.tier_applies !== 'both' && row.tier_applies !== row.kind) {
          return res.status(400).json({ error: `license tier does not apply to ${row.kind}s` });
        }
      }
      if (!tierId) {
        const kindTier = row.kind === 'reel' ? 'reel' : 'web';
        const dflt = await pool.query('SELECT * FROM license_tiers WHERE id = $1', [row.license_default || kindTier]);
        const applies = dflt.rows[0]?.applies_to || 'both';
        if (dflt.rows[0] && !dflt.rows[0].is_hidden && (applies === 'both' || applies === row.kind)) {
          tierId = dflt.rows[0].id;
          amount = dflt.rows[0].price_cents;
        } else {
          // Default missing, hidden or for the other kind: use this kind's one price ('web' photo, 'reel' reel).
          const own = await pool.query('SELECT * FROM license_tiers WHERE id = $1', [kindTier]);
          tierId = own.rows[0]?.id || kindTier;
          amount = own.rows[0]?.price_cents;
        }
        // The photographer's own price for this tier wins over the platform default (migration 106).
        const ownPrice = await pool.query(
          'SELECT price_cents FROM photographer_prices WHERE photographer_id = $1 AND tier_id = $2', [row.photographer_id, tierId]);
        if (ownPrice.rows[0]) amount = ownPrice.rows[0].price_cents;
      } else {
        amount = row.tier_price;
      }
      if (!Number.isInteger(amount) || amount <= 0) return res.status(409).json({ error: 'no price set for this photo' });
      title = `${row.horse_id || row.rider_id ? '' : 'Event '}photo${row.moment ? ` (${row.moment})` : ''} · ${tierId}`;
      mediaId = row.id;
      mediaEventId = row.event_id || null;
    } else if (package_id) {
      const pk = await pool.query(`SELECT * FROM packages WHERE id = $1 AND status = 'published'`, [package_id]);
      if (!pk.rows.length) return res.status(404).json({ error: 'package not found or not for sale' });
      amount = earlyPriceOf(pk.rows[0]) ?? pk.rows[0].price_cents;
      if (!Number.isInteger(amount) || amount <= 0) return res.status(409).json({ error: 'no price set for this package' });
      title = pk.rows[0].title;
      packageId = pk.rows[0].id;
    } else {
      // Managed package (whole event or event x subject): find-or-create the
      // row race-free (partial unique index per scope), then snapshot current
      // media. Pre-existing rows (incl. manual custom-price ones) are reused
      // as-is, never overwritten.
      const snap = await packageSnapshot(pool, {
        event_id: String(event_id), horse_id: wHorse, rider_id: wRider,
      });
      if (!snap) return res.status(404).json({ error: 'event not found' });
      if (!snap.items) return res.status(409).json({ error: 'no photos for sale in this event yet' });
      if (!Number.isInteger(snap.price) || snap.price <= 0) {
        return res.status(409).json({ error: 'no price set for this package' });
      }
      const photographer = await ownPhotographer(pool, req.authUser, null);
      const scopeCond = wHorse ? 'horse_id = $2 AND rider_id IS NULL'
        : wRider ? 'rider_id = $2 AND horse_id IS NULL'
        : 'horse_id IS NULL AND rider_id IS NULL';
      const scopeConflict = wHorse
        ? 'ON CONFLICT (event_id, horse_id) WHERE auto IS TRUE AND horse_id IS NOT NULL AND rider_id IS NULL DO NOTHING'
        : wRider
          ? 'ON CONFLICT (event_id, rider_id) WHERE auto IS TRUE AND horse_id IS NULL AND rider_id IS NOT NULL DO NOTHING'
          : 'ON CONFLICT (event_id) WHERE auto IS TRUE AND horse_id IS NULL AND rider_id IS NULL DO NOTHING';
      const subjCol = wHorse ? 'horse_id' : wRider ? 'rider_id' : null;
      const subjId = wHorse || wRider || null;
      const cols = subjCol
        ? '(photographer_id, event_id, title, price_cents, auto, status, managed, ' + subjCol + ')'
        : '(photographer_id, event_id, title, price_cents, auto, status, managed)';
      const vals = subjCol
        ? [photographer.id, snap.event.id, packageTitle(snap), snap.price, subjId]
        : [photographer.id, snap.event.id, packageTitle(snap), snap.price];
      await pool.query(
        `INSERT INTO packages ${cols} VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}, true, 'published', true)
          ${scopeConflict}`,
        vals
      );
      const found = await pool.query(
        `SELECT * FROM packages WHERE status = 'published' AND event_id = $1 AND ${scopeCond} LIMIT 1`,
        subjId ? [snap.event.id, subjId] : [snap.event.id]
      );
      let pkRow = found.rows[0];
      if (!pkRow) return res.status(409).json({ error: 'package not available' });
      if (pkRow.managed) {
        // Managed rows track the live snapshot (price/title stay fresh as the
        // event grows); manual rows keep the admin's custom values.
        const upd = await pool.query(
          `UPDATE packages SET title = $2, price_cents = $3 WHERE id = $1 RETURNING *`,
          [pkRow.id, packageTitle(snap), snap.price]);
        pkRow = upd.rows[0];
      }
      await pool.query(
        `INSERT INTO package_items (package_id, media_id)
          SELECT $1, m.id FROM media m WHERE m.status = 'published' AND m.source = 'studio' AND m.event_id = $2
            ${wHorse ? 'AND m.horse_id = $3' : wRider ? 'AND m.rider_id = $3' : ''}
          ON CONFLICT DO NOTHING`,
        subjId ? [pkRow.id, snap.event.id, subjId] : [pkRow.id, snap.event.id]
      );
      amount = earlyPriceOf(pkRow) ?? pkRow.price_cents;
      if (!Number.isInteger(amount) || amount <= 0) return res.status(409).json({ error: 'no price set for this package' });
      title = pkRow.title;
      packageId = pkRow.id;
    }
  // Sponsor logos (Option 1): single photos only. A logo version is a
  // distinct artefact, so an owner of the plain photo may still buy it —
  // the owned-guard below exempts identical-logo-set misses.
  // logo_template: buyer-chosen layout (corner|banner|winner, default corner).
  const LOGO_TEMPLATES = ['corner', 'banner', 'top', 'minimal', 'winner', 'bottombar'];
  let logoTemplate = 'corner';
  if (req.body?.sponsor_logo_template !== undefined && req.body?.sponsor_logo_template !== null) {
    logoTemplate = String(req.body.sponsor_logo_template).toLowerCase();
    if (!LOGO_TEMPLATES.includes(logoTemplate)) {
      return res.status(400).json({ error: 'sponsor_logo_template must be corner|banner|top|minimal|winner|bottombar' });
    }
  }
  // logo_theme: strip style for banner|top|bottombar (light|dark, default light).
  // Light renders the white wave strip from the preview (WYSIWYG);
  // dark keeps the legacy dark strip. Other templates ignore it.
  let logoTheme = 'light';
  if (req.body?.sponsor_logo_theme !== undefined && req.body?.sponsor_logo_theme !== null) {
    logoTheme = String(req.body.sponsor_logo_theme).toLowerCase();
    if (!['light', 'dark'].includes(logoTheme)) {
      return res.status(400).json({ error: 'sponsor_logo_theme must be light|dark' });
    }
  }
  // logo_variant: exact SponsorTemplates.jsx variant id (banner-wave,
  // winner-side, …) for the WYSIWYG bake. logo_template stays the mapped
  // backend id so discount matching keeps working; the two must agree.
  const { isVariant: isLogoVariant, templateOf: variantTemplateOf } = require('../lib/logoBake');
  let logoVariant = null;
  if (req.body?.sponsor_logo_variant !== undefined && req.body?.sponsor_logo_variant !== null) {
    logoVariant = String(req.body.sponsor_logo_variant).toLowerCase();
    if (!isLogoVariant(logoVariant)) {
      return res.status(400).json({ error: 'unknown sponsor_logo_variant' });
    }
    if (variantTemplateOf(logoVariant) !== logoTemplate) {
      return res.status(400).json({ error: 'sponsor_logo_variant does not match sponsor_logo_template' });
    }
  }
  let logoIds = [];
    if (sponsor_logo_ids !== undefined && sponsor_logo_ids !== null) {
      if (!mediaId) return res.status(400).json({ error: 'sponsor logos are for single photos only' });
      try {
        logoIds = await resolveLogoIds(sponsor_logo_ids, buyer.id);
      } catch (e) {
        return res.status(e.status || 400).json({ error: e.message });
      }
    }
  // Buyer tag overrides (migration 096): class/subject for THIS design
    // only. Accepted alongside logos (without a design they render nowhere);
    // anything else ignores them instead of failing the money moment.
    let designTags = null;
    try {
      designTags = logoIds.length ? resolveDesignTags(req.body?.design_tags) : null;
    } catch (e) {
      return res.status(e.status || 400).json({ error: e.message });
    }
    // True when the buyer already paid for this photo in EXACTLY the
    // requested version (same logo set + template + theme + variant +
    // buyer tag overrides) — then re-selling would double-charge.
    // Every other version stays
    // buyable: each winner variant is its own design, and legacy rows
    // (logo_variant NULL, generic bake) never collide with an exact one.
    async function sameVersionOwned() {
      const { rows } = await pool.query(
        `SELECT p.id, COALESCE(p.logo_variant, '') AS logo_variant,
            COALESCE(p.design_class, '') AS design_class,
            COALESCE(p.design_subject, '') AS design_subject,
            COALESCE(p.design_result, '') AS design_result FROM purchases p
         WHERE p.status = 'paid' AND p.buyer_user_id = $2 AND p.media_id = $1
            AND COALESCE(p.logo_template, 'corner') = $3
            AND COALESCE(p.logo_theme, 'light') = $4`, [mediaId, buyer.id, logoTemplate, logoTheme]);
      const want = logoIds.map(String).sort();
      const wantVariant = logoVariant || '';
      const wantClass = designTags?.class_name || '';
      const wantSubject = designTags?.subject || '';
      const wantResult = designTags?.result || '';
      for (const p of rows) {
        if ((p.logo_variant || '') !== wantVariant) continue;
        if ((p.design_class || '') !== wantClass) continue;
        if ((p.design_subject || '') !== wantSubject) continue;
        if ((p.design_result || '') !== wantResult) continue;
        const cur = await pool.query(
          'SELECT sponsor_logo_id FROM purchase_sponsor_logos WHERE purchase_id = $1 ORDER BY sponsor_logo_id',
          [p.id]);
        const have = cur.rows.map((r) => r.sponsor_logo_id).sort();
        if (have.length === want.length && have.every((v, i) => v === want[i])) return true;
      }
      return false;
    }
    // ---- Sponsor discount (Option 2): automatic, never a separate pick.
    // Picking a logo IS the opt-in: the best funded budget among the
    // chosen logos' sponsors applies its discount (single photos only).
    // The buyer is charged price - discount; the photographer still earns
    // the full price (see recordPurchaseSplit).
    let budgetId = null, discountCents = 0, originalCents = null;
    if (logoIds.length) {
      const best = await pool.query(
        `SELECT b.id, b.discount_cents FROM sponsor_budgets b
         WHERE ${SPONSOR_BUDGET_LIVE_SQL} AND b.applies_to = 'photo' AND b.discount_cents > 0
           AND ${PHOTO_BUDGET_LEFT_SQL} >= b.discount_cents
           AND (b.event_id IS NULL OR b.event_id = $2)
           AND b.sponsor_id IN (SELECT sponsor_id FROM sponsor_logos WHERE id = ANY($1::UUID[]))
           AND ${notOwnSponsorSql('$3')}
         ORDER BY b.discount_cents DESC LIMIT 1`,
        [logoIds, mediaEventId, buyer.id]);
      if (best.rows.length) {
        const bud = best.rows[0];
        discountCents = cappedSponsorDiscount(bud.discount_cents, amount);
        if (discountCents > 0 && discountCents < amount) {
          budgetId = bud.id;
          originalCents = amount;
          amount = amount - discountCents;
        }
      }
    }
    // ---- Already-owned guard: a paid entitlement grants lifetime re-downloads,
    // so selling the same photo/package twice just double-charges the buyer.
    // Single photo: owned directly OR via any paid package containing it.
    // Package: owned directly (same package_id, paid).
    // Logo versions are exempt unless the identical logo set is owned.
    if (mediaId) {
      const owned = await pool.query(
        `SELECT id, license_tier FROM purchases
          WHERE status = 'paid' AND buyer_user_id = $2
            AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))
          LIMIT 1`,
        [mediaId, buyer.id]
      );
      if (owned.rows.length && await sameVersionOwned()) {
        return res.status(409).json({
          error: 'you already own this photo — download it from My photos',
          owned: true, license_tier: owned.rows[0].license_tier, purchase_id: owned.rows[0].id,
        });
      }
      const credOwned = await pool.query(
        `SELECT 1 WHERE ${creditOwnedSql('$2', '$1')} LIMIT 1`,
        [mediaId, buyer.id]
      );
      if (credOwned.rows.length) {
        return res.status(409).json({
          error: 'you already unlocked this photo with credits — download it from My photos',
          owned: true, license_tier: 'credit',
        });
      }
    } else if (packageId) {
      const owned = await pool.query(
        `SELECT id FROM purchases
          WHERE status = 'paid' AND buyer_user_id = $2 AND package_id = $1 LIMIT 1`,
        [packageId, buyer.id]
      );
      if (owned.rows.length) {
        return res.status(409).json({
          error: 'you already own this package — download it from My photos',
          owned: true, purchase_id: owned.rows[0].id,
        });
      }
    }
    if (idempotency_key) {
      // SECURITY: same-key retry after success must not mint a second charge
      // (the temp-table cache below is connection-local and can't be relied
      // on across requests).
      const paidDup = await pool.query(
        `SELECT id FROM purchases WHERE idempotency_key = $1 AND buyer_user_id = $2 AND status = 'paid' LIMIT 1`,
        [String(idempotency_key), buyer.id]
      ).catch(() => ({ rows: [] }));
      if (paidDup.rows.length) {
        return res.status(409).json({ error: 'already paid — download it from My photos instead of paying again', paid: true });
      }
      const prior = await pool.query(
        `SELECT p.id, p.status, s.checkout_url FROM purchases p
          LEFT JOIN (SELECT purchase_id, checkout_url FROM stripe_checkout_cache) s ON s.purchase_id = p.id
          WHERE p.idempotency_key = $1 AND p.buyer_user_id = $2`,
        [String(idempotency_key), buyer.id]
      ).catch(() => ({ rows: [] }));
      if (prior.rows.length && prior.rows[0].checkout_url) {
        return res.status(200).json({ data: { purchase_id: prior.rows[0].id, checkout_url: prior.rows[0].checkout_url, reused: true } });
      }
    }
    // P1 wallet: buyer may cover part (or all) with account balance.
    // Abandoned holds are released by the janitor + buyer cancel endpoint.
    // Guests always pay by card — spending account balance requires a login.
    let useBalance = Number(req.body?.use_balance_cents);
    if (!Number.isFinite(useBalance) || useBalance < 0) useBalance = 0;
    if (buyer.guest) useBalance = 0;
    useBalance = Math.min(Math.floor(useBalance), amount);
    expireHolds(pool).catch(() => {});
    let purchaseId;
    let stripeAmount = amount;
    if (useBalance > 0) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (idempotency_key) {
          const prior = await lockIdempotency(client, buyer.id, idempotency_key);
          if (prior) {
            await client.query('ROLLBACK');
            if (prior.status === 'paid') {
              return res.status(409).json({ error: 'already paid — download it from My photos instead of paying again', paid: true });
            }
            return res.status(200).json({ data: { purchase_id: prior.id, checkout_url: null, reused: true, pending: true } });
          }
        }
        const locked = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [buyer.id]);
        if (!locked.rows.length) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: 'account not found' });
        }
        await reserveSponsorDiscounts(client, [{ budgetId, originalCents, amount }]);
        const ins = await client.query(
          `INSERT INTO purchases (media_id, package_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key, balance_used_cents, stripe_amount_cents, original_amount_cents, sponsor_budget_id, logo_template, logo_theme, logo_variant, logo_sig, design_class, design_subject, design_result)
            VALUES ($1, $2, $3, $4, $5, $6, 'NZD', 'pending', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
          [mediaId, packageId, buyerEmail, buyer.id, tierId, amount, idempotency_key || null, useBalance, amount - useBalance, originalCents, budgetId, logoTemplate, logoTheme, logoVariant, logoSig(logoTemplate, logoTheme, logoVariant, logoIds, designTags), designTags?.class_name || null, designTags?.subject || null, designTags?.result || null]
        );
        purchaseId = ins.rows[0].id;
        if (logoIds.length) {
          await linkPurchaseLogos(client, purchaseId, logoIds, resolveLogoPositions(req.body?.sponsor_logo_positions, logoIds));
        }
        await reserveBalance(client, buyer.id, useBalance, purchaseId);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        if (e.code === '23505' && e.constraint === 'purchases_paid_media_version') {
          return res.status(409).json({ error: 'you already own this photo — download it from My photos' });
        }
        if (e.status) return res.status(e.status).json({ error: e.message });
        throw e;
      } finally {
        client.release();
      }
      stripeAmount = amount - useBalance;
    } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (idempotency_key) {
        const prior = await lockIdempotency(client, buyer.id, idempotency_key);
        if (prior) {
          await client.query('ROLLBACK');
          if (prior.status === 'paid') {
            return res.status(409).json({ error: 'already paid — download it from My photos instead of paying again', paid: true });
          }
          return res.status(200).json({ data: { purchase_id: prior.id, checkout_url: null, reused: true, pending: true } });
        }
      }
      await reserveSponsorDiscounts(client, [{ budgetId, originalCents, amount }]);
      const { rows } = await client.query(
        `INSERT INTO purchases (media_id, package_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key, balance_used_cents, stripe_amount_cents, original_amount_cents, sponsor_budget_id, logo_template, logo_theme, logo_variant, logo_sig, design_class, design_subject, design_result)
          VALUES ($1, $2, $3, $4, $5, $6, 'NZD', 'pending', $7, 0, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
        [mediaId, packageId, buyerEmail, buyer.id, tierId, amount, idempotency_key || null, amount, originalCents, budgetId, logoTemplate, logoTheme, logoVariant, logoSig(logoTemplate, logoTheme, logoVariant, logoIds, designTags), designTags?.class_name || null, designTags?.subject || null, designTags?.result || null]
      );
      purchaseId = rows[0].id;
      if (logoIds.length) {
        await linkPurchaseLogos(client, purchaseId, logoIds, resolveLogoPositions(req.body?.sponsor_logo_positions, logoIds));
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      // Concurrent duplicate checkouts both pass the owned-guard; the paid
      // unique index fails the second commit instead.
      if (e.code === '23505' && e.constraint === 'purchases_paid_media_version') {
        return res.status(409).json({ error: 'you already own this photo — download it from My photos' });
      }
      throw e;
    } finally {
      client.release();
    }
    }
    // Fully covered by balance: no Stripe session — complete inline.
    if (stripeAmount <= 0) {
      const paid = await markPaidAndNotify([purchaseId], {
        auditFn: (rows) => audit(req, 'media.purchase.balance', 'purchase', purchaseId, { balance_used_cents: useBalance }),
      });
      if (!paid.length) return res.status(409).json({ error: 'checkout expired — try again' });
      return res.status(201).json({ data: { purchase_id: purchaseId, paid: true } });
    }
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: buyerEmail,
      line_items: [{
        price_data: {
          currency: 'nzd',
          product_data: { name: title.slice(0, 120) },
          unit_amount: stripeAmount,
        },
        quantity: 1,
      }],
      ...stripeReturnUrls(req.body, purchaseId),
      metadata: { purchase_id: purchaseId },
    }, { idempotencyKey: idempotency_key ? `co-${idempotency_key}` : `co-${purchaseId}` });
    await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = $1', [purchaseId, session.id]);
    try {
      await pool.query(
        `CREATE TEMPORARY TABLE IF NOT EXISTS stripe_checkout_cache (purchase_id UUID, checkout_url TEXT)
          ON COMMIT DELETE ROWS`
      );
    } catch { /* temp cache optional */ }
    res.status(201).json({ data: { purchase_id: purchaseId, checkout_url: session.url } });
  }));

  // Prices one batch photo/package item (read-only). Throws with .status.
  async function priceBatchItem(q, authUser, it, idx, fail) {
    const { media_id, package_id, license_tier } = it || {};
    if (!!media_id === !!package_id) fail(idx, 400, 'each item needs exactly one of {media_id, package_id}');
    if (media_id && !UUID_RE.test(String(media_id))) fail(idx, 400, 'bad media_id');
    if (package_id && !UUID_RE.test(String(package_id))) fail(idx, 400, 'bad package_id');
    if (license_tier !== undefined && license_tier !== null && !TIER_RE.test(String(license_tier))) fail(idx, 400, 'bad license_tier');
    let tierId = license_tier || null, amount, title, mediaId = null, packageId = null;
    // Sponsor optionals ride every priced item; only single photos set them.
    let logoIds = [], logoPositions = {}, logoTemplate = 'corner', logoTheme = 'light', logoVariant = null;
    let designTags = null;
    let originalCents = null, budgetId = null;
    if (media_id) {
      const m = await q.query(
        `SELECT m.*, COALESCE(pp.price_cents, t.price_cents) AS tier_price, t.label AS tier_label,
            t.applies_to AS tier_applies
           FROM media m LEFT JOIN license_tiers t ON t.id = $2
           LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
          WHERE m.id = $1 AND m.status = 'published'
            AND (m.source = 'studio'
              OR ($2 = 'sponsor-repost' AND m.source IN ('email', 'admin', 'web') AND m.price_cents IS NULL))`,
        [media_id, tierId]
      );
      if (!m.rows.length) fail(idx, 404, 'photo not found or not for sale');
      const repostRefusal = sponsorRepostRefusal(tierId, m.rows[0], authUser);
      if (repostRefusal) fail(idx, 403, repostRefusal);
      try {
        const buyerUid = await privateOrderBuyer(q, String(media_id));
        if (buyerUid && buyerUid !== authUser.id) fail(idx, 404, 'photo not found or not for sale');
      } catch { /* gate optional */ }
      const row = m.rows[0];
      if (tierId && !row.tier_label) fail(idx, 400, 'unknown license tier');
      if (tierId) {
        const vis = await q.query(
          'SELECT COALESCE(is_hidden, FALSE) AS hidden FROM license_tiers WHERE id = $1', [tierId]);
        if (vis.rows.length && vis.rows[0].hidden) fail(idx, 400, 'license tier is not available');
        if (row.tier_applies && row.tier_applies !== 'both' && row.tier_applies !== row.kind) {
          fail(idx, 400, `license tier does not apply to ${row.kind}s`);
        }
      }
      if (!tierId) {
        const kindTier = row.kind === 'reel' ? 'reel' : 'web';
        const dflt = await q.query('SELECT * FROM license_tiers WHERE id = $1', [row.license_default || kindTier]);
        const applies = dflt.rows[0]?.applies_to || 'both';
        if (dflt.rows[0] && !dflt.rows[0].is_hidden && (applies === 'both' || applies === row.kind)) {
          tierId = dflt.rows[0].id;
          amount = dflt.rows[0].price_cents;
        } else {
          // Default missing, hidden or for the other kind: use this kind's one price.
          const own = await q.query('SELECT * FROM license_tiers WHERE id = $1', [kindTier]);
          tierId = own.rows[0]?.id || kindTier;
          amount = own.rows[0]?.price_cents;
        }
        // The photographer's own price for this tier wins over the platform default (migration 106).
        const ownPrice = await q.query(
          'SELECT price_cents FROM photographer_prices WHERE photographer_id = $1 AND tier_id = $2', [row.photographer_id, tierId]);
        if (ownPrice.rows[0]) amount = ownPrice.rows[0].price_cents;
      } else {
        amount = row.tier_price;
      }
      if (!Number.isInteger(amount) || amount <= 0) fail(idx, 409, 'no price set for this photo');
      // ---- Sponsor logos per item (mirrors single checkout). Packages
      // never carry logos; the discount is an estimate here — the final
      // budget application happens in recordPurchaseSplit at paid time.
      const sLogos = it.sponsor_logo_ids;
      if (sLogos !== undefined && sLogos !== null) {
        if (!media_id) fail(idx, 400, 'sponsor logos are for single photos only');
        try {
          logoIds = await resolveLogoIds(sLogos, authUser.id);
        } catch (e) { fail(idx, e.status || 400, e.message); }
        const tpl = it.sponsor_logo_template;
        if (tpl !== undefined && tpl !== null) {
          const t = String(tpl).toLowerCase();
          if (!['corner', 'banner', 'top', 'minimal', 'winner', 'bottombar'].includes(t)) {
            fail(idx, 400, 'sponsor_logo_template must be corner|banner|top|minimal|winner|bottombar');
          }
          logoTemplate = t;
        }
        const th = it.sponsor_logo_theme;
        if (th !== undefined && th !== null) {
          const tt = String(th).toLowerCase();
          if (!['light', 'dark'].includes(tt)) fail(idx, 400, 'sponsor_logo_theme must be light|dark');
          logoTheme = tt;
        }
        const { isVariant: isLogoVariant, templateOf: variantTemplateOf } = require('../lib/logoBake');
        const vv = it.sponsor_logo_variant;
        if (vv !== undefined && vv !== null) {
          const v = String(vv).toLowerCase();
          if (!isLogoVariant(v)) fail(idx, 400, 'unknown sponsor_logo_variant');
          if (variantTemplateOf(v) !== logoTemplate) fail(idx, 400, 'sponsor_logo_variant does not match sponsor_logo_template');
          logoVariant = v;
        }
        logoPositions = resolveLogoPositions(it.sponsor_logo_positions, logoIds);
        if (it.design_tags !== undefined && it.design_tags !== null) {
          if (!logoIds.length) fail(idx, 400, 'design_tags need sponsor logos on the same item');
          try {
            designTags = resolveDesignTags(it.design_tags);
          } catch (e) { fail(idx, e.status || 400, e.message); }
        }
        if (logoIds.length) {
          const best = await q.query(
            `SELECT b.id, b.discount_cents FROM sponsor_budgets b
              WHERE ${SPONSOR_BUDGET_LIVE_SQL} AND b.applies_to = 'photo' AND b.discount_cents > 0
                AND ${PHOTO_BUDGET_LEFT_SQL} >= b.discount_cents
                AND (b.event_id IS NULL OR b.event_id = $2)
                AND b.sponsor_id IN (SELECT sponsor_id FROM sponsor_logos WHERE id = ANY($1::UUID[]))
                AND ${notOwnSponsorSql('$3')}
              ORDER BY b.discount_cents DESC LIMIT 1`,
            [logoIds, row.event_id || null, authUser.id]
          );
          if (best.rows.length) {
            const dc = cappedSponsorDiscount(best.rows[0].discount_cents, amount);
            if (dc > 0 && dc < amount) {
              budgetId = best.rows[0].id;
              originalCents = amount;
              amount = amount - dc;
            }
          }
        }
      }
      const owned = await q.query(
        `SELECT id, license_tier FROM purchases
          WHERE status = 'paid' AND buyer_user_id = $2
            AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))
          LIMIT 1`,
        [media_id, authUser.id]
      );
      if (owned.rows.length) {
        // Logo versions are their own product (mirrors single checkout):
        // same photo + identical version owned → 409, otherwise buyable.
        // A plain buy only collides with a plain version already owned.
        let sameSet = false;
        {
          const prior = await q.query(
            `SELECT p.id, COALESCE(p.logo_variant, '') AS logo_variant,
              COALESCE(p.design_class, '') AS design_class,
              COALESCE(p.design_subject, '') AS design_subject,
              COALESCE(p.design_result, '') AS design_result FROM purchases p
              WHERE p.status = 'paid' AND p.buyer_user_id = $2 AND p.media_id = $1
                AND COALESCE(p.logo_template, 'corner') = $3
                AND COALESCE(p.logo_theme, 'light') = $4`,
            [media_id, authUser.id, logoTemplate, logoTheme]);
          const want = logoIds.slice().sort();
          const wantVariant = logoVariant || '';
          const wantClass = designTags?.class_name || '';
          const wantSubject = designTags?.subject || '';
          const wantResult = designTags?.result || '';
          for (const pr of prior.rows) {
            if ((pr.logo_variant || '') !== wantVariant) continue;
            if ((pr.design_class || '') !== wantClass) continue;
            if ((pr.design_subject || '') !== wantSubject) continue;
            if ((pr.design_result || '') !== wantResult) continue;
            const cur = await q.query(
              'SELECT sponsor_logo_id FROM purchase_sponsor_logos WHERE purchase_id = $1 ORDER BY sponsor_logo_id',
              [pr.id]);
            const have = cur.rows.map((r) => r.sponsor_logo_id).sort();
            if (have.length === want.length && have.every((v, i) => v === want[i])) { sameSet = true; break; }
          }
        }
        if (sameSet) fail(idx, 409, 'you already own this photo — download it from My photos');
      }
      const credOwned = await q.query(
        `SELECT 1 WHERE ${creditOwnedSql('$2', '$1')} LIMIT 1`,
        [media_id, authUser.id]
      );
      if (credOwned.rows.length) fail(idx, 409, 'you already unlocked this photo with credits');
      title = `${row.horse_id || row.rider_id ? '' : 'Event '}photo${row.moment ? ` (${row.moment})` : ''} · ${tierId}`;
      mediaId = row.id;
    } else {
      const pk = await q.query(`SELECT * FROM packages WHERE id = $1 AND status = 'published'`, [package_id]);
      if (!pk.rows.length) fail(idx, 404, 'package not found or not for sale');
      amount = earlyPriceOf(pk.rows[0]) ?? pk.rows[0].price_cents;
      if (!Number.isInteger(amount) || amount <= 0) fail(idx, 409, 'no price set for this package');
      const owned = await q.query(
        `SELECT id FROM purchases WHERE status = 'paid' AND buyer_user_id = $2 AND package_id = $1 LIMIT 1`,
        [package_id, authUser.id]
      );
      if (owned.rows.length) fail(idx, 409, 'you already own this package — download it from My photos');
      title = pk.rows[0].title;
      packageId = pk.rows[0].id;
    }
    return { mediaId, packageId, tierId, amount, title, originalCents, budgetId, logoIds, logoPositions, logoTemplate, logoTheme, logoVariant, designTags };
  }

  // Validates a reel-order payload (read-only). Throws with .status.
  // Returns prepared fields for insertReelOrder.
  async function prepareReelOrder(q, authUser, buyerEmail, b) {
    const bad = (status, error) => { const e = new Error(error); e.status = status; throw e; };
    if (!b.product_id || !UUID_RE.test(String(b.product_id))) bad(400, 'need {product_id}');
    const horseName = String(b.horse_name || '').trim().slice(0, 120);
    if (!horseName) bad(400, 'need {horse_name} (one horse per order)');
    // The rider is who gets filmed; optional for older clients.
    const riderName = String(b.rider_name || '').trim().slice(0, 120) || null;
    const musicMode = String(b.music_mode || 'choose_for_me');
    if (!REEL_MUSIC.includes(musicMode)) bad(400, 'music_mode must be choose_for_me|title|none');
    const musicTitle = String(b.music_title || '').trim().slice(0, 160);
    if (musicMode === 'title' && !musicTitle) bad(400, 'music_title is required when music_mode=title');
    const prod = await q.query(
      `SELECT rp.*, e.name AS event_name FROM reel_products rp
        LEFT JOIN events e ON e.id = rp.event_id WHERE rp.id = $1`, [String(b.product_id)]);
    if (!prod.rows.length || prod.rows[0].status !== 'published') {
      bad(404, 'reel product not found or not for sale');
    }
    const product = prod.rows[0];
    // Event-scoped products can only be ordered for their own event.
    let eventId = null;
    if (product.event_id) {
      eventId = product.event_id;
    } else if (b.event_id) {
      if (!UUID_RE.test(String(b.event_id))) bad(400, 'bad event_id');
      const ev = await q.query('SELECT id FROM events WHERE id = $1', [String(b.event_id)]);
      if (!ev.rows.length) bad(404, 'event not found');
      eventId = String(b.event_id);
    }
    if (!Number.isInteger(product.price_cents) || product.price_cents <= 0) {
      bad(409, 'no price set for this reel product');
    }
    let shootingDate = null;
    if (b.shooting_date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.shooting_date))) bad(400, 'shooting_date must be YYYY-MM-DD');
      shootingDate = String(b.shooting_date);
    }
    return {
      product, eventId, shootingDate, horseName, riderName, musicMode,
      musicTitle: musicMode === 'title' ? musicTitle : null,
      ring: String(b.ring || '').slice(0, 80) || null,
      className: String(b.class_name || '').slice(0, 160) || null,
      backNumber: String(b.back_number || '').slice(0, 40) || null,
      phone: String(b.phone || '').slice(0, 40) || null,
      // Showcase opt-in: buyer allows the finished teaser in public galleries.
      // Unticked (default) = private to the buyer. Full file is always buyer-only.
      showcase: b.showcase === true || String(b.showcase).toLowerCase() === 'true',
      amount: product.price_cents,
      title: `${product.name} — ${horseName}`.slice(0, 120),
    };
  }

  // Inserts reel_orders + its purchases row (status pending/awaiting_payment).
  // used/stripe record wallet-balance splits so the batch webhook sum check
  // sees the same numbers for reel rows as for photo rows.
  async function insertReelOrder(q, authUser, buyerEmail, prep, idempotencyKey, used = 0, stripe = null) {
    const { rows: orows } = await q.query(
      `INSERT INTO reel_orders
        (product_id, event_id, buyer_user_id, buyer_email, shooting_date, ring, class_name,
         back_number, horse_name, music_mode, music_title, phone, price_cents, showcase, rider_name, status)
        VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'awaiting_payment')
        RETURNING id`,
      [prep.product.id, prep.eventId, authUser.id, buyerEmail, prep.shootingDate,
        prep.ring, prep.className, prep.backNumber,
        prep.horseName, prep.musicMode, prep.musicTitle,
        prep.phone, prep.amount, prep.showcase, prep.riderName]
    );
    const orderId = orows[0].id;
    let purchaseId;
    try {
      const { rows } = await q.query(
        `INSERT INTO purchases (reel_order_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key, balance_used_cents, stripe_amount_cents)
          VALUES ($1, $2, $3, NULL, $4, 'NZD', 'pending', $5, $6, $7) RETURNING id`,
        [orderId, buyerEmail, authUser.id, prep.amount, idempotencyKey, used, stripe === null ? prep.amount : stripe]
      );
      purchaseId = rows[0].id;
    } catch (e) {
      await q.query(`UPDATE reel_orders SET status = 'cancelled' WHERE id = $1`, [orderId]);
      throw e;
    }
    await q.query(`UPDATE reel_orders SET purchase_id = $2 WHERE id = $1`, [orderId, purchaseId]);
    return { orderId, purchaseId };
  }

  // POST /api/checkout/batch {items: [{media_id?, package_id?, license_tier?}...], email?, idempotency_key?}
  // One Stripe session for up to 20 photo/package items (the cart "Pay all"
  // button). Reel orders are excluded — they go through /api/reel-orders one
  // by one because each spins up its own fulfillment flow.
  app.post('/api/checkout/batch', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'checkout')) return res.status(429).json({ error: 'too many requests, try again later' });
    const { items, email, idempotency_key } = req.body || {};
    if (!Array.isArray(items) || !items.length || items.length > 20) {
      return res.status(400).json({ error: 'need items[1..20] (photos and packages only)' });
    }
    if (idempotency_key !== undefined && idempotency_key !== null && !/^[A-Za-z0-9_-]{8,128}$/.test(String(idempotency_key))) {
      return res.status(400).json({ error: 'bad idempotency_key' });
    }
    const buyer = await checkoutBuyer(req, email);
    const buyerEmail = normEmail(email || buyer.email);
    if (!EMAIL_RE.test(buyerEmail)) {
      return res.status(400).json({ error: 'need a valid {email}' });
    }
    if (idempotency_key) {
      // SECURITY: after a completed payment the same key must never mint a
      // second charge (the temp-table cache below is connection-local, so it
      // cannot be relied on across requests).
      const paidDup = await pool.query(
        `SELECT id FROM purchases WHERE idempotency_key = $1 AND buyer_user_id = $2 AND status = 'paid' LIMIT 1`,
        [String(idempotency_key), buyer.id]
      ).catch(() => ({ rows: [] }));
      if (paidDup.rows.length) {
        return res.status(409).json({ error: 'this cart was already paid — check My photos instead of paying again', paid: true });
      }
      const dup = await pool.query(
        `SELECT id FROM purchases WHERE idempotency_key = $1 AND buyer_user_id = $2 AND status = 'pending' LIMIT 1`,
        [String(idempotency_key), buyer.id]
      ).catch(() => ({ rows: [] }));
      if (dup.rows.length) return res.status(409).json({ error: 'a checkout for this cart is already in progress — finish it or wait a minute and retry', pending: true });
    }
    const fail = (idx, status, error) => {
      const e = new Error(items.length > 1 ? `Item ${idx + 1}: ${error}` : error);
      e.status = status; throw e;
    };
    // SECURITY: same photo/package twice in one batch would charge twice
    // (the owned-guard only sees paid rows, and both are still pending).
    const seen = new Set();
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx] || {};
      const sigLogos = it.sponsor_logo_ids === undefined || it.sponsor_logo_ids === null ? ''
        : (Array.isArray(it.sponsor_logo_ids) ? it.sponsor_logo_ids : [it.sponsor_logo_ids]).map(String).sort().join(',');
      const sig = it.media_id ? `m:${it.media_id}:${it.license_tier || ''}:${sigLogos}`
        : it.package_id ? `p:${it.package_id}` : `x:${idx}`;
      if (seen.has(sig)) fail(idx, 400, 'duplicate item in batch — remove it and retry');
      seen.add(sig);
    }
    const priced = [];
    for (let idx = 0; idx < items.length; idx++) {
      priced.push(await priceBatchItem(pool, buyer, items[idx], idx, fail));
    }
    const gross = priced.reduce((s, p) => s + p.amount, 0);
    // P1 wallet: balance covers part of the cart total, distributed
    // proportionally (exact to the cent). Guests pay by card only.
    let useBalance = Number(req.body?.use_balance_cents);
    if (!Number.isFinite(useBalance) || useBalance < 0) useBalance = 0;
    if (buyer.guest) useBalance = 0;
    useBalance = Math.min(Math.floor(useBalance), gross);
    expireHolds(pool).catch(() => {});
    let assigned = 0;
    const splits = priced.map((p, i) => {
      const used = i === priced.length - 1 ? useBalance - assigned : Math.floor((p.amount * useBalance) / gross);
      assigned += used;
      return { ...p, used, stripe: p.amount - used };
    });
    const ids = [];
    if (useBalance > 0) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (idempotency_key) {
          const prior = await lockIdempotency(client, buyer.id, idempotency_key);
          if (prior) {
            await client.query('ROLLBACK');
            if (prior.status === 'paid') {
              return res.status(409).json({ error: 'this cart was already paid — check My photos instead of paying again', paid: true });
            }
            return res.status(409).json({ error: 'a checkout for this cart is already in progress — finish it or wait a minute and retry', pending: true });
          }
        }
        const locked = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [buyer.id]);
        if (!locked.rows.length) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: 'account not found' });
        }
        // Sufficiency is checked ONCE against pre-batch state: sibling rows
        // of this same batch must not count as competing holds.
        const held = await client.query(
          `SELECT COALESCE(SUM(balance_used_cents), 0)::INT AS held FROM purchases
            WHERE buyer_user_id = $1 AND status = 'pending'`,
          [buyer.id]
        );
        if (useBalance > Number(locked.rows[0].balance_cents) - Number(held.rows[0].held)) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'insufficient balance for this checkout' });
        }
        await reserveSponsorDiscounts(client, splits);
        let running = Number(locked.rows[0].balance_cents);
        for (const p of splits) {
          const { rows } = await client.query(
            `INSERT INTO purchases (media_id, package_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key, balance_used_cents, stripe_amount_cents, original_amount_cents, sponsor_budget_id, logo_template, logo_theme, logo_variant, logo_sig, design_class, design_subject, design_result)
              VALUES ($1, $2, $3, $4, $5, $6, 'NZD', 'pending', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
            [p.mediaId, p.packageId, buyerEmail, buyer.id, p.tierId, p.amount, idempotency_key ? String(idempotency_key) : null, p.used, p.stripe, p.originalCents, p.budgetId, p.logoTemplate, p.logoTheme, p.logoVariant || null, logoSig(p.logoTemplate, p.logoTheme, p.logoVariant, p.logoIds, p.designTags), p.designTags?.class_name || null, p.designTags?.subject || null, p.designTags?.result || null]
          );
          ids.push(rows[0].id);
          if (Array.isArray(p.logoIds) && p.logoIds.length) {
            for (let i = 0; i < p.logoIds.length; i++) {
              await client.query(
                `INSERT INTO purchase_sponsor_logos (purchase_id, sponsor_logo_id, position)
                 VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
                [rows[0].id, p.logoIds[i], (p.logoPositions && p.logoPositions[p.logoIds[i]]) || LOGO_POSITIONS[i % LOGO_POSITIONS.length]]
              );
            }
          }
          if (p.used > 0) {
            running -= p.used;
            await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [buyer.id, running]);
            await client.query(
              `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id)
               VALUES ($1, 'spend', $2, $3, $4)`,
              [buyer.id, -p.used, running, rows[0].id]
            );
          }
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        if (e.code === '23505' && e.constraint === 'purchases_paid_media_version') {
          const bad = new Error('you already own this photo — download it from My photos');
          bad.status = 409; throw bad;
        }
        throw e;
      } finally {
        client.release();
      }
    } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (idempotency_key) {
        const prior = await lockIdempotency(client, buyer.id, idempotency_key);
        if (prior) {
          await client.query('ROLLBACK');
          if (prior.status === 'paid') {
            return res.status(409).json({ error: 'this cart was already paid — check My photos instead of paying again', paid: true });
          }
          return res.status(409).json({ error: 'a checkout for this cart is already in progress — finish it or wait a minute and retry', pending: true });
        }
      }
    await reserveSponsorDiscounts(client, priced);
    for (const p of priced) {
      try {
        const { rows } = await client.query(
          `INSERT INTO purchases (media_id, package_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key, balance_used_cents, stripe_amount_cents, original_amount_cents, sponsor_budget_id, logo_template, logo_theme, logo_variant, logo_sig, design_class, design_subject, design_result)
            VALUES ($1, $2, $3, $4, $5, $6, 'NZD', 'pending', $7, 0, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
          [p.mediaId, p.packageId, buyerEmail, buyer.id, p.tierId, p.amount, idempotency_key ? String(idempotency_key) : null, p.amount, p.originalCents, p.budgetId, p.logoTemplate, p.logoTheme, p.logoVariant || null, logoSig(p.logoTemplate, p.logoTheme, p.logoVariant, p.logoIds, p.designTags), p.designTags?.class_name || null, p.designTags?.subject || null, p.designTags?.result || null]
        );
        ids.push(rows[0].id);
        if (Array.isArray(p.logoIds) && p.logoIds.length) {
          for (let i = 0; i < p.logoIds.length; i++) {
            await client.query(
              `INSERT INTO purchase_sponsor_logos (purchase_id, sponsor_logo_id, position)
               VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
              [rows[0].id, p.logoIds[i], (p.logoPositions && p.logoPositions[p.logoIds[i]]) || LOGO_POSITIONS[i % LOGO_POSITIONS.length]]
            );
          }
        }
      } catch (e) {
        if (e.code === '23505' && e.constraint === 'purchases_paid_media_version') {
          const bad = new Error('you already own this photo — download it from My photos');
          bad.status = 409; throw bad;
        }
        throw e;
      }
    }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    }
    const total = priced.reduce((s, p) => s + p.amount, 0);
    const stripeTotal = splits.reduce((s, p) => s + p.stripe, 0);
    // Fully covered by balance: no Stripe session — complete inline.
    if (stripeTotal <= 0) {
      const paid = await markPaidAndNotify(ids, {
        auditFn: (rows) => audit(req, 'media.purchase.batch.balance', 'purchase', rows.map((r) => r.id).join(','), { balance_used_cents: useBalance }),
      });
      if (!paid.length) return res.status(409).json({ error: 'checkout expired — try again' });
      return res.status(201).json({ data: { purchase_ids: ids, total_cents: total, paid: true } });
    }
    const base = returnBase(req.body);
    const successPath = returnPath(req.body?.success_path, '/photos/success');
    const cancelPath = returnPath(req.body?.cancel_path, '/photos');
    const sep = successPath.includes('?') ? '&' : '?';
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: buyerEmail,
      line_items: splits.filter((p) => p.stripe > 0).map((p) => ({
        price_data: {
          currency: 'nzd',
          product_data: { name: p.title.slice(0, 120) },
          unit_amount: p.stripe,
        },
        quantity: 1,
      })),
      success_url: `${base}${successPath}${sep}purchases=${ids.join(',')}`,
      cancel_url: `${base}${cancelPath}`,
      metadata: { purchase_ids: JSON.stringify(ids) },
    }, { idempotencyKey: idempotency_key ? `cob-${idempotency_key}` : `cob-${ids[0]}` });
    await pool.query(`UPDATE purchases SET stripe_session_id = $2 WHERE id = ANY($1::UUID[])`, [ids, session.id]);
    res.status(201).json({ data: { purchase_ids: ids, total_cents: total, checkout_url: session.url } });
  }));

  // POST /api/checkout/combined {items: [{media_id?, package_id?, license_tier?}...],
  //   reels: [{product_id, horse_name, music_mode, ...}...], email?, idempotency_key?,
  //   cancel_path?, success_path?, use_balance_cents?}
  // ONE Stripe session for the whole cart: photo/package purchases AND
  // pre-book reel orders together. All rows are created in a single DB
  // transaction; the existing batch webhook path fulfills both kinds
  // (markPurchasesPaid flips awaiting_payment reel orders to pending).
  app.post('/api/checkout/combined', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'checkout')) return res.status(429).json({ error: 'too many requests, try again later' });
    const { items = [], reels = [], email, idempotency_key } = req.body || {};
    if (!Array.isArray(items) || !Array.isArray(reels)) {
      return res.status(400).json({ error: 'need {items[], reels[]}' });
    }
    const count = items.length + reels.length;
    if (count < 1 || count > 20) {
      return res.status(400).json({ error: 'need 1..20 items total (photos and pre-books together)' });
    }
    if (idempotency_key !== undefined && idempotency_key !== null && !/^[A-Za-z0-9_-]{8,128}$/.test(String(idempotency_key))) {
      return res.status(400).json({ error: 'bad idempotency_key' });
    }
    const buyer = await checkoutBuyer(req, email);
    // Helpers below take an authUser-shaped object; guests get a minimal one
    // (id + email are all the checkout flow ever reads).
    const buyerAuth = req.authUser || { id: buyer.id, email: buyer.email, role: 'PUBLIC' };
    const buyerEmail = normEmail(email || buyer.email);
    if (!EMAIL_RE.test(buyerEmail)) {
      return res.status(400).json({ error: 'need a valid {email}' });
    }
    if (idempotency_key) {
      // Same guards as batch: one key = one payment, never a second charge.
      const paidDup = await pool.query(
        `SELECT id FROM purchases WHERE idempotency_key = $1 AND buyer_user_id = $2 AND status = 'paid' LIMIT 1`,
        [String(idempotency_key), buyerAuth.id]
      ).catch(() => ({ rows: [] }));
      if (paidDup.rows.length) {
        return res.status(409).json({ error: 'this cart was already paid — check My photos instead of paying again', paid: true });
      }
      const dup = await pool.query(
        `SELECT id FROM purchases WHERE idempotency_key = $1 AND buyer_user_id = $2 AND status = 'pending' LIMIT 1`,
        [String(idempotency_key), buyerAuth.id]
      ).catch(() => ({ rows: [] }));
      if (dup.rows.length) return res.status(409).json({ error: 'a checkout for this cart is already in progress — finish it or wait a minute and retry', pending: true });
    }
    const fail = (idx, status, error) => {
      const e = new Error(count > 1 ? `Item ${idx + 1}: ${error}` : error);
      e.status = status; throw e;
    };
    // Same double-charge guards as batch, extended to reel payloads.
    const seen = new Set();
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx] || {};
      const sigLogos = it.sponsor_logo_ids === undefined || it.sponsor_logo_ids === null ? ''
        : (Array.isArray(it.sponsor_logo_ids) ? it.sponsor_logo_ids : [it.sponsor_logo_ids]).map(String).sort().join(',');
      const sig = it.media_id ? `m:${it.media_id}:${it.license_tier || ''}:${sigLogos}`
        : it.package_id ? `p:${it.package_id}` : `x:${idx}`;
      if (seen.has(sig)) fail(idx, 400, 'duplicate item in cart — remove it and retry');
      seen.add(sig);
    }
    // Price photos/packages (read-only) and validate reel payloads (read-only).
    const priced = [];
    for (let idx = 0; idx < items.length; idx++) {
      priced.push({ kind: 'photo', ...(await priceBatchItem(pool, buyerAuth, items[idx], idx, fail)) });
    }
    const preps = [];
    for (let i = 0; i < reels.length; i++) {
      const b = reels[i] || {};
      const sig = `r:${String(b.product_id || '').toLowerCase()}:${String(b.rider_name || '').trim().toLowerCase()}:${String(b.horse_name || '').trim().toLowerCase()}`;
      if (seen.has(sig)) fail(items.length + i, 400, 'duplicate pre-book in cart — remove it and retry');
      seen.add(sig);
      try {
        preps.push(await prepareReelOrder(pool, buyerAuth, buyerEmail, b));
      } catch (e) {
        fail(items.length + i, e.status || 500, e.message);
      }
    }
    const rows = [
      ...priced,
      ...preps.map((prep) => ({ kind: 'reel', prep, mediaId: null, packageId: null, tierId: null, amount: prep.amount, title: prep.title })),
    ];
    const gross = rows.reduce((s, p) => s + p.amount, 0);
    // P1 wallet: balance covers part of the combined total, distributed
    // proportionally (exact to the cent) — same math as batch.
    let useBalance = Number(req.body?.use_balance_cents);
    if (!Number.isFinite(useBalance) || useBalance < 0) useBalance = 0;
    if (buyer.guest) useBalance = 0; // card only without a login
    useBalance = Math.min(Math.floor(useBalance), gross);
    expireHolds(pool).catch(() => {});
    let assigned = 0;
    const splits = rows.map((p, i) => {
      const used = i === rows.length - 1 ? useBalance - assigned : Math.floor((p.amount * useBalance) / gross);
      assigned += used;
      return { ...p, used, stripe: p.amount - used };
    });
    const ids = [];
    const idem = idempotency_key ? String(idempotency_key) : null;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (idem) {
        const prior = await lockIdempotency(client, buyerAuth.id, idem);
        if (prior) {
          await client.query('ROLLBACK');
          if (prior.status === 'paid') {
            return res.status(409).json({ error: 'this cart was already paid — check My photos instead of paying again', paid: true });
          }
          return res.status(409).json({ error: 'a checkout for this cart is already in progress — finish it or wait a minute and retry', pending: true });
        }
      }
      const locked = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [buyerAuth.id]);
      if (!locked.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'account not found' });
      }
      // Sufficiency is checked ONCE against pre-checkout state: sibling rows
      // of this same checkout must not count as competing holds.
      const held = await client.query(
        `SELECT COALESCE(SUM(balance_used_cents), 0)::INT AS held FROM purchases
          WHERE buyer_user_id = $1 AND status = 'pending'`,
        [buyerAuth.id]
      );
      if (useBalance > Number(locked.rows[0].balance_cents) - Number(held.rows[0].held)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'insufficient balance for this checkout' });
      }
      await reserveSponsorDiscounts(client, splits);
      let running = Number(locked.rows[0].balance_cents);
      for (const p of splits) {
        if (p.kind === 'reel') {
          const { purchaseId } = await insertReelOrder(
            client, buyerAuth, buyerEmail, p.prep, idem, p.used, p.stripe);
          ids.push(purchaseId);
        } else {
          const { rows } = await client.query(
            `INSERT INTO purchases (media_id, package_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key, balance_used_cents, stripe_amount_cents, original_amount_cents, sponsor_budget_id, logo_template, logo_theme, logo_variant, logo_sig, design_class, design_subject, design_result)
              VALUES ($1, $2, $3, $4, $5, $6, 'NZD', 'pending', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
            [p.mediaId, p.packageId, buyerEmail, buyerAuth.id, p.tierId, p.amount, idem, p.used, p.stripe, p.originalCents, p.budgetId, p.logoTemplate, p.logoTheme, p.logoVariant || null, logoSig(p.logoTemplate, p.logoTheme, p.logoVariant, p.logoIds, p.designTags), p.designTags?.class_name || null, p.designTags?.subject || null, p.designTags?.result || null]
          );
          ids.push(rows[0].id);
          if (Array.isArray(p.logoIds) && p.logoIds.length) {
            for (let i = 0; i < p.logoIds.length; i++) {
              await client.query(
                `INSERT INTO purchase_sponsor_logos (purchase_id, sponsor_logo_id, position)
                 VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
                [rows[0].id, p.logoIds[i], (p.logoPositions && p.logoPositions[p.logoIds[i]]) || LOGO_POSITIONS[i % LOGO_POSITIONS.length]]
              );
            }
          }
        }
        if (p.used > 0) {
          running -= p.used;
          await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [buyerAuth.id, running]);
          await client.query(
            `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id)
              VALUES ($1, 'spend', $2, $3, $4)`,
            [buyerAuth.id, -p.used, running, ids[ids.length - 1]]
          );
        }
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      if (e.code === '23505' && e.constraint === 'purchases_paid_media_version') {
        const bad = new Error('you already own this photo — download it from My photos');
        bad.status = 409; throw bad;
      }
      // Parallel same-key combined checkout: same 409 as the pre-check.
      if (e.code === '23505' && e.constraint === 'purchases_idempotency_key' && idem) {
        return res.status(409).json({ error: 'a checkout for this cart is already in progress — finish it or wait a minute and retry', pending: true });
      }
      throw e;
    } finally {
      client.release();
    }
    const total = rows.reduce((s, p) => s + p.amount, 0);
    const stripeTotal = splits.reduce((s, p) => s + p.stripe, 0);
    // Fully covered by balance: no Stripe session — complete inline.
    if (stripeTotal <= 0) {
      const paid = await markPaidAndNotify(ids, {
        auditFn: (rows) => audit(req, 'media.purchase.combined.balance', 'purchase', rows.map((r) => r.id).join(','), { balance_used_cents: useBalance }),
      });
      if (!paid.length) return res.status(409).json({ error: 'checkout expired — try again' });
      return res.status(201).json({ data: { purchase_ids: ids, total_cents: total, paid: true } });
    }
    const base = returnBase(req.body);
    const successPath = returnPath(req.body?.success_path, '/photos/success');
    const cancelPath = returnPath(req.body?.cancel_path, '/photos');
    const sep = successPath.includes('?') ? '&' : '?';
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: buyerEmail,
      line_items: splits.filter((p) => p.stripe > 0).map((p) => ({
        price_data: {
          currency: 'nzd',
          product_data: { name: p.title.slice(0, 120) },
          unit_amount: p.stripe,
        },
        quantity: 1,
      })),
      success_url: `${base}${successPath}${sep}purchases=${ids.join(',')}`,
      cancel_url: `${base}${cancelPath}`,
      metadata: { purchase_ids: JSON.stringify(ids) },
    }, { idempotencyKey: idempotency_key ? `coc-${idempotency_key}` : `coc-${ids[0]}` });
    await pool.query(`UPDATE purchases SET stripe_session_id = $2 WHERE id = ANY($1::UUID[])`, [ids, session.id]);
    res.status(201).json({ data: { purchase_ids: ids, total_cents: total, checkout_url: session.url } });
  }));

  // Stripe webhook — must see the RAW body (express.raw here; the global
  // JSON parser in security.js skips this path).
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), asyncH(async (req, res) => {
    const sig = req.headers['stripe-signature'];
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      console.error('[webhook] STRIPE_WEBHOOK_SECRET unset');
      return res.status(500).json({ error: 'webhook unconfigured' });
    }
    let event;
    try {
      // Organisers' own Stripe accounts (Connect) post to a second endpoint with its own secret.
      const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(Boolean);
      let failure;
      for (const secret of secrets) {
        try { event = stripe().webhooks.constructEvent(req.body, sig, secret); failure = null; break; } catch (e) { failure = failure || e; }
      }
      if (failure) throw failure;
    } catch (e) {
      console.error('[webhook] signature failed:', e.message);
      audit(req, 'stripe.webhook.rejected', 'webhook', null, { reason: 'bad_signature' });
      return res.status(400).json({ error: 'webhook signature failed' });
    }
    const ok = (extra) => res.json({ received: true, ...extra });
    // From an organiser's connected account: only show entries are theirs.
    if (event.account && !(event.type === 'checkout.session.completed' && event.data.object?.metadata?.entry_order_ref)) return ok();
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object || {};
      // Merch orders (routes/merch.js) pay through the same webhook.
      if (session.metadata?.merch_order_ref) {
        await require('./merch').markMerchOrderPaid(req, session);
        return ok();
      }
      // EQ365 marketplace orders (routes/eq365.js).
      if (session.metadata?.eq365_order_ref) {
        await require('./eq365').markEq365Paid(req, session);
        return ok();
      }
      // Show entries (routes/entries.js) too.
      if (session.metadata?.entry_order_ref) {
        await require('./entries').markEntryPaid(req, String(session.metadata.entry_order_ref), session);
        return ok();
      }
      // Batch checkout (cart "Pay all"): one session, many purchases.
      const batchIds = (() => {
        try {
          const v = JSON.parse(session.metadata?.purchase_ids || 'null');
          return Array.isArray(v) && v.length && v.length <= 20 && v.every((id) => UUID_RE.test(String(id))) ? v : null;
        } catch { return null; }
      })();
      if (batchIds) {
        if (session.payment_status && session.payment_status !== 'paid') return ok();
        const cur = await pool.query(
          'SELECT id, amount_cents, stripe_amount_cents, buyer_email FROM purchases WHERE id = ANY($1::UUID[])', [batchIds]);
        if (!cur.rows.length || cur.rows.length !== batchIds.length) {
          console.error('[webhook] batch items missing', { want: batchIds.length, got: cur.rows.length });
          audit(req, 'stripe.webhook.rejected', 'webhook', session.id, { reason: 'items_missing', want: batchIds.length, got: cur.rows.length });
          return ok();
        }
        const sum = cur.rows.reduce((s, r) => s + Number(r.stripe_amount_cents ?? r.amount_cents), 0);
        if (typeof session.amount_total === 'number' && session.amount_total !== sum) {
          console.error('[webhook] batch amount mismatch', { expected: sum, got: session.amount_total });
          audit(req, 'stripe.webhook.rejected', 'webhook', session.id, { reason: 'amount_mismatch', expected: sum, got: session.amount_total });
          // Contract unchanged (still 200 to Stripe): stash the session id so
          // paid-but-pending rows stay findable in admin sales CSV by session.
          await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = ANY($1::UUID[])', [batchIds, session.id]).catch(() => {});
          return ok();
        }
        const email0 = cur.rows[0].buyer_email;
        if (session.customer_email && email0 &&
          String(session.customer_email).toLowerCase() !== String(email0).toLowerCase()) {
          console.error('[webhook] batch email mismatch');
          audit(req, 'stripe.webhook.rejected', 'webhook', session.id, { reason: 'email_mismatch' });
          await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = ANY($1::UUID[])', [batchIds, session.id]).catch(() => {});
          return ok();
        }
        await markPaidAndNotify(batchIds, {
          paymentIntent: session.payment_intent || null,
          auditFn: (rows) => audit(req, 'media.purchase.batch', 'purchase', rows.map((r) => r.id).join(','), { session: session.id, count: rows.length }),
        });
        await recordCheckoutFee(session.payment_intent, batchIds);
        await sendGuestClaimEmails(batchIds);
        return ok();
      }
      const purchaseId = session.metadata?.purchase_id;
      if (!purchaseId || !UUID_RE.test(String(purchaseId))) return ok();
      if (session.payment_status && session.payment_status !== 'paid') return ok();
      const cur = await pool.query('SELECT amount_cents, stripe_amount_cents, buyer_email FROM purchases WHERE id = $1', [purchaseId]);
      if (!cur.rows.length) return ok();
      // SECURITY: Stripe charges the remainder after balance (stripe_amount),
      // not the gross — compare against that (falls back to gross for old rows).
      const expected = cur.rows[0].stripe_amount_cents ?? cur.rows[0].amount_cents;
      if (typeof session.amount_total === 'number' && session.amount_total !== expected) {
        console.error('[webhook] amount mismatch', { purchaseId, expected, got: session.amount_total });
        audit(req, 'stripe.webhook.rejected', 'webhook', session.id, { reason: 'amount_mismatch', purchaseId, expected, got: session.amount_total });
        await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = $1', [purchaseId, session.id]).catch(() => {});
        return ok();
      }
      if (session.customer_email && cur.rows[0].buyer_email &&
        String(session.customer_email).toLowerCase() !== String(cur.rows[0].buyer_email).toLowerCase()) {
        console.error('[webhook] email mismatch', { purchaseId });
        audit(req, 'stripe.webhook.rejected', 'webhook', session.id, { reason: 'email_mismatch', purchaseId });
        await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = $1', [purchaseId, session.id]).catch(() => {});
        return ok();
      }
      await markPaidAndNotify([purchaseId], {
        paymentIntent: session.payment_intent || null,
        auditFn: (rows) => audit(req, 'media.purchase', 'purchase', purchaseId, { session: session.id }),
      });
      await recordCheckoutFee(session.payment_intent, [purchaseId]);
      await sendGuestClaimEmails([purchaseId]);
      return ok();
    }
    if (event.type === 'charge.refunded' || event.type === 'charge.refund.updated') {
      const ch = event.data.object || {};
      const pi = ch.payment_intent || null;
      const refunded = ch.amount_refunded ?? null;
      const total = ch.amount ?? null;
      if (!pi) return ok();
      if (refunded !== null && total !== null && refunded < total) {
        console.error('[webhook] partial refund, keeping paid', { pi, refunded, total });
        audit(req, 'media.refund.partial', 'payment', String(pi), { refunded, total });
        return ok();
      }
      await revokePayment(req, pi, { reason: `stripe refund ${pi}`, returnBalance: true, notice: 'refunded' });
      return ok();
    }
    // Chargeback: the bank takes the money the moment a dispute opens, so
    // the sale is revoked and its money undone right away. A won dispute
    // brings the money back but is restored by an admin (logged below).
    if (event.type === 'charge.dispute.created') {
      const d = event.data.object || {};
      if (!d.payment_intent) return ok();
      await revokePayment(req, d.payment_intent, { reason: `stripe dispute ${d.id || ''}`.trim(), returnBalance: false, notice: 'disputed' });
      return ok();
    }
    if (event.type === 'charge.dispute.closed') {
      const d = event.data.object || {};
      console.error('[webhook] dispute closed', { id: d.id, status: d.status, pi: d.payment_intent });
      audit(req, `media.dispute.${d.status || 'closed'}`, 'payment', String(d.payment_intent || ''), { dispute: d.id });
      return ok();
    }
    return ok();
  }));

  // Revoke everything a Stripe payment bought (refund or dispute): flip its
  // purchases paid -> refunded, freeze service rows, undo organizer share,
  // sponsor spend and wallet use. Merch orders take their own path.
  async function revokePayment(req, pi, { reason, returnBalance, notice }) {
    let sessionId = null;
    try {
      const sessions = await stripe().checkout.sessions.list({ payment_intent: String(pi), limit: 1 });
      sessionId = sessions.data[0]?.id || null;
    } catch (e) { console.error('[webhook] session lookup failed:', e.message); }
    const done = await pool.query(
      `UPDATE purchases SET status = 'refunded'
        WHERE status = 'paid' AND (stripe_payment_intent = $1 OR ($2::TEXT IS NOT NULL AND stripe_session_id = $2))
        RETURNING id`,
      [String(pi), sessionId]
    );
    if (!done.rows.length) await require('./merch').markMerchOrderRefunded(req, pi);
    if (done.rows.length) {
      audit(req, 'media.refund', 'purchase', done.rows.map((r) => r.id).join(','), { pi });
      // Freeze service products tied to refunded purchases. Photo/package
      // entitlements already gate on status='paid'; credit bundles and reel
      // orders get an explicit status flip so no stale 'active' row lingers.
      const ids = done.rows.map((r) => r.id);
      await pool.query(
        `UPDATE credit_bundles SET status = 'cancelled'
          WHERE purchase_id = ANY($1::UUID[]) AND status <> 'cancelled'`, [ids]
      ).catch(() => {});
      await pool.query(
        `UPDATE reel_orders SET status = 'cancelled'
          WHERE purchase_id = ANY($1::UUID[]) AND status NOT IN ('delivered', 'cancelled')`, [ids]
      ).catch(() => {});
      for (const id of ids) {
        try {
          const plan = await reversePurchase(pool, id, { reason, returnBalance });
          if (plan) audit(req, 'media.refund.reversed', 'purchase', id, { pi: String(pi), ...plan });
        } catch (e) {
          console.error('[webhook] reversal failed', { id, err: e.message });
          audit(req, 'media.refund.reverse_failed', 'purchase', id, { pi: String(pi), err: e.message });
        }
      }
      await notifyPurchases(ids, notice);
    }
  }

  // ---- Moment badges: suggest win/clear/debut from round_results ----
  // POST /admin/media/:id/suggest-moment
  app.post('/admin/media/:id/suggest-moment', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const m = await pool.query('SELECT photographer_id, horse_id, rider_id, event_id FROM media WHERE id = $1', [req.params.id]);
    if (!m.rows.length) return res.status(404).json({ error: 'media not found' });
    const ownSug = await ownPhotographerId(pool, req.authUser);
    if (ownSug && m.rows[0].photographer_id !== ownSug) return res.status(404).json({ error: 'media not found' });
    const { horse_id, rider_id, event_id } = m.rows[0];
    const out = { suggested: null, reasons: [] };
    if (horse_id || rider_id) {
      const cond = horse_id ? 'rr.horse_id = $1' : 'rr.rider_id = $1';
      const wins = await pool.query(
        `SELECT COUNT(*)::INT AS n FROM round_results rr WHERE ${cond} AND rr.finish_place = 1 AND class_id_visible(rr.class_id)`,
        [horse_id || rider_id]
      );
      const clears = await pool.query(
        `SELECT COUNT(*)::INT AS n, MIN(c.class_date) AS first FROM round_results rr
          JOIN classes c ON c.id = rr.class_id
          WHERE ${cond} AND rr.clear_round AND class_id_visible(rr.class_id)`,
        [horse_id || rider_id]
      );
      if (wins.rows[0].n > 0) { out.suggested = 'win'; out.reasons.push(`${wins.rows[0].n} career wins`); }
      else if (clears.rows[0].n > 0) { out.suggested = 'clear'; out.reasons.push(`${clears.rows[0].n} clears`); }
    }
    if (event_id && (horse_id || rider_id)) {
      const cond = horse_id ? 'rr.horse_id = $1' : 'rr.rider_id = $1';
      const prior = await pool.query(
        `SELECT COUNT(*)::INT AS n FROM round_results rr JOIN classes c ON c.id = rr.class_id
          WHERE ${cond} AND rr.event_id <> $2 AND c.class_date < (SELECT MIN(c2.class_date) FROM classes c2 JOIN round_results r2 ON r2.class_id = c2.id WHERE r2.event_id = $2 AND ${cond.replace('rr.', 'r2.')})`,
        [horse_id || rider_id, event_id]
      ).catch(() => ({ rows: [{ n: 1 }] }));
      if (prior.rows[0].n === 0) { out.suggested = out.suggested || 'debut'; out.reasons.push('first tracked event'); }
    }
    res.json({ data: out });
  }));

  // Download: session-owned entitlement → 303 to signed R2 URL (15 min).
  // Login required — the email oracle is closed.
  app.get('/api/media/:id/download', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const m = await pool.query('SELECT * FROM media WHERE id = $1 AND status = $2', [req.params.id, 'published']);
    if (!m.rows.length) return res.status(404).json({ error: 'photo not found' });
    if (!m.rows[0].storage_key) return res.status(409).json({ error: 'original not stored yet' });
    const ent = await pool.query(
      `SELECT 1 FROM purchases
        WHERE status = 'paid' AND buyer_user_id = $2
          AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))
        LIMIT 1`,
      [req.params.id, req.authUser.id]
    );
    const credEnt = ent.rows.length ? { rows: [] } : await pool.query(
      `SELECT 1 WHERE ${creditOwnedSql('$2', '$1')} LIMIT 1`,
      [req.params.id, req.authUser.id]
    );
    // Finished reel of the buyer's own reel order (linked at delivery).
    const reelEnt = (ent.rows.length || credEnt.rows.length) ? { rows: [] } : await pool.query(
      `SELECT 1 FROM reel_orders ro JOIN purchases p3 ON p3.id = ro.purchase_id
        WHERE p3.status = 'paid' AND p3.buyer_user_id = $2 AND ro.media_id = $1
          AND ro.status IN ('ready', 'delivered') LIMIT 1`,
      [req.params.id, req.authUser.id]
    );
    if (!ent.rows.length && !credEnt.rows.length && !reelEnt.rows.length) {
      return res.status(402).json({ error: 'purchase required' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    // Attachment filename so the browser downloads instead of navigating
    // to (and stranding the user on) the signed file URL.
    const ext = (String(m.rows[0].storage_key).split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const dlName = `boss-media-${String(req.params.id).slice(0, 8)}.${ext}`;
    // Community moments always download with the Boss Media corner mark at
    // full resolution: the raw original never leaves for a repost.
    if (COMMUNITY_SOURCES.includes(m.rows[0].source)) {
      const brandedKey = await ensureBrandedFile(m.rows[0]);
      if (!brandedKey) {
        res.setHeader('Retry-After', String(BRANDED_RETRY_AFTER_S));
        return res.status(503).type('text/plain').send(
          'Your Boss Media branded video is being prepared. Please try this download again in a few minutes.');
      }
      const brandedExt = brandedKey.split('.').pop();
      res.redirect(303, await mediaStore.signedDownloadUrl(brandedKey, 900, `boss-media-${String(req.params.id).slice(0, 8)}.${brandedExt}`));
      return;
    }
    // Option 1: a paid purchase carrying sponsor logos downloads the baked
    // variant (rendered once, cached as logo_variant_key) so both versions
    // are kept. Plain owners keep the original.
    // ?purchase=<uuid> pins the download to that owned version (library
    // per-version downloads); otherwise the latest logo version wins.
    let logoBuy;
    const wantPurchase = req.query?.purchase;
    if (wantPurchase !== undefined && wantPurchase !== null && wantPurchase !== '') {
      if (!UUID_RE.test(String(wantPurchase))) return res.status(400).json({ error: 'bad purchase id' });
      logoBuy = await pool.query(
        `SELECT p.id, p.logo_variant_key, p.logo_variant, COALESCE(p.logo_template, 'corner') AS logo_template,
           COALESCE(p.logo_theme, 'light') AS logo_theme, p.design_class, p.design_subject, p.design_result FROM purchases p
          WHERE p.status = 'paid' AND p.buyer_user_id = $2 AND p.id = $3
            AND (p.media_id = $1 OR p.package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))`,
        [req.params.id, req.authUser.id, String(wantPurchase)]
      );
      if (!logoBuy.rows.length) return res.status(404).json({ error: 'purchase not found' });
      if (!await pool.query(
        `SELECT 1 FROM purchase_sponsor_logos WHERE purchase_id = $1 LIMIT 1`,
        [logoBuy.rows[0].id]).then((r) => r.rows.length)) {
        res.redirect(303, await mediaStore.signedDownloadUrl(m.rows[0].storage_key, 900, dlName));
        return;
      }
    } else {
      logoBuy = await pool.query(
        `SELECT p.id, p.logo_variant_key, p.logo_variant, COALESCE(p.logo_template, 'corner') AS logo_template,
           COALESCE(p.logo_theme, 'light') AS logo_theme, p.design_class, p.design_subject, p.design_result FROM purchases p
          WHERE p.status = 'paid' AND p.buyer_user_id = $2 AND p.media_id = $1
            AND EXISTS (SELECT 1 FROM purchase_sponsor_logos l WHERE l.purchase_id = p.id)
          ORDER BY p.created_at DESC LIMIT 1`,
        [req.params.id, req.authUser.id]
      );
    }
    if (!logoBuy.rows.length) {
      // Credit unlock carrying sponsor logos: same baked variant as a paid
      // logo purchase (free — no discount involved). Cached per unlock so
      // re-downloads don't re-bake; re-picking the design clears the key.
      const cr = await pool.query(
        `SELECT cr.bundle_id, cr.sponsor_logo_ids, cr.logo_template, cr.logo_theme, cr.logo_variant,
                cr.logo_positions, cr.logo_variant_key, cr.design_class, cr.design_subject, cr.design_result
           FROM credit_redemptions cr JOIN credit_bundles cb ON cb.id = cr.bundle_id
           LEFT JOIN purchases pu ON pu.id = cb.purchase_id
          WHERE cb.buyer_user_id = $2 AND cr.media_id = $1
            AND (pu.status = 'paid' OR cb.purchase_id IS NULL)
            AND cr.sponsor_logo_ids IS NOT NULL AND cardinality(cr.sponsor_logo_ids) > 0
          ORDER BY cr.created_at DESC LIMIT 1`,
        [req.params.id, req.authUser.id]
      ).catch(() => ({ rows: [] }));
      if (cr.rows.length) {
        const c = cr.rows[0];
        let key = isCurrentBake(c.logo_variant_key) ? c.logo_variant_key : null;
        if (!key) {
          const act = await pool.query(
            `SELECT s.id, s.r2_key, sp.kind FROM sponsor_logos s JOIN sponsors sp ON sp.id = s.sponsor_id
              WHERE s.id = ANY($1::UUID[]) AND s.is_active`,
            [c.sponsor_logo_ids]
          ).catch(() => ({ rows: [] }));
          const pos = c.logo_positions || {};
          const links = (c.sponsor_logo_ids || []).map((id) => {
            const f = act.rows.find((r) => String(r.id) === String(id));
            return f ? { r2_key: f.r2_key, position: pos[String(id)] || 'bottom-left', kind: f.kind } : null;
          }).filter(Boolean);
          if (links.length) {
            const variantKey = `logos/credit-${c.bundle_id}-${req.params.id}-${BAKE_REV}.jpg`;
            const baked = await bakeDesignedVariant({
              mediaId: req.params.id, storageKey: m.rows[0].storage_key,
              logoVariant: c.logo_variant, logoTemplate: c.logo_template, logoTheme: c.logo_theme,
              links, variantKey,
              designTags: c.design_class || c.design_subject || c.design_result
                ? { class_name: c.design_class, subject: c.design_subject, result: c.design_result } : null,
            });
            key = baked.key;
            if (baked.fresh) {
              await pool.query(
                `UPDATE credit_redemptions SET logo_variant_key = $3 WHERE bundle_id = $1 AND media_id = $2`,
                [c.bundle_id, req.params.id, key]).catch(() => {});
              audit(req, 'media.logo_bake', 'media', req.params.id, { credit_bundle_id: c.bundle_id, logos: baked.logos, template: baked.template, theme: baked.theme });
            }
          }
        }
        if (key) {
          res.redirect(303, await mediaStore.signedDownloadUrl(key, 900, dlName));
          return;
        }
      }
      res.redirect(303, await mediaStore.signedDownloadUrl(m.rows[0].storage_key, 900, dlName));
      return;
    }
    const purchase = logoBuy.rows[0];
    const designed = await ensureDesignedVariant({
      purchaseId: purchase.id, mediaId: req.params.id, storageKey: m.rows[0].storage_key,
      logoVariant: purchase.logo_variant, logoTemplate: purchase.logo_template,
      logoTheme: purchase.logo_theme, logoVariantKey: purchase.logo_variant_key,
      designTags: purchase.design_class || purchase.design_subject || purchase.design_result
        ? { class_name: purchase.design_class, subject: purchase.design_subject, result: purchase.design_result } : null,
    });
    if (designed?.fresh) {
      audit(req, 'media.logo_bake', 'media', req.params.id, { purchase_id: purchase.id, logos: designed.logos, template: designed.template, theme: designed.theme });
    }
    res.redirect(303, await mediaStore.signedDownloadUrl(designed?.key || m.rows[0].storage_key, 900, dlName));
  }));

  // Render the buyer-chosen layout (migration 089). All sizing is relative
  // so portrait and landscape photos keep their own shape: corner overlays
  // on the photo itself; banner/winner extend the canvas with strips.
  // theme light|dark (migration 092): light renders the white wave strip
  // buyers see in the preview (WYSIWYG); dark keeps the legacy dark strip.
  async function bakeLogoTemplate(photoBuf, logoBufs, template, positions, ctx, theme = 'light') {
    const meta = await sharp(photoBuf).metadata();
    const W = meta.width || 1600, H = meta.height || 1000;
    const sized = async (buf, w) => sharp(buf).resize({ width: Math.max(40, Math.round(w)), withoutEnlargement: true }).toBuffer();
    if (template === 'corner') {
      const composites = [];
      for (let i = 0; i < logoBufs.length; i++) {
        const resized = await sized(logoBufs[i], W * 0.15);
        const gravity = positions[i] === 'bottom-right' ? 'southeast' : positions[i] === 'top-right' ? 'northeast' : 'southwest';
        const off = Math.round(W * 0.03);
        composites.push({ input: resized, gravity, top: off, left: off });
      }
      return sharp(photoBuf).composite(composites).jpeg({ quality: 90 }).toBuffer();
    }
    // "Supported by | logos" lockup shared by the strip templates.
    const stripLabel = async (stripW, stripH, y) => {
      const fs = Math.max(16, Math.round(stripH * 0.22));
      const label = Buffer.from(
        `<svg width="${stripW}" height="${stripH}" xmlns="http://www.w3.org/2000/svg">` +
        `<text x="${Math.round(stripW * 0.06)}" y="${Math.round(stripH * 0.56)}" font-family="sans-serif" font-size="${fs}" fill="#bbbbbb">Supported by</text>` +
        `<line x1="${Math.round(stripW * 0.06)}" y1="${Math.round(stripH * 0.68)}" x2="${Math.round(stripW * 0.20)}" y2="${Math.round(stripH * 0.68)}" stroke="#c5a44e" stroke-width="3"/></svg>`
      );
      return { input: label, top: y, left: 0 };
    };
    const stripLogos = async (y, stripH, padLeft) => {
      const items = [];
      for (const buf of logoBufs) items.push(await sized(buf, W * 0.16));
      const metas = await Promise.all(items.map((b) => sharp(b).metadata()));
      const gap = Math.round(W * 0.03);
      const totalW = metas.reduce((s, mm, i) => s + (mm.width || 0) + (i ? gap : 0), 0);
      let x = Math.max(padLeft, Math.round((W - totalW) / 2));
      const out = [];
      for (let i = 0; i < items.length; i++) {
        const lh = metas[i].height || 0;
        out.push({ input: items[i], top: Math.round(y + (stripH - lh) / 2), left: x });
        x += (metas[i].width || 0) + gap;
      }
      return out;
    };
    if (template === 'banner' || template === 'top' || template === 'bottombar') {
      // Slim white wave strip (light, 12% of photo height) exactly like the
      // buyer preview, or the legacy dark strip (dark).
      const stripH = Math.round(H * 0.12);
      const stripY = template === 'top' ? 0 : H;
      const photoY = template === 'top' ? stripH : 0;
      if (theme !== 'dark') {
        const waveH = Math.round(H * 0.06);
        const pad = Math.round(W * 0.032);
        const fs = Math.max(18, Math.round(W * 0.018));
        const bar = Math.max(2, Math.round(W * 0.002));
        const parts = [{ input: photoBuf, top: photoY, left: 0 }];
        if (template !== 'top') {
          parts.push({
            input: Buffer.from(
              `<svg width="${W}" height="${waveH}" viewBox="0 0 800 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">` +
              `<path d="M0 78 C160 60 260 96 420 74 C580 52 660 88 800 40 L800 120 L0 120 Z" fill="#ffffff"/>` +
              `<path d="M0 78 C160 60 260 96 420 74 C580 52 660 88 800 40" fill="none" stroke="#0e2233" stroke-width="7"/>` +
              `<path d="M0 84 C160 66 260 102 420 80 C580 58 660 94 800 46" fill="none" stroke="#d4a017" stroke-width="3"/></svg>`
            ), top: H - waveH, left: 0,
          });
        }
        parts.push({
          input: Buffer.from(
            `<svg width="${W}" height="${stripH}" xmlns="http://www.w3.org/2000/svg">` +
            (template === 'top' ? `<rect x="0" y="${stripH - bar * 2}" width="${W}" height="${bar * 2}" fill="#d4a017"/>` : '') +
            `<text x="${pad}" y="${Math.round(stripH * 0.46)}" font-family="sans-serif" font-size="${fs}" font-weight="bold" letter-spacing="${Math.max(1, Math.round(fs * 0.14))}" fill="#0e2233">SUPPORTED BY</text>` +
            `<rect x="${pad}" y="${Math.round(stripH * 0.58)}" width="${Math.round(W * 0.06)}" height="${bar}" fill="#d4a017"/></svg>`
          ), top: stripY, left: 0,
        });
        const items = [];
        for (const buf of logoBufs) items.push(await sized(buf, W * 0.16));
        const metas = await Promise.all(items.map((b) => sharp(b).metadata()));
        const gap = Math.round(W * 0.03);
        const totalW = metas.reduce((s, mm, i) => s + (mm.width || 0) + (i ? gap : 0), 0);
        let x = Math.max(pad, W - pad - totalW);
        for (let i = 0; i < items.length; i++) {
          const lh = metas[i].height || 0;
          parts.push({ input: items[i], top: Math.round(stripY + (stripH - lh) / 2), left: x });
          x += (metas[i].width || 0) + gap;
        }
        return sharp({ create: { width: W, height: H + stripH, channels: 3, background: '#ffffff' } })
          .composite(parts)
          .jpeg({ quality: 90 }).toBuffer();
      }
      // dark: legacy dark strip with "Supported by" on the left.
      const darkH = Math.round(H * (template === 'bottombar' ? 0.1 : 0.18));
      const darkY = template === 'top' ? 0 : H;
      const darkPhotoY = template === 'top' ? darkH : 0;
      const label = await stripLabel(W, darkH, darkY);
      const arts = await stripLogos(darkY, darkH, Math.round(W * 0.26));
      return sharp({ create: { width: W, height: H + darkH, channels: 3, background: '#141414' } })
        .composite([{ input: photoBuf, top: darkPhotoY, left: 0 }, label, ...arts])
        .jpeg({ quality: 90 }).toBuffer();
    }
    if (template === 'minimal') {
      // Photo untouched: translucent gradient foot with a small logo lockup.
      const gradH = Math.round(H * 0.22);
      const items = [];
      for (const buf of logoBufs.slice(0, 2)) items.push(await sized(buf, W * 0.13));
      const metas = await Promise.all(items.map((b) => sharp(b).metadata()));
      const gap = Math.round(W * 0.025);
      const totalW = metas.reduce((s, mm, i) => s + (mm.width || 0) + (i ? gap : 0), 0);
      const gx = Math.max(0, Math.round((W - totalW) / 2));
      const grad = Buffer.from(
        `<svg width="${W}" height="${gradH}" xmlns="http://www.w3.org/2000/svg">` +
        `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="black" stop-opacity="0"/>` +
        `<stop offset="1" stop-color="black" stop-opacity="0.55"/></linearGradient></defs>` +
        `<rect width="${W}" height="${gradH}" fill="url(#g)"/>` +
        `<text x="${gx}" y="${Math.round(gradH * 0.32)}" font-family="sans-serif" font-size="${Math.max(14, Math.round(gradH * 0.14))}" fill="#eeeeee">Supported by</text></svg>`
      );
      let x = gx;
      const arts = [];
      for (let i = 0; i < items.length; i++) {
        const lh = metas[i].height || 0;
        arts.push({ input: items[i], top: Math.round(H - gradH + gradH * 0.42 + (gradH * 0.5 - lh) / 2), left: x });
        x += (metas[i].width || 0) + gap;
      }
      return sharp(photoBuf)
        .composite([{ input: grad, gravity: 'south' }, ...arts])
        .jpeg({ quality: 90 }).toBuffer();
    }
    // winner: cream side panel (event/class/WINNER/rider) + sponsor strip,
    // like the show poster. Photo keeps its aspect via cover crop.
    const panelW = Math.round(W * 0.32);
    const stripH = Math.round(H * 0.16);
    const fs = Math.max(18, Math.round(panelW / 11));
    const lines = [
      { t: ctx.event || '', s: Math.round(fs * 0.72), c: '#5a5240', w: 'normal' },
      { t: ctx.className || '', s: Math.round(fs * 0.72), c: '#5a5240', w: 'normal' },
      { t: 'WINNER', s: Math.round(fs * 1.1), c: '#222222', w: 'bold' },
      { t: ctx.subject || '', s: Math.round(fs * 0.85), c: '#222222', w: 'bold' },
    ].filter((l) => l.t);
    let ty = Math.round(H * 0.12);
    const texts = lines.map((l) => {
      const y = ty; ty += Math.round(l.s * 1.7);
      return `<text x="${Math.round(panelW * 0.12)}" y="${y}" font-family="sans-serif" font-size="${l.s}" font-weight="${l.w}" fill="${l.c}">${escXml(l.t.slice(0, 60))}</text>`;
    }).join('');
    const panel = Buffer.from(
      `<svg width="${panelW}" height="${H}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="${panelW}" height="${H}" fill="#f3ecd9"/>${texts}</svg>`
    );
    const photoPart = await sharp(photoBuf).resize({ width: W - panelW, height: H, fit: 'cover' }).toBuffer();
    const items = [];
    for (const buf of logoBufs) items.push(await sized(buf, W * 0.14));
    const metas = await Promise.all(items.map((b) => sharp(b).metadata()));
    const gap = Math.round(W * 0.03);
    const totalW = metas.reduce((s, mm, i) => s + (mm.width || 0) + (i ? gap : 0), 0);
    let x = Math.max(0, Math.round((W - totalW) / 2));
    const strip = [];
    for (let i = 0; i < items.length; i++) {
      const lh = metas[i].height || 0;
      strip.push({ input: items[i], top: Math.round(H + (stripH - lh) / 2), left: x });
      x += (metas[i].width || 0) + gap;
    }
    return sharp({ create: { width: W, height: H + stripH, channels: 3, background: '#141414' } })
      .composite([{ input: panel, top: 0, left: 0 }, { input: photoPart, top: 0, left: panelW }, ...strip])
      .jpeg({ quality: 90 }).toBuffer();
  }
  async function bakeContext(mediaId) {
    try {
      const { rows } = await pool.query(
        `SELECT e.name AS event, c.name AS class_name, m.moment,
           NULLIF(CONCAT_WS(' × ', h.name, r.name), '') AS subject
         FROM media m LEFT JOIN events e ON e.id = m.event_id
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
         WHERE m.id = $1`, [mediaId]);
      return {
        event: rows[0]?.event || '', className: rows[0]?.class_name || '',
        subject: rows[0]?.subject || '', moment: rows[0]?.moment || '',
      };
    } catch {
      return { event: '', className: '', subject: '', moment: '' };
    }
  }

  // Core logo bake shared by paid purchases and credit unlocks.
  // links: [{ r2_key, position }] in bake order. Renders, stores at
  // variantKey, returns the key — persistence is the caller's job.
  // Returns the original storage key when there is nothing to bake
  // (no logo files readable). designTags overrides the canonical
  // class/subject for THIS file only (buyer's design, migration 096).
  async function bakeDesignedVariant({ mediaId, storageKey, logoVariant, logoTemplate, logoTheme, links, variantKey, designTags }) {
    const readKey = async (key) => {
      const { stream } = await mediaStore.getStream(key);
      const chunks = [];
      for await (const c of stream) chunks.push(c);
      return Buffer.concat(chunks);
    };
    const logoBufs = [];
    const logoPos = [];
    // Buyer's own (personal) sponsors bake in a separate "Rider sponsors" group.
    const logoKinds = [];
    for (const l of links) {
      try {
        logoBufs.push(await readKey(l.r2_key));
        logoPos.push(l.position);
        logoKinds.push(l.kind === 'personal' ? 'rider' : 'event');
      } catch {
        continue;
      }
    }
    if (!logoBufs.length) return { key: storageKey, fresh: false };
    const bakeCtx = await bakeContext(mediaId);
    // Buyer tag overrides win over canonical tags for this file only.
    if (designTags?.class_name) bakeCtx.className = designTags.class_name;
    // HIDE_NAMES = the buyer switched horse and rider names off.
    if (designTags?.subject) bakeCtx.subject = designTags.subject === HIDE_NAMES ? '' : designTags.subject;
    const template = ['corner', 'banner', 'top', 'minimal', 'winner', 'bottombar'].includes(logoTemplate) ? logoTemplate : 'corner';
    const theme = logoTheme === 'dark' ? 'dark' : 'light';
    // Exact-variant bake (WYSIWYG with the buyer preview). Legacy rows
    // (logo_variant NULL) keep the mapped-template bake as before.
    const { isVariant: isLogoVariant } = require('../lib/logoBake');
    const exactVariant = isLogoVariant(logoVariant) ? logoVariant : null;
    const baked = exactVariant
      ? await require('../lib/logoBake').bakeVariant({
          photoBuf: await readKey(storageKey), logoBufs, variant: exactVariant,
          positions: logoPos, ctx: bakeCtx, theme, designTags, kinds: logoKinds,
        })
      : await bakeLogoTemplate(
          await readKey(storageKey), logoBufs, template,
          logoPos, bakeCtx, theme
        );
    await mediaStore.putBuffer(variantKey, baked, 'image/jpeg');
    return { key: variantKey, fresh: true, logos: logoBufs.length, template, theme };
  }
  // Cached bakes carry the bake revision in their key. A file from an older
  // renderer (e.g. text drawn with a fallback font) is re-baked on next use.
  function isCurrentBake(key) {
    return !!key && String(key).endsWith(`-${BAKE_REV}.jpg`);
  }
  async function ensureDesignedVariant({ purchaseId, mediaId, storageKey, logoVariant, logoTemplate, logoTheme, logoVariantKey, designTags }) {
    if (!storageKey) return null;
    if (isCurrentBake(logoVariantKey)) return { key: logoVariantKey, fresh: false };
    const links = await pool.query(
      `SELECT s.r2_key, l.position, sp.kind FROM purchase_sponsor_logos l
       JOIN sponsor_logos s ON s.id = l.sponsor_logo_id
       JOIN sponsors sp ON sp.id = s.sponsor_id
       WHERE l.purchase_id = $1 AND s.is_active ORDER BY l.position`,
      [purchaseId]
    );
    const out = await bakeDesignedVariant({
      mediaId, storageKey, logoVariant, logoTemplate, logoTheme,
      links: links.rows, variantKey: `logos/${purchaseId}-${BAKE_REV}.jpg`, designTags,
    });
    if (out.fresh) await pool.query('UPDATE purchases SET logo_variant_key = $2 WHERE id = $1', [purchaseId, out.key]);
    return out;
  }

  // ---- Buyer-nominated sponsor logos (§2.2): a logged-in client uploads
  // their OWN sponsor's logo for their own designs. Personal sponsor rows
  // (sponsors.user_id) carry no budget, so no discount — and the public
  // picker (budget-gated) never lists them. resolveLogoIds restricts each
  // personal logo to its uploader, so one buyer can never spend another's.
  const buyerLogoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  });
  const BUYER_LOGO_MIMES = ['image/png', 'image/jpeg'];
  app.get('/api/my/sponsor-logos', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { rows } = await pool.query(
      `SELECT l.id, l.label, s.name AS sponsor_name FROM sponsor_logos l
       JOIN sponsors s ON s.id = l.sponsor_id
       WHERE s.user_id = $1 AND s.kind = 'personal' AND l.is_active AND s.is_active
       ORDER BY l.created_at DESC LIMIT 50`, [req.authUser.id]);
    res.json({ data: rows });
  }));
  app.post('/api/my/sponsor-logos', buyerLogoUpload.single('logo'), asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (await throttled(pool, req.ip, 'buyer-logo')) return res.status(429).json({ error: 'too many attempts, try later' });
    const label = String(req.body?.label || '').trim().slice(0, 100);
    if (!label) return res.status(400).json({ error: 'need {label} (brand name on the logo)' });
    const f = req.file;
    if (!f?.buffer?.length) return res.status(400).json({ error: 'need logo file (multipart, PNG/JPEG ≤2MB)' });
    const { fileTypeFromBuffer } = await import('file-type');
    const detected = await fileTypeFromBuffer(f.buffer).catch(() => null);
    const real = detected?.mime || '';
    // Never trust the client MIME/extension: sniff the real magic bytes.
    if (!BUYER_LOGO_MIMES.includes(real)) {
      return res.status(400).json({ error: 'logo must be a real PNG or JPEG image' });
    }
    const ext = ((detected?.ext || 'png').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 8)) || 'png';
    // One personal sponsor row per brand per buyer; budgets never attach
    // here, so a nomination alone unlocks no discount (see §2.2).
    let sp = await pool.query(
      "SELECT id FROM sponsors WHERE user_id = $1 AND kind = 'personal' AND lower(name) = lower($2)",
      [req.authUser.id, label]);
    if (!sp.rows.length) {
      sp = await pool.query(
        "INSERT INTO sponsors (user_id, name, kind) VALUES ($1, $2, 'personal') RETURNING id",
        [req.authUser.id, label]);
    }
    const sponsorId = sp.rows[0].id;
    const ins = await pool.query(
      `INSERT INTO sponsor_logos (sponsor_id, label, r2_key, mime, bytes)
       VALUES ($1, $2, '', $3, $4) RETURNING id`,
      [sponsorId, label, real, f.buffer.length]);
    const id = ins.rows[0].id;
    const key = `sponsors/${sponsorId}/${id}.${ext}`;
    try {
      await mediaStore.putBuffer(key, f.buffer, real);
    } catch (e) {
      // Don't leave an orphan row — the shop reads this table, and a logo
      // without bytes can never render.
      await pool.query('DELETE FROM sponsor_logos WHERE id = $1', [id]).catch(() => {});
      const err = new Error('logo storage unavailable — try again shortly');
      err.status = 502; throw err;
    }
    const done = (await pool.query(
      'UPDATE sponsor_logos SET r2_key = $2 WHERE id = $1 RETURNING id, label, mime, bytes, is_active, created_at',
      [id, key])).rows[0];
    audit(req, 'buyer.logo.upload', 'sponsor', sponsorId, { logo_id: id, label });
    res.status(201).json({ data: { ...done, sponsor_name: label } });
  }));
  // ---- Remove an own logo (soft delete like sponsor flow: past purchases
  // keep their baked files, but the logo leaves the picker at once).
  // Personal rows only — shared sponsor logos are untouchable here.
  app.delete('/api/my/sponsor-logos/:id', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const { rows } = await pool.query(
      `UPDATE sponsor_logos SET is_active = false
        WHERE id = $1 AND is_active AND sponsor_id IN (
          SELECT id FROM sponsors WHERE user_id = $2 AND kind = 'personal')
       RETURNING id, sponsor_id`,
      [String(req.params.id), req.authUser.id]);
    if (!rows.length) return res.status(404).json({ error: 'logo not found' });
    audit(req, 'buyer.logo.remove', 'sponsor', rows[0].sponsor_id, { logo_id: rows[0].id });
    res.json({ ok: true });
  }));

  // Option 3 decision: only the photo's own photographer (or ADMIN) may
  // approve/reject a sponsor logo request. Approval is permission only —
  // the sponsor then buys through the normal Option 1 flow.
  app.post('/api/studio/approvals/:id/decision', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { decision } = req.body || {};
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'decision must be approved|rejected' });
    const a = await pool.query(
      `SELECT a.*, m.photographer_id FROM logo_approvals a JOIN media m ON m.id = a.media_id WHERE a.id = $1`,
      [String(req.params.id)]);
    if (!a.rows.length) return res.status(404).json({ error: 'request not found' });
    if (a.rows[0].status !== 'pending') return res.status(409).json({ error: 'request already decided' });
    if (req.authUser.role !== 'ADMIN') {
      const ownId = await ownPhotographerId(pool, req.authUser);
      const mine = await pool.query('SELECT 1 FROM media WHERE id = $1 AND photographer_id = $2',
        [a.rows[0].media_id, ownId]);
      if (!mine.rows.length) return res.status(403).json({ error: 'not your photo' });
    }
    const done = (await pool.query(
      `UPDATE logo_approvals SET status = $2, decided_at = NOW() WHERE id = $1 RETURNING id, status, decided_at`,
      [String(req.params.id), decision])).rows[0];
    audit(req, 'logo.approval.decision', 'media', a.rows[0].media_id, { approval_id: done.id, decision });
    res.json({ data: done });
  }));

  // Single purchase status (owner-only; powers the success page).
  app.get('/api/purchases/:id', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const { rows } = await pool.query(
      `SELECT p.id, p.status, p.license_tier, p.amount_cents, p.created_at,
          m.id AS media_id, m.kind, COALESCE(e.name, re.name) AS event_name,
          COALESCE(h.name, ro.horse_name) AS horse, r.name AS rider,
          rp.name AS reel_product, ro.status AS reel_status
        FROM purchases p LEFT JOIN media m ON m.id = p.media_id
        LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        LEFT JOIN reel_orders ro ON ro.id = p.reel_order_id
        LEFT JOIN reel_products rp ON rp.id = ro.product_id
        LEFT JOIN events re ON re.id = ro.event_id
        WHERE p.id = $1 AND p.buyer_user_id = $2`,
      [req.params.id, req.authUser.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'purchase not found' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows[0] });
  }));

  // Batch purchase status (owner-only; powers receipts + success polling
  // without one request per purchase).
  app.get('/api/purchases', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const ids = String(req.query.ids || '').split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s)).slice(0, 20);
    if (!ids.length) return res.json({ data: [] });
    const { rows } = await pool.query(
      `SELECT p.id, p.status, p.license_tier, p.amount_cents, p.created_at,
          m.id AS media_id, m.kind, COALESCE(e.name, re.name) AS event_name,
          COALESCE(h.name, ro.horse_name) AS horse, r.name AS rider,
          rp.name AS reel_product, ro.status AS reel_status
        FROM purchases p LEFT JOIN media m ON m.id = p.media_id
        LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        LEFT JOIN reel_orders ro ON ro.id = p.reel_order_id
        LEFT JOIN reel_products rp ON rp.id = ro.product_id
        LEFT JOIN events re ON re.id = ro.event_id
        WHERE p.id = ANY($1::UUID[]) AND p.buyer_user_id = $2`,
      [ids, req.authUser.id]
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  // Buyer library ("my photos") — session-owned. Package purchases expand
  // to one row per contained photo so buyers can find what they paid for.
  app.get('/api/my/wallet', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const [bal, tx, holds] = await Promise.all([
      pool.query('SELECT balance_cents FROM users WHERE id = $1', [req.authUser.id]),
      pool.query(
        `SELECT w.kind, w.amount_cents, w.balance_after_cents, w.purchase_id, w.reason, w.created_at,
            COALESCE(o.name, cp.name) AS counterparty_name, e.name AS event_name
           FROM wallet_transactions w
           LEFT JOIN users cp ON cp.id = w.counterparty_user_id
           LEFT JOIN LATERAL (SELECT name FROM organizers
             WHERE user_id = w.counterparty_user_id AND is_active LIMIT 1) o ON true
           LEFT JOIN events e ON e.id = w.event_id
          WHERE w.user_id = $1
          ORDER BY w.created_at DESC LIMIT 20`,
        [req.authUser.id]
      ),
      pool.query(
        `SELECT id AS purchase_id, amount_cents, balance_used_cents, created_at
           FROM purchases WHERE buyer_user_id = $1 AND status = 'pending' AND balance_used_cents > 0
          ORDER BY created_at DESC LIMIT 20`,
        [req.authUser.id]
      ).catch(() => ({ rows: [] })),
    ]);
    if (!bal.rows.length) return res.status(404).json({ error: 'user not found' });
    // Organizers see their live share rate, so the page never promises a
    // hardcoded percentage the admin has since changed.
    const shareRate = canActAs(req.authUser, 'ORGANIZER') ? (await getRates(pool)).organizer : undefined;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: { balance_cents: bal.rows[0].balance_cents, transactions: tx.rows, holds: holds.rows, organizer_share_rate: shareRate } });
  }));
  // Buyer cancels their own unpaid balance hold (abandoned Stripe redirect).
  // Releases the reserved cents; completed payments stay final (no refunds).
  app.post('/api/my/wallet/cancel', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { purchase_id } = req.body || {};
    if (!purchase_id || !UUID_RE.test(String(purchase_id))) return res.status(400).json({ error: 'need {purchase_id}' });
    const own = await pool.query('SELECT id FROM purchases WHERE id = $1 AND buyer_user_id = $2', [String(purchase_id), req.authUser.id]);
    if (!own.rows.length) return res.status(404).json({ error: 'purchase not found' });
    const out = await releaseHold(pool, String(purchase_id), 'cancelled by buyer');
    if (!out) return res.status(409).json({ error: 'nothing to release — purchase already paid or has no balance hold' });
    res.json({ data: out });
  }));

  // ---- Organizer self-service (needRole ORGANIZER passes ADMIN too) ----
  async function myOrganizer(poolQ, userId) {
    const { rows } = await poolQ.query(
      'SELECT * FROM organizers WHERE user_id = $1 AND is_active', [userId]);
    return rows[0] || null;
  }
  const ORG_EVENT_FIELDS = ['name', 'venue', 'region', 'date_start', 'date_end', 'arena_type', 'description', 'image_url'];
  // Once Boss Media approves an event, these identify it (results, series,
  // pre-book, commission), so only an admin changes them (Imam, 2026-11-29).
  const ORG_LOCKED_FIELDS = ['name', 'venue', 'date_start', 'date_end'];
  // How far apart a same-named show still counts as a possible duplicate.
  const ORG_NAME_MATCH_DAYS = 45;
  const ORG_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  // YYYY-MM-DD from a body string or a pg DATE (parsed to local midnight), '' when unknown.
  const orgDay = (v) => {
    if (v instanceof Date && !Number.isNaN(v.getTime())) {
      return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    }
    const d = String(v || '').slice(0, 10);
    return ORG_DATE_RE.test(d) ? d : '';
  };
  // True when a body value really changes a stored field (dates compare as days,
  // so resending the same date from the form is not an edit).
  const orgFieldChanged = (f, next, stored) => (f.startsWith('date_')
    ? orgDay(String(next || '').trim()) !== orgDay(stored)
    : String(next ?? '').trim() !== String(stored ?? '').trim());
  const orgSlug = (name, date) => String(name || '').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    + `-${String(date || '').slice(0, 4)}`;

  // Events belonging to the organizer's own organization.
  app.get('/api/organizer/events', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    if (!org && req.authUser.role !== 'ADMIN') return res.status(403).json({ error: 'no organizer profile' });
    const { rows } = await pool.query(
      `SELECT e.*,
        (SELECT COUNT(*)::INT FROM classes c WHERE c.event_id = e.id) AS class_count,
        (SELECT COUNT(*)::INT FROM media m WHERE m.event_id = e.id AND m.status = 'published' AND m.source = 'studio') AS photo_count,
        COALESCE((SELECT SUM(pu.amount_cents) FROM purchases pu WHERE pu.status = 'paid' AND (
          pu.media_id IN (SELECT id FROM media WHERE event_id = e.id)
          OR pu.package_id IN (SELECT id FROM packages WHERE event_id = e.id)
          OR pu.reel_order_id IN (SELECT id FROM reel_orders WHERE event_id = e.id)
        )), 0)::INT AS gross_cents
       FROM events e ${org ? 'WHERE e.organizer_id = $1' : ''}
       ORDER BY e.date_start DESC LIMIT 200`,
      org ? [org.id] : []);
    res.json({ data: rows });
  }));

  // Events that may already be the show the organizer is about to list, so
  // they claim it instead of creating a copy. ?name=&date_start=&venue=&region=
  app.get('/api/organizer/events/match', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    const name = String(req.query.name || '').trim().slice(0, 120);
    const ds = orgDay(req.query.date_start);
    const venue = String(req.query.venue || '').trim().slice(0, 120);
    const region = String(req.query.region || '').trim().slice(0, 60);
    const likes = nameTokens(name).map((t) => `%${t}%`);
    if (!likes.length && !ds) return res.json({ data: [] });
    const { rows } = await pool.query(
      `SELECT e.id, e.name, e.venue, e.region, e.date_start, e.date_end, e.organizer_id,
          ((e.region IS NOT NULL AND $4 <> '' AND lower(e.region) = lower($4))
            OR (e.venue IS NOT NULL AND $5 <> '' AND lower(e.venue) LIKE '%' || lower($5) || '%')) AS near,
          EXISTS (SELECT 1 FROM event_claims c WHERE c.event_id = e.id AND c.organizer_id = $6 AND c.status = 'pending') AS claim_pending
         FROM events e
        WHERE e.is_active IS NOT FALSE AND e.review_status IS NULL
          AND (($1::DATE IS NOT NULL AND e.date_start BETWEEN $1::DATE - $2::INT AND $1::DATE + $2::INT)
            OR (cardinality($3::TEXT[]) > 0 AND e.name ILIKE ANY($3::TEXT[])
                AND ($1::DATE IS NULL OR e.date_start BETWEEN $1::DATE - $7::INT AND $1::DATE + $7::INT)
                AND ($1::DATE IS NOT NULL OR e.date_start >= CURRENT_DATE - $7::INT)))
        ORDER BY e.date_start LIMIT 80`,
      [ds || null, MATCH_DAYS, likes, region, venue, org?.id || null, ORG_NAME_MATCH_DAYS]);
    const ranked = rankEventMatches(name, ds, rows).map((r) => ({
      id: r.id, name: r.name, venue: r.venue, region: r.region, date_start: r.date_start, date_end: r.date_end,
      // Never name another organizer, only say the event is taken.
      linked: !r.organizer_id ? null : (org && r.organizer_id === org.id ? 'you' : 'other'),
      claim_pending: r.claim_pending,
    }));
    res.json({ data: ranked });
  }));

  // Ask Boss Media to link an existing event to your organization. An admin
  // approves it in Studio > Admin > Events, which also pays the late share.
  app.post('/api/organizer/events/:id/claim', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    if (!org) return res.status(403).json({ error: 'no organizer profile — wait for approval' });
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad event id' });
    const ev = await pool.query(
      'SELECT id, name, organizer_id, review_status, is_active FROM events WHERE id = $1', [req.params.id]);
    const e = ev.rows[0];
    if (!e || e.review_status || e.is_active === false) return res.status(404).json({ error: 'event not found' });
    if (e.organizer_id === org.id) return res.status(409).json({ error: 'this event is already yours' });
    const note = String(req.body?.note || '').trim().slice(0, 500) || null;
    try {
      const { rows } = await pool.query(
        `INSERT INTO event_claims (event_id, organizer_id, requested_by, note)
         VALUES ($1, $2, $3, $4) RETURNING id, event_id, status, note, created_at`,
        [e.id, org.id, req.authUser.id, note]);
      audit(req, 'event.claim', 'event', e.id, { organizer_id: org.id });
      alertAdminsToReview({
        title: `Claim: ${org.name} says they run ${e.name}`,
        body: `${org.name} asked to link ${e.name} to their organization${e.organizer_id ? ', which is already linked to another organizer' : ''}.${note ? ` Their note: ${note}` : ''}`,
      });
      res.status(201).json({ data: { ...rows[0], event_name: e.name } });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'you already asked for this event — Boss Media will get back to you' });
      throw err;
    }
  }));

  // Your claims, newest first, so My events can show what is waiting.
  app.get('/api/organizer/claims', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    if (!org) return res.json({ data: [] });
    const { rows } = await pool.query(
      `SELECT c.id, c.status, c.note, c.decided_note, c.created_at, c.decided_at,
          e.id AS event_id, e.name AS event_name, e.venue, e.date_start, e.date_end
         FROM event_claims c JOIN events e ON e.id = c.event_id
        WHERE c.organizer_id = $1
          AND (c.status = 'pending' OR c.decided_at > NOW() - INTERVAL '30 days')
        ORDER BY c.created_at DESC LIMIT 50`, [org.id]);
    res.json({ data: rows });
  }));

  app.post('/api/organizer/events', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    if (!org) return res.status(403).json({ error: 'no organizer profile — wait for approval' });
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const venue = String(b.venue || '').trim();
    const ds = String(b.date_start || ''), de = String(b.date_end || b.date_start || '');
    if (!name) return res.status(400).json({ error: 'need {name}' });
    if (!venue) return res.status(400).json({ error: 'need {venue}' });
    if (!ORG_DATE_RE.test(ds) || !ORG_DATE_RE.test(de)) {
      return res.status(400).json({ error: 'need {date_start, date_end} as YYYY-MM-DD' });
    }
    if (de < ds) return res.status(400).json({ error: 'date_end is before date_start' });
    // Anti-collision with results events: same name + same start date means
    // the event already exists, so claim it instead of cloning it.
    const dupe = await pool.query(
      'SELECT id, name FROM events WHERE lower(name) = lower($1) AND date_start = $2 LIMIT 1',
      [name, ds]);
    if (dupe.rows.length) {
      return res.status(409).json({
        error: 'this event already exists — claim it instead of creating a copy',
        event_id: dupe.rows[0].id, event_name: dupe.rows[0].name,
      });
    }
    const y = Number(ds.slice(0, 4)), m = Number(ds.slice(5, 7));
    const season = m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
    let slug = orgSlug(name, ds);
    const taken = await pool.query('SELECT 1 FROM events WHERE slug = $1', [slug]);
    if (taken.rows.length) slug += `-${Math.random().toString(36).slice(2, 6)}`;
    // A new organizer event waits hidden (is_active FALSE, so no public
    // listing, no uploads, no sales, no commission) until an admin approves
    // it. Admins skip the queue.
    const review = req.authUser.role === 'ADMIN' ? null : 'pending';
    const { rows } = await pool.query(
      `INSERT INTO events (name, venue, region, date_start, date_end, season, description, image_url, arena_type, slug, organizer_id, review_status, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [name, venue, String(b.region || '').trim() || null, ds, de, season,
       String(b.description || '').trim() || null, String(b.image_url || '').trim() || null,
       String(b.arena_type || '').trim() || null, slug, org.id, review, !review]);
    audit(req, 'event.create', 'event', rows[0].id, { name, review });
    if (review) {
      alertAdminsToReview({
        title: `New event to review: ${name}`,
        body: `${org.name} submitted ${name} at ${venue}, ${ds}${de !== ds ? ` to ${de}` : ''}. It stays hidden until you approve it.`,
      });
    }
    res.status(201).json({ data: rows[0] });
  }));

  app.patch('/api/organizer/events/:id', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    if (!org && req.authUser.role !== 'ADMIN') return res.status(403).json({ error: 'no organizer profile' });
    const cur = await pool.query('SELECT * FROM events WHERE id = $1', [req.params.id]);
    if (!cur.rows.length) return res.status(404).json({ error: 'event not found' });
    if (org && cur.rows[0].organizer_id !== org.id) return res.status(403).json({ error: 'not your event' });
    const b = req.body || {};
    const approved = !cur.rows[0].review_status;
    const isAdmin = req.authUser.role === 'ADMIN';
    if (approved && !isAdmin) {
      const locked = ORG_LOCKED_FIELDS.filter((f) => b[f] !== undefined && orgFieldChanged(f, b[f], cur.rows[0][f]));
      if (locked.length) {
        return res.status(409).json({ error: 'name, venue and dates are locked once Boss Media approves the event — contact us to change them', fields: locked });
      }
    }
    const sets = [], vals = [];
    for (const f of ORG_EVENT_FIELDS) {
      if (b[f] === undefined) continue;
      if (approved && !isAdmin && ORG_LOCKED_FIELDS.includes(f)) continue;
      const v = String(b[f] ?? '').trim();
      if ((f === 'date_start' || f === 'date_end') && v && !ORG_DATE_RE.test(v)) {
        return res.status(400).json({ error: `${f} must be YYYY-MM-DD` });
      }
      if ((f === 'name' || f === 'venue') && !v) return res.status(400).json({ error: `${f} cannot be empty` });
      vals.push(v || null);
      sets.push(`${f} = $${vals.length}`);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    // Same rule as create: the event cannot end before it starts.
    const nextStart = orgDay(b.date_start !== undefined ? String(b.date_start || '').trim() : cur.rows[0].date_start);
    const nextEnd = orgDay(b.date_end !== undefined ? String(b.date_end || '').trim() : cur.rows[0].date_end);
    if (nextStart && nextEnd && nextEnd < nextStart) {
      return res.status(400).json({ error: 'date_end is before date_start' });
    }
    // Editing a rejected event sends it back for review.
    const resubmit = cur.rows[0].review_status === 'rejected';
    if (resubmit) sets.push(`review_status = 'pending'`, 'review_note = NULL');
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE events SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    audit(req, 'event.edit', 'event', req.params.id, { fields: sets.length, resubmit });
    if (resubmit) {
      alertAdminsToReview({
        title: `Event resubmitted: ${rows[0].name}`,
        body: `${org?.name || 'An organizer'} changed ${rows[0].name} after it was not approved. It is waiting for review again.`,
      });
    }
    res.json({ data: rows[0] });
  }));

  app.post('/api/organizer/events/:id/upload-code', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const found = await orgEventOr403(pool, req, res, req.params.id);
    if (!found) return;
    if (found.event.review_status) return res.status(409).json({ error: 'the venue QR code is ready once Boss Media approves this event' });
    if (found.event.upload_code) return res.json({ data: { upload_code: found.event.upload_code } });
    const code = await mintUploadCode(pool, found.event);
    const { rows } = await pool.query(
      'UPDATE events SET upload_code = $2 WHERE id = $1 RETURNING upload_code', [found.event.id, code]);
    audit(req, 'event.upload-code', 'event', found.event.id, { upload_code: code });
    res.status(201).json({ data: { upload_code: rows[0].upload_code } });
  }));

  // Organizer-owned event or 403/404 (same rule as the organizer event PATCH).
  async function orgEventOr403(poolQ, req, res, eventId) {
    const org = await myOrganizer(poolQ, req.authUser.id);
    if (!org && req.authUser.role !== 'ADMIN') {
      res.status(403).json({ error: 'no organizer profile' }); return null;
    }
    if (!UUID_RE.test(String(eventId || ''))) {
      res.status(400).json({ error: 'bad event_id' }); return null;
    }
    const cur = await poolQ.query('SELECT * FROM events WHERE id = $1', [String(eventId)]);
    if (!cur.rows.length) { res.status(404).json({ error: 'event not found' }); return null; }
    if (org && cur.rows[0].organizer_id !== org.id) {
      res.status(403).json({ error: 'not your event' }); return null;
    }
    return { org, event: cur.rows[0] };
  }

  // Event volunteer roster: who counts as crew for commission sharing.
  app.get('/api/organizer/events/:id/volunteers', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const found = await orgEventOr403(pool, req, res, req.params.id);
    if (!found) return;
    const { rows } = await pool.query(
      `SELECT ev.user_id, ev.note, ev.created_at, u.name, u.email,
        COALESCE((SELECT SUM(w.amount_cents) FROM wallet_transactions w
          WHERE w.kind = 'grant_received' AND w.user_id = ev.user_id
            AND w.counterparty_user_id = $2 AND w.event_id = $1), 0)::INT AS granted_cents
        FROM event_volunteers ev JOIN users u ON u.id = ev.user_id
        WHERE ev.event_id = $1 ORDER BY ev.created_at`,
      [found.event.id, req.authUser.id]);
    // The show's one list (migration 169): job sign-ups from EQEvents too.
    const everyone = groupVolunteers((await pool.query(VOLUNTEERS_SQL, [found.event.id])).rows);
    res.json({ data: rows, everyone });
  }));

  app.post('/api/organizer/events/:id/volunteers', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const found = await orgEventOr403(pool, req, res, req.params.id);
    if (!found) return;
    const em = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return res.status(400).json({ error: 'need a valid {email}' });
    const u = await pool.query('SELECT id, name, email FROM users WHERE lower(email) = $1', [em]);
    if (!u.rows.length) return res.status(404).json({ error: 'no user with that email — they need a Boss Media account first' });
    if (u.rows[0].id === req.authUser.id) return res.status(400).json({ error: 'cannot add yourself' });
    try {
      const { rows } = await pool.query(
        `INSERT INTO event_volunteers (event_id, user_id, note, added_by)
          VALUES ($1, $2, $3, $4) RETURNING *`,
        [found.event.id, u.rows[0].id, String(req.body?.note || '').trim().slice(0, 200) || null, req.authUser.id]);
      audit(req, 'event.volunteer.add', 'event', found.event.id, { user_id: u.rows[0].id });
      notifyVolunteer('added', {
        userId: u.rows[0].id, eventId: found.event.id,
        organizer: found.org?.name || req.authUser.name, event: found.event.name,
      });
      res.status(201).json({ data: { ...rows[0], name: u.rows[0].name, email: u.rows[0].email } });
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'already on the roster' });
      throw e;
    }
  }));

  app.delete('/api/organizer/events/:id/volunteers/:user_id', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const found = await orgEventOr403(pool, req, res, req.params.id);
    if (!found) return;
    await pool.query('DELETE FROM event_volunteers WHERE event_id = $1 AND user_id = $2',
      [found.event.id, String(req.params.user_id)]);
    audit(req, 'event.volunteer.remove', 'event', found.event.id, { user_id: String(req.params.user_id) });
    res.json({ ok: true });
  }));

  // Organizer's outgoing grants (commission shared), newest first.
  app.get('/api/organizer/grants', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT w.amount_cents, w.reason, w.event_id, w.created_at, u.name, u.email, e.name AS event_name
        FROM wallet_transactions w
        JOIN users u ON u.id = w.counterparty_user_id
        LEFT JOIN events e ON e.id = w.event_id
        WHERE w.user_id = $1 AND w.kind = 'grant'
        ORDER BY w.created_at DESC LIMIT 100`,
      [req.authUser.id]);
    res.json({ data: rows });
  }));

  // Move balance to a volunteer. Double-entry ledger in one transaction;
  // anti-typo cap keeps a misplaced decimal from draining the account.
  app.post('/api/wallet/grant', needRole('ORGANIZER'), asyncH(async (req, res) => {
    const org = await myOrganizer(pool, req.authUser.id);
    if (!org && req.authUser.role !== 'ADMIN') return res.status(403).json({ error: 'no organizer profile' });
    const b = req.body || {};
    const amount = Number(b.amount_cents);
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) {
      return res.status(400).json({ error: 'amount_cents must be 1..1000000' });
    }
    let toId = null;
    if (b.to_user_id) {
      if (!UUID_RE.test(String(b.to_user_id))) return res.status(400).json({ error: 'bad to_user_id' });
      toId = String(b.to_user_id);
    } else if (b.to_email) {
      const em = String(b.to_email).trim().toLowerCase();
      if (!EMAIL_RE.test(em)) return res.status(400).json({ error: 'need {to_user_id} or a valid {to_email}' });
      const r = await pool.query('SELECT id FROM users WHERE lower(email) = $1', [em]);
      if (!r.rows.length) return res.status(404).json({ error: 'no user with that email' });
      toId = r.rows[0].id;
    } else {
      return res.status(400).json({ error: 'need {to_user_id} or {to_email}' });
    }
    if (toId === req.authUser.id) return res.status(400).json({ error: 'cannot grant to yourself' });
    // Organizer balance is never cashable: it only goes to rostered crew of
    // one of your events, and the receiver side is spend-only
    // (cashable = FALSE) — it buys photos, never cash.
    if (b.event_id === undefined || b.event_id === null || b.event_id === '') {
      return res.status(400).json({ error: 'need {event_id}: grants go to a volunteer on one of your event rosters' });
    }
    const found = await orgEventOr403(pool, req, res, b.event_id);
    if (!found) return;
    const grantEventId = found.event.id;
    const onRoster = await pool.query(
      'SELECT 1 FROM event_volunteers WHERE event_id = $1 AND user_id = $2',
      [grantEventId, toId]);
    if (!onRoster.rows.length) {
      return res.status(403).json({ error: 'volunteer is not on this event roster' });
    }
    const reason = String(b.reason || '').trim().slice(0, 200) || null;
    // Idempotency: the browser sends one key per grant it means to make, so a
    // retried request (lost response, double submit) returns the first result.
    const clientRef = b.client_ref ? String(b.client_ref) : null;
    if (clientRef && !UUID_RE.test(clientRef)) return res.status(400).json({ error: 'bad client_ref' });
    const priorGrant = async () => {
      if (!clientRef) return null;
      const r = await pool.query(
        `SELECT amount_cents, balance_after_cents FROM wallet_transactions
          WHERE user_id = $1 AND client_ref = $2 AND kind = 'grant'`, [req.authUser.id, clientRef]);
      return r.rows[0] ? { granted_cents: -Number(r.rows[0].amount_cents), balance_cents: Number(r.rows[0].balance_after_cents), repeated: true } : null;
    };
    const earlier = await priorGrant();
    if (earlier) return res.json({ data: earlier });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const from = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [req.authUser.id]);
      if (!from.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'account not found' }); }
      if (Number(from.rows[0].balance_cents) < amount) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'insufficient balance' }); }
      const to = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [toId]);
      if (!to.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'recipient not found' }); }
      const fromAfter = Number(from.rows[0].balance_cents) - amount;
      const toAfter = Number(to.rows[0].balance_cents) + amount;
      await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [req.authUser.id, fromAfter]);
      await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [toId, toAfter]);
      await client.query(
        `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, counterparty_user_id, reason, created_by, event_id, cashable, client_ref)
         VALUES ($1, 'grant', $2, $3, $4, $5, $1, $6, FALSE, $7)`,
        [req.authUser.id, -amount, fromAfter, toId, reason, grantEventId, clientRef]);
      await client.query(
        `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, counterparty_user_id, reason, created_by, event_id, cashable)
         VALUES ($1, 'grant_received', $2, $3, $4, $5, $6, $7, $8)`,
        [toId, amount, toAfter, req.authUser.id, reason, req.authUser.id, grantEventId, false]);
      await client.query('COMMIT');
      audit(req, 'wallet.grant', 'user', toId, { amount_cents: amount, event_id: grantEventId, spend_only: true });
      res.status(201).json({ data: { granted_cents: amount, balance_cents: fromAfter } });
      notifyVolunteer('grant', {
        userId: toId, eventId: grantEventId, amountCents: amount, note: reason,
        organizer: found.org?.name || req.authUser.name, event: found.event.name,
      });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      // Same key raced in twice: the other request made the grant.
      if (e.code === '23505' && clientRef) {
        const first = await priorGrant();
        if (first) return res.json({ data: first });
      }
      throw e;
    } finally {
      client.release();
    }
  }));
  app.get('/api/my/photos', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { rows } = await pool.query(
      `SELECT NULL AS bundle_id, pu.id AS purchase_id, pu.license_tier, pu.amount_cents, pu.status, pu.created_at,
          pu.logo_variant, pu.logo_template, pu.logo_theme, pu.logo_variant_key,
          pu.design_class, pu.design_subject, pu.design_result,
          EXISTS (SELECT 1 FROM purchase_sponsor_logos l WHERE l.purchase_id = pu.id) AS has_logos,
          m.id AS media_id, m.kind, m.thumb_key, m.preview_key, m.storage_key, m.event_id,
          e.name AS event_name, h.name AS horse, r.name AS rider
        FROM purchases pu
        JOIN LATERAL (
          SELECT m.* FROM media m WHERE m.id = pu.media_id
          UNION ALL
          SELECT m.* FROM package_items pi JOIN media m ON m.id = pi.media_id
            WHERE pi.package_id = pu.package_id
        ) m ON true
        LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        WHERE pu.buyer_user_id = $1 AND pu.status = 'paid'
        UNION ALL
        SELECT cb.id AS bundle_id, pu.id AS purchase_id, 'credit' AS license_tier, pu.amount_cents, pu.status, cr.created_at,
          NULL AS logo_variant, NULL AS logo_template, NULL AS logo_theme, NULL AS logo_variant_key,
          NULL AS design_class, NULL AS design_subject, NULL AS design_result, FALSE AS has_logos,
          m.id AS media_id, m.kind, m.thumb_key, m.preview_key, m.storage_key, m.event_id,
          e.name AS event_name, h.name AS horse, r.name AS rider
        FROM credit_redemptions cr
        JOIN credit_bundles cb ON cb.id = cr.bundle_id
        LEFT JOIN purchases pu ON pu.id = cb.purchase_id
        JOIN media m ON m.id = cr.media_id
        LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        WHERE cb.buyer_user_id = $1 AND cb.status = 'active'
          AND (pu.status = 'paid' OR cb.purchase_id IS NULL)
        ORDER BY created_at DESC LIMIT 200`,
      [req.authUser.id]
    );
    withUrls(rows);
    // Logos per row (paid purchases + credit unlocks), for display + filter.
    // Named by the logo label, which is what the baked file actually shows.
    try {
      const paidIds = [...new Set(rows.filter((r) => !r.bundle_id).map((r) => r.purchase_id).filter(Boolean))];
      const redKeys = [...new Set(rows.filter((r) => r.bundle_id).map((r) => `${r.bundle_id}:${r.media_id}`))];
      const byKey = {};
      if (paidIds.length) {
        const s = await pool.query(
          `SELECT l.purchase_id AS key, sl.id, COALESCE(NULLIF(sl.label, ''), s.name) AS name FROM purchase_sponsor_logos l
           JOIN sponsor_logos sl ON sl.id = l.sponsor_logo_id JOIN sponsors s ON s.id = sl.sponsor_id
           WHERE l.purchase_id = ANY($1::UUID[]) ORDER BY l.position`,
          [paidIds]
        );
        for (const x of s.rows) (byKey[`p:${x.key}`] = byKey[`p:${x.key}`] || []).push({ id: x.id, name: x.name });
      }
      if (redKeys.length) {
        const s = await pool.query(
          `SELECT (cr.bundle_id || ':' || cr.media_id) AS key, sl.id, COALESCE(NULLIF(sl.label, ''), s.name) AS name FROM credit_redemptions cr,
           LATERAL unnest(cr.sponsor_logo_ids) AS lid
           JOIN sponsor_logos sl ON sl.id = lid JOIN sponsors s ON s.id = sl.sponsor_id
           WHERE (cr.bundle_id || ':' || cr.media_id) = ANY($1::TEXT[])`, [redKeys]
        );
        for (const x of s.rows) (byKey[`r:${x.key}`] = byKey[`r:${x.key}`] || []).push({ id: x.id, name: x.name });
      }
      for (const r of rows) r.sponsors = byKey[r.bundle_id ? `r:${r.bundle_id}:${r.media_id}` : `p:${r.purchase_id}`] || [];
    } catch { for (const r of rows) r.sponsors = []; }
    // Logo purchases show the bought design (the same file download serves).
    // Bakes lazily on first sight; one failure never breaks the library.
    for (const row of rows) {
      const storageKey = row.storage_key;
      delete row.storage_key;
      if (!row.has_logos) continue;
      try {
        const designed = await ensureDesignedVariant({
          purchaseId: row.purchase_id, mediaId: row.media_id, storageKey,
          logoVariant: row.logo_variant, logoTemplate: row.logo_template,
          logoTheme: row.logo_theme, logoVariantKey: row.logo_variant_key,
          designTags: row.design_class || row.design_subject || row.design_result
            ? { class_name: row.design_class, subject: row.design_subject, result: row.design_result } : null,
        });
        if (designed?.key) {
          row.designed_url = await mediaStore.signedDownloadUrl(designed.key);
          row.logo_variant_key = designed.key;
        }
      } catch { /* keep the plain thumbnail */ }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  // ---- Admin sales: transactions list, summary + filtered CSV export ----
  // One shared filter set (best practice: the export and the KPIs always
  // honor exactly what the table shows):
  //   status=paid|pending|refunded · tier=<license id> · kind=photo|package|reel|credit
  //   q=<buyer email / horse / rider / event / package title>
  //   event_id=<uuid> · since=YYYY-MM-DD · until=YYYY-MM-DD (inclusive)
  const SALES_JOIN = `
    FROM purchases pu
    LEFT JOIN media m ON m.id = pu.media_id
    LEFT JOIN events e ON e.id = m.event_id
    LEFT JOIN horses h ON h.id = m.horse_id
    LEFT JOIN riders r ON r.id = m.rider_id
    LEFT JOIN packages pk ON pk.id = pu.package_id
    LEFT JOIN reel_orders ro ON ro.id = pu.reel_order_id
    LEFT JOIN reel_products rp ON rp.id = ro.product_id
    LEFT JOIN credit_bundles cb ON cb.id = pu.credit_bundle_id
    LEFT JOIN credit_packs cp ON cp.id = cb.pack_id
    LEFT JOIN events ce ON ce.id = cb.event_id
    LEFT JOIN horses ch ON ch.id = cb.horse_id
    LEFT JOIN riders crr ON crr.id = cb.rider_id
    LEFT JOIN photographers ph ON ph.id = COALESCE(m.photographer_id, pk.photographer_id, rp.photographer_id, cp.photographer_id)`;
  const KIND_CASE = `CASE WHEN pu.media_id IS NOT NULL THEN 'photo'
               WHEN pu.package_id IS NOT NULL THEN 'package'
               WHEN pu.reel_order_id IS NOT NULL THEN 'reel'
               ELSE 'credit' END`;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  // ownId: non-ADMIN photographers only ever see their own sales (null = ADMIN, unscoped).
  function salesWhere(query, params, ownId) {
    const conds = [];
    if (ownId) {
      params.push(ownId);
      conds.push(`ph.id = $${params.length}`);
    }
    if (query.status && ['pending', 'paid', 'refunded'].includes(String(query.status))) {
      params.push(String(query.status));
      conds.push(`pu.status = $${params.length}`);
    }
    if (query.tier) {
      // Packages check out with license_tier NULL — the 'bundle' pseudo-tier
      // selects them so the filter actually matches.
      if (String(query.tier) === 'bundle') conds.push('pu.package_id IS NOT NULL');
      else {
        params.push(String(query.tier).slice(0, 32));
        conds.push(`pu.license_tier = $${params.length}`);
      }
    }
    if (query.kind === 'photo') conds.push('pu.media_id IS NOT NULL');
    else if (query.kind === 'package') conds.push('pu.package_id IS NOT NULL');
    else if (query.kind === 'reel') conds.push('pu.reel_order_id IS NOT NULL');
    else if (query.kind === 'credit') conds.push('pu.credit_bundle_id IS NOT NULL');
    if (query.event_id) {
      if (!UUID_RE.test(String(query.event_id))) {
        const e = new Error('bad event_id');
        e.status = 400;
        throw e;
      }
      params.push(String(query.event_id), String(query.event_id));
      conds.push(`(m.event_id = $${params.length - 1} OR pk.event_id = $${params.length})`);
    }
    if (query.q && String(query.q).trim()) {
      const like = `%${String(query.q).trim().slice(0, 80)}%`;
      params.push(like, like, like, like, like);
      const n = params.length;
      conds.push(`(pu.buyer_email ILIKE $${n - 4} OR h.name ILIKE $${n - 3} OR r.name ILIKE $${n - 2} OR e.name ILIKE $${n - 1} OR pk.title ILIKE $${n})`);
    }
    if (query.since) {
      if (!DATE_RE.test(String(query.since))) {
        const e = new Error('since must be YYYY-MM-DD');
        e.status = 400;
        throw e;
      }
      params.push(String(query.since));
      conds.push(`pu.created_at >= $${params.length}::date`);
    }
    if (query.until) {
      if (!DATE_RE.test(String(query.until))) {
        const e = new Error('until must be YYYY-MM-DD');
        e.status = 400;
        throw e;
      }
      params.push(String(query.until));
      conds.push(`pu.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    }
    return conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  }

  // Admin: sales CSV export (plan §9 settlement). Honors the same filters
  // as the table; adds photographer + platform-fee/payout columns so the
  // file doubles as the monthly settlement + GST record.
  app.get('/admin/sales.csv', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const params = [];
    const where = salesWhere(req.query, params, await ownPhotographerId(pool, req.authUser));
    const { rows } = await pool.query(
      `SELECT pu.id, pu.created_at, pu.buyer_email, pu.license_tier, pu.amount_cents,
          pu.currency, pu.status, pu.stripe_session_id,
          pu.platform_fee_cents, pu.photographer_payout_cents, pu.organizer_payout_cents,
          ${STRIPE_FEE_ESTIMATED_SQL} AS stripe_fee_estimated, ${STRIPE_FEE_SQL} AS stripe_fee_cents,
          ${KIND_CASE} AS kind,
          COALESCE(e.name, ce.name) AS event_name,
          COALESCE(h.name, ch.name) AS horse, COALESCE(r.name, crr.name) AS rider,
          pk.title AS package_title,
          ro.horse_name AS reel_horse, rp.name AS reel_product,
          cp.slots AS credit_slots,
          ph.name AS photographer, ph.commission_rate
        ${SALES_JOIN} ${where}
        ORDER BY pu.created_at DESC LIMIT 5000`,
      params
    );
    const q = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    // Settlement math. The card fee comes out of the photographer's share
    // (Imam, 2026-11-29): payout = photographer share − stripe fee. The fee is
    // the real one from Stripe when recorded (migration 122), else an estimate
    // on the card part (see wallet.STRIPE_FEE_SQL, column stripe_fee_estimated).
    // SECURITY: fee/payout must come from the immutable per-purchase split
    // recorded at payment time (073), not from the live commission rate —
    // otherwise a rate change rewrites history and reports disagree with
    // the wallet ledger. Pre-split rows fall back to the old rate math.
    const feeOf = (r) => {
      if (r.status !== 'paid') return 0;
      if (r.platform_fee_cents !== null && r.platform_fee_cents !== undefined) return Number(r.platform_fee_cents);
      const rate = Number(r.commission_rate ?? 0) || 0;
      return Math.round(Number(r.amount_cents || 0) * rate);
    };
    const stripeFeeOf = (r) => (r.status === 'paid' ? Number(r.stripe_fee_cents || 0) : 0);
    audit(req, 'sales.export', 'purchase', null, { filters: req.query, rows: rows.length });
    const day = new Date().toISOString().slice(0, 10);
    const csv = ['purchase_id,created_at,buyer_email,item_type,item,event,horse,rider,license_tier,amount_cents,currency,status,photographer,platform_fee_cents,organizer_share_cents,stripe_fee_cents,stripe_fee_estimated,payout_cents,stripe_session_id',
      ...rows.map((r) => {
        const item = r.kind === 'photo'
          ? [r.horse, r.rider].filter(Boolean).join(' × ') || r.event_name || 'Photo'
          : r.kind === 'reel'
            ? `${r.reel_product || 'Reel'} — ${r.reel_horse || ''}`.trim()
            : r.kind === 'credit'
              ? `${r.credit_slots || 5}-photo credits — ${[r.horse, r.rider].filter(Boolean).join(' × ') || ''}`.trim()
              : r.package_title || 'Package';
        const fee = feeOf(r);
        const stripeFee = stripeFeeOf(r);
        // Photographer payout: recorded split share minus the card fee;
        // legacy formula only for pre-split rows.
        const payout = r.status !== 'paid' ? 0
          : (r.photographer_payout_cents !== null && r.photographer_payout_cents !== undefined)
            ? photographerNetCents(r.photographer_payout_cents, stripeFee)
            : Number(r.amount_cents || 0) - fee - stripeFee;
        const organizerShare = r.status === 'paid' ? Number(r.organizer_payout_cents || 0) : 0;
        const estimated = r.status === 'paid' && r.stripe_fee_estimated === true;
        const tierLabel = (k) => k === 'photo' ? '' : k === 'package' ? 'bundle' : k;
        return [r.id, r.created_at, r.buyer_email, r.kind, item, r.event_name, r.horse,
          r.rider, r.license_tier || tierLabel(r.kind),
          r.amount_cents, r.currency, r.status, r.photographer, fee, organizerShare, stripeFee, estimated ? 'yes' : 'no', payout,
          r.stripe_session_id].map(q).join(',');
      })].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="eqindex-sales-${day}.csv"`);
    res.send(csv);
  }));

  // Admin: photo view→purchase funnel (plan §8.6).
  // (Route lives above '/admin/media/:id' — Express would match ":id" first.)

  // Admin sales table: filterable + paginated. `totals` is filter-aware
  // (sales = matching rows incl. pending/refunded; gross = paid only).
  app.get('/admin/sales', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const params = [];
    const where = salesWhere(req.query, params, await ownPhotographerId(pool, req.authUser));
    const pageParams = [...params, limit, offset];
    const { rows } = await pool.query(
      `SELECT pu.id, pu.created_at, pu.buyer_email, pu.buyer_user_id, pu.media_id, pu.package_id,
          pu.license_tier, pu.amount_cents, pu.currency, pu.status, pu.stripe_session_id,
          pu.stripe_payment_intent,
          CASE WHEN pu.status = 'paid' THEN ${STRIPE_FEE_SQL} ELSE 0 END AS stripe_fee_est_cents,
          COALESCE(e.name, ce.name) AS event_name,
          COALESCE(h.name, ch.name) AS horse, COALESCE(r.name, crr.name) AS rider,
          pk.title AS package_title,
          ph.name AS photographer,
          ${KIND_CASE} AS kind
        ${SALES_JOIN} ${where}
        ORDER BY pu.created_at DESC LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
      pageParams
    );
    const [total, totals] = await Promise.all([
      pool.query(`SELECT COUNT(*)::INT AS n ${SALES_JOIN} ${where}`, params),
      pool.query(
        `SELECT COUNT(*)::INT AS sales,
            COALESCE(SUM(CASE WHEN pu.status = 'paid' THEN pu.amount_cents ELSE 0 END), 0)::INT AS gross_cents
          ${SALES_JOIN} ${where}`,
        params
      ),
    ]);
    res.json({
      data: rows,
      totals: totals.rows[0],
      pagination: { total: total.rows[0].n, limit, offset },
    });
  }));

  // Admin sales summary: filter-aware KPIs + revenue-by-tier + daily trend +
  // photographer settlement (plan §9: payout = gross − platform fee).
  app.get('/admin/sales/summary', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const params = [];
    const where = salesWhere(req.query, params, await ownPhotographerId(pool, req.authUser));
    const [kpis, tiers, days, settle] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE pu.status = 'paid')::INT AS paid,
            COUNT(*) FILTER (WHERE pu.status = 'pending')::INT AS pending,
            COUNT(*) FILTER (WHERE pu.status = 'refunded')::INT AS refunded,
            COALESCE(SUM(pu.amount_cents) FILTER (WHERE pu.status = 'paid'), 0)::INT AS gross_cents,
            COALESCE(SUM(pu.amount_cents) FILTER (WHERE pu.status = 'pending'), 0)::INT AS pending_cents,
            -- Stripe Checkout sessions expire after 24h: older pending rows are abandoned, not money owed.
            COUNT(*) FILTER (WHERE pu.status = 'pending' AND pu.created_at > NOW() - INTERVAL '24 hours')::INT AS open_checkouts,
            COALESCE(SUM(pu.amount_cents) FILTER (WHERE pu.status = 'pending' AND pu.created_at > NOW() - INTERVAL '24 hours'), 0)::INT AS open_checkout_cents
          ${SALES_JOIN} ${where}`,
        params
      ),
      pool.query(
        `SELECT CASE WHEN pu.reel_order_id IS NOT NULL THEN 'reel'
               WHEN pu.credit_bundle_id IS NOT NULL THEN 'credit'
               ELSE COALESCE(pu.license_tier, 'bundle') END AS tier,
            COUNT(*)::INT AS sales, COALESCE(SUM(pu.amount_cents), 0)::INT AS gross_cents
          ${SALES_JOIN} ${where ? `${where} AND` : 'WHERE'} pu.status = 'paid'
          GROUP BY 1 ORDER BY gross_cents DESC`,
        params
      ),
      pool.query(
        `SELECT to_char(pu.created_at AT TIME ZONE 'Pacific/Auckland', 'YYYY-MM-DD') AS day,
            COUNT(*)::INT AS sales, COALESCE(SUM(pu.amount_cents), 0)::INT AS gross_cents
          ${SALES_JOIN} ${where ? `${where} AND` : 'WHERE'} pu.status = 'paid'
          GROUP BY 1 ORDER BY 1 DESC LIMIT 31`,
        params
      ),
      pool.query(
        `SELECT ph.id AS photographer_id, ph.name AS photographer, ph.commission_rate,
            COUNT(*)::INT AS sales, COALESCE(SUM(pu.amount_cents), 0)::INT AS gross_cents,
            COALESCE(SUM(${STRIPE_FEE_SQL}), 0)::INT AS stripe_fee_cents,
            COALESCE(SUM(COALESCE(pu.platform_fee_cents, ROUND(pu.amount_cents * COALESCE(ph.commission_rate, 0)))), 0)::INT AS fee_recorded_cents,
            -- Photographer share minus its card fee, never below zero per sale.
            COALESCE(SUM(GREATEST(0, pu.photographer_payout_cents - ${STRIPE_FEE_SQL})) FILTER (WHERE pu.photographer_payout_cents IS NOT NULL), 0)::INT AS photo_cents,
            COALESCE(SUM(pu.organizer_payout_cents), 0)::INT AS organizer_cents,
            COALESCE(SUM(pu.amount_cents) FILTER (WHERE pu.photographer_payout_cents IS NULL), 0)::INT AS legacy_gross_cents,
            COALESCE(SUM(${STRIPE_FEE_SQL}) FILTER (WHERE pu.photographer_payout_cents IS NULL), 0)::INT AS legacy_stripe_cents,
            COUNT(*) FILTER (WHERE ${STRIPE_FEE_ESTIMATED_SQL})::INT AS fee_estimated_sales
          ${SALES_JOIN} ${where ? `${where} AND` : 'WHERE'} pu.status = 'paid'
          GROUP BY ph.id, ph.name, ph.commission_rate ORDER BY gross_cents DESC`,
        params
      ),
    ]);
    const k = kpis.rows[0];
    const settlement = settle.rows.map((s) => {
      const rate = Number(s.commission_rate ?? 0) || 0;
      // fee/organizer prefer the immutable recorded split; payout is the
      // recorded photographer share minus card fees, plus the legacy
      // remainder for pre-split rows (rate math).
      const fee = Number(s.fee_recorded_cents || 0);
      const stripeFee = Number(s.stripe_fee_cents || 0);
      const legacyGross = Number(s.legacy_gross_cents || 0);
      const legacyFee = Math.round(legacyGross * rate);
      const legacyStripe = Number(s.legacy_stripe_cents || 0);
      return {
        photographer_id: s.photographer_id,
        photographer: s.photographer || '—',
        commission_rate: rate,
        sales: s.sales,
        gross_cents: s.gross_cents,
        fee_cents: fee,
        stripe_fee_cents: stripeFee,
        fee_estimated_sales: Number(s.fee_estimated_sales || 0),
        organizer_cents: Number(s.organizer_cents || 0),
        payout_cents: Number(s.photo_cents || 0) + legacyGross - legacyFee - legacyStripe,
      };
    });
    res.json({
      data: {
        kpis: {
          ...k,
          avg_cents: k.paid > 0 ? Math.round(Number(k.gross_cents) / Number(k.paid)) : 0,
        },
        by_tier: tiers.rows,
        by_day: days.rows.reverse(),
        settlement,
      },
    });
  }));

  // ---- Packages: auto-create per event × horse/rider, or whole-event
  // when neither horse nor rider is given (plan §3.4) ----
  // POST /admin/packages {event_id, horse_id?, rider_id?, price_cents?, title?}
  app.post('/admin/packages', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { event_id, horse_id, rider_id, price_cents, title } = req.body || {};
    if (!event_id || (!!horse_id && !!rider_id)) {
      return res.status(400).json({ error: 'need {event_id} + zero or one of {horse_id, rider_id}' });
    }
    const ev = await pool.query('SELECT id, name FROM events WHERE id = $1', [event_id]);
    if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
    let who = null;
    if (horse_id) {
      const hid = await resolveId('horses', horse_id, res);
      if (!hid) return;
      const h = await pool.query('SELECT name FROM horses WHERE id = $1', [hid]);
      who = { col: 'horse_id', id: hid, name: h.rows[0]?.name || 'horse' };
    } else if (rider_id) {
      const rid = await resolveId('riders', rider_id, res);
      if (!rid) return;
      const r = await pool.query('SELECT name FROM riders WHERE id = $1', [rid]);
      who = { col: 'rider_id', id: rid, name: r.rows[0]?.name || 'rider' };
    }
    const photographer = await ownPhotographer(pool, req.authUser, req.body?.photographer_id);
    // A photographer's bundle only holds their own photos (ADMIN: all).
    const ownPkg = req.authUser.role === 'ADMIN' ? null : photographer.id;
    const items = who
      ? await pool.query(
        `SELECT m.id, COALESCE(pp.price_cents, t.price_cents, 0) AS price_cents FROM media m
          LEFT JOIN license_tiers t ON t.id = COALESCE(m.license_default, CASE WHEN m.kind = 'reel' THEN 'reel' ELSE 'web' END)
          LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
          WHERE m.status = 'published' AND m.source = 'studio' AND m.event_id = $1 AND m.${who.col} = $2
            AND ($3::UUID IS NULL OR m.photographer_id = $3)`,
        [event_id, who.id, ownPkg]
      )
      : await pool.query(
        `SELECT m.id, COALESCE(pp.price_cents, t.price_cents, 0) AS price_cents FROM media m
          LEFT JOIN license_tiers t ON t.id = COALESCE(m.license_default, CASE WHEN m.kind = 'reel' THEN 'reel' ELSE 'web' END)
          LEFT JOIN photographer_prices pp ON pp.photographer_id = m.photographer_id AND pp.tier_id = t.id
          WHERE m.status = 'published' AND m.source = 'studio' AND m.event_id = $1
            AND ($2::UUID IS NULL OR m.photographer_id = $2)`,
        [event_id, ownPkg]
      );
    if (!items.rows.length) return res.status(409).json({ error: who ? 'no published photos for this event × subject' : 'no published photos for this event' });
    const sum = items.rows.reduce((s, x) => s + Number(x.price_cents), 0);
    const singleMax = Math.max(...items.rows.map((x) => Number(x.price_cents)));
    const auto = price_cents !== undefined && price_cents !== null ? Math.max(0, parseInt(price_cents, 10) || 0)
      : Math.max(Math.floor(0.6 * sum), singleMax);
    const defaultTitle = who
      ? `All ${items.rows.length} photos of ${who.name} at ${ev.rows[0].name}`
      : `All ${items.rows.length} photos at ${ev.rows[0].name}`;
    const { rows } = who
      ? await pool.query(
        `INSERT INTO packages (photographer_id, event_id, ${who.col}, title, price_cents, auto, status)
          VALUES ($1, $2, $3, $4, $5, true, 'published') RETURNING *`,
        [photographer.id, event_id, who.id, title || defaultTitle, auto]
      )
      : await pool.query(
        `INSERT INTO packages (photographer_id, event_id, title, price_cents, auto, status)
          VALUES ($1, $2, $3, $4, true, 'published') RETURNING *`,
        [photographer.id, event_id, title || defaultTitle, auto]
      );
    await pool.query(
      `INSERT INTO package_items (package_id, media_id)
        SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [rows[0].id, items.rows.map((x) => x.id)]
    );
    audit(req, 'package.create', 'package', rows[0].id, { items: items.rows.length, auto });
    res.status(201).json({ data: { ...rows[0], items: items.rows.length } });
  }));

  app.get('/admin/packages', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT pk.*, e.name AS event_name,
          (SELECT COUNT(*)::INT FROM package_items WHERE package_id = pk.id) AS items
        FROM packages pk LEFT JOIN events e ON e.id = pk.event_id
        WHERE ($1::UUID IS NULL OR pk.photographer_id = $1)
        ORDER BY pk.created_at DESC LIMIT 100`, [await ownPhotographerId(pool, req.authUser)]
    );
    res.json({ data: rows });
  }));

  // ---- Global shop settings (whole-event package price, etc.) ----
  const SETTING_KEYS = ['event_package_price_cents', 'platform_commission_rate', 'organizer_share_rate'];
  // All three are platform-wide: the whole-event price applies to every
  // photographer's events, so one photographer must not set it for all.
  const ADMIN_ONLY_SETTINGS = SETTING_KEYS;
  app.get('/admin/settings', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT key, value FROM admin_settings WHERE key = ANY($1)`, [SETTING_KEYS]);
    const data = {};
    for (const k of SETTING_KEYS) data[k] = rows.find((r) => r.key === k)?.value ?? '';
    res.json({ data });
  }));
  app.patch('/admin/settings', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { key, value } = req.body || {};
    if (!SETTING_KEYS.includes(key)) return res.status(400).json({ error: 'unknown setting' });
    // SECURITY: commission rates move real money between photographer /
    // platform / organizer. A photographer could otherwise zero the platform
    // or organizer share and pocket the difference (payout = remainder).
    if (ADMIN_ONLY_SETTINGS.includes(key) && req.authUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'changing platform prices and commission rates requires ADMIN' });
    }
    const v = String(value ?? '').trim();
    if (key === 'event_package_price_cents' && v !== '') {
      const n = parseInt(v, 10);
      if (!Number.isInteger(n) || n < 0) {
        return res.status(400).json({ error: 'price must be a non-negative integer (cents)' });
      }
    }
    if ((key === 'platform_commission_rate' || key === 'organizer_share_rate') && v !== '') {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1) {
        return res.status(400).json({ error: 'rate must be a fraction 0..1' });
      }
      const other = key === 'platform_commission_rate' ? 'organizer_share_rate' : 'platform_commission_rate';
      const cur = await pool.query('SELECT value FROM admin_settings WHERE key = $1', [other]);
      const otherRate = cur.rows[0] && cur.rows[0].value !== '' ? Number(cur.rows[0].value) : 0.10;
      if (!(n + (Number.isFinite(otherRate) ? otherRate : 0) <= 1)) {
        return res.status(400).json({ error: 'platform + organizer rates must not exceed 1' });
      }
    }
    await pool.query(
      `INSERT INTO admin_settings (key, value) VALUES ($1, $2)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, v]);
    audit(req, 'setting.edit', 'setting', key, { value: v });
    res.json({ data: { key, value: v } });
  }));

  // ---- Own download prices (migration 106): each photographer overrides the
  // platform price for a photo ('web') and a reel ('reel'). No row = platform price.
  const OWN_PRICE_TIERS = ['web', 'reel'];
  app.get('/admin/my-prices', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const ph = await ownPhotographer(pool, req.authUser, req.query.photographer_id || null);
    const { rows } = await pool.query(
      `SELECT t.id AS tier_id, t.label, t.price_cents AS platform_cents, pp.price_cents AS own_cents
         FROM license_tiers t
         LEFT JOIN photographer_prices pp ON pp.tier_id = t.id AND pp.photographer_id = $1
        WHERE t.id = ANY($2) ORDER BY t.sort_order NULLS LAST, t.id`,
      [ph.id, OWN_PRICE_TIERS]);
    res.json({ data: { photographer: { id: ph.id, name: ph.name }, prices: rows } });
  }));

  app.put('/admin/my-prices/:tier', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    if (!OWN_PRICE_TIERS.includes(req.params.tier)) return res.status(400).json({ error: 'only the photo and reel price can be set' });
    const ph = await ownPhotographer(pool, req.authUser, req.body?.photographer_id || null);
    const raw = req.body?.price_cents;
    if (raw === null || raw === '' || raw === undefined) {
      await pool.query('DELETE FROM photographer_prices WHERE photographer_id = $1 AND tier_id = $2', [ph.id, req.params.tier]);
    } else {
      const price = parseInt(raw, 10);
      if (!(price > 0)) return res.status(400).json({ error: 'price must be above zero, or empty to use the platform price' });
      await pool.query(
        `INSERT INTO photographer_prices (photographer_id, tier_id, price_cents) VALUES ($1, $2, $3)
         ON CONFLICT (photographer_id, tier_id) DO UPDATE SET price_cents = EXCLUDED.price_cents, updated_at = NOW()`,
        [ph.id, req.params.tier, price]);
    }
    audit(req, 'price.own', 'photographer', ph.id, { tier: req.params.tier, price_cents: raw ?? null });
    res.json({ ok: true });
  }));

  // ---- License tiers (platform prices, admin only to change; buyers read via GET /api/license-tiers) ----
  app.get('/admin/license-tiers', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { rows } = await pool.query(
      'SELECT * FROM license_tiers ORDER BY sort_order NULLS LAST, price_cents NULLS LAST, id');
    res.json({ data: rows });
  }));

  app.post('/admin/license-tiers', needRole('ADMIN'), asyncH(async (req, res) => {
    const { id, label, price_cents, max_resolution, printable, sort_order, applies_to } = req.body || {};
    if (!id || !TIER_RE.test(String(id))) return res.status(400).json({ error: 'need {id} (a-z, 0-9, _, -)' });
    const price = price_cents === null || price_cents === undefined || price_cents === ''
      ? null : parseInt(price_cents, 10);
    if (price !== null && !(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer or null' });
    const sortRaw = sort_order === undefined || sort_order === null || sort_order === '' ? null : parseInt(sort_order, 10);
    if (sortRaw !== null && !Number.isInteger(sortRaw)) return res.status(400).json({ error: 'sort_order must be an integer' });
    const applies = applies_to === undefined || applies_to === null || applies_to === '' ? 'both' : String(applies_to);
    if (!['photo', 'reel', 'both'].includes(applies)) return res.status(400).json({ error: 'applies_to must be photo, reel or both' });
    try {
      const { rows } = await pool.query(
      `INSERT INTO license_tiers (id, label, price_cents, max_resolution, printable, sort_order, applies_to)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM license_tiers)), $7) RETURNING *`,
        [String(id).toLowerCase(), String(label || id), price,
          max_resolution ? String(max_resolution).slice(0, 40) : null,
          printable === undefined ? true : !!printable,
          sort_order === undefined || sort_order === '' ? null : parseInt(sort_order, 10),
          applies]);
      audit(req, 'tier.create', 'license_tier', id, {});
      res.status(201).json({ data: rows[0] });
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'tier id already exists' });
      throw e;
    }
  }));

  app.patch('/admin/license-tiers/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    const b = req.body || {};
    const sets = [], vals = [];
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.label !== undefined) set('label', String(b.label).slice(0, 80));
    if (b.price_cents !== undefined) {
      const price = b.price_cents === null || b.price_cents === '' ? null : parseInt(b.price_cents, 10);
      if (price !== null && !(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer or null' });
      set('price_cents', price);
    }
    if (b.max_resolution !== undefined) set('max_resolution', b.max_resolution ? String(b.max_resolution).slice(0, 40) : null);
    if (b.printable !== undefined) set('printable', !!b.printable);
    if (b.applies_to !== undefined) {
      if (!['photo', 'reel', 'both'].includes(b.applies_to)) {
        return res.status(400).json({ error: 'applies_to must be photo, reel or both' });
      }
      // 'web' is the photo price (reels fall back to 'reel', migration 105), so it can't become reel-only.
      if (req.params.id === 'web' && b.applies_to === 'reel') {
        return res.status(409).json({ error: "'web' is the photo price — it can't be reel-only" });
      }
      set('applies_to', b.applies_to);
    }
    if (b.is_hidden !== undefined) {
      // 'web' is the pricing fallback — hiding it would silently reprice
      // every photo without an explicit tier. Hidden tiers also can't be a
      // photo default (gallery/checkout always resolve the default tier).
      if (b.is_hidden && ['web', 'reel'].includes(req.params.id)) {
        return res.status(409).json({ error: `'${req.params.id}' is the ${req.params.id === 'reel' ? 'reel' : 'photo'} price — it can't be hidden` });
      }
      if (b.is_hidden) {
        const used = await pool.query(
          'SELECT COUNT(*)::INT AS n FROM media WHERE license_default = $1', [req.params.id]);
        if (used.rows[0].n > 0) {
          return res.status(409).json({ error: 'tier is a photo default — change those photos to another tier first' });
        }
      }
      set('is_hidden', !!b.is_hidden);
    }
    if (b.sort_order !== undefined && b.sort_order !== '' && b.sort_order !== null) {
      const so = parseInt(b.sort_order, 10);
      if (!Number.isInteger(so)) return res.status(400).json({ error: 'sort_order must be an integer' });
      set('sort_order', so);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE license_tiers SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    if (!rows.length) return res.status(404).json({ error: 'tier not found' });
    audit(req, 'tier.edit', 'license_tier', req.params.id, { fields: sets.map((s) => s.split(' = ')[0]) });
    res.json({ data: rows[0] });
  }));

  app.delete('/admin/license-tiers/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    // 'web' is the hardcoded pricing fallback (checkout + buy box) — removing
    // it silently degrades every photo without an explicit tier.
    if (['web', 'reel'].includes(req.params.id)) {
      return res.status(409).json({ error: `'${req.params.id}' is the ${req.params.id === 'reel' ? 'reel' : 'photo'} price — reprice it instead` });
    }
    const used = await pool.query(
      `SELECT (SELECT COUNT(*)::INT FROM media WHERE license_default = $1)
          + (SELECT COUNT(*)::INT FROM purchases WHERE license_tier = $1) AS n`,
      [req.params.id]);
    if (used.rows[0].n > 0) {
      return res.status(409).json({ error: 'tier in use (media defaults / purchases) — edit instead' });
    }
    const { rows } = await pool.query('DELETE FROM license_tiers WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'tier not found' });
    audit(req, 'tier.delete', 'license_tier', req.params.id, {});
    res.json({ ok: true });
  }));

  // ---- Packages: edit price/title/status, safe delete ----
  app.patch('/admin/packages/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const b = req.body || {};
    const sets = [], vals = [];
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.title !== undefined) set('title', String(b.title).slice(0, 160));
    if (b.price_cents !== undefined) {
      const price = b.price_cents === '' || b.price_cents === null ? null : parseInt(b.price_cents, 10);
      if (price !== null && !(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer or null' });
      set('price_cents', price);
    }
    if (b.early_price_cents !== undefined) {
      const early = b.early_price_cents === '' || b.early_price_cents === null ? null : parseInt(b.early_price_cents, 10);
      if (early !== null && !(early >= 0)) return res.status(400).json({ error: 'early_price_cents must be a non-negative integer or null' });
      set('early_price_cents', early);
    }
    if (b.early_until !== undefined) {
      const until = !b.early_until ? null : new Date(b.early_until);
      if (until !== null && Number.isNaN(until.getTime())) return res.status(400).json({ error: 'early_until must be ISO datetime' });
      set('early_until', until ? until.toISOString() : null);
    }
    if (b.status !== undefined) {
      if (!['draft', 'published', 'archived'].includes(b.status)) {
        return res.status(400).json({ error: 'status must be draft|published|archived' });
      }
      set('status', b.status);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    vals.push(req.params.id);
    vals.push(await ownPhotographerId(pool, req.authUser));
    const { rows } = await pool.query(
      `UPDATE packages SET ${sets.join(', ')} WHERE id = $${vals.length - 1}
          AND ($${vals.length}::UUID IS NULL OR photographer_id = $${vals.length}) RETURNING *`, vals);
    if (!rows.length) return res.status(404).json({ error: 'package not found' });
    audit(req, 'package.edit', 'package', req.params.id, { fields: sets.map((s) => s.split(' = ')[0]) });
    res.json({ data: rows[0] });
  }));

  app.delete('/admin/packages/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    if (!(await ownsPricingRow('packages', req.params.id, req.authUser))) {
      return res.status(404).json({ error: 'package not found' });
    }
    const paid = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM purchases WHERE status = 'paid' AND package_id = $1`,
      [req.params.id]);
    if (paid.rows[0].n > 0) {
      return res.status(409).json({ error: 'has paid purchases — archive instead of deleting' });
    }
    await pool.query('DELETE FROM package_items WHERE package_id = $1', [req.params.id]);
    const { rows } = await pool.query('DELETE FROM packages WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'package not found' });
    audit(req, 'package.delete', 'package', req.params.id, {});
    res.json({ ok: true });
  }));

  // ---- Delete: DB row is source of truth; R2 keys removed best-effort.
  // Refused when the photo has paid purchases (refund/settle first).
  app.delete('/admin/media/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const cur = await pool.query('SELECT * FROM media WHERE id = $1', [req.params.id]);
    if (!cur.rows.length) return res.status(404).json({ error: 'media not found' });
    const ownDel = await ownPhotographerId(pool, req.authUser);
    if (ownDel && cur.rows[0].photographer_id !== ownDel) return res.status(404).json({ error: 'media not found' });
    const paid = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM purchases
        WHERE status = 'paid' AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))`,
      [req.params.id]
    );
    if (paid.rows[0].n > 0) {
      return res.status(409).json({ error: 'has paid purchases — archive instead of deleting' });
    }
    // In-flight checkouts must settle first: deleting now would take the
    // money with no file to unlock when their webhook lands.
    const pending = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM purchases
        WHERE status = 'pending' AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))`,
      [req.params.id]
    );
    if (pending.rows[0].n > 0) {
      return res.status(409).json({ error: 'has pending checkouts — archive instead for now' });
    }
    const linked = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM reel_orders WHERE media_id = $1 AND status <> 'cancelled'`,
      [req.params.id]
    );
    if (linked.rows[0].n > 0) {
      return res.status(409).json({ error: 'linked to a reel order — archive instead' });
    }
    const m = cur.rows[0];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Dead history (refunded/cancelled) keeps its rows but releases the
      // file link — otherwise its FK blocks the delete.
      await client.query(
        `UPDATE purchases SET media_id = NULL WHERE media_id = $1 AND status IN ('refunded', 'cancelled')`,
        [req.params.id]);
      await client.query(
        `UPDATE reel_orders SET media_id = NULL WHERE media_id = $1 AND status = 'cancelled'`,
        [req.params.id]);
      await client.query('DELETE FROM package_items WHERE media_id = $1', [req.params.id]);
      await client.query('DELETE FROM media WHERE id = $1', [req.params.id]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    try {
      await mediaStore.deleteKeys([m.storage_key, m.preview_key, m.thumb_key, m.poster_key]);
    } catch (e) { console.error('[media.delete] R2 cleanup failed:', e.message); }
    audit(req, 'media.delete', 'media', req.params.id, { event_id: m.event_id });
    res.json({ ok: true });
  }));

  // ---- Reels: products (admin-set tiered prices per event) + request-based orders ----
  // Privacy model (migration 065): a finished custom reel is PRIVATE to its
  // buyer by default — excluded from catalog/detail/search unless the order
  // has showcase=true (buyer opt-in at order time). Direct-upload reels with
  // no order are unaffected. Storage posture: unlisted keys are unguessable
  // (UUID); private teasers are additionally served via signed URLs.
  const ORDER_PRIVATE_SQL =
    `NOT EXISTS (SELECT 1 FROM reel_orders ro
       WHERE ro.media_id = m.id AND COALESCE(ro.showcase, FALSE) = FALSE)`;
  // Is this media the private (non-showcase) product of someone's order?
  // Returns the order's buyer when private, else null.
  async function privateOrderBuyer(poolQ, mediaId) {
    const { rows } = await poolQ.query(
      `SELECT pu.buyer_user_id AS uid FROM reel_orders ro
        JOIN purchases pu ON pu.id = ro.purchase_id
        WHERE ro.media_id = $1 AND COALESCE(ro.showcase, FALSE) = FALSE
          AND pu.status = 'paid' LIMIT 1`,
      [mediaId]
    );
    return rows[0]?.uid || null;
  }
  const REEL_SCOPE = ['clip', 'round', 'event'];
  const REEL_COVERAGE = ['ring', 'full'];
  const REEL_MUSIC = ['choose_for_me', 'title', 'none'];
  const REEL_ORDER_FLOW = {
    awaiting_payment: ['pending', 'cancelled'],
    pending: ['in_production', 'cancelled'],
    in_production: ['ready', 'cancelled'],
    ready: ['delivered', 'cancelled'],
    delivered: [],
    cancelled: [],
  };

  // Public: published reel products for an event (event-specific + global defaults).
  app.get('/api/reel-products', asyncH(async (req, res) => {
    const params = [];
    let eventFilter = '';
    if (req.query.event_id) {
      if (!UUID_RE.test(String(req.query.event_id))) return res.status(400).json({ error: 'bad event_id' });
      params.push(String(req.query.event_id));
      eventFilter = `AND (rp.event_id = $1 OR rp.event_id IS NULL)`;
    }
    const { rows } = await pool.query(
      `SELECT rp.*, e.name AS event_name, p.name AS photographer
        FROM reel_products rp
        LEFT JOIN events e ON e.id = rp.event_id
        JOIN photographers p ON p.id = rp.photographer_id
        WHERE rp.status = 'published' ${eventFilter}
        ORDER BY rp.event_id NULLS LAST, rp.sort_order, rp.price_cents`,
      params
    );
    res.json({ data: rows });
  }));

  // Buyer creates a reel order + pays up front (Sportfot: add to cart -> pay -> produce).
  // One horse per order (Sportfot rule). Guests check out with just an email.
  app.post('/api/reel-orders', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'reel-order')) return res.status(429).json({ error: 'too many requests, try again later' });
    const b = req.body || {};
    if (b.idempotency_key !== undefined && b.idempotency_key !== null &&
      !/^[A-Za-z0-9_-]{8,128}$/.test(String(b.idempotency_key))) {
      return res.status(400).json({ error: 'bad idempotency_key' });
    }
    const buyer = await checkoutBuyer(req, b.email);
    const buyerAuth = req.authUser || { id: buyer.id, email: buyer.email, role: 'PUBLIC' };
    const buyerEmail = normEmail(b.email || buyer.email);
    if (!EMAIL_RE.test(buyerEmail)) return res.status(400).json({ error: 'need a valid {email}' });

    let prep;
    try {
      prep = await prepareReelOrder(pool, buyerAuth, buyerEmail, b);
    } catch (e) {
      return res.status(e.status || 500).json({ error: e.message || 'invalid reel order' });
    }
    // Idempotent resume: paid → report paid; still-pending → fall through
    // and mint (Stripe-idempotent `reel-` key recovers the open session).
    let orderId, purchaseId;
    if (b.idempotency_key) {
      const prior = await pool.query(
        `SELECT ro.id AS order_id, p.id AS purchase_id, p.status FROM reel_orders ro
          JOIN purchases p ON p.id = ro.purchase_id
          WHERE p.idempotency_key = $1 AND p.buyer_user_id = $2`,
        [String(b.idempotency_key), buyer.id]
      ).catch(() => ({ rows: [] }));
      if (prior.rows.length) {
        if (prior.rows[0].status === 'paid') {
          return res.status(200).json({ data: { order_id: prior.rows[0].order_id, purchase_id: prior.rows[0].purchase_id, paid: true, reused: true } });
        }
        orderId = prior.rows[0].order_id;
        purchaseId = prior.rows[0].purchase_id;
      }
    }
    if (!purchaseId) {
      ({ orderId, purchaseId } = await insertReelOrder(
        pool, buyerAuth, buyerEmail, prep, b.idempotency_key || null));
    }
    const label = prep.title;
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: buyerEmail,
      line_items: [{
        price_data: { currency: 'nzd', product_data: { name: label }, unit_amount: prep.product.price_cents },
        quantity: 1,
      }],
      ...stripeReturnUrls(b, purchaseId),
      metadata: { purchase_id: purchaseId },
    }, { idempotencyKey: b.idempotency_key ? `reel-${b.idempotency_key}` : `reel-${purchaseId}` });
    await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = $1', [purchaseId, session.id]);
    res.status(201).json({ data: { order_id: orderId, purchase_id: purchaseId, checkout_url: session.url } });
  }));

  // Buyer: own reel orders (the "My medias" service side).
  app.get('/api/my/reels', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { rows } = await pool.query(
      `SELECT ro.*, rp.name AS product_name, rp.scope, e.name AS event_name,
          m.thumb_key, m.preview_key, m.status AS media_status
        FROM reel_orders ro JOIN reel_products rp ON rp.id = ro.product_id
        LEFT JOIN events e ON e.id = ro.event_id
        LEFT JOIN media m ON m.id = ro.media_id
        WHERE ro.buyer_user_id = $1 ORDER BY ro.created_at DESC LIMIT 100`,
      [req.authUser.id]
    );
    // Teaser URLs: public CDN when showcased, signed 15-min when private
    // (owner-only endpoint, so signing here is safe).
    for (const o of rows) {
      try {
        if (!o.preview_key) continue;
        if (o.showcase) {
          o.preview_url = mediaStore.publicUrlOrPassthrough(o.preview_key);
          if (o.thumb_key) o.thumb_url = mediaStore.publicUrlOrPassthrough(o.thumb_key);
        } else {
          o.preview_url = await mediaStore.signedDownloadUrl(o.preview_key);
          if (o.thumb_key) o.thumb_url = await mediaStore.signedDownloadUrl(o.thumb_key);
        }
      } catch { /* URLs optional */ }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  // ---- Admin: reel product catalog (prices set here, per event, no deploy) ----
  // Pre-book reels are Boss Media only (Imam, 2026-11-24). Other photographers
  // sell photos and finished reels, but take no pre-book orders. Boss Media is the ADMIN's linked profile.
  app.get('/admin/reel-products', needRole('ADMIN'), asyncH(async (req, res) => {
    const params = [];
    let where = '';
    if (req.query.event_id) {
      if (!UUID_RE.test(String(req.query.event_id))) return res.status(400).json({ error: 'bad event_id' });
      params.push(String(req.query.event_id));
      where = `WHERE rp.event_id = $1`;
    }
    const { rows } = await pool.query(
      `SELECT rp.*, e.name AS event_name,
          (SELECT COUNT(*)::INT FROM reel_orders WHERE product_id = rp.id AND status <> 'cancelled') AS orders
        FROM reel_products rp LEFT JOIN events e ON e.id = rp.event_id
        ${where} ORDER BY rp.event_id NULLS LAST, rp.sort_order, rp.created_at DESC LIMIT 200`,
      params
    );
    res.json({ data: rows });
  }));

  app.post('/admin/reel-products', needRole('ADMIN'), asyncH(async (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ error: 'need {name}' });
    const scope = String(b.scope || 'round');
    if (!REEL_SCOPE.includes(scope)) return res.status(400).json({ error: 'scope must be clip|round|event' });
    const coverage = String(b.coverage || 'ring');
    if (!REEL_COVERAGE.includes(coverage)) return res.status(400).json({ error: 'coverage must be ring|full' });
    const price = b.price_cents === '' || b.price_cents === null || b.price_cents === undefined
      ? null : parseInt(b.price_cents, 10);
    if (!(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer' });
    let eventId = null;
    if (b.event_id) {
      if (!UUID_RE.test(String(b.event_id))) return res.status(400).json({ error: 'bad event_id' });
      const ev = await pool.query('SELECT id FROM events WHERE id = $1', [String(b.event_id)]);
      if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
      eventId = String(b.event_id);
    }
    const photographer = await ownPhotographer(pool, req.authUser, b.photographer_id);
    const { rows } = await pool.query(
      `INSERT INTO reel_products
        (photographer_id, event_id, name, scope, coverage, includes_raw, description, price_cents, sort_order, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 'published')) RETURNING *`,
      [photographer.id, eventId, name, scope, coverage, !!b.includes_raw,
        String(b.description || '').slice(0, 500) || null,
        price, Number.isInteger(parseInt(b.sort_order, 10)) ? parseInt(b.sort_order, 10) : 0,
        ['draft', 'published', 'archived'].includes(b.status) ? b.status : 'published']
    );
    audit(req, 'reelproduct.create', 'reel_product', rows[0].id, { name, price_cents: price });
    res.status(201).json({ data: rows[0] });
  }));

  app.patch('/admin/reel-products/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    const b = req.body || {};
    const sets = [], vals = [];
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.name !== undefined) {
      const name = String(b.name).trim().slice(0, 120);
      if (!name) return res.status(400).json({ error: 'name must not be empty' });
      set('name', name);
    }
    if (b.scope !== undefined) {
      if (!REEL_SCOPE.includes(String(b.scope))) return res.status(400).json({ error: 'scope must be clip|round|event' });
      set('scope', String(b.scope));
    }
    if (b.coverage !== undefined) {
      if (!REEL_COVERAGE.includes(String(b.coverage))) return res.status(400).json({ error: 'coverage must be ring|full' });
      set('coverage', String(b.coverage));
    }
    if (b.includes_raw !== undefined) set('includes_raw', !!b.includes_raw);
    if (b.description !== undefined) set('description', String(b.description).slice(0, 500) || null);
    if (b.price_cents !== undefined) {
      const price = b.price_cents === '' || b.price_cents === null ? null : parseInt(b.price_cents, 10);
      if (!(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer' });
      set('price_cents', price);
    }
    if (b.sort_order !== undefined) {
      const so = parseInt(b.sort_order, 10);
      if (!Number.isInteger(so)) return res.status(400).json({ error: 'sort_order must be an integer' });
      set('sort_order', so);
    }
    if (b.status !== undefined) {
      if (!['draft', 'published', 'archived'].includes(b.status)) {
        return res.status(400).json({ error: 'status must be draft|published|archived' });
      }
      set('status', b.status);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE reel_products SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    if (!rows.length) return res.status(404).json({ error: 'reel product not found' });
    audit(req, 'reelproduct.edit', 'reel_product', req.params.id, { fields: sets.map((s) => s.split(' = ')[0]) });
    res.json({ data: rows[0] });
  }));

  app.delete('/admin/reel-products/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    const live = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM reel_orders WHERE product_id = $1 AND status <> 'cancelled'`,
      [req.params.id]);
    if (live.rows[0].n > 0) {
      return res.status(409).json({ error: 'has live orders — archive instead of deleting' });
    }
    await pool.query(`DELETE FROM reel_orders WHERE product_id = $1 AND status = 'cancelled'`, [req.params.id]);
    const { rows } = await pool.query('DELETE FROM reel_products WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'reel product not found' });
    audit(req, 'reelproduct.delete', 'reel_product', req.params.id, {});
    res.json({ ok: true });
  }));

  // ---- Admin: reel order fulfillment queue ----
  app.get('/admin/reel-orders', needRole('ADMIN'), asyncH(async (req, res) => {
    const conds = [], params = [];
    const ownRo = await ownPhotographerId(pool, req.authUser);
    if (ownRo) { params.push(ownRo); conds.push(`rp.photographer_id = $${params.length}`); }
    if (req.query.status && REEL_ORDER_FLOW[req.query.status]) {
      params.push(String(req.query.status));
      conds.push(`ro.status = $${params.length}`);
    }
    if (req.query.event_id) {
      if (!UUID_RE.test(String(req.query.event_id))) return res.status(400).json({ error: 'bad event_id' });
      params.push(String(req.query.event_id));
      conds.push(`ro.event_id = $${params.length}`);
    }
    const { rows } = await pool.query(
      `SELECT ro.*, rp.name AS product_name, e.name AS event_name, pu.status AS payment_status
        FROM reel_orders ro JOIN reel_products rp ON rp.id = ro.product_id
        LEFT JOIN events e ON e.id = ro.event_id
        LEFT JOIN purchases pu ON pu.id = ro.purchase_id
        ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''}
        ORDER BY ro.created_at DESC LIMIT 200`,
      params
    );
    res.json({ data: rows });
  }));

  app.patch('/admin/reel-orders/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    const cur = await pool.query(
      `SELECT ro.*, rp.photographer_id FROM reel_orders ro JOIN reel_products rp ON rp.id = ro.product_id WHERE ro.id = $1`,
      [req.params.id]);
    if (!cur.rows.length) return res.status(404).json({ error: 'reel order not found' });
    const ownRoPat = await ownPhotographerId(pool, req.authUser);
    if (ownRoPat && cur.rows[0].photographer_id !== ownRoPat) return res.status(404).json({ error: 'reel order not found' });
    const b = req.body || {};
    const from = cur.rows[0].status;
    if (b.status !== undefined) {
      if (!REEL_ORDER_FLOW[from].includes(b.status)) {
        return res.status(409).json({ error: `cannot move ${from} -> ${b.status}` });
      }
      if (['pending', 'in_production'].includes(b.status)) {
        const pay = await pool.query('SELECT status FROM purchases WHERE id = $1', [cur.rows[0].purchase_id]);
        if (pay.rows[0]?.status !== 'paid') {
          return res.status(409).json({ error: 'payment not completed yet' });
        }
      }
      if (b.status === 'ready' && !b.media_id && !cur.rows[0].media_id) {
        return res.status(400).json({ error: 'link {media_id} of the finished reel first' });
      }
    }
    const sets = [], vals = [];
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.status !== undefined) set('status', b.status);
    // Showcase consent flag (set with buyer consent; independent of flow state).
    if (b.showcase !== undefined) set('showcase', !!b.showcase);
    if (b.media_id !== undefined) {
      // The buyer's download follows media_id: swap allowed, removal and cancelled orders refused.
      const mediaErr = reelMediaError(b.status || from, b.media_id);
      if (mediaErr) return res.status(409).json({ error: mediaErr });
      if (b.media_id) {
        if (!UUID_RE.test(String(b.media_id))) return res.status(400).json({ error: 'bad media_id' });
        const m = await pool.query(`SELECT id FROM media WHERE id = $1 AND kind = 'reel'`, [String(b.media_id)]);
        if (!m.rows.length) return res.status(404).json({ error: 'reel media not found' });
        set('media_id', String(b.media_id));
      } else set('media_id', null);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE reel_orders SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    const replaced = from === 'delivered' && b.media_id && String(b.media_id) !== String(cur.rows[0].media_id);
    audit(req, 'reelorder.edit', 'reel_order', req.params.id, { from, to: b.status || from, ...(replaced ? { replaced_media: cur.rows[0].media_id } : {}) });
    if (replaced) await notifyReelUpdated(req.params.id);
    res.json({ data: rows[0] });
  }));

  // ---- Photo credits (5-pack bundles): buy credits for 1 event x subject,
  // then unlock any N photos in that scope (no cart). Stills only.
  // Tables: credit_packs (admin price list, global + per-event) ->
  // credit_bundles (issued per buyer per subject) -> credit_redemptions.
  // See docs/MASTER_PLAN.md P1. Pack scope mirrors the subject it applies to.
  const CREDIT_SCOPE = ['rider', 'horse'];

  // Shared: does this buyer own this media via a credit redemption?
  // Inline EXISTS fragment; $uid = buyer_user_id param index, $mid = media id expression.
  const creditOwnedSql = ($uid, $mid) =>
    `EXISTS (SELECT 1 FROM credit_redemptions cr
       JOIN credit_bundles cb ON cb.id = cr.bundle_id
       LEFT JOIN purchases p2 ON p2.id = cb.purchase_id
       WHERE cb.buyer_user_id = ${$uid} AND cr.media_id = ${$mid}
         AND (p2.status = 'paid' OR cb.purchase_id IS NULL))`;

  // Photos a credit pack could unlock: published photos of this subject at
  // this event (an event pack only covers its own photographer, same rule
  // as /api/credits/unlock, which needs the pack's photographer). A pack with more credits than photos is never
  // offered or sold, so nobody pays for credits they cannot use.
  async function creditPhotoCount(pack, eventId, subjectCol, subjectId) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM media
        WHERE kind = 'photo' AND status = 'published' AND event_id = $1 AND ${subjectCol} = $2
          AND ($3::UUID IS NULL OR photographer_id = $4)`,
      [eventId, subjectId, pack.event_id || null, pack.photographer_id || null]);
    return rows[0].n;
  }

  // Public: applicable credit pack for one event x subject (event-specific
  // first, global default fallback). Prices are admin-set (MASTER_PLAN §2).
  app.get('/api/credit-packs', asyncH(async (req, res) => {
    const { event_id, horse_id, rider_id } = req.query;
    if (!event_id || !UUID_RE.test(String(event_id))) return res.status(400).json({ error: 'need {event_id}' });
    if (!!horse_id === !!rider_id) {
      return res.status(400).json({ error: 'need exactly one of {horse_id, rider_id}' });
    }
    const scope = horse_id ? 'horse' : 'rider';
    const subjectId = String(horse_id || rider_id);
    if (!UUID_RE.test(subjectId)) return res.status(400).json({ error: 'bad subject id' });
    const { rows } = await pool.query(
      `SELECT * FROM credit_packs
        WHERE status = 'published' AND scope_type = $2
          AND (event_id = $1 OR event_id IS NULL)
        ORDER BY event_id NULLS LAST, sort_order LIMIT 1`,
      [String(event_id), scope]
    );
    const pack = rows[0];
    if (pack && await creditPhotoCount(pack, String(event_id), `${scope}_id`, subjectId) < pack.slots) {
      return res.json({ data: [] });
    }
    res.json({ data: rows });
  }));

  // Buyer purchases a credit bundle (pay up front, same pattern as reel orders).
  // Guests check out with just an email, like photo checkout.
  app.post('/api/credit-orders', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip, 'credit-order')) return res.status(429).json({ error: 'too many requests, try again later' });
    const b = req.body || {};
    if (!b.pack_id || !UUID_RE.test(String(b.pack_id))) return res.status(400).json({ error: 'need {pack_id}' });
    if (!b.event_id || !UUID_RE.test(String(b.event_id))) return res.status(400).json({ error: 'need {event_id}' });
    if (!!b.horse_id === !!b.rider_id) {
      return res.status(400).json({ error: 'need exactly one of {horse_id, rider_id}' });
    }
    if (b.idempotency_key !== undefined && b.idempotency_key !== null &&
      !/^[A-Za-z0-9_-]{8,128}$/.test(String(b.idempotency_key))) {
      return res.status(400).json({ error: 'bad idempotency_key' });
    }
    const buyer = await checkoutBuyer(req, b.email);
    const buyerEmail = normEmail(b.email || buyer.email);
    if (!EMAIL_RE.test(buyerEmail)) return res.status(400).json({ error: 'need a valid {email}' });
    const pack = await pool.query('SELECT * FROM credit_packs WHERE id = $1', [String(b.pack_id)]);
    if (!pack.rows.length || pack.rows[0].status !== 'published') {
      return res.status(404).json({ error: 'credit pack not found or not for sale' });
    }
    const p = pack.rows[0];
    if (p.event_id && p.event_id !== String(b.event_id)) {
      return res.status(400).json({ error: 'pack is for a different event' });
    }
    const scope = p.scope_type;
    const subjectCol = scope === 'horse' ? 'horse_id' : 'rider_id';
    const subjectId = String(b[subjectCol] || '');
    if (!UUID_RE.test(subjectId)) {
      return res.status(400).json({ error: `pack is ${scope}-scoped: need {${subjectCol}}` });
    }
    const ev = await pool.query('SELECT id FROM events WHERE id = $1', [String(b.event_id)]);
    if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
    const subj = await pool.query(
      `SELECT id FROM ${scope === 'horse' ? 'horses' : 'riders'} WHERE id = $1`, [subjectId]);
    if (!subj.rows.length) return res.status(404).json({ error: `${scope} not found` });
    if (!Number.isInteger(p.price_cents) || p.price_cents <= 0 || !Number.isInteger(p.slots) || p.slots <= 0) {
      return res.status(409).json({ error: 'pack has no valid price/slots' });
    }
    if (await creditPhotoCount(p, String(b.event_id), subjectCol, subjectId) < p.slots) {
      return res.status(409).json({ error: `there are fewer than ${p.slots} photos to unlock here, buy single photos instead` });
    }
    const amount = earlyPriceOf(p) ?? p.price_cents;
    if (!Number.isInteger(amount) || amount <= 0) {
      return res.status(409).json({ error: 'no price set for this pack' });
    }
    // Idempotent resume: paid → report paid; still-pending → reuse the
    // bundle and mint (Stripe-idempotent `cr-` key recovers the session).
    // Same-key parallel requests are serialized by an advisory lock — the
    // idempotency unique index cannot dedupe NULL media/package pairs.
    let bundleId, purchaseId;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (b.idempotency_key) await lockIdempotency(client, buyer.id, b.idempotency_key);
    if (b.idempotency_key) {
      const prior = await client.query(
        `SELECT cb.id AS bundle_id, pu.id AS purchase_id, pu.status FROM credit_bundles cb
          JOIN purchases pu ON pu.id = cb.purchase_id
          WHERE pu.idempotency_key = $1 AND pu.buyer_user_id = $2`,
        [String(b.idempotency_key), buyer.id]
      ).catch(() => ({ rows: [] }));
      if (prior.rows.length) {
        if (prior.rows[0].status === 'paid') {
          await client.query('ROLLBACK').catch(() => {});
          client.release();
          return res.status(200).json({ data: { bundle_id: prior.rows[0].bundle_id, purchase_id: prior.rows[0].purchase_id, paid: true, reused: true } });
        }
        bundleId = prior.rows[0].bundle_id;
        purchaseId = prior.rows[0].purchase_id;
      }
    }
    if (!purchaseId) {
      const { rows: brows } = await client.query(
        `INSERT INTO credit_bundles
          (pack_id, event_id, ${subjectCol}, buyer_user_id, buyer_email, slots_total, status)
          VALUES ($1, $2, $3, $4, $5, $6, 'awaiting_payment') RETURNING id`,
        [p.id, String(b.event_id), subjectId, buyer.id, buyerEmail, p.slots]
      );
      bundleId = brows[0].id;
      try {
        const { rows } = await client.query(
          `INSERT INTO purchases (credit_bundle_id, buyer_email, buyer_user_id, license_tier, amount_cents, currency, status, idempotency_key)
            VALUES ($1, $2, $3, NULL, $4, 'NZD', 'pending', $5) RETURNING id`,
          [bundleId, buyerEmail, buyer.id, amount, b.idempotency_key || null]
        );
        purchaseId = rows[0].id;
    } catch (e) {
        throw e;
      }
      await client.query(`UPDATE credit_bundles SET purchase_id = $2 WHERE id = $1`, [bundleId, purchaseId]);
    }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    const label = `${p.slots}-photo credits`.slice(0, 120);
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: buyerEmail,
      line_items: [{
        price_data: { currency: 'nzd', product_data: { name: label }, unit_amount: amount },
        quantity: 1,
      }],
      ...stripeReturnUrls(b, purchaseId),
      metadata: { purchase_id: purchaseId },
    }, { idempotencyKey: b.idempotency_key ? `cr-${b.idempotency_key}` : `cr-${purchaseId}` });
    await pool.query('UPDATE purchases SET stripe_session_id = $2 WHERE id = $1', [purchaseId, session.id]);
    res.status(201).json({ data: { bundle_id: bundleId, purchase_id: purchaseId, checkout_url: session.url } });
  }));

  // Buyer unlocks one photo with credits (re-downloads stay free afterwards).
  // SECURITY: pick-and-consume runs in one transaction with the candidate
  // bundle rows locked (SELECT ... FOR UPDATE), and the remaining count is
  // re-read in a SEPARATE statement after the lock is held. Both halves are
  // load-bearing: the lock alone is not enough, because a SELECT ... FOR
  // UPDATE re-evaluates its own WHERE on the fresh row version but runs its
  // subqueries (the redemption count) on the statement's ORIGINAL snapshot —
  // so N parallel requests would all see "slots left". The second statement
  // gets a fresh snapshot (READ COMMITTED), which sees already-committed
  // redemptions. Result proven by race test: 10 parallel unlocks, 1 slot →
  // exactly 1 win. The PK on (bundle_id, media_id) additionally makes
  // double-unlock of the SAME photo impossible.
  app.post('/api/credits/unlock', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (await throttled(pool, req.ip, 'credit-unlock')) return res.status(429).json({ error: 'too many requests, try again later' });
    const { media_id, sponsor_logo_ids, design_tags } = req.body || {};
    if (!media_id || !UUID_RE.test(String(media_id))) return res.status(400).json({ error: 'need {media_id}' });
    const m = await pool.query(
      `SELECT id, kind, status, event_id, horse_id, rider_id, photographer_id FROM media WHERE id = $1`, [String(media_id)]);
    if (!m.rows.length || m.rows[0].status !== 'published' || m.rows[0].kind !== 'photo') {
      return res.status(404).json({ error: 'photo not found' });
    }
    const media = m.rows[0];
    if (!media.event_id || (!media.horse_id && !media.rider_id)) {
      return res.status(409).json({ error: 'photo has no event/subject scope for credits' });
    }
    // Sponsor logos, same picker as paid checkout — but free: no per-photo
    // money moves on a credit unlock, so no sponsor discount or billing.
    let logoIds = [], logoTemplate = 'corner', logoTheme = 'light', logoVariant = null, logoPositions = {}, designTags = null;
    const wantLogos = sponsor_logo_ids !== undefined && sponsor_logo_ids !== null &&
      (Array.isArray(sponsor_logo_ids) ? sponsor_logo_ids.length > 0 : String(sponsor_logo_ids).trim() !== '');
    if (wantLogos) {
      try {
        logoIds = await resolveLogoIds(sponsor_logo_ids, req.authUser.id);
      } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
      const LOGO_TEMPLATES = ['corner', 'banner', 'top', 'minimal', 'winner', 'bottombar'];
      if (req.body?.sponsor_logo_template !== undefined && req.body?.sponsor_logo_template !== null) {
        logoTemplate = String(req.body.sponsor_logo_template).toLowerCase();
        if (!LOGO_TEMPLATES.includes(logoTemplate)) return res.status(400).json({ error: 'sponsor_logo_template must be corner|banner|top|minimal|winner|bottombar' });
      }
      if (req.body?.sponsor_logo_theme !== undefined && req.body?.sponsor_logo_theme !== null) {
        logoTheme = String(req.body.sponsor_logo_theme).toLowerCase();
        if (!['light', 'dark'].includes(logoTheme)) return res.status(400).json({ error: 'sponsor_logo_theme must be light|dark' });
      }
      const { isVariant: isLogoVariant, templateOf: variantTemplateOf } = require('../lib/logoBake');
      if (req.body?.sponsor_logo_variant !== undefined && req.body?.sponsor_logo_variant !== null) {
        logoVariant = String(req.body.sponsor_logo_variant).toLowerCase();
        if (!isLogoVariant(logoVariant)) return res.status(400).json({ error: 'unknown sponsor_logo_variant' });
        if (variantTemplateOf(logoVariant) !== logoTemplate) return res.status(400).json({ error: 'sponsor_logo_variant does not match sponsor_logo_template' });
      }
      logoPositions = resolveLogoPositions(req.body?.sponsor_logo_positions, logoIds);
      try {
        designTags = resolveDesignTags(design_tags);
      } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    }
    const dupe = await pool.query(
      `SELECT cr.bundle_id FROM credit_redemptions cr JOIN credit_bundles cb ON cb.id = cr.bundle_id
        LEFT JOIN purchases pu ON pu.id = cb.purchase_id
        WHERE cb.buyer_user_id = $2 AND cr.media_id = $1
          AND (pu.status = 'paid' OR cb.purchase_id IS NULL) LIMIT 1`,
      [media.id, req.authUser.id]
    );
    if (dupe.rows.length) {
      // Re-picking the design on an owned unlock is free (no extra slot);
      // clearing logo_variant_key makes the next download re-bake.
      if (logoIds.length) {
        await pool.query(
          `UPDATE credit_redemptions SET sponsor_logo_ids = $3::UUID[], logo_template = $4, logo_theme = $5,
             logo_variant = $6, logo_positions = $7::jsonb, logo_variant_key = NULL,
             design_class = $8, design_subject = $9, design_result = $10
           WHERE bundle_id = $1 AND media_id = $2`,
          [dupe.rows[0].bundle_id, media.id, logoIds, logoTemplate, logoTheme, logoVariant, JSON.stringify(logoPositions),
            designTags?.class_name || null, designTags?.subject || null, designTags?.result || null]);
        return res.status(200).json({ data: { unlocked: true, reused: true, redesigned: true, logo_ids: logoIds } });
      }
      return res.status(200).json({ data: { unlocked: true, reused: true } });
    }
    // A plain unlock of a photo already bought would burn a credit for
    // nothing. A sponsor design is a new version, so that one stays allowed.
    if (!logoIds.length) {
      const bought = await pool.query(
        `SELECT 1 FROM purchases WHERE status = 'paid' AND buyer_user_id = $2
            AND (media_id = $1 OR package_id IN (SELECT package_id FROM package_items WHERE media_id = $1))
          LIMIT 1`,
        [media.id, req.authUser.id]);
      if (bought.rows.length) {
        return res.status(409).json({ error: 'you already own this photo — download it from My photos', owned: true });
      }
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Statement 1: lock candidate bundles (blocks concurrent unlocks here).
      const locked = await client.query(
        `SELECT cb.id, cb.slots_total FROM credit_bundles cb
          LEFT JOIN purchases pu ON pu.id = cb.purchase_id
          JOIN credit_packs cp ON cp.id = cb.pack_id
          WHERE cb.status = 'active' AND cb.buyer_user_id = $1
            AND (cp.event_id IS NULL OR cp.photographer_id = $5)
            AND (pu.status = 'paid' OR cb.purchase_id IS NULL)
            AND cb.event_id = $2
            AND ((cb.rider_id IS NOT NULL AND cb.rider_id = $3)
              OR (cb.horse_id IS NOT NULL AND cb.horse_id = $4))
          ORDER BY cb.created_at LIMIT 20
          FOR UPDATE OF cb`,
        [req.authUser.id, media.event_id, media.rider_id, media.horse_id, media.photographer_id]
      );
      // Statement 2: recount AFTER holding the lock (fresh snapshot — sees
      // redemptions committed by unlocks that finished while we waited).
      let bundle = null;
      for (const cand of locked.rows) {
        const used = (await client.query(
          'SELECT COUNT(*)::INT AS n FROM credit_redemptions WHERE bundle_id = $1',
          [cand.id]
        )).rows[0].n;
        if (Number(cand.slots_total) - Number(used) > 0) { bundle = cand; break; }
      }
      if (!bundle) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'no credits left for this event × subject (buy a 5-pack first)' });
      }
      try {
        await client.query(
          `INSERT INTO credit_redemptions (bundle_id, media_id, sponsor_logo_ids, logo_template, logo_theme, logo_variant, logo_positions, design_class, design_subject, design_result)
           VALUES ($1, $2, $3::UUID[], $4, $5, $6, $7::jsonb, $8, $9, $10)`,
          [bundle.id, media.id,
           logoIds.length ? logoIds : null, logoIds.length ? logoTemplate : null,
           logoIds.length ? logoTheme : null, logoIds.length ? logoVariant : null,
           logoIds.length ? JSON.stringify(logoPositions) : null,
           logoIds.length ? designTags?.class_name || null : null,
           logoIds.length ? designTags?.subject || null : null,
           logoIds.length ? designTags?.result || null : null]);
      } catch (e) {
        await client.query('ROLLBACK');
        if (e.code === '23505') return res.status(200).json({ data: { unlocked: true, reused: true } });
        throw e;
      }
      await client.query('COMMIT');
      const usedAfter = (await pool.query(
        'SELECT COUNT(*)::INT AS n FROM credit_redemptions WHERE bundle_id = $1',
        [bundle.id]
      )).rows[0].n;
      res.status(201).json({
        data: { unlocked: true, bundle_id: bundle.id, slots_left: Number(bundle.slots_total) - Number(usedAfter), logo_ids: logoIds },
      });
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* already closed */ }
      throw e;
    } finally {
      client.release();
    }
  }));

  // Buyer: remaining credit balance per bundle (powers "n left" hints).
  app.get('/api/my/credits', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { rows } = await pool.query(
      `SELECT cb.id, cb.slots_total, cb.status, cb.event_id, cb.rider_id, cb.horse_id,
          e.name AS event_name, h.name AS horse, r.name AS rider,
          (SELECT COUNT(*)::INT FROM credit_redemptions WHERE bundle_id = cb.id) AS used
        FROM credit_bundles cb
        LEFT JOIN purchases pu ON pu.id = cb.purchase_id
        LEFT JOIN events e ON e.id = cb.event_id
        LEFT JOIN horses h ON h.id = cb.horse_id
        LEFT JOIN riders r ON r.id = cb.rider_id
        WHERE cb.buyer_user_id = $1 AND cb.status = 'active'
          AND (pu.status = 'paid' OR cb.purchase_id IS NULL)
        ORDER BY cb.created_at DESC LIMIT 50`,
      [req.authUser.id]
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows.map((x) => ({ ...x, slots_left: Number(x.slots_total) - Number(x.used) })) });
  }));

  // ---- Admin: credit pack price list (all prices set here, no deploy) ----
  app.get('/admin/credit-packs', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const params = [];
    let where = '';
    const conds = [];
    if (req.query.event_id) {
      if (!UUID_RE.test(String(req.query.event_id))) return res.status(400).json({ error: 'bad event_id' });
      params.push(String(req.query.event_id));
      conds.push(`cp.event_id = $${params.length}`);
    }
    const own = await ownPhotographerId(pool, req.authUser);
    if (own) {
      params.push(own);
      conds.push(`cp.photographer_id = $${params.length}`);
    }
    if (conds.length) where = `WHERE ${conds.join(' AND ')}`;
    const { rows } = await pool.query(
      `SELECT cp.*, e.name AS event_name,
          (SELECT COUNT(*)::INT FROM credit_bundles WHERE pack_id = cp.id AND status <> 'cancelled') AS bundles
        FROM credit_packs cp LEFT JOIN events e ON e.id = cp.event_id
        ${where} ORDER BY cp.event_id NULLS LAST, cp.sort_order LIMIT 200`,
      params
    );
    res.json({ data: rows });
  }));

  app.post('/admin/credit-packs', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const b = req.body || {};
    if (!CREDIT_SCOPE.includes(String(b.scope_type))) {
      return res.status(400).json({ error: 'scope_type must be rider|horse' });
    }
    const slots = parseInt(b.slots, 10);
    if (!Number.isInteger(slots) || slots <= 0) return res.status(400).json({ error: 'slots must be a positive integer' });
    const price = b.price_cents === '' || b.price_cents === null || b.price_cents === undefined
      ? null : parseInt(b.price_cents, 10);
    if (!(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer' });
    let eventId = null;
    if (b.event_id) {
      if (!UUID_RE.test(String(b.event_id))) return res.status(400).json({ error: 'bad event_id' });
      const ev = await pool.query('SELECT id FROM events WHERE id = $1', [String(b.event_id)]);
      if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
      eventId = String(b.event_id);
    }
    if (!eventId && req.authUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'a pack for every event is a platform price: pick one of your events' });
    }
    const photographer = await ownPhotographer(pool, req.authUser, b.photographer_id);
    const { rows } = await pool.query(
      `INSERT INTO credit_packs (photographer_id, event_id, scope_type, slots, price_cents, sort_order, status)
        VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 'published')) RETURNING *`,
      [photographer.id, eventId, String(b.scope_type), slots, price,
        Number.isInteger(parseInt(b.sort_order, 10)) ? parseInt(b.sort_order, 10) : 0,
        ['draft', 'published', 'archived'].includes(b.status) ? b.status : 'published']
    );
    audit(req, 'creditpack.create', 'credit_pack', rows[0].id, { slots, price_cents: price });
    res.status(201).json({ data: rows[0] });
  }));

  app.patch('/admin/credit-packs/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const b = req.body || {};
    const sets = [], vals = [];
    const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.scope_type !== undefined) {
      if (!CREDIT_SCOPE.includes(String(b.scope_type))) return res.status(400).json({ error: 'scope_type must be rider|horse' });
      set('scope_type', String(b.scope_type));
    }
    if (b.slots !== undefined) {
      const slots = parseInt(b.slots, 10);
      if (!Number.isInteger(slots) || slots <= 0) return res.status(400).json({ error: 'slots must be a positive integer' });
      set('slots', slots);
    }
    if (b.price_cents !== undefined) {
      const price = b.price_cents === '' || b.price_cents === null ? null : parseInt(b.price_cents, 10);
      if (!(price >= 0)) return res.status(400).json({ error: 'price_cents must be a non-negative integer' });
      set('price_cents', price);
    }
    if (b.early_price_cents !== undefined) {
      const early = b.early_price_cents === '' || b.early_price_cents === null ? null : parseInt(b.early_price_cents, 10);
      if (early !== null && !(early >= 0)) return res.status(400).json({ error: 'early_price_cents must be a non-negative integer or null' });
      set('early_price_cents', early);
    }
    if (b.early_until !== undefined) {
      const until = !b.early_until ? null : new Date(b.early_until);
      if (until !== null && Number.isNaN(until.getTime())) return res.status(400).json({ error: 'early_until must be ISO datetime' });
      set('early_until', until ? until.toISOString() : null);
    }
    if (b.sort_order !== undefined) {
      const so = parseInt(b.sort_order, 10);
      if (!Number.isInteger(so)) return res.status(400).json({ error: 'sort_order must be an integer' });
      set('sort_order', so);
    }
    if (b.status !== undefined) {
      if (!['draft', 'published', 'archived'].includes(b.status)) {
        return res.status(400).json({ error: 'status must be draft|published|archived' });
      }
      set('status', b.status);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    vals.push(req.params.id);
    vals.push(await ownPhotographerId(pool, req.authUser));
    const { rows } = await pool.query(
      `UPDATE credit_packs SET ${sets.join(', ')} WHERE id = $${vals.length - 1}
          AND ($${vals.length}::UUID IS NULL OR photographer_id = $${vals.length}) RETURNING *`, vals);
    if (!rows.length) return res.status(404).json({ error: 'credit pack not found' });
    audit(req, 'creditpack.edit', 'credit_pack', req.params.id, { fields: sets.map((s) => s.split(' = ')[0]) });
    res.json({ data: rows[0] });
  }));

  app.delete('/admin/credit-packs/:id', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    if (!(await ownsPricingRow('credit_packs', req.params.id, req.authUser))) {
      return res.status(404).json({ error: 'credit pack not found' });
    }
    const live = await pool.query(
      `SELECT COUNT(*)::INT AS n FROM credit_bundles WHERE pack_id = $1 AND status <> 'cancelled'`,
      [req.params.id]);
    if (live.rows[0].n > 0) {
      return res.status(409).json({ error: 'has live bundles — archive instead of deleting' });
    }
    await pool.query(`DELETE FROM credit_bundles WHERE pack_id = $1 AND status = 'cancelled'`, [req.params.id]);
    const { rows } = await pool.query('DELETE FROM credit_packs WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'credit pack not found' });
    audit(req, 'creditpack.delete', 'credit_pack', req.params.id, {});
    res.json({ ok: true });
  }));

  // ---- In-app notifications (header bell now, email digests in P3) ----
  app.get('/api/my/notifications', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const { rows } = await pool.query(
      `SELECT *, (SELECT COUNT(*)::INT FROM notifications WHERE user_id = $1 AND read_at IS NULL) AS unread
        FROM notifications WHERE user_id = $1
        ORDER BY read_at NULLS FIRST, updated_at DESC LIMIT $2`,
      [req.authUser.id, limit]
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows, unread: rows[0]?.unread ?? 0 });
  }));

  app.post('/api/my/notifications/read', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => UUID_RE.test(String(x))) : [];
    if (ids.length) {
      await pool.query(
        'UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND id = ANY($2::UUID[])',
        [req.authUser.id, ids]
      );
    } else {
      await pool.query(
        'UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL',
        [req.authUser.id]
      );
    }
    res.json({ ok: true });
  }));

  // ---- Takedown request (P3 privacy): anyone logged in can ask for a photo
  // to come down. Lands in correction_reports (existing /admin/corrections
  // triage, SLA 48h per privacy page); the admin archives the media and
  // resolves the report. Withdrawing consent always works — see privacy page.
  app.post('/api/media/:id/takedown', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (await throttled(pool, req.ip, 'media-takedown')) return res.status(429).json({ error: 'too many requests, try again later' });
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const m = await pool.query(
      `SELECT m.id, m.status, e.name AS event_name, h.name AS horse, r.name AS rider
        FROM media m LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        WHERE m.id = $1`,
      [req.params.id]
    );
    if (!m.rows.length) return res.status(404).json({ error: 'photo not found' });
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    const who = req.authUser.name || req.authUser.email || 'a user';
    const { rows } = await pool.query(
      `INSERT INTO correction_reports (name, email, subject, entity_type, entity_id, message)
        VALUES ($1, $2, 'Takedown request', 'photo', $3, $4) RETURNING id, created_at`,
      [who, req.authUser.email || '', String(req.params.id),
        `${who} (${req.authUser.email || 'no email'}) requests takedown of photo ${req.params.id} ` +
        `(${[m.rows[0].horse, m.rows[0].rider].filter(Boolean).join(' × ') || m.rows[0].event_name || 'untitled'}, status ${m.rows[0].status}). ` +
        `Reason: ${reason || '(none given)'}. SLA: review within 48h; archive the media if valid, then resolve.`]
    );
    audit(req, 'media.takedown', 'media', String(req.params.id), { report: rows[0].id });
    res.status(201).json({ data: { ok: true, report_id: rows[0].id } });
  }));

  // ---- "That's me" claim: personal shelf, never touches canonical tags ----
  // Family decision: claiming only saves the photo into the CLAIMANT's own
  // gallery (library "Claimed" section) so they can find and buy it. The
  // canonical horse_id/rider_id stays with the photographer/admin.
  // Guardrails: login + throttle + audit. No visibility/ownership change.
  // ---- Maintenance (P3): retention + checkout nudges ----
  // No cron infra in the stack: trigger from Admin → Data Tools, or schedule
  // Cloud Scheduler against this endpoint with MAINTENANCE_SECRET
  // (header x-maintenance-secret). Tasks:
  //   retention: delete R2 originals of draft/archived media older than 90
  //     days (DB rows stay; published work is never touched).
  //   nudges: one in-app reminder per stale pending purchase (>24h, logged-in
  //     buyer, never nudged before) linking back to the item.
  app.post('/admin/maintenance/run', asyncH(async (req, res) => {
    const okSecret = process.env.MAINTENANCE_SECRET &&
      req.headers['x-maintenance-secret'] === process.env.MAINTENANCE_SECRET;
    if (!okSecret && (!req.authUser || req.authUser.role !== 'ADMIN')) {
      return res.status(401).json({ error: 'admin login required' });
    }
    const tasks = Array.isArray(req.body?.tasks) && req.body.tasks.length
      ? req.body.tasks : ['retention', 'intakes', 'nudges'];
    const out = {};
    if (tasks.includes('intakes')) {
      // Community intake hygiene: unverified emails older than 30 days will
      // never verify — close them so the queue doesn't rot. Decided intakes
      // (done/rejected, incl. consent records) are audit trail: never deleted.
      const { rows } = await pool.query(
        `UPDATE upload_intakes SET status = 'rejected', error = 'verification expired'
          WHERE status = 'awaiting_verify' AND created_at < NOW() - INTERVAL '30 days'
          RETURNING id`
      );
      audit(req, 'maint.intakes', 'upload_intakes', null, { expired: rows.length });
      out.intakes = { expired: rows.length };
    }
    if (tasks.includes('retention')) {
      const { rows } = await pool.query(
        `SELECT id, storage_key, preview_key, thumb_key FROM media
          WHERE status <> 'published' AND storage_key IS NOT NULL
            AND created_at < NOW() - INTERVAL '90 days' LIMIT 500`
      );
      let cleaned = 0;
      for (const r of rows) {
        try {
          await mediaStore.deleteKeys([r.storage_key, r.preview_key, r.thumb_key]);
          await pool.query(
            'UPDATE media SET storage_key = NULL, preview_key = NULL, thumb_key = NULL WHERE id = $1',
            [r.id]
          );
          cleaned += 1;
        } catch { /* best-effort per row */ }
      }
      audit(req, 'maint.retention', 'media', null, { cleaned });
      out.retention = { cleaned, scanned: rows.length };
    }
    if (tasks.includes('nudges')) {
      const { rows } = await pool.query(
        `SELECT pu.id, pu.buyer_user_id, pu.media_id, pu.package_id,
            pu.amount_cents, m.id AS mid, e.name AS event_name,
            h.name AS horse, r.name AS rider, pk.title AS package_title
          FROM purchases pu
          LEFT JOIN media m ON m.id = pu.media_id
          LEFT JOIN events e ON e.id = m.event_id
          LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
          LEFT JOIN packages pk ON pk.id = pu.package_id
          WHERE pu.status = 'pending' AND pu.buyer_user_id IS NOT NULL
            AND pu.created_at < NOW() - INTERVAL '24 hours'
            AND NOT EXISTS (SELECT 1 FROM notifications n
              WHERE n.user_id = pu.buyer_user_id AND n.kind = 'order-update'
                AND n.ref_key = ('purchase:' || pu.id::TEXT))
          LIMIT 200`
      );
      let nudged = 0;
      for (const p of rows) {
        const title = p.mid
          ? [p.horse, p.rider].filter(Boolean).join(' × ') || p.event_name || 'your photo'
          : p.package_title || 'your order';
        const link = p.mid ? `/photos/${p.mid}` : '/photos/library';
        await pool.query(
          `INSERT INTO notifications (user_id, kind, title, body, link, ref_key, count)
            VALUES ($1, 'order-update', 'Still interested?', $2, $3, $4, 1)
            ON CONFLICT DO NOTHING`,
          [p.buyer_user_id, `"${title}" is waiting for payment`, link, `purchase:${p.id}`]
        );
        nudged += 1;
      }
      audit(req, 'maint.nudges', 'purchase', null, { nudged });
      out.nudges = { nudged };
    }
    res.json({ data: out });
  }));

  app.post('/api/media/:id/claim', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    if (await throttled(pool, req.ip, 'media-claim')) return res.status(429).json({ error: 'too many requests, try again later' });
    if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const b = req.body || {};
    if (!!b.horse_id === !!b.rider_id) {
      return res.status(400).json({ error: 'claim exactly one of {horse_id, rider_id}' });
    }
    const m = await pool.query('SELECT id, status FROM media WHERE id = $1', [req.params.id]);
    if (!m.rows.length || m.rows[0].status !== 'published') {
      return res.status(404).json({ error: 'photo not found' });
    }
    const kind = b.horse_id ? 'horse' : 'rider';
    const sid = String(b.horse_id || b.rider_id);
    if (!UUID_RE.test(sid)) return res.status(400).json({ error: 'bad subject id' });
    const subj = await pool.query(
      `SELECT name FROM ${kind === 'horse' ? 'horses' : 'riders'} WHERE id = $1`, [sid]);
    if (!subj.rows.length) return res.status(404).json({ error: `${kind} not found` });
    const horseCol = kind === 'horse' ? sid : null;
    const riderCol = kind === 'rider' ? sid : null;
    const { rowCount } = await pool.query(
      `INSERT INTO claimed_photos (user_id, media_id, claimed_horse_id, claimed_rider_id)
        VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [req.authUser.id, String(req.params.id), horseCol, riderCol]
    );
    audit(req, 'media.claim', 'media', String(req.params.id),
      { kind, as: sid, personal: true, by: req.authUser.id });
    res.status(rowCount ? 201 : 200).json({
      data: { ok: true, kind, name: subj.rows[0].name, reused: !rowCount },
    });
  }));

  // Claimant's personal shelf (powers the library "Claimed" section).
  app.get('/api/my/claimed', asyncH(async (req, res) => {
    if (!req.authUser) return res.status(401).json({ error: 'login required' });
    const { rows } = await pool.query(
      `SELECT m.id, m.kind, m.thumb_key, m.preview_key, m.event_id,
          e.name AS event_name, h.name AS horse, r.name AS rider,
          ch.name AS claimed_horse, cr.name AS claimed_rider, cp.created_at
        FROM claimed_photos cp
        JOIN media m ON m.id = cp.media_id AND m.status = 'published'
        LEFT JOIN events e ON e.id = m.event_id
        LEFT JOIN horses h ON h.id = m.horse_id LEFT JOIN riders r ON r.id = m.rider_id
        LEFT JOIN horses ch ON ch.id = cp.claimed_horse_id
        LEFT JOIN riders cr ON cr.id = cp.claimed_rider_id
        WHERE cp.user_id = $1 ORDER BY cp.created_at DESC LIMIT 100`,
      [req.authUser.id]
    );
    for (const x of rows) {
      try {
        if (x.preview_key) x.preview_url = mediaStore.publicUrlOrPassthrough(x.preview_key);
        if (x.thumb_key) x.thumb_url = mediaStore.publicUrlOrPassthrough(x.thumb_key);
      } catch { /* R2 public base unconfigured */ }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  // Early-bird pricing (P1b): an admin-set discounted price honored while
  // active (early_until null = no deadline). Applied to packages + credits.
  const earlyPriceOf = (row) => {
    if (row.early_price_cents === null || row.early_price_cents === undefined) return null;
    const early = parseInt(row.early_price_cents, 10);
    if (!(early >= 0)) return null;
    if (row.early_until && new Date(row.early_until) <= new Date()) return null;
    return early;
  };

  // ---- Assisted tagging: rank classes by taken_at proximity, with candidates ----
  app.post('/admin/media/suggest-tags', needRole('PHOTOGRAPHER'), asyncH(async (req, res) => {
    const { event_id, taken_at } = req.body || {};
    if (!event_id) return res.status(400).json({ error: 'need {event_id}' });
    const ts = taken_at ? new Date(taken_at) : null;
    if (taken_at && Number.isNaN(ts.getTime())) return res.status(400).json({ error: 'taken_at must be ISO datetime' });
    const classes = await pool.query(
      `SELECT c.id, c.name, c.class_date, c.start_time, c.height_cm, COUNT(rr.id)::INT AS rounds
        FROM classes c LEFT JOIN round_results rr ON rr.class_id = c.id
        WHERE c.event_id = $1 GROUP BY c.id ORDER BY c.class_date NULLS LAST, c.start_time NULLS LAST`,
      [event_id]
    );
    const out = [];
    for (const c of classes.rows) {
      let score = 50;
      if (ts && c.class_date) {
        const day = new Date(c.class_date);
        const diffH = Math.abs(ts - day) / 36e5;
        score = Math.max(0, 100 - diffH);
        if (c.start_time && String(c.start_time).length >= 4) {
          const [hh, mm] = String(c.start_time).split(':').map(Number);
          if (Number.isFinite(hh)) {
            const start = new Date(day);
            start.setHours(hh, mm || 0, 0, 0);
            score = Math.max(0, 100 - Math.abs(ts - start) / 36e5);
          }
        }
      }
      const pairs = await pool.query(
        `SELECT DISTINCT h.id AS horse_id, h.name AS horse, r.id AS rider_id, r.name AS rider,
           COUNT(*)::INT AS rounds
          FROM round_results rr JOIN horses h ON h.id = rr.horse_id JOIN riders r ON r.id = rr.rider_id
          WHERE rr.class_id = $1 GROUP BY 1, 2, 3, 4 ORDER BY rounds DESC LIMIT 30`,
        [c.id]
      );
      out.push({ class_id: c.id, name: c.name, class_date: c.class_date, height_cm: c.height_cm, rounds: c.rounds, score: Math.round(score * 10) / 10, candidates: pairs.rows });
    }
    out.sort((a, b) => b.score - a.score);
    res.json({ data: out });
  }));
};
module.exports.watermarkSvg = watermarkSvg;
module.exports.COMMUNITY_BRAND = COMMUNITY_BRAND;
module.exports.brandThenPublish = brandThenPublish;
module.exports.sponsorRepostRefusal = sponsorRepostRefusal;
module.exports.publicTierFilter = publicTierFilter;
module.exports.licenseDefaultRefusal = licenseDefaultRefusal;
// watermarkSvgLight moved to lib/reelFinalize.js (shared with QR web
// finalize); re-exported here so existing importers keep working.
module.exports.buildUploadCodeBase = buildUploadCodeBase;
module.exports.mintUploadCode = mintUploadCode;
