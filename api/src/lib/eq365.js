// EQ365 (second-hand tack) and EQX (horses for sale, lease, syndication):
// validation, no DB, so every rule here is unit tested (eq365.test.mjs).
// Routes: routes/eq365.js. Charles 2026-12-10: the platform is a service, not
// a shop, so listings are enquiry only (buyer messages the seller) and members
// post their own (migration 157). Card checkout code stays for old orders.
const crypto = require('node:crypto');
const { EMAIL_RE } = require('./auth');

// 'supplements' rows may still exist (archived by 157), nothing new is saved there.
const MARKETS = ['market', 'x'];
const STATUSES = ['draft', 'live', 'sold', 'archived'];
const LISTING_TYPES = ['sale', 'lease', 'syndicate', 'embryo'];
const ORDER_STATUSES = ['pending', 'paid', 'shipped', 'cancelled'];
const ENQUIRY_STATUSES = ['new', 'replied', 'closed'];
// product: about one listing. expert (Ask an expert) and seller (Sell with
// EQ365) are old kinds from before 2026-12-10, kept so admin can filter them.
const ENQUIRY_KINDS = ['product', 'expert', 'seller'];
const MAX_IMAGES = 8;
const MAX_LINES = 20;
const MAX_QTY = 20;
const MAX_PRICE_CENTS = 10_000_000; // NZ$100,000 per item
// EQX listing facts a buyer scans for, stored in products.details.
const HORSE_DETAILS = ['age', 'height', 'sex', 'breed', 'level', 'sire', 'dam'];

class Eq365InputError extends Error {}
const fail = (msg) => { throw new Eq365InputError(msg); };

const text = (v, max) => {
  const t = String(v ?? '').trim();
  return t ? t.slice(0, max) : null;
};
const required = (v, max, label) => text(v, max) || fail(`${label} is required`);

const slugify = (s, max = 90) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');

// Whole cents from a cents number, or null when blank.
function cents(v, label, max = MAX_PRICE_CENTS) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) fail(`${label} must be a whole number of cents between 0 and ${max}`);
  return n;
}

function wholeOrNull(v, label, max) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) fail(`${label} must be a whole number from 0 to ${max}`);
  return n;
}

// A horse video: YouTube or Vimeo only, stored as a canonical watch URL so the
// site builds its own privacy-friendly embed (never an arbitrary iframe).
const YT_ID = /^[\w-]{11}$/;
function cleanVideoUrl(v) {
  const raw = text(v, 300);
  if (!raw) return null;
  let u;
  try { u = new URL(raw); } catch { fail('Video must be a YouTube or Vimeo link'); }
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail('Video must be a YouTube or Vimeo link');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com') id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/) || [])[1];
  if (id) {
    if (!YT_ID.test(id)) fail('That YouTube link has no video in it');
    return `https://www.youtube.com/watch?v=${id}`;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vid = (u.pathname.match(/(\d{6,12})/) || [])[1];
    if (!vid) fail('That Vimeo link has no video in it');
    return `https://vimeo.com/${vid}`;
  }
  fail('Video must be a YouTube or Vimeo link');
}

const oneOf = (v, list, label) => (list.includes(v) ? v : fail(`${label} must be one of ${list.join(', ')}`));

// A listing as the admin saved it. Nothing is sold by card any more: every
// listing is "contact the seller".
function cleanProduct(body) {
  const b = body && typeof body === 'object' ? body : {};
  const market = oneOf(b.market, MARKETS, 'Marketplace');
  const title = required(b.title, 120, 'Title');
  const price = cents(b.price_cents, 'Price');
  if (market === 'market' && price === null) fail('Add a price');
  const listingType = market === 'x' ? oneOf(b.listing_type || 'sale', LISTING_TYPES, 'Listing type') : null;
  const sellerEmail = text(b.seller_email, 200);
  if (sellerEmail && !EMAIL_RE.test(sellerEmail.toLowerCase())) fail('Seller email is not a valid email address');
  const details = {};
  if (market === 'x') {
    for (const k of HORSE_DETAILS) {
      const v = text(b.details?.[k], 80);
      if (v) details[k] = v;
    }
  }
  return {
    market,
    slug: slugify(b.slug || title) || fail('Title needs letters or numbers'),
    category_id: text(b.category_id, 40),
    title,
    summary: text(b.summary, 200),
    description: text(b.description, 8000),
    brand: text(b.brand, 80),
    condition: market === 'x' ? null : 'used',
    sale_mode: 'enquire',
    price_cents: price,
    shipping_cents: 0,
    stock: null,
    listing_type: listingType,
    video_url: market === 'x' ? cleanVideoUrl(b.video_url) : null,
    horse_id: market === 'x' ? text(b.horse_id, 40) : null,
    details,
    seller_name: text(b.seller_name, 100),
    seller_email: sellerEmail ? sellerEmail.toLowerCase() : null,
    region: text(b.region, 60),
    featured: b.featured === true,
    status: oneOf(b.status || 'draft', STATUSES, 'Status'),
  };
}

