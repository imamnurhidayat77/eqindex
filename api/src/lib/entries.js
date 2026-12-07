// Online entries for live classes (migration 138, demo of the full journey):
// input checks and the order reference. Routes in routes/entries.js.
const crypto = require('crypto');
const { EMAIL_RE } = require('../config');
const { UUID_RE, LiveInputError } = require('./liveScoring');

const MAX_CLASSES = 20;
const MAX_EXTRAS = 20;
// Minutes an unpaid entry keeps its places (Stripe Checkout's shortest expiry).
const HOLD_MINUTES = 30;
const MAX_NAME = 120;
const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I
const REF_LEN = 6;

function name(v, label) {
  const t = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (!t) throw new LiveInputError(`${label} is required`);
  if (t.length > MAX_NAME) throw new LiveInputError(`${label} is too long`);
  // At least two letters: "$" or "2" are typos, never a name.
  if ((t.match(/\p{L}/gu) || []).length < 2) throw new LiveInputError(`${label} does not look like a name`);
  return t;
}

// POST /entries body -> clean order input.
function cleanEntry(body, { office = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  if (!UUID_RE.test(String(b.event_id || ''))) throw new LiveInputError('Unknown show');
  const ids = Array.isArray(b.class_ids) ? [...new Set(b.class_ids.map(String))] : [];
  if (!ids.length) throw new LiveInputError('Pick at least one class');
  if (ids.length > MAX_CLASSES) throw new LiveInputError(`At most ${MAX_CLASSES} classes per entry`);
  if (!ids.every((id) => UUID_RE.test(id))) throw new LiveInputError('Unknown class');
  const email = String(b.email || '').trim().toLowerCase();
  if ((email || !office) && (!EMAIL_RE.test(email) || email.length > 200)) throw new LiveInputError('Enter a valid email address');
  const phone = String(b.phone || '').trim();
  if (phone && !/^[+\d][\d\s()-]{5,39}$/.test(phone)) throw new LiveInputError('Enter a valid phone number, or leave it empty');
  const extraIds = Array.isArray(b.extra_ids) ? [...new Set(b.extra_ids.map(String))] : [];
  if (extraIds.length > MAX_EXTRAS || !extraIds.every((id) => UUID_RE.test(id))) throw new LiveInputError('Unknown extra');
  return {
    event_id: b.event_id, class_ids: ids, extra_ids: extraIds, email, phone: phone || null,
    rider_name: name(b.rider_name, 'Rider name'), horse_name: name(b.horse_name, 'Horse name'),
  };
}

// The show's entry window at `now` (ms): 'soon' before it opens, 'closed'
// after it closes, else 'open'. No settings row = open.
function windowState(settings, now = Date.now()) {
  const at = (v) => (v ? new Date(v).getTime() : null);
  const opens = at(settings?.opens_at), closes = at(settings?.closes_at);
  if (opens !== null && now < opens) return 'soon';
  if (closes !== null && now >= closes) return 'closed';
  return 'open';
}

// Places a capped class still has: cap minus starters and entries being paid. null = no cap.
const placesLeft = (max, taken) => (max == null ? null : Math.max(0, max - taken));

// Refuses classes that are not open for entry in this show, full classes,
// unknown extras, and classes above an extra's height limit. Required extras
// are always added. Returns { total, extras } (extras = the lines to store).
// office: an entry taken by the show office (late or on the day) may go into
// any class that is not signed off, over the place limit, fee 0 if none set.
function priceEntry(eventId, wanted, classes, { extras = [], chosen = [], office = false } = {}) {
  const byId = new Map(classes.map((c) => [c.id, c]));
  let total = 0;
  for (const id of wanted) {
    const c = byId.get(id);
    if (!c || c.event_id !== eventId) throw new LiveInputError('One of the classes is not part of this show');
    if (office) {
      if (c.status === 'official') throw new LiveInputError(`${c.name} is signed off`);
      total += c.entry_fee_cents || 0;
      continue;
    }
    if (!c.entries_open || c.entry_fee_cents === null || c.status !== 'scheduled') {
      throw new LiveInputError(`Entries for ${c.name} are closed`);
    }
    if (c.places_left === 0) throw new LiveInputError(`${c.name} is full`);
    total += c.entry_fee_cents;
  }
  const offered = new Map(extras.filter((x) => x.event_id === eventId && x.active !== false).map((x) => [x.id, x]));
  for (const id of chosen) if (!offered.has(id)) throw new LiveInputError('One of the extras is not offered at this show');
  const lines = [...offered.values()].filter((x) => x.required || chosen.includes(x.id));
  for (const x of lines) {
    if (x.max_height_cm == null) continue;
    const tooHigh = wanted.map((cid) => byId.get(cid)).find((c) => c.height_cm > x.max_height_cm);
    if (tooHigh) throw new LiveInputError(`${x.name} is for classes up to ${x.max_height_cm}cm, so ${tooHigh.name} is not possible`);
  }
  total += lines.reduce((sum, x) => sum + x.price_cents, 0);
  return { total, extras: lines.map((x) => ({ id: x.id, name: x.name, price_cents: x.price_cents })) };
}

const money = (v, label, max) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new LiveInputError(`${label} must be an amount in cents from 0 to ${max}`);
  return n;
};
const optionalText = (v, label, max) => {
  const t = String(v ?? '').trim();
  if (t.length > max) throw new LiveInputError(`${label} is too long (max ${max} characters)`);
  return t || null;
};
const optionalTime = (v, label) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new LiveInputError(`${label} is not a valid date and time`);
  return d.toISOString();
};

