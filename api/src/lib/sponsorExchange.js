// Sponsor Exchange on EQMarket (migration 166): the rules, no database here.
// Riders with an approved claim put up a sponsor profile, brands post
// ambassador briefs, riders apply. EQ only relays the first message by email.
const { EMAIL_RE } = require('./auth');

const LEVELS = ['pony', 'junior', 'young_rider', 'amateur', 'open'];
const OFFERS = ['logo_gear', 'social_posts', 'clinic', 'product_photos', 'stand_appearance'];
const SEEKING = ['product', 'cash', 'discount', 'mix'];
const NETWORKS = ['instagram', 'facebook', 'tiktok'];
const APPLICATION_STATUSES = ['new', 'shortlisted', 'declined'];
const PITCH_MAX = 600;
const MESSAGE_MAX = 1000;
const FOLLOWERS_MAX = 100_000_000;
// Anti-spam (plan, Moderation): first messages one brand may send a day.
const FIRST_CONTACTS_PER_DAY = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class SponsorExchangeInputError extends Error {}
const fail = (msg) => { throw new SponsorExchangeInputError(msg); };

const text = (v, max) => {
  const t = String(v ?? '').trim();
  return t ? t.slice(0, max) : null;
};
const required = (v, max, label) => text(v, max) || fail(`${label} is required`);
const oneOf = (v, list, label) => (list.includes(v) ? v : fail(`${label} is not one of the choices`));
const someOf = (v, list) => [...new Set((Array.isArray(v) ? v : []).filter((x) => list.includes(x)))];

function email(v, label) {
  const e = text(v, 200)?.toLowerCase();
  if (!e || !EMAIL_RE.test(e)) fail(`${label} must be a valid email address`);
  return e;
}

function date(v, label) {
  const d = String(v || '');
  if (!DATE_RE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) fail(`${label} must be a date`);
  return d;
}

// Today in New Zealand as YYYY-MM-DD: deadlines are NZ dates.
const nzToday = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });

// Up to one link per network, https only, followers self-reported.
function cleanSocials(v) {
  const out = [];
  for (const s of Array.isArray(v) ? v : []) {
    if (!s || !NETWORKS.includes(s.network) || out.some((x) => x.network === s.network)) continue;
    const url = text(s.url, 300);
    if (!url) continue;
    let u;
    try { u = new URL(url); } catch { fail('Social links must be full https:// addresses'); }
    if (u.protocol !== 'https:') fail('Social links must be full https:// addresses');
    const raw = s.followers;
    const followers = raw === null || raw === undefined || raw === '' ? null : Number(raw);
    if (followers !== null && (!Number.isInteger(followers) || followers < 0 || followers > FOLLOWERS_MAX)) fail('Followers must be a whole number');
    out.push({ network: s.network, url: u.toString(), followers });
  }
  return out;
}

// Rider settings form -> row values. A junior must give a guardian email.
function cleanProfile(b = {}) {
  const isJunior = b.is_junior === true;
  return {
    pitch: required(b.pitch, PITCH_MAX, 'Your pitch'),
    region: text(b.region, 60),
    target_level: b.target_level ? oneOf(b.target_level, LEVELS, 'Level') : null,
    offers: someOf(b.offers, OFFERS),
    seeking: oneOf(b.seeking || 'mix', SEEKING, 'What you are looking for'),
    socials: cleanSocials(b.socials),
    is_junior: isJunior,
    guardian_email: isJunior ? email(b.guardian_email, 'Parent or guardian email') : null,
  };
}

// Status after the rider saves: "Open to sponsors" off pauses the profile.
// The first time on it waits for an admin, after one approval it goes live.
function profileStatus({ open, reviewed }) {
  if (!open) return 'paused';
  return reviewed ? 'live' : 'pending';
}

// Brand brief form -> row values. On create the apply-by date can't be past.
function cleanBrief(b = {}, { today = nzToday(), create = false } = {}) {
  const v = {
    brand_name: required(b.brand_name, 120, 'Brand name'),
    title: required(b.title, 120, 'Title'),
    levels: someOf(b.levels, LEVELS),
    region: text(b.region, 60),
    discipline: text(b.discipline, 60) || 'show_jumping',
    riders_wanted: Number(b.riders_wanted ?? 1),
    gives: oneOf(b.gives, SEEKING, 'What you give'),
    gives_amount: text(b.gives_amount, 120),
    asks: required(b.asks, 1000, 'What you ask of riders'),
    period_start: date(b.period_start, 'Start date'),
    period_end: date(b.period_end, 'End date'),
    apply_by: date(b.apply_by, 'Apply by date'),
    requirements: text(b.requirements, 600),
  };
  if (!v.levels.length) fail('Pick at least one level');
  if (!Number.isInteger(v.riders_wanted) || v.riders_wanted < 1 || v.riders_wanted > 50) fail('Number of riders must be 1 to 50');
  if (v.period_end < v.period_start) fail('End date must be after the start date');
  if (v.apply_by > v.period_end) fail('Apply by date must be before the end date');
  if (create && v.apply_by < today) fail('Apply by date can not be in the past');
  return v;
}

// A Postgres DATE as YYYY-MM-DD. node-postgres reads DATE as local midnight,
// so the local parts are the stored day.
function dateKey(v) {
  if (!(v instanceof Date)) return v ? String(v).slice(0, 10) : null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
}

// A brief takes applications while it is live and its apply-by date has not passed.
const briefIsOpen = (b, today = nzToday()) => b.status === 'live' && dateKey(b.apply_by) >= today;
// What the list shows: a live brief past its date reads as closed even
// before the sweep (routes) writes it.
const briefStatus = (b, today = nzToday()) => (b.status === 'live' && !briefIsOpen(b, today) ? 'closed' : b.status);

function cleanMessage(v, { required: need = true } = {}) {
  const m = text(v, MESSAGE_MAX);
  if (need && (!m || m.length < 10)) fail('Write a short message (at least 10 characters)');
  return m;
}

// Who receives a brand's message to a rider. Under 18: the guardian, with
// the rider copied. The rider's own address never reaches the brand.
function contactRecipients(profile, riderEmail) {
  if (profile.is_junior) return { to: profile.guardian_email, cc: riderEmail || undefined };
  return { to: riderEmail, cc: undefined };
}

// The public card: never the rider's email, the guardian's email or the owner id.
function publicProfile(p) {
  return {
    id: p.id, rider_id: p.rider_id, rider_name: p.rider_name, rider_slug: p.rider_slug || null,
    status: p.status, pitch: p.pitch, region: p.region, target_level: p.target_level,
    offers: p.offers || [], seeking: p.seeking, socials: p.socials || [], is_junior: p.is_junior,
    card: p.card || null, updated_at: p.updated_at,
  };
}

module.exports = {
  LEVELS, OFFERS, SEEKING, NETWORKS, APPLICATION_STATUSES, PITCH_MAX, FIRST_CONTACTS_PER_DAY, DAY_MS,
  SponsorExchangeInputError, nzToday, dateKey, cleanProfile, cleanSocials, profileStatus, cleanBrief,
  briefIsOpen, briefStatus, cleanMessage, contactRecipients, publicProfile,
};
