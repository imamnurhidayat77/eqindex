// Pure helpers for the Season timeline (components/SeasonTimeline.jsx).
// Kept here so the result and grouping rules can be unit tested.

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STATUS_CODES = { eliminated: 'E', retired: 'R', withdrawn: 'W', disqualified: 'DQ' };

const parseDate = (ds) => {
  if (!ds) return null;
  const d = new Date(ds);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const monthKey = (ds) => {
  const d = parseDate(ds);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '';
};

export const monthLabel = (key) => {
  if (!key) return 'Unknown';
  const [y, m] = key.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
};

export const shortDate = (ds) => {
  const d = parseDate(ds);
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : '';
};

const isZero = (v) => v !== null && v !== undefined && v !== '' && Number(v) === 0;

export const isPremier = (r) => r.event_tier === 'Premier' || r.event_tier === 'Grand Prix';
export const isJumpOff = (r) => (r.class_format || '').toLowerCase() === 'jump-off';

// What the symbol shows: a clear (star), a double clear (star with 2),
// faults (gray circle with the number) or a non-finish code (R, E, W, DQ).
export function resultOf(r) {
  if (r.clear_round) {
    return isZero(r.jumpoff_faults) || isZero(r.round2_faults)
      ? { kind: 'double', label: 'Double clear' }
      : { kind: 'clear', label: 'Clear' };
  }
  const faults = r.total_faults === null || r.total_faults === undefined || r.total_faults === ''
    ? null : Number(r.total_faults);
  if (r.status && r.status !== 'finished' && STATUS_CODES[r.status]) {
    const word = r.status.charAt(0).toUpperCase() + r.status.slice(1);
    return { kind: 'status', code: STATUS_CODES[r.status], label: word };
  }
  if (faults === null) return { kind: 'none', code: '–', label: 'No result' };
  return { kind: 'faults', code: String(faults), label: `${faults} fault${faults === 1 ? '' : 's'}` };
}

export const placeLabel = (r) => (r.finish_place === null || r.finish_place === undefined ? '–' : String(r.finish_place));

export const heightLabel = (r) => (r.height_cm ? (Number(r.height_cm) / 100).toFixed(2) : '–');

// Consecutive rounds in the same month share one header and one separator.
export function monthGroups(rounds) {
  const groups = [];
  rounds.forEach((r, i) => {
    const key = monthKey(r.class_date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.count += 1;
    else groups.push({ key, label: key ? MONTHS[Number(key.slice(5)) - 1] : '—', start: i, count: 1 });
  });
  return groups;
}

// The partner row (rider on a horse page, horse on a rider page) only
// earns its space when more than one partner appears.
export function hasSeveralPartners(rounds, partnerKey) {
  const names = new Set(rounds.map((r) => String(r[partnerKey] || '').trim().toLowerCase()).filter(Boolean));
  return names.size > 1;
}

// Y position (0 = top, 1 = bottom) of each round's height for the trend line.
// Rounds without a height get null and break the line.
export function heightTrend(rounds) {
  const heights = rounds.map((r) => (r.height_cm ? Number(r.height_cm) : null));
  const known = heights.filter((h) => h !== null);
  if (known.length < 2) return heights.map(() => null);
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  return heights.map((h) => (h === null ? null : hi === lo ? 0.5 : 1 - (h - lo) / (hi - lo)));
}
