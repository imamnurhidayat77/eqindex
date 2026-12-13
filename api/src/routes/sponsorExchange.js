// Sponsor Exchange on EQMarket (migration 167, rules in lib/sponsorExchange.js).
// Riders: a sponsor profile on an EQIndex rider they have an approved claim
// on. Brands: ambassador briefs (any signed-in member, every new brief is
// checked by an admin). Riders apply to briefs, brands message riders through
// an EQ email relay: the rider's address is never shown, a reply goes
// straight back to the brand. EQ never handles money.
const crypto = require('crypto');
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { needRole, needUser } = require('../lib/auth');
const { throttled } = require('../lib/ratelimit');
const { sendMail, emailConfigured } = require('../lib/mailer');
const { adminEmails } = require('../lib/orderNotify');
const { entryBase } = require('../lib/entries');
const { bestLevels, matchSql } = require('../lib/talentSquads');
const S = require('../lib/sponsorExchange');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_MAX = 48;
const ACTIVE_HORSE_MONTHS = 12;
const HORSES_MAX = 4;
const SHOWS_MAX = 5;
const NOT_FOUND = 'This rider is not open to sponsors right now';
const BRIEF_GONE = 'This brief is not listed any more';

const refuse = (status, message) => Object.assign(new Error(message), { status });

// Rule errors -> 400 with the rule's own words.
function clean(fn) {
  try { return fn(); } catch (e) {
    if (e instanceof S.SponsorExchangeInputError) throw refuse(400, e.message);
    throw e;
  }
}

// Best effort: a profile, brief or message never fails because email is down.
async function mail(msg) {
  if (!msg.to || !emailConfigured()) return;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#222">${msg.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
  await sendMail({ to: msg.to, cc: msg.cc, replyTo: msg.replyTo, subject: msg.subject, text: msg.lines.join('\n\n'), html })
    .catch((e) => console.error('[sponsor-exchange.mail]', e.message));
}

const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');

// A live brief past its apply-by date closes. Cheap, runs before brief reads
// so no cron is needed.
const sweepClosed = () => pool.query(
  `UPDATE ambassador_briefs SET status = 'closed', updated_at = NOW()
    WHERE status = 'live' AND apply_by < (NOW() AT TIME ZONE 'Pacific/Auckland')::date`);

