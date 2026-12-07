// Organiser console rules (migration 140, ESNZ spec 6.1): show basics input,
// the build checklist that gates Publish and Close, the lifecycle state, and
// the date shift used when a show is cloned. Routes in routes/organiserShows.js.
const { LiveInputError } = require('./liveScoring');
const { EMAIL_RE } = require('../config');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAYMENT_METHODS = ['cash', 'bank', 'free'];
const DAY_MS = 86400000;
const MAX_SHOW_DAYS = 14;

const text = (v, label, max, { required = false } = {}) => {
  const t = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (required && !t) throw new LiveInputError(`${label} is required`);
  if (t.length > max) throw new LiveInputError(`${label} is too long (max ${max} characters)`);
  return t || null;
};
const date = (v, label) => {
  const t = String(v || '');
  if (!DATE_RE.test(t) || Number.isNaN(Date.parse(`${t}T00:00:00Z`))) throw new LiveInputError(`${label} must be a date`);
  return t;
};
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

// NZ season of a show date: August to July ("2026-2027").
function seasonOf(day) {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  return m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

// Create / edit body. `partial` = only the fields sent (autosave of one field).
function cleanShow(body, { partial = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(b, k);
  const out = {};
  if (has('name')) out.name = text(b.name, 'Show name', 160, { required: true });
  if (has('venue')) out.venue = text(b.venue, 'Venue', 160, { required: true });
  if (has('region')) out.region = text(b.region, 'Region', 60);
  if (has('description')) out.description = text(b.description, 'Public summary', 2000);
  if (has('date_start')) out.date_start = date(b.date_start, 'First day');
  if (has('date_end')) out.date_end = date(b.date_end || b.date_start, 'Last day');
  if (b.contact_name !== undefined) out.contact_name = text(b.contact_name, 'Contact name', 120);
  if (b.contact_phone !== undefined) {
    out.contact_phone = text(b.contact_phone, 'Contact phone', 40);
    if (out.contact_phone && !/^[+\d][\d\s()-]{5,39}$/.test(out.contact_phone)) throw new LiveInputError('Enter a valid phone number, or leave it empty');
  }
  if (b.combined_roles !== undefined) {
    if (typeof b.combined_roles !== 'boolean') throw new LiveInputError('combined_roles must be true or false');
    out.combined_roles = b.combined_roles;
  }
  return out;
}

// Dates after a partial edit: both present, in order, not longer than two weeks.
function checkDates(start, end) {
  if (end < start) throw new LiveInputError('The last day is before the first day');
  if (daysBetween(start, end) > MAX_SHOW_DAYS) throw new LiveInputError(`A show can run at most ${MAX_SHOW_DAYS + 1} days`);
}

// Office entry payment: how it was paid, or 'unpaid' (pay later).
function cleanPayment(v) {
  const m = String(v || 'unpaid');
  if (m !== 'unpaid' && !PAYMENT_METHODS.includes(m)) throw new LiveInputError('Payment must be cash, bank transfer, free or unpaid');
  return m;
}

// Lifecycle shown on the console. No show_state row = a show from before the
// console existed: published.
function lifecycle(state, eventActive) {
  if (state?.closed_at) return 'closed';
  if (state && !state.published_at) return 'draft';
  return eventActive === false ? 'hidden' : 'published';
}

// The build checklist (spec 6.1: one list of what is missing, each item says
// where to fix it). show = event + state + settings, classes = live classes
// with starters, team = show_team rows, pendingOrders = unpaid open orders.
// Returns steps [{ key, label, tab, done, issues: [text] }] in lifecycle order.
function checklist({ show, classes, team, pendingOrders = 0, now = Date.now() }) {
  const issues = { basics: [], programme: [], entries: [], team: [], publish: [], run: [], results: [], close: [] };
  if (!show.venue || show.venue === 'TBC') issues.basics.push('Add the venue');
  if (!show.contact_email && !show.contact_phone) issues.basics.push('Add a contact email or phone for riders');
  if (!classes.length) issues.programme.push('Add at least one class');
  for (const c of classes) {
    if (c.class_date < show.date_start || c.class_date > show.date_end) issues.programme.push(`${c.name}: the date is outside the show days`);
    if (!c.starts_at) issues.programme.push(`${c.name}: set the start time`);
  }
  const open = classes.filter((c) => c.entries_open && c.entry_fee_cents != null);
  if (!open.length) issues.entries.push('Open at least one class for online entry (fee + Online entries on)');
  if (!show.opens_at) issues.entries.push('Set when entries open');
  if (!show.closes_at) issues.entries.push('Set when entries close');
  if (show.closes_at && new Date(show.closes_at).getTime() <= now && !show.published_at) issues.entries.push('Entries close in the past, move the closing time');
  const roles = new Set(team.map((t) => t.role));
  if (!show.combined_roles) {
    if (!roles.has('scorer')) issues.team.push('Add a scorer, or allow the organiser to score (small show)');
    if (!roles.has('verifier')) issues.team.push('Add a verifier, or allow the organiser to sign off (small show)');
  }
  const buildOpen = ['basics', 'programme', 'entries', 'team'].some((k) => issues[k].length);
  if (!show.published_at) issues.publish.push(buildOpen ? 'Fix the items above, then publish' : 'Preview the show page, then publish');
  const ran = classes.some((c) => c.status !== 'scheduled');
  if (!ran) issues.run.push('No class has started yet');
  const notOfficial = classes.filter((c) => c.status !== 'official' && c.starters > 0);
  for (const c of notOfficial) issues.results.push(`${c.name}: ${c.status === 'live' ? 'still running or waiting for sign-off' : 'not run yet'}`);
  if (pendingOrders) issues.close.push(`${pendingOrders} unpaid ${pendingOrders === 1 ? 'entry' : 'entries'}: mark paid or cancel`);
  if (!show.closed_at && !issues.results.length && !issues.close.length) issues.close.push('Everything is official, close the show');
  const step = (key, label, tab, done) => ({ key, label, tab, done, issues: done ? [] : issues[key] });
  return [
    step('basics', 'Basics', 'build', !issues.basics.length),
    step('programme', 'Programme', 'build', !issues.programme.length),
    step('entries', 'Entries and money', 'build', !issues.entries.length),
    step('team', 'Team and scoring', 'build', !issues.team.length),
    step('publish', 'Preview and publish', 'overview', !!show.published_at),
    step('run', 'Run event', 'run', ran),
    step('results', 'Results official', 'results', ran && !issues.results.length),
    step('close', 'Close', 'close', !!show.closed_at),
  ];
}

// What must be fixed before Publish (build steps) or Close.
const publishBlockers = (steps) => steps.filter((s) => ['basics', 'programme', 'entries', 'team'].includes(s.key)).flatMap((s) => s.issues);
const closeBlockers = (steps) => steps.filter((s) => ['results'].includes(s.key)).flatMap((s) => s.issues)
  .concat(steps.find((s) => s.key === 'close').issues.filter((t) => t.includes('unpaid')));

// Clone: a class date moves by the same number of days as the show.
function shiftDate(day, fromStart, toStart) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + daysBetween(fromStart, toStart));
  return d.toISOString().slice(0, 10);
}

