// EQ365 second-hand tack: names, paths and prices.
// Pure, so it is unit tested (lib/__tests__/eq365.test.mjs). API: api/src/routes/eq365.js.

// Charles 2026-12-10: EQ365 is second-hand tack only, posted by riders and
// bought by messaging the seller (EQ365 is a service, it sells nothing).
// Horses moved to EQX on EQIndex (lib/eqx.mjs), sponsor deals to EQMarket on
// EQEvents, supplements were dropped.
export const MARKETS = [
  { key: 'market', name: 'Second-hand tack', path: '/eq365/market', icon: 'tag',
    line: 'Saddles, bridles, rugs, boots and rider wear from riders around New Zealand.' },
];
export const marketOf = (key) => MARKETS.find((m) => m.key === key) || null;

export const LISTING_TYPES = { sale: 'For sale', lease: 'For lease', syndicate: 'Syndicate share', embryo: 'Embryo' };
export const HORSE_DETAILS = [['age', 'Age'], ['height', 'Height'], ['sex', 'Sex'], ['breed', 'Breed'], ['level', 'Level'], ['sire', 'Sire'], ['dam', 'Dam']];

// One scan line for a horse card: "8yo · 16.2hh · 1.30m · Waikato".
export function horseFacts(p) {
  const d = p?.details || {};
  const age = String(d.age || '').trim();
  return [age && (/^\d+$/.test(age) ? `${age}yo` : age), d.height, d.level, p?.region]
    .map((v) => String(v || '').trim()).filter(Boolean).join(' · ');
}

// Tack a rider packs for a show, one item per category.
export const SHOW_KIT = [['market', 'boots-protection'], ['market', 'rugs'], ['market', 'saddles'], ['market', 'bridles-tack']];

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

// Dollars typed in the admin form ("1,250.50") to cents; '' stays null.
export function toCents(v) {
  const t = String(v ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
export const toDollars = (cents) => (cents === null || cents === undefined ? '' : (Number(cents) / 100).toFixed(2).replace(/\.00$/, ''));