// Show entry settings (window, info, contact, change fee) from the console.
function cleanSettings(body) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {
    opens_at: optionalTime(b.opens_at, 'Entries open'),
    closes_at: optionalTime(b.closes_at, 'Entries close'),
    info: optionalText(b.info, 'Show information', 2000),
    contact_email: optionalText(b.contact_email, 'Contact email', 200)?.toLowerCase() ?? null,
    change_fee_cents: money(b.change_fee_cents, 'Change fee', 100000),
  };
  if (out.contact_email && !EMAIL_RE.test(out.contact_email)) throw new LiveInputError('Enter a valid contact email, or leave it empty');
  if (out.opens_at && out.closes_at && out.closes_at <= out.opens_at) throw new LiveInputError('Entries must close after they open');
  return out;
}

// One extra (stabling, casual start, ...) from the console.
function cleanExtra(body) {
  const b = body && typeof body === 'object' ? body : {};
  const name = optionalText(b.name, 'Extra name', 80);
  if (!name) throw new LiveInputError('Give the extra a name');
  const price = money(b.price_cents, 'Price', 1000000);
  if (price === null) throw new LiveInputError('Give the extra a price (0 for free)');
  let maxHeight = null;
  if (b.max_height_cm !== null && b.max_height_cm !== undefined && String(b.max_height_cm).trim() !== '') {
    maxHeight = Number(b.max_height_cm);
    if (!Number.isInteger(maxHeight) || maxHeight < 50 || maxHeight > 200) throw new LiveInputError('Height limit must be 50 to 200 cm');
  }
  return { name, note: optionalText(b.note, 'Extra note', 200), price_cents: price, required: b.required === true, max_height_cm: maxHeight };
}

const newRef = () => `EN-${Array.from(crypto.randomBytes(REF_LEN), (x) => REF_CHARS[x % REF_CHARS.length]).join('')}`;
const newToken = () => crypto.randomBytes(24).toString('base64url');

// Constant-time token check for the order page link.
function tokenMatches(given, stored) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(stored || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

module.exports = {
  cleanEntry, priceEntry, windowState, placesLeft, cleanSettings, cleanExtra, newRef, newToken, tokenMatches, MAX_CLASSES, HOLD_MINUTES,
};
