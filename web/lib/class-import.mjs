// Programme import for the organiser console: a CSV template organisers can
// fill in (Excel, Numbers, Google Sheets) and a parser that turns it into
// POST /classes bodies, with a plain error per row before anything is saved.
// The API checks every class again (api/src/lib/liveScoring.js cleanClass).

export const CLASS_COLUMNS = [
  ['day', 'Day'], ['ring', 'Ring'], ['class_no', 'Class no'], ['name', 'Class name'], ['height_cm', 'Height cm'],
  ['format', 'Format'], ['starts_at', 'Start time'], ['interval_seconds', 'Seconds per rider'],
  ['entry_fee', 'Entry fee NZD'], ['max_entries', 'Place limit'], ['online', 'Online entry'], ['series', 'Series'],
  ['sponsor', 'Sponsor'],
];
export const MAX_IMPORT_ROWS = 300;
const DEFAULT_INTERVAL = 120;
const FORMAT_WORDS = {
  none: 'none', 'one round': 'none', 'single round': 'none', speed: 'none', '': 'none',
  jump_off: 'jump_off', 'jump-off': 'jump_off', 'jump off': 'jump_off', jumpoff: 'jump_off',
  two_phase: 'two_phase', 'two-phase': 'two_phase', 'two phase': 'two_phase', '2 phase': 'two_phase',
};

// RFC 4180 CSV (quotes, doubled quotes, newlines in quotes). A ; separated
// file (Excel in some locales) is read too.
export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0];
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (start, n) => iso(new Date(Date.parse(`${start}T00:00:00Z`) + n * 86400000));

// "2027-01-22", "22/01/2027", or "1" / "Day 2" counted from the show's first day.
export function readDay(value, show) {
  const t = String(value || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let day = null;
  if (m) day = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  else if ((m = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/))) day = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  else if ((m = t.match(/^(?:day\s*)?(\d{1,2})$/i)) && show?.date_start) day = addDays(show.date_start, Number(m[1]) - 1);
  if (!day || Number.isNaN(Date.parse(`${day}T00:00:00Z`)) || iso(new Date(`${day}T00:00:00Z`)) !== day) return { error: 'Day must be a date like 2027-01-22 or 22/01/2027, or Day 1' };
  if (show?.date_start && (day < show.date_start || day > (show.date_end || show.date_start))) return { error: `Day ${day} is outside the show dates` };
  return { day };
}

