// Rider and horse profiles: which season to show, that season's numbers,
// the profile's places in each series and the plain-English rules behind
// every series point. Pure, unit-tested (lib/__tests__/profile-season.test.mjs).
import { groupByHorse, groupByRider, HORSE_RANKED_SERIES } from './series-standings.mjs';

export const ALL_SEASONS = 'all';
const SEASON_KEY_RE = /^\d{4}-\d{4}$/;
const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// ?season= wins when the profile has rounds in it, else the newest season
// it has rounds in. No seasons at all (or an older API) shows everything.
export function pickSeason(seasons, wanted) {
  if (wanted === ALL_SEASONS) return ALL_SEASONS;
  const keys = (seasons || []).map((s) => s.key);
  return keys.includes(wanted) ? wanted : keys[0] || ALL_SEASONS;
}

// Loads the profile for the season to show. The first request asks for the
// wanted (or current) season; a second one is made only when the horse or
// rider has no rounds in it. fetchProfile(seasonKeyOrNull) -> API JSON.
export async function loadSeasonProfile(fetchProfile, requested, currentKey) {
  const wanted = requested === ALL_SEASONS ? ALL_SEASONS
    : SEASON_KEY_RE.test(requested || '') ? requested : currentKey || ALL_SEASONS;
  const first = await fetchProfile(wanted === ALL_SEASONS ? null : wanted);
  if (!first) return null;
  if (!Array.isArray(first.seasons)) return { ...first, season: ALL_SEASONS, seasons: [] };
  const season = pickSeason(first.seasons, wanted);
  if ((first.season || ALL_SEASONS) === season) return { ...first, season };
  const again = await fetchProfile(season === ALL_SEASONS ? null : season);
  return again ? { ...again, season } : null;
}

// Headline numbers for one season, from that season's rounds (same rules
// as the API's horse_stats / rider_stats views).
export function seasonStats(history) {
  const rows = history || [];
  const faults = rows.map((r) => n(r.total_faults)).filter((v) => v !== null);
  const places = rows.map((r) => n(r.finish_place)).filter((p) => p >= 1);
  return {
    starts: rows.length,
    clear_pct: rows.length ? (100 * rows.filter((r) => r.clear_round).length) / rows.length : 0,
    avg_faults: faults.length ? faults.reduce((t, v) => t + v, 0) / faults.length : 0,
    wins: places.filter((p) => p === 1).length,
    horses_ridden: new Set(rows.map((r) => r.horse_id).filter(Boolean)).size,
    best_place: places.length ? Math.min(...places) : null,
  };
}

// Series the profile scored in this season, from its rounds' class tags.
export const profileSeriesKeys = (history) =>
  [...new Set((history || []).map((r) => r.series_key).filter(Boolean))].sort();

// The profile's places in one series, with the same # the series page shows.
// Young horse series rank the horse, the rest rank the rider, so a rider
// page lists its horses' places in young horse series and a horse page
// lists its riders' places in the others.
export function seriesPositions({ seriesKey, standings, profile, id, history }) {
  const byHorse = HORSE_RANKED_SERIES.has(seriesKey);
  const table = byHorse ? groupByHorse(standings) : groupByRider(standings);
  const partnerCol = profile === 'rider' ? 'horse_id' : 'rider_id';
  const ownKind = (profile === 'horse') === byHorse;
  const ids = ownKind ? [id] : [...new Set((history || [])
    .filter((r) => r.series_key === seriesKey).map((r) => r[partnerCol]).filter(Boolean))];
  return table
    .map((g, i) => ({ g, rank: i + 1 }))
    .filter(({ g }) => ids.includes(byHorse ? g.h?.id : g.rd?.id))
    .map(({ g, rank }) => ({
      seriesKey, rank, of: table.length, total: g.total, by: byHorse ? 'horse' : 'rider',
      id: byHorse ? g.h.id : g.rd.id,
      name: byHorse ? g.horse : g.rider,
      slug: byHorse ? g.h.horse_slug : g.rd.rider_slug,
      own: ownKind,
      // dropped rounds per combination, for the breakdown
      drops: (byHorse ? g.riders : g.horses).map((x) => ({
        id: byHorse ? x.rd?.id : x.h?.id, name: byHorse ? x.rider : x.horse, dropped: Number(x.dropped) || 0,
      })),
    }));
}

// Flags each round as counted or dropped: in every combination the lowest
// `dropped` scores fall out (as on the series page). bucketOf(row) names
// the combination; dropsFor(bucket) gives its dropped count.
export function markCounted(rows, bucketOf, dropsFor) {
  const buckets = {};
  for (const r of rows || []) (buckets[bucketOf(r)] ||= []).push(r);
  const out = [];
  for (const [b, list] of Object.entries(buckets)) {
    const ranked = [...list].sort((x, y) => (Number(y.pts) || 0) - (Number(x.pts) || 0));
    const nDrop = Math.min(dropsFor(b) || 0, ranked.length);
    ranked.forEach((r, i) => out.push({ ...r, counted: (Number(r.pts) || 0) > 0 && i < ranked.length - nDrop }));
  }
  return out.sort((x, y) => String(x.class_date || '').localeCompare(String(y.class_date || '')));
}

