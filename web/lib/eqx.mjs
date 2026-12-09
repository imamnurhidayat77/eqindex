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
