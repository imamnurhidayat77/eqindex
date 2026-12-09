// EQ365 marketplace (Charles 2026-12-09): names, paths, prices and the cart.
// Pure, so it is unit tested (lib/__tests__/eq365.test.mjs). API: api/src/routes/eq365.js.

export const MARKETS = [
  { key: 'market', name: 'EQMarket', path: '/eq365/market', icon: 'tag',
    line: 'New and second-hand gear, and deals from the sponsors who back the sport.' },
  { key: 'supplements', name: 'EQSupplements', path: '/eq365/supplements', icon: 'sparkle',
    line: 'Feeds and supplements from NZ brands, with an expert to ask before you buy.' },
  { key: 'x', name: 'EQX', path: '/eq365/x', icon: 'horse',
    line: 'Horses for sale and lease, syndicate shares and embryos.' },
];
export const marketOf = (key) => MARKETS.find((m) => m.key === key) || null;

export const LISTING_TYPES = { sale: 'For sale', lease: 'For lease', syndicate: 'Syndicate share', embryo: 'Embryo' };
export const HORSE_DETAILS = [['age', 'Age'], ['height', 'Height'], ['sex', 'Sex'], ['breed', 'Breed'], ['level', 'Level'], ['sire', 'Sire'], ['dam', 'Dam']];
export const SPONSOR_DEALS = 'sponsor-deals';
export const isSponsorDeal = (p) => p?.category?.slug === SPONSOR_DEALS;

// One scan line for a horse card: "8yo · 16.2hh · 1.30m · Waikato".
export function horseFacts(p) {
  const d = p?.details || {};
  const age = String(d.age || '').trim();
  return [age && (/^\d+$/.test(age) ? `${age}yo` : age), d.height, d.level, p?.region]
    .map((v) => String(v || '').trim()).filter(Boolean).join(' · ');
}

// The catalogue item the shop home leads with: a featured live listing with a
// photo, a horse first (EQX is what only EQ365 has).
export function heroPick(items) {
  const ok = (items || []).filter((p) => p.status === 'live' && p.images?.length);
  return ok.find((p) => p.market === 'x') || ok[0] || null;
}

// Gear and supplements a rider packs for a show, one item per category.
export const SHOW_KIT = [['market', 'boots-protection'], ['market', 'rugs'], ['supplements', 'performance'], ['supplements', 'calming']];

const NZ_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' });
// Whole days from today to a show's start, both counted as New Zealand dates.
export function daysUntil(dateStart, now = new Date()) {
  const day = (d) => Date.parse(`${NZ_DAY.format(d)}T00:00:00Z`);
  const start = new Date(dateStart);
  if (Number.isNaN(start.getTime())) return null;
  return Math.round((day(start) - day(now)) / 86400000);
}
export const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

// Embed for a stored horse video (the API only keeps canonical YouTube or
// Vimeo URLs): YouTube without cookies, Vimeo with do-not-track.
export function videoEmbed(url) {
  const yt = /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(url || '');
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const vm = /^https:\/\/vimeo\.com\/(\d{6,12})$/.exec(url || '');
  return vm ? `https://player.vimeo.com/video/${vm[1]}?dnt=1` : null;
}

// Up to n live items not shown higher up the page; marks them as shown, so a
// product appears once per page (hero, Featured, show kit, sponsor deals).
export function takeUnseen(items, seen, n) {
  const out = [];
  for (const p of items || []) {
    if (out.length >= n) break;
    if (!p || p.status !== 'live' || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

export const SORTS = [['new', 'Newest'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low']];

const NZD = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD', minimumFractionDigits: 2 });
// "$1,250" for whole dollars, "$12.50" otherwise.
export function money(cents) {
  if (cents === null || cents === undefined) return '';
  const s = NZD.format(Number(cents) / 100).replace('NZ$', '$');
  return s.endsWith('.00') ? s.slice(0, -3) : s;
}

// What the price line says for a product card or page.
export function priceLabel(p) {
  if (p.price_cents === null || p.price_cents === undefined) return p.market === 'x' ? 'Price on enquiry' : 'Ask for price';
  const base = money(p.price_cents);
  if (p.listing_type === 'lease') return `${base} lease`;
  return base;
}

// ---- Cart: [{ id, qty }] in localStorage, prices always re-read from the API ----
export const CART_KEY = 'eq365_cart';
export const MAX_QTY = 20;
export const MAX_LINES = 20;

export function addToCart(cart, id, qty = 1) {
  const list = Array.isArray(cart) ? cart : [];
  const hit = list.find((l) => l.id === id);
  if (hit) return list.map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_QTY, l.qty + qty) } : l));
  if (list.length >= MAX_LINES) return list;
  return [...list, { id, qty: Math.min(MAX_QTY, Math.max(1, qty)) }];
}

export function setQty(cart, id, qty) {
  const n = Math.floor(Number(qty));
  if (!Number.isFinite(n) || n < 1) return cart.filter((l) => l.id !== id);
  return cart.map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_QTY, n) } : l));
}

export const cartCount = (cart) => (Array.isArray(cart) ? cart.reduce((s, l) => s + l.qty, 0) : 0);

// Joins the cart with fresh product rows. Items no longer for sale drop out
// and qty is capped at stock, so the buyer sees the real total before paying.
export function cartView(cart, products) {
  const byId = new Map((products || []).map((p) => [p.id, p]));
  const lines = [];
  const gone = [];
  for (const l of cart || []) {
    const p = byId.get(l.id);
    if (!p || p.status !== 'live' || p.sale_mode !== 'buy' || !p.in_stock) { gone.push(p?.title || 'An item'); continue; }
    const qty = p.stock === null || p.stock === undefined ? l.qty : Math.min(l.qty, p.stock);
    lines.push({ product: p, qty, total: p.price_cents * qty });
  }
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const shipping = lines.length ? Math.max(0, ...lines.map((l) => Number(l.product.shipping_cents) || 0)) : 0;
  return { lines, gone, subtotal, shipping, total: subtotal + shipping };
}

export function parseCart(raw) {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v.filter((l) => l && typeof l.id === 'string' && Number.isInteger(l.qty) && l.qty > 0).slice(0, MAX_LINES) : [];
  } catch { return []; }
}

// Dollars typed in the admin form ("1,250.50") to cents; '' stays null.
export function toCents(v) {
  const t = String(v ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
export const toDollars = (cents) => (cents === null || cents === undefined ? '' : (Number(cents) / 100).toFixed(2).replace(/\.00$/, ''));
