// Make published results match their official source (Equipe meeting or
// EvoEvents results text), row by row, so the app shows the same results as
// the show.
//
// Per stored row matched to its source record it syncs: status, placing,
// Phase I faults / time faults / time (finished rows), the second round and
// failed-round notes (hand-written notes are kept), then total_faults and
// clear_round. A row filed under the wrong class of the same event is moved
// to the class its source record belongs to, when that class exists.
// Source records with no stored row are written to a CSV in the import
// format, to send through Results Review; nothing is inserted here.
//
//   node scripts/sync-results-to-source.mjs [--equipe <eventId>=<meetingId>]... [--evo <eventId>=<file.txt>]...
//        dry run: sync-preview.json, sync-missing.csv and a summary per event
//   node scripts/sync-results-to-source.mjs --apply <sync-preview.json>
//        writes exactly those changes (rows changed since the dry run are skipped)
//        and recalculates points of every touched class
//   node scripts/sync-results-to-source.mjs --rollback <sync-preview.json>
import 'dotenv/config';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { totalFaults } = require('../src/lib/roundEdit.js');
const { SECOND_NOTE, sameTitle, dbStatus, sourceRecords, parseSourceArgs, indexSource } = require('../src/lib/sourceMatch.js');

const PREVIEW_FILE = 'sync-preview.json';
const MISSING_FILE = 'sync-missing.csv';
const FIELDS = ['class_id', 'status', 'finish_place', 'jump_faults', 'time_faults', 'time_seconds',
  'round2_faults', 'round2_time_seconds', 'jumpoff_faults', 'jumpoff_time_seconds', 'notes', 'total_faults', 'clear_round'];

