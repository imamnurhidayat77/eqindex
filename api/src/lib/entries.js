// Online entries for live classes (migration 138, demo of the full journey):
// input checks and the order reference. Routes in routes/entries.js.
const crypto = require('crypto');
const { EMAIL_RE, APP_URL, WEB_ORIGINS, EVENTS_URL } = require('../config');
const { UUID_RE, LiveInputError, pairKey } = require('./liveScoring');
const { cleanClassName } = require('./className');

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

// Optional link to an EQIndex horse or rider record. No id = a typed name.
function optionalRecordId(v, label) {
  if (v === null || v === undefined || v === '') return null;
  if (!UUID_RE.test(String(v))) throw new LiveInputError(`Unknown ${label}, pick it again or type the name`);
  return String(v);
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
  // HC (hors concours, non-competing) for some of the picked classes.
  const hcIds = Array.isArray(b.hc_class_ids) ? [...new Set(b.hc_class_ids.map(String))] : [];
  if (!hcIds.every((id) => ids.includes(id))) throw new LiveInputError('HC can only be picked for a class you enter');
  const extraIds = Array.isArray(b.extra_ids) ? [...new Set(b.extra_ids.map(String))] : [];
  if (extraIds.length > MAX_EXTRAS || !extraIds.every((id) => UUID_RE.test(id))) throw new LiveInputError('Unknown extra');
  return {
    event_id: b.event_id, class_ids: ids, hc_class_ids: hcIds, extra_ids: extraIds, email, phone: phone || null,
    rider_name: name(b.rider_name, 'Rider name'), horse_name: name(b.horse_name, 'Horse name'),
    rider_id: optionalRecordId(b.rider_id, 'rider'), horse_id: optionalRecordId(b.horse_id, 'horse'),
    pay: b.pay === 'bank' ? 'bank' : 'card',
  };
}

// Most rider/horse entries one cart (one payment) can hold.
const MAX_CART = 10;

// POST /entries body -> one clean entry per rider/horse. `entries` is the cart
// (each: rider_name, horse_name, class_ids, hc_class_ids, extra_ids); the show,
// email, phone and way to pay are shared. A body without `entries` is a cart of one.
function cleanCart(body) {
  const b = body && typeof body === 'object' ? body : {};
  const list = Array.isArray(b.entries) ? b.entries : [b];
  if (!list.length || list.length > MAX_CART) throw new LiveInputError(`Enter between 1 and ${MAX_CART} riders per order`);
  const { event_id, email, phone, pay } = b;
  const entries = list.map((e) => cleanEntry({ ...(e && typeof e === 'object' ? e : {}), event_id, email, phone, pay }));
  assertNoRepeats(entries);
  return entries;
}

// The same rider and horse twice in one class of one order is a mistake.
function assertNoRepeats(entries) {
  const seen = new Set();
  for (const v of entries) {
    for (const id of v.class_ids) {
      const key = `${id}|${pairKey(v.rider_name, v.horse_name)}`;
      if (seen.has(key)) throw new LiveInputError(`${v.rider_name} on ${v.horse_name} is in this order twice`);
      seen.add(key);
    }
  }
}

// Picked horses and riders: each id must be a record EQIndex has and shows
// (not anonymous); the record's own name replaces what the client sent.
// records: { horses: [{ id, name, visibility }], riders: [...] } loaded by id.
// Works on any object with horse_id/horse_name and rider_id/rider_name.
function linkRecords(items, records) {
  const byId = (rows) => new Map((rows || []).map((r) => [String(r.id), r]));
  const sets = { horse: byId(records?.horses), rider: byId(records?.riders) };
  return items.map((v) => {
    const out = { ...v };
    for (const kind of ['horse', 'rider']) {
      const id = v[`${kind}_id`];
      if (!id) continue;
      const rec = sets[kind].get(String(id));
      if (!rec || rec.visibility === 'anonymous') throw new LiveInputError(`That ${kind} is not on EQIndex any more. Pick it again or type the name.`);
      out[`${kind}_name`] = rec.name;
    }
    return out;
  });
}

// A saved name already there (same name, other row) when a record is picked
// for a saved rider/horse: the two rows are the same horse when the one there
// has no link yet or the same link, so they merge into it. Another link: a clash.
const sameSavedEntrant = (existingLinkId, pickedId) =>
  !!pickedId && (!existingLinkId || String(existingLinkId) === String(pickedId));

