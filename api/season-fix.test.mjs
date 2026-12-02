// Unit: Season page helpers: ESNZ calendar check, duplicate hints, event
// merge columns, draft reopened after Pull back to review (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { calendarFor, compareCalendar, likelyDuplicates } = require('./src/lib/esnzCalendar.js');
const { mergeFields, reopenedDraft } = require('./src/lib/eventFix.js');

const show = (o) => ({ esnz_id: 'x', name: 'X', venue: 'V', date_start: '2026-10-10', date_end: '2026-10-11', ...o });
const ev = (o) => ({ id: 'e', name: 'X', venue: 'V', date_start: '2026-10-10', date_end: '2026-10-11', external_event_id: null, ...o });

test('2026-2027 calendar loads and has ids, dates and sources', () => {
  const shows = calendarFor('2026-2027');
  assert.ok(shows.length > 60);
  assert.ok(shows.every((s) => s.esnz_id && /^\d{4}-\d{2}-\d{2}$/.test(s.date_start) && s.date_end >= s.date_start));
  assert.equal(shows.find((s) => s.name === 'Takapoto Showjumping').results_source, 'EQUIPE');
  assert.equal(calendarFor('2019-2020'), null);
});

test('an event with the calendar id matches even when renamed, and the name is flagged', () => {
  const shows = [show({ esnz_id: 'rot', name: 'Rotorua Spring Show', date_start: '2026-09-25', date_end: '2026-09-27' })];
  const { byEvent, missing } = compareCalendar(shows, [ev({ id: 'a', name: 'Rotorua Show Jumping', external_event_id: 'rot', date_start: '2026-09-26', date_end: '2026-09-27' })]);
  assert.deepEqual(byEvent.get('a').issues, ['name', 'dates']);
  assert.equal(missing.length, 0);
});

test('without an id, close dates and a similar name match; punctuation is not a difference', () => {
  const shows = [show({ esnz_id: 'egm', name: 'Egmont A&P Association – EQUESTRIAN ONLY' }), show({ esnz_id: 'other', name: 'Lets Jump' })];
  const { byEvent, missing } = compareCalendar(shows, [ev({ id: 'a', name: 'Egmont A&P Association - Equestrian Only' })]);
  assert.deepEqual(byEvent.get('a').issues, ['esnz_id']);
  assert.deepEqual(missing.map((s) => s.esnz_id), ['other']);
});

test('an event far from any calendar date is not on the calendar', () => {
  const { byEvent } = compareCalendar([show({ name: 'Taupo GP' })], [ev({ id: 'a', name: 'Taupo GP', date_start: '2026-12-10', date_end: '2026-12-11' })]);
  assert.deepEqual(byEvent.get('a').issues, ['not_on_calendar']);
});

test('likely duplicates pair same-show events, not neighbours', () => {
  const d = likelyDuplicates([
    ev({ id: 'a', name: 'Feilding IA&P Spring Show 2026', date_start: '2026-09-18', date_end: '2026-09-20' }),
    ev({ id: 'b', name: 'Feilding IA&P Spring Show', date_start: '2026-09-19', date_end: '2026-09-20' }),
    ev({ id: 'c', name: 'Nelson Spring Showjumping', date_start: '2026-09-19', date_end: '2026-09-20' }),
  ]);
  assert.equal(d.get('a'), 'b');
  assert.equal(d.get('b'), 'a');
  assert.equal(d.has('c'), false);
});

test('merge copies the chosen parts and fills only empty columns', () => {
  const from = { name: 'Official', date_start: 'd1', date_end: 'd2', season: 's', source: 'ESNZ', external_show_id: 'id', external_event_id: 'id', tier: 'Grand Prix', series_flags: ['J'], slug: 'off', region: 'Manawatu', description: 'x' };
  const into = { name: 'Mine', date_start: 'd0', date_end: 'd2', season: 's', source: 'MANUAL', external_show_id: null, external_event_id: null, tier: null, series_flags: null, slug: 'mine', region: 'Taranaki', description: null };
  assert.deepEqual(mergeFields(from, into, ['name']), { name: 'Official', tier: 'Grand Prix', description: 'x' });
  const all = mergeFields(from, into, ['name', 'dates', 'esnz']);
  assert.equal(all.date_start, 'd1');
  assert.equal('date_end' in all, false); // same value, not rewritten
  assert.equal(all.region, undefined); // kept event already has one
  assert.deepEqual(all.series_flags, ['J']);
});

test('a reopened draft approves its published classes again and drops links to removed classes', () => {
  const draft = {
    approved: ['B|'], published: ['A|', 'C|'], skipped: ['C|'],
    records: [{ class_name: 'A', class_id: 'gone' }, { class_name: 'B', class_id: 'kept' }, { class_name: 'D' }],
  };
  const out = reopenedDraft(draft, new Set(['kept']));
  assert.deepEqual(out.approved.sort(), ['A|', 'B|']);
  assert.deepEqual(out.records, [{ class_name: 'A' }, { class_name: 'B', class_id: 'kept' }, { class_name: 'D' }]);
});
