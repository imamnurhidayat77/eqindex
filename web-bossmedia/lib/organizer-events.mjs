// Pure helpers for the organizer "My events" page (node --test can import them).
import { isoDayNZ } from './studio-format.mjs';

export const EVENT_LIMITS = { name: 120, venue: 120, description: 1000 };
export const EMPTY_EVENT = { name: '', venue: '', region: '', date_start: '', date_end: '', description: '' };

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (v) => String(v || '').slice(0, 10);

// Upcoming, live (today is inside the dates) or past, in NZ time.
export function eventStatus(ev, now = Date.now()) {
  const today = isoDayNZ(now);
  const start = dayOf(ev.date_start);
  const end = dayOf(ev.date_end) || start;
  if (!start) return 'upcoming';
  if (start > today) return 'upcoming';
  if (end < today) return 'past';
  return 'live';
}

// Whole days from today (NZ) to the given day, 0 for today or earlier.
export function daysUntil(day, now = Date.now()) {
  const n = eventDays(isoDayNZ(now), dayOf(day)) - 1;
  return n > 0 ? n : 0;
}

// Live and upcoming first (soonest on top), then past (latest on top).
export function splitEvents(rows, now = Date.now()) {
  const current = [], past = [];
  for (const ev of rows || []) (eventStatus(ev, now) === 'past' ? past : current).push(ev);
  current.sort((a, b) => dayOf(a.date_start).localeCompare(dayOf(b.date_start)));
  past.sort((a, b) => dayOf(b.date_start).localeCompare(dayOf(a.date_start)));
  return { current, past };
}

// Inclusive length in days, 0 when the range is not valid.
export function eventDays(start, end) {
  if (!ISO_DAY.test(start) || !ISO_DAY.test(end || start)) return 0;
  const days = Math.round((Date.parse(end || start) - Date.parse(start)) / DAY_MS) + 1;
  return days > 0 ? days : 0;
}

// Field errors for the new/edit event form. Mirrors the API rules
// (name, venue and both dates required, end not before start).
export function validateEvent(form) {
  const errors = {};
  const name = String(form.name || '').trim();
  const venue = String(form.venue || '').trim();
  if (!name) errors.name = 'Give the event a name.';
  else if (name.length > EVENT_LIMITS.name) errors.name = `Keep it under ${EVENT_LIMITS.name} characters.`;
  if (!venue) errors.venue = 'Where is it held?';
  else if (venue.length > EVENT_LIMITS.venue) errors.venue = `Keep it under ${EVENT_LIMITS.venue} characters.`;
  if (!ISO_DAY.test(form.date_start || '')) errors.date_start = 'Pick the first day.';
  if (!ISO_DAY.test(form.date_end || '')) errors.date_end = 'Pick the last day.';
  else if (!errors.date_start && form.date_end < form.date_start) errors.date_end = 'The last day can’t be before the first day.';
  if (String(form.description || '').length > EVENT_LIMITS.description) {
    errors.description = `Keep it under ${EVENT_LIMITS.description} characters.`;
  }
  return errors;
}

// Form state from an API event row (dates trimmed to YYYY-MM-DD).
export function formFromEvent(ev) {
  return {
    name: ev.name || '', venue: ev.venue || '', region: ev.region || '',
    date_start: dayOf(ev.date_start), date_end: dayOf(ev.date_end || ev.date_start),
    description: ev.description || '',
  };
}

// Only the fields that changed, so an edit never rewrites untouched columns.
export function changedFields(before, after) {
  const out = {};
  for (const k of Object.keys(EMPTY_EVENT)) {
    const a = String(after[k] ?? '').trim();
    if (a !== String(before[k] ?? '').trim()) out[k] = a;
  }
  return out;
}

// API errors are terse and lowercase; give the organizer a sentence to act on.
export function eventSaveError(message) {
  const m = String(message || '').trim();
  if (/already exists/i.test(m)) {
    return 'An event with this name already starts on that day. Ask Boss Media to link it to your account instead of listing it twice.';
  }
  if (/no organizer profile/i.test(m)) return 'Your organizer account is still waiting for approval. You can list events once it is approved.';
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : 'Something went wrong. Try again.';
}

// The organizer share as shown in copy ("10%", "12.5%"), from the live admin
// rate the wallet API returns. 'a share' while unknown, so copy never
// promises a number the admin has changed.
export function sharePercent(rate) {
  const n = Number(rate);
  if (rate === null || rate === undefined || rate === '' || !Number.isFinite(n) || n < 0 || n > 1) return 'a share';
  return `${Math.round(n * 1000) / 10}%`;
}