// GET /me/horses: one row per linked horse (from entries, saved horses and
// horses the user owns) and the names entered or saved with no link yet.
// entries: [{ horse_id, horse_name, entered_at }], saved: [{ id, horse_id, name }],
// horses: [{ id, name, slug, owner_id, claim_status, listed }] (the linked records),
// plus the Garage fields (migration 168): relation, is_primary,
// can_manage_listing, transfer, conflict, people (primary owner only).
function groupMyHorses(userId, { entries = [], saved = [], horses = [] }) {
  const linked = new Map(horses.map((h) => [String(h.id), {
    id: h.id, name: h.name, slug: h.slug, last_entered: null, saved_id: null,
    verified_owner: !!userId && h.owner_id === userId, claim_status: h.claim_status || null, listed: !!h.listed,
    relation: h.relation || null, is_primary: !!h.is_primary, can_manage_listing: !!h.can_manage_listing,
    transfer: h.transfer || null, conflict: !!h.conflict, people: h.people || null,
  }]));
  const later = (a, b) => (!a || (b && String(b) > String(a)) ? b : a);
  const loose = new Map(); // name key -> { name, saved_id, last_entered }
  const looseRow = (n) => {
    const key = String(n).trim().toLowerCase();
    if (!loose.has(key)) loose.set(key, { name: String(n).trim(), saved_id: null, last_entered: null });
    return loose.get(key);
  };
  for (const e of entries) {
    const day = e.entered_at ? new Date(e.entered_at).toISOString() : null;
    const h = e.horse_id && linked.get(String(e.horse_id));
    if (h) h.last_entered = later(h.last_entered, day);
    else if (!e.horse_id && e.horse_name) { const r = looseRow(e.horse_name); r.last_entered = later(r.last_entered, day); }
  }
  for (const s of saved) {
    const h = s.horse_id && linked.get(String(s.horse_id));
    if (h) h.saved_id = h.saved_id || s.id;
    else if (!s.horse_id && s.name) looseRow(s.name).saved_id = s.id;
  }
  // A typed name that is also the name of a linked horse is that horse.
  const linkedNames = new Set([...linked.values()].map((h) => String(h.name).trim().toLowerCase()));
  const byRecent = (a, b) => String(b.last_entered || '').localeCompare(String(a.last_entered || '')) || a.name.localeCompare(b.name);
  return {
    linked: [...linked.values()].sort(byRecent),
    unlinked: [...loose.entries()].filter(([k]) => !linkedNames.has(k)).map(([, v]) => v).sort(byRecent),
  };
}

// Card fee the rider adds on top of the entry (percent + fixed cents, rounded up).
const cardFeeCents = (total, settings) => (total > 0
  ? Math.ceil(total * Number(settings?.card_fee_pct || 0) / 100) + Number(settings?.card_fee_fixed_cents || 0) : 0);

// Minutes an unpaid order keeps its places: bank orders wait days for the transfer.
const holdMinutes = (method, settings) => (method === 'bank' ? Number(settings?.bank_hold_days || 3) * 1440 : HOLD_MINUTES);

// The show's entry window at `now` (ms): 'soon' before it opens, 'late'
// after it closes when late entries are allowed (with the late fee), 'closed'
// after it closes otherwise, else 'open'. A show cannot be published without
// both dates; no settings row (shows from before the console) = open.
function windowState(settings, now = Date.now()) {
  const at = (v) => (v ? new Date(v).getTime() : null);
  const opens = at(settings?.opens_at), closes = at(settings?.closes_at);
  if (opens !== null && now < opens) return 'soon';
  if (closes !== null && now >= closes) return settings?.late_entries ? 'late' : 'closed';
  return 'open';
}

// Credit due when a paid class is scratched: the class fee (late fee
// included) times the refund % for before or after entries close. The office
// fee is never refunded. Returns whole cents.
function refundDue(feeCents, settings, at = Date.now()) {
  const closes = settings?.closes_at ? new Date(settings.closes_at).getTime() : null;
  const before = closes === null || at < closes;
  const pct = before ? (settings?.refund_before_pct ?? 100) : (settings?.refund_after_pct ?? 0);
  return Math.round(((feeCents || 0) * pct) / 100);
}

// Places a capped class still has: cap minus starters and entries being paid. null = no cap.
const placesLeft = (max, taken) => (max == null ? null : Math.max(0, max - taken));

