import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changedFields, daysUntil, eventSaveError, eventDays, eventStatus, splitEvents, validateEvent,
} from '../organizer-events.mjs';

const NOW = Date.parse('2026-11-28T00:00:00Z'); // 1 PM 28 Nov in NZ

test('eventStatus uses NZ today and inclusive end dates', () => {
  assert.equal(eventStatus({ date_start: '2026-12-06', date_end: '2026-12-07' }, NOW), 'upcoming');
  assert.equal(eventStatus({ date_start: '2026-11-27', date_end: '2026-11-28' }, NOW), 'live');
  assert.equal(eventStatus({ date_start: '2026-11-28T00:00:00.000Z', date_end: null }, NOW), 'live');
  assert.equal(eventStatus({ date_start: '2026-11-20', date_end: '2026-11-27' }, NOW), 'past');
});

test('splitEvents puts the soonest upcoming and the latest past first', () => {
  const { current, past } = splitEvents([
    { id: 'a', date_start: '2027-01-10', date_end: '2027-01-10' },
    { id: 'b', date_start: '2026-12-01', date_end: '2026-12-01' },
    { id: 'c', date_start: '2026-10-01', date_end: '2026-10-01' },
    { id: 'd', date_start: '2026-11-01', date_end: '2026-11-02' },
  ], NOW);
  assert.deepEqual(current.map((e) => e.id), ['b', 'a']);
  assert.deepEqual(past.map((e) => e.id), ['d', 'c']);
});

test('eventDays and daysUntil count whole days', () => {
  assert.equal(eventDays('2026-12-06', '2026-12-06'), 1);
  assert.equal(eventDays('2026-12-06', '2026-12-08'), 3);
  assert.equal(eventDays('2026-12-08', '2026-12-06'), 0);
  assert.equal(eventDays('', ''), 0);
  assert.equal(daysUntil('2026-11-29', NOW), 1);
  assert.equal(daysUntil('2026-11-20', NOW), 0);
});

test('validateEvent flags missing fields and a backwards range', () => {
  const e = validateEvent({ name: ' ', venue: '', date_start: '', date_end: '', description: '' });
  assert.deepEqual(Object.keys(e).sort(), ['date_end', 'date_start', 'name', 'venue']);
  const back = validateEvent({ name: 'A', venue: 'B', date_start: '2026-12-07', date_end: '2026-12-06', description: '' });
  assert.deepEqual(Object.keys(back), ['date_end']);
  assert.deepEqual(validateEvent({ name: 'A', venue: 'B', date_start: '2026-12-06', date_end: '2026-12-06', description: '' }), {});
  assert.ok(validateEvent({ name: 'A', venue: 'B', date_start: '2026-12-06', date_end: '2026-12-06', description: 'x'.repeat(1001) }).description);
});

test('changedFields only returns edited, trimmed values', () => {
  const before = { name: 'Show', venue: 'Park', region: '', date_start: '2026-12-06', date_end: '2026-12-06', description: '' };
  assert.deepEqual(changedFields(before, { ...before, venue: ' Park ' }), {});
  assert.deepEqual(changedFields(before, { ...before, region: 'Auckland' }), { region: 'Auckland' });
});

test('eventSaveError turns API errors into sentences', () => {
  assert.match(eventSaveError('this event already exists — ask an admin'), /^An event with this name/);
  assert.equal(eventSaveError('need {name}'), 'Need {name}');
  assert.equal(eventSaveError(''), 'Something went wrong. Try again.');
});

test('sharePercent shows the live organizer rate, never a guessed number', async () => {
  const { sharePercent } = await import('../organizer-events.mjs');
  assert.equal(sharePercent(0.1), '10%');
  assert.equal(sharePercent(0.125), '12.5%');
  assert.equal(sharePercent(0), '0%');
  assert.equal(sharePercent(undefined), 'a share');
  assert.equal(sharePercent('junk'), 'a share');
  assert.equal(sharePercent(2), 'a share');
});
