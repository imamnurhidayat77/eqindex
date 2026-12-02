import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inTab, seasonCounts, calendarNotes, resultsSource, mergeDefaults, canFix, fixBody } from '../season.js';

const ev = (o) => ({ status: 'Completed', open_drafts: [], issues: [], duplicate_of: null, calendar: null, ...o });

test('tabs pick the events that need that kind of work', () => {
  assert.equal(inTab(ev({ status: 'Awaiting results' }), 'awaiting'), true);
  assert.equal(inTab(ev({ open_drafts: [{ id: 'd' }] }), 'review'), true);
  assert.equal(inTab(ev({ duplicate_of: { id: 'x', name: 'X' } }), 'calendar'), true);
  assert.equal(inTab(ev({}), 'calendar'), false);
  const c = seasonCounts({ events: [ev({ issues: ['name'] }), ev({ status: 'Awaiting results' })], missing: [{}], new_event_drafts: [{}] });
  assert.deepEqual(c, { all: 2, awaiting: 1, review: 1, calendar: 2 });
});

test('calendar notes say what differs in words', () => {
  const notes = calendarNotes(ev({
    issues: ['name', 'dates'],
    calendar: { name: 'Rotorua Spring Show', date_start: '2026-09-25', date_end: '2026-09-27' },
  }));
  assert.deepEqual(notes, ['Calendar name: Rotorua Spring Show', 'Calendar dates: 25–27 Sep 2026']);
  assert.deepEqual(calendarNotes(ev({ issues: ['not_on_calendar'] })), ['Not on the ESNZ calendar']);
});

test('results source prefers what was imported and flags a mismatch', () => {
  assert.deepEqual(resultsSource(ev({ draft_source: 'EQUIPE', expected_source: 'EQUIPE' })), { label: 'Equipe', note: '' });
  assert.deepEqual(resultsSource(ev({ draft_source: 'OTHER', expected_source: 'MAIN_EVENTS' })), { label: 'Other', note: 'calendar says Main Events' });
  assert.deepEqual(resultsSource(ev({ expected_source: 'EVOEVENTS' })), { label: 'EvoEvents', note: 'expected' });
  assert.deepEqual(resultsSource(ev({})), { label: '', note: '' });
});

test('merging away a calendar shell takes its name and ESNZ link', () => {
  assert.deepEqual(mergeDefaults({ source: 'ESNZ' }), ['name', 'esnz']);
  assert.deepEqual(mergeDefaults({ source: 'MANUAL' }), []);
});

test('Fix… shows where there is something to decide, and sends only changes', () => {
  assert.equal(canFix(ev({})), false);
  assert.equal(canFix(ev({ status: 'Awaiting results' })), true);
  assert.equal(canFix(ev({ no_results_expected: true, status: 'No results expected' })), true);
  const e = ev({ calendar_ok: false, no_results_expected: true });
  assert.equal(fixBody(e, { calendar_ok: false, no_results_expected: true }), null);
  assert.deepEqual(fixBody(e, { use_dates: true, calendar_ok: true, no_results_expected: true }), { use_dates: true, calendar_ok: true });
  assert.deepEqual(fixBody(e, { calendar_ok: false, no_results_expected: false }), { no_results_expected: false });
});
