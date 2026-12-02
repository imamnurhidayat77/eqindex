// Results deleted in bulk are kept in archived_results / archived_people
// (migration 133). An admin restores them one class at a time from
// Admin > Events > Edit results: the rows come back with their original ids,
// horses and riders first, and the class is shown again.

// Pure: which archived rounds can go back, and which archived horses/riders
// they need. A round whose horse or rider is neither live nor archived is
// skipped (it cannot be inserted without breaking the foreign key).
function planRestore(rounds, { liveHorses, liveRiders, archivedHorses, archivedRiders }) {
  const horses = new Set(), riders = new Set();
  const ok = [], skipped = [];
  for (const r of rounds) {
    const h = r.row.horse_id, d = r.row.rider_id;
    const horseOk = liveHorses.has(h) || archivedHorses.has(h);
    const riderOk = liveRiders.has(d) || archivedRiders.has(d);
    if (!horseOk || !riderOk) { skipped.push(r.id); continue; }
    if (!liveHorses.has(h)) horses.add(h);
    if (!liveRiders.has(d)) riders.add(d);
    ok.push(r);
  }
  return { rounds: ok, horses: [...horses], riders: [...riders], skipped };
}

// Column lists without generated columns (riders.full_name is GENERATED).
const insertableCols = new Map();
async function colsOf(client, table) {
  if (!insertableCols.has(table)) {
    const { rows } = await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER'
        ORDER BY ordinal_position`, [table]);
    insertableCols.set(table, rows.map((r) => `"${r.column_name}"`).join(', '));
  }
  return insertableCols.get(table);
}

// Insert full rows (JSON objects) with their own ids; rows that exist again are left alone.
async function reinsert(client, table, rows) {
  if (!rows.length) return 0;
  const cols = await colsOf(client, table);
  const r = await client.query(
    `INSERT INTO ${table} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)
     ON CONFLICT DO NOTHING`, [JSON.stringify(rows)]);
  return r.rowCount;
}

async function restorePeople(client, kind, ids) {
  if (!ids.length) return 0;
  const table = kind === 'horse' ? 'horses' : 'riders';
  const { rows } = await client.query(
    `SELECT * FROM archived_people WHERE kind = $1 AND id = ANY($2::uuid[]) AND restored_at IS NULL FOR UPDATE`, [kind, ids]);
  const n = await reinsert(client, table, rows.map((p) => p.row));
  await reinsert(client, `${kind}_aliases`, rows.flatMap((p) => p.aliases));
  // A not-duplicate mark only comes back once both sides exist again.
  const marks = rows.flatMap((p) => p.not_duplicates);
  if (marks.length) {
    const live = new Set((await client.query(`SELECT id FROM ${table} WHERE id = ANY($1::uuid[])`,
      [marks.flatMap((m) => [m.a_id, m.b_id])])).rows.map((r) => r.id));
    await reinsert(client, `${kind}_not_duplicates`, marks.filter((m) => live.has(m.a_id) && live.has(m.b_id)));
  }
  if (kind === 'horse') {
    for (const p of rows) {
      if (p.media.length) await client.query('UPDATE media SET horse_id = $2 WHERE id = ANY($1::uuid[]) AND horse_id IS NULL', [p.media, p.id]);
    }
  }
  await client.query('UPDATE archived_people SET restored_at = NOW() WHERE kind = $1 AND id = ANY($2::uuid[])', [kind, rows.map((p) => p.id)]);
  return n;
}

// Runs inside the caller's transaction (dry run = caller rolls back).
async function restoreClass(client, classId, actorId) {
  const { rows: rounds } = await client.query(
    'SELECT id, row FROM archived_results WHERE class_id = $1 AND restored_at IS NULL FOR UPDATE', [classId]);
  if (!rounds.length) return { results: 0, horses: 0, riders: 0, skipped: 0 };
  const horseIds = [...new Set(rounds.map((r) => r.row.horse_id))];
  const riderIds = [...new Set(rounds.map((r) => r.row.rider_id))];
  const ids = async (sql, list) => new Set((await client.query(sql, [list])).rows.map((r) => r.id));
  const plan = planRestore(rounds, {
    liveHorses: await ids('SELECT id FROM horses WHERE id = ANY($1::uuid[])', horseIds),
    liveRiders: await ids('SELECT id FROM riders WHERE id = ANY($1::uuid[])', riderIds),
    archivedHorses: await ids("SELECT id FROM archived_people WHERE kind = 'horse' AND id = ANY($1::uuid[])", horseIds),
    archivedRiders: await ids("SELECT id FROM archived_people WHERE kind = 'rider' AND id = ANY($1::uuid[])", riderIds),
  });
  const horses = await restorePeople(client, 'horse', plan.horses);
  const riders = await restorePeople(client, 'rider', plan.riders);
  const results = await reinsert(client, 'round_results', plan.rounds.map((r) => r.row));
  await client.query('UPDATE archived_results SET restored_at = NOW(), restored_by = $2 WHERE id = ANY($1::uuid[])',
    [plan.rounds.map((r) => r.id), actorId || null]);
  if (results) await client.query('UPDATE classes SET is_active = TRUE WHERE id = $1 AND is_active IS FALSE', [classId]);
  await client.query('SELECT esnz_recalc_class($1)', [classId]);
  return { results, horses, riders, skipped: plan.skipped.length };
}

module.exports = { planRestore, restoreClass };
