import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessSource, sourceLabel, unpublishedRows, approvedRows, eventChoices, newEventProblem } from '../resultDrafts.js';
import { classKey } from '../importReview.js';

const recs = [
  { class_name: 'Open 1.10m', class_date: '2026-11-14', rider_name: 'Ann', horse_name: 'Bolt' },
  { class_name: 'Pony 1.00m', class_date: '2026-11-14', rider_name: 'Kim', horse_name: 'Dot' },
  { class_name: 'Open Horse 1.10m', class_raw: 'Open 1.10m', class_date: '2026-11-14', rider_name: 'Lee', horse_name: 'Max' },
];

test('class key matches the API (original title + date)', () => {
  assert.equal(classKey(recs[2]), 'Open 1.10m|2026-11-14');
});

test('source guess and labels', () => {
  assert.equal(guessSource('equipe'), 'EQUIPE');
  assert.equal(guessSource('evoevents-rule'), 'EVOEVENTS');
  assert.equal(guessSource('ai'), '');
  assert.equal(guessSource('csv-rule', 'main-events-12572-northland.csv'), 'MAIN_EVENTS');
  assert.equal(sourceLabel('MAIN_EVENTS'), 'Main Events');
  assert.equal(sourceLabel('junk'), 'Other');
});

test('published classes leave the table and indexes map back', () => {
  const { rows, at } = unpublishedRows(recs, ['Open 1.10m|2026-11-14']);
  assert.deepEqual(rows.map((r) => r.rider_name), ['Kim']);
  assert.deepEqual(at, [1]);
  assert.equal(unpublishedRows(recs, []).rows.length, 3);
});

test('approved rows keep file order', () => {
  assert.deepEqual(approvedRows(recs, ['Open 1.10m|2026-11-14']).map((r) => r.rider_name), ['Ann', 'Lee']);
});

test('eventChoices: started events newest first, then upcoming soonest first, with date ranges', () => {
  const events = [
    { id: 'a', name: 'Old', date_start: '2026-10-10T00:00:00.000Z', date_end: '2026-10-11T00:00:00.000Z' },
    { id: 'b', name: 'Next week', date_start: '2026-12-11T00:00:00.000Z', date_end: '2026-12-13T00:00:00.000Z' },
    { id: 'c', name: 'Taupo WC', date_start: '2026-11-27T00:00:00.000Z', date_end: '2026-11-29T00:00:00.000Z' },
    { id: 'd', name: 'Far', date_start: '2027-03-18T00:00:00.000Z', date_end: null },
  ];
  const out = eventChoices(events, '2026-12-02');
  assert.deepEqual(out.map((o) => o.value), ['c', 'a', 'b', 'd']);
  assert.equal(out[0].label, 'Taupo WC · 27–29 Nov 2026');
  assert.equal(out[3].label, 'Far · 18 Mar 2027');
});

test('newEventProblem checks name, start date and end after start', () => {
  assert.equal(newEventProblem({ name: '', date_start: '2026-11-27' }), 'New event needs a name.');
  assert.equal(newEventProblem({ name: 'X', date_start: '' }), 'New event needs a start date.');
  assert.equal(newEventProblem({ name: 'X', date_start: '2026-11-27', date_end: '2026-11-26' }), 'The end date is before the start date.');
  assert.equal(newEventProblem({ name: 'X', date_start: '2026-11-27', date_end: '' }), '');
  assert.equal(newEventProblem({ name: 'X', date_start: '2026-11-27', date_end: '2026-11-29' }), '');
});
