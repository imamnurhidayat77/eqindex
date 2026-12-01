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
