// Online entries for live classes (migration 138, demo of the full journey):
// input checks and the order reference. Routes in routes/entries.js.
const crypto = require('crypto');
const { EMAIL_RE } = require('../config');
const { UUID_RE, LiveInputError } = require('./liveScoring');

const MAX_CLASSES = 20;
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
function cleanEntry(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!UUID_RE.test(String(b.event_id || ''))) throw new LiveInputError('Unknown show');
  const ids = Array.isArray(b.class_ids) ? [...new Set(b.class_ids.map(String))] : [];
  if (!ids.length) throw new LiveInputError('Pick at least one class');
  if (ids.length > MAX_CLASSES) throw new LiveInputError(`At most ${MAX_CLASSES} classes per entry`);
  if (!ids.every((id) => UUID_RE.test(id))) throw new LiveInputError('Unknown class');
  const email = String(b.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) throw new LiveInputError('Enter a valid email address');
  const phone = String(b.phone || '').trim();
  if (phone && !/^[+\d][\d\s()-]{5,39}$/.test(phone)) throw new LiveInputError('Enter a valid phone number, or leave it empty');
  return {
    event_id: b.event_id, class_ids: ids, email, phone: phone || null,
    rider_name: name(b.rider_name, 'Rider name'), horse_name: name(b.horse_name, 'Horse name'),
  };
}

// Refuses classes that are not open for entry in this show; returns the total.
function priceEntry(eventId, wanted, classes) {
  const byId = new Map(classes.map((c) => [c.id, c]));
  let total = 0;
  for (const id of wanted) {
    const c = byId.get(id);
    if (!c || c.event_id !== eventId) throw new LiveInputError('One of the classes is not part of this show');
    if (!c.entries_open || c.entry_fee_cents === null || c.status !== 'scheduled') {
      throw new LiveInputError(`Entries for ${c.name} are closed`);
    }
    total += c.entry_fee_cents;
  }
  return total;
}

const newRef = () => `EN-${Array.from(crypto.randomBytes(REF_LEN), (x) => REF_CHARS[x % REF_CHARS.length]).join('')}`;
const newToken = () => crypto.randomBytes(24).toString('base64url');

// Constant-time token check for the order page link.
function tokenMatches(given, stored) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(stored || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

module.exports = { cleanEntry, priceEntry, newRef, newToken, tokenMatches, MAX_CLASSES };
