// Backfill: clean the names of classes imported before names were cleaned
// at import (sponsor, class number and rules article split off, original
// kept in raw_name). Needs migration 126. Review first, then apply the
// reviewed file (new_name may be edited by hand, an empty new_name skips the row):
//   node scripts/clean-class-names.mjs                      dry run → class-names-preview.csv
//   node scripts/clean-class-names.mjs --apply <file.csv>   write the names in that file
//   node scripts/clean-class-names.mjs --rollback <file.csv> restore the old names from that file
// Series verdicts ("not a series") are copied to the new name. Safe to re-run.
import 'dotenv/config';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { cleanClassName } = require('../src/lib/className.js');
const { parseCsv } = require('../src/lib/assist.js');

const COLUMNS = ['id', 'event', 'class_date', 'old_name', 'new_name', 'sponsor', 'class_number', 'rules'];
const PREVIEW_FILE = 'class-names-preview.csv';
const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const normVerdictName = (s) => String(s || '').toLowerCase().trim();

const args = process.argv.slice(2);
const mode = args[0] === '--apply' ? 'apply' : args[0] === '--rollback' ? 'rollback' : 'dry';
const file = mode === 'dry' ? (args[0] || PREVIEW_FILE) : args[1];
if (mode !== 'dry' && (!file || !fs.existsSync(file))) {
  console.error(`usage: node scripts/clean-class-names.mjs [--apply|--rollback] <reviewed ${PREVIEW_FILE}>`);
  process.exit(1);
}

const url = process.env.DATABASE_URL;
const db = new pg.Client({ connectionString: url, ssl: url && url.includes('supabase') ? { rejectUnauthorized: false } : undefined });
await db.connect();
try {
  if (mode === 'dry') await dryRun();
  else await write(readReviewed(file));
} finally {
  await db.end();
}

async function dryRun() {
  // Read-only, so it also runs before migration 126 (then every class is listed).
  const hasRaw = (await db.query(
    "SELECT 1 FROM information_schema.columns WHERE table_name = 'classes' AND column_name = 'raw_name'")).rowCount > 0;
  const { rows } = await db.query(
    `SELECT c.id, e.name AS event, c.class_date::TEXT AS class_date, c.name
     FROM classes c JOIN events e ON e.id = c.event_id
     ${hasRaw ? 'WHERE c.raw_name IS NULL' : ''} ORDER BY e.date_start DESC NULLS LAST, c.class_date, c.name`);
  const out = rows.map((r) => {
    const c = cleanClassName(r.name);
    return { id: r.id, event: r.event, class_date: r.class_date, old_name: r.name, new_name: c.name,
      sponsor: c.sponsor, class_number: c.class_number, rules: c.rules };
  });
  const changed = out.filter((r) => r.new_name !== r.old_name);
  fs.writeFileSync(file, [COLUMNS.join(','), ...changed.map((r) => COLUMNS.map((k) => csvCell(r[k])).join(','))].join('\n') + '\n');
  // Same cleaned name twice in one event and day: fine (kept apart by raw_name), but worth a look.
  const seen = new Map();
  for (const r of changed) {
    const k = `${r.event}|${r.class_date}|${r.new_name}`;
    seen.set(k, (seen.get(k) || 0) + 1);
  }
  const shared = [...seen.values()].filter((n) => n > 1).length;
  console.log(`${rows.length} classes without raw_name, ${changed.length} would change → ${file}`);
  if (shared) console.log(`${shared} event/day(s) end up with two classes of the same name (told apart by class number in the file)`);
}

function readReviewed(path) {
  const [head, ...lines] = parseCsv(fs.readFileSync(path, 'utf8'));
  const col = Object.fromEntries(head.map((h, i) => [h.trim(), i]));
  for (const k of COLUMNS) if (col[k] === undefined) throw new Error(`${path} is missing column ${k}`);
  const intOrNull = (v) => (/^\d{1,5}$/.test(String(v).trim()) ? Number(v) : null);
  return lines.map((l) => ({
    id: l[col.id], old_name: l[col.old_name], new_name: String(l[col.new_name] || '').replace(/\s+/g, ' ').trim(),
    sponsor: l[col.sponsor] || null, class_number: intOrNull(l[col.class_number]), rules: l[col.rules] || null,
  })).filter((r) => /^[0-9a-f-]{36}$/i.test(r.id) && r.new_name && r.new_name.length <= 200);
}

async function write(rows) {
  await db.query('BEGIN');
  try {
    let done = 0, verdicts = 0;
    for (const r of rows) {
      if (mode === 'apply') {
        const res = await db.query(
          `UPDATE classes SET raw_name = name, name = $2,
             sponsor = COALESCE(sponsor, $3), class_number = COALESCE(class_number, $4), rules = COALESCE(rules, $5)
           WHERE id = $1 AND raw_name IS NULL AND name = $6`,
          [r.id, r.new_name, r.sponsor, r.class_number, r.rules, r.old_name]);
        done += res.rowCount;
        if (res.rowCount) {
          verdicts += (await db.query(
            `INSERT INTO series_verdicts (class_name, verdict, decided_by, note)
             SELECT $2, verdict, decided_by, note FROM series_verdicts WHERE class_name = $1
             ON CONFLICT (class_name) DO NOTHING`, [normVerdictName(r.old_name), normVerdictName(r.new_name)])).rowCount;
        }
      } else {
        const res = await db.query(
          'UPDATE classes SET name = raw_name, raw_name = NULL WHERE id = $1 AND raw_name = $2 AND name = $3',
          [r.id, r.old_name, r.new_name]);
        done += res.rowCount;
      }
    }
    await db.query('COMMIT');
    console.log(`${mode}: ${done} of ${rows.length} classes${mode === 'apply' ? `, ${verdicts} series verdict(s) copied` : ''}`);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}
