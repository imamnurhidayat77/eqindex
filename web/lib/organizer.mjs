// Organiser console helpers (show workspace): programme grouping, entry
// filters, CSV export. Rules (checklist, permissions) live in the API
// (api/src/lib/organiserShow.js, lib/liveAccess.js); this file only shapes data.

// Lifecycle tabs, in the order of ESNZ spec 6.1.
export const SHOW_TABS = [
  ['overview', 'Overview'], ['build', 'Build'], ['entries', 'Entries'], ['communications', 'Communications'],
  ['run', 'Run event'], ['results', 'Results'], ['finance', 'Finance'], ['close', 'Close'],
];
export const STATE_LABEL = { draft: 'Draft', published: 'Published', hidden: 'Hidden by EQIndex', closed: 'Closed' };
export const ROLE_LABEL = { scorer: 'Scorer', verifier: 'Verifier', entries: 'Entry secretary' };
export const METHOD_LABEL = { stripe: 'Card (online)', cash: 'Cash', bank: 'Bank transfer', free: 'Free' };

// Classes -> [{ day, rings: [{ ring, classes }] }] in schedule order.
export function programme(classes) {
  const days = new Map();
  for (const c of classes || []) {
    if (!days.has(c.class_date)) days.set(c.class_date, new Map());
    const rings = days.get(c.class_date);
    const ring = c.ring || 'Main arena';
    if (!rings.has(ring)) rings.set(ring, []);
    rings.get(ring).push(c);
  }
  const byTime = (a, b) => String(a.starts_at || '99').localeCompare(String(b.starts_at || '99')) || (a.class_no ?? 999) - (b.class_no ?? 999);
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, rings]) => ({
    day, rings: [...rings].sort(([a], [b]) => a.localeCompare(b)).map(([ring, list]) => ({ ring, classes: [...list].sort(byTime) })),
  }));
}

// Entry list filter: all | paid | unpaid | office | cancelled, plus a search on names, email and ref.
export function filterEntries(orders, filter = 'all', q = '') {
  const t = String(q).trim().toLowerCase();
  return (orders || []).filter((o) => {
    if (filter === 'paid' && o.status !== 'paid') return false;
    if (filter === 'unpaid' && o.status !== 'pending') return false;
    if (filter === 'cancelled' && o.status !== 'cancelled') return false;
    if (filter === 'office' && o.source !== 'office') return false;
    if (!t) return true;
    return [o.rider_name, o.horse_name, o.email, o.ref].some((v) => String(v || '').toLowerCase().includes(t));
  });
}

export function entryCounts(orders) {
  const c = { all: 0, paid: 0, unpaid: 0, office: 0, cancelled: 0 };
  for (const o of orders || []) {
    c.all += 1;
    if (o.status === 'paid') c.paid += 1;
    if (o.status === 'pending') c.unpaid += 1;
    if (o.status === 'cancelled') c.cancelled += 1;
    if (o.source === 'office') c.office += 1;
  }
  return c;
}

// The first unfinished step, for "What's next".
export const nextStep = (steps) => (steps || []).find((s) => !s.done) || null;

// CSV with a header row. Cells starting with = + - @ are prefixed with ' so a
// spreadsheet never runs them as formulas (rider names come from the public).
export function toCsv(columns, rows) {
  const cell = (v) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return [columns.map(([, label]) => cell(label)).join(','), ...rows.map((r) => columns.map(([key]) => cell(typeof key === 'function' ? key(r) : r[key])).join(','))].join('\r\n');
}

// Plain amount for books and dashboards: 0 is NZ$0.00, never "Free".
export const nzd = (cents) => `NZ$${((Number(cents) || 0) / 100).toFixed(2)}`;

export const csvName =(...parts) => `${parts.filter(Boolean).join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.csv`;
