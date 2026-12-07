// Unit: admin show filters and the EQEvents admin Overview summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { showsIn, showsSummary } from '../shows-admin.mjs';

const TODAY = '2027-01-10';
const SHOWS = [
  { id: 1, state: 'published', date_start: '2027-01-20', date_end: '2027-01-21', live_classes: 0, paid_entries: 12 },
  { id: 2, state: 'published', date_start: '2027-01-10', date_end: '2027-01-11', live_classes: 2, paid_entries: '30' },
  { id: 3, state: 'draft', date_start: '2027-02-01', date_end: '2027-02-02', live_classes: 0, paid_entries: 0 },
  { id: 4, state: 'closed', date_start: '2026-12-01', date_end: '2026-12-02', live_classes: 0, paid_entries: 50 },
];

test('showsIn: filters match Admin > Live shows tabs', () => {
  assert.deepEqual(showsIn(SHOWS, 'live', TODAY).map((s) => s.id), [2]);
  assert.deepEqual(showsIn(SHOWS, 'upcoming', TODAY).map((s) => s.id), [1, 2]);
  assert.deepEqual(showsIn(SHOWS, 'past', TODAY).map((s) => s.id), [4]);
  assert.deepEqual(showsIn(null, 'all', TODAY), []);
});

test('showsSummary: counts, paid entries of coming shows only, running show first', () => {
  const s = showsSummary(SHOWS, TODAY);
  assert.equal(s.live, 1);
  assert.equal(s.upcoming, 2);
  assert.equal(s.drafts, 1);
  assert.equal(s.paidEntries, 42);
  assert.deepEqual(s.next.map((x) => x.id), [2, 1]);
});