function cleanCategory(body) {
  const b = body && typeof body === 'object' ? body : {};
  const name = required(b.name, 60, 'Category name');
  return {
    market: oneOf(b.market, MARKETS, 'Marketplace'),
    name,
    slug: slugify(b.slug || name, 60) || fail('Category name needs letters or numbers'),
    sort: wholeOrNull(b.sort, 'Order', 1000) ?? 0,
    active: b.active !== false,
  };
}

// A home banner link: a path on this site ("/eq365/market") or an https URL
// (sponsor sites). Nothing else, so no javascript: or protocol-relative "//".
function cleanLink(v) {
  const raw = required(v, 300, 'Link');
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  let u;
  try { u = new URL(raw); } catch { fail('Link must start with / or https://'); }
  if (u.protocol !== 'https:' || !u.hostname) fail('Link must start with / or https://');
  return u.href;
}

function dateOrNull(v, label) {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) fail(`${label} is not a valid date`);
  return d.toISOString();
}

// A home banner as the admin saved it (migration 156).
function cleanBanner(body) {
  const b = body && typeof body === 'object' ? body : {};
  const startsAt = dateOrNull(b.starts_at, 'Start date');
  const endsAt = dateOrNull(b.ends_at, 'End date');
  if (startsAt && endsAt && endsAt <= startsAt) fail('End date must be after the start date');
  return {
    title: required(b.title, 80, 'Title'),
    body: text(b.body, 160),
    button_label: text(b.button_label, 24) || 'Learn more',
    link_url: cleanLink(b.link_url),
    sponsor_name: text(b.sponsor_name, 80),
    starts_at: startsAt,
    ends_at: endsAt,
    sort_order: wholeOrNull(b.sort_order, 'Order', 999) ?? 0,
    active: b.active === true,
  };
}

// Checkout form: who pays, where it goes, what is in the cart.
function cleanOrder(body) {
  const b = body && typeof body === 'object' ? body : {};
  const email = String(b.email || '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) fail('Add a valid email address');
  const a = b.address && typeof b.address === 'object' ? b.address : {};
  const address = {
    line1: required(a.line1, 120, 'Street address'),
    line2: text(a.line2, 120),
    city: required(a.city, 60, 'Town or city'),
    postcode: text(a.postcode, 10) || fail('Postcode is required'),
    country: 'NZ',
  };
  if (!/^\d{4}$/.test(address.postcode)) fail('Postcode must be 4 digits');
  const raw = Array.isArray(b.lines) ? b.lines : [];
  if (!raw.length) fail('Your cart is empty');
  if (raw.length > MAX_LINES) fail(`At most ${MAX_LINES} different items per order`);
  const qtyById = new Map();
  for (const l of raw) {
    const id = String(l?.product_id || '');
    const qty = Number(l?.qty);
    if (!/^[0-9a-f-]{36}$/i.test(id)) fail('Your cart has an item that no longer exists');
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) fail(`Quantity must be 1 to ${MAX_QTY}`);
    qtyById.set(id, Math.min(MAX_QTY, (qtyById.get(id) || 0) + qty));
  }
  return {
    buyer_name: required(b.name, 100, 'Name'),
    buyer_email: email,
    buyer_phone: text(b.phone, 40),
    address,
    lines: [...qtyById].map(([product_id, qty]) => ({ product_id, qty })),
  };
}

// Prices come from the database rows, never from the browser. Delivery is
// the highest delivery fee in the cart (one parcel). Returns the snapshot
// stored on the order, or throws with a message the buyer can act on.
function priceOrder(lines, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const out = lines.map(({ product_id, qty }) => {
    const p = byId.get(product_id);
    if (!p || p.status !== 'live' || p.sale_mode !== 'buy') fail('An item in your cart is no longer for sale');
    if (p.stock !== null && p.stock !== undefined && qty > p.stock) {
      fail(p.stock === 0 ? `${p.title} is sold out` : `Only ${p.stock} of ${p.title} left`);
    }
    return { product_id, title: p.title, unit_cents: p.price_cents, qty };
  });
  const subtotal = out.reduce((s, l) => s + l.unit_cents * l.qty, 0);
  const shipping = Math.max(0, ...lines.map((l) => Number(byId.get(l.product_id).shipping_cents) || 0));
  return { lines: out, subtotal_cents: subtotal, shipping_cents: shipping, total_cents: subtotal + shipping };
}

