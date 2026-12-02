// Loads the JSON backup of a bulk delete (delete-pony-horses.cjs format:
// horses, round_results, horse_aliases, horse_not_duplicates,
// media_horse_unlinked, riders, rider_aliases, rider_not_duplicates) into the
// archive tables of migration 133, so the results can be restored per class
// from Admin > Events > Edit results.
//   node scripts/archive-deleted-backup.mjs <backup.json> <batch-name>           dry run
//   node scripts/archive-deleted-backup.mjs <backup.json> <batch-name> --apply
// Safe to re-run: rows already archived are left alone.
import 'dotenv/config';
import fs from 'node:fs';
import pg from 'pg';

// Pure: backup JSON → archive rows. Exported for the test.
export function buildArchive(backup, batch) {
  const results = (backup.round_results || []).map((r) => ({
    id: r.id, batch, event_id: r.event_id, class_id: r.class_id, horse_id: r.horse_id, rider_id: r.rider_id, row: r,
  }));
  const person = (kind, row, aliases, marks, media) => ({
    kind, id: row.id, batch, row,
    aliases: aliases.filter((a) => a[`${kind}_id`] === row.id),
    not_duplicates: marks.filter((m) => m.a_id === row.id || m.b_id === row.id),
    media: media.filter((m) => m.horse_id === row.id).map((m) => m.id),
  });
  const people = [
    ...(backup.horses || []).map((h) => person('horse', h, backup.horse_aliases || [], backup.horse_not_duplicates || [], backup.media_horse_unlinked || [])),
    ...(backup.riders || []).map((r) => person('rider', r, backup.rider_aliases || [], backup.rider_not_duplicates || [], [])),
  ];
  return { results, people };
}

async function main() {
  const [file, batch, flag] = process.argv.slice(2);
  if (!file || !batch || !fs.existsSync(file)) {
    console.error('usage: node scripts/archive-deleted-backup.mjs <backup.json> <batch-name> [--apply]');
    process.exit(1);
  }
  const { results, people } = buildArchive(JSON.parse(fs.readFileSync(file, 'utf8')), batch);
  const url = process.env.DATABASE_URL;
  const db = new pg.Client({ connectionString: url, ssl: url && url.includes('supabase') ? { rejectUnauthorized: false } : undefined });
  await db.connect();
  try {
    await db.query('BEGIN');
    const r = await db.query(
      `INSERT INTO archived_results (id, batch, event_id, class_id, horse_id, rider_id, row)
       SELECT id, batch, event_id, class_id, horse_id, rider_id, row
         FROM jsonb_to_recordset($1::jsonb) AS x(id UUID, batch TEXT, event_id UUID, class_id UUID, horse_id UUID, rider_id UUID, row JSONB)
       ON CONFLICT (id) DO NOTHING`, [JSON.stringify(results)]);
    const p = await db.query(
      `INSERT INTO archived_people (kind, id, batch, row, aliases, not_duplicates, media)
       SELECT kind, id, batch, row, aliases, not_duplicates, media
         FROM jsonb_to_recordset($1::jsonb) AS x(kind TEXT, id UUID, batch TEXT, row JSONB, aliases JSONB, not_duplicates JSONB, media JSONB)
       ON CONFLICT (kind, id) DO NOTHING`, [JSON.stringify(people)]);
    console.log(`archived_results: ${r.rowCount} of ${results.length} new, archived_people: ${p.rowCount} of ${people.length} new`);
    if (flag === '--apply') { await db.query('COMMIT'); console.log('saved'); }
    else { await db.query('ROLLBACK'); console.log('dry run, nothing saved'); }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