// ---- Performance cards, all from EQIndex and EQEvents data ----
// rider ids -> { [riderId]: card }. Batched: one query per fact.
async function performanceCards(riderIds) {
  if (!riderIds.length) return {};
  const season = (await pool.query('SELECT key, label FROM seasons WHERE is_current')).rows[0] || null;
  const [rating, series, fern, horses, shows] = await Promise.all([
    pool.query(
      `SELECT r.id AS rider_id, e.rating, e.provisional, s.starts, s.clear_pct, s.wins
         FROM riders r LEFT JOIN rider_eqindex_rating e ON e.rider_id = r.id LEFT JOIN rider_stats s ON s.rider_id = r.id
        WHERE r.id = ANY($1::UUID[])`, [riderIds]),
    season ? pool.query(
      `WITH pts AS (
         SELECT c.series_key, rr.rider_id, SUM(rr.points) AS pts
           FROM round_results rr JOIN classes c ON c.id = rr.class_id JOIN events e ON e.id = rr.event_id
          WHERE c.series_key IS NOT NULL AND e.season = $2 AND class_id_visible(rr.class_id) AND rr.points > 0
          GROUP BY 1, 2),
       ranked AS (SELECT *, RANK() OVER (PARTITION BY series_key ORDER BY pts DESC)::INT AS place FROM pts)
       SELECT DISTINCT ON (k.rider_id) k.rider_id, k.place, k.pts::INT AS points,
              COALESCE(i.display_name, INITCAP(REPLACE(k.series_key, '-', ' '))) AS series_name
         FROM ranked k LEFT JOIN series_info i ON i.series_key = k.series_key
        WHERE k.rider_id = ANY($1::UUID[])
        ORDER BY k.rider_id, k.place, k.pts DESC`, [riderIds, season.key]) : { rows: [] },
    season ? pool.query(
      `SELECT 'rider' AS kind, x.id, m.level FROM talent_squad_members m
         CROSS JOIN LATERAL (${matchSql('rider', 'm.rider_name')}) x(id)
        WHERE m.season = $2 AND x.id = ANY($1::UUID[])`, [riderIds, season.key]) : { rows: [] },
    pool.query(
      `SELECT * FROM (
         SELECT rr.rider_id, h.id, h.name, h.slug, COUNT(*)::INT AS starts, MAX(COALESCE(rr.height_cm, c.height_cm))::INT AS top_height_cm,
                MAX(c.class_date) AS last_start, ROW_NUMBER() OVER (PARTITION BY rr.rider_id ORDER BY MAX(c.class_date) DESC) AS n
           FROM round_results rr JOIN classes c ON c.id = rr.class_id JOIN horses h ON h.id = rr.horse_id
          WHERE rr.rider_id = ANY($1::UUID[]) AND c.class_date > NOW() - ($2 || ' months')::INTERVAL
            AND c.is_active IS NOT FALSE AND COALESCE(h.visibility, 'public') <> 'anonymous'
          GROUP BY rr.rider_id, h.id, h.name, h.slug) t
        WHERE n <= $3`, [riderIds, String(ACTIVE_HORSE_MONTHS), HORSES_MAX]),
    pool.query(
      `SELECT * FROM (
         SELECT x.rider_id, e.id, e.name, e.date_start, ROW_NUMBER() OVER (PARTITION BY x.rider_id ORDER BY e.date_start) AS n
           FROM (SELECT le.rider_id, lc.event_id FROM live_entries le JOIN live_classes lc ON lc.id = le.live_class_id
                  WHERE le.rider_id = ANY($1::UUID[]) AND NOT le.scratched
                 UNION
                 SELECT o.rider_id, o.event_id FROM entry_orders o WHERE o.rider_id = ANY($1::UUID[]) AND o.status = 'paid') x
           JOIN events e ON e.id = x.event_id
          WHERE COALESCE(e.date_end, e.date_start) >= (NOW() AT TIME ZONE 'Pacific/Auckland')::date) t
        WHERE n <= $2`, [riderIds, SHOWS_MAX]),
  ]);
  const ferns = bestLevels(fern.rows).riders;
  const cards = {};
  for (const id of riderIds) {
    const r = rating.rows.find((x) => x.rider_id === id) || {};
    const s = series.rows.find((x) => x.rider_id === id);
    cards[id] = {
      rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
      provisional: !!r.provisional,
      starts: Number(r.starts || 0),
      clear_pct: r.clear_pct === null || r.clear_pct === undefined ? null : Number(r.clear_pct),
      wins: Number(r.wins || 0),
      season: season?.label || null,
      series: s ? { name: s.series_name, place: s.place, points: s.points } : null,
      talent_fern: ferns[id] || null,
      horses: horses.rows.filter((h) => h.rider_id === id).map((h) => ({ id: h.id, name: h.name, slug: h.slug, starts: h.starts, top_height_cm: h.top_height_cm })),
      upcoming_shows: shows.rows.filter((e) => e.rider_id === id).map((e) => ({ id: e.id, name: e.name, date_start: S.dateKey(e.date_start) })),
    };
  }
  return cards;
}

const PROFILE_SQL = `SELECT p.*, r.name AS rider_name, r.slug AS rider_slug FROM rider_sponsor_profiles p JOIN riders r ON r.id = p.rider_id`;
const BRIEF_SQL = `SELECT b.*, s.name AS sponsor_name, s.logo IS NOT NULL AS has_logo, s.logo_updated_at FROM ambassador_briefs b LEFT JOIN show_sponsors s ON s.id = b.show_sponsor_id`;

async function withCards(rows) {
  const cards = await performanceCards(rows.map((p) => p.rider_id));
  return rows.map((p) => S.publicProfile({ ...p, card: cards[p.rider_id] }));
}