// Team member by email (an existing EQIndex account).
function cleanMember(body) {
  const b = body && typeof body === 'object' ? body : {};
  const email = String(b.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) throw new LiveInputError('Enter the email of their EQIndex account');
  if (!['scorer', 'verifier', 'entries'].includes(b.role)) throw new LiveInputError('Pick a role: scorer, verifier or entry secretary');
  return { email, role: b.role };
}

function cleanNotice(body) {
  const b = body && typeof body === 'object' ? body : {};
  const message = text(b.message, 'Notice', 500, { required: true });
  return { message, urgent: b.urgent === true };
}

// Running late in one ring: the classes on that day and ring from the given
// class on (or after it) that are not official yet, in programme order.
// An empty ring is the main arena, as on the programme.
const MAX_SHIFT = 600; // "Start now" can move a ring by hours when a class starts much later
const MAX_DELAY = 600;
const ringOf = (c) => String(c.ring || '').trim().toLowerCase() || 'main arena';
function cleanShift(b) {
  const x = b && typeof b === 'object' ? b : {};
  const minutes = Number(x.minutes);
  if (!Number.isInteger(minutes) || minutes === 0 || Math.abs(minutes) > MAX_SHIFT) throw new LiveInputError(`Shift by a whole number of minutes, up to ${MAX_SHIFT}`);
  if (!/^[0-9a-f-]{36}$/i.test(String(x.from_class_id || ''))) throw new LiveInputError('Pick the class to shift from');
  return { minutes, from_class_id: x.from_class_id, include_from: x.include_from !== false };
}
function shiftTargets(classes, { from_class_id: fromId, include_from: include }) {
  const from = classes.find((c) => c.id === fromId);
  if (!from) return null;
  const sameRing = classes
    .filter((c) => c.class_date === from.class_date && ringOf(c) === ringOf(from))
    .sort((a, b) => String(a.starts_at || '99:99').localeCompare(String(b.starts_at || '99:99')) || (a.class_no ?? 999) - (b.class_no ?? 999));
  const at = sameRing.findIndex((c) => c.id === fromId);
  return sameRing.slice(include ? at : at + 1).filter((c) => c.status !== 'official');
}
const clampDelay = (d) => Math.max(-MAX_DELAY, Math.min(MAX_DELAY, d));

module.exports = {
  cleanShift, shiftTargets, clampDelay, MAX_SHIFT,
  cleanShow, checkDates, cleanPayment, lifecycle, checklist, publishBlockers, closeBlockers,
  shiftDate, seasonOf, cleanMember, cleanNotice, daysBetween, PAYMENT_METHODS,
};