// Refuses classes that are not open for entry in this show, full classes,
// HC where the class does not offer it, and unknown extras. Required extras
// are always added, the office fee once per entry (one horse).
// Returns { total, classes: [{ id, fee_cents, hc, late }], extras, office_fee_cents }.
// late: the window is past closing and late entries are on: each class adds the late fee.
// office: an entry taken by the show office (late or on the day) may go into
// any class that is not signed off, over the place limit, fee 0 if none set, no late fee.
function priceEntry(eventId, wanted, classes, { extras = [], chosen = [], office = false, hc = [], late = false, settings = null } = {}) {
  const byId = new Map(classes.map((c) => [c.id, c]));
  const lateFee = !office && late ? (settings?.late_fee_cents || 0) : 0;
  const lines = [];
  for (const id of wanted) {
    const c = byId.get(id);
    if (!c || c.event_id !== eventId) throw new LiveInputError('One of the classes is not part of this show');
    const isHc = hc.includes(id);
    if (isHc && !c.hc_allowed) throw new LiveInputError(`${c.name} does not take HC (non-competing) entries`);
    const fee = isHc && c.hc_fee_cents != null ? c.hc_fee_cents : c.entry_fee_cents;
    if (office) {
      if (c.status === 'official') throw new LiveInputError(`${c.name} is signed off`);
      lines.push({ id, fee_cents: fee || 0, hc: isHc, late: false });
      continue;
    }
    if (!c.entries_open || c.entry_fee_cents === null || c.status !== 'scheduled') {
      throw new LiveInputError(`Entries for ${c.name} are closed`);
    }
    if (c.places_left === 0) throw new LiveInputError(`${c.name} is full`);
    lines.push({ id, fee_cents: fee + lateFee, hc: isHc, late: lateFee > 0 });
  }
  const offered = new Map(extras.filter((x) => x.event_id === eventId && x.active !== false).map((x) => [x.id, x]));
  for (const id of chosen) if (!offered.has(id)) throw new LiveInputError('One of the extras is not offered at this show');
  const bought = [...offered.values()].filter((x) => x.required || chosen.includes(x.id));
  const officeFee = settings?.office_fee_cents || 0;
  const total = lines.reduce((sum, l) => sum + l.fee_cents, 0) + bought.reduce((sum, x) => sum + x.price_cents, 0) + officeFee;
  return {
    total, classes: lines, office_fee_cents: officeFee,
    extras: bought.map((x) => ({ id: x.id, name: x.name, price_cents: x.price_cents })),
  };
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

const percent = (v, label, fallback) => {
  if (v === null || v === undefined || String(v).trim() === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100) throw new LiveInputError(`${label} must be a whole percent from 0 to 100`);
  return n;
};

const decimalPercent = (v, label) => {
  if (v === null || v === undefined || String(v).trim() === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10) throw new LiveInputError(`${label} must be a percent from 0 to 10`);
  return Math.round(n * 100) / 100;
};
const bankDays = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return 3;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 14) throw new LiveInputError('Hold places for 1 to 14 days');
  return n;
};

// Show entry settings (window, info, contact, fees, late entries, refund policy) from the console.
function cleanSettings(body) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {
    opens_at: optionalTime(b.opens_at, 'Entries open'),
    closes_at: optionalTime(b.closes_at, 'Entries close'),
    info: optionalText(b.info, 'Show information', 2000),
    contact_email: optionalText(b.contact_email, 'Contact email', 200)?.toLowerCase() ?? null,
    change_fee_cents: money(b.change_fee_cents, 'Change fee', 100000),
    office_fee_cents: money(b.office_fee_cents, 'Office fee', 100000),
    late_entries: b.late_entries === true,
    late_fee_cents: money(b.late_fee_cents, 'Late entry fee', 100000),
    refund_before_pct: percent(b.refund_before_pct, 'Refund before entries close', 100),
    refund_after_pct: percent(b.refund_after_pct, 'Refund after entries close', 0),
    refund_note: optionalText(b.refund_note, 'Refund note', 500),
    gst_number: require('./showOffice').cleanGstNumber(b.gst_number),
    pay_card: b.pay_card !== false,
    pay_bank: b.pay_bank === true,
    card_fee_pct: decimalPercent(b.card_fee_pct, 'Card fee'),
    card_fee_fixed_cents: money(b.card_fee_fixed_cents, 'Fixed card fee', 1000) ?? 0,
    bank_account_name: optionalText(b.bank_account_name, 'Account name', 120),
    bank_account_number: optionalText(b.bank_account_number, 'Account number', 60),
    bank_note: optionalText(b.bank_note, 'Bank transfer note', 300),
    bank_hold_days: bankDays(b.bank_hold_days),
  };
  if (!out.pay_card && !out.pay_bank) throw new LiveInputError('Turn on at least one way to pay');
  if (out.pay_bank && (!out.bank_account_name || !out.bank_account_number)) throw new LiveInputError('Add the account name and number riders should pay into');
  if (out.contact_email && !EMAIL_RE.test(out.contact_email)) throw new LiveInputError('Enter a valid contact email, or leave it empty');
  if (out.opens_at && out.closes_at && out.closes_at <= out.opens_at) throw new LiveInputError('Entries must close after they open');
  return out;
}