function cleanEnquiry(body) {
  const b = body && typeof body === 'object' ? body : {};
  const email = String(b.email || '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) fail('Add a valid email address');
  return { name: required(b.name, 100, 'Name'), email, phone: text(b.phone, 40), message: required(b.message, 2000, 'Message') };
}

// A buyer's review of one item from their order. Only paid or shipped orders,
// only items on that order; it stays hidden until an admin approves it.
const REVIEWABLE = ['paid', 'shipped'];
const REVIEW_STATUSES = ['pending', 'approved', 'rejected'];
function cleanReview(body, order) {
  const b = body && typeof body === 'object' ? body : {};
  if (!REVIEWABLE.includes(order.status)) fail('You can review items once the order is paid');
  const productId = String(b.product_id || '');
  if (!(order.lines || []).some((l) => l.product_id === productId)) fail('That item is not on this order');
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail('Pick a rating from 1 to 5 stars');
  return { product_id: productId, rating, body: required(b.body, 1000, 'Review'), author: firstName(order.buyer_name) };
}
// Reviews show the buyer's first name only.
const firstName = (name) => String(name || '').trim().split(/\s+/)[0].slice(0, 60) || 'A buyer';

// ---- Member listings (migration 157) ----
// EQX: a member marks an EQIndex horse for sale, lease or syndication.
const EQX_TYPES = ['sale', 'lease', 'syndicate'];
// What a member may do to their own listing besides editing it.
const MEMBER_CLOSE = ['archived', 'sold'];
const MIN_TACK_PRICE_CENTS = 100; // NZ$1

function cleanHorseListing(body) {
  const b = body && typeof body === 'object' ? body : {};
  return {
    listing_type: oneOf(b.listing_type, EQX_TYPES, 'Status'),
    // Optional: many horses are "price on enquiry".
    price_cents: cents(b.price_cents, 'Price'),
    description: text(b.description, 2000),
    region: text(b.region, 60),
    seller_name: required(b.seller_name, 100, 'Your name'),
  };
}

function cleanTackListing(body) {
  const b = body && typeof body === 'object' ? body : {};
  const price = cents(b.price_cents, 'Price');
  if (price === null || price < MIN_TACK_PRICE_CENTS) fail('Add a price of at least NZ$1');
  return {
    title: required(b.title, 120, 'Title'),
    category_id: text(b.category_id, 40),
    brand: text(b.brand, 80),
    description: required(b.description, 4000, 'Description'),
    price_cents: price,
    region: required(b.region, 60, 'Region'),
    seller_name: required(b.seller_name, 100, 'Your name'),
    video_url: cleanVideoUrl(b.video_url),
  };
}

// ---- EQX's own "List your horse" flow (Imam 2026-12-11) ----
// A listing is tied to an EQIndex horse, or describes a horse that is not on
// EQIndex yet ("manual", kept in products.details, never a horses row).
const MANUAL_SEXES = ['Mare', 'Gelding', 'Stallion'];
const MIN_BIRTH_YEAR = 1990;
const MAX_SHARES = 100;
const ESNZ_RE = /^[A-Za-z0-9 ./-]+$/;

function cleanManualHorse(body, nowYear = new Date().getFullYear()) {
  const b = body && typeof body === 'object' ? body : {};
  const yob = wholeOrNull(b.year_of_birth, 'Year of birth', nowYear);
  if (yob !== null && yob < MIN_BIRTH_YEAR) fail(`Year of birth must be ${MIN_BIRTH_YEAR} or later`);
  const sex = text(b.sex, 20);
  if (sex && !MANUAL_SEXES.includes(sex)) fail(`Sex must be one of ${MANUAL_SEXES.join(', ')}`);
  const esnz = text(b.esnz_number, 40);
  if (esnz && !ESNZ_RE.test(esnz)) fail('ESNZ number can only use letters, numbers, spaces, dots, slashes and dashes');
  const out = {
    name: required(b.name, 120, 'Horse name'),
    sex, year_of_birth: yob, breed: text(b.breed, 60), colour: text(b.colour, 40), height: text(b.height, 20),
    sire: text(b.sire, 80), dam: text(b.dam, 80), discipline: text(b.discipline, 60), level: text(b.level, 60), esnz_number: esnz,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null));
}

