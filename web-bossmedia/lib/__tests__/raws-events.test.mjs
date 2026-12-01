import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterRawsEvents, rawsCountLabel, rawsUploadHref } from '../raws-events.mjs';

const events = [
  { id: '1', name: 'Auckland Spring Festival', venue: 'Woodhill', region: 'Auckland' },
  { id: '2', name: 'Takapoto Showjumping', venue: null, region: 'Hawke’s Bay' },
];

test('empty search keeps every event', () => {
  assert.equal(filterRawsEvents(events, '  ').length, 2);
});

test('search matches every word across name, venue and region', () => {
  assert.deepEqual(filterRawsEvents(events, 'spring woodhill').map((e) => e.id), ['1']);
  assert.deepEqual(filterRawsEvents(events, 'HAWKE').map((e) => e.id), ['2']);
  assert.deepEqual(filterRawsEvents(events, 'spring takapoto'), []);
});

test('count label and upload link', () => {
  assert.equal(rawsCountLabel(0), 'No Raws yet');
  assert.equal(rawsCountLabel(1), '1 Raw');
  assert.equal(rawsCountLabel(12), '12 Raws');
  assert.equal(rawsUploadHref('a b'), '/raws/upload?event=a%20b');
});

test('only events that started today or earlier (NZ date) are shown', async () => {
  const { startedEvents, nzToday } = await import('../raws-events.mjs');
  // 1 Dec 2026 02:30 UTC is already 1 Dec 15:30 in Auckland.
  assert.equal(nzToday(new Date('2026-11-30T12:00:00Z')), '2026-12-01');
  const list = [
    { id: 'past', date_start: '2026-11-28T00:00:00.000Z' },
    { id: 'today', date_start: '2026-12-01T00:00:00.000Z' },
    { id: 'future', date_start: '2026-12-02T00:00:00.000Z' },
    { id: 'nodate', date_start: null },
  ];
  assert.deepEqual(startedEvents(list, '2026-12-01').map((e) => e.id), ['past', 'today']);
});

test('groups keep order and split by start month', async () => {
  const { groupByMonth } = await import('../raws-events.mjs');
  const g = groupByMonth([
    { id: 'a', date_start: '2026-11-28T00:00:00.000Z' },
    { id: 'b', date_start: '2026-11-02T00:00:00.000Z' },
    { id: 'c', date_start: '2026-10-25T00:00:00.000Z' },
  ]);
  assert.deepEqual(g.map((x) => [x.label, x.events.map((e) => e.id)]), [['November 2026', ['a', 'b']], ['October 2026', ['c']]]);
});

test('pageOf slices, clamps and reports the range', async () => {
  const { pageOf } = await import('../raws-events.mjs');
  const list = Array.from({ length: 30 }, (_, i) => i);
  assert.deepEqual((({ pages, current, from, to }) => [pages, current, from, to])(pageOf(list, 3, 12)), [3, 3, 25, 30]);
  assert.equal(pageOf(list, 99, 12).current, 3);
  assert.equal(pageOf(list, 0, 12).current, 1);
  assert.deepEqual((({ pages, from, to }) => [pages, from, to])(pageOf([], 1, 12)), [1, 0, 0]);
});
