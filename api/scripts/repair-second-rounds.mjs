// Repair the second round (Phase II / Round 2 / jump-off) of published
// results in place, so events do not need a re-import.
//
// Fixes:
//  - jump-off stored in round2_* (or two-phase stored in jumpoff_*): moved to
//    the right columns, class format set (Two-phase / Jump-off)
//  - total_faults / clear_round recomputed with totalFaults() (Phase II
//    penalties count for two-phase, a jump-off does not)
//  - with a source (Equipe meeting or EvoEvents PDF/text): second-round
//    faults, time and failed-round notes are taken from the source, which also
//    fixes dropped time faults and failed rounds stored as 0
//
// Without a source the class article decides (274 = two-phase, 238.2.2 / 261
// / IJO / AM5 = jump-off, see lib/secondRound.js), unknown articles keep the
// round where it is.
//
//   node scripts/repair-second-rounds.mjs [--equipe <eventId>=<meetingId>]... [--evo <eventId>=<file.txt>]...
//        dry run, writes second-rounds-preview.json and prints a summary per event
//   node scripts/repair-second-rounds.mjs --apply <preview.json>
//        writes exactly the changes in that file (rows changed since the dry run are skipped)
//   node scripts/repair-second-rounds.mjs --rollback <preview.json>
//        puts the old values back
import 'dotenv/config';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { secondKindFromName, placeSecondRound } = require('../src/lib/secondRound.js');
const { totalFaults } = require('../src/lib/roundEdit.js');

const PREVIEW_FILE = 'second-rounds-preview.json';
const ROUND_FIELDS = ['round2_faults', 'round2_time_seconds', 'jumpoff_faults', 'jumpoff_time_seconds', 'notes', 'total_faults', 'clear_round'];
const SECOND_NOTE = /^(Round 2|Phase II|Jump-off): /;

