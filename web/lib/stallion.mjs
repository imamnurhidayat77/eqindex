// Helpers for the stallion profile (app/stallions/[name]/page.jsx).

// Same height bands as the stallion directory (api /stallions):
// under 1.20m, 1.20 to under 1.30m, 1.30m and up.
export const HEIGHT_BANDS = [
  { key: 'u120', label: 'Under 1.20m', min: 0, max: 120 },
  { key: '120', label: '1.20m – 1.25m', min: 120, max: 130 },
  { key: 'a130', label: '1.30m and up', min: 130, max: Infinity },
];

// heights: [{ height_cm, starts, clears, wins }] -> one row per band.
export function heightBands(heights) {
  return HEIGHT_BANDS.map((b) => {
    const rows = heights.filter((h) => h.height_cm >= b.min && h.height_cm < b.max);
    const starts = rows.reduce((t, h) => t + Number(h.starts || 0), 0);
    const clears = rows.reduce((t, h) => t + Number(h.clears || 0), 0);
    const wins = rows.reduce((t, h) => t + Number(h.wins || 0), 0);
    return { key: b.key, label: b.label, starts, clears, wins, clear_pct: starts ? (100 * clears) / starts : null };
  });
}

export const fmtPct = (v, digits = 1) => (v === null || v === undefined || v === '' ? '—' : `${Number(v).toFixed(digits)}%`);

export const fmtHeight = (cm) => (cm ? `${(cm / 100).toFixed(2)}m` : '—');
