import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFingerprint, saveCheck, loadCheck, clearCheck, CHECK_TTL_MS } from '../resultDrafts.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const rows = [{ class_name: 'Open 1.10m', rider_name: 'Ann', horse_name: 'Bolt', faults: 4 }];
const target = { event_id: 'e1' };
const preview = { dry_run: true, rows: [{ line: 0, ok: true }], summary: { ok: 1 } };

test('saved check comes back after reload while rows are unchanged', () => {
  const s = mem();
  const fp = checkFingerprint(rows, target);
  saveCheck(s, 'd1', fp, preview, 1000);
  const back = loadCheck(s, 'd1', checkFingerprint(JSON.parse(JSON.stringify(rows)), target), 2000);
  assert.deepEqual(back.rows, preview.rows);
  assert.equal(back.checkedAt, 1000);
});

test('any row edit drops the saved check', () => {
  const s = mem();
  saveCheck(s, 'd1', checkFingerprint(rows, target), preview, 1000);
  const edited = [{ ...rows[0], faults: 8 }];
  assert.equal(loadCheck(s, 'd1', checkFingerprint(edited, target), 2000), null);
  assert.equal(s.m.size, 0);
});

test('expired, other draft, cleared, broken storage', () => {
  const s = mem();
  const fp = checkFingerprint(rows, target);
  saveCheck(s, 'd1', fp, preview, 0);
  assert.equal(loadCheck(s, 'd2', fp, 1), null);
  assert.equal(loadCheck(s, 'd1', fp, CHECK_TTL_MS + 1), null);
  saveCheck(s, 'd1', fp, preview, 0);
  clearCheck(s, 'd1');
  assert.equal(loadCheck(s, 'd1', fp, 1), null);
  const bad = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
  saveCheck(bad, 'd1', fp, preview);
  assert.equal(loadCheck(bad, 'd1', fp), null);
  assert.equal(loadCheck(null, 'd1', fp), null);
});

test('rows of a one-event draft drop their own event columns', async () => {
  const { rowsForTarget } = await import('../resultDrafts.js');
  const rows = [{ class_name: 'A', event_name: 'HB A&P', rider_name: 'X' }, { class_name: 'B' }];
  assert.deepEqual(rowsForTarget(rows, { event_id: 'e1' }), [{ class_name: 'A', rider_name: 'X' }, { class_name: 'B' }]);
  assert.equal(rowsForTarget(rows, { event: { name: 'x' } }), rows);
});

test('failed approved rows are counted, stale or unapproved ones are not', async () => {
  const { failedApproved } = await import('../resultDrafts.js');
  const rows = [{ k: 'a' }, { k: 'b' }, { k: 'a' }];
  const preview = { rows: [{ line: 1, ok: false }, { line: 2, ok: false }, { line: 3, ok: true }] };
  assert.equal(failedApproved(preview, rows, ['a'], (r) => r.k), 1);
  assert.equal(failedApproved({ ...preview, stale: true }, rows, ['a'], (r) => r.k), 0);
  assert.equal(failedApproved(null, rows, ['a'], (r) => r.k), 0);
});
