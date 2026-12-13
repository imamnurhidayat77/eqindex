// Sponsor enquiries and volunteer jobs for organiser shows (migration 152):
// input checks for the public forms and the console. Routes in routes/showHelp.js.
const { LiveInputError, UUID_RE } = require('./liveScoring');
const { EMAIL_RE } = require('../config');

const ENQUIRY_STATUSES = ['new', 'contacted', 'agreed', 'declined'];
const MAX_JOBS = 60;
const MAX_PEOPLE = 200;
const MAX_OFFER_CENTS = 10000000;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const text = (v, label, max, { required = false } = {}) => {
  const t = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (required && !t) throw new LiveInputError(`${label} is required`);
  if (t.length > max) throw new LiveInputError(`${label} is too long (max ${max} characters)`);
  return t || null;
};
// Longer free text keeps its line breaks.
const note = (v, label, max) => {
  const t = String(v ?? '').trim().replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  if (t.length > max) throw new LiveInputError(`${label} is too long (max ${max} characters)`);
  return t || null;
};
const email = (v) => {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t || t.length > 200 || !EMAIL_RE.test(t)) throw new LiveInputError('Enter a valid email address');
  return t;
};
const phone = (v) => {
  const t = text(v, 'Phone', 40);
  if (t && !/^[+\d][\d\s()-]{5,}$/.test(t)) throw new LiveInputError('Phone number looks wrong');
  return t;
};

// Public "sponsor this show / class" form.
function cleanEnquiry(body) {
  const b = body && typeof body === 'object' ? body : {};
  let offer = null;
  if (!(b.offer === undefined || b.offer === null || String(b.offer).trim() === '')) {
    const n = Number(String(b.offer).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0 || n * 100 > MAX_OFFER_CENTS) throw new LiveInputError('Offer must be an amount in dollars');
    offer = Math.round(n * 100);
  }
  const classId = b.live_class_id ? String(b.live_class_id) : null;
  if (classId && !UUID_RE.test(classId)) throw new LiveInputError('Unknown class');
  return {
    live_class_id: classId,
    business: text(b.business, 'Business name', 120, { required: true }),
    name: text(b.name, 'Your name', 120, { required: true }),
    email: email(b.email),
    phone: phone(b.phone),
    offer_cents: offer,
    message: note(b.message, 'Message', 1000),
  };
}

// Console: a volunteer job. partial = only the fields sent.
function cleanJob(body, { partial = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const has = (k) => !partial || k in b;
  const out = {};
  if (has('title')) out.title = text(b.title, 'Job', 80, { required: true });
  if (has('job_date')) {
    const d = String(b.job_date ?? '').trim();
    if (d && !DATE_RE.test(d)) throw new LiveInputError('Day must be a date');
    out.job_date = d || null;
  }
  for (const [k, label] of [['starts_at', 'Start time'], ['ends_at', 'Finish time']]) {
    if (!has(k)) continue;
    const t = String(b[k] ?? '').trim().slice(0, 5);
    if (t && !TIME_RE.test(t)) throw new LiveInputError(`${label} must be HH:MM (24 hour)`);
    out[k] = t || null;
  }
  if (out.starts_at && out.ends_at && out.ends_at <= out.starts_at) throw new LiveInputError('Finish time must be after the start time');
  if (has('people_needed')) {
    const n = Number(b.people_needed ?? 1);
    if (!Number.isInteger(n) || n < 1 || n > MAX_PEOPLE) throw new LiveInputError(`People needed must be 1 to ${MAX_PEOPLE}`);
    out.people_needed = n;
  }
  if (has('reward')) out.reward = text(b.reward, 'Thank-you', 160);
  if (has('note')) out.note = text(b.note, 'Job note', 300);
  if (partial && !Object.keys(out).length) throw new LiveInputError('Nothing to change');
  return out;
}

// Public "I can help" form.
function cleanSignup(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!UUID_RE.test(String(b.job_id || ''))) throw new LiveInputError('Pick a job');
  return {
    job_id: String(b.job_id),
    name: text(b.name, 'Your name', 120, { required: true }),
    email: email(b.email),
    phone: phone(b.phone),
    note: text(b.note, 'Note', 300),
  };
}

const spotsLeft = (job) => Math.max(0, job.people_needed - (job.taken || 0));

// One volunteer list per show (migration 169 view show_volunteers): the
// EQMedia crew and everyone who signed up for a job. $1 = event id.
const VOLUNTEERS_SQL = `SELECT signup_id, job_id, job_title, job_date::TEXT AS job_date, to_char(starts_at, 'HH24:MI') AS starts_at,
       user_id, name, email, phone, note, created_at, on_crew
  FROM show_volunteers WHERE event_id = $1 ORDER BY created_at`;

// Rows of that list folded into one entry per person (account, else email),
// with the jobs they took, in sign-up order.
function groupVolunteers(rows) {
  const people = new Map();
  for (const r of rows) {
    const key = r.user_id ? `u:${r.user_id}` : `e:${String(r.email || '').trim().toLowerCase()}`;
    let p = people.get(key);
    if (!p) {
      p = { key, user_id: r.user_id || null, name: r.name, email: r.email, phone: r.phone || null, note: r.note || null,
        on_crew: false, jobs: [] };
      people.set(key, p);
    }
    p.on_crew = p.on_crew || !!r.on_crew;
    p.phone = p.phone || r.phone || null;
    if (r.signup_id) p.jobs.push({ signup_id: r.signup_id, job_id: r.job_id, title: r.job_title, job_date: r.job_date || null, starts_at: r.starts_at || null });
  }
  return [...people.values()];
}

module.exports = {
  VOLUNTEERS_SQL, groupVolunteers, ENQUIRY_STATUSES, MAX_JOBS, cleanEnquiry, cleanJob, cleanSignup, spotsLeft };