function publicBrief(b) {
  return {
    id: b.id, brand_name: b.brand_name, title: b.title, levels: b.levels, region: b.region, discipline: b.discipline,
    riders_wanted: b.riders_wanted, gives: b.gives, gives_amount: b.gives_amount, asks: b.asks,
    period_start: S.dateKey(b.period_start), period_end: S.dateKey(b.period_end), apply_by: S.dateKey(b.apply_by), requirements: b.requirements,
    status: S.briefStatus(b), open: S.briefIsOpen(b), show_sponsor_id: b.show_sponsor_id || null,
    logo_url: b.has_logo ? `/show-sponsors/${b.show_sponsor_id}/logo?v=${new Date(b.logo_updated_at || 0).getTime()}` : null,
    created_at: b.created_at,
  };
}
// The brand's own view adds what only they and an admin see.
const ownBrief = (b) => ({ ...publicBrief(b), sponsor_name: b.sponsor_name || null, raw_status: b.status, reject_reason: b.reject_reason, applications: Number(b.applications || 0), new_applications: Number(b.new_applications || 0) });

// Riders this member has an approved claim on (the only ones they may put up).
async function claimedRiderIds(uid) {
  const { rows } = await pool.query(
    `SELECT c.rider_id FROM rider_claims c WHERE c.user_id = $1 AND c.status = 'approved'`, [uid]);
  return rows.map((r) => r.rider_id);
}

async function ownBriefRow(req, res) {
  const uid = needUser(req, res); if (!uid) return null;
  if (!UUID_RE.test(req.params.id)) throw refuse(404, BRIEF_GONE);
  const b = (await pool.query(`${BRIEF_SQL} WHERE b.id = $1`, [req.params.id])).rows[0];
  if (!b || (b.user_id !== uid && req.authUser.role !== 'ADMIN')) throw refuse(404, BRIEF_GONE);
  return b;
}