function readTime(value) {
  const m = String(value || '').trim().match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function readWhole(value, label, min, max) {
  const t = String(value ?? '').trim();
  if (!t) return { value: null };
  const n = Number(t);
  if (!Number.isInteger(n) || n < min || n > max) return { error: `${label} must be a whole number from ${min} to ${max}` };
  return { value: n };
}

// Header row decides the columns, by label or key, in any order.
function columnIndex(header) {
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const idx = {};
  header.forEach((h, i) => {
    const n = norm(h);
    const col = CLASS_COLUMNS.find(([key, label]) => norm(label) === n || norm(key) === n);
    if (col && idx[col[0]] === undefined) idx[col[0]] = i;
  });
  return idx;
}

// Series cell: blank = guess from the class name, No/None = not a series
// class, else a series name or key from the list.
export function readSeries(value, series = []) {
  const t = String(value || '').trim();
  if (!t) return { key: '' };
  if (/^(no|none|not series|n)$/i.test(t)) return { key: 'none' };
  const low = t.toLowerCase();
  const hit = series.find((x) => x.key === low || x.name.toLowerCase() === low);
  return hit ? { key: hit.key } : { error: `Unknown series "${t.slice(0, 40)}". Use a series name from EQIndex, No, or leave it empty` };
}

// -> { rows: [{ line, name, body, errors }], error } where body is ready for POST /classes (minus event_id).
// sponsors: the show's sponsor library; a Sponsor cell must name one of them.
export function readClassCsv(text, show, series = [], sponsors = []) {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], error: 'The file has no classes. Keep the header row and add one class per row.' };
  const idx = columnIndex(table[0]);
  const missing = ['day', 'name', 'starts_at'].filter((k) => idx[k] === undefined);
  if (missing.length) return { rows: [], error: `Missing columns: ${missing.map((k) => CLASS_COLUMNS.find(([c]) => c === k)[1]).join(', ')}. Start from the template.` };
  if (table.length - 1 > MAX_IMPORT_ROWS) return { rows: [], error: `At most ${MAX_IMPORT_ROWS} classes per file.` };
  const rows = table.slice(1).map((cells, i) => {
    const get = (k) => (idx[k] === undefined ? '' : String(cells[idx[k]] ?? '').trim());
    const errors = [];
    const name = get('name');
    if (!name) errors.push('Class name is empty');
    else if (name.length > 200) errors.push('Class name is longer than 200 characters');
    const { day, error: dayError } = readDay(get('day'), show);
    if (dayError) errors.push(dayError);
    const startsAt = readTime(get('starts_at'));
    if (!startsAt) errors.push('Start time must be like 09:30 (24 hour)');
    const format = FORMAT_WORDS[get('format').toLowerCase()];
    if (!format) errors.push('Format must be One round, Jump-off or Two-phase');
    const height = readWhole(get('height_cm'), 'Height', 50, 200);
    const classNo = readWhole(get('class_no'), 'Class no', 1, 999);
    const interval = readWhole(get('interval_seconds'), 'Seconds per rider', 15, 1800);
    const limit = readWhole(get('max_entries'), 'Place limit', 1, 500);
    for (const r of [height, classNo, interval, limit]) if (r.error) errors.push(r.error);
    const feeText = get('entry_fee').replace(/^NZ\$|^\$/i, '');
    const fee = feeText ? Number(feeText) : null;
    if (feeText && !(Number.isFinite(fee) && fee >= 0)) errors.push('Entry fee must be an amount like 45');
    const online = get('online').toLowerCase();
    if (online && !['yes', 'no', 'y', 'n', 'true', 'false'].includes(online)) errors.push('Online entry must be Yes or No');
    const seriesCell = readSeries(get('series'), series);
    if (seriesCell.error) errors.push(seriesCell.error);
    const sponsorName = get('sponsor');
    const key = sponsorName.toLowerCase().replace(/\s+/g, ' ');
    const sponsor = key ? sponsors.find((x) => x.name.toLowerCase().replace(/\s+/g, ' ') === key) : null;
    if (key && !sponsor) errors.push(`Unknown sponsor "${sponsorName.slice(0, 40)}". Add it under Sponsors first, or leave it empty`);
    const ring = get('ring');
    if (ring.length > 60) errors.push('Ring is longer than 60 characters');
    const feeCents = fee === null || Number.isNaN(fee) ? null : Math.round(fee * 100);
    return {
      line: i + 2,
      name,
      errors,
      body: {
        name, class_date: day, ring: ring || null, class_no: classNo.value, height_cm: height.value, format,
        starts_at: startsAt, interval_seconds: interval.value ?? DEFAULT_INTERVAL, entry_fee_cents: feeCents,
        max_entries: limit.value, entries_open: feeCents !== null && !['no', 'n', 'false'].includes(online),
        series_key: seriesCell.key ?? '',
        sponsor_id: sponsor ? sponsor.id : null,
      },
    };
  });
  return { rows, error: '' };
}

// The downloadable template: the header plus example rows on the show's days.
export function classTemplate(show, series = [], sponsors = []) {
  const sponsor = sponsors[0]?.name || '';
  const gp = series.find((x) => x.key === 'grand-prix-series')?.name || '';
  const d1 = show?.date_start || '2027-01-22';
  const d2 = show?.date_end && show.date_end !== d1 ? addDays(d1, 1) : d1;
  const examples = [
    [d1, 'Main arena', 1, '80cm Training', 80, 'One round', '08:30', 90, 35, '', 'Yes', 'No', ''],
    [d1, 'Main arena', 2, '1.05m Two-phase', 105, 'Two-phase', '10:00', 100, 45, 40, 'Yes', 'No', ''],
    [d1, 'Ring 2', 3, 'Pony 90cm', 90, 'Jump-off', '09:00', 90, 40, '', 'Yes', '', ''],
    [d2, 'Main arena', 10, '1.30m Grand Prix', 130, 'Jump-off', '13:00', 120, 120, 30, 'Yes', gp, sponsor],
    [d2, 'Main arena', 11, 'Invitation class', 120, 'One round', '15:30', 120, '', '', 'No', 'No', ''],
  ];
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [CLASS_COLUMNS.map(([, label]) => label), ...examples].map((r) => r.map(cell).join(',')).join('\r\n');
}
