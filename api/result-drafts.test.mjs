// Unit: results review drafts — input checks, class keys, approval rules (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  classKey, csvToRecords, cleanRecords, cleanTarget, cleanSource, nextApprovals, cleanApproved, draftStatus, markPublished, MAX_ROWS, skippedClasses, unskip,
} = require('./src/lib/resultDrafts.js');

const row = (cls, rider, horse, extra = {}) => ({ class_name: cls, rider_name: rider, horse_name: horse, class_date: '2026-11-14', ...extra });
const A = 'Open 1.10m|2026-11-14';
const B = 'Pony 1.00m|2026-11-14';

test('class key uses the original title when the class was renamed', () => {
  assert.equal(classKey(row('Open 1.10m', 'r', 'h')), A);
  assert.equal(classKey(row('Open Horse 1.10m', 'r', 'h', { class_raw: 'Open 1.10m' })), A);
  assert.equal(classKey({ class_name: 'X' }), 'X|');
});

test('CSV headers are renamed to the review table fields', () => {
  const recs = csvToRecords('Class,Rider,Horse,Place,Date\nOpen 1.10m,Ann Lee,Bolt,1,2026-11-14\n,,,,\n');
  assert.deepEqual(recs, [{ class_name: 'Open 1.10m', rider_name: 'Ann Lee', horse_name: 'Bolt', placing: '1', class_date: '2026-11-14' }]);
  assert.throws(() => csvToRecords('class,rider,horse'), /header row/);
});

test('records must be flat rows with class, rider and horse', () => {
  assert.equal(cleanRecords([row('Open 1.10m', 'Ann', 'Bolt', { ungrounded: ['horse'], placing: 1 })]).length, 1);
  assert.throws(() => cleanRecords([]), /No results/);
  assert.throws(() => cleanRecords([row('Open', 'Ann', '')]), /rider and a horse/);
  assert.throws(() => cleanRecords([{ rider_name: 'a', horse_name: 'b' }]), /no class name/);
  assert.throws(() => cleanRecords([row('Open', 'Ann', 'Bolt', { nested: { a: 1 } })]), /plain values/);
  assert.throws(() => cleanRecords([row('Open', 'Ann', 'Bolt', { notes: 'x'.repeat(1001) })]), /too long/);
  assert.throws(() => cleanRecords(Array(MAX_ROWS + 1).fill(row('a', 'b', 'c'))), /Too many rows/);
  assert.throws(() => cleanRecords('nope'), /No results/);
});

test('target is an event id or a complete new event', () => {
  const id = '3f2b8c1e-9d4a-4b6f-8e2a-1c3d5e7f9a0b';
  assert.deepEqual(cleanTarget({ event_id: id }), { event_id: id, event: null });
  assert.deepEqual(cleanTarget({ event: { name: ' Wanganui A&P ', date_start: '2026-11-14' } }).event,
    { name: 'Wanganui A&P', date_start: '2026-11-14', date_end: '2026-11-14' });
  assert.throws(() => cleanTarget({ event_id: "1' OR 1=1" }), /UUID/);
  assert.throws(() => cleanTarget({}), /Pick the event/);
  assert.deepEqual(cleanTarget({}, [row('a', 'b', 'c', { event_name: 'Show', date_start: '2026-11-14' })]), { event_id: null, event: null });
  assert.throws(() => cleanTarget({}, [row('a', 'b', 'c', { event_name: 'Show' })]), /Pick the event/);
  assert.equal(cleanTarget({ event: { name: 'X', date_start: '2026-11-14', region: ' Waikato ', evil: 1 } }).event.region, 'Waikato');
  assert.throws(() => cleanTarget({ event: { name: 'X', date_start: '14/11/2026' } }), /start date/);
  assert.equal(cleanSource('MAIN_EVENTS'), 'MAIN_EVENTS');
  assert.equal(cleanSource('drop table'), 'OTHER');
});

test('an edit drops the approval of the changed class only', () => {
  const before = [row('Open 1.10m', 'Ann', 'Bolt'), row('Pony 1.00m', 'Kim', 'Dot')];
  const after = [row('Open 1.10m', 'Ann', 'Bolt II'), row('Pony 1.00m', 'Kim', 'Dot')];
  assert.deepEqual(nextApprovals(before, after, [A, B], []), [B]);
  assert.deepEqual(nextApprovals(before, before, [A, B, 'ghost|'], []), [A, B]);
  // Stored rows come back from JSONB with their keys in another order.
  const reordered = before.map((r) => Object.fromEntries(Object.entries(r).reverse()));
  assert.deepEqual(nextApprovals(reordered, before, [A, B], []), [A, B]);
});

test('published classes are read-only and never approved again', () => {
  const before = [row('Open 1.10m', 'Ann', 'Bolt'), row('Pony 1.00m', 'Kim', 'Dot')];
  assert.throws(() => nextApprovals(before, [before[1]], [], [A]), /published class/);
  assert.deepEqual(nextApprovals(before, before, [A, B], [A]), [B]);
  assert.deepEqual(cleanApproved(before, [A, B, B, 7], [A]), [B]);
});

test('publishing moves approved classes and closes the draft when all are live', () => {
  const recs = [row('Open 1.10m', 'Ann', 'Bolt'), row('Pony 1.00m', 'Kim', 'Dot')];
  const first = markPublished(recs, [A], [], [A, B]);
  assert.deepEqual(first, { approved: [], published: [A], status: 'open' });
  const second = markPublished(recs, [B], first.published, [B]);
  assert.equal(second.status, 'published');
  assert.throws(() => markPublished(recs, [], [], [A]), /Nothing approved/);
});

test('skipped classes count as settled, but a draft with nothing live stays open', () => {
  const recs = [row('Open 1.10m', 'Ann', 'Bolt'), row('Pony 1.00m', 'Kim', 'Dot')];
  assert.deepEqual(cleanApproved(recs, [A, B], [], [B]), [A]);
  assert.equal(draftStatus(recs, [], [A, B]), 'open');
  assert.equal(draftStatus(recs, [A], [B]), 'published');
  assert.equal(markPublished(recs, [A], [], [A], [B]).status, 'published');
});

test("Don't publish classes: listed per class, and can be taken back", () => {
  const recs = [
    { class_name: 'Open 1.10m', class_date: '2026-11-14', rider_name: 'Ann', horse_name: 'Bolt' },
    { class_name: 'Open 1.10m', class_date: '2026-11-14', rider_name: 'Kim', horse_name: 'Dot' },
    { class_name: 'Pony 90cm', class_date: '2026-11-15', rider_name: 'Lu', horse_name: 'Pip' },
  ];
  const k1 = classKey(recs[0]), k2 = classKey(recs[2]);
  assert.deepEqual(skippedClasses(recs, [k1]), [{ key: k1, class_name: 'Open 1.10m', class_date: '2026-11-14', rows: 2 }]);
  assert.deepEqual(skippedClasses(recs, []), []);
  assert.deepEqual(unskip([k1, k2], [k1]), { skipped: [k2], status: 'open' });
  assert.throws(() => unskip([k1], ['nope|x']), /not marked/);
  assert.throws(() => unskip([k1], []), /Pick at least one/);
});