const args = process.argv.slice(2);
const mode = args[0] === '--apply' ? 'apply' : args[0] === '--rollback' ? 'rollback' : 'dry';
let sources;
try { sources = parseSourceArgs(args); } catch (e) { console.error(e.message); process.exit(1); }
const file = mode === 'dry' ? PREVIEW_FILE : args[1];
if (mode !== 'dry' && (!file || !fs.existsSync(file))) {
  console.error('usage: node scripts/sync-results-to-source.mjs [--apply|--rollback] <sync-preview.json>');
  process.exit(1);
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const val = (f, v) => (v === null || v === undefined ? null
  : f === 'class_id' || f === 'status' || f === 'notes' || typeof v === 'boolean' ? v : Number(v));
const same = (f, a, b) => val(f, a) === val(f, b);
const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function dryRun() {
  const evIds = [...sources.equipe.keys(), ...sources.evo.keys()];
  if (!evIds.length) { console.error('give at least one --equipe or --evo source'); process.exit(1); }
  const { rows } = await db.query(
    `SELECT rr.id, rr.event_id, e.name AS event, rr.class_id, c.name AS class_name, c.raw_name,
            c.class_date::TEXT AS class_date, rr.start_order, ri.name AS rider, h.name AS horse,
            ${FIELDS.filter((f) => f !== 'class_id').map((f) => `rr.${f}`).join(', ')}
     FROM round_results rr
     JOIN classes c ON c.id = rr.class_id JOIN events e ON e.id = rr.event_id
     JOIN riders ri ON ri.id = rr.rider_id JOIN horses h ON h.id = rr.horse_id
     WHERE rr.event_id = ANY($1::uuid[]) AND c.is_active IS NOT FALSE
     ORDER BY e.date_start, c.class_date, c.name`, [evIds]);
  const classes = (await db.query(
    `SELECT id, event_id, name, raw_name, class_date::TEXT AS class_date FROM classes
     WHERE event_id = ANY($1::uuid[]) AND is_active IS NOT FALSE`, [evIds])).rows;

  const changes = [], unmatched = [], missing = [], per = new Map();
  const bump = (ev, k) => { const p = per.get(ev) || {}; p[k] = (p[k] || 0) + 1; per.set(ev, p); };
  for (const ev of evIds) {
    const recs = await sourceRecords(sources, ev);
    const lookup = indexSource(recs);
    const evRows = rows.filter((r) => r.event_id === ev);
    const evClasses = classes.filter((c) => c.event_id === ev);
    // Source class title -> the DB class it belongs to (one, or none).
    const classFor = (src) => {
      const hits = evClasses.filter((c) => sameTitle(c.raw_name || c.name, src.class_name)
        && (!src.class_date || !c.class_date || src.class_date === c.class_date));
      return hits.length === 1 ? hits[0] : null;
    };
    const used = new Set();
    for (const row of evRows) {
      let src = lookup(row);
      let move = null;
      if (!src) {
        // Filed under the wrong class? The pair's only source record sits in
        // another class of this event that exists in the DB, and that class
        // has no row for the pair yet.
        const all = lookup.allFor(row).filter((r) => !used.has(r));
        if (all.length === 1) {
          const target = classFor(all[0]);
          const taken = target && evRows.some((o) => o.class_id === target.id && o.rider === row.rider && o.horse === row.horse);
          if (target && target.id !== row.class_id && !taken) { src = all[0]; move = target; }
        }
      }
      if (!src) { unmatched.push(`${row.event} | ${row.class_name} | ${row.rider} / ${row.horse}`); continue; }
      used.add(src);
      const status = dbStatus(src.status);
      const finished = status === 'finished';
      const next = {
        class_id: move ? move.id : row.class_id,
        status,
        finish_place: src.placing === undefined || src.placing === null ? null : Number(src.placing),
        jump_faults: finished ? num(src.faults) ?? 0 : num(row.jump_faults),
        time_faults: finished ? num(src.time_faults) ?? 0 : num(row.time_faults),
        time_seconds: finished ? num(src.time) : num(row.time_seconds),
        round2_faults: num(src.round2_faults), round2_time_seconds: num(src.round2_time),
        jumpoff_faults: num(src.jumpoff_faults), jumpoff_time_seconds: num(src.jumpoff_time),
        notes: row.notes && !SECOND_NOTE.test(row.notes) ? row.notes : (SECOND_NOTE.test(src.notes || '') ? src.notes : null),
      };
      next.total_faults = totalFaults(next);
      next.clear_round = finished && next.total_faults === 0;
      const diff = FIELDS.filter((f) => !same(f, row[f] ?? (f === 'class_id' ? row.class_id : null), next[f]));
      if (!diff.length) continue;
      changes.push({
        id: row.id, event: row.event, event_id: ev, class: row.class_name, rider: row.rider, horse: row.horse,
        ...(move ? { moved_to: move.raw_name || move.name } : {}),
        old: Object.fromEntries(diff.map((f) => [f, val(f, f === 'class_id' ? row.class_id : row[f])])),
        new: Object.fromEntries(diff.map((f) => [f, val(f, next[f])])),
      });
      if (move) bump(row.event, 'moved to the right class');
      for (const f of diff) if (!['total_faults', 'clear_round', 'class_id'].includes(f)) bump(row.event, f);
      if (diff.includes('clear_round')) bump(row.event, next.clear_round ? 'now clear' : 'no longer clear');
    }
    // Source records with no stored row, in classes the DB has.
    for (const src of recs) {
      if (used.has(src)) continue;
      const cls = classFor(src);
      if (!cls) continue; // class not in the app (not imported, show hunter, practice…)
      const stored = evRows.some((o) => o.class_id === cls.id
        && lookup.allFor(o).includes(src));
      if (stored) continue;
      missing.push({ event: evRows[0]?.event || ev, class_name: cls.raw_name || cls.name, class_date: cls.class_date, ...src });
      bump(evRows[0]?.event || ev, 'missing row');
    }
  }

  fs.writeFileSync(PREVIEW_FILE, JSON.stringify({ created_at: new Date().toISOString(), rounds: changes, unmatched }, null, 1));
  const cols = ['event_name', 'class_name', 'class_date', 'rider_name', 'horse_name', 'placing', 'faults', 'time', 'time_faults',
    'status', 'round2_faults', 'round2_time', 'jumpoff_faults', 'jumpoff_time', 'format', 'notes'];
  fs.writeFileSync(MISSING_FILE, [cols.join(','), ...missing.map((m) => cols.map((c) => csvCell(c === 'event_name' ? m.event : m[c])).join(','))].join('\n') + '\n');
  for (const [ev, p] of per) console.log(`${ev}: ${Object.entries(p).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  console.log(`\n${changes.length} rows to change, ${missing.length} missing rows (${MISSING_FILE}), ${unmatched.length} rows without a source match. Preview: ${PREVIEW_FILE}`);
  if (unmatched.length) console.log(unmatched.slice(0, 40).join('\n'));
}

async function write(plan, rollback) {
  const side = rollback ? 'old' : 'new';
  const other = rollback ? 'new' : 'old';
  await db.query('BEGIN');
  try {
    let done = 0, skipped = 0;
    const touched = new Set();
    for (const c of plan.rounds) {
      const fields = Object.keys(c[side]);
      const cur = (await db.query(`SELECT class_id, ${fields.filter((f) => f !== 'class_id').concat('id').join(', ')} FROM round_results WHERE id = $1 FOR UPDATE`, [c.id])).rows[0];
      if (!cur || fields.some((f) => !same(f, cur[f], c[other][f]))) { skipped++; continue; }
      touched.add(cur.class_id);
      if (c[side].class_id) touched.add(c[side].class_id);
      await db.query(
        `UPDATE round_results SET ${fields.map((f, i) => `${f} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [c.id, ...fields.map((f) => c[side][f])]);
      done++;
    }
    // Placings changed: points follow them.
    for (const cid of touched) await db.query('SELECT esnz_recalc_class($1)', [cid]);
    await db.query('COMMIT');
    console.log(`${rollback ? 'rolled back' : 'applied'} ${done} rows (${skipped} skipped, changed since the dry run), ${touched.size} classes recalculated`);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// Run last: the helpers above must be initialised first.
const url = process.env.DATABASE_URL;
const db = new pg.Client({ connectionString: url, ssl: url && url.includes('supabase') ? { rejectUnauthorized: false } : undefined });
await db.connect();
try {
  if (mode === 'dry') await dryRun();
  else await write(JSON.parse(fs.readFileSync(file, 'utf8')), mode === 'rollback');
} finally {
  await db.end();
}
