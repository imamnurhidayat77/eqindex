// Model B rating maths for the admin editor: a client-side mirror of
// modelb_round_calc (db/migrations/125_modelb_round_stored.sql) so the
// Rating page can show what one sample round scores, plus the same checks
// the API runs (validateModelb in api/src/routes/scoring.js) so a bad value
// is flagged next to its field before Save. The DB stays the source of truth.

// Charles calculator defaults: MUST match modelb_cfg() in
// db/migrations/047_modelb_config.sql (the DB falls back to the same values).
export const MODELB_DEFAULTS = {
  heightBase: [[80, 10], [85, 12], [90, 14], [95, 17], [100, 20], [105, 24], [110, 28], [115, 33], [120, 40], [125, 47], [130, 56], [135, 66], [140, 80], [145, 95], [150, 112], [155, 132], [160, 155]],
  lowHeight: { fromCm: 60, base: 6, perCm: 0.2 },
  faults: { 0: 1, 1: 0.9, 2: 0.82, 3: 0.75, 4: 0.68, 5: 0.6, 6: 0.52, 7: 0.45, 8: 0.38, 9: 0.33, 10: 0.29, 11: 0.27, 12: 0.25, 13: 0.22, 14: 0.2, 15: 0.17, 16: 0.15, over16: 0.10 },
  elimMult: 0.05,
  placeK: 0.4, placeExp: 1.2, fieldMinBonus: 1.15,
  fieldBase: 0.4, fieldFull: 50,
  diffK: 0.5,
  eventProfiles: { HOY: ['hoy'], Finals: ['series_final', 'national_championship', 'islands'], PremierTiers: ['Premier'] },
  eventMult: { HOY: 1.15, Finals: 1.0, Premier: 0.85, Other: 0.7 },
  dcBonus: 1.1,
  classTypeMult: { Speed: 0.9, 'Faults into Time': 0.9 },
  bestN: 12,
  rankWindows: { horse: { last: 10, drop: 3, min: 10 }, rider: { last: 20, drop: 5, min: 20 } },
};

// The weights the editor shows: the draft's own, else the DB defaults.
// rankWindows came later (049), so older versions may not carry it.
export function effectiveModelb(draft) {
  const m = draft?.modelb || MODELB_DEFAULTS;
  return m.rankWindows ? m : { ...m, rankWindows: MODELB_DEFAULTS.rankWindows };
}

export const FAULT_STEPS = Array.from({ length: 17 }, (_, i) => String(i));

// Event kinds and tiers the DB allows (040_esnz_scoring.sql, 030_esnz_calendar.sql).
export const EVENT_KINDS = [
  ['regular', 'Regular show'],
  ['hoy', 'Horse of the Year'],
  ['series_final', 'Series final'],
  ['national_championship', 'National championship'],
  ['islands', 'Island championship'],
  ['national_young_horse', 'National young horse'],
];
export const EVENT_TIERS = [['Grand Prix', 'Grand Prix'], ['Premier', 'Premier'], ['No Series', 'No series']];
// Class formats (022_search_compare.sql) plus the calculator's own names.
export const CLASS_FORMATS = ['Two-phase', 'Jump-off', 'Speed', 'Power & Speed', 'Faults into Time'];

const isNum = (v) => v !== null && v !== '' && Number.isFinite(Number(v));

// Base points for a fence height: the highest table row at or below it,
// else the straight-line extension for low fences.
export function heightPoints(mb, cm) {
  const rows = [...(mb.heightBase || [])].sort((a, b) => a[0] - b[0]);
  let hit = null;
  for (const [h, pts] of rows) if (h <= cm) hit = pts;
  if (hit !== null) return hit;
  const lh = mb.lowHeight || {};
  return lh.base + (cm - lh.fromCm) * lh.perCm;
}

// Which event profile an event falls in, same order as the SQL CASE.
export function eventProfile(mb, kind, tier) {
  const ep = mb.eventProfiles || {};
  if ((ep.HOY || []).includes(kind)) return 'HOY';
  if ((ep.Finals || []).includes(kind)) return 'Finals';
  if ((ep.PremierTiers || []).includes(tier)) return 'Premier';
  return 'Other';
}

