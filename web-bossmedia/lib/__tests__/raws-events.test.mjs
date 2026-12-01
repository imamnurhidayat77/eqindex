import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsWithRaws, filterRawsEvents, groupRawsEventsByMonth, isRawsEventLive, rawsCountLabel, rawsDateBlock, rawsUploadHref, startedRawsEvents } from '../raws-events.mjs';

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

test('future events stay hidden until their first NZ day', () => {
  const now = new Date('2026-12-01T02:00:00Z'); // 1 Dec, 3pm in NZ
  const list = [
    { id: 'tomorrow', date_start: '2026-12-02T00:00:00Z' },
    { id: 'today', date_start: '2026-12-01T00:00:00Z' },
    { id: 'past', date_start: '2026-11-28T00:00:00Z' },
    { id: 'undated', date_start: null },
  ];
  assert.deepEqual(startedRawsEvents(list, now).map((e) => e.id), ['today', 'past']);
});

test('live badge only while today is inside the event dates', () => {
  const now = new Date('2026-11-28T22:00:00Z'); // 29 Nov in NZ
  assert.equal(isRawsEventLive({ date_start: '2026-11-28T00:00:00Z', date_end: '2026-11-29T00:00:00Z' }, now), true);
  assert.equal(isRawsEventLive({ date_start: '2026-11-21T00:00:00Z', date_end: '2026-11-22T00:00:00Z' }, now), false);
});

test('events group into month sections in list order', () => {
  const groups = groupRawsEventsByMonth([
    { id: 'a', date_start: '2026-11-28T00:00:00Z' },
    { id: 'b', date_start: '2026-11-13T00:00:00Z' },
    { id: 'c', date_start: '2026-10-30T00:00:00Z' },
  ]);
  assert.deepEqual(groups.map((g) => [g.label, g.events.map((e) => e.id)]),
    [['November 2026', ['a', 'b']], ['October 2026', ['c']]]);
});

test('date block shows the day range and month in NZ time', () => {
  assert.deepEqual(rawsDateBlock({ date_start: '2026-11-28T00:00:00Z', date_end: '2026-11-29T00:00:00Z' }), { days: '28–29', month: 'Nov' });
  assert.deepEqual(rawsDateBlock({ date_start: '2026-11-30T00:00:00Z', date_end: '2026-12-02T00:00:00Z' }), { days: '30–2', month: 'Nov – Dec' });
  assert.deepEqual(rawsDateBlock({ date_start: '2026-11-14T00:00:00Z', date_end: null }), { days: '14', month: 'Nov' });
});

test('with Raws only keeps events that have published Raws', () => {
  assert.deepEqual(eventsWithRaws([{ id: 'a', raws: 3 }, { id: 'b', raws: 0 }, { id: 'c' }]).map((e) => e.id), ['a']);
});
