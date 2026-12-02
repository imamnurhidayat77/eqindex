// Import Assistant review table: group mapped records by class and work out
// which rows need a human look. Pure (no React) so it is unit-tested.

export const ISSUE_LABELS = {
  ungrounded: 'name not in source',
  failed: 'failed validation',
  no_series: 'series class, no series_key',
  placing: 'check placings',
  similar_horse: 'similar horse exists',
  similar_rider: 'similar rider exists',
};
// Neutral facts from the dry-run: shown as badges, never counted as issues
// (a new show is full of new horses — flagging them hid the real problems).
export const INFO_LABELS = { new_horse: 'new horse', new_rider: 'new rider', new_class: 'new class', provisional: 'provisional' };

const isFinished = (r) => (r.status || 'finished') === 'finished';
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

// Standard competition ranking: each sorted placing repeats the previous one
// (a tie) or equals its position. 1,1,3 is fine; 1,2,4 and 1,1,2 are not.
// Mirrors placingWarnings in api/src/lib/assist.js.
export function placingsLookWrong(places) {
  return oddPlacings(places).length > 0;
}
// Positions (into `places`) that break the ranking — only these rows get the
// warning, so one gap does not flag a whole 190-row class.
export function oddPlacings(places) {
  const order = places.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  return order.filter(([p], k) => p !== k + 1 && p !== order[k - 1]?.[0]).map(([, i]) => i);
}

// Failed dry-run rows grouped by error message, most frequent first:
// [{ message, count, indexes: Set(record index) }].
export function failureSummary(preview) {
  const byMessage = new Map();
  for (const r of preview?.rows || []) {
    if (r.ok) continue;
    for (const message of r.errors?.length ? r.errors : ['failed']) {
      if (!byMessage.has(message)) byMessage.set(message, { message, count: 0, indexes: new Set() });
      const m = byMessage.get(message);
      m.count++;
      m.indexes.add(r.line - 1);
    }
  }
  return [...byMessage.values()].sort((a, b) => b.count - a.count);
}
export const DUPLICATE_ERROR = 'duplicate of an existing round';

// One class of an import: original title + date. Results review approves
// by this key (mirrors classKey in api/src/lib/resultDrafts.js).
export function classKey(record) {
  return `${record.class_raw || record.class_name || ''}|${record.class_date || ''}`;
}

// records: analysis.records. preview: the latest dry-run for THESE records
// (rows carry 1-based `line` = record index + 1), or null.
// Returns [{ key, name, date, rows: [{ index, record, result, issues, info }], issueCount, failedCount }].
// acks: { seriesAck, namesAck } — issues the admin already confirmed are
// no longer counted (the yellow boxes above the table hold the decision).
// Display order inside a class: placed rows by placing, then the other
// finishers by penalties, then rows that did not finish. Ties keep file order.
const num = (v) => { const n = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(n) ? null : n; };
function resultRank(rec) {
  const place = parseInt(rec.placing, 10);
  if (isFinished(rec) && place >= 1) return [0, place];
  if (isFinished(rec)) return [1, (num(rec.faults) ?? 0) + (num(rec.time_faults) ?? 0)];
  return [2, 0];
}
function byResult(a, b) {
  const [ga, va] = resultRank(a.record), [gb, vb] = resultRank(b.record);
  return ga - gb || va - vb || a.index - b.index;
}

// Link back to the class on the results site (Main Events CSV v12+). Only
// https links are kept: the value comes from an uploaded file.
function sourceUrl(v) {
  const s = String(v || '').trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : '';
}

export function reviewGroups(records, preview, { seriesAck = false, namesAck = false } = {}) {
  const results = new Map((preview?.rows || []).map((r) => [r.line - 1, r]));
  const blocking = new Set((preview?.summary?.series_blocking || []).map((b) => b.name));
  const groups = new Map();
  (records || []).forEach((record, index) => {
    // The original title tells classes apart: two classes can clean to the
    // same name ("Open Horse 1.35m" as class 5 and class 7).
    const raw = record.class_raw || record.class_name || '';
    const key = classKey(record);
    if (!groups.has(key)) groups.set(key, { key, name: record.class_name || '', raw, date: record.class_date || '', url: sourceUrl(record.source_url), rows: [] });
    const result = results.get(index) || null;
    const issues = [], info = [];
    if (record.ungrounded?.length && !namesAck) issues.push('ungrounded');
    if (result && !result.ok) issues.push('failed');
    if (blocking.has(record.class_name) && !record.series_key && !seriesAck) issues.push('no_series');
    if (result?.ok) {
      // A suggestion already taken (name now equals it) is no longer an issue.
      for (const [f, field] of [['similar_horse', 'horse_name'], ['similar_rider', 'rider_name']]) {
        const sim = result.preview?.[f];
        if (sim && sameText(sim.name, record[field]) === false) issues.push(f);
      }
      for (const f of Object.keys(INFO_LABELS)) if (result.preview?.[f]) info.push(f);
    }
    if (record.results_approved === false) info.push('provisional');
    groups.get(key).rows.push({ index, record, result, issues, info });
  });
  return [...groups.values()].map((g) => {
    const placed = g.rows.filter((row) => isFinished(row.record) && parseInt(row.record.placing, 10) >= 1);
    for (const i of oddPlacings(placed.map((row) => parseInt(row.record.placing, 10)))) placed[i].issues.push('placing');
    return {
      ...g,
      rows: [...g.rows].sort(byResult),
      issueCount: g.rows.filter((row) => row.issues.length).length,
      failedCount: g.rows.filter((row) => row.issues.includes('failed')).length,
    };
  });
}

// New analysis with replaced records and recounted stats (edit/delete).
// Rename one class (the rows of a review group). The original title stays
// in class_raw, so the import keeps the edited name as is and still finds
// the class and its series by the original.
export function renameClass(records, indexes, name) {
  const to = String(name || '').trim();
  if (!to) return records;
  const pick = new Set(indexes);
  return records.map((r, i) => (pick.has(i)
    ? { ...r, class_raw: r.class_raw || r.class_name, class_name: to }
    : r));
}

// Series belongs to the class (classes.series_key), so it is set on every
// row of the class at once. '' clears it.
export function setClassSeries(records, indexes, key) {
  const pick = new Set(indexes);
  return records.map((r, i) => {
    if (!pick.has(i)) return r;
    const { series_key, ...rest } = r;
    return key ? { ...rest, series_key: key } : rest;
  });
}

export function withRecords(analysis, records) {
  return {
    ...analysis,
    records,
    stats: { ...analysis.stats, rounds: records.length, with_series: records.filter((r) => r.series_key).length },
  };
}

// Why Commit is locked, in the order the admin must act; null = unlocked.
export function commitLockReason({ fileBlocked, preview, resume, seriesBlockingCount = 0, seriesAck, ungroundedCount = 0, namesAck, provisionalCount = 0, provisionalAck }) {
  if (fileBlocked) return 'File could not be read reliably';
  if (resume) return 'Resume the stopped commit below';
  if (!preview || preview.dry_run === false) return 'Validate first';
  if (preview.stale) return 'Rows changed — validate again';
  if (ungroundedCount > 0 && !namesAck) return 'Check the flagged names';
  if (seriesBlockingCount > 0 && !seriesAck) return 'Confirm the series classes';
  if (provisionalCount > 0 && !provisionalAck) return 'Confirm provisional results';
  return null;
}
