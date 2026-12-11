// EQX (Charles 2026-12-10): a horse owner marks an EQIndex horse for sale,
// for lease or for syndication; every marked horse is listed on /eqx and gets
// a small tag next to its name, like the talent ferns. API: /api/eqx/* in
// api/src/routes/eq365.js (listings are eq365_products rows, market 'x').
import { money } from './eq365.mjs';

// Colours picked for the dark site (all >= 4.5:1 on #0b0b0b).
export const EQX_STATUS = {
  sale: { key: 'sale', label: 'For sale', color: '#F5B700' },
  lease: { key: 'lease', label: 'For lease', color: '#38BDF8' },
  syndicate: { key: 'syndicate', label: 'Syndication', color: '#A78BFA' },
};
export const EQX_TYPES = Object.values(EQX_STATUS);

// GET /api/eqx/marks body ({ horse_id: type }) -> the horse's status, or null.
export const eqxStatusFor = (marks, horseId) => (horseId && EQX_STATUS[marks?.[horseId]]) || null;

// Price line on a listing: "$25,000", "$4,500 lease", or on enquiry.
export function eqxPrice(l) {
  if (l?.price_cents === null || l?.price_cents === undefined) return 'Price on enquiry';
  return l.listing_type === 'lease' ? `${money(l.price_cents)} lease` : money(l.price_cents);
}

// "9yo · Mare · by Cassini" from the horse's EQIndex record.
export function eqxFacts(l) {
  return [l?.age ? `${l.age}yo` : null, l?.gender && l.gender !== 'Unknown' ? l.gender : null, l?.sire ? `by ${l.sire}` : null, l?.region]
    .filter(Boolean).join(' · ');
}

// EQX filters (keys match EQX_PRICE_BANDS / EQX_AGE_BANDS / EQX_SORTS in
// api/src/lib/eq365.js). Imam 2026-12-11.
export const EQX_PRICES = [
  { key: 'under-10k', label: 'Under $10k' }, { key: '10k-25k', label: '$10k–25k' },
  { key: '25k-50k', label: '$25k–50k' }, { key: '50k-plus', label: '$50k+' },
];
export const EQX_AGES = [{ key: 'up-to-6', label: 'Up to 6yo' }, { key: '7-10', label: '7–10yo' }, { key: '11-plus', label: '11yo+' }];
export const EQX_SORTS = [{ key: 'new', label: 'Newest' }, { key: 'price-asc', label: 'Price, low to high' }, { key: 'price-desc', label: 'Price, high to low' }];
export const NZ_REGIONS = ['Northland', 'Auckland', 'Waikato', 'Bay of Plenty', 'Gisborne', "Hawke's Bay", 'Taranaki', 'Manawatū-Whanganui',
  'Wellington', 'Tasman', 'Nelson', 'Marlborough', 'West Coast', 'Canterbury', 'Otago', 'Southland'];
const FILTER_KEYS = ['type', 'price', 'region', 'age', 'sort'];

// Filters from the page URL, only known values (anything else is dropped).
export function eqxFilters(get) {
  const ok = {
    type: (v) => !!EQX_STATUS[v], price: (v) => EQX_PRICES.some((x) => x.key === v), age: (v) => EQX_AGES.some((x) => x.key === v),
    sort: (v) => v !== 'new' && EQX_SORTS.some((x) => x.key === v), region: (v) => NZ_REGIONS.includes(v),
  };
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k)]).filter(([k, v]) => v && ok[k](v)));
}

// Query string for a filter set, empty values left out ("" when none).
export const eqxQuery = (f) => new URLSearchParams(FILTER_KEYS.filter((k) => f[k]).map((k) => [k, f[k]])).toString();

// "4 shares on offer" for a syndication, else null.
export const eqxShares = (l) => (l?.listing_type === 'syndicate' && l.shares ? `${l.shares} ${l.shares === 1 ? 'share' : 'shares'} on offer` : null);

// One line that tells same-named EQIndex horses apart in the picker.
export function horseHint(h) {
  const year = h?.last_start ? new Date(h.last_start).getUTCFullYear() : null;
  return [h?.sire ? `by ${h.sire}` : null, h?.year_of_birth ? `born ${h.year_of_birth}` : null,
    `${h?.starts || 0} ${h?.starts === 1 ? 'start' : 'starts'}`, year ? `last ${year}` : null].filter(Boolean).join(' · ');
}

// A horse claim's proof (Imam 2026-12-11): the ESNZ number, or "Not
// registered with ESNZ" with a short note. The API checks the same rule.
export const UNREGISTERED_NOTE_MIN = 10;
export function claimProofError(c) {
  if (!c?.relation) return 'Tell us how you are linked to the horse';
  if (c.esnz_unregistered) {
    return String(c.note || '').trim().length < UNREGISTERED_NOTE_MIN ? 'Tell us in a sentence why the horse is not registered with ESNZ' : null;
  }
  return String(c.esnz_number || '').trim() ? null : 'Add the horse\'s ESNZ registration number, or tick "Not registered with ESNZ"';
}