module.exports = function mountSponsorExchangeRoutes(app) {
  // ---- The member's own side: claimed riders, their profiles, briefs ----
  app.get('/api/sponsor-exchange/me', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const ids = await claimedRiderIds(uid);
    const [riders, profiles, briefs] = await Promise.all([
      pool.query('SELECT id, name, slug FROM riders WHERE id = ANY($1::UUID[]) ORDER BY name', [ids]),
      pool.query(`${PROFILE_SQL} WHERE p.user_id = $1 AND p.rider_id = ANY($2::UUID[])`, [uid, ids]),
      pool.query('SELECT COUNT(*)::INT AS n FROM ambassador_briefs WHERE user_id = $1', [uid]),
    ]);
    noStore(res);
    res.json({ data: {
      riders: riders.rows.map((r) => {
        const p = profiles.rows.find((x) => x.rider_id === r.id);
        return { id: r.id, name: r.name, slug: r.slug, profile: p ? { ...S.publicProfile(p), guardian_email: p.guardian_email, reject_reason: p.reject_reason, reviewed: !!p.reviewed_at } : null };
      }),
      briefs: briefs.rows[0].n,
    } });
  }));

  // Create or change a rider's sponsor profile. body.open = "Open to sponsors".
  app.put('/api/sponsor-exchange/profiles/:riderId', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    const riderId = req.params.riderId;
    if (!UUID_RE.test(riderId) || !(await claimedRiderIds(uid)).includes(riderId)) {
      throw refuse(403, 'Claim this rider profile first: only a rider (or their parent) with an approved claim can open it to sponsors');
    }
    const v = clean(() => S.cleanProfile(req.body));
    const cur = (await pool.query('SELECT id, status, reviewed_at FROM rider_sponsor_profiles WHERE rider_id = $1', [riderId])).rows[0];
    // A rejected profile goes back to the queue when it is changed.
    const status = S.profileStatus({ open: req.body?.open !== false, reviewed: !!cur?.reviewed_at && cur.status !== 'rejected' });
    const { rows } = await pool.query(
      `INSERT INTO rider_sponsor_profiles (rider_id, user_id, status, pitch, region, target_level, offers, seeking, socials, is_junior, guardian_email)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (rider_id) DO UPDATE SET user_id = EXCLUDED.user_id, status = EXCLUDED.status, pitch = EXCLUDED.pitch,
         region = EXCLUDED.region, target_level = EXCLUDED.target_level, offers = EXCLUDED.offers, seeking = EXCLUDED.seeking,
         socials = EXCLUDED.socials, is_junior = EXCLUDED.is_junior, guardian_email = EXCLUDED.guardian_email,
         reject_reason = CASE WHEN EXCLUDED.status = 'pending' THEN NULL ELSE rider_sponsor_profiles.reject_reason END, updated_at = NOW()
       RETURNING id, status`,
      [riderId, uid, status, v.pitch, v.region, v.target_level, v.offers, v.seeking, JSON.stringify(v.socials), v.is_junior, v.guardian_email]);
    audit(req, cur ? 'sponsor_exchange.profile.edit' : 'sponsor_exchange.profile.create', 'rider_sponsor_profiles', rows[0].id, { rider_id: riderId, status });
    if (status === 'pending' && cur?.status !== 'pending') {
      await mail({ to: await adminEmails(), subject: 'Sponsor Exchange: a rider profile to check', lines: [
        'A rider switched on "Open to sponsors". Check the pitch in Admin > Sponsor Exchange.', `${entryBase(req)}/admin/sponsor-exchange`] });
    }
    noStore(res);
    res.json({ data: rows[0] });
  }));

  // ---- Public rider directory ----
  // ?level= &region= &min_rating= &offer= &offset=
  app.get('/api/sponsor-exchange/riders', asyncH(async (req, res) => {
    const q = req.query, params = [], conds = [`p.status = 'live'`, `COALESCE(r.visibility, 'public') <> 'anonymous'`];
    const add = (sql, v) => { params.push(v); conds.push(sql.replace('?', `$${params.length}`)); };
    if (S.LEVELS.includes(q.level)) add('p.target_level = ?', q.level);
    if (q.region) add('p.region ILIKE ?', `%${String(q.region).slice(0, 60)}%`);
    if (S.OFFERS.includes(q.offer)) add('? = ANY(p.offers)', q.offer);
    const minRating = Number(q.min_rating);
    if (q.min_rating && Number.isFinite(minRating)) add('e.rating >= ?', minRating);
    const offset = Math.max(0, Math.min(Number.parseInt(q.offset, 10) || 0, 10_000));
    params.push(PAGE_MAX + 1, offset);
    const { rows } = await pool.query(
      `SELECT p.*, r.name AS rider_name, r.slug AS rider_slug FROM rider_sponsor_profiles p
         JOIN riders r ON r.id = p.rider_id LEFT JOIN rider_eqindex_rating e ON e.rider_id = p.rider_id
        WHERE ${conds.join(' AND ')}
        ORDER BY e.rating DESC NULLS LAST, p.updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ data: await withCards(rows.slice(0, PAGE_MAX)), more: rows.length > PAGE_MAX });
  }));

  // One profile. The owner and an admin also see it while it is not live.
  app.get('/api/sponsor-exchange/riders/:id', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, NOT_FOUND);
    const p = (await pool.query(`${PROFILE_SQL} WHERE p.id = $1 AND COALESCE(r.visibility, 'public') <> 'anonymous'`, [req.params.id])).rows[0];
    const mine = p && req.authUser && (p.user_id === req.authUser.id || req.authUser.role === 'ADMIN');
    if (!p || (p.status !== 'live' && !mine)) throw refuse(404, NOT_FOUND);
    noStore(res);
    res.json({ data: (await withCards([p]))[0] });
  }));

  // A brand messages a rider. Only members with an approved brief (live or
  // closed) count as a brand. The email comes from EQ, reply-to the brand;
  // a junior's message goes to the guardian with the rider copied.
  app.post('/api/sponsor-exchange/riders/:id/contact', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (!UUID_RE.test(req.params.id)) throw refuse(404, NOT_FOUND);
    const brief = (await pool.query(
      `SELECT id, brand_name, title FROM ambassador_briefs WHERE user_id = $1 AND status IN ('live', 'closed')
        ORDER BY (id = $2::UUID) DESC, created_at DESC LIMIT 1`, [uid, UUID_RE.test(req.body?.brief_id) ? req.body.brief_id : null])).rows[0];
    if (!brief) throw refuse(403, 'Post a brief first: once our team approves it you can message riders');
    const message = clean(() => S.cleanMessage(req.body?.message));
    const p = (await pool.query(
      `${PROFILE_SQL.replace('FROM', ', u.email AS rider_email FROM')} JOIN users u ON u.id = p.user_id
        WHERE p.id = $1 AND p.status = 'live'`, [req.params.id])).rows[0];
    if (!p) throw refuse(404, NOT_FOUND);
    if (await throttled(pool, uid, 'sponsor-exchange-contact', S.FIRST_CONTACTS_PER_DAY, S.DAY_MS)) {
      return res.status(429).json({ error: `You can message ${S.FIRST_CONTACTS_PER_DAY} riders a day. Try again tomorrow.` });
    }
    const ref = `SX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const { to, cc } = S.contactRecipients(p, p.rider_email);
    const base = entryBase(req);
    await mail({ to, cc, replyTo: req.authUser.email, subject: `${brief.brand_name} would like to talk sponsorship`, lines: [
      p.is_junior ? `${brief.brand_name} sent a message for ${p.rider_name} on the EQMarket Sponsor Exchange. As ${p.rider_name} is under 18, it comes to you as their parent or guardian.`
        : `${brief.brand_name} sent you a message on the EQMarket Sponsor Exchange.`,
      `Their brief: ${brief.title} (${base}/market/ambassadors/${brief.id})`,
      message,
      `Reply to this email to answer ${brief.brand_name} directly. Your email address is only shared when you reply.`,
      `Something wrong with this message? Report it: ${base}/market/report?ref=${ref}`,
    ] });
    audit(req, 'sponsor_exchange.contact', 'rider_sponsor_profiles', p.id, { ref, brief_id: brief.id, junior: p.is_junior });
    res.status(201).json({ data: { ref } });
  }));

  // ---- Briefs ----
  app.get('/api/sponsor-exchange/briefs', asyncH(async (req, res) => {
    await sweepClosed();
    const params = [], conds = [`b.status = 'live'`];
    if (S.LEVELS.includes(req.query.level)) { params.push(req.query.level); conds.push(`$${params.length} = ANY(b.levels)`); }
    const { rows } = await pool.query(`${BRIEF_SQL} WHERE ${conds.join(' AND ')} ORDER BY b.apply_by, b.created_at DESC LIMIT 200`, params);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ data: rows.map(publicBrief) });
  }));

  // One brief. Pending or rejected ones only for their brand and admins.
  // A signed-in rider also gets which of their live profiles already applied.
  app.get('/api/sponsor-exchange/briefs/:id', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, BRIEF_GONE);
    await sweepClosed();
    const b = (await pool.query(`${BRIEF_SQL} WHERE b.id = $1`, [req.params.id])).rows[0];
    const uid = req.authUser?.id;
    const mine = b && uid && (b.user_id === uid || req.authUser.role === 'ADMIN');
    if (!b || (!['live', 'closed'].includes(b.status) && !mine)) throw refuse(404, BRIEF_GONE);
    let profiles = [];
    if (uid) {
      const { rows } = await pool.query(
        `SELECT p.id, r.name AS rider_name, p.status, a.status AS applied
           FROM rider_sponsor_profiles p JOIN riders r ON r.id = p.rider_id
           LEFT JOIN ambassador_applications a ON a.rider_sponsor_profile_id = p.id AND a.brief_id = $2
          WHERE p.user_id = $1 ORDER BY r.name`, [uid, b.id]);
      profiles = rows;
    }
    noStore(res);
    res.json({ data: { ...(mine ? ownBrief(b) : publicBrief(b)), mine: !!mine, my_profiles: profiles } });
  }));

  app.get('/api/sponsor-exchange/my-briefs', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    await sweepClosed();
    const { rows } = await pool.query(
      `SELECT b.*, s.name AS sponsor_name, s.logo IS NOT NULL AS has_logo, s.logo_updated_at,
              (SELECT COUNT(*) FROM ambassador_applications a WHERE a.brief_id = b.id) AS applications,
              (SELECT COUNT(*) FROM ambassador_applications a WHERE a.brief_id = b.id AND a.status = 'new') AS new_applications
         FROM ambassador_briefs b LEFT JOIN show_sponsors s ON s.id = b.show_sponsor_id
        WHERE b.user_id = $1 ORDER BY b.created_at DESC`, [uid]);
    noStore(res);
    res.json({ data: rows.map(ownBrief) });
  }));

  async function sponsorIdOrNull(v) {
    if (!v) return null;
    if (!UUID_RE.test(String(v))) throw refuse(400, 'That EQMarket sponsor does not exist');
    const ok = (await pool.query('SELECT 1 FROM show_sponsors WHERE id = $1 AND active', [v])).rowCount;
    if (!ok) throw refuse(400, 'That EQMarket sponsor does not exist');
    return v;
  }

  // Any signed-in member may post a brief. It waits for an admin (pending).
  app.post('/api/sponsor-exchange/briefs', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (await throttled(pool, uid, 'sponsor-exchange-brief', 10, S.DAY_MS)) return res.status(429).json({ error: 'Too many briefs today, try again tomorrow' });
    const v = clean(() => S.cleanBrief(req.body, { create: true }));
    const sponsorId = await sponsorIdOrNull(req.body?.show_sponsor_id);
    const { rows } = await pool.query(
      `INSERT INTO ambassador_briefs (user_id, show_sponsor_id, sponsor_id, brand_name, title, levels, region, discipline, riders_wanted, gives, gives_amount, asks, period_start, period_end, apply_by, requirements)
       VALUES ($1,$2,(SELECT sponsor_id FROM show_sponsors WHERE id = $2::UUID),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [uid, sponsorId, v.brand_name, v.title, v.levels, v.region, v.discipline, v.riders_wanted, v.gives, v.gives_amount, v.asks, v.period_start, v.period_end, v.apply_by, v.requirements]);
    audit(req, 'sponsor_exchange.brief.create', 'ambassador_briefs', rows[0].id, { brand: v.brand_name });
    await mail({ to: await adminEmails(), subject: `Sponsor Exchange: brief from ${v.brand_name} to check`, lines: [
      `${v.brand_name} posted "${v.title}". Check it in Admin > Sponsor Exchange.`, `${entryBase(req)}/admin/sponsor-exchange`] });
    res.status(201).json({ data: { id: rows[0].id, status: 'pending' } });
  }));

  // The brand changes its brief. A turned-down brief goes back to the queue;
  // a live one stays live (an admin can still take it down).
  app.put('/api/sponsor-exchange/briefs/:id', asyncH(async (req, res) => {
    const b = await ownBriefRow(req, res); if (!b) return;
    if (b.status === 'closed') throw refuse(409, 'This brief is closed. Post a new one instead.');
    const v = clean(() => S.cleanBrief(req.body, { create: b.status !== 'live' }));
    const sponsorId = await sponsorIdOrNull(req.body?.show_sponsor_id);
    const status = b.status === 'rejected' ? 'pending' : b.status;
    await pool.query(
      `UPDATE ambassador_briefs SET show_sponsor_id = $2, sponsor_id = (SELECT sponsor_id FROM show_sponsors WHERE id = $2::UUID), brand_name = $3, title = $4, levels = $5, region = $6, discipline = $7, riders_wanted = $8,
         gives = $9, gives_amount = $10, asks = $11, period_start = $12, period_end = $13, apply_by = $14, requirements = $15, status = $16,
         reject_reason = CASE WHEN $16 = 'pending' THEN NULL ELSE reject_reason END, updated_at = NOW() WHERE id = $1`,
      [b.id, sponsorId, v.brand_name, v.title, v.levels, v.region, v.discipline, v.riders_wanted, v.gives, v.gives_amount, v.asks, v.period_start, v.period_end, v.apply_by, v.requirements, status]);
    audit(req, 'sponsor_exchange.brief.edit', 'ambassador_briefs', b.id, { status });
    noStore(res);
    res.json({ data: { id: b.id, status } });
  }));

  app.post('/api/sponsor-exchange/briefs/:id/close', asyncH(async (req, res) => {
    const b = await ownBriefRow(req, res); if (!b) return;
    await pool.query(`UPDATE ambassador_briefs SET status = 'closed', updated_at = NOW() WHERE id = $1 AND status IN ('live', 'pending')`, [b.id]);
    audit(req, 'sponsor_exchange.brief.close', 'ambassador_briefs', b.id, {});
    res.json({ data: { id: b.id, status: 'closed' } });
  }));

  // Applicants with their performance cards, for the brand only.
  app.get('/api/sponsor-exchange/briefs/:id/applications', asyncH(async (req, res) => {
    const b = await ownBriefRow(req, res); if (!b) return;
    const { rows } = await pool.query(
      `SELECT a.id AS application_id, a.message, a.status AS application_status, a.created_at AS applied_at, p.*, r.name AS rider_name, r.slug AS rider_slug
         FROM ambassador_applications a JOIN rider_sponsor_profiles p ON p.id = a.rider_sponsor_profile_id JOIN riders r ON r.id = p.rider_id
        WHERE a.brief_id = $1 ORDER BY a.created_at DESC`, [b.id]);
    const cards = await withCards(rows);
    noStore(res);
    res.json({ data: rows.map((a, i) => ({ id: a.application_id, message: a.message, status: a.application_status, applied_at: a.applied_at, profile: cards[i] })) });
  }));

  app.post('/api/sponsor-exchange/applications/:id/status', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (!UUID_RE.test(req.params.id) || !S.APPLICATION_STATUSES.includes(req.body?.status)) throw refuse(400, 'Unknown status');
    const { rowCount } = await pool.query(
      `UPDATE ambassador_applications a SET status = $3, updated_at = NOW() FROM ambassador_briefs b
        WHERE a.id = $1 AND b.id = a.brief_id AND (b.user_id = $2 OR $4)`, [req.params.id, uid, req.body.status, req.authUser.role === 'ADMIN']);
    if (!rowCount) throw refuse(404, 'Application not found');
    res.json({ data: { id: req.params.id, status: req.body.status } });
  }));

  // A rider applies with one of their live profiles. The brand gets an email
  // pointing to My briefs (the rider's address is not in it).
  app.post('/api/sponsor-exchange/briefs/:id/apply', asyncH(async (req, res) => {
    const uid = needUser(req, res); if (!uid) return;
    if (!UUID_RE.test(req.params.id)) throw refuse(404, BRIEF_GONE);
    if (await throttled(pool, uid, 'sponsor-exchange-apply', 30, S.DAY_MS)) return res.status(429).json({ error: 'Too many applications today, try again tomorrow' });
    const b = (await pool.query('SELECT b.*, u.email AS brand_email FROM ambassador_briefs b JOIN users u ON u.id = b.user_id WHERE b.id = $1', [req.params.id])).rows[0];
    if (!b || !S.briefIsOpen(b)) throw refuse(409, 'This brief is closed for applications');
    const profileId = String(req.body?.profile_id || '');
    const p = UUID_RE.test(profileId) && (await pool.query(`${PROFILE_SQL} WHERE p.id = $1 AND p.user_id = $2`, [profileId, uid])).rows[0];
    if (!p) throw refuse(403, 'Open your rider profile to sponsors first');
    if (p.status !== 'live') throw refuse(409, p.status === 'pending' ? 'Your sponsor profile is still waiting for our check' : 'Switch your sponsor profile on first');
    const message = clean(() => S.cleanMessage(req.body?.message, { required: false }));
    const ins = await pool.query(
      `INSERT INTO ambassador_applications (brief_id, rider_sponsor_profile_id, message) VALUES ($1,$2,$3)
       ON CONFLICT (brief_id, rider_sponsor_profile_id) DO NOTHING RETURNING id`, [b.id, p.id, message]);
    if (!ins.rowCount) throw refuse(409, `${p.rider_name} already applied to this brief`);
    audit(req, 'sponsor_exchange.apply', 'ambassador_applications', ins.rows[0].id, { brief_id: b.id, profile_id: p.id });
    await mail({ to: b.brand_email, subject: `${p.rider_name} applied to "${b.title}"`, lines: [
      `${p.rider_name} applied to your brief "${b.title}" on the EQMarket Sponsor Exchange.`, message || '',
      `See their results card and message them: ${entryBase(req)}/market/briefs/${b.id}`].filter(Boolean) });
    res.status(201).json({ data: { id: ins.rows[0].id, status: 'new' } });
  }));

  // ---- Admin queue ----
  const admin = needRole('ADMIN');
  app.get('/admin/sponsor-exchange', admin, asyncH(async (req, res) => {
    const kind = req.query.kind === 'briefs' ? 'briefs' : 'profiles';
    const status = ['pending', 'live', 'rejected', 'paused', 'closed'].includes(req.query.status) ? req.query.status : 'pending';
    noStore(res);
    if (kind === 'briefs') {
      const { rows } = await pool.query(
        `${BRIEF_SQL.replace('FROM', ', u.name AS owner_name, u.email AS owner_email FROM')} JOIN users u ON u.id = b.user_id
          WHERE b.status = $1 ORDER BY b.created_at LIMIT 200`, [status]);
      return res.json({ data: rows.map((b) => ({ ...ownBrief(b), owner_name: b.owner_name, owner_email: b.owner_email })) });
    }
    const { rows } = await pool.query(
      `${PROFILE_SQL.replace('FROM', ', u.name AS owner_name, u.email AS owner_email FROM')} JOIN users u ON u.id = p.user_id
        WHERE p.status = $1 ORDER BY p.updated_at LIMIT 200`, [status]);
    res.json({ data: rows.map((p) => ({ ...S.publicProfile(p), owner_name: p.owner_name, owner_email: p.owner_email, guardian_email: p.guardian_email, reject_reason: p.reject_reason })) });
  }));

  async function decide(req, res, table, label, link) {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Not found');
    const approve = req.body?.approve === true;
    const reason = String(req.body?.reason || '').trim().slice(0, 300) || null;
    if (!approve && !reason) throw refuse(400, 'Say why, the member gets it by email');
    const { rows } = await pool.query(
      `UPDATE ${table} t SET status = $2, reject_reason = $3, reviewed_by = $4,
         reviewed_at = CASE WHEN $2 = 'live' THEN NOW() ELSE NULL END, updated_at = NOW()
        FROM users u WHERE t.id = $1 AND u.id = t.user_id RETURNING t.id, u.email`,
      [req.params.id, approve ? 'live' : 'rejected', approve ? null : reason, req.authUser.id]);
    if (!rows.length) throw refuse(404, 'Not found');
    audit(req, `sponsor_exchange.${label}.${approve ? 'approve' : 'reject'}`, table, req.params.id, { reason });
    await mail({ to: rows[0].email, subject: approve ? `Your ${label} is live on EQMarket` : `Your ${label} needs a change`, lines: [
      approve ? `Good news: your ${label} is now live on the EQMarket Sponsor Exchange.` : `Our team did not put your ${label} live yet: ${reason}`,
      approve ? link(req) : `Change it here and it comes back to us: ${link(req)}`] });
    res.json({ data: { id: req.params.id, status: approve ? 'live' : 'rejected' } });
  }

  app.post('/admin/sponsor-exchange/profiles/:id', admin, asyncH((req, res) => decide(req, res, 'rider_sponsor_profiles', 'sponsor profile', (r) => `${entryBase(r)}/market/sponsor-profile`)));
  app.post('/admin/sponsor-exchange/briefs/:id', admin, asyncH((req, res) => decide(req, res, 'ambassador_briefs', 'brief', (r) => `${entryBase(r)}/market/briefs`)));
};

module.exports.performanceCards = performanceCards;