// The listing half of the form: type, price (or price on enquiry), shares on
// offer for a syndication, where the horse is, text and an optional video.
function cleanEqxListing(body) {
  const b = body && typeof body === 'object' ? body : {};
  const listingType = oneOf(b.listing_type, EQX_TYPES, 'Listing type');
  const shares = listingType === 'syndicate' ? wholeOrNull(b.shares, 'Shares on offer', MAX_SHARES) : null;
  if (shares === 0) fail('Shares on offer must be at least 1');
  return {
    listing_type: listingType,
    price_cents: b.price_on_request === true ? null : cents(b.price_cents, 'Price'),
    shares,
    region: required(b.region, 60, 'Region'),
    description: required(b.description, 4000, 'Description'),
    video_url: cleanVideoUrl(b.video_url),
    seller_name: required(b.seller_name, 100, 'Your name'),
  };
}

// Where a new EQX listing starts: live for an admin or the horse's verified
// owner, waiting for review for everyone else and for every manual horse.
const eqxStartStatus = ({ isAdmin, isHorseOwner, manual }) => (isAdmin || (isHorseOwner && !manual) ? 'live' : 'draft');

// Price filter on the EQX page, in whole dollars (max null = no top).
const EQX_PRICE_BANDS = {
  'under-10k': [0, 10_000], '10k-25k': [10_000, 25_000], '25k-50k': [25_000, 50_000], '50k-plus': [50_000, null],
};
const EQX_AGE_BANDS = { 'up-to-6': [0, 6], '7-10': [7, 10], '11-plus': [11, null] };
const EQX_SORTS = ['new', 'price-asc', 'price-desc'];

// A claim on a horse (migration 159): how the member is linked to it, an
// optional ESNZ registration number and a note for the admin.
const CLAIM_RELATIONS = ['owner', 'co_owner', 'agent'];
// Proof of ownership (Imam 2026-12-11): the ESNZ registration number, or
// "Not registered with ESNZ" with a short note. An admin checks every claim.
const UNREGISTERED_NOTE_MIN = 10;
function cleanHorseClaim(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!CLAIM_RELATIONS.includes(b.relation)) fail('Choose how you are linked to the horse');
  const unregistered = b.esnz_unregistered === true;
  const note = text(b.note, 500);
  const esnz = unregistered ? null : text(b.esnz_number, 40);
  if (esnz && !/^[A-Za-z0-9 ./-]+$/.test(esnz)) fail('ESNZ number can only use letters, numbers, spaces, dots, slashes and dashes');
  if (unregistered && (note || '').length < UNREGISTERED_NOTE_MIN) fail('Tell us in a sentence why the horse is not registered with ESNZ');
  if (!unregistered && !esnz) fail('Add the horse\'s ESNZ registration number, or tick "Not registered with ESNZ"');
  return { relation: b.relation, esnz_number: esnz, esnz_unregistered: unregistered, note };
}

// A new member listing goes live at once only for an admin, or for the
// horse's verified owner on EQX; everything else waits for an admin.
const memberStartStatus = ({ isAdmin, isHorseOwner }) => (isAdmin || isHorseOwner ? 'live' : 'draft');

// Slug for a member listing: readable start plus a random tail (no clashes).
const memberSlug = (title) => `${slugify(title, 70) || 'listing'}-${crypto.randomBytes(3).toString('hex')}`;

// Order references read aloud on the phone: no 0/O or 1/I.
const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRef = () => `EQ-${Array.from(crypto.randomBytes(6), (x) => REF_CHARS[x % REF_CHARS.length]).join('')}`;
const REF_RE = /^EQ-[A-Z2-9]{6}$/;
const newToken = () => crypto.randomBytes(24).toString('base64url');
function tokenMatches(given, stored) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(stored || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

// Admin order moves: paid -> shipped, pending or paid -> cancelled.
function nextOrderStatus(from, to) {
  const allowed = { pending: ['cancelled'], paid: ['shipped', 'cancelled'], shipped: [], cancelled: [] };
  return (allowed[from] || []).includes(to);
}

const nzd = (c) => `NZ$${(Number(c) / 100).toFixed(2)}`;

module.exports = {
  MARKETS, STATUSES, LISTING_TYPES, ORDER_STATUSES, ENQUIRY_STATUSES, ENQUIRY_KINDS, REVIEW_STATUSES, MAX_IMAGES, HORSE_DETAILS,
  Eq365InputError, cleanProduct, cleanCategory, cleanBanner, cleanLink, cleanOrder, priceOrder, cleanEnquiry, cleanReview, firstName,
  EQX_TYPES, MEMBER_CLOSE, MANUAL_SEXES, cleanManualHorse, cleanEqxListing, eqxStartStatus, EQX_PRICE_BANDS, EQX_AGE_BANDS, EQX_SORTS, CLAIM_RELATIONS, cleanHorseClaim, cleanHorseListing, cleanTackListing, memberStartStatus, memberSlug,
  slugify, cleanVideoUrl, newRef, REF_RE, newToken, tokenMatches, nextOrderStatus, nzd,
};