// One extra (stabling, ground fee, ...) from the console. HC / casual starts are
// per class now (migration 142), so extras no longer carry a height limit.
function cleanExtra(body) {
  const b = body && typeof body === 'object' ? body : {};
  const name = optionalText(b.name, 'Extra name', 80);
  if (!name) throw new LiveInputError('Give the extra a name');
  const price = money(b.price_cents, 'Price', 1000000);
  if (price === null) throw new LiveInputError('Give the extra a price (0 for free)');
  return { name, note: optionalText(b.note, 'Extra note', 200), price_cents: price, required: b.required === true };
}

const newRef = () => `EN-${Array.from(crypto.randomBytes(REF_LEN), (x) => REF_CHARS[x % REF_CHARS.length]).join('')}`;
const newToken = () => crypto.randomBytes(24).toString('base64url');

// Constant-time token check for the order page link.
function tokenMatches(given, stored) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(stored || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

// Money that can still go back to the rider: what scratches made due, never
// more than was paid, less what was already refunded.
function refundable(o) {
  if (o.status !== 'paid') return 0;
  const refunded = Number(o.refunded_cents) || 0;
  const due = (o.classes || []).reduce((s, c) => s + (Number(c.refund_due_cents) || 0), 0) - refunded;
  return Math.max(0, Math.min(due, (Number(o.total_cents) || 0) - refunded));
}

// Refund request from the office. Default amount = what is due.
function cleanRefund(body, o) {
  const paidLeft = (Number(o.total_cents) || 0) - (Number(o.refunded_cents) || 0);
  const raw = body?.amount_cents ?? refundable(o);
  const amount = Number(raw);
  if (!Number.isInteger(amount) || amount <= 0) throw new LiveInputError('Enter the amount to refund');
  if (amount > paidLeft) throw new LiveInputError('That is more than is left of what the rider paid');
  const note = String(body?.note || '').trim().slice(0, 300) || null;
  return { amount, note };
}

// Schedule line of a class, like Equipe's: the rules article in its own
// column. Organisers who left the article blank usually typed it into the
// name ("1.20m, Art. 238.2.1"): read it from there and show the name without it.
const ART_PREFIX = /^\(?\s*Art(?:icle)?s?\.?\s*/i;
function scheduleParts(c) {
  if (c.article) return { article: c.article, short_name: c.name };
  const { rules } = cleanClassName(c.name);
  if (!rules) return { article: null, short_name: c.name };
  const shortName = c.name.replace(rules, '').replace(/\(\s*\)/g, '').replace(/[\s,.;:–-]+$/, '').trim();
  return { article: rules.replace(ART_PREFIX, '').replace(/\)$/, '').trim(), short_name: shortName || c.name };
}

const cleanHorseName = (v) => name(v, 'Horse name');
const cleanRiderName = (v) => name(v, 'Rider name');

// Where the entry pages live: the EQEvents site when EVENTS_URL is set. Else
// APP_URL is the Boss Media site, which has no /enter, so links go to the
// origin the rider is on (if allowed), else the other web origin.
function pickEntryBase(raw, { eventsUrl = '', webOrigins = [], appUrl = '' } = {}) {
  if (eventsUrl) return eventsUrl;
  let origin = '';
  try { origin = raw && new URL(raw).origin; } catch { origin = ''; }
  if (origin && webOrigins.includes(origin)) return origin;
  return webOrigins.find((o) => o !== appUrl) || appUrl;
}

function entryBase(req) {
  const raw = (req && (req.headers.origin || req.headers.referer)) || '';
  return pickEntryBase(raw, { eventsUrl: EVENTS_URL, webOrigins: WEB_ORIGINS, appUrl: APP_URL });
}

// EQMedia pre-book is open for a show when an admin set it to Show, or left
// it on Auto (NULL) and the show takes online entries (a class with an entry
// fee). Hide (FALSE) always wins. Imam 2026-12-10: no manual switch per show.
const prebookOpenSql = (ev = 'e') => `(${ev}.prebook_open IS TRUE OR (${ev}.prebook_open IS NULL AND EXISTS (
  SELECT 1 FROM live_classes pb WHERE pb.event_id = ${ev}.id AND pb.entry_fee_cents IS NOT NULL)))`;

module.exports = {
  prebookOpenSql, optionalRecordId, linkRecords, assertNoRepeats, groupMyHorses, sameSavedEntrant,
  entryBase, pickEntryBase,
  cleanEntry, cleanCart, priceEntry, windowState, refundDue, refundable, cleanRefund, cleanHorseName, cleanRiderName, placesLeft, cleanSettings, cleanExtra, newRef, newToken, tokenMatches, MAX_CLASSES, HOLD_MINUTES, cardFeeCents, holdMinutes, scheduleParts,
};