const args = process.argv.slice(2);
const mode = args[0] === '--apply' ? 'apply' : args[0] === '--rollback' ? 'rollback' : 'dry';
const sources = { equipe: new Map(), evo: new Map() };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--equipe' || args[i] === '--evo') {
    const [ev, val] = String(args[i + 1] || '').split('=');
    if (!ev || !val) { console.error(`${args[i]} needs <eventId>=<value>`); process.exit(1); }
    const m = sources[args[i].slice(2)];
    m.set(ev, [...(m.get(ev) || []), val]); // several PDFs (days, rings) per event
    i++;
  }
}
const file = mode === 'dry' ? PREVIEW_FILE : args[1];
if (mode !== 'dry' && (!file || !fs.existsSync(file))) {
  console.error('usage: node scripts/repair-second-rounds.mjs [--apply|--rollback] <second-rounds-preview.json>');
  process.exit(1);
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
// Same class title? Sources and DB differ in the class number prefix and in
// a trailing sponsor clause: compare without the number (numbers, when both
// have one, must agree) and accept one title as the start of the other.
const leadNo = (s) => (String(s || '').trim().match(/^(\d+)\s/) || [])[1] || null;
const noNum = (s) => norm(String(s || '').trim().replace(/^\d+\s+/, ''));
function sameTitle(a, b) {
  const na = leadNo(a), nb = leadNo(b);
  if (na && nb && na !== nb) return false;
  const x = noNum(a), y = noNum(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 10 && long.startsWith(short);
}
const numOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const same = (a, b) => (a === null || a === undefined ? null : a) === (b === null || b === undefined ? null : b)
  || (a !== null && b !== null && a !== undefined && b !== undefined && Number(a) === Number(b) && typeof a !== 'boolean');

async function sourceRecords(eventId) {
  if (sources.equipe.has(eventId)) {
    const { equipeRecords } = require('../src/lib/equipe.js');
    const out = [];
    for (const id of sources.equipe.get(eventId)) out.push(...(await equipeRecords(id)).records);
    return out;
  }
  if (sources.evo.has(eventId)) {
    const { parseEvoEvents } = require('../src/lib/evoevents.js');
    const out = [];
    for (const f of sources.evo.get(eventId)) {
      // The EvoEvents reader needs the line layout the admin assistant makes
      // from a PDF (pdfjs, one line per row). Plain PDF text loses it, so
      // pass that text as a .txt file.
      if (/\.pdf$/i.test(f)) throw new Error(`${f}: pass the extracted text (.txt), not the PDF`);
      const text = fs.readFileSync(f, 'utf8');
      out.push(...parseEvoEvents(text).records);
    }
    return out;
  }
  return null;
}

// Source record lookup: class title (+ date when the source has one), rider, horse.
function indexSource(recs) {
  const byKey = new Map();
  for (const r of recs) {
    const k = `${norm(r.rider_name)}|${norm(r.horse_name)}`;
    const list = byKey.get(k) || [];
    list.push(r);
    byKey.set(k, list);
  }
  return (row) => {
    const list = byKey.get(`${norm(row.rider)}|${norm(row.horse)}`) || [];
    // The original title (raw_name) first, the cleaned name only as fallback:
    // cleaned names repeat across days ("Intro Horse 70cm" on Sat and Sun).
    // A numbered raw_name is precise: never fall back to the cleaned name then.
    const titles = row.raw_name && leadNo(row.raw_name) ? [row.raw_name] : [row.raw_name, row.class_name].filter(Boolean);
    const hasSecond = row.round2_faults !== null || row.round2_time_seconds !== null
      || row.jumpoff_faults !== null || row.jumpoff_time_seconds !== null;
    const srcSecond = (r) => [r.round2_faults, r.round2_time, r.jumpoff_faults, r.jumpoff_time].some((v) => v !== undefined && v !== null)
      || SECOND_NOTE.test(r.notes || '');
    for (const title of titles) {
      const hits = list.filter((r) => sameTitle(title, r.class_name)
        && (!r.class_date || !row.class_date || r.class_date === row.class_date));
      if (hits.length === 1) return hits[0];
      if (hits.length > 1 && row.start_order) {
        const so = hits.filter((r) => Number(r.start_order) === Number(row.start_order));
        if (so.length === 1) return so[0];
      }
      if (hits.length > 1) {
        // Same pair in two classes of one name: the one that matches whether
        // this row has a second round.
        const sec = hits.filter((r) => srcSecond(r) === hasSecond);
        if (sec.length === 1) return sec[0];
      }
      if (hits.length > 1) return null; // ambiguous: keep the row as it is
    }
    return null;
  };
}

async function dryRun() {
  const evIds = [...sources.equipe.keys(), ...sources.evo.keys()];
  const { rows } = await db.query(
    `SELECT rr.id, rr.event_id, e.name AS event, rr.class_id, c.name AS class_name, c.raw_name, c.rules,
            c.format AS class_format, c.class_date::TEXT AS class_date, rr.start_order,
            ri.name AS rider, h.name AS horse, rr.status, rr.jump_faults, rr.time_faults,
            ${ROUND_FIELDS.map((f) => `rr.${f}`).join(', ')}
     FROM round_results rr
     JOIN classes c ON c.id = rr.class_id JOIN events e ON e.id = rr.event_id
     JOIN riders ri ON ri.id = rr.rider_id JOIN horses h ON h.id = rr.horse_id
     WHERE rr.class_id IN (
       SELECT class_id FROM round_results
       WHERE round2_faults IS NOT NULL OR round2_time_seconds IS NOT NULL
          OR jumpoff_faults IS NOT NULL OR jumpoff_time_seconds IS NOT NULL
          OR notes ~ '^(Round 2|Phase II|Jump-off): ')
       OR rr.event_id = ANY($1::uuid[])
     ORDER BY e.date_start, c.class_date, c.name`, [evIds]);

  const lookups = new Map();
  for (const ev of evIds) {
    const recs = await sourceRecords(ev);
    lookups.set(ev, indexSource(recs));
    console.log(`source for ${ev}: ${recs.length} records`);
  }

  const changes = [], unmatched = [], classFormats = new Map();
  for (const row of rows) {
    const title = `${row.raw_name || row.class_name} ${row.rules || ''}`;
    let want;
    const lookup = lookups.get(row.event_id);
    if (lookup) {
      const src = lookup(row);
      if (!src) {
        // A source event: rows without a match keep their data, only moved by article.
        if (row.round2_faults !== null || row.jumpoff_faults !== null) unmatched.push(`${row.event} | ${row.class_name} | ${row.rider} / ${row.horse}`);
      } else {
        want = {
          round2_faults: numOrNull(src.round2_faults), round2_time_seconds: numOrNull(src.round2_time),
          jumpoff_faults: numOrNull(src.jumpoff_faults), jumpoff_time_seconds: numOrNull(src.jumpoff_time),
          format: src.format || null,
          note: SECOND_NOTE.test(src.notes || '') ? src.notes : null,
        };
      }
    }
    if (!want) {
      const rec = placeSecondRound({
        class_name: title, format: row.class_format,
        round2_faults: numOrNull(row.round2_faults), round2_time: numOrNull(row.round2_time_seconds),
        jumpoff_faults: numOrNull(row.jumpoff_faults), jumpoff_time: numOrNull(row.jumpoff_time_seconds),
        notes: row.notes,
      });
      want = {
        round2_faults: rec.round2_faults ?? null, round2_time_seconds: rec.round2_time ?? null,
        jumpoff_faults: rec.jumpoff_faults ?? null, jumpoff_time_seconds: rec.jumpoff_time ?? null,
        format: rec.format || (secondKindFromName(title) === 'two_phase' ? 'Two-phase' : null),
        note: SECOND_NOTE.test(rec.notes || '') ? rec.notes : null,
      };
    }
    // Class format: vote from the rows that carry a second round.
    const votes = [want.round2_faults, want.round2_time_seconds, want.jumpoff_faults, want.jumpoff_time_seconds]
      .some((v) => v !== null && v !== undefined) || !!want.note;
    if (want.format && votes) {
      const f = classFormats.get(row.class_id) || { name: row.class_name, event: row.event, old: row.class_format, votes: {} };
      f.votes[want.format] = (f.votes[want.format] || 0) + 1;
      classFormats.set(row.class_id, f);
    }
    const next = {
      round2_faults: want.round2_faults, round2_time_seconds: want.round2_time_seconds,
      jumpoff_faults: want.jumpoff_faults, jumpoff_time_seconds: want.jumpoff_time_seconds,
      // Only second-round notes are ours to change; other notes stay.
      // A note an admin wrote by hand is kept as it is.
      notes: row.notes && !SECOND_NOTE.test(row.notes) ? row.notes : want.note,
    };
    next.total_faults = totalFaults({ jump_faults: row.jump_faults, time_faults: row.time_faults, ...next });
    next.clear_round = (row.status || 'finished') === 'finished' && next.total_faults === 0;
    const old = Object.fromEntries(ROUND_FIELDS.map((f) => [f, row[f] === null ? null : (typeof row[f] === 'boolean' ? row[f] : (f === 'notes' ? row[f] : Number(row[f])))]));
    const diff = ROUND_FIELDS.filter((f) => !same(old[f], next[f]));
    if (diff.length) {
      changes.push({
        id: row.id, event: row.event, event_id: row.event_id, class: row.class_name, rider: row.rider, horse: row.horse,
        old: Object.fromEntries(diff.map((f) => [f, old[f]])), new: Object.fromEntries(diff.map((f) => [f, next[f]])),
      });
    }
  }

  const classChanges = [];
  for (const [id, f] of classFormats) {
    const winner = Object.entries(f.votes).sort((a, b) => b[1] - a[1])[0][0];
    if (winner !== f.old) classChanges.push({ id, event: f.event, class: f.name, old: { format: f.old }, new: { format: winner } });
  }

  fs.writeFileSync(PREVIEW_FILE, JSON.stringify({ created_at: new Date().toISOString(), rounds: changes, classes: classChanges, unmatched }, null, 1));

  // Summary per event.
  const per = new Map();
  const bump = (ev, k) => { const p = per.get(ev) || {}; p[k] = (p[k] || 0) + 1; per.set(ev, p); };
  for (const c of changes) {
    if ('round2_faults' in c.new || 'jumpoff_faults' in c.new || 'round2_time_seconds' in c.new || 'jumpoff_time_seconds' in c.new) bump(c.event, 'second round');
    if ('total_faults' in c.new) bump(c.event, 'total');
    if ('clear_round' in c.new) bump(c.event, c.new.clear_round ? 'now clear' : 'no longer clear');
    if ('notes' in c.new) bump(c.event, 'note');
  }
  for (const c of classChanges) bump(c.event, `class format -> ${c.new.format}`);
  for (const [ev, p] of per) console.log(`${ev}: ${Object.entries(p).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  console.log(`\n${changes.length} rows and ${classChanges.length} classes to change, ${unmatched.length} source rows unmatched. Preview: ${PREVIEW_FILE}`);
  if (unmatched.length) console.log(unmatched.slice(0, 30).join('\n'));
}

async function write(plan, rollback) {
  const side = rollback ? 'old' : 'new';
  const other = rollback ? 'new' : 'old';
  await db.query('BEGIN');
  try {
    let done = 0, skipped = 0;
    for (const c of plan.rounds) {
      const fields = Object.keys(c[side]);
      // Only write when the row still holds the values we planned from.
      const cur = (await db.query(`SELECT ${fields.join(', ')} FROM round_results WHERE id = $1 FOR UPDATE`, [c.id])).rows[0];
      if (!cur || fields.some((f) => !same(cur[f] === null ? null : (typeof cur[f] === 'boolean' || f === 'notes' ? cur[f] : Number(cur[f])), c[other][f]))) { skipped++; continue; }
      await db.query(
        `UPDATE round_results SET ${fields.map((f, i) => `${f} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [c.id, ...fields.map((f) => c[side][f])]);
      done++;
    }
    for (const c of plan.classes) {
      await db.query('UPDATE classes SET format = $2 WHERE id = $1 AND format IS NOT DISTINCT FROM $3', [c.id, c[side].format, c[other].format]);
    }
    await db.query('COMMIT');
    console.log(`${rollback ? 'rolled back' : 'applied'} ${done} rows (${skipped} skipped, changed since the dry run), ${plan.classes.length} classes`);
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
