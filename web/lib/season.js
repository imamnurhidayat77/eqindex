// Season page (Admin → Season): which events need work, and the words for
// each problem. Pure, unit-tested.
import { fmtRange } from './dates.js';
import { sourceLabel } from './resultDrafts.js';

export const SEASON_TABS = [
  { value: 'all', label: 'All' },
  { value: 'awaiting', label: 'Awaiting results' },
  { value: 'review', label: 'In review' },
  { value: 'calendar', label: 'Calendar check' },
];

const needsCalendarFix = (e) => e.issues.length > 0 || !!e.duplicate_of;

export function inTab(e, tab) {
  if (tab === 'awaiting') return e.status === 'Awaiting results';
  if (tab === 'review') return e.open_drafts.length > 0;
  if (tab === 'calendar') return needsCalendarFix(e);
  return true;
}

export function seasonCounts(data) {
  const events = data?.events || [];
  return {
    all: events.length,
    awaiting: events.filter((e) => inTab(e, 'awaiting')).length,
    review: events.filter((e) => inTab(e, 'review')).length + (data?.new_event_drafts?.length || 0),
    calendar: events.filter(needsCalendarFix).length + (data?.missing?.length || 0),
  };
}

// One line per calendar problem, in plain words.
export function calendarNotes(e) {
  const out = [];
  if (e.duplicate_of) out.push(`Looks like the same show as "${e.duplicate_of.name}"`);
  if (e.issues.includes('not_on_calendar')) out.push('Not on the ESNZ calendar');
  const c = e.calendar;
  if (!c) return out;
  if (e.issues.includes('name')) out.push(`Calendar name: ${c.name}`);
  if (e.issues.includes('dates')) out.push(`Calendar dates: ${fmtRange(c.date_start, c.date_end)}`);
  if (e.issues.includes('esnz_id')) out.push(e.external_event_id ? 'ESNZ id differs from the calendar' : 'No ESNZ id yet');
  return out;
}

// Where the results come from: what was imported, else Charles' calendar colour.
export function resultsSource(e) {
  if (e.draft_source) {
    const differs = e.expected_source && e.expected_source !== e.draft_source;
    return { label: sourceLabel(e.draft_source), note: differs ? `calendar says ${sourceLabel(e.expected_source)}` : '' };
  }
  if (e.expected_source) return { label: sourceLabel(e.expected_source), note: 'expected' };
  return { label: '', note: '' };
}

// Merge dialog: what to take from the event that goes away. A calendar
// shell brings the official name and ESNZ link; anything else nothing.
export function mergeDefaults(from) {
  return from?.source === 'ESNZ' ? ['name', 'esnz'] : [];
}
