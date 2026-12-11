const pool = require('../db');
const { showSponsorsOf } = require('../lib/showSponsors');
const { prebookOpenSql } = require('../lib/entries');
const privacy = require('../privacy');
const { asyncH } = require('../lib/async');
const { paging, numOrNull } = require('../lib/http');
const { roundFiltersVis, visSql } = require('../lib/filters');
const { EMAIL_RE, needRole, ownOrAdmin } = require('../lib/auth');
const { hasRole } = require('../lib/roles');
const { throttled } = require('../lib/ratelimit');
const { audit } = require('../lib/audit');
const { budgetKindOf, notOwnSponsorSql, PHOTO_BUDGET_LEFT_SQL } = require('../lib/wallet');
const { MERCH_BUDGET_LEFT_SQL } = require('./merch');
// Budget left for sponsor listings: merch budgets also subtract the
// discounts live merch orders hold (migration 111).
const budgetLeftSql = (kind) => (kind === 'merch' ? MERCH_BUDGET_LEFT_SQL : PHOTO_BUDGET_LEFT_SQL);
const { resolveId } = require('../lib/resolve');
const { canonCategoryKey, masterCategoryKeys } = require('../lib/categories');
const { seriesCountFor } = require('./scoring');
const { ensureModelbFresh } = require('../lib/modelbFresh');

// Ranking boards are sent whole so the public pages can search every horse/rider.
const RANKING_MAX_ROWS = 20000;

// Profile pages: ?season=2026-2027 limits the history to that season and
// returns all of its rounds (a whole season, not the latest 50).
const SEASON_KEY_RE = /^\d{4}-\d{4}$/;
const PROFILE_HISTORY_LIMIT = 50;
const SEASON_HISTORY_LIMIT = 2000;
const seasonParam = (req) => (SEASON_KEY_RE.test(String(req.query.season || '')) ? String(req.query.season) : null);

// Seasons a horse or rider has visible rounds in, newest first.
async function profileSeasons(col, id) {
  const { rows } = await pool.query(
    `SELECT s.key, s.label, s.is_current FROM seasons s
     WHERE EXISTS (SELECT 1 FROM round_results rr
       JOIN classes c ON c.id = rr.class_id JOIN events e ON e.id = rr.event_id
       WHERE rr.${col} = $1 AND e.season = s.key AND c.is_active IS NOT FALSE)
     ORDER BY s.key DESC`, [id]);
  return rows;
}

// Active ESNZ series config (mode='esnz' version), cached 60s.
let esnzCache = { t: 0, cfg: null };
// Per-rider standing that rode several horses: list every horse by name,
// link none (a single horse link would misattribute the other rounds).
function mergeRiderHorse(standing, row) {
  const names = new Set(String(standing.horse).split(' / '));
  names.add(row.horse);
  standing.horse = [...names].join(' / ');
  standing.horse_id = null;
  standing.horse_slug = null;
}

// Equal totals in a per-rider league (FEI World Cup): more wins first, then
// more 2nd places, and so on down the scoring places.
const TIE_BREAK_PLACES = 16;
function placingsTieBreak(a = [], b = []) {
  for (let p = 1; p <= TIE_BREAK_PLACES; p++) {
    const diff = b.filter((x) => x === p).length - a.filter((x) => x === p).length;
    if (diff) return diff;
  }
  return 0;
}

async function loadEsnzSeries() {
  if (Date.now() - esnzCache.t < 60 * 1000 && esnzCache.cfg !== undefined) return esnzCache.cfg;
  let cfg = null;
  try {
    const { rows } = await pool.query(
      `SELECT params->'esnz'->'series' AS series FROM scoring_versions
       WHERE status = 'active' AND (params->>'mode') = 'esnz' ORDER BY season DESC LIMIT 1`);
    cfg = rows[0]?.series || null;
  } catch { /* no esnz version */ }
  esnzCache = { t: Date.now(), cfg };
  return cfg;
}

// Weekend categories: dedicated table first (own admin menu), scoring
// version params as fallback, v0.3 defaults last. Cached 60s.
let catsCache = { t: 0, cats: null };
async function loadWeekendCats() {
  const now = Date.now();
  if (now - catsCache.t < 60 * 1000 && catsCache.cats) return catsCache.cats;
  let cats = null;
  try {
    const { rows } = await pool.query(
      `SELECT key, title, label, name_contains, class_types, exclude_name
       FROM rider_categories WHERE is_active ORDER BY sort, key`);
    if (rows.length) {
      cats = rows.map((r) => ({
        key: r.key, title: r.title, label: r.label,
        nameContains: r.name_contains || [], classTypes: r.class_types || [],
        excludeName: r.exclude_name || [],
      }));
    }
  } catch { /* pre-migration: fall through */ }
  if (!cats) {
    const { activeRules } = require('./scoring');
    const rules = await activeRules().catch(() => null);
    cats = (rules && rules.categories) || [
      { key: 'pro', title: 'Best Pro Rider', label: 'Pro Rider', nameContains: [], classTypes: ['Grand Prix', 'Premier', 'Open'], excludeName: ['pony', 'junior', 'young rider', 'amateur', 'pro am'] },
      { key: 'young', title: 'Best Young Rider', label: 'Young Rider', nameContains: ['young rider'], classTypes: [], excludeName: [] },
      { key: 'junior', title: 'Best Junior Rider', label: 'Junior Rider', nameContains: ['junior'], classTypes: [], excludeName: [] },
      { key: 'amateur', title: 'Best Amateur', label: 'Amateur', nameContains: ['amateur', 'pro am'], classTypes: ['Amateur'], excludeName: [] },
      { key: 'pony', title: 'Best Pony Rider', label: 'Pony Rider', nameContains: ['pony'], classTypes: [], excludeName: [] },
    ];
  }
  catsCache = { t: now, cats };
  return cats;
}

