// Runs POST /admin/import in chunks: the Vercel proxy kills requests past
// ~30s and prod rows cost ~0.5s each over the ocean link, so big imports go
// in 50-row chunks. Each chunk is its own transaction, so a commit can stop
// part-way: the result then carries failedAt (first unsaved record index)
// and the caller resumes from there with the same batchId. The server dup
// check reads committed rows, so a retried chunk never double-imports.
// Shared by the Import Assistant (validate) and Results review (publish).
export const IMPORT_CHUNK = 50;

// target: { event_id } or { event: { name, date_start, date_end, venue } }.
// acks: { series_ack, names_ack, provisional_ack } (commit only).
// options: sent with every chunk, check and commit alike (e.g. update_existing).
export async function runImportChunks(call, records, { dry, from = 0, batchId = null, acks = {}, target = {}, options = {}, onProgress = () => {} }) {
  const rows = [];
  const evAgg = {};
  const blocking = new Map();
  let updated = 0;
  const phase = dry ? 'Validating' : 'Publishing';
  const result = (extra) => {
    const ok = rows.filter((r) => r.ok).length;
    return {
      dry_run: dry, rows, ...extra,
      summary: {
        total: records.length - from, ok, failed: rows.length - ok, updated, enriched: 0, events: Object.values(evAgg),
        series_blocking: [...blocking].map(([name, n]) => ({ name, rows: n })),
      },
    };
  };
  for (let i = from; i < records.length; i += IMPORT_CHUNK) {
    onProgress({ done: i, total: records.length, phase });
    // `ungrounded` travels so the server can enforce the same name gate.
    const body = { records: records.slice(i, i + IMPORT_CHUNK), dry_run: dry, ...target, ...options };
    if (!dry) {
      body.batch_id = batchId;
      for (const [k, on] of Object.entries(acks)) if (on) body[k] = true;
    }
    let d;
    try {
      d = await call('/admin/import', { method: 'POST', body: JSON.stringify(body) });
    } catch (e) {
      if (dry) throw e;
      return result({ failedAt: i, error: e.message });
    }
    for (const r of d.rows) rows.push({ ...r, line: i + r.line - 1 });
    updated += d.summary.updated || 0;
    for (const e of d.summary.events || []) {
      (evAgg[e.id] ||= { ...e, ok: 0, failed: 0 }).ok += e.ok;
      evAgg[e.id].failed += e.failed;
    }
    for (const b of d.summary.series_blocking || []) blocking.set(b.name, (blocking.get(b.name) || 0) + b.rows);
  }
  onProgress({ done: records.length, total: records.length, phase });
  return result({});
}