const MAJOR_KINDS = ['national_championship', 'series_final', 'islands', 'hoy', 'national_young_horse'];
const PLACE_TABLES = ['grand_prix', 'premier'];
const has = (list, text) => (list || []).some((p) => String(text || '').toLowerCase().includes(String(p).toLowerCase()));

// Which points table a series round used. Mirrors the scale choice in
// esnz_recalc_class_with() (migration 128): 'premier' | 'grand_prix' |
// 'series' (own table, e.g. World Cup) | null (clear-round points only).
export function tableFor(row, seriesKey, esnz) {
  const cfg = esnz?.series?.[seriesKey] || {};
  if (Array.isArray(cfg.table)) return 'series';
  let scale = cfg.scale || 'show_rating';
  if (scale === 'show_rating') scale = row.tier === 'Premier' ? 'premier' : esnz?.defaultScale || 'grand_prix';
  for (const o of cfg.scaleOverride || []) {
    if ((o.eventKinds || []).includes(row.event_kind) && (!o.classNameContains || has(o.classNameContains, row.class))) {
      scale = o.scale;
      break;
    }
  }
  if (PLACE_TABLES.includes(scale)) return scale;
  const majors = esnz?.majorKinds || MAJOR_KINDS;
  if (majors.includes(row.event_kind) && PLACE_TABLES.includes(cfg.majorScale)) return cfg.majorScale;
  return null;
}

export function multiplierFor(row, seriesKey, esnz) {
  for (const m of esnz?.series?.[seriesKey]?.multipliers || []) {
    const kinds = m.eventKinds || [];
    if ((!kinds.length || kinds.includes(row.event_kind))
      && (!m.eventNameContains || has(m.eventNameContains, row.event))
      && (!m.classNameContains || has(m.classNameContains, row.class))) return Number(m.mult) || 1;
  }
  return 1;
}

export function clearRoundPoints(seriesKey, esnz) {
  const yh = esnz?.youngHorse || {};
  const cfg = esnz?.series?.[seriesKey] || {};
  if (yh.enabled === false || !((yh.seriesKeys || []).includes(seriesKey) || cfg.clearRound)) return null;
  return { clear: Number(yh.firstClear ?? 4), double: Number(yh.doubleClearTotal ?? 6) };
}

export const TABLE_LABELS = { premier: 'Premier show table', grand_prix: 'Grand Prix show table', series: 'Series table' };

export function pointsTable(name, seriesKey, esnz) {
  if (name === 'series') return esnz?.series?.[seriesKey]?.table || [];
  return esnz?.scales?.[name] || [];
}

const isZero = (v) => v !== null && v !== undefined && v !== '' && Number(v) === 0;
export const ordinal = (p) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = p % 100;
  return `${p}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

// One line on how a round's series points came about. The points shown
// are always the stored ones; this only names the rule behind them.
export function pointsWhy(row, seriesKey, esnz) {
  const pts = Number(row.pts) || 0;
  const cfg = esnz?.series?.[seriesKey] || {};
  if (pts <= 0) {
    if (row.status && row.status !== 'finished') return row.status.charAt(0).toUpperCase() + row.status.slice(1);
    if (row.note === 'not nominated') return 'Not the nominated horse';
    const limit = 'zeroFaultThreshold' in cfg ? cfg.zeroFaultThreshold : esnz?.zeroFaultThreshold;
    if (limit && n(row.total_faults) !== null && n(row.total_faults) >= Number(limit)) return `${limit} or more faults score nothing`;
    if (!row.clear_round && clearRoundPoints(seriesKey, esnz) && !tableFor(row, seriesKey, esnz)) return 'Not clear: only clear rounds score';
    return 'Outside the points';
  }
  const parts = [];
  const clear = clearRoundPoints(seriesKey, esnz);
  if (clear && row.clear_round) {
    const double = isZero(row.jumpoff_faults) || isZero(row.round2_faults);
    parts.push(double ? `Double clear ${clear.double}` : `Clear round ${clear.clear}`);
  }
  const table = tableFor(row, seriesKey, esnz);
  const place = n(row.place);
  const scale = table ? pointsTable(table, seriesKey, esnz) : [];
  if (table && place >= 1 && place <= scale.length) {
    parts.push(`${ordinal(place)} on the ${TABLE_LABELS[table]} = ${scale[place - 1]}`);
  }
  const mult = multiplierFor(row, seriesKey, esnz);
  if (mult !== 1) parts.push(`× ${mult}`);
  return parts.join(', ') || 'Series points';
}

// How many rounds count: bestOf, or the sliding table by rounds held
// (mirrors seriesCountFor in api/src/routes/scoring.js).
export function roundsCounted(seriesKey, esnz, held) {
  const cfg = esnz?.series?.[seriesKey] || {};
  if (Array.isArray(cfg.sliding)) {
    const desc = [...cfg.sliding].sort((a, b) => b[0] - a[0]);
    for (const [h, c] of desc) if (held >= h) return c;
    return Math.min(held, desc.length ? desc[desc.length - 1][1] : 0);
  }
  return Number(cfg.bestOf) > 0 ? Number(cfg.bestOf) : null;
}