module.exports = function mountPublicRoutes(app) {
  // Every route that reads Model B scores (profile history, form guide,
  // Model B rankings) rebuilds the stored scores first when data changed.
  app.use(['/horses/:id', '/riders/:id', '/formguide', '/rankings/modelb'], (req, _res, next) => {
    ensureModelbFresh(pool).then(() => next());
  });

  app.get('/health', asyncH(async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  }));

  // ---- Sponsor logos for the buy box: only logos whose sponsor funds a
  // real discount (same rule the checkout applies). A sponsor that never
  // set a discount stays invisible to buyers — no free exposure, no
  // surprise discount from a half-configured budget. Public so guests can
  // preview the option. ?event_id scopes to that event (any-event budgets
  // always qualify); without it, any qualifying budget counts.
  // ?applies_to=merch lists merchandise sponsors; default is photo.
  app.get('/api/sponsor-logos', asyncH(async (req, res) => {
    const raw = String(req.query.event_id || '');
    const eid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
    const kind = budgetKindOf(req.query.applies_to);
    const { rows } = await pool.query(
      `SELECT l.id, l.label, s.name AS sponsor_name
       FROM sponsor_logos l JOIN sponsors s ON s.id = l.sponsor_id
       WHERE l.is_active AND s.is_active AND s.kind = 'official'
         AND EXISTS (
           SELECT 1 FROM sponsor_budgets b
           WHERE b.sponsor_id = s.id AND b.status = 'active' AND (b.ends_on IS NULL OR b.ends_on >= CURRENT_DATE)
             AND b.discount_cents > 0
             AND ${budgetLeftSql(kind)} >= b.discount_cents
             AND ($1::UUID IS NULL OR b.event_id IS NULL OR b.event_id = $1)
             AND b.applies_to = $2
         )
       ORDER BY s.name, l.label LIMIT 100`,
      [eid, kind]);
    res.json({ data: rows });
  }));

  // ---- Sponsor logo file (public): active logos of active sponsors only.
  // No budget internals. Signed URL, short-lived.
  app.get('/api/sponsor-logos/:id/file', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT l.r2_key FROM sponsor_logos l JOIN sponsors s ON s.id = l.sponsor_id
       WHERE l.id = $1 AND l.is_active AND s.is_active`, [String(req.params.id)]);
    if (!rows.length || !rows[0].r2_key) return res.status(404).json({ error: 'logo not found' });
    const mediaStore = require('../lib/mediaStore');
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(303, await mediaStore.signedDownloadUrl(rows[0].r2_key, 300));
  }));

  // ---- Sponsor discounts for the buy box (Option 2): active budgets with
  // a real discount and remaining funds, scoped to the event (?event_id)
  // or any-event budgets. No spent internals beyond what remains.
  app.get('/api/sponsor-discounts', asyncH(async (req, res) => {
    const raw = String(req.query.event_id || '');
    const eid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
    const kind = budgetKindOf(req.query.applies_to);
    const { rows } = await pool.query(
      `SELECT b.id, b.discount_cents,
        s.name AS sponsor_name, e.name AS event_name
       FROM sponsor_budgets b JOIN sponsors s ON s.id = b.sponsor_id
       LEFT JOIN events e ON e.id = b.event_id
       WHERE b.status = 'active' AND (b.ends_on IS NULL OR b.ends_on >= CURRENT_DATE)
         AND s.is_active AND b.discount_cents > 0
         AND ${budgetLeftSql(kind)} >= b.discount_cents
         AND ($1::UUID IS NULL OR b.event_id IS NULL OR b.event_id = $1)
         AND b.applies_to = $2
         AND ${notOwnSponsorSql('$3')}
       ORDER BY b.discount_cents DESC LIMIT 20`,
      [eid, kind, req.authUser?.id || null]);
    // Varies per viewer now (a sponsor sees no discount on its own logo).
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  // ---- Rankings (PRD §7.5) ----
  app.get('/rankings/horses', asyncH(async (req, res) => {
    const { limit, minStarts } = paging(req, 20, RANKING_MAX_ROWS);
    // EQIndex Rating mode (Briefing §13): ?metric=eqindex — 0–2000 centred 1000.
    // Min 5 rounds per methodology; adapted to 3 while circuit data is thin
    // (max 4 starts/horse in current data — revisit to 5 as volume grows).
    // metric=ei accepted as legacy alias.
    if (req.query.metric === 'eqindex' || req.query.metric === 'ei') {
      const minS = req.query.min_starts ? minStarts : 3;
      // Height band re-rates within the band (031); career proven/DI stay global.
      const hMin = numOrNull(req.query.height_min), hMax = numOrNull(req.query.height_max);
      if (hMin !== null || hMax !== null) {
        const { rows } = await pool.query(
          `SELECT * FROM horse_eqindex_band($1,$2) WHERE starts >= $3
           ORDER BY rating DESC, wins DESC, starts DESC LIMIT $4`,
          [hMin, hMax, minS, limit]
        );
        return res.json({ data: rows, metric: 'eqindex', band: { height_min: hMin, height_max: hMax } });
      }
      const { rows } = await pool.query(
        `SELECT e.horse_id, e.horse, e.horse_slug, e.starts, e.eff_starts,
           e.raw_avg, e.shrunk_avg, e.rating, e.provisional, e.age_adj,
           e.clears, e.clear_pct, e.avg_faults, e.faults_stddev,
           e.wins, e.best_place, e.last_start
         FROM horse_eqindex_rating e
         WHERE e.starts >= $1
         ORDER BY e.rating DESC, e.wins DESC, e.starts DESC LIMIT $2`,
        [minS, limit]
      );
      return res.json({ data: rows, metric: 'eqindex' });
    }
    // Briefing §5 points mode: ?metric=points&window=all|12m|3m (views, pre-aggregated).
    if (req.query.metric === 'points') {
      const col = req.query.window === '12m' ? 'points_12m' : req.query.window === '3m' ? 'points_3m' : 'total_points';
      const { rows } = await pool.query(
        `SELECT p.horse_id, p.horse, p.horse_slug, p.total_starts AS starts, s.clears, s.clear_pct,
           s.avg_faults, s.faults_stddev, p.wins, p.podiums, p.win_rate,
           p.total_points, p.points_12m, p.points_3m, p.last_start, h.year_of_birth
         FROM horse_point_stats p LEFT JOIN horse_stats s ON s.horse_id = p.horse_id
         LEFT JOIN horses h ON h.id = p.horse_id
         WHERE p.total_starts >= $1
         ORDER BY p.${col} DESC, p.wins DESC, p.total_starts DESC LIMIT $2`,
        [minStarts, limit]
      );
      return res.json({ data: rows, metric: 'points', window: req.query.window || 'all' });
    }
    const f = await roundFiltersVis(req.query);
    const { rows } = await pool.query(
      `SELECT h.id AS horse_id, h.name AS horse, h.slug AS horse_slug, h.year_of_birth, COUNT(*) AS starts,
         SUM(rr.clear_round::INT) AS clears,
         ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
         ROUND(AVG(rr.total_faults), 2) AS avg_faults,
         ROUND(STDDEV_POP(rr.total_faults), 2) AS faults_stddev,
         COUNT(*) FILTER (WHERE rr.finish_place = 1) AS wins,
         MIN(rr.finish_place) AS best_place, MAX(c.class_date) AS last_start
       FROM horses h
       JOIN round_results rr ON rr.horse_id = h.id
       JOIN classes c ON c.id = rr.class_id
       JOIN events e ON e.id = rr.event_id
       ${f.clause}
       GROUP BY h.id, h.name, h.slug HAVING COUNT(*) >= ${minStarts}
       ORDER BY clear_pct DESC, avg_faults ASC, starts DESC LIMIT $${f.params.length + 1}`,
      [...f.params, limit]
    );
    res.json({ data: rows });
  }));

  app.get('/rankings/riders', asyncH(async (req, res) => {
    const { limit, minStarts } = paging(req, 20, RANKING_MAX_ROWS);
    // Series filter accepts master keys; legacy labels resolve too (old URLs).
    const cat = canonCategoryKey(req.query.series, await masterCategoryKeys(pool)) || '';
    if (req.query.metric === 'eqindex' || req.query.metric === 'ei') {
      const minS = req.query.min_starts ? minStarts : 3;
      const hMin = numOrNull(req.query.height_min), hMax = numOrNull(req.query.height_max);
      if (hMin !== null || hMax !== null) {
        const conds = ['starts >= $3'], params = [hMin, hMax, minS];
        if (cat) { params.push(cat); conds.push(`series_category = $${params.length}`); }
        params.push(limit);
        const { rows } = await pool.query(
          `SELECT * FROM rider_eqindex_band($1,$2) WHERE ${conds.join(' AND ')}
           ORDER BY rating DESC, wins DESC, starts DESC LIMIT $${params.length}`,
          params
        );
        return res.json({ data: rows, metric: 'eqindex', band: { height_min: hMin, height_max: hMax } });
      }
      const catFilter = cat ? ` AND e.series_category = $3` : '';
      const { rows } = await pool.query(
        `SELECT e.rider_id, e.rider, e.rider_slug, e.series_category, e.starts,
           e.eff_starts, e.raw_avg, e.shrunk_avg, e.rating, e.provisional,
           e.clears, e.clear_pct, e.avg_faults, e.wins, e.horses_ridden, e.last_start
         FROM rider_eqindex_rating e
         WHERE e.starts >= $1${catFilter}
         ORDER BY e.rating DESC, e.wins DESC, e.starts DESC LIMIT $2`,
        cat ? [minS, limit, cat] : [minS, limit]
      );
      return res.json({ data: rows, metric: 'eqindex' });
    }
    if (req.query.metric === 'points') {
      const col = req.query.window === '12m' ? 'points_12m' : req.query.window === '3m' ? 'points_3m' : 'total_points';
      const catFilter = cat ? ` AND p.series_category = $3` : '';
      const { rows } = await pool.query(
        `SELECT p.rider_id, p.rider, p.rider_slug, p.series_category, p.total_starts AS starts, s.clears, s.clear_pct,
           s.avg_faults, s.wins, s.horses_ridden, p.podiums, p.win_rate,
           p.total_points, p.points_12m, p.points_3m, p.last_start
         FROM rider_point_stats p LEFT JOIN rider_stats s ON s.rider_id = p.rider_id
         WHERE p.total_starts >= $1${catFilter}
         ORDER BY p.${col} DESC, p.wins DESC, p.total_starts DESC LIMIT $2`,
        cat ? [minStarts, limit, cat] : [minStarts, limit]
      );
      return res.json({ data: rows, metric: 'points', window: req.query.window || 'all' });
    }
    const f = await roundFiltersVis(req.query);
    const catClause = cat ? ` AND r.series_category = $${f.params.length + 1}` : '';
    const catParams = cat ? [...f.params, cat] : f.params;
    const { rows } = await pool.query(
      `SELECT r.id AS rider_id, r.name AS rider, r.slug AS rider_slug, r.series_category, COUNT(*) AS starts,
         SUM(rr.clear_round::INT) AS clears,
         ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
         ROUND(AVG(rr.total_faults), 2) AS avg_faults,
         COUNT(*) FILTER (WHERE rr.finish_place = 1) AS wins,
         COUNT(DISTINCT rr.horse_id) AS horses_ridden, MAX(c.class_date) AS last_start
       FROM riders r
       JOIN round_results rr ON rr.rider_id = r.id
       JOIN classes c ON c.id = rr.class_id
       JOIN events e ON e.id = rr.event_id
       ${f.clause}${f.clause ? ' AND' : 'WHERE'} 1=1${catClause}
       GROUP BY r.id, r.name, r.slug, r.series_category HAVING COUNT(*) >= ${minStarts}
       ORDER BY clear_pct DESC, avg_faults ASC, starts DESC LIMIT $${catParams.length + 1}`,
      [...catParams, limit]
    );
    res.json({ data: rows });
  }));

  // ---- Breeders: directory + profile (breeder is a free-text column on
  // horses; spelling variants are canonicalised into breeder_aliases).
  // Stats count visible rounds only (class_id_visible, migration 032).
  app.get('/breeders', asyncH(async (req, res) => {
    const { limit } = paging(req, 100, 500);
    const conds = [`h.breeder IS NOT NULL AND h.breeder <> ''`], params = [];
    if (req.query.q && String(req.query.q).trim()) {
      params.push(`%${String(req.query.q).trim()}%`);
      conds.push(`h.breeder ILIKE $${params.length}`);
    }
    params.push(limit);
    const { rows } = await pool.query(
      `SELECT h.breeder AS breeder,
          COUNT(DISTINCT h.id)::INT AS horses,
          COUNT(rr.id)::INT AS starts,
          COALESCE(SUM(rr.clear_round::INT), 0)::INT AS clears,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          ROUND(AVG(rr.total_faults), 2) AS avg_faults,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins,
          COALESCE(SUM(rr.points), 0)::INT AS total_points
        FROM horses h
        LEFT JOIN round_results rr
          ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
        WHERE ${conds.join(' AND ')}
        GROUP BY h.breeder
        ORDER BY horses DESC, starts DESC LIMIT $${params.length}`,
      params
    );
    res.json({ data: rows });
  }));

  app.get('/breeders/:name', asyncH(async (req, res) => {
    const name = decodeURIComponent(req.params.name);
    const agg = await pool.query(
      `SELECT h.breeder AS breeder,
          COUNT(DISTINCT h.id)::INT AS horses,
          COUNT(rr.id)::INT AS starts,
          COALESCE(SUM(rr.clear_round::INT), 0)::INT AS clears,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          ROUND(AVG(rr.total_faults), 2) AS avg_faults,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins,
          COALESCE(SUM(rr.points), 0)::INT AS total_points
        FROM horses h
        LEFT JOIN round_results rr
          ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
        WHERE h.breeder = $1
        GROUP BY h.breeder`,
      [name]
    );
    if (!agg.rows.length) return res.status(404).json({ error: 'breeder not found' });
    const horses = await pool.query(
      `SELECT h.id AS horse_id, h.name AS horse, h.slug AS horse_slug,
          h.sire, h.dam, h.year_of_birth,
          COUNT(rr.id)::INT AS starts,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins,
          COALESCE(SUM(rr.points), 0)::INT AS total_points
        FROM horses h
        LEFT JOIN round_results rr
          ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
        WHERE h.breeder = $1
        GROUP BY h.id, h.name, h.slug, h.sire, h.dam, h.year_of_birth
        ORDER BY total_points DESC, starts DESC`,
      [name]
    );
    const sires = await pool.query(
      `SELECT h.sire AS sire,
          COUNT(DISTINCT h.id)::INT AS horses,
          COUNT(rr.id)::INT AS starts,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins,
          COALESCE(SUM(rr.points), 0)::INT AS total_points,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct
        FROM horses h
        LEFT JOIN round_results rr
          ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
        WHERE h.breeder = $1 AND h.sire IS NOT NULL AND h.sire <> ''
        GROUP BY h.sire
        ORDER BY total_points DESC, starts DESC`,
      [name]
    );
    const heights = await pool.query(
      `SELECT COALESCE(rr.height_cm, c.height_cm)::INT AS height_cm,
          COUNT(*)::INT AS starts,
          SUM(rr.clear_round::INT)::INT AS clears,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins,
          COALESCE(SUM(rr.points), 0)::INT AS total_points
        FROM round_results rr
        JOIN horses h ON h.id = rr.horse_id
        JOIN classes c ON c.id = rr.class_id
        WHERE h.breeder = $1 AND class_id_visible(rr.class_id)
          AND COALESCE(rr.height_cm, c.height_cm) IS NOT NULL
        GROUP BY 1
        ORDER BY 1`,
      [name]
    );
    res.json({ data: agg.rows[0], horses: horses.rows, sires: sires.rows, heights: heights.rows });
  }));

  // ---- Stallions: directory + profile (sire is a free-text column on
  // horses). Stats count visible rounds only (class_id_visible, migration 032).
  // Charles offspring-rankings spec: total + average (internal v0.3 per-round
  // scoring — ESNZ series points would leave most sires at zero), clear rate
  // overall + by height, % offspring reaching 1.30m+, best result.
  // Points for one round (rr): clear 10, clear second phase/jump-off +5,
  // 1st-5th +5..+1, max 20. NULL when the horse has no round (LEFT JOIN).
  const STALLION_ROUND_PTS = `CASE WHEN rr.id IS NULL THEN NULL ELSE LEAST(
             (CASE WHEN rr.status = 'finished' AND rr.clear_round THEN 10 ELSE 0 END) +
             (CASE WHEN rr.status = 'finished' AND rr.clear_round
               AND (COALESCE(rr.jumpoff_faults, -1) = 0 OR COALESCE(rr.round2_faults, -1) = 0) THEN 5 ELSE 0 END) +
             (CASE WHEN rr.status = 'finished' AND rr.finish_place BETWEEN 1 AND 5
               THEN (ARRAY[5,4,3,2,1])[rr.finish_place] ELSE 0 END), 20) END`;

  app.get('/stallions', asyncH(async (req, res) => {
    const { limit } = paging(req, 100, 500);
    const minOff = Math.max(1, parseInt(req.query.min_offspring, 10) || 2);
    const sort = req.query.sort === 'avg' ? 'avg' : 'total';
    const conds = [`h.sire IS NOT NULL AND h.sire <> ''`], params = [];
    if (req.query.q && String(req.query.q).trim()) {
      params.push(`%${String(req.query.q).trim()}%`);
      conds.push(`h.sire ILIKE $${params.length}`);
    }
    params.push(minOff, limit);
    const n = params.length;
    const { rows } = await pool.query(
      `WITH per_round AS (
         SELECT h.sire, h.id AS horse_id, h.name AS horse,
           ${STALLION_ROUND_PTS} AS pts,
           (rr.clear_round)::INT AS is_clear,
           rr.finish_place AS place,
           COALESCE(rr.height_cm, c.height_cm)::INT AS h
         FROM horses h
         LEFT JOIN round_results rr
           ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
         LEFT JOIN classes c ON c.id = rr.class_id
         WHERE ${conds.join(' AND ')}
       ),
       per_horse AS (
         SELECT sire, horse_id, horse,
           COUNT(*) FILTER (WHERE pts IS NOT NULL)::INT AS rounds,
           SUM(pts)::INT AS pts,
           COUNT(*) FILTER (WHERE is_clear = 1)::INT AS clears,
           MIN(place) FILTER (WHERE place IS NOT NULL)::INT AS best_place,
           MAX(h)::INT AS max_h,
           COUNT(*) FILTER (WHERE h IS NOT NULL AND h < 120)::INT AS r_u120,
           COUNT(*) FILTER (WHERE is_clear = 1 AND h IS NOT NULL AND h < 120)::INT AS c_u120,
           COUNT(*) FILTER (WHERE h >= 120 AND h < 130)::INT AS r_120,
           COUNT(*) FILTER (WHERE is_clear = 1 AND h >= 120 AND h < 130)::INT AS c_120,
           COUNT(*) FILTER (WHERE h >= 130)::INT AS r_a130,
           COUNT(*) FILTER (WHERE is_clear = 1 AND h >= 130)::INT AS c_a130
         FROM per_round
         GROUP BY sire, horse_id, horse
       )
       SELECT sire AS stallion,
          COUNT(*)::INT AS offspring,
          SUM(rounds)::INT AS starts,
          SUM(clears)::INT AS clears,
          ROUND(100.0 * SUM(clears) / NULLIF(SUM(rounds), 0), 1) AS clear_pct,
          SUM(pts)::INT AS total_points,
          ROUND(SUM(pts)::NUMERIC / NULLIF(COUNT(*), 0), 1) AS avg_per_offspring,
          ROUND(100.0 * SUM(c_u120) / NULLIF(SUM(r_u120), 0), 1) AS clear_u120,
          ROUND(100.0 * SUM(c_120) / NULLIF(SUM(r_120), 0), 1) AS clear_120,
          ROUND(100.0 * SUM(c_a130) / NULLIF(SUM(r_a130), 0), 1) AS clear_a130,
          ROUND(100.0 * COUNT(*) FILTER (WHERE max_h >= 130) / NULLIF(COUNT(*), 0), 1) AS pct_reaching_130,
          MIN(best_place) AS best_place,
          (ARRAY_AGG(horse ORDER BY pts DESC NULLS LAST, best_place ASC NULLS LAST))[1] AS best_horse,
          (ARRAY_AGG(horse_id ORDER BY pts DESC NULLS LAST, best_place ASC NULLS LAST))[1] AS best_horse_id
        FROM (SELECT * FROM per_horse WHERE rounds > 0) ph
        GROUP BY sire HAVING COUNT(*) >= $${n - 1}
        ORDER BY ${sort === 'avg' ? 'avg_per_offspring DESC, total_points' : 'total_points DESC, avg_per_offspring'} DESC LIMIT $${n}`,
      params
    );
    res.json({ data: rows, sort, min_offspring: minOff });
  }));

  // Stallion profile. Points use the same per-round scoring as the
  // directory above, so the two pages always agree.
  app.get('/stallions/:name', asyncH(async (req, res) => {
    const name = decodeURIComponent(req.params.name);
    const { rows: horses } = await pool.query(
      `WITH per_round AS (
         SELECT h.id AS horse_id, h.name AS horse, h.slug AS horse_slug, h.dam, h.breeder, h.year_of_birth,
           ${STALLION_ROUND_PTS} AS pts, rr.id AS round_id, rr.clear_round, rr.finish_place, rr.total_faults,
           COALESCE(rr.height_cm, c.height_cm)::INT AS height_cm
         FROM horses h
         LEFT JOIN round_results rr ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
         LEFT JOIN classes c ON c.id = rr.class_id
         WHERE h.sire = $1
       )
       SELECT horse_id, horse, horse_slug, dam, breeder, year_of_birth,
          COUNT(round_id)::INT AS starts,
          COUNT(*) FILTER (WHERE clear_round)::INT AS clears,
          ROUND(100.0 * COUNT(*) FILTER (WHERE clear_round) / NULLIF(COUNT(round_id), 0), 1) AS clear_pct,
          COUNT(*) FILTER (WHERE finish_place = 1)::INT AS wins,
          MAX(height_cm)::INT AS max_height_cm,
          COALESCE(SUM(pts), 0)::INT AS total_points
        FROM per_round
        GROUP BY horse_id, horse, horse_slug, dam, breeder, year_of_birth
        ORDER BY total_points DESC, starts DESC, lower(horse)`,
      [name]
    );
    if (!horses.length) return res.status(404).json({ error: 'stallion not found' });
    const { rows: [agg] } = await pool.query(
      `SELECT COUNT(rr.id)::INT AS starts,
          COALESCE(SUM(rr.clear_round::INT), 0)::INT AS clears,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          ROUND(AVG(rr.total_faults), 2) AS avg_faults,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins
        FROM horses h
        JOIN round_results rr ON rr.horse_id = h.id AND class_id_visible(rr.class_id)
        WHERE h.sire = $1`,
      [name]
    );
    const competing = horses.filter((h) => h.starts > 0);
    const totalPoints = horses.reduce((t, h) => t + h.total_points, 0);
    const data = {
      stallion: name,
      offspring: horses.length,
      competing: competing.length,
      ...agg,
      total_points: totalPoints,
      avg_per_offspring: competing.length ? Math.round((10 * totalPoints) / competing.length) / 10 : null,
      pct_reaching_130: competing.length
        ? Math.round((1000 * competing.filter((h) => h.max_height_cm >= 130).length) / competing.length) / 10 : null,
    };
    const heights = await pool.query(
      `SELECT COALESCE(rr.height_cm, c.height_cm)::INT AS height_cm,
          COUNT(*)::INT AS starts,
          SUM(rr.clear_round::INT)::INT AS clears,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins
        FROM round_results rr
        JOIN horses h ON h.id = rr.horse_id
        JOIN classes c ON c.id = rr.class_id
        WHERE h.sire = $1 AND class_id_visible(rr.class_id)
          AND COALESCE(rr.height_cm, c.height_cm) IS NOT NULL
        GROUP BY 1
        ORDER BY 1`,
      [name]
    );
    res.json({ data, horses, heights: heights.rows });
  }));

  // ---- Events (PRD §7.3, §7.7) ----
  app.get('/events', asyncH(async (req, res) => {
    const { limit } = paging(req);
    const conds = [], params = [];
    const push = (sql, v) => { params.push(v); conds.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.season) push('e.season = ?', req.query.season);
    if (req.query.region) push('e.region = ?', req.query.region);
    if (req.query.arena) push('e.arena_type = ?', req.query.arena);
    // Empty placeholder events (no classes/rounds, e.g. calendar shells)
    // are hidden by default so only events with real results show.
    // Pass ?include_empty=1 to list everything (admin data-entry).
    // ?has_data=1 is accepted as an explicit alias of the default.
    const wantUpcoming = req.query.upcoming === '1' || req.query.upcoming === 'true';
    const wantFinished = req.query.finished === '1' || req.query.finished === 'true';
    // ?prebook=1 → the pre-book listing: events an admin set to Show (TRUE),
    // plus Auto (NULL) events that take online entries; Hide (FALSE) stays
    // hidden (see prebookOpenSql). Implies include_empty
    // (listed events may have no results yet).
    const wantPrebook = req.query.prebook === '1' || req.query.prebook === 'true';
    if (wantPrebook) {
      conds.push(prebookOpenSql('e'));
    } else if (wantUpcoming) {
      // Fixtures not yet started. They have no results by definition,
      // so this implies include_empty.
      conds.push('e.date_start > CURRENT_DATE');
    } else {
      if (req.query.include_empty !== '1' && req.query.include_empty !== 'true') {
        conds.push('(EXISTS (SELECT 1 FROM classes c WHERE c.event_id = e.id) OR EXISTS (SELECT 1 FROM round_results rr WHERE rr.event_id = e.id))');
      }
      // ?finished=1 → only events that have ended (date_end, else date_start).
      if (wantFinished) conds.push('COALESCE(e.date_end, e.date_start) <= CURRENT_DATE');
    }
    // Inactive shows are hidden by default (backend on/off switch); admin
    // callers pass ?include_inactive=1.
    if (!req.query.include_inactive) conds.push('e.is_active IS NOT FALSE');
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    // Upcoming fixtures (and the pre-book listing) read soonest-first;
    // everything else newest-first.
    const orderDir = (wantUpcoming || wantPrebook) ? 'ASC' : 'DESC';
    const { rows } = await pool.query(
      `SELECT e.*,
         (SELECT COUNT(*)::INT FROM classes c WHERE c.event_id = e.id) AS class_count,
         (SELECT COUNT(*)::INT FROM round_results rr WHERE rr.event_id = e.id) AS round_count,
         (SELECT COUNT(*)::INT FROM (SELECT DISTINCT rr.horse_id, rr.rider_id FROM round_results rr WHERE rr.event_id = e.id) t) AS combo_count
       FROM events e ${where} ORDER BY e.date_start ${orderDir} LIMIT $${params.length + 1}`,
      [...params, limit]
    );
    res.json({ data: rows });
  }));

  // ---- Year-on-year: same venue+name family across seasons ----
  app.get('/events/compare', asyncH(async (req, res) => {
    const name = String(req.query.name || '').trim();
    if (!name) return res.status(400).json({ error: 'need ?name=' });
    const base = name.toLowerCase().replace(/20\d\d.*/g, '').trim();
    const { rows } = await pool.query(
      `SELECT e.*, (SELECT COUNT(*)::INT FROM classes c WHERE c.event_id = e.id) AS class_count,
         (SELECT COUNT(*)::INT FROM round_results rr WHERE rr.event_id = e.id) AS round_count,
         (SELECT ROUND(AVG(rr.total_faults), 2) FROM round_results rr WHERE rr.event_id = e.id) AS avg_faults
       FROM events e WHERE lower(regexp_replace(e.name, '20\\d\\d.*', '')) = $1
       ORDER BY e.date_start`, [base]);
    res.json({ data: rows });
  }));

  // ---- Age cohort: horses born within ±2 years, ranked by points ----
  app.get('/horses/:id/cohort', asyncH(async (req, res) => {
    const me = await pool.query('SELECT year_of_birth FROM horses WHERE id = $1', [req.params.id]);
    if (!me.rows.length) return res.status(404).json({ error: 'horse not found' });
    const yob = me.rows[0].year_of_birth;
    if (!yob) return res.json({ data: { yob: null, peers: [] } });
    const { rows } = await pool.query(
      `SELECT h.id AS horse_id, h.name AS horse, h.year_of_birth,
         COALESCE(p.total_points, 0) AS total_points,
         COALESCE(p.wins, 0) AS wins, COALESCE(p.total_starts, 0) AS starts
       FROM horses h LEFT JOIN horse_point_stats p ON p.horse_id = h.id
       WHERE h.year_of_birth BETWEEN $1 AND $2
       ORDER BY total_points DESC LIMIT 20`,
      [yob - 2, yob + 2]);
    res.json({ data: { yob, peers: rows } });
  }));

  app.get('/events/:id', asyncH(async (req, res) => {
    req.params.id = await resolveId('events', req.params.id, res);
    if (!req.params.id) return;
    const { rows } = await pool.query('SELECT * FROM events WHERE id = $1', [req.params.id]);
    if (!rows.length || rows[0].is_active === false) return res.status(404).json({ error: 'event not found' });
    const classes = await pool.query(
      'SELECT * FROM class_stats WHERE class_id IN (SELECT id FROM classes WHERE event_id = $1)',
      [req.params.id]
    );
    res.json({ data: rows[0], classes: classes.rows });
  }));

  // ---- Profiles ----
  app.get('/horses/:id', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const horse = await pool.query(
      `SELECT h.*, u.name AS owner_name FROM horses h
       LEFT JOIN users u ON u.id = h.owner_id WHERE h.id = $1`, [req.params.id]);
    if (!horse.rows.length) return res.status(404).json({ error: 'horse not found' });
    const stats = await pool.query('SELECT * FROM horse_stats WHERE horse_id = $1', [req.params.id]);
    const season = seasonParam(req);
    // A class an admin hid (classes.is_active FALSE) is taken out of the
    // history too; category-wide exclusions only leave the stats.
    const history = await pool.query(
      `SELECT rr.*, COALESCE(rr.height_cm, c.height_cm)::INT AS height_cm, c.name AS class_name, e.name AS event_name, COALESCE(c.class_date, e.date_start) AS class_date, c.is_world_cup, c.format AS class_format, c.series_key, e.season, e.tier AS event_tier, r.name AS rider, r.slug AS rider_slug,
          m.modelb AS modelb_score
       FROM round_results rr
       JOIN classes c ON c.id = rr.class_id
       JOIN events e ON e.id = rr.event_id
       JOIN riders r ON r.id = rr.rider_id
       LEFT JOIN modelb_round m ON m.id = rr.id
       WHERE rr.horse_id = $1 AND c.is_active IS NOT FALSE
         AND ($2::TEXT IS NULL OR e.season = $2)
       ORDER BY COALESCE(c.class_date, e.date_start) DESC NULLS LAST LIMIT $3`,
      [req.params.id, season, season ? SEASON_HISTORY_LIMIT : PROFILE_HISTORY_LIMIT]
    );
    const partners = await pool.query(
      'SELECT * FROM partnership_stats WHERE horse_id = $1 ORDER BY rounds_together DESC',
      [req.params.id]
    );
    // Privacy opt-out: mask the profile row itself (history/partnership rows
    // are masked by the generic response wrapper). Admins see real names.
    const sets = req.authUser?.role === 'ADMIN' ? null : await privacy.privacySets(pool);
    res.json({ data: privacy.maskHorseRow(horse.rows[0], sets), stats: stats.rows[0] || null, history: history.rows, partnerships: partners.rows,
      season, seasons: await profileSeasons('horse_id', req.params.id) });
  }));

  // ---- EQIndex rating breakdown (transparency: every component per round) ----
  const EQINDEX_BREAKDOWN_SQL = `
    SELECT c.class_date, e.name AS event_name, c.name AS class_name,
      rr.finish_place, rr.clear_round, rr.jump_faults, rr.time_faults,
      r.base, ROUND(r.base,2) AS base_pts,
      ROUND(r.height_mult,2) AS height_mult,
      ROUND(r.di_mult,3) AS di_mult,
      ROUND(r.field_mult,3) AS field_mult,
      ROUND(r.size_mod,2) AS size_mod,
      ROUND(hp.handicap,3) AS handicap,
      ROUND(r.recency_w,3) AS recency_w,
      ROUND(r.base * r.height_mult * r.di_mult * r.field_mult * r.size_mod
        * hp.handicap * r.recency_w, 2) AS weighted
    FROM eqindex_round r
    JOIN round_results rr ON rr.id = r.id
    JOIN classes c ON c.id = rr.class_id
    JOIN LATERAL (
      SELECT eqindex_handicap(
        (SELECT MAX(x.h) FROM eqindex_round x WHERE x.%IDCOL% = rr.%IDCOL%),
        r.h) AS handicap
    ) hp ON true
    JOIN events e ON e.id = rr.event_id
    WHERE rr.%IDCOL% = $1
    ORDER BY c.class_date DESC NULLS LAST, c.name LIMIT 50`;

  app.get('/horses/:id/rating', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const agg = await pool.query('SELECT * FROM horse_eqindex_rating WHERE horse_id = $1', [req.params.id]);
    if (!agg.rows.length) return res.status(404).json({ error: 'no rounds for this horse' });
    const sql = EQINDEX_BREAKDOWN_SQL.replace(/%IDCOL%/g, 'horse_id');
    const rounds = await pool.query(sql, [req.params.id]);
    res.json({ data: agg.rows[0], rounds: rounds.rows });
  }));

  app.get('/riders/:id/rating', asyncH(async (req, res) => {
    req.params.id = await resolveId('riders', req.params.id, res);
    if (!req.params.id) return;
    const agg = await pool.query('SELECT * FROM rider_eqindex_rating WHERE rider_id = $1', [req.params.id]);
    if (!agg.rows.length) return res.status(404).json({ error: 'no rounds for this rider' });
    const sql = EQINDEX_BREAKDOWN_SQL.replace(/%IDCOL%/g, 'rider_id');
    const rounds = await pool.query(sql, [req.params.id]);
    res.json({ data: agg.rows[0], rounds: rounds.rows });
  }));

  app.get('/riders/:id', asyncH(async (req, res) => {
    req.params.id = await resolveId('riders', req.params.id, res);
    if (!req.params.id) return;
    const rider = await pool.query('SELECT * FROM riders WHERE id = $1', [req.params.id]);
    if (!rider.rows.length) return res.status(404).json({ error: 'rider not found' });
    const stats = await pool.query('SELECT * FROM rider_stats WHERE rider_id = $1', [req.params.id]);
    const season = seasonParam(req);
    const history = await pool.query(
      `SELECT rr.*, COALESCE(rr.height_cm, c.height_cm)::INT AS height_cm, c.name AS class_name, e.name AS event_name, COALESCE(c.class_date, e.date_start) AS class_date, c.is_world_cup, c.format AS class_format, c.series_key, e.season, e.tier AS event_tier, h.name AS horse, h.slug AS horse_slug,
          m.modelb AS modelb_score
       FROM round_results rr
       JOIN classes c ON c.id = rr.class_id
       JOIN events e ON e.id = rr.event_id
       JOIN horses h ON h.id = rr.horse_id
       LEFT JOIN modelb_round m ON m.id = rr.id
       WHERE rr.rider_id = $1 AND c.is_active IS NOT FALSE
         AND ($2::TEXT IS NULL OR e.season = $2)
       ORDER BY COALESCE(c.class_date, e.date_start) DESC NULLS LAST LIMIT $3`,
      [req.params.id, season, season ? SEASON_HISTORY_LIMIT : PROFILE_HISTORY_LIMIT]
    );
    const partners = await pool.query(
      'SELECT * FROM partnership_stats WHERE rider_id = $1 ORDER BY rounds_together DESC',
      [req.params.id]
    );
    // Privacy opt-out: mask the profile row itself (history/partnership rows
    // are masked by the generic response wrapper). Admins see real names.
    const sets = req.authUser?.role === 'ADMIN' ? null : await privacy.privacySets(pool);
    res.json({ data: privacy.maskRiderRow(rider.rows[0], sets), stats: stats.rows[0] || null, history: history.rows, partnerships: partners.rows,
      season, seasons: await profileSeasons('rider_id', req.params.id) });
  }));

  // ---- Public identity search (gallery filters) ----
  // Backend path keeps the /api prefix (same convention as /api/license-tiers
  // in media.js); browsers call it as /api/api/... through the proxy.
  // Anonymous + photo-hidden subjects are excluded: their names must not be
  // discoverable publicly.
  app.get('/api/riders/search', asyncH(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ data: [] });
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const { rows } = await pool.query(
      `SELECT id, name, slug FROM riders
        WHERE name ILIKE $1 AND COALESCE(visibility, 'public') <> 'anonymous'
          AND COALESCE(photo_hidden, FALSE) = FALSE
        ORDER BY name LIMIT $2`,
      [`%${q}%`, limit]
    );
    res.json({ data: rows });
  }));

  app.get('/api/horses/search', asyncH(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ data: [] });
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const { rows } = await pool.query(
      `SELECT id, name, slug FROM horses
        WHERE name ILIKE $1 AND COALESCE(visibility, 'public') <> 'anonymous'
          AND COALESCE(photo_hidden, FALSE) = FALSE
        ORDER BY name LIMIT $2`,
      [`%${q}%`, limit]
    );
    res.json({ data: rows });
  }));

  app.get('/api/events/search', asyncH(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ data: [] });
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const { rows } = await pool.query(
      `SELECT id, name, slug, venue, date_start FROM events
        WHERE (name ILIKE $1 OR COALESCE(venue, '') ILIKE $1)
          AND is_active IS NOT FALSE
        ORDER BY date_start DESC LIMIT $2`,
      [`%${q}%`, limit]
    );
    res.json({ data: rows });
  }));

  // ---- Stable-lite: training & health per horse ----
  app.get('/horses/:id/training', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const { rows } = await pool.query(
      `SELECT t.*, r.name AS rider FROM training_records t
       LEFT JOIN riders r ON r.id = t.rider_id
       WHERE t.horse_id = $1 ORDER BY t.date DESC LIMIT 50`, [req.params.id]);
    res.json({ data: rows });
  }));

  // Horse records are written by the people who manage horses — any
  // logged-in account could otherwise vandalize any horse (BOLA).
  const HORSE_WRITER_ROLES = ['ADMIN', 'COACH', 'OWNER'];
  const horseWriter = (req, res) => {
    if (!req.authUser) { res.status(401).json({ error: 'login required' }); return false; }
    if (!HORSE_WRITER_ROLES.some((r) => hasRole(req.authUser, r))) {
      res.status(403).json({ error: 'coach, owner or admin role required' }); return false;
    }
    return true;
  };

  app.post('/horses/:id/training', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    if (!horseWriter(req, res)) return;
    const { rider_id, date, type, intensity, notes } = req.body || {};
    if (!date || !type) return res.status(400).json({ error: 'need {date, type}' });
    if (intensity && !['Low', 'Medium', 'High'].includes(intensity)) {
      return res.status(400).json({ error: 'intensity must be Low|Medium|High' });
    }
    const horse = await pool.query('SELECT 1 FROM horses WHERE id = $1', [req.params.id]);
    if (!horse.rows.length) return res.status(404).json({ error: 'horse not found' });
    const { rows } = await pool.query(
      `INSERT INTO training_records (horse_id, rider_id, date, type, intensity, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.params.id, rider_id || null, date, type, intensity || null, notes || null, req.authUser.id]
    );
    audit(req, 'training.create', 'horse', req.params.id, { id: rows[0].id, type, date });
    res.status(201).json({ data: rows[0] });
  }));

  // Delete own entries; legacy rows (created_by NULL) and others' rows: admin only.

  app.delete('/training/:id', asyncH(async (req, res) => {
    if (!(await ownOrAdmin(req, res, 'training_records', 'training entry'))) return;
    await pool.query('DELETE FROM training_records WHERE id = $1', [req.params.id]);
    audit(req, 'training.delete', 'training', req.params.id, {});
    res.json({ ok: true });
  }));

  app.get('/horses/:id/health', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const { rows } = await pool.query(
      'SELECT * FROM health_records WHERE horse_id = $1 ORDER BY date DESC LIMIT 50', [req.params.id]);
    res.json({ data: rows });
  }));

  app.post('/horses/:id/health', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    if (!horseWriter(req, res)) return;
    const { date, category, description, provider } = req.body || {};
    if (!date || !category || !description) {
      return res.status(400).json({ error: 'need {date, category, description}' });
    }
    if (!['VET', 'TREATMENT', 'FARRIER', 'VACCINATION', 'OTHER'].includes(category)) {
      return res.status(400).json({ error: 'bad category' });
    }
    const horse = await pool.query('SELECT 1 FROM horses WHERE id = $1', [req.params.id]);
    if (!horse.rows.length) return res.status(404).json({ error: 'horse not found' });
    const { rows } = await pool.query(
      `INSERT INTO health_records (horse_id, date, category, description, provider, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.params.id, date, category, description, provider || null, req.authUser.id]
    );
    audit(req, 'health.create', 'horse', req.params.id, { id: rows[0].id, category, date });
    res.status(201).json({ data: rows[0] });
  }));

  app.delete('/health/:id', asyncH(async (req, res) => {
    if (!(await ownOrAdmin(req, res, 'health_records', 'health entry'))) return;
    await pool.query('DELETE FROM health_records WHERE id = $1', [req.params.id]);
    audit(req, 'health.delete', 'health', req.params.id, {});
    res.json({ ok: true });
  }));

  // ---- Horse timeline: training + health + competition in one feed ----
  app.get('/horses/:id/timeline', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const { rows } = await pool.query(
      `SELECT date, kind, summary FROM (
         SELECT t.date, 'training' AS kind,
                t.type || COALESCE(' (' || t.intensity || ')', '') AS summary
         FROM training_records t WHERE t.horse_id = $1
         UNION ALL
         SELECT h.date, 'health' AS kind,
                h.category || ': ' || h.description AS summary
         FROM health_records h WHERE h.horse_id = $1
         UNION ALL
         SELECT c.class_date AS date, 'competition' AS kind,
                e.name || ' — ' || c.name || ': ' ||
                rr.total_faults || ' faults' ||
                CASE WHEN rr.clear_round THEN ' (clear)' ELSE '' END ||
                COALESCE(' #' || rr.finish_place, '') AS summary
         FROM round_results rr
         JOIN classes c ON c.id = rr.class_id
         JOIN events e ON e.id = rr.event_id
         WHERE rr.horse_id = $1 AND c.is_active IS NOT FALSE
       ) t ORDER BY date DESC NULLS LAST LIMIT 100`,
      [req.params.id]
    );
    res.json({ data: rows });
  }));

  // ---- Review queue (naming curation) ----
  app.get('/review', needRole('ADMIN'), asyncH(async (req, res) => {
    const status = req.query.status || 'pending';
    if (!['pending', 'approved', 'merged', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'bad status' });
    }
    const { rows } = await pool.query(
      'SELECT * FROM review_queue WHERE status = $1 ORDER BY created_at', [status]);
    res.json({ data: rows });
  }));

  // Data-curation queue — resolving creates real horses/riders, ADMIN only.
  app.post('/review/:id', needRole('ADMIN'), asyncH(async (req, res) => {
    const { action, match_id } = req.body || {};
    const q = await pool.query('SELECT * FROM review_queue WHERE id = $1', [req.params.id]);
    if (!q.rows.length) return res.status(404).json({ error: 'not found' });
    const item = q.rows[0];
    if (item.status !== 'pending') return res.status(409).json({ error: 'already resolved' });
    const table = item.kind === 'horse' ? 'horses' : 'riders';
    const aliasTable = item.kind === 'horse' ? 'horse_aliases' : 'rider_aliases';
    const fk = item.kind === 'horse' ? 'horse_id' : 'rider_id';

    if (action === 'approve_new') {
      const { rows } = await pool.query(
        `INSERT INTO ${table} (name, normalized_name) VALUES ($1,$2) RETURNING id`,
        [item.raw_name.trim(), item.normalized_name]
      );
      await pool.query("UPDATE review_queue SET status='approved', resolved_id=$2 WHERE id=$1",
        [item.id, rows[0].id]);
      audit(req, 'review.approve_new', item.kind, rows[0].id, { raw: item.raw_name });
      return res.json({ ok: true, status: 'approved', id: rows[0].id });
    }
    if (action === 'merge') {
      if (!match_id) return res.status(400).json({ error: 'need match_id' });
      const target = await pool.query(`SELECT 1 FROM ${table} WHERE id = $1`, [match_id]);
      if (!target.rows.length) return res.status(404).json({ error: 'match target not found' });
      await pool.query(
        `INSERT INTO ${aliasTable} (${fk}, alias, normalized_alias, source)
         VALUES ($1,$2,$3,$4) ON CONFLICT (normalized_alias, source) DO NOTHING`,
        [match_id, item.raw_name, item.normalized_name, item.source]
      );
      await pool.query("UPDATE review_queue SET status='merged', resolved_id=$2 WHERE id=$1",
        [item.id, match_id]);
      audit(req, 'review.merge', item.kind, match_id, { raw: item.raw_name });
      return res.json({ ok: true, status: 'merged' });
    }
    if (action === 'reject') {
      await pool.query("UPDATE review_queue SET status='rejected' WHERE id=$1", [item.id]);
      audit(req, 'review.reject', item.kind, item.id, { raw: item.raw_name });
      return res.json({ ok: true, status: 'rejected' });
    }
    return res.status(400).json({ error: 'action must be approve_new|merge|reject' });
  }));

  // ---- Comparison (PRD §7.8): /comparison?type=horse&a=<id>&b=<id> ----
  // type=combination uses composite ids "horseId:riderId".
  app.get('/comparison', asyncH(async (req, res) => {
    const { type, a, b } = req.query;
    if (!['horse', 'rider', 'combination', 'event'].includes(type) || !a || !b) {
      return res.status(400).json({ error: 'use ?type=horse|rider|combination|event&a=<id>&b=<id>' });
    }
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (type === 'event') {
      if (!uuid.test(a) || !uuid.test(b)) {
        return res.status(404).json({ error: 'one or both ids not found' });
      }
      const vis = await visSql();
      const { rows: erows } = await pool.query(
        `SELECT e.id AS event_id, e.name AS event, e.season, e.venue, e.region,
           e.date_start, e.date_end, COUNT(*)::INT AS rounds,
           SUM(rr.clear_round::INT)::INT AS clears,
           ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
           ROUND(AVG(rr.total_faults), 2) AS avg_faults,
           COUNT(*) FILTER (WHERE rr.finish_place = 1)::INT AS wins,
           COUNT(DISTINCT rr.class_id)::INT AS classes,
           MIN(rr.finish_place) AS best_place
         FROM round_results rr JOIN events e ON e.id = rr.event_id
         JOIN classes c ON c.id = rr.class_id
         WHERE rr.event_id = ANY($1::uuid[]) AND ${vis}
         GROUP BY e.id, e.name, e.season, e.venue, e.region, e.date_start, e.date_end`,
        [[a, b]]
      );
      if (erows.length < 2) return res.status(404).json({ error: 'one or both ids not found' });
      const byId = Object.fromEntries(erows.map((r) => [r.event_id, r]));
      return res.json({ a: byId[a], b: byId[b] });
    }
    if (type === 'combination') {
      const pair = (s) => String(s).split(':');
      const [ah, ar] = pair(a), [bh, br] = pair(b);
      const { rows } = await pool.query(
        'SELECT * FROM partnership_stats WHERE (horse_id = $1 AND rider_id = $2) OR (horse_id = $3 AND rider_id = $4)',
        [ah, ar, bh, br]
      );
      if (rows.length < 2) return res.status(404).json({ error: 'one or both pairs not found' });
      const byId = Object.fromEntries(rows.map((r) => [`${r.horse_id}:${r.rider_id}`, r]));
      return res.json({ a: byId[`${ah}:${ar}`], b: byId[`${bh}:${br}`] });
    }
    const view = type === 'horse' ? 'horse_stats' : 'rider_stats';
    const key = type === 'horse' ? 'horse_id' : 'rider_id';
    if (!uuid.test(a) || !uuid.test(b)) {
      return res.status(404).json({ error: 'one or both ids not found' });
    }
    const { rows } = await pool.query(`SELECT * FROM ${view} WHERE ${key} = ANY($1::uuid[])`, [[a, b]]);
    if (rows.length < 2) return res.status(404).json({ error: 'one or both ids not found' });
    const byId = Object.fromEntries(rows.map((r) => [r[key], r]));
    res.json({ a: byId[a], b: byId[b] });
  }));

  app.get('/partnerships', asyncH(async (req, res) => {
    const { limit } = paging(req, 100);
    const { rows } = await pool.query(
      'SELECT * FROM partnership_stats ORDER BY rounds_together DESC, clear_pct DESC LIMIT $1',
      [limit]
    );
    res.json({ data: rows });
  }));

  // ---- Age-group peers (PRD §9: comparison with horses of similar age) ----
  // ?horse_id= — same-age band (±1 year) with career stats for benchmarking.
  app.get('/peers', asyncH(async (req, res) => {
    const { horse_id } = req.query;
    if (!horse_id) return res.status(400).json({ error: 'use ?horse_id=<id or slug>' });
    const id = await resolveId('horses', horse_id, res);
    if (!id) return;
    const sub = await pool.query('SELECT id, name, age FROM horses WHERE id = $1', [id]);
    if (!sub.rows.length) return res.status(404).json({ error: 'horse not found' });
    const age = sub.rows[0].age;
    if (age === null || age === undefined) {
      return res.status(404).json({ error: 'age unknown for this horse' });
    }
    const { rows } = await pool.query(
      `SELECT h.id AS horse_id, h.name AS horse, h.age,
         s.starts, s.clears, s.clear_pct, s.avg_faults, s.wins
       FROM horses h JOIN horse_stats s ON s.horse_id = h.id
       WHERE h.age BETWEEN $1 AND $2
       ORDER BY s.clear_pct DESC NULLS LAST, s.avg_faults ASC`,
      [age - 1, age + 1]
    );
    const withStats = rows.filter((r) => r.starts !== null);
    const avg = (k) => withStats.length
      ? withStats.reduce((t, r) => t + Number(r[k]), 0) / withStats.length : null;
    // Privacy opt-out: subject row carries a raw name (peers rows are
    // masked by the generic response wrapper). Admins see real names.
    const psets = req.authUser?.role === 'ADMIN' ? null : await privacy.privacySets(pool);
    const subject = { ...sub.rows[0] };
    if (psets && psets.horseIds.has(subject.id)) {
      subject.name = privacy.pseudo('Horse', subject.id);
      subject.is_anonymous = true;
    }
    res.json({
      subject,
      band: [age - 1, age + 1],
      peers: rows,
      peer_count: rows.length,
      avg_clear_pct: avg('clear_pct') === null ? null : Math.round(avg('clear_pct') * 10) / 10,
      avg_faults: avg('avg_faults') === null ? null : Math.round(avg('avg_faults') * 100) / 100,
    });
  }));

  // ---- Series standings (NZ series points, PRD §7.5) ----
  app.get('/series', asyncH(async (req, res) => {
    // Computed from our own results (series_info registry + live counts),
    // not only imported official standings (series_standings may be empty).
    const { rows } = await pool.query(
      `WITH keys AS (
        SELECT series_key FROM series_info
        UNION
        SELECT DISTINCT c.series_key FROM classes c WHERE c.series_key IS NOT NULL
      ),
      live AS (
        SELECT c.series_key,
          COUNT(DISTINCT c.id)::INT AS classes,
          COUNT(DISTINCT c.event_id)::INT AS events,
          COUNT(rr.id)::INT AS starts,
          COUNT(DISTINCT (rr.horse_id, rr.rider_id))::INT AS entries,
          ARRAY_AGG(DISTINCT e.season) FILTER (WHERE e.season IS NOT NULL) AS seasons,
          ARRAY_REMOVE(ARRAY_AGG(DISTINCT e.name) FILTER (WHERE e.name IS NOT NULL), NULL) AS event_names
        FROM classes c
        LEFT JOIN round_results rr ON rr.class_id = c.id AND class_id_visible(rr.class_id)
        LEFT JOIN events e ON e.id = c.event_id
        GROUP BY 1
      )
      SELECT k.series_key,
        COALESCE(i.display_name,
          INITCAP(REPLACE(k.series_key, '-', ' '))) AS series_name,
        COALESCE(l.classes, 0) AS classes,
        COALESCE(l.events, 0) AS events,
        COALESCE(l.starts, 0) AS starts,
        COALESCE(l.entries, 0) AS entries,
        COALESCE(l.seasons, '{}') AS seasons,
        COALESCE(l.event_names, '{}') AS event_names,
        (i.auto_calc IS NOT FALSE) AS auto_calc
      FROM keys k
      LEFT JOIN series_info i ON i.series_key = k.series_key
      LEFT JOIN live l ON l.series_key = k.series_key
      WHERE COALESCE(l.classes, 0) > 0
      ORDER BY l.starts DESC NULLS LAST, k.series_key`
    );
    res.json({ data: rows });
  }));

  app.get('/series/:key/standings', asyncH(async (req, res) => {
    const { limit } = paging(req, 50);
    const { rows } = await pool.query(
      'SELECT * FROM series_rankings WHERE series_key = $1 ORDER BY rank LIMIT $2',
      [req.params.key, limit]
    );
    res.json({ data: rows });
  }));

  // ---- Weekend best (opening-page NEWS): top performance of the latest
  // results weekend, grouped by rider category (default) or scoring division
  // (?by=division). Categories come from the dedicated Categories table
  // (Admin menu); divisions come from the live scoring rules (active version,
  // else built-in v0.3 defaults). Window = latest class date with results
  // minus 6 days (robust to sparse imports). Names flow through the privacy
  // wrapper like every response.
  app.get('/news/weekend', asyncH(async (req, res) => {
    const vis = await visSql();
    const by = req.query.by === 'division' ? 'division' : 'category';
    const cats = by === 'division' ? [] : await loadWeekendCats();
    const { rows } = await pool.query(
      `WITH mx AS (
         SELECT MAX(c.class_date)::DATE AS d1
         FROM round_results rr JOIN classes c ON c.id = rr.class_id
       ),
       win AS (SELECT (SELECT d1 FROM mx) - 6 AS d0, (SELECT d1 FROM mx) AS d1)
        SELECT rr.horse_id, rr.rider_id, rr.finish_place, rr.total_faults,
          c.id AS class_id, c.name AS class_name, c.class_type, c.class_date,
          c.rider_category AS class_cat, c.is_world_cup,
          COALESCE(rr.height_cm, c.height_cm) AS h,
         e.id AS event_id, e.name AS event_name, e.slug AS event_slug,
         h.name AS horse, h.slug AS horse_slug,
         r.name AS rider, r.slug AS rider_slug, r.series_category AS rider_cat,
         (SELECT COUNT(*)::INT FROM round_results rr2 WHERE rr2.class_id = c.id) AS field_size
       FROM round_results rr
       JOIN classes c ON c.id = rr.class_id
       JOIN events e ON e.id = rr.event_id
       JOIN horses h ON h.id = rr.horse_id
       JOIN riders r ON r.id = rr.rider_id, win w
       WHERE c.class_date BETWEEN w.d0 AND w.d1 AND ${vis}`,
    );
    // Category priority: rider's own category > the class's category field >
    // fuzzy class-name match (last resort — class names have no standard).
    // Own/field values match master keys first (exact, case-insensitive);
    // legacy label values keep resolving via the old substring guessing.
    const norm = (s) => String(s || '').toLowerCase().trim();
    const keyForLabel = (value) => {
      const v = norm(value);
      if (!v) return null;
      const byKey = cats.find((c) => norm(c.key) === v);
      if (byKey) return byKey.key;
      return (cats.find((c) => norm(c.label) === v || norm(c.key) === v
        || norm(c.label).includes(v) || v.includes(norm(c.label))) || {}).key || null;
    };
    // Top per bucket: highest height, then best placing, then fewest faults.
    const better = (a, b) =>
      ((b.h ?? -1) - (a.h ?? -1)) ||
      ((a.finish_place ?? 99) - (b.finish_place ?? 99)) ||
      (Number(a.total_faults ?? 99) - Number(b.total_faults ?? 99));

    // ---- Division mode: best performance in each scoring division ----
    if (by === 'division') {
      const { divisionFor } = require('../scoring/calc');
      const { DEFAULTS } = require('../scoring/defaults');
      const { activeRules } = require('./scoring');
      const rules = (await activeRules().catch(() => null)) || DEFAULTS;
      const divMeta = (key) => {
        if (key === 'world_cup') {
          return { key, label: 'World Cup', color: rules.worldCup?.color || '#8E7CFF' };
        }
        const d = (rules.divisions || []).find((x) => x.key === key);
        return d ? { key: d.key, label: d.label, color: d.color } : null;
      };
      const best = new Map();
      for (const r of rows) {
        const key = divisionFor(r.h, r.is_world_cup, rules);
        if (!key) continue;
        const meta = divMeta(key);
        if (!meta) continue;
        const cur = best.get(key);
        if (!cur || better(r, cur) < 0) best.set(key, { ...r, ...meta });
      }
      const divs = (rules.divisions || []).map((d) => ({ key: d.key, label: d.label, color: d.color }));
      if ([...best.keys()].includes('world_cup') && !divs.some((d) => d.key === 'world_cup')) {
        divs.push({ key: 'world_cup', label: 'World Cup', color: rules.worldCup?.color || '#8E7CFF' });
      }
      const order = Object.fromEntries(divs.map((d, i) => [d.key, i]));
      const data = [...best.entries()]
        .sort((a, b) => (order[a[0]] ?? 9) - (order[b[0]] ?? 9))
        .map(([, v]) => ({
          key: v.key, title: v.label, label: v.label, color: v.color,
          horse: v.horse, rider: v.rider, horse_id: v.horse_id, rider_id: v.rider_id,
          horse_slug: v.horse_slug, rider_slug: v.rider_slug,
          class_name: v.class_name, class_id: v.class_id,
          event_name: v.event_name, event_id: v.event_id, event_slug: v.event_slug,
          height_cm: v.h, finish_place: v.finish_place, total_faults: v.total_faults,
        }));
      const { rows: wrows } = await pool.query(
        `SELECT (MAX(c.class_date)::DATE - 6) AS d0, MAX(c.class_date)::DATE AS d1
         FROM round_results rr JOIN classes c ON c.id = rr.class_id`);
      return res.json({ window: wrows[0] || null, by, divisions: divs, data });
    }

    // ---- Category mode (default) ----
    // One rider holds at most one bucket: a rider without their own category
    // can otherwise top two buckets from two different classes (e.g. an open
    // win + a Young Rider series win). The rider's bucket is the bucket of
    // their single best round (own-category rounds already resolve there by
    // the priority below, so setting the rider's category fixes it properly).
    const viaRank = (r) => (r.via === 'rider' ? 0 : 1);
    // Bucket resolution — curated sources only, no guessing:
    // 1. the rider's own category (Admin → Riders), 2. the class's explicit
    // rider_category field (Admin → Classes). Rounds with neither are
    // skipped: the bucket stays empty rather than showing a guessed winner.
    const byRider = new Map();
    for (const r of rows) {
      const ownKey = keyForLabel(r.rider_cat);
      const fieldKey = ownKey ? null : keyForLabel(r.class_cat);
      const m = ownKey ? cats.find((c) => c.key === ownKey)
        : fieldKey ? cats.find((c) => c.key === fieldKey)
        : null;
      if (!m) continue;
      const cat = { ...m, via: ownKey ? 'rider' : 'class-field' };
      const arr = byRider.get(r.rider_id) || [];
      arr.push({ ...r, key: cat.key, title: cat.title, label: cat.label, via: cat.via });
      byRider.set(r.rider_id, arr);
    }
    const best = new Map();
    for (const rounds of byRider.values()) {
      rounds.sort((a, b) => better(a, b) || (viaRank(a) - viaRank(b)));
      const r = rounds[0];
      const cur = best.get(r.key);
      if (!cur || better(r, cur) < 0) best.set(r.key, r);
    }
    const order = Object.fromEntries(cats.map((c, i) => [c.key, i]));
    const data = [...best.entries()]
      .sort((a, b) => (order[a[0]] ?? 9) - (order[b[0]] ?? 9))
      .map(([, v]) => ({
        key: v.key, title: v.title, label: v.label,
        horse: v.horse, rider: v.rider, horse_id: v.horse_id, rider_id: v.rider_id,
        horse_slug: v.horse_slug, rider_slug: v.rider_slug,
        class_name: v.class_name, class_id: v.class_id,
        event_name: v.event_name, event_id: v.event_id, event_slug: v.event_slug,
        height_cm: v.h, finish_place: v.finish_place, total_faults: v.total_faults,
      }));
    const { rows: wrows } = await pool.query(
      `SELECT (MAX(c.class_date)::DATE - 6) AS d0, MAX(c.class_date)::DATE AS d1
       FROM round_results rr JOIN classes c ON c.id = rr.class_id`);
    res.json({ window: wrows[0] || null, by, data });
  }));

  // ---- Trends (monthly aggregates for charts) ----
  app.get('/trends/circuit', asyncH(async (req, res) => {
    const f = await roundFiltersVis(req.query);
    const { rows } = await pool.query(
      `SELECT to_char(date_trunc('month', c.class_date), 'Mon') AS month,
         date_trunc('month', c.class_date) AS m,
         COUNT(*)::INT AS starts,
         ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
         ROUND(AVG(rr.total_faults), 2) AS avg_faults,
         COUNT(DISTINCT rr.horse_id)::INT AS horses,
         COUNT(DISTINCT rr.rider_id)::INT AS riders,
         COUNT(DISTINCT rr.event_id)::INT AS events
       FROM round_results rr JOIN classes c ON c.id = rr.class_id
       JOIN events e ON e.id = rr.event_id
       ${f.clause ? f.clause + ' AND' : 'WHERE'} c.class_date IS NOT NULL
        GROUP BY 1, 2 ORDER BY 2`,
      f.params
    );
    res.json({ data: rows });
  }));

  // ---- Circuit totals (exact counts for dashboard/about headers).
  // Same ?season=&region=&arena=&height_min=&height_max=&since= filters as
  // /trends/circuit, but aggregated over the whole slice — never capped by paging.
  app.get('/stats/circuit', asyncH(async (req, res) => {
    const f = await roundFiltersVis(req.query);
    const { rows } = await pool.query(
      `SELECT COUNT(*)::INT AS rounds,
          COALESCE(SUM(rr.clear_round::INT), 0)::INT AS clears,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          ROUND(AVG(rr.total_faults), 2) AS avg_faults,
          COUNT(DISTINCT rr.horse_id)::INT AS horses,
          COUNT(DISTINCT rr.rider_id)::INT AS riders,
          COUNT(DISTINCT rr.event_id)::INT AS events,
          COUNT(DISTINCT c.id)::INT AS classes,
          (SELECT MAX(created_at) FROM import_logs) AS last_import
        FROM round_results rr JOIN classes c ON c.id = rr.class_id
        JOIN events e ON e.id = rr.event_id
        ${f.clause}`,
      f.params
    );
    res.json({ data: rows[0] });
  }));

  // ---- Industry tab: the same slice as /stats/circuit, one row per venue
  // (events without a venues row fall back to their venue text).
  app.get('/stats/venues', asyncH(async (req, res) => {
    const f = await roundFiltersVis(req.query);
    const { rows } = await pool.query(
      `SELECT COALESCE(v.name, NULLIF(trim(e.venue), ''), 'Unknown venue') AS venue,
          MIN(COALESCE(v.region, e.region)) AS region,
          COUNT(DISTINCT rr.event_id)::INT AS events,
          COUNT(DISTINCT c.id)::INT AS classes,
          COUNT(*)::INT AS rounds,
          COUNT(DISTINCT rr.rider_id)::INT AS riders,
          COUNT(DISTINCT rr.horse_id)::INT AS horses,
          ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
          MAX(COALESCE(e.date_end, e.date_start)) AS last_show
        FROM round_results rr JOIN classes c ON c.id = rr.class_id
        JOIN events e ON e.id = rr.event_id
        LEFT JOIN venues v ON v.id = e.venue_id
        ${f.clause}
        GROUP BY 1 ORDER BY rounds DESC, venue`,
      f.params
    );
    res.json({ data: rows });
  }));

  // ---- Series leaders: top horse per official series_key (visible only).
  app.get('/series/leaders', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `WITH per_horse AS (
        SELECT c.series_key, h.id AS horse_id, h.name AS horse,
          h.slug AS horse_slug, SUM(rr.points)::INT AS pts,
          COUNT(rr.id)::INT AS starts
        FROM round_results rr
        JOIN classes c ON c.id = rr.class_id
        JOIN horses h ON h.id = rr.horse_id
        WHERE c.series_key IS NOT NULL AND class_id_visible(rr.class_id)
        GROUP BY 1, 2, 3, 4
      ),
      ranked AS (
        SELECT *, ROW_NUMBER() OVER (
            PARTITION BY series_key ORDER BY pts DESC, starts DESC) AS rk,
          COUNT(*) OVER (PARTITION BY series_key)::INT AS horses
        FROM per_horse
      )
      SELECT r.series_key,
        COALESCE(i.display_name,
          INITCAP(REPLACE(r.series_key, '-', ' '))) AS series_name,
        r.horse_id, r.horse, r.horse_slug,
        r.pts AS total_points, r.starts, r.horses,
        (SELECT COUNT(DISTINCT c2.id) FROM classes c2
          WHERE c2.series_key = r.series_key)::INT AS classes
      FROM ranked r
      LEFT JOIN series_info i ON i.series_key = r.series_key
      WHERE r.rk = 1 ORDER BY r.series_key`
    );
    res.json({ data: rows });
  }));

  app.get('/horses/:id/trend', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const vis = await visSql();
    const { rows } = await pool.query(
      `SELECT to_char(date_trunc('month', c.class_date), 'Mon') AS month,
         date_trunc('month', c.class_date) AS m,
         COUNT(*)::INT AS starts,
         ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
         ROUND(AVG(rr.total_faults), 2) AS avg_faults
       FROM round_results rr JOIN classes c ON c.id = rr.class_id
       WHERE rr.horse_id = $1 AND c.class_date IS NOT NULL AND ${vis}
       GROUP BY 1, 2 ORDER BY 2`,
      [req.params.id]
    );
    res.json({ data: rows });
  }));

  // ---- Class difficulty + height progression (analytics page) ----
  app.get('/classes', asyncH(async (req, res) => {
    const { limit } = paging(req, 50);
    const conds = [], params = [];
    const push = (sql, v) => { params.push(v); conds.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.season) push('e.season = ?', req.query.season);
    if (req.query.region) push('e.region = ?', req.query.region);
    if (req.query.arena) push('e.arena_type = ?', req.query.arena);
    if (req.query.type) push('cs.class_type = ?', req.query.type);
    if (req.query.format) push('cs.format = ?', req.query.format);
    if (req.query.height_min) push('cs.height_cm >= ?', Number(req.query.height_min));
    if (req.query.height_max) push('cs.height_cm <= ?', Number(req.query.height_max));
    if (req.query.series_key) push('cs.series_key = ?', req.query.series_key);
    if (req.query.q) { params.push(`%${req.query.q}%`); params.push(`%${req.query.q}%`);
      conds.push(`(cs.class ILIKE $${params.length - 1} OR cs.event ILIKE $${params.length})`); }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const { rows } = await pool.query(
      `SELECT cs.* FROM class_stats cs
       JOIN classes cl ON cl.id = cs.class_id JOIN events e ON e.id = cl.event_id
       ${where} ORDER BY cs.avg_faults DESC NULLS LAST LIMIT $${params.length + 1}`,
      [...params, limit]
    );
    res.json({ data: rows });
  }));

  app.get('/height-stats', asyncH(async (req, res) => {
    const { limit } = paging(req, 50);
    const { rows } = await pool.query(
      'SELECT * FROM horse_height_stats ORDER BY height_cm, clear_pct DESC LIMIT $1', [limit]);
    res.json({ data: rows });
  }));

  // ---- Event analytics bundle (one call for the event intelligence page) ----
  app.get('/events/:id/analytics', asyncH(async (req, res) => {
    req.params.id = await resolveId('events', req.params.id, res);
    if (!req.params.id) return;
    const ev = await pool.query('SELECT * FROM events WHERE id = $1', [req.params.id]);
    if (!ev.rows.length) return res.status(404).json({ error: 'event not found' });
    const e = ev.rows[0];
    // Independent queries — run concurrently. Horse/rider/partnership top lists
    // are derived from `rounds` client-side, so no extra aggregate queries here.
    // Hidden classes (switched off) are excluded from rounds; class_stats (view)
    // already hides them. The counts below drive the transparency note in the UI.
    const vis = await visSql();
    const [classes, rounds, weather, hidden, sponsors] = await Promise.all([
      pool.query(
        'SELECT * FROM class_stats WHERE class_id IN (SELECT id FROM classes WHERE event_id = $1)',
        [e.id]
      ),
      pool.query(
        `SELECT rr.id, rr.class_id, rr.horse_id, rr.rider_id,
         h.name AS horse, h.slug AS horse_slug, r.name AS rider, r.slug AS rider_slug,
         c.name AS class_name, c.class_date, COALESCE(rr.height_cm, c.height_cm) AS height_cm,
         rr.jump_faults, rr.time_faults, rr.total_faults, rr.time_seconds, rr.finish_place, rr.clear_round,
         rr.status, rr.notes, rr.points,
         rr.round2_faults, rr.round2_time_seconds, rr.jumpoff_faults, rr.jumpoff_time_seconds, rr.prize_money
        FROM round_results rr
        JOIN horses h ON h.id = rr.horse_id
        JOIN riders r ON r.id = rr.rider_id
        JOIN classes c ON c.id = rr.class_id
        WHERE rr.event_id = $1 AND ${vis}
        ORDER BY c.class_date, c.name, rr.finish_place NULLS LAST`,
        [e.id]
      ),
      pool.query(
        `SELECT * FROM weather_cache WHERE venue_norm = lower(trim($1))
        ORDER BY date`,
        [e.venue]
      ),
      pool.query(
        `SELECT COUNT(*)::INT AS hidden_classes,
          (SELECT COUNT(*)::INT FROM round_results rr JOIN classes c ON c.id = rr.class_id
            WHERE rr.event_id = $1 AND NOT (${vis})) AS hidden_rounds
        FROM classes c WHERE c.event_id = $1 AND NOT (${vis})`,
        [e.id]
      ),
      showSponsorsOf(pool, e.id),
    ]);
    res.json({
      event: e, classes: classes.rows, rounds: rounds.rows,
      weather: weather.rows, hidden: hidden.rows[0], sponsors,
    });
  }));

  // ---- Arena aggregates (surface intelligence) ----
  app.get('/arenas', asyncH(async (req, res) => {
    const vis = await visSql();
    const { rows } = await pool.query(
      `WITH a AS (
         SELECT COALESCE(c.arena_type, e.arena_type) AS arena, COUNT(*)::INT AS rounds,
           ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct,
           ROUND(AVG(rr.total_faults), 2) AS avg_faults
         FROM round_results rr JOIN events e ON e.id = rr.event_id
         JOIN classes c ON c.id = rr.class_id
         WHERE COALESCE(c.arena_type, e.arena_type) IS NOT NULL AND ${vis} GROUP BY 1
       ),
       top AS (
         SELECT DISTINCT ON (COALESCE(c.arena_type, e.arena_type)) COALESCE(c.arena_type, e.arena_type) AS arena, h.name AS horse
         FROM round_results rr
         JOIN events e ON e.id = rr.event_id
         JOIN classes c ON c.id = rr.class_id
         JOIN horses h ON h.id = rr.horse_id
         WHERE COALESCE(c.arena_type, e.arena_type) IS NOT NULL AND ${vis}
        GROUP BY COALESCE(c.arena_type, e.arena_type), h.id, h.name HAVING COUNT(*) >= 3
        ORDER BY COALESCE(c.arena_type, e.arena_type), AVG(rr.clear_round::INT) DESC
       )
       SELECT a.*, t.horse AS top_horse FROM a
       LEFT JOIN top t ON t.arena = a.arena ORDER BY a.rounds DESC`
    );
    res.json({ data: rows });
  }));

  app.get('/rankings/movement', asyncH(async (req, res) => {
    const type = req.query.type === 'rider' ? 'rider' : 'horse';
    const periods = (await pool.query(
      'SELECT DISTINCT period FROM ranking_snapshots WHERE entity_type = $1 ORDER BY period DESC LIMIT 2', [type])).rows;
    if (periods.length < 2) return res.json({ data: {}, periods: periods.map((p) => p.period) });
    const [cur, prev] = periods.map((p) => p.period);
    const { rows } = await pool.query(
      `SELECT c.entity_id AS id, c.rank AS rank, p.rank AS prev
       FROM ranking_snapshots c LEFT JOIN ranking_snapshots p
         ON p.entity_type = c.entity_type AND p.entity_id = c.entity_id AND p.period = $3
       WHERE c.entity_type = $1 AND c.period = $2`, [type, cur, prev]);
    const data = {};
    for (const r of rows) data[r.id] = r.prev === null ? null : r.prev - r.rank;
    res.json({ data, periods: [cur, prev] });
  }));

  // ---- Venue detail: events at venue + top performers there ----
  app.get('/venues/:id', asyncH(async (req, res) => {
    const v = await pool.query('SELECT * FROM venues WHERE id = $1', [req.params.id]);
    if (!v.rows.length) return res.status(404).json({ error: 'venue not found' });
    const vis = await visSql();
    const events = await pool.query(
      `SELECT e.*, (SELECT COUNT(*)::INT FROM classes c WHERE c.event_id = e.id AND ${vis}) AS class_count,
         (SELECT COUNT(*)::INT FROM round_results rr JOIN classes c ON c.id = rr.class_id WHERE rr.event_id = e.id AND ${vis}) AS round_count
       FROM events e WHERE e.venue_id = $1
         AND (EXISTS (SELECT 1 FROM classes c WHERE c.event_id = e.id) OR EXISTS (SELECT 1 FROM round_results rr WHERE rr.event_id = e.id))
       ORDER BY e.date_start DESC`, [req.params.id]);
    const rounds = events.rows.length
      ? (await pool.query(`SELECT COUNT(*)::INT AS n FROM round_results rr JOIN events e ON e.id = rr.event_id JOIN classes c ON c.id = rr.class_id WHERE e.venue_id = $1 AND ${vis}`, [req.params.id])).rows[0].n : 0;
    const topH = await pool.query(
      `SELECT h.id AS horse_id, h.name AS horse, h.slug AS horse_slug, COUNT(*)::INT AS starts,
         ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct
       FROM round_results rr JOIN horses h ON h.id = rr.horse_id
       JOIN events e ON e.id = rr.event_id JOIN classes c ON c.id = rr.class_id
       WHERE e.venue_id = $1 AND ${vis}
       GROUP BY h.id, h.name, h.slug HAVING COUNT(*) >= 2 ORDER BY clear_pct DESC LIMIT 5`, [req.params.id]);
    const topR = await pool.query(
      `SELECT r.id AS rider_id, r.name AS rider, r.slug AS rider_slug, COUNT(*)::INT AS starts,
         ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct
       FROM round_results rr JOIN riders r ON r.id = rr.rider_id
       JOIN events e ON e.id = rr.event_id JOIN classes c ON c.id = rr.class_id
       WHERE e.venue_id = $1 AND ${vis}
       GROUP BY r.id, r.name, r.slug HAVING COUNT(*) >= 2 ORDER BY clear_pct DESC LIMIT 5`, [req.params.id]);
    res.json({ data: { ...v.rows[0], event_count: events.rows.length, rounds, events: events.rows, topHorses: topH.rows, topRiders: topR.rows } });
  }));

  // eslint-disable-next-line no-unused-vars

  // ---- Weather cache (measured service data; estimates labelled) ----
  app.get('/weather', asyncH(async (req, res) => {
    const { venue, from, to } = req.query;
    const conds = [], params = [];
    if (venue) { params.push(venue); conds.push(`venue_norm = lower(trim($${params.length}))`); }
    if (from) { params.push(from); conds.push(`date >= $${params.length}`); }
    if (to) { params.push(to); conds.push(`date <= $${params.length}`); }
    const { rows } = await pool.query(
      `SELECT * FROM weather_cache ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY date LIMIT 200`, params);
    res.json({ data: rows });
  }));

  // ---- Corrections inbox (public form + admin curation) ----
  app.post('/corrections', asyncH(async (req, res) => {
    if (await throttled(pool, req.ip || 'x')) return res.status(429).json({ error: 'too many attempts, try later' });
    const { name, email, subject, entity_type, entity_id, message } = req.body || {};
    const errs = [];
    if (!name || !String(name).trim()) errs.push('name required');
    if (!EMAIL_RE.test(String(email || '').trim().toLowerCase())) errs.push('valid email required');
    if (!message || !String(message).trim()) errs.push('message required');
    if (entity_type && !['horse', 'rider', 'event', 'class', 'result', 'organizer', 'sponsor', 'other'].includes(entity_type)) {
      errs.push('bad entity_type');
    }
    if (errs.length) return res.status(400).json({ error: errs.join('; ') });
    const { rows } = await pool.query(
      `INSERT INTO correction_reports (name, email, subject, entity_type, entity_id, message)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
      [String(name).trim().slice(0, 100), String(email).trim().toLowerCase().slice(0, 200),
       String(subject || 'Correction').slice(0, 150), entity_type || null, entity_id || null,
       String(message).trim().slice(0, 5000)]);
    res.status(201).json({ data: rows[0] });
  }));

  // ---- Surface splits (arena × surface per horse/rider) ----
  app.get('/horses/:id/splits', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const { rows } = await pool.query(
      'SELECT arena_type, surface, starts, clears, clear_pct, avg_faults FROM horse_surface_stats WHERE horse_id = $1 ORDER BY starts DESC',
      [req.params.id]);
    res.json({ data: rows });
  }));

  app.get('/riders/:id/splits', asyncH(async (req, res) => {
    req.params.id = await resolveId('riders', req.params.id, res);
    if (!req.params.id) return;
    const { rows } = await pool.query(
      'SELECT arena_type, surface, starts, clears, clear_pct, avg_faults FROM rider_surface_stats WHERE rider_id = $1 ORDER BY starts DESC',
      [req.params.id]);
    res.json({ data: rows });
  }));

  // ---- Venues ----
  app.get('/venues', asyncH(async (req, res) => {
    const q = `%${String(req.query.q || '').trim()}%`;
    const vis = await visSql();
    const { rows } = await pool.query(
      `SELECT v.*, (SELECT COUNT(*)::INT FROM events e WHERE e.venue_id = v.id
         AND (EXISTS (SELECT 1 FROM classes c WHERE c.event_id = e.id) OR EXISTS (SELECT 1 FROM round_results rr WHERE rr.event_id = e.id))) AS events,
         (SELECT COUNT(*)::INT FROM round_results rr JOIN events e ON e.id = rr.event_id JOIN classes c ON c.id = rr.class_id WHERE e.venue_id = v.id AND ${vis}) AS rounds
       FROM venues v ${req.query.q ? 'WHERE v.name ILIKE $1' : ''} ORDER BY v.name LIMIT 100`,
      req.query.q ? [q] : []);
    res.json({ data: rows });
  }));

  // ---- Model B form guide (Charles sheet): last-N rounds, drop-D worst,
  // min-M to rank. Windows come from params.modelb.rankWindows.
  async function formGuide(col, id) {
    const kind = col === 'horse_id' ? 'horse' : 'rider';
    const w = (await pool.query('SELECT * FROM modelb_window($1)', [kind])).rows[0];
    const rounds = (await pool.query(
      `SELECT round_id, horse_id, horse, rider_id, rider, class_date, class_name, event_name,
          event_kind, tier, height_cm, finish_place, total_faults,
          clear_round, status, division, modelb
        FROM modelb_form WHERE ${col} = $1
        ORDER BY class_date DESC NULLS LAST, round_id LIMIT $2`,
      [id, w.last_n]
    )).rows;
    const sorted = [...rounds].sort((a, b) => Number(a.modelb) - Number(b.modelb));
    const dropIds = new Set(sorted.slice(0, w.drop_n).map((r) => r.round_id));
    const kept = rounds.filter((r) => !dropIds.has(r.round_id));
    const score = kept.reduce((s, r) => s + Number(r.modelb), 0);
    return {
      window: w, rounds: rounds.length, kept: kept.length,
      eligible: rounds.length >= w.min_n,
      rank_score: Math.round(score * 10) / 10,
      rounds_detail: rounds.map((r) => ({ ...r, dropped: dropIds.has(r.round_id) })),
    };
  }
  app.get('/formguide/horse/:id', asyncH(async (req, res) => {
    req.params.id = await resolveId('horses', req.params.id, res);
    if (!req.params.id) return;
    const rank = (await pool.query(
      'SELECT * FROM modelb_rank_horse WHERE horse_id = $1', [req.params.id])).rows[0] || null;
    res.json({ data: { ...(await formGuide('horse_id', req.params.id)), rank: rank?.rank ?? null } });
  }));
  app.get('/formguide/rider/:id', asyncH(async (req, res) => {
    req.params.id = await resolveId('riders', req.params.id, res);
    if (!req.params.id) return;
    const rank = (await pool.query(
      'SELECT * FROM modelb_rank_rider WHERE rider_id = $1', [req.params.id])).rows[0] || null;
    res.json({ data: { ...(await formGuide('rider_id', req.params.id)), rank: rank?.rank ?? null } });
  }));
  // Ranking boards return every horse/rider (no 500 cap), so the public
  // Horses/Riders pages can search the whole board. ?horse_id / ?rider_id
  // (id or slug) returns just that row: profile pages need one rating, not the board.
  // board_rank is the row's place on the full board (the # the list page shows).
  app.get('/rankings/modelb/horses', asyncH(async (req, res) => {
    const { limit } = paging(req, 100, RANKING_MAX_ROWS);
    const one = String(req.query.horse_id || '').trim().slice(0, 200) || null;
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT m.horse_id, m.horse, h.slug AS horse_slug, h.year_of_birth,
          m.best12, m.rounds,
          m.avg_round, m.best_round, m.rank,
          g.eligible, g.rank_score AS form_score,
          ROW_NUMBER() OVER (ORDER BY g.eligible DESC NULLS LAST, m.rank, m.horse_id)::INT AS board_rank
        FROM modelb_horse m
        JOIN horses h ON h.id = m.horse_id
        LEFT JOIN modelb_rank_horse g ON g.horse_id = m.horse_id
      ) b
      WHERE $2::TEXT IS NULL OR b.horse_id::TEXT = $2 OR b.horse_slug = $2
      ORDER BY b.board_rank LIMIT $1`, [limit, one]);
    res.json({ data: rows, metric: 'modelb' });
  }));
  app.get('/rankings/modelb/riders', asyncH(async (req, res) => {
    const { limit } = paging(req, 100, RANKING_MAX_ROWS);
    const one = String(req.query.rider_id || '').trim().slice(0, 200) || null;
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT m.rider_id, m.rider, r.slug AS rider_slug,
          m.best12, m.rounds,
          m.horses_ridden, m.avg_round, m.best_round, m.rank,
          g.eligible, g.rank_score AS form_score, cp.clear_pct,
          ROW_NUMBER() OVER (ORDER BY g.eligible DESC NULLS LAST, m.rank, m.rider_id)::INT AS board_rank
        FROM modelb_rider m
        JOIN riders r ON r.id = m.rider_id
        LEFT JOIN modelb_rank_rider g ON g.rider_id = m.rider_id
        -- Clear % over the same scored rounds as the Rounds column (Charles 2026-12-09).
        LEFT JOIN (
          SELECT mr.rider_id, ROUND(100.0 * AVG(rr.clear_round::INT), 1) AS clear_pct
          FROM modelb_round mr JOIN round_results rr ON rr.id = mr.id
          WHERE mr.modelb IS NOT NULL AND ($2::TEXT IS NULL OR mr.rider_id IN
            (SELECT id FROM riders WHERE id::TEXT = $2 OR slug = $2))
          GROUP BY mr.rider_id
        ) cp ON cp.rider_id = m.rider_id
      ) b
      WHERE $2::TEXT IS NULL OR b.rider_id::TEXT = $2 OR b.rider_slug = $2
      ORDER BY b.board_rank LIMIT $1`, [limit, one]);
    res.json({ data: rows, metric: 'modelb' });
  }));
  // Rating breakdown (profile modal): every scored round of one horse or
  // rider with the Model B factors behind its score, best first. The rating
  // is the sum of the best N (counted = TRUE), as in modelb_horse/_rider.
  app.get('/rankings/modelb/breakdown', asyncH(async (req, res) => {
    const kind = req.query.horse_id ? 'horses' : req.query.rider_id ? 'riders' : null;
    if (!kind) return res.status(400).json({ error: 'need {horse_id} or {rider_id}' });
    const id = await resolveId(kind, String(req.query.horse_id || req.query.rider_id).slice(0, 200), res);
    if (!id) return;
    const col = kind === 'horses' ? 'horse_id' : 'rider_id';
    const { rows } = await pool.query(
      `WITH n AS (SELECT COALESCE((modelb_cfg()->>'bestN')::INT, 12) AS best_n)
      SELECT m.id AS round_id, COALESCE(c.class_date, e.date_start) AS class_date,
          e.name AS event_name, e.tier AS event_tier, c.name AS class_name,
          h.name AS horse, h.slug AS horse_slug, r.name AS rider, r.slug AS rider_slug,
          m.h AS height_cm, rr.finish_place, rr.total_faults, rr.clear_round, rr.status,
          ROUND(m.base::NUMERIC, 1) AS base, ROUND(m.perf::NUMERIC, 2) AS perf,
          ROUND(m.place_m::NUMERIC, 2) AS place_m, ROUND(m.field_m::NUMERIC, 2) AS field_m,
          ROUND(m.diff_m::NUMERIC, 2) AS diff_m, ROUND(m.event_m::NUMERIC, 2) AS event_m,
          ROUND(m.class_m::NUMERIC, 2) AS class_m, ROUND(m.dc_m::NUMERIC, 2) AS dc_m,
          m.modelb, n.best_n,
          ROW_NUMBER() OVER (ORDER BY m.modelb DESC, m.id) <= n.best_n AS counted
        FROM modelb_round m
        JOIN round_results rr ON rr.id = m.id
        JOIN classes c ON c.id = m.class_id
        JOIN events e ON e.id = rr.event_id
        JOIN horses h ON h.id = m.horse_id
        JOIN riders r ON r.id = m.rider_id
        CROSS JOIN n
        WHERE m.${col} = $1 AND m.modelb IS NOT NULL
        ORDER BY m.modelb DESC, m.id`, [id]);
    const bestN = rows[0]?.best_n ?? null;
    const total = rows.filter((r) => r.counted).reduce((t, r) => t + Number(r.modelb), 0);
    res.json({ data: { best_n: bestN, total: Math.round(total * 10) / 10, rounds: rows } });
  }));
  // ?metric=avg (default) | clear — both computed over the same
  // modelb_form rounds (WC-flag override included), optional ?division.
  app.get('/rankings/modelb/combinations', asyncH(async (req, res) => {
    const { limit } = paging(req, 100, 500);
    const minR = Math.max(1, parseInt(req.query.min_rounds || '1', 10) || 1);
    const div = (req.query.division || '').trim().toLowerCase() || null;
    const divKeys = require('../scoring/calc').standingsDivisionKeys(div);
    const byClear = (req.query.metric || '').trim().toLowerCase() === 'clear';
    const orderCol = byClear ? 'clear_pct' : 'avg_round';
    const { rows } = await pool.query(
      `WITH f AS (
        SELECT horse_id, rider_id, modelb, clear_round FROM modelb_form
        WHERE modelb IS NOT NULL AND ($2::TEXT[] IS NULL OR division = ANY($2))
      ),
      agg AS (
        SELECT horse_id, rider_id, COUNT(*)::INT AS rounds,
          ROUND(AVG(modelb), 1) AS avg_round, MAX(modelb) AS best_round,
          COUNT(*) FILTER (WHERE clear_round)::INT AS clears,
          ROUND(100.0 * AVG(clear_round::INT), 1) AS clear_pct
        FROM f GROUP BY 1, 2 HAVING COUNT(*) >= $3
      )
      SELECT a.horse_id, h.name AS horse, h.slug AS horse_slug,
          a.rider_id, r.name AS rider, r.slug AS rider_slug,
          a.rounds, a.avg_round, a.best_round, a.clears, a.clear_pct,
          RANK() OVER (ORDER BY ${orderCol} DESC NULLS LAST, rounds DESC, best_round DESC)::INT AS rank
        FROM agg a
        JOIN horses h ON h.id = a.horse_id
        JOIN riders r ON r.id = a.rider_id
        ORDER BY ${orderCol} DESC NULLS LAST, rounds DESC, best_round DESC LIMIT $1`, [limit, divKeys, minR]);
    res.json({ data: rows, metric: byClear ? 'clear' : 'modelb', division: div, min_rounds: minR });
  }));

  // ---- Seasons master (single source of truth for season keys/labels) ----
  app.get('/seasons', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT key, label, date_start, date_end, is_current,
        (SELECT COUNT(*)::INT FROM events e WHERE e.season = seasons.key) AS events
       FROM seasons ORDER BY key DESC`);
    res.json({ data: rows });
  }));

  // ---- Series engine (spec v2 S5): matrix, completed/remaining, drops, recalc ----
  // ?season=2026-2027 limits a calculated series to that season's classes.
  app.get('/series/:key/detail', asyncH(async (req, res) => {
    const key = req.params.key;
    const season = seasonParam(req);
    const info = (await pool.query('SELECT * FROM series_info WHERE series_key = $1', [key])).rows[0] || null;
    let standings, events, source;
    if (info && info.auto_calc) {
      const vis = await visSql();
      // ESNZ series config (bestOf/sliding/sources) from the active esnz
      // version; falls back to series_info.best_of when unconfigured.
      // (60s cache — brief staleness after activation is acceptable.)
      const seriesCfg = await loadEsnzSeries();
      const cfg = (seriesCfg || {})[key] || {};
      const isBreeder = cfg.seasonTotal === true;
      // Breeder (Annex 11 §2-4): season total over ALL series classes except
      // Stallion/Mare/8YO, grouped by recorded breeder. NZ-bred approximated
      // by breeder presence (explicit §2.1 rule); country refinement later.
      const excl = Array.isArray(cfg.excludeSeries) ? cfg.excludeSeries : [];
      const keys = Array.isArray(cfg.sources) && cfg.sources.length ? cfg.sources : [key];
      const { rows } = isBreeder ? await pool.query(
        `SELECT h.breeder AS breeder, e.name AS event, e.id AS event_id,
           MIN(c.class_date) AS event_date, SUM(rr.points)::INT AS pts, COUNT(*)::INT AS rounds
         FROM round_results rr
         JOIN classes c ON c.id = rr.class_id
         JOIN events e ON e.id = rr.event_id
         JOIN horses h ON h.id = rr.horse_id
         WHERE c.series_key IS NOT NULL AND NOT (c.series_key = ANY($1))
           AND h.breeder IS NOT NULL AND h.breeder <> '' AND ${vis}
           AND ($2::TEXT IS NULL OR e.season = $2)
         GROUP BY h.breeder, e.name, e.id`, [excl, season])
      : await pool.query(
        `SELECT r.name AS rider, h.name AS horse, e.name AS event, e.id AS event_id,
           c.id AS class_id, c.name AS class_name,
           MIN(c.class_date) AS event_date, SUM(rr.points)::INT AS pts, COUNT(*)::INT AS rounds,
           MIN(rr.finish_place) FILTER (WHERE rr.points > 0) AS place,
           MIN(r.id::TEXT)::UUID AS rider_id, MIN(r.slug) AS rider_slug,
           MIN(h.id::TEXT)::UUID AS horse_id, MIN(h.slug) AS horse_slug
         FROM round_results rr
         JOIN classes c ON c.id = rr.class_id
         JOIN events e ON e.id = rr.event_id
         JOIN riders r ON r.id = rr.rider_id
         JOIN horses h ON h.id = rr.horse_id
         WHERE c.series_key = ANY($1) AND ${vis}
           AND ($2::TEXT IS NULL OR e.season = $2)
         GROUP BY r.name, h.name, e.name, e.id, c.id, c.name`, [keys, season]);
      // Charles rule: the best-N limit applies to competition ROUNDS, so
      // each class is its own score (first round + jump-off are never split).
      const roundLabel = (row) => `${row.event} — ${row.class_name}`;
      // byRider (FEI World Cup league): one standing per rider, best-N taken
      // across all their horses. Otherwise per rider × horse combination.
      const byRider = !isBreeder && cfg.byRider === true;
      const byCombo = {};
      for (const row of rows) {
        const k = isBreeder ? `breeder||${row.breeder}` : byRider ? `rider||${row.rider}` : `${row.rider}||${row.horse}`;
        (byCombo[k] ||= (isBreeder ? { breeder: row.breeder, events: {}, rounds: 0 }
          : { rider: row.rider, horse: row.horse,
              rider_id: row.rider_id, rider_slug: row.rider_slug,
              horse_id: row.horse_id, horse_slug: row.horse_slug,
              events: {}, rounds: 0 }));
        const rk = isBreeder ? row.event : roundLabel(row);
        byCombo[k].events[rk] = (byCombo[k].events[rk] || 0) + row.pts;
        byCombo[k].rounds += row.rounds;
        if (byRider && byCombo[k].horse !== row.horse) mergeRiderHorse(byCombo[k], row);
        if (byRider && row.place) (byCombo[k].places ||= []).push(Number(row.place));
      }
      const n = (() => {
        if (cfg && (cfg.bestOf || cfg.sliding || cfg.seasonTotal)) {
          if (cfg.seasonTotal) return null; // breeder: count everything
          const held = new Set(rows.map((r) => r.class_id)).size;
          return seriesCountFor(cfg, held);
        }
        return info.best_of || null;
      })();
      standings = Object.values(byCombo).map((c) => {
        const scores = Object.values(c.events).sort((a, b) => b - a);
        const counted = n ? scores.slice(0, n) : scores;
        return { ...c, total: counted.reduce((s, v) => s + v, 0),
          dropped: scores.length - counted.length,
          dropped_pts: scores.slice(counted.length).reduce((s, v) => s + v, 0) };
      }).sort((a, b) => b.total - a.total || (byRider ? placingsTieBreak(a.places, b.places) : 0))
        .map(({ places, ...c }, i) => ({ ...c, rank: i + 1 }));
      const evMap = {};
      for (const row of rows) {
        (evMap[row.event] ||= { event: row.event, event_id: row.event_id, date: row.event_date, combos: 0 });
        evMap[row.event].combos += 1;
      }
      const today = new Date().toISOString().slice(0, 10);
      events = Object.values(evMap)
        .map((e) => ({ ...e, completed: (e.date || '') < today }))
        .sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1);
      // Matrix columns: one per competition round (Charles: the limit
      // applies to rounds, not events). Breeder mode keeps event columns.
      const roundSeen = new Map();
      for (const row of rows) {
        const lbl = isBreeder ? row.event : roundLabel(row);
        if (!roundSeen.has(lbl) || String(row.event_date || '') < String(roundSeen.get(lbl) || '')) {
          roundSeen.set(lbl, row.event_date || null);
        }
      }
      var roundLabels = [...roundSeen.entries()]
        .sort((a, b) => String(a[1] || '') < String(b[1] || '') ? -1 : 1)
        .map(([lbl]) => lbl);
      source = 'independent';
    } else {
      const { rows } = await pool.query(
        `SELECT rider_name, horse_name, total_points, points,
           (SELECT COUNT(*) FROM jsonb_each_text(points) WHERE NULLIF(value, '') IS NOT NULL)::INT AS shows,
           RANK() OVER (ORDER BY total_points DESC)::INT AS rank
         FROM series_standings WHERE series_key = $1 ORDER BY total_points DESC`, [key]);
      standings = rows.map((r) => ({
        rider: r.rider_name, horse: r.horse_name, events: r.points || {},
        total: Number(r.total_points), rank: Number(r.rank), shows: Number(r.shows),
      }));
      const labels = [...new Set(standings.flatMap((c) => Object.keys(c.events || {})))];
      events = labels.map((event) => ({ event, event_id: null, date: null, combos: null, completed: null }));
      source = info && info.is_official ? 'official' : 'independent';
    }
    const lastCalc = info?.calculated_at
      || (await pool.query('SELECT MAX(imported_at) AS m FROM series_standings WHERE series_key = $1', [key])).rows[0]?.m
      || null;
    res.json({ data: { key, info, standings, events, rounds: typeof roundLabels !== 'undefined' ? roundLabels : [], source, last_calculated: lastCalc } });
  }));

  // ---- Series scoring rounds: one row per class for a rider (all horses)
  // or a single rider × horse combo (powers the watchlist-style drill-down:
  // class, event, height, horse, series pts, placing — no fault columns).
  // GET /series/:key/rounds?rider_id=[&horse_id=] (calculated series; a
  //   horse_id alone gives the horse's rounds with every rider, &season= limits)
  //   | ?rider=[&horse=] (official/imported series, event-level rows)
  app.get('/series/:key/rounds', asyncH(async (req, res) => {
    const key = req.params.key;
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const info = (await pool.query('SELECT * FROM series_info WHERE series_key = $1', [key])).rows[0] || null;
    if (info && info.auto_calc) {
      const { rider_id, horse_id } = req.query;
      if (rider_id !== undefined && !UUID_RE.test(String(rider_id))) {
        return res.status(400).json({ error: 'bad rider_id' });
      }
      if (horse_id !== undefined && !UUID_RE.test(String(horse_id))) {
        return res.status(400).json({ error: 'bad horse_id' });
      }
      if (!rider_id && !horse_id) return res.status(400).json({ error: 'need {rider_id} or {horse_id}' });
      const vis = await visSql();
      const cfg = ((await loadEsnzSeries()) || {})[key] || {};
      const keys = Array.isArray(cfg.sources) && cfg.sources.length ? cfg.sources : [key];
      const { rows } = await pool.query(
        `SELECT e.name AS event, e.id AS event_id,
            e.tier, e.event_kind, COALESCE(c.class_date, e.date_start) AS class_date,
            c.name AS class,
            COALESCE(rr.height_cm, c.height_cm) AS height_cm,
            h.name AS horse, h.id AS horse_id,
            r.name AS rider, r.id AS rider_id,
            rr.finish_place AS place, rr.points AS pts,
            rr.total_faults, rr.clear_round, rr.jumpoff_faults, rr.round2_faults,
            rr.status AS status,
            rr.nominated_auto AS nominated_auto,
            rr.nominated_manual AS nominated_manual
          FROM round_results rr
          JOIN classes c ON c.id = rr.class_id
          JOIN events e ON e.id = rr.event_id
          JOIN horses h ON h.id = rr.horse_id
          JOIN riders r ON r.id = rr.rider_id
          WHERE c.series_key = ANY($1)
            AND ($2::UUID IS NULL OR rr.rider_id = $2)
            AND ($3::UUID IS NULL OR rr.horse_id = $3) AND ${vis}
            AND ($4::TEXT IS NULL OR e.season = $4)
          ORDER BY e.name, c.name`,
        [keys, rider_id ? String(rider_id) : null, horse_id ? String(horse_id) : null, seasonParam(req)]);
      // Plain-English reason for scoreless rounds (saves "why 0 pts?" questions).
      for (const r of rows) {
        r.note = (Number(r.pts) || 0) > 0 ? null
          : r.status && r.status !== 'finished' ? r.status
          : r.nominated_manual === false || (r.nominated_manual == null && r.nominated_auto === false) ? 'not nominated'
          : 'no points';
      }
      return res.json({ data: { key, source: 'independent', rows } });
    }
    const { rider, horse } = req.query;
    if (!String(rider || '').trim()) {
      return res.status(400).json({ error: 'need {rider}' });
    }
    const params = [key, String(rider).trim()];
    let extra = '';
    if (String(horse || '').trim()) {
      params.push(String(horse).trim());
      extra = `AND horse_name = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT rider_name AS rider, horse_name AS horse, points FROM series_standings
        WHERE series_key = $1 AND rider_name = $2 ${extra}`,
      params);
    const out = [];
    for (const r of rows) {
      for (const [event, v] of Object.entries(r.points || {})) {
        if (v === null || v === '' || v === undefined) continue;
        out.push({ event, event_id: null, class: null, height_cm: null, horse: r.horse, horse_id: null, place: null, pts: Number(v) || 0 });
      }
    }
    res.json({ data: { key, source: info && info.is_official ? 'official' : 'independent', rows: out } });
  }));
};
module.exports.placingsTieBreak = placingsTieBreak;
