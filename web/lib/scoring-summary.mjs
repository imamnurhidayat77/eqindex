// Plain-English reading of a scoring version (esnz params) for the admin
// Scoring page: division ranges, per-series rules and what changed between
// two versions. Read-only helpers, the engine itself lives in the API/DB.

export const WC_KEY = 'world-cup-series';

export const EVENT_KIND_NAMES = {
  regular: 'regular shows',
  national_championship: 'National Championships',
  series_final: 'series finals',
  islands: 'Island Championships',
  hoy: 'Horse of the Year',
  national_young_horse: 'National Young Horse Championships',
};
const SCALE_NAMES = { grand_prix: 'Grand Prix scale', premier: 'Premier scale' };

export function listJoin(items) {
  const xs = (items || []).filter(Boolean);
  if (xs.length <= 1) return xs[0] || '';
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

const kindNames = (kinds) => listJoin((kinds || []).map((k) => EVENT_KIND_NAMES[k] || k));

export function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

// Matches divisionFor() in api/src/scoring/calc.js: min included, max not.
export function divisionRange(d) {
  if (!d) return '';
  if (d.key === 'world_cup') return 'World Cup classes, any height';
  const hasMin = d.min !== null && d.min !== undefined;
  const hasMax = d.max !== null && d.max !== undefined;
  if (hasMin && hasMax) return `${d.min} to under ${d.max}cm`;
  if (hasMax) return `Under ${d.max}cm`;
  if (hasMin) return `${d.min}cm and up`;
  return 'Any height';
}

// "five-yo-series" -> "5 Year Old Series" when the API has no stored name.
export function seriesName(key, names) {
  if (key === WC_KEY) return 'FEI World Cup NZ League';
  if (names && names[key]) return names[key];
  const words = { five: '5', six: '6', seven: '7', eight: '8', yo: 'Year Old' };
  return String(key || '').split('-').map((w) => words[w] || (w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

function pointsFrom(cfg, ez, names) {
  if (cfg.seasonTotal) return 'Adds up each horse\'s points from the other series';
  if (Array.isArray(cfg.table) && cfg.table.length) {
    return `Own table: ${cfg.table.join(', ')} for 1st to ${ordinal(cfg.table.length)}`;
  }
  const scale = cfg.scale || 'show_rating';
  let out;
  if (scale === 'show_rating') {
    out = `Premier scale at Premier shows, ${SCALE_NAMES[ez.defaultScale || 'grand_prix'] || 'Grand Prix scale'} elsewhere`;
  } else if (scale === 'none') {
    out = cfg.majorScale ? `No placing points, except ${SCALE_NAMES[cfg.majorScale] || cfg.majorScale} at major shows` : 'No placing points';
  } else {
    out = SCALE_NAMES[scale] || scale;
  }
  if (Array.isArray(cfg.sources) && cfg.sources.length) {
    out += `, from ${listJoin(cfg.sources.map((k) => seriesName(k, names)))} classes`;
  }
  return out;
}

function countsHow(cfg) {
  if (cfg.seasonTotal) return 'Whole season';
  if (Array.isArray(cfg.sliding) && cfg.sliding.length) {
    const rows = [...cfg.sliding].sort((a, b) => b[0] - a[0]);
    const [hi, lo] = [rows[0], rows[rows.length - 1]];
    return `Best ${hi[1]} of ${hi[0]} rounds held, sliding down to best ${lo[1]} of ${lo[0]}`;
  }
  if (cfg.bestOf) return `Best ${cfg.bestOf} results`;
  return 'All results';
}

export function describeSeries(key, cfg, ez, names) {
  const c = cfg || {};
  const e = ez || {};
  const extras = [];
  for (const so of c.scaleOverride || []) {
    const cls = (so.classNameContains || []).length ? `, plus classes named "${so.classNameContains.join('", "')}"` : '';
    extras.push(`${SCALE_NAMES[so.scale] || so.scale} at ${kindNames(so.eventKinds)}${cls}`);
  }
  const yh = e.youngHorse || {};
  const youngClear = yh.enabled !== false && (c.clearRound || (yh.seriesKeys || []).includes(key));
  if (youngClear) extras.push(`Clear round points: ${yh.firstClear ?? 4} for a first round clear, ${yh.doubleClearTotal ?? 6} for a double clear`);
  for (const m of c.multipliers || []) {
    const where = (m.eventNameContains || []).length
      ? `events named "${m.eventNameContains.join('", "')}"`
      : kindNames(m.eventKinds);
    extras.push(`Points x${m.mult} at ${where}`);
  }
  if (c.zeroFaultThreshold) extras.push(`No points with ${c.zeroFaultThreshold} or more faults`);
  if (c.byRider) extras.push('Ranked per rider, all their horses together');
  if (c.moveUp) extras.push('Riders placed behind someone\'s second horse move up');
  if ((c.excludeSeries || []).length) extras.push(`Leaves out ${listJoin(c.excludeSeries.map((k) => seriesName(k, names)))}`);
  return { key, name: seriesName(key, names), points: pointsFrom(c, e, names), counts: countsHow(c), extras };
}

export function generalRules(ez) {
  const e = ez || {};
  const out = [e.scope === 'all_classes'
    ? 'Every class earns points on its show\'s scale.'
    : 'Only classes that belong to a series earn series points.'];
  if (e.placesCounted) out.push(`The top ${e.placesCounted} places score.`);
  if (e.zeroFaultThreshold) out.push(`No points with ${e.zeroFaultThreshold} or more faults.`);
  out.push(e.shareEqualPlacings === false ? 'Equal placings do not share points.' : 'Equal placings share their points, rounded half up.');
  if (e.nominationRule !== false) out.push('Only the rider\'s nominated (first) horse earns series points.');
  return out;
}

const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v ?? null;
}
const onOff = (v) => (v === false ? 'off' : 'on');

// What changed from `prev` to `cur`, as short sentences. No prev = first version.
export function rulesChanges(prev, cur, names) {
  if (!prev) return ['First version for this season.'];
  const out = [];
  const p = prev || {};
  const c = cur || {};
  const pd = Object.fromEntries((p.divisions || []).map((d) => [d.key, d]));
  const cd = Object.fromEntries((c.divisions || []).map((d) => [d.key, d]));
  for (const [k, d] of Object.entries(cd)) {
    const o = pd[k];
    if (!o) { out.push(`Added division ${d.label} (${divisionRange(d)}).`); continue; }
    if (o.label !== d.label) out.push(`Division ${o.label} renamed to ${d.label}.`);
    if (o.min !== d.min || o.max !== d.max) out.push(`${d.label} range changed from ${divisionRange(o)} to ${divisionRange(d)}.`);
    if (o.color !== d.color) out.push(`${d.label} colour changed.`);
  }
  for (const [k, d] of Object.entries(pd)) if (!cd[k]) out.push(`Removed division ${d.label}.`);

  const pe = p.esnz || {};
  const ce = c.esnz || {};
  for (const s of ['grand_prix', 'premier']) {
    const a = pe.scales?.[s] || [];
    const b = ce.scales?.[s] || [];
    if (!same(a, b)) out.push(`${SCALE_NAMES[s]} changed from ${a.join(', ')} to ${b.join(', ')}.`);
  }
  if ((pe.scope || 'series_only') !== (ce.scope || 'series_only')) out.push(ce.scope === 'all_classes' ? 'Every class now earns points.' : 'Only series classes earn points now.');
  if (pe.placesCounted !== ce.placesCounted) out.push(`Places that score changed from ${pe.placesCounted} to ${ce.placesCounted}.`);
  if (pe.zeroFaultThreshold !== ce.zeroFaultThreshold) out.push(`No-points fault limit changed from ${pe.zeroFaultThreshold ?? 'off'} to ${ce.zeroFaultThreshold ?? 'off'}.`);
  if (onOff(pe.shareEqualPlacings) !== onOff(ce.shareEqualPlacings)) out.push(`Equal placings sharing points turned ${onOff(ce.shareEqualPlacings)}.`);
  if (onOff(pe.nominationRule) !== onOff(ce.nominationRule)) out.push(`Nominated horse rule turned ${onOff(ce.nominationRule)}.`);
  if (!same(pe.youngHorse, ce.youngHorse)) out.push('Young horse clear round points changed.');

  const ps = pe.series || {};
  const cs = ce.series || {};
  for (const k of Object.keys(cs)) {
    if (!ps[k]) out.push(`Added ${seriesName(k, names)}.`);
    else if (!same(ps[k], cs[k])) out.push(`Changed ${seriesName(k, names)} rules.`);
  }
  for (const k of Object.keys(ps)) if (!cs[k]) out.push(`Removed ${seriesName(k, names)}.`);
  if (!same(p.modelb, c.modelb)) out.push('Rating weights changed.');
  return out.length ? out : ['No rule changes.'];
}
