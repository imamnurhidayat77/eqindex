// Load the breeders Charles filled in on the horses export sheet
// (EQIndex-horses-breeders-*.xlsx, saved as CSV UTF-8) back into horses.breeder.
// Matching is by the sheet's Horse ID column; a blank Breeder cell is skipped
// (unknown, never clears a breeder). New names land in the Breeders master
// list through the horses trigger (migration 130), spelling variants of an
// existing breeder snap to its master spelling.
//   node scripts/import-breeders.mjs <sheet.csv>                  dry run → breeders-import-preview.csv
//   node scripts/import-breeders.mjs --apply <preview.csv>        write the reviewed preview
//   node scripts/import-breeders.mjs --rollback <preview.csv>     put the old breeders back
// apply/rollback only touch a horse whose breeder is still what the preview
// expects, so edits made in Admin meanwhile are never overwritten.
import 'dotenv/config';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { parseCsv } = require('../src/lib/assist.js');
const { cleanBreederName, breederNorm, NAME_MAX } = require('../src/lib/breeders.js');

const SHEET_ID = 'Horse ID (do not edit)';
const SHEET_BREEDER = 'Breeder';
const PREVIEW_FILE = 'breeders-import-preview.csv';
const PREVIEW_COLS = ['id', 'horse', 'old_breeder', 'new_breeder', 'new_to_master'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function readTable(path, required) {
  const [head, ...lines] = parseCsv(fs.readFileSync(path, 'utf8').replace(/^﻿/, ''));
  const col = Object.fromEntries(head.map((h, i) => [h.trim(), i]));
  for (const k of required) if (col[k] === undefined) throw new Error(`${path} is missing column "${k}"`);
  return lines.map((l) => Object.fromEntries(required.map((k) => [k, l[col[k]] ?? ''])));
}

// Pure: sheet rows + current horses → preview rows. Exported for the test.
export function planImport(sheetRows, horsesById, masterNorms) {
  const out = [], problems = [];
  const seenNew = new Set();
  for (const r of sheetRows) {
    const id = String(r[SHEET_ID] || '').trim();
    const breeder = cleanBreederName(r[SHEET_BREEDER]);
    if (!breeder) continue;
    if (!UUID_RE.test(id)) { problems.push(`bad Horse ID "${id}" (breeder "${breeder}")`); continue; }
    const horse = horsesById.get(id.toLowerCase());
    if (!horse) { problems.push(`horse ${id} no longer exists (merged or deleted), breeder "${breeder}"`); continue; }
    if (breeder.length > NAME_MAX) { problems.push(`${horse.name}: breeder longer than ${NAME_MAX} characters`); continue; }
    if (breederNorm(breeder) === breederNorm(horse.breeder)) continue;
    const n = breederNorm(breeder);
    const isNew = !masterNorms.has(n) && !seenNew.has(n);
    if (isNew) seenNew.add(n);
    out.push({ id: horse.id, horse: horse.name, old_breeder: horse.breeder || '', new_breeder: breeder, new_to_master: isNew ? 'yes' : '' });
  }
  return { out, problems };
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0] === '--apply' ? 'apply' : args[0] === '--rollback' ? 'rollback' : 'dry';
  const file = mode === 'dry' ? args[0] : args[1];
  if (!file || !fs.existsSync(file)) {
    console.error('usage: node scripts/import-breeders.mjs [--apply|--rollback] <file.csv>');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  const db = new pg.Client({ connectionString: url, ssl: url && url.includes('supabase') ? { rejectUnauthorized: false } : undefined });
  await db.connect();
  try {
    if (mode === 'dry') await dryRun(db, file);
    else await write(db, mode, readTable(file, PREVIEW_COLS));
  } finally {
    await db.end();
  }
}

async function dryRun(db, file) {
  const sheet = readTable(file, [SHEET_ID, SHEET_BREEDER]);
  const horses = (await db.query('SELECT id, name, breeder FROM horses')).rows;
  const masterNorms = new Set((await db.query('SELECT normalized_name FROM breeders')).rows.map((r) => r.normalized_name));
  const { out, problems } = planImport(sheet, new Map(horses.map((h) => [h.id.toLowerCase(), h])), masterNorms);
  fs.writeFileSync(PREVIEW_FILE, [PREVIEW_COLS.join(','), ...out.map((r) => PREVIEW_COLS.map((k) => csvCell(r[k])).join(','))].join('\n') + '\n');
  const newCount = out.filter((r) => r.new_to_master).length;
  console.log(`${sheet.length} sheet rows, ${out.length} horses would change, ${newCount} new breeder name(s) → ${PREVIEW_FILE}`);
  for (const p of problems) console.log(`skipped: ${p}`);
}

async function write(db, mode, rows) {
  await db.query('BEGIN');
  try {
    let done = 0;
    for (const r of rows) {
      if (!UUID_RE.test(r.id)) continue;
      const [to, from] = mode === 'apply' ? [r.new_breeder, r.old_breeder] : [r.old_breeder, r.new_breeder];
      // Compare normalised so the trigger's master spelling still counts as "unchanged".
      const res = await db.query(
        'UPDATE horses SET breeder = $2 WHERE id = $1 AND breeder_norm(breeder) IS NOT DISTINCT FROM $3',
        [r.id, cleanBreederName(to) || null, breederNorm(from)]);
      done += res.rowCount;
    }
    await db.query('COMMIT');
    console.log(`${mode}: ${done} of ${rows.length} horses updated${done < rows.length ? ' (the rest were changed since the preview, left alone)' : ''}`);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
