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
const { cleanClassName } = require('../src/lib/className.js');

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

  const changes = [], unmatched = [], missing = [], notPlaced = [], per = new Map();
  // Classes the source has but the DB lacks, planned for rows filed in the
  // wrong class (created on --apply). Key: event|source title|date.
  const newClasses = new Map();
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
    // Does this DB class have source records of its own (so it is a real,
    // different class and not just a renamed copy of the missing one)?
    const hasSource = (row) => recs.some((r) => sameTitle(row.raw_name || row.class_name, r.class_name)
      && (!r.class_date || !row.class_date || r.class_date === row.class_date));
    const plannedFor = (src) => [...newClasses.values()].find((c) => c.event_id === ev
      && sameTitle(c.raw_name, src.class_name) && (!src.class_date || src.class_date === c.class_date));
    const used = new Set();
    // Direct matches first, so a pair that also rode other classes only has
    // its leftover source records to pick from when it was filed wrong.
    const direct = new Map(evRows.map((row) => [row.id, lookup(row)]));
    const directSrc = new Set([...direct.values()].filter(Boolean));
    const unmatchedIds = new Set();
    for (const row of evRows) {
      let src = direct.get(row.id);
      let move = null;
      if (!src) {
        // Filed under the wrong class? The pair's only source record not
        // matched by another row sits in another class of this event, and
        // that class has no row for the pair yet (or is not in the DB).
        const all = lookup.allFor(row).filter((r) => !used.has(r) && !directSrc.has(r));
        if (all.length === 1) {
          const target = classFor(all[0]);
          const taken = target && evRows.some((o) => o.class_id === target.id && o.rider === row.rider && o.horse === row.horse);
          if (target && target.id !== row.class_id && !taken) { src = all[0]; move = target; }
          if (!target && !evClasses.some((c) => sameTitle(c.raw_name || c.name, all[0].class_name)) && hasSource(row)) {
            // The right class is not in the DB at all: plan it.
            const date = all[0].class_date || row.class_date;
            const key = `${ev}|${all[0].class_name}|${date}`;
            if (!newClasses.has(key)) {
              newClasses.set(key, { id: `new:${key}`, event_id: ev, event: row.event, raw_name: all[0].class_name,
                name: cleanClassName(all[0].class_name).name, class_date: date, from_class: row.class_id });
            }
            src = all[0];
            move = { id: `new:${key}`, raw_name: all[0].class_name };
          }
        }
      }
      if (!src) { unmatchedIds.add(row.id); unmatched.push(`${row.event} | ${row.class_name} | ${row.rider} / ${row.horse}`); continue; }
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
      // A failed Phase II is not a clear round even with 0 faults counted.
      next.clear_round = finished && next.total_faults === 0 && !/^Phase II: /.test(next.notes || '');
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
      const planned = plannedFor(src);
      if (planned) {
        missing.push({ event: evRows[0]?.event || ev, ...src, class_name: planned.raw_name, class_date: planned.class_date });
        bump(evRows[0]?.event || ev, 'missing row');
        continue;
      }
      const cls = classFor(src);
      if (!cls) {
        // Class not in the app (not imported, show hunter, practice…) or its
        // title matches more than one class: listed, never written.
        const hits = evClasses.filter((c) => sameTitle(c.raw_name || c.name, src.class_name)).length;
        notPlaced.push({ event: evRows[0]?.event || ev, class_name: src.class_name, class_date: src.class_date || null,
          reason: hits ? `${hits} classes match` : 'no class', rider: src.rider_name, horse: src.horse_name });
        continue;
      }
      // Stored under a title the source does not match (row left unmatched)?
      // Then it is not missing. A row matched to another start of the same
      // pair (rode the class twice) does not count.
      const stored = evRows.some((o) => o.class_id === cls.id && unmatchedIds.has(o.id)
        && lookup.allFor(o).includes(src));
      if (stored) continue;
      missing.push({ event: evRows[0]?.event || ev, class_name: cls.raw_name || cls.name, class_date: cls.class_date, ...src });
      bump(evRows[0]?.event || ev, 'missing row');
    }
  }

  fs.writeFileSync(PREVIEW_FILE, JSON.stringify({ created_at: new Date().toISOString(), classes: [...newClasses.values()], rounds: changes, unmatched, not_placed: notPlaced }, null, 1));
  const cols = ['event_name', 'class_name', 'class_date', 'rider_name', 'horse_name', 'placing', 'faults', 'time', 'time_faults',
    'status', 'round2_faults', 'round2_time', 'jumpoff_faults', 'jumpoff_time', 'format', 'notes'];
  fs.writeFileSync(MISSING_FILE, [cols.join(','), ...missing.map((m) => cols.map((c) => csvCell(c === 'event_name' ? m.event : m[c])).join(','))].join('\n') + '\n');
  for (const [ev, p] of per) console.log(`${ev}: ${Object.entries(p).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  console.log(`\n${changes.length} rows to change, ${missing.length} missing rows (${MISSING_FILE}), ${unmatched.length} rows without a source match. Preview: ${PREVIEW_FILE}`);
  if (unmatched.length) console.log(unmatched.slice(0, 40).join('\n'));
  for (const c of newClasses.values()) console.log(`new class: ${c.event} | ${c.raw_name} | ${c.class_date}`);
  // Source classes with no DB class, with row counts: a missing class whose
  // rows are not in the app shows up here (check it is meant to be left out).
  const groups = new Map();
  for (const n of notPlaced) {
    const k = `${n.event} | ${n.class_name} | ${n.class_date || '?'} | ${n.reason}`;
    groups.set(k, (groups.get(k) || 0) + 1);
  }
  if (groups.size) console.log(`\nSource records in no DB class (${notPlaced.length}):\n${[...groups].map(([k, v]) => `${v}  ${k}`).join('\n')}`);
}

const heightCm = (name) => {
  const s = String(name || '');
  let m = s.match(/(\d+(?:\.\d+)?)\s*[-/]\s*(\d+(?:\.\d+)?)\s*(cm|m)\b/i);
  const ok = (v) => (v >= 50 && v <= 200 ? Math.round(v) : null);
  if (m) return ok(Number(m[2]) * (m[3].toLowerCase() === 'm' ? 100 : 1));
  m = s.match(/(\d+(?:\.\d+)?)\s*(cm|m)\b/i);
  if (m) return ok(Number(m[1]) * (m[2].toLowerCase() === 'm' ? 100 : 1));
  m = s.match(/(?<![\d.])(\d)\.(\d{2})(?!\.\d)/);
  return m ? ok(Number(`${m[1]}.${m[2]}`) * 100) : null;
};

async function write(plan, rollback) {
  const side = rollback ? 'old' : 'new';
  const other = rollback ? 'new' : 'old';
  await db.query('BEGIN');
  try {
    let done = 0, skipped = 0, made = 0;
    const touched = new Set();
    // Planned classes: created on apply (or found, if a rerun made them),
    // looked up on rollback (rows whose class was never made are skipped).
    const ids = new Map();
    for (const k of plan.classes || []) {
      let row = (await db.query(
        'SELECT id FROM classes WHERE event_id = $1 AND raw_name = $2 AND class_date IS NOT DISTINCT FROM $3::date', [k.event_id, k.raw_name, k.class_date])).rows[0];
      if (!row && !rollback) {
        const c = cleanClassName(k.raw_name);
        row = (await db.query(
          `INSERT INTO classes (event_id, name, raw_name, class_date, height_cm, class_type, arena_name, arena_type, surface, sponsor, class_number, rules, source)
           SELECT event_id, $2, $3, $4::date, $5, class_type, arena_name, arena_type, surface, $6, $7, $8, 'MANUAL' FROM classes WHERE id = $1
           RETURNING id`, [k.from_class, c.name, k.raw_name, k.class_date, heightCm(k.raw_name), c.sponsor || null, c.class_number, c.rules || null])).rows[0];
        made++;
      }
      if (row) ids.set(k.id, row.id);
    }
    const resolve = (v) => (typeof v === 'string' && v.startsWith('new:') ? ids.get(v) : v);
    for (const c0 of plan.rounds) {
      const c = { ...c0, old: { ...c0.old }, new: { ...c0.new } };
      if ('class_id' in c.new) {
        c.new.class_id = resolve(c.new.class_id);
        if (!c.new.class_id) { skipped++; continue; }
      }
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
    console.log(`${rollback ? 'rolled back' : 'applied'} ${done} rows (${skipped} skipped, changed since the dry run), ${made} classes created, ${touched.size} classes recalculated`);
    if (rollback && ids.size) console.log(`classes made by --apply are kept (now empty): ${[...ids.values()].join(', ')}`);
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