// One round's points, step by step. r: { heightCm, faults, eliminated,
// place, starters, clearRate (0..1), eventKind, tier, format, doubleClear }.
export function roundBreakdown(mb, r) {
  const field = r.starters;
  const faultMult = r.eliminated
    ? mb.elimMult
    : mb.faults?.[r.faults <= 16 ? String(Math.max(0, Math.trunc(r.faults))) : 'over16'];
  const placeMult = !field || field <= 1
    ? mb.fieldMinBonus
    : !r.place ? 1
      : 1 + mb.placeK * Math.pow((field - Math.min(r.place, field)) / (field - 1), mb.placeExp);
  const fieldMult = mb.fieldBase + (1 - mb.fieldBase) * Math.min(1, Math.log(Math.max(field || 2, 2)) / Math.log(mb.fieldFull));
  const diffMult = 1 + mb.diffK * (0.5 - (r.clearRate ?? 0.5));
  const profile = eventProfile(mb, r.eventKind, r.tier);
  const eventMult = mb.eventMult?.[profile];
  const classMult = mb.classTypeMult?.[r.format] ?? 1;
  const dcMult = r.doubleClear && !r.eliminated && r.faults === 0 ? mb.dcBonus : 1;
  const base = heightPoints(mb, r.heightCm);
  const steps = [
    { key: 'base', value: base },
    { key: 'faults', value: faultMult },
    { key: 'place', value: placeMult },
    { key: 'field', value: fieldMult },
    { key: 'difficulty', value: diffMult },
    { key: 'event', value: eventMult, profile },
    { key: 'format', value: classMult },
    { key: 'doubleClear', value: dcMult },
  ];
  const total = steps.reduce((acc, s) => acc * Number(s.value), 1);
  return { steps, total: Number.isFinite(total) ? Math.round(total * 10) / 10 : null };
}

// Field-level problems, keyed by a path the editor puts next to the field.
// Same rules as the API plus the ones that make the maths meaningless.
export function modelbProblems(mb) {
  const out = {};
  const need = (path, v, { min, integer = false, label = 'a number' } = {}) => {
    if (!isNum(v)) out[path] = `Enter ${label}.`;
    else if (integer && !Number.isInteger(Number(v))) out[path] = 'Enter a whole number.';
    else if (min !== undefined && Number(v) < min) out[path] = `Must be ${min} or more.`;
  };
  const rows = mb.heightBase || [];
  if (!rows.length) out.heightBase = 'Add at least one height.';
  rows.forEach(([h, p], i) => {
    need(`heightBase.${i}.0`, h, { min: 0 });
    need(`heightBase.${i}.1`, p, { min: 0 });
  });
  const seen = new Set();
  rows.forEach(([h], i) => {
    if (isNum(h) && seen.has(Number(h))) out[`heightBase.${i}.0`] = 'This height is already in the table.';
    seen.add(Number(h));
  });
  for (const k of ['fromCm', 'base', 'perCm']) need(`lowHeight.${k}`, mb.lowHeight?.[k]);
  for (const k of [...FAULT_STEPS, 'over16']) need(`faults.${k}`, mb.faults?.[k], { min: 0 });
  need('elimMult', mb.elimMult, { min: 0 });
  need('placeK', mb.placeK, { min: 0 });
  need('placeExp', mb.placeExp, { min: 0.1 });
  need('fieldMinBonus', mb.fieldMinBonus, { min: 0 });
  need('fieldBase', mb.fieldBase, { min: 0 });
  if (isNum(mb.fieldBase) && Number(mb.fieldBase) > 1) out.fieldBase = 'Must be between 0 and 1.';
  need('fieldFull', mb.fieldFull, { min: 2, integer: true });
  need('diffK', mb.diffK, { min: 0 });
  need('dcBonus', mb.dcBonus, { min: 0 });
  need('bestN', mb.bestN, { min: 1, integer: true });
  for (const k of ['HOY', 'Finals', 'Premier', 'Other']) need(`eventMult.${k}`, mb.eventMult?.[k], { min: 0 });
  for (const [k, v] of Object.entries(mb.classTypeMult || {})) need(`classTypeMult.${k}`, v, { min: 0 });
  for (const who of ['horse', 'rider']) {
    const w = mb.rankWindows?.[who] || {};
    need(`rankWindows.${who}.last`, w.last, { min: 1, integer: true });
    need(`rankWindows.${who}.drop`, w.drop, { min: 0, integer: true });
    need(`rankWindows.${who}.min`, w.min, { min: 1, integer: true });
    if (isNum(w.drop) && isNum(w.last) && Number(w.drop) >= Number(w.last)) {
      out[`rankWindows.${who}.drop`] = 'Must be fewer than the rounds looked at.';
    }
  }
  return out;
}

// "×1.15" reads as maths; admins think in percent. 1.15 -> "+15%", 0.7 -> "−30%".
export function pctChange(mult) {
  if (!isNum(mult)) return '';
  const p = Math.round((Number(mult) - 1) * 1000) / 10;
  if (p === 0) return 'no change';
  return p > 0 ? `+${p}%` : `−${Math.abs(p)}%`;
}

// Share of points kept: 0.82 -> "82%".
export function pctKept(mult) {
  if (!isNum(mult)) return '';
  return `${Math.round(Number(mult) * 1000) / 10}%`;
}
